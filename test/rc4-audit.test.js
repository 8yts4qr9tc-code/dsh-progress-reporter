// rc.4 final-audit regressions. Event shapes follow the app-bundled DSH
// 0.3.0-rc.1 sources (dsh-agent-loop/lib/index.js):
// - `start` frames carry {attemptId, turn, step};
// - `chunk` and `end` frames carry {attemptId} but NO turn/step;
// - durable `assistant/message` / `assistant/attempt` carry {turn, step};
// - the durable event is published before the matching `end` frame.
import assert from "node:assert/strict";
import test, { after, beforeEach } from "node:test";

import {
  apply,
  createPolicyNotice,
  createProgressNotice,
  POLICY_VERSION,
} from "../lib/index.js";

const realNow = Date.now;
const clock = { now: 0 };
Date.now = () => clock.now;
after(() => {
  Date.now = realNow;
});
beforeEach(() => {
  clock.now = 0;
});

const BASELINE = [{ source: { kind: "system-prompt", form: "snapshot" } }];

function createCtx() {
  const handlers = new Map();
  const logs = [];
  const ctx = {
    inject(_names, callback) {
      callback({ skills: { register() {} } });
    },
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
    },
    async emit(name, ...args) {
      for (const handler of handlers.get(name) ?? []) await handler(...args);
    },
    logger: { debug: (l) => logs.push(l), info: (l) => logs.push(l), warn: (l) => logs.push(l) },
  };
  return { ctx, handlers, logs };
}

function createSession() {
  return {
    header: {},
    messages: [],
    deriveMessages() {
      return this.messages;
    },
  };
}

/** One plugin instance bound to one agent; `reload()` simulates HMR. */
function harness(config = {}, shared = undefined) {
  const { ctx, handlers, logs } = createCtx();
  apply(ctx, { debugTrace: true, debugMaxEvents: 2000, ...config });
  const session = shared?.session ?? createSession();
  const agent = shared?.agent ?? { id: "a", session };
  const h = {
    ctx,
    logs,
    session,
    agent,
    async preStep(now, { turn = 1, step = 2, messages = BASELINE, agent: who = agent } = {}) {
      clock.now = now;
      return handlers.get("agent/pre-step")[0](
        { agent: who, messages: [], signal: { aborted: false }, turn, step },
        async () => ({ kind: "enter", messages }),
      );
    },
    async commit(notice, time) {
      clock.now = time;
      session.messages.push(notice);
      await ctx.emit("session/event", session, { type: "user/message", time, data: notice });
    },
    async durable(type, time, data) {
      clock.now = time;
      await ctx.emit("session/event", session, { type, time, data });
    },
    async frame(frame) {
      await ctx.emit("agent/assistant-stream", { agent, frame });
    },
    /** A normally completed, text-free response exactly as the host emits it. */
    async completeWithoutText(time, { turn = 1, step = 2, attemptId = "s:1", interrupted } = {}) {
      await h.frame({ type: "start", attemptId, turn, step });
      const message = { id: `m${time}`, role: "assistant", content: [{ type: "tool-call", name: "bash", arguments: "{}" }] };
      await h.durable("assistant/message", time, { turn, step, message, ...(interrupted ? { interrupted } : {}) });
      await h.frame({ type: "end", attemptId, outcome: { kind: "committed", eventType: "assistant/message", seq: 9 } });
    },
    actions() {
      return logs.filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).filter((e) => e.event === "checkpoint");
    },
    lastBudget() {
      const entries = logs.filter((l) => l.startsWith("{")).map((l) => JSON.parse(l))
        .filter((e) => typeof e.availableReminderBudget === "number");
      return entries.at(-1)?.availableReminderBudget;
    },
    reload(nextConfig = config) {
      return harness(nextConfig, { session, agent });
    },
  };
  return h;
}

async function bootstrap(h) {
  clock.now = 0;
  await h.ctx.emit("agent/created", { agent: h.agent, source: "create" });
  const user = { id: "u1", role: "user", content: [{ type: "text", text: "go" }], source: { kind: "user" } };
  const result = await h.preStep(0, { step: 1, messages: [user] });
  for (const m of result.messages) if (m.source?.purpose === "policy") await h.commit(m, 0);
}

const checkpointOf = (result) => result.messages.find((m) => m.source?.purpose === "checkpoint");

// ---------------------------------------------------------------- P1 UNKNOWN

test("P1: an UNKNOWN delivery followed by a normal text-free response is never confirmed unanswered", async () => {
  const h = harness();
  await bootstrap(h);
  const proposal = await h.preStep(60000);
  assert.ok(checkpointOf(proposal));
  // No commit event arrived, and the history cannot be read.
  h.session.deriveMessages = () => {
    throw new Error("history unavailable");
  };
  await h.preStep(61000); // reconcile -> unknown, token reserved
  const budgetAfterReserve = h.lastBudget();
  await h.completeWithoutText(62000);
  const actions = h.actions().map((e) => e.action);
  assert.ok(!actions.includes("unanswered"), `UNKNOWN escalated: ${actions.join(",")}`);
  assert.ok(actions.includes("unknown"));
  assert.equal(h.lastBudget(), budgetAfterReserve, "no second charge");
});

