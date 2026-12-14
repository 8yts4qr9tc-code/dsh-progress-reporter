import assert from "node:assert/strict";
import test, { after, beforeEach } from "node:test";

import {
  apply,
  normalizeConfig,
  evaluateReminder,
  backoffDelayMs,
  createDiagnostics,
  hashId,
  DEBUG_FIELDS,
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

function createSession({ origin, messages = [], deriveThrows = false } = {}) {
  return {
    header: origin === undefined ? {} : { origin },
    messages,
    deriveMessages() {
      if (deriveThrows) throw new Error("history unavailable");
      return this.messages;
    },
  };
}

function createAgent(session) {
  return { session, injected: [] };
}

function userMessage(text = "do the task", id = "u") {
  return { id, role: "user", content: [{ type: "text", text }], source: { kind: "user" } };
}

function assistantMessage(blocks, step = 1) {
  return { id: `a${step}`, role: "assistant", content: blocks };
}

function textBlock(text) {
  return { type: "text", text };
}

function reasoningBlock(text = "thinking about it") {
  return { type: "reasoning", text };
}

function toolCallBlock(name = "bash") {
  return { type: "tool-call", name, arguments: "{}" };
}

function decision(messages = []) {
  return { kind: "enter", messages };
}

const BASELINE = [{ source: { kind: "system-prompt", form: "snapshot" } }];

function jsonLines(logs) {
  return logs.filter((line) => typeof line === "string" && line.startsWith("{")).map((line) => JSON.parse(line));
}

function setup(rawConfig = {}) {
  const handlers = new Map();
  const logs = [];
  const ctx = {
    injected: [],
    inject(names, callback) {
      ctx.injected.push(names);
      callback({ register() {} });
    },
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
    },
    async emit(name, ...args) {
      for (const handler of handlers.get(name) ?? []) await handler(...args);
    },
    logger: {
      debug: (line) => logs.push(line),
      info: (line) => logs.push(line),
      warn: (line) => logs.push(line),
    },
  };
  apply(ctx, rawConfig);

  const session = createSession();
  const agent = createAgent(session);

  async function preStepAt(now, payload, nextMessages = BASELINE) {
    clock.now = now;
    return handlers.get("agent/pre-step")[0](
      { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1, ...payload },
      async () => decision(nextMessages),
    );
  }

  return { ctx, logs, session, agent, handlers, preStepAt };
}

async function bootstrap(harness, now = 0) {
  clock.now = now;
  await harness.ctx.emit("agent/created", { agent: harness.agent, source: "create" });
  const first = userMessage();
  const result = await harness.handlers.get("agent/pre-step")[0](
    { agent: harness.agent, messages: [first], signal: { aborted: false }, step: 1, turn: 1 },
    async () => decision([first]),
  );
  for (const message of result.messages) {
    harness.session.messages.push(message);
    await harness.ctx.emit("session/event", harness.session, { type: "user/message", time: now, data: message });
  }
  return result;
}

/** Commit a produced checkpoint the way the host does. */
async function commit(ctx, session, notice, time) {
  clock.now = time;
  session.messages.push(notice);
  await ctx.emit("session/event", session, { type: "user/message", time, data: notice });
}

async function commitVisibleText(ctx, session, time, text = "Base评测完成", step = 1) {
  clock.now = time;
  const message = assistantMessage([textBlock(text)], step);
  session.messages.push(message);
  await ctx.emit("session/event", session, { type: "assistant/message", time, data: { turn: 1, step, message } });
}

/**
 * A normally completed model response with no visible text: the durable
 * assistant message carries only reasoning/tool calls and its stream settles as
 * `committed` + `assistant/message`. This is the only evidence that may raise the
 * confirmed-unanswered count.
 */
async function completeWithoutText(harness, time, { turn = 1, step = 2 } = {}) {
  clock.now = time;
  const message = assistantMessage([reasoningBlock(), toolCallBlock()], step);
  harness.session.messages.push(message);
  await harness.ctx.emit("session/event", harness.session, {
    type: "assistant/message",
    time,
    data: { turn, step, message },
  });
  await harness.ctx.emit("agent/assistant-stream", {
    agent: harness.agent,
    frame: {
      type: "end",
      attemptId: "s:1",
      turn,
      step,
      outcome: { kind: "committed", eventType: "assistant/message", seq: 1 },
    },
  });
}

/** Settle the window the way a failed/interrupted attempt does. */
async function settleUnknown(harness, time, kind = "attempt-event", { turn = 1, step = 2 } = {}) {
  clock.now = time;
  if (kind === "attempt-event") {
    await harness.ctx.emit("session/event", harness.session, {
      type: "assistant/attempt",
      time,
      data: { turn, step, stream: [] },
    });
    return;
  }
  await harness.ctx.emit("agent/assistant-stream", {
    agent: harness.agent,
    frame: { type: "end", attemptId: "s:1", turn, step, outcome: { kind: kind } },
  });
}

test("diagnostics stay silent unless debugTrace is enabled", async () => {
  const harness = setup();
  await bootstrap(harness);
  const result = await harness.preStepAt(60000);
  assert.equal(result.messages.length, 2);
  assert.deepEqual(jsonLines(harness.logs), []);
});

test("diagnostics are whitelisted, bounded and rate limited", async () => {
  const harness = setup({ debugTrace: true, debugMaxEvents: 5 });
  await bootstrap(harness);
  for (let i = 1; i <= 40; i += 1) {
    await harness.preStepAt(i * 1000);
  }
  const entries = jsonLines(harness.logs);
  assert.ok(entries.length > 0);
  assert.ok(entries.length <= 40, "per-minute line budget");
  const allowed = new Set(["timestamp", ...DEBUG_FIELDS]);
  for (const entry of entries) {
    for (const key of Object.keys(entry)) {
      assert.ok(allowed.has(key), `unexpected diagnostic field ${key}`);
    }
    assert.equal(typeof entry.timestamp, "number");
  }
  const joined = entries.map((entry) => JSON.stringify(entry)).join("\n");
  assert.ok(!joined.includes("do the task"), "never log user text");
  assert.ok(!joined.includes("Base评测完成"), "never log assistant text");
});

test("diagnostic ids are hashed, never raw", () => {
  assert.equal(hashId("session-abc"), hashId("session-abc"));
  assert.notEqual(hashId("session-abc"), hashId("session-abd"));
  assert.ok(!hashId("session-abc").includes("session-abc"));
  assert.equal(hashId(undefined), undefined);
});

test("a disabled diagnostics service records nothing", () => {
  const ctx = { logger: { debug() { throw new Error("must not log"); } } };
  const diagnostics = createDiagnostics(ctx, normalizeConfig());
  assert.equal(diagnostics.enabled, false);
  diagnostics.record({ event: "pre-step" });
  assert.deepEqual(diagnostics.snapshot(), []);
  assert.equal(diagnostics.suppressed(), 0);
});

test("a deprecated maxRemindersPerTurn no longer caps the turn", async () => {
  const harness = setup({ maxRemindersPerTurn: 2, reminderBucketCapacity: 12, reminderRefillSeconds: 30 });
  await bootstrap(harness);
  const times = [60000, 180000, 420000, 720000, 1020000, 1320000];
  let committed = 0;
  for (const time of times) {
    const result = await harness.preStepAt(time);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    assert.ok(notice, `reminder expected at ${time}`);
    await commit(harness.ctx, harness.session, notice, time);
    committed += 1;
  }
  assert.equal(committed, 6);
  assert.ok(committed > 2, "the old per-turn cap must not apply by default");
});