test("P1: a late commit event upgrades UNKNOWN delivery evidence without charging twice", async () => {
  const h = harness();
  await bootstrap(h);
  const proposal = await h.preStep(60000);
  const notice = checkpointOf(proposal);
  const derive = h.session.deriveMessages;
  h.session.deriveMessages = () => {
    throw new Error("history unavailable");
  };
  await h.preStep(61000);
  h.session.deriveMessages = derive;
  const reserved = h.lastBudget();
  await h.commit(notice, 61500); // late, reliable commit evidence
  await h.completeWithoutText(62000);
  const actions = h.actions().map((e) => e.action);
  assert.ok(actions.includes("unanswered"), "reliable commit + correlated response is real evidence");
  assert.equal(h.lastBudget(), reserved, "late commit must not be charged again");
});

test("P1: repeated UNKNOWN deliveries never escalate to Level 2", async () => {
  const h = harness({ reminderBucketCapacity: 10, reminderRefillSeconds: 30 });
  await bootstrap(h);
  h.session.deriveMessages = () => {
    throw new Error("history unavailable");
  };
  const levels = [];
  let now = 60000;
  for (let i = 0; i < 4; i += 1) {
    const r = await h.preStep(now);
    const n = checkpointOf(r);
    if (n) levels.push(n.source.level);
    await h.preStep(now + 1); // reconcile as unknown
    await h.completeWithoutText(now + 2);
    now += 400000;
  }
  assert.ok(levels.length >= 3);
  assert.ok(levels.every((l) => l === 1), `levels ${levels}`);
});

// ------------------------------------------------------- P2 correlation

test("P2: an end frame carries no turn/step in the host and never settles the checkpoint by itself", async () => {
  const h = harness();
  await bootstrap(h);
  const notice = checkpointOf(await h.preStep(60000));
  await h.commit(notice, 60000);
  await h.frame({ type: "end", attemptId: "s:7", outcome: { kind: "committed", eventType: "assistant/message", seq: 3 } });
  assert.ok(!h.actions().some((e) => e.action === "unanswered"));
});

test("P2: a durable response without turn/step is not correlated", async () => {
  const h = harness();
  await bootstrap(h);
  const notice = checkpointOf(await h.preStep(60000));
  await h.commit(notice, 60000);
  const message = { id: "x", role: "assistant", content: [{ type: "tool-call", name: "bash", arguments: "{}" }] };
  await h.durable("assistant/message", 61000, { message });
  assert.ok(!h.actions().some((e) => e.action === "unanswered" || e.action === "answered"));
});

test("P2: an interrupted durable response is UNKNOWN, not unanswered", async () => {
  const h = harness();
  await bootstrap(h);
  await h.commit(checkpointOf(await h.preStep(60000)), 60000);
  await h.completeWithoutText(61000, { interrupted: true });
  const actions = h.actions().map((e) => e.action);
  assert.ok(!actions.includes("unanswered"));
  assert.ok(actions.includes("unknown"));
});

test("P2: a failed attempt keeps the window open for the retry of the same step", async () => {
  const h = harness();
  await bootstrap(h);
  await h.commit(checkpointOf(await h.preStep(60000)), 60000);
  await h.frame({ type: "start", attemptId: "s:1", turn: 1, step: 2 });
  await h.durable("assistant/attempt", 61000, { turn: 1, step: 2, stream: [] });
  await h.frame({ type: "end", attemptId: "s:1", outcome: { kind: "committed", eventType: "assistant/attempt", seq: 4 } });
  await h.frame({ type: "start", attemptId: "s:2", turn: 1, step: 2 });
  // A stale chunk of the failed attempt is not an answer to the retry.
  await h.frame({ type: "chunk", attemptId: "s:1", time: 61500, chunk: { type: "text-delta", text: "old" } });
  assert.ok(!h.actions().some((e) => e.action === "answered"));
  // The retried attempt's own text answers the checkpoint.
  await h.frame({ type: "chunk", attemptId: "s:2", time: 62000, chunk: { type: "text-delta", text: "评测完成 112/500" } });
  assert.ok(h.actions().some((e) => e.action === "answered"));
});

test("P2: a retry that completes without text is a confirmed unanswered response, counted once", async () => {
  const h = harness();
  await bootstrap(h);
  await h.commit(checkpointOf(await h.preStep(60000)), 60000);
  await h.frame({ type: "start", attemptId: "s:1", turn: 1, step: 2 });
  await h.durable("assistant/attempt", 61000, { turn: 1, step: 2, stream: [] });
  await h.completeWithoutText(62000, { attemptId: "s:2" });
  await h.completeWithoutText(62001, { attemptId: "s:2" }); // duplicate delivery
  assert.equal(h.actions().filter((e) => e.action === "unanswered").length, 1);
});