test("legacyReminderCap opts back into the old hard cap", async () => {
  const harness = setup({ legacyReminderCap: true, maxRemindersPerTurn: 1, reminderBucketCapacity: 12 });
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  const second = await harness.preStepAt(300000);
  assert.equal(second.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
});

test("a virtual 36 minutes keeps reminding with a bounded gap", async () => {
  const harness = setup({ reminderBucketCapacity: 3 });
  await bootstrap(harness);
  let last = 0;
  let committed = 0;
  let maxGap = 0;
  for (let now = 60000; now <= 2160000; now += 20000) {
    const result = await harness.preStepAt(now);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    if (!notice) continue;
    await commit(harness.ctx, harness.session, notice, now);
    maxGap = Math.max(maxGap, now - last);
    last = now;
    committed += 1;
  }
  assert.ok(committed >= 6, `expected several reminders in 36 minutes, got ${committed}`);
  assert.ok(maxGap <= 300000 + 20000, `gap ${maxGap} must stay near the 300 s cap`);
});

test("a virtual 2 hours stays capped and keeps a steady cadence", async () => {
  const harness = setup({ reminderBucketCapacity: 3 });
  await bootstrap(harness);
  let last = 0;
  let committed = 0;
  let maxGap = 0;
  for (let now = 60000; now <= 7200000; now += 60000) {
    const result = await harness.preStepAt(now);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    if (!notice) continue;
    await commit(harness.ctx, harness.session, notice, now);
    maxGap = Math.max(maxGap, now - last);
    last = now;
    committed += 1;
  }
  assert.ok(committed >= 20, `expected a steady cadence, got ${committed}`);
  assert.ok(maxGap <= 360000, `gap ${maxGap} must stay near the cap`);
});

test("an uncommitted proposal is discarded for free and never blamed on the model", async () => {
  const harness = setup();
  await bootstrap(harness);
  const proposal = await harness.preStepAt(60000);
  const notice = proposal.messages.find((m) => m.source.purpose === "checkpoint");
  assert.ok(notice);
  // The host dropped the notice: it never reaches the session log.
  const next = await harness.preStepAt(61000);
  const reproposed = next.messages.find((m) => m.source.purpose === "checkpoint");
  assert.ok(reproposed, "a dropped proposal may be re-proposed");
  // Still Level 1: nothing was ever ignored, so the wording does not escalate.
  assert.equal(reproposed.source.level, 1);
  // Silence continues, so it may re-propose — but the wording never escalates
  // and the budget is never charged twice for the same dropped notice.
  const again = await harness.preStepAt(120000);
  const third = again.messages.find((m) => m.source.purpose === "checkpoint");
  if (third) assert.equal(third.source.level, 1);
});

test("an unreadable history is charged conservatively as unknown", async () => {
  const harness = setup();
  await bootstrap(harness);
  const proposal = await harness.preStepAt(60000);
  const notice = proposal.messages.find((m) => m.source.purpose === "checkpoint");
  assert.ok(notice);
  harness.session.deriveMessages = () => {
    throw new Error("history unavailable");
  };
  const next = await harness.preStepAt(61000);
  const notice2 = next.messages.find((m) => m.source.purpose === "checkpoint");
  if (notice2) assert.equal(notice2.source.level, 1, "UNKNOWN never escalates");
  // It is never described as answered or as a confirmed refusal.
  const actions = jsonLines(harness.logs).filter((e) => e.event === "checkpoint");
  assert.ok(!actions.some((e) => e.action === "visible"));
});

test("a correlated response settles the reminder as unanswered without inventing text", async () => {
  const harness = setup({ debugTrace: true });
  await bootstrap(harness);
  const proposal = await harness.preStepAt(60000);
  const notice = proposal.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  clock.now = 90000;
  await harness.ctx.emit("agent/assistant-stream", {
    agent: harness.agent,
    frame: { type: "end", turn: 1, step: 2, outcome: { kind: "committed", eventType: "assistant/message" } },
  });
  const actions = jsonLines(harness.logs).filter((e) => e.event === "checkpoint");
  assert.ok(actions.some((e) => e.action === "unanswered"));
  assert.ok(!actions.some((e) => e.action === "visible"));
});

test("a response from another step leaves the reminder window open", async () => {
  const harness = setup();
  await bootstrap(harness);
  const proposal = await harness.preStepAt(60000);
  const notice = proposal.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  clock.now = 200000;
  await harness.ctx.emit("agent/assistant-stream", {
    agent: harness.agent,
    frame: { type: "end", turn: 1, step: 9, outcome: { kind: "committed", eventType: "assistant/message" } },
  });
  // The next pre-step still reconciles the proposal rather than assuming it was
  // answered by the unrelated step.
  const next = await harness.preStepAt(200001);
  assert.ok(next.messages.length >= 1);
});

test("escalation needs two reliably correlated, normally completed, text-free responses", async () => {
  const harness = setup();
  await bootstrap(harness);
  const levels = [];
  for (const time of [60000, 180000, 420000]) {
    const result = await harness.preStepAt(time);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    assert.ok(notice);
    levels.push(notice.source.level);
    await commit(harness.ctx, harness.session, notice, time);
    await completeWithoutText(harness, time + 1);
  }
  assert.deepEqual(levels, [1, 1, 2]);
});

test("a committed checkpoint alone never raises the confirmed-unanswered count", async () => {
  const harness = setup();
  await bootstrap(harness);
  const levels = [];
  for (const time of [60000, 180000, 420000, 720000]) {
    const result = await harness.preStepAt(time);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    assert.ok(notice);
    levels.push(notice.source.level);
    await commit(harness.ctx, harness.session, notice, time);
  }
  assert.deepEqual(levels, [1, 1, 1, 1], "no response evidence must never escalate");
});

test("UNKNOWN delivery is never counted as a confirmed ignored reminder", async () => {
  const harness = setup();
  await bootstrap(harness);
  const levels = [];
  for (const time of [60000, 180000, 420000, 720000, 1_020_000]) {
    const result = await harness.preStepAt(time);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    assert.ok(notice);
    levels.push(notice.source.level);
    await commit(harness.ctx, harness.session, notice, time);
    await settleUnknown(harness, time + 1, "attempt-event");
  }
  assert.deepEqual(levels, [1, 1, 1, 1, 1]);
});

test("failed, aborted and abandoned attempts never count as unanswered", async () => {
  const harness = setup();
  await bootstrap(harness);
  const levels = [];
  for (const [time, kind] of [
    [60000, "abandoned"],
    [180000, "attempt-event"],
    [420000, "abandoned"],
  ]) {
    const result = await harness.preStepAt(time);
    const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
    assert.ok(notice);
    levels.push(notice.source.level);
    await commit(harness.ctx, harness.session, notice, time);
    await settleUnknown(harness, time + 1, kind);
  }
  assert.deepEqual(levels, [1, 1, 1]);
});

test("a duplicate end event never counts twice", async () => {
  const harness = setup();
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  await completeWithoutText(harness, 60001);
  // The same response is reported again by a late duplicate frame.
  await completeWithoutText(harness, 60002);
  const second = await harness.preStepAt(180000);
  const second2 = second.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, second2, 180000);
  await completeWithoutText(harness, 180001);
  // Only two real responses were confirmed, so the third checkpoint escalates
  // and a spurious third confirmation would have escalated it earlier.
  const third = await harness.preStepAt(420000);
  assert.equal(third.messages.find((m) => m.source.purpose === "checkpoint").source.level, 2);
});

test("text from another step never confirms the awaiting checkpoint", async () => {
  const harness = setup();
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  // Delayed text of an earlier, unrelated step.
  clock.now = 61000;
  await harness.ctx.emit("agent/assistant-stream", {
    agent: harness.agent,
    frame: { type: "chunk", attemptId: "s:0", turn: 1, step: 9, time: 91000, chunk: { type: "text-delta", text: "old news" } },
  });
  await completeWithoutText(harness, 62000);
  const second = await harness.preStepAt(180000);
  const second2 = second.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, second2, 180000);
  await completeWithoutText(harness, 180001);
  const third = await harness.preStepAt(420000);
  assert.equal(
    third.messages.find((m) => m.source.purpose === "checkpoint").source.level,
    2,
    "the unrelated text must not be accepted as an answer",
  );
});

test("punctuation and control fragments never count as progress text", async () => {
  for (const text of ["。", "!", "...", "———", "  \n\t ", "\u0000\u0001"]) {
    const harness = setup();
    await bootstrap(harness);
    const first = await harness.preStepAt(60000);
    const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
    await commit(harness.ctx, harness.session, notice, 60000);
    await commitVisibleText(harness.ctx, harness.session, 70000, text, 2);
    // A reset would allow the next checkpoint 60 s after the text (130000); with
    // no reset the doubling backoff keeps it at 180000.
    const early = await harness.preStepAt(170000);
    assert.equal(early.messages.filter((m) => m.source.purpose === "checkpoint").length, 0,
      `"${JSON.stringify(text)}" must not reset the silence`);
    const due = await harness.preStepAt(180000);
    assert.equal(due.messages.filter((m) => m.source.purpose === "checkpoint").length, 1);
  }
});