test("P2: a window whose step has passed closes as UNKNOWN and ignores late events", async () => {
  const h = harness();
  await bootstrap(h);
  await h.commit(checkpointOf(await h.preStep(60000, { step: 2 })), 60000);
  await h.preStep(65000, { step: 3 }); // step 2 produced no correlated settlement
  await h.completeWithoutText(66000, { step: 2 }); // late/replayed event
  const actions = h.actions().map((e) => e.action);
  assert.ok(actions.includes("unknown"));
  assert.ok(!actions.includes("unanswered"));
});

// ----------------------------------------------------- P2 budget lifecycle

test("P2: plugin hot reload restores the live balance instead of minting a token", async () => {
  const h = harness({ reminderBucketCapacity: 3, reminderRefillSeconds: 3600 });
  await bootstrap(h);
  let spent = 0;
  for (const t of [60000, 180000, 420000]) {
    const n = checkpointOf(await h.preStep(t));
    if (n) {
      await h.commit(n, t);
      spent += 1;
    }
  }
  assert.equal(spent, 3);
  // Reload the plugin five times; each new instance sees the agent lazily.
  let current = h;
  let minted = 0;
  for (let i = 1; i <= 5; i += 1) {
    current = current.reload();
    const base = 420000 + i * 200000;
    // First pre-step creates the lazy state; the second is past the interval.
    for (const t of [base, base + 70000, base + 140000]) {
      const n = checkpointOf(await current.preStep(t));
      if (n) {
        minted += 1;
        await current.commit(n, t);
      }
    }
  }
  assert.equal(minted, 0, "reloads must not mint reminders from an empty bucket");
});

test("P2: an agent never seen by any instance still gets the lazy single token", async () => {
  const h = harness();
  const r = await h.preStep(0);
  assert.equal(r.messages.filter((m) => m.source?.purpose === "policy").length, 1);
  const later = await h.preStep(60000);
  assert.ok(checkpointOf(later), "lazy state must keep the rc.2 liveness fix");
});

test("P2: a duplicate agent/created never refills an existing state", async () => {
  const h = harness({ reminderBucketCapacity: 1, reminderRefillSeconds: 3600 });
  await bootstrap(h);
  await h.commit(checkpointOf(await h.preStep(60000)), 60000);
  await h.ctx.emit("agent/created", { agent: h.agent, source: "create" });
  assert.equal(checkpointOf(await h.preStep(180000)), undefined);
});

test("P2: disposing an old agent never unmaps a newer agent sharing the session object", async () => {
  const h = harness();
  const newer = { id: "a2", session: h.session };
  clock.now = 0;
  await h.ctx.emit("agent/created", { agent: h.agent, source: "create" });
  await h.ctx.emit("agent/created", { agent: newer, source: "create" });
  await h.ctx.emit("agent/disposed", { agent: h.agent });
  // The newer agent must still receive its own session events.
  const notice = checkpointOf(await h.preStep(60000, { agent: newer }));
  assert.ok(notice);
  await h.commit(notice, 60000);
  assert.ok(h.actions().some((e) => e.action === "committed" && e.reason === "session-event"));
});

test("P2: an id-less user message never repeatedly resets silence time", async () => {
  const h = harness();
  await bootstrap(h);
  const idless = { role: "user", content: [{ type: "text", text: "no id" }], source: { kind: "user" } };
  // Repeated delivery at 30s and 50s must not push lastVisibleAt forward.
  await h.preStep(30000, { messages: [idless] });
  await h.preStep(50000, { messages: [idless] });
  const at60 = await h.preStep(60000, { messages: [idless] });
  assert.ok(checkpointOf(at60), "id-less user messages must not reset the 60s silence clock");
});

test("P2: resume seeds seenUserMessages from history so replayed user ids cannot claim the floor", async () => {
  const h = harness({ reminderBucketCapacity: 3 });
  const oldUser = { id: "u-old", role: "user", content: [{ type: "text", text: "old" }], source: { kind: "user" } };
  h.session.messages.push(oldUser);
  clock.now = 0;
  await h.ctx.emit("agent/created", { agent: h.agent, source: "resume" });
  // Replaying the historical user message id must not earn the new-task floor.
  await h.preStep(60000, { messages: [oldUser] });
  const at120 = await h.preStep(120000);
  assert.equal(checkpointOf(at120), undefined, "replayed historical user id must not earn budget floor");
});

// --------------------------------------------------- P2 silence semantics

test("policy distinguishes final-report and no-fixed-schedule requests from explicit silence", () => {
  assert.ok(POLICY_VERSION >= 3);
  const policy = createPolicyNotice().content[0].text;
  assert.match(policy, /final report does not by itself prohibit/);
  assert.match(policy, /fixed schedule/);
  assert.match(policy, /explicitly asked for no interim updates/);
  for (const level of [1, 2]) {
    const text = createProgressNotice(level).content[0].text;
    assert.match(text, /explicitly asked for no interim updates/, `level ${level} must respect explicit silence`);
  }
});