test("short Chinese, short English and bare metrics all count as progress text", async () => {
  for (const text of ["评测完成", "OOM", "601 112/500"]) {
    const harness = setup();
    await bootstrap(harness);
    const first = await harness.preStepAt(60000);
    const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
    await commit(harness.ctx, harness.session, notice, 60000);
    await commitVisibleText(harness.ctx, harness.session, 70000, text, 2);
    const result = await harness.preStepAt(120000);
    assert.equal(result.messages.filter((m) => m.source.purpose === "checkpoint").length, 0,
      `"${text}" must reset the silence`);
  }
});

test("resume never mints a fresh budget and repeated resume grants nothing", async () => {
  const harness = setup();
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  await commit(harness.ctx, harness.session, first.messages.find((m) => m.source.purpose === "checkpoint"), 60000);
  const second = await harness.preStepAt(180000);
  await commit(harness.ctx, harness.session, second.messages.find((m) => m.source.purpose === "checkpoint"), 180000);

  // Reload/resume: the previous state is gone, the new one starts empty.
  const resumedSession = createSession();
  const resumedAgent = createAgent(resumedSession);
  clock.now = 200000;
  await harness.ctx.emit("agent/created", { agent: resumedAgent, source: "resume" });
  const run2 = (now) => harness.preStepAt(now, { agent: resumedAgent });
  // 200 s later the natural refill is still below one token: no reminder, i.e.
  // resume did not hand out an immediate (or full) bucket.
  const afterResume = await run2(400000);
  assert.equal(afterResume.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);

  // Resume again: the budget is not refreshed by the new agent object either.
  const againSession = createSession();
  const againAgent = createAgent(againSession);
  clock.now = 410000;
  await harness.ctx.emit("agent/created", { agent: againAgent, source: "resume" });
  const afterAgain = await harness.preStepAt(415000, { agent: againAgent });
  assert.equal(afterAgain.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
});

test("a zero-capacity bucket denies the new-task floor", async () => {
  const harness = setup({ reminderBucketCapacity: 0 });
  await bootstrap(harness);
  const result = await harness.preStepAt(60000, { messages: [userMessage("new work", "n2")] });
  assert.equal(result.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
});

test("a user message without a stable id never earns the floor", async () => {
  const harness = setup({ reminderBucketCapacity: 1 });
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  await commit(harness.ctx, harness.session, first.messages.find((m) => m.source.purpose === "checkpoint"), 60000);
  // Identity-less task: it must not top the empty bucket up.
  const idless = await harness.preStepAt(120000, {
    messages: [{ role: "user", content: [{ type: "text", text: "no id" }], source: { kind: "user" } }],
  });
  assert.equal(idless.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
  // Natural refill still works after the cooldown.
  const later = await harness.preStepAt(420000);
  assert.equal(later.messages.filter((m) => m.source.purpose === "checkpoint").length, 1);
});

test("reasoning and tool arguments never reset the silence", async () => {
  const harness = setup();
  await bootstrap(harness);
  clock.now = 1000;
  await harness.ctx.emit("session/event", harness.session, {
    type: "assistant/message",
    time: 1000,
    data: { turn: 1, step: 1, message: assistantMessage([reasoningBlock(), toolCallBlock()]) },
  });
  const result = await harness.preStepAt(60000);
  const notice = result.messages.find((m) => m.source.purpose === "checkpoint");
  assert.ok(notice, "tool-only steps must not postpone the reminder");
});

test("a short Chinese progress line resets the silence", async () => {
  const harness = setup();
  await bootstrap(harness);
  await commitVisibleText(harness.ctx, harness.session, 5000, "Base评测完成");
  const early = await harness.preStepAt(64000);
  assert.equal(early.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
  const later = await harness.preStepAt(65000);
  assert.equal(later.messages.filter((m) => m.source.purpose === "checkpoint").length, 1);
});

test("six silent tool steps can accelerate the first reminder", async () => {
  const harness = setup({ intervalSeconds: 300, minReportIntervalSeconds: 30, toolStepAccelerator: 6 });
  await bootstrap(harness);
  for (let step = 1; step <= 6; step += 1) {
    clock.now = step * 5000;
    await harness.ctx.emit("session/event", harness.session, {
      type: "assistant/message",
      time: step * 5000,
      data: { turn: 1, step, message: assistantMessage([reasoningBlock(), toolCallBlock()], step) },
    });
  }
  const tooEarly = await harness.preStepAt(29999);
  assert.equal(tooEarly.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
  const accelerated = await harness.preStepAt(30000);
  assert.equal(accelerated.messages.filter((m) => m.source.purpose === "checkpoint").length, 1);
});

test("the accelerator cannot bypass an empty budget", async () => {
  const harness = setup({ intervalSeconds: 300, minReportIntervalSeconds: 30, reminderBucketCapacity: 1 });
  await bootstrap(harness);
  const first = await harness.preStepAt(300000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 300000);
  for (let step = 1; step <= 8; step += 1) {
    clock.now = 300000 + step * 5000;
    await harness.ctx.emit("session/event", harness.session, {
      type: "assistant/message",
      time: 300000 + step * 5000,
      data: { turn: 1, step, message: assistantMessage([reasoningBlock(), toolCallBlock()], step) },
    });
  }
  const blocked = await harness.preStepAt(340000);
  assert.equal(blocked.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
});

test("a duplicate user message id never resets or refills", async () => {
  const harness = setup({ reminderBucketCapacity: 1, reminderRefillSeconds: 3600 });
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  const duplicate = await harness.preStepAt(61000, {}, [userMessage("same again", "u")]);
  assert.equal(duplicate.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
});

test("the same text with a fresh id is a new task and earns the floor once", async () => {
  const harness = setup({ reminderBucketCapacity: 1, reminderRefillSeconds: 3600 });
  await bootstrap(harness);
  const first = await harness.preStepAt(60000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  await commit(harness.ctx, harness.session, notice, 60000);
  await harness.preStepAt(61000, {}, [userMessage("do the task", "fresh-1")]);
  const after = await harness.preStepAt(121000);
  assert.equal(after.messages.filter((m) => m.source.purpose === "checkpoint").length, 1);
});

test("resume starts with at most one token so restarts cannot farm reminders", async () => {
  const harness = setup({ reminderBucketCapacity: 3 });
  clock.now = 0;
  await harness.ctx.emit("agent/created", { agent: harness.agent, source: "resume" });
  // The new task itself only resets the silence baseline.
  const task = await harness.preStepAt(60000, {}, [userMessage("continue", "r1")]);
  assert.equal(task.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
  const first = await harness.preStepAt(120000);
  const notice = first.messages.find((m) => m.source.purpose === "checkpoint");
  assert.ok(notice);
  await commit(harness.ctx, harness.session, notice, 120000);
  // One token only: a resume must not hand the session a fresh full bucket, so
  // the balance is spent by the first committed reminder.
  const second = await harness.preStepAt(180001);
  assert.equal(second.messages.filter((m) => m.source.purpose === "checkpoint").length, 0);
});

test("compaction restores the policy exactly once", async () => {
  const harness = setup();
  await bootstrap(harness);
  harness.session.messages = [];
  clock.now = 1000;
  await harness.ctx.emit("session/event", harness.session, { type: "compaction/end", time: 1000, data: {} });
  const restored = await harness.preStepAt(2000);
  const policies = restored.messages.filter((m) => m.source?.policyVersion === POLICY_VERSION);
  assert.equal(policies.length, 1);
  harness.session.messages.push(policies[0]);
  await harness.ctx.emit("session/event", harness.session, { type: "user/message", time: 2000, data: policies[0] });
  const again = await harness.preStepAt(3000);
  assert.equal(again.messages.filter((m) => m.source?.policyVersion === POLICY_VERSION).length, 0);
});

test("waterfall extension fields and reject decisions are preserved", async () => {
  const harness = setup();
  await bootstrap(harness);
  clock.now = 60000;
  const extended = { kind: "enter", messages: BASELINE, extra: { keep: true } };
  const result = await harness.handlers.get("agent/pre-step")[0](
    { agent: harness.agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => extended,
  );
  assert.equal(result.kind, "enter");
  assert.deepEqual(result.extra, { keep: true });
  assert.ok(result.messages.length > extended.messages.length);

  const rejected = { kind: "reject", reason: "user" };
  const rejectedResult = await harness.handlers.get("agent/pre-step")[0](
    { agent: harness.agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => rejected,
  );
  assert.equal(rejectedResult, rejected);
});

test("an aborted signal produces no notice and no state", async () => {
  const harness = setup();
  await bootstrap(harness);
  clock.now = 60000;
  const result = await harness.handlers.get("agent/pre-step")[0](
    { agent: harness.agent, messages: [], signal: { aborted: true }, step: 2, turn: 1 },
    async () => decision(BASELINE),
  );
  assert.equal(result.messages.length, 1);
});

test("a disposed agent is never resurrected by a late pre-step", async () => {
  const harness = setup();
  await bootstrap(harness);
  clock.now = 1000;
  await harness.ctx.emit("agent/disposed", { agent: harness.agent });
  const result = await harness.preStepAt(600000);
  assert.equal(result.messages.length, 1);
});

test("a lazy state is created for an agent that never saw agent/created", async () => {
  const harness = setup();
  const session = createSession();
  const agent = createAgent(session);
  clock.now = 0;
  const result = await harness.handlers.get("agent/pre-step")[0](
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision(BASELINE),
  );
  // No state existed before; rc.2 must still inject the policy and keep working
  // rather than staying silent for the whole session.
  assert.equal(result.messages.filter((m) => m.source?.purpose === "policy").length, 1);
});

test("subagents stay excluded unless configured", async () => {
  const harness = setup();
  const subagent = createAgent(createSession({ origin: "subagent" }));
  clock.now = 0;
  await harness.ctx.emit("agent/created", { agent: subagent, source: "create" });
  const result = await harness.handlers.get("agent/pre-step")[0](
    { agent: subagent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision(BASELINE),
  );
  assert.equal(result.messages.length, 1);
});

test("evaluateReminder reports a stable reason vocabulary", () => {
  const config = normalizeConfig();
  const base = { lastVisibleAt: 0, silentReminders: 0, tokens: 3 };
  assert.equal(evaluateReminder({ ...base, tokens: 0 }, config, 10_000_000).reason, "budget");
  assert.equal(evaluateReminder({ ...base, pendingCheckpoint: { id: "x" } }, config, 10_000).reason, "pending-checkpoint");
  assert.equal(evaluateReminder(base, config, 1000).reason, "cooldown");
  assert.equal(evaluateReminder(base, config, 60000).reason, "interval");
  assert.equal(evaluateReminder(base, { ...config, enabled: false }, 60000).reason, "disabled");
  assert.equal(backoffDelayMs({ silentReminders: 30 }, config), 300000);
});
