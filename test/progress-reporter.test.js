import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  apply,
  normalizeConfig,
  hasVisibleAssistantText,
  isVisibleStreamChunk,
  shouldRequestProgress,
  evaluateReminder,
  backoffDelayMs,
  createPolicyNotice,
  policyVersionOf,
  POLICY_VERSION,
  hasDeprecatedReminderCap,
  sessionHasPolicy,
  readSkillBody,
  installSkill,
  DEPRECATED_DEFAULTS,
} from "../lib/index.js";

const realNow = Date.now;
const clock = { now: 0 };
Date.now = () => clock.now;
after(() => {
  Date.now = realNow;
});

function createCtx() {
  const handlers = new Map();
  const skills = { registrations: [] };
  skills.register = (skill) => {
    skills.registrations.push(skill);
    return () => {};
  };
  return {
    handlers,
    skills,
    inject(names, callback) {
      if (names.includes("skills")) callback(this);
    },
    on(name, handler) {
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    },
    async emit(name, ...args) {
      for (const handler of handlers.get(name) ?? []) await handler(...args);
    },
  };
}

function createSession({ origin = "user", messages = [] } = {}) {
  return {
    header: { origin },
    messages,
    deriveMessages() {
      return this.messages;
    },
  };
}

function createAgent(session) {
  const injected = [];
  return {
    session,
    injected,
    inject(message) {
      injected.push(message);
    },
  };
}

function userMessage(text = "do the task", id = "u") {
  return { id, role: "user", content: [{ type: "text", text }], source: { kind: "user" } };
}

function assistantText(text = "working") {
  return { role: "assistant", content: [{ type: "text", text }] };
}

function pluginNotice(purpose = "checkpoint") {
  return {
    id: "n",
    role: "user",
    content: [{ type: "text", text: "progress" }],
    source: {
      kind: "progress-reporter",
      plugin: "dsh-progress-reporter",
      form: "notice",
      summary: "Progress checkpoint requested / 已请求进度汇报",
      purpose,
    },
  };
}

function setup(rawConfig) {
  const ctx = createCtx();
  apply(ctx, rawConfig);
  const register = ctx.handlers.get("agent/created")[0];
  const preStep = ctx.handlers.get("agent/pre-step")[0];
  // Most cases begin after the first admitted request. Deliver its real
  // waterfall result and commit the policy just as the host does.
  async function created({ agent }) {
    register({ agent });
    const messages = [userMessage()];
    const result = await preStep(
      { agent, messages, step: 1, signal: { aborted: false } },
      async () => decision(messages),
    );
    for (const notice of result.messages.filter(m => m.source.purpose === "policy")) {
      agent.injected.push(notice);
      agent.session.messages.push(notice);
      await ctx.emit("session/event", agent.session, { type: "user/message", data: notice });
    }
  }
  return { ctx, created, preStep, register };
}

async function at(now, fn) {
  clock.now = now;
  return fn();
}

function decision(messages = []) {
  return { kind: "enter", messages };
}

/**
 * Commit a proposed checkpoint the way the host does: append it to the session
 * log and emit the committed `user/message` event. A proposal that is not
 * committed is discarded and re-proposed at the next pre-step.
 */
async function commitCheckpoint(ctx, agent, notice, time = clock.now) {
  agent.session.messages.push(notice);
  await ctx.emit("session/event", agent.session, { type: "user/message", time, data: notice });
}

/** Run one admitted pre-step at a controlled time. */
function preStepAt(preStep, agent, now) {
  return at(now, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
}

test("normalizeConfig applies defaults and clamps", () => {
  const defaults = normalizeConfig();
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.intervalSeconds, 60);
  assert.equal(defaults.minReportIntervalSeconds, 30);
  assert.equal(defaults.backoffMultiplier, 2);
  assert.equal(defaults.maxBackoffSeconds, 300);
  assert.equal(defaults.reminderBucketCapacity, 3);
  assert.equal(defaults.reminderRefillSeconds, 300);
  assert.equal(defaults.toolStepAccelerator, 6);
  assert.equal(defaults.includeSubagents, false);
  assert.equal(defaults.debugTrace, false);
  assert.equal(defaults.debugMaxEvents, 200);
  assert.equal(defaults.legacyReminderCap, false);
  // The deprecated rc.1 field is still parsed, but no longer enforced.
  assert.equal(defaults.maxRemindersPerTurn, DEPRECATED_DEFAULTS.maxRemindersPerTurn);

  const low = normalizeConfig({
    intervalSeconds: 1,
    minReportIntervalSeconds: 1,
    maxRemindersPerTurn: 0,
    backoffMultiplier: 0,
    maxBackoffSeconds: 1,
    reminderBucketCapacity: -5,
    reminderRefillSeconds: 1,
    toolStepAccelerator: -3,
    debugMaxEvents: 1,
    enabled: false,
  });
  assert.equal(low.intervalSeconds, 15);
  assert.equal(low.minReportIntervalSeconds, 5);
  assert.equal(low.maxRemindersPerTurn, 1);
  assert.equal(low.backoffMultiplier, 1);
  assert.equal(low.maxBackoffSeconds, 15);
  assert.equal(low.reminderBucketCapacity, 0);
  assert.equal(low.reminderRefillSeconds, 30);
  assert.equal(low.toolStepAccelerator, 0);
  assert.equal(low.debugMaxEvents, 10);
  assert.equal(low.enabled, false);

  const high = normalizeConfig({
    intervalSeconds: 999999,
    minReportIntervalSeconds: 999999,
    maxRemindersPerTurn: 99,
    backoffMultiplier: 99,
    maxBackoffSeconds: 99999999,
    reminderBucketCapacity: 99,
    reminderRefillSeconds: 99999999,
    toolStepAccelerator: 9999,
    debugMaxEvents: 99999,
    debugTrace: true,
    legacyReminderCap: true,
  });
  assert.equal(high.intervalSeconds, 3600);
  assert.equal(high.minReportIntervalSeconds, 3600);
  assert.equal(high.maxRemindersPerTurn, 10);
  assert.equal(high.backoffMultiplier, 4);
  assert.equal(high.maxBackoffSeconds, 86400);
  assert.equal(high.reminderBucketCapacity, 20);
  assert.equal(high.reminderRefillSeconds, 86400);
  assert.equal(high.toolStepAccelerator, 200);
  assert.equal(high.debugMaxEvents, 2000);
  assert.equal(high.debugTrace, true);
  assert.equal(high.legacyReminderCap, true);

  // Hostile input never throws and never escapes the safe defaults.
  assert.doesNotThrow(() => normalizeConfig(null));
  assert.doesNotThrow(() => normalizeConfig("nope"));
  assert.equal(normalizeConfig({ reminderRefillSeconds: "300" }).reminderRefillSeconds, 300);
  assert.equal(normalizeConfig({ intervalSeconds: Number.NaN }).intervalSeconds, 60);
  assert.equal(hasDeprecatedReminderCap({ maxRemindersPerTurn: 4 }), true);
  assert.equal(hasDeprecatedReminderCap({}), false);
});

test("visible assistant text ignores reasoning, tool calls and whitespace", () => {
  assert.equal(hasVisibleAssistantText(assistantText("hello")), true);
  assert.equal(hasVisibleAssistantText({ content: [{ type: "reasoning", text: "secret" }] }), false);
  assert.equal(hasVisibleAssistantText({ content: [{ type: "text", text: "   " }] }), false);
  assert.equal(hasVisibleAssistantText({ content: [{ type: "tool-call" }] }), false);
  assert.equal(isVisibleStreamChunk({ type: "text-delta", text: "hi" }), true);
  assert.equal(isVisibleStreamChunk({ type: "text-delta", text: " " }), false);
  assert.equal(isVisibleStreamChunk({ type: "reasoning-delta", text: "thinking" }), false);
  assert.equal(isVisibleStreamChunk({ type: "tool-call-delta", argumentsDelta: "{}" }), false);
});

test("disabled plugin injects, reminds and registers nothing", async () => {
  const { ctx, created, preStep } = setup({ enabled: false });
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  assert.equal(agent.injected.length, 0);
  assert.deepEqual(ctx.skills.registrations, []);
  const result = await at(1000000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 1);
});

test("skill registration survives a deferred inject callback", async () => {
  const ctx = createCtx();
  const pending = [];
  ctx.inject = (names, callback) => {
    if (names.includes("skills")) pending.push(callback);
  };
  apply(ctx, {});
  assert.equal(ctx.skills.registrations.length, 0);
  for (const callback of pending) callback(ctx);
  assert.equal(ctx.skills.registrations.length, 1);
  assert.equal(ctx.skills.registrations[0].name, "long-running-task");
  assert.ok(ctx.skills.registrations[0].content.length > 0);
});

test("assistant/message text resets silence when no stream frame arrived", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  await at(10, () => ctx.emit("session/event", agent.session, {
    type: "assistant/message",
    time: 20000,
    data: { message: { role: "assistant", content: [{ type: "text", text: "phase 1 done" }] } },
  }));
  const soon = await at(70000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision(),
  ));
  assert.equal(soon.messages.length, 0);
  const later = await at(90000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 3, turn: 1 },
    async () => decision(),
  ));
  assert.equal(later.messages.length, 1);
  assert.equal(later.messages[0].source.summary, "Progress checkpoint requested / 已请求进度汇报");
});

test("assistant/message without text does not reset silence", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  await at(10, () => ctx.emit("session/event", agent.session, {
    type: "assistant/message",
    time: 65000,
    data: { message: { role: "assistant", content: [{ type: "reasoning", text: "thinking" }] } },
  }));
  const result = await at(70000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision(),
  ));
  assert.equal(result.messages.length, 1);
});

test("startup injects one policy notice; resume with history does not", async () => {
  const { created } = setup();
  const startup = createAgent(createSession());
  await at(0, () => created({ agent: startup }));
  assert.equal(startup.injected.length, 1);
  const policy = startup.injected[0];
  assert.equal(policy.source.kind, "progress-reporter");
  assert.equal(policy.source.form, "notice");
  assert.equal(policy.source.purpose, "policy");
  assert.equal(policy.role, "user");
  assert.notEqual(policy.source.kind, "user");
  assert.match(policy.content[0].text, /Progress reporting policy/);

  const resumed = createAgent(createSession({ messages: [policy] }));
  await at(0, () => created({ agent: resumed }));
  assert.equal(resumed.injected.length, 0);
});

test("a legacy or rc.1 policy is upgraded exactly once", async () => {
  const { preStep, created } = setup();
  const legacy = {
    id: "old",
    role: "user",
    content: [{ type: "text", text: "old policy" }],
    source: {
      kind: "plugin",
      plugin: "dsh-progress-reporter",
      form: "notice",
      summary: "Codex-style progress policy / Codex 式进度规则",
    },
  };
  const rc1 = {
    ...legacy,
    id: "rc1",
    source: {
      ...legacy.source,
      kind: "progress-reporter",
      purpose: "policy",
    },
  };
  assert.equal(policyVersionOf(legacy), 0);
  assert.equal(policyVersionOf(rc1), 1);

  for (const previous of [legacy, rc1]) {
    const agent = createAgent(createSession({ messages: [previous] }));
    await at(0, () => created({ agent }));
    assert.equal(agent.injected.length, 1);
    const upgraded = agent.injected[0];
    assert.equal(upgraded.source.purpose, "policy");
    assert.equal(upgraded.source.policyVersion, POLICY_VERSION);
    assert.equal(policyVersionOf(upgraded), POLICY_VERSION);
    assert.equal(sessionHasPolicy(agent.session), true);
    // The upgrade is committed and never repeats.
    const again = await preStepAt(preStep, agent, 1000);
    assert.equal(again.messages.length, 1);
  }
});

test("compaction only restores a policy that the summary really removed", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  const policy = agent.injected[0];
  const session = agent.session;

  session.messages = [policy];
  await at(1000, () => ctx.emit("session/event", session, { type: "compaction/end", time: 1000, data: {} }));
  let result = await at(2000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 1);

  session.messages = [];
  await at(3000, () => ctx.emit("session/event", session, { type: "compaction/end", time: 3000, data: {} }));
  result = await at(4000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[0].source.purpose, "policy");
});

test("reject and abort decisions pass through unchanged", async () => {
  const { preStep } = setup();
  const agent = createAgent(createSession());
  let calls = 0;
  const rejected = { kind: "reject" };
  assert.equal(await at(100000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => { calls += 1; return rejected; },
  )), rejected);
  assert.equal(calls, 1);

  const aborted = decision([{ source: { kind: "system-prompt" } }]);
  assert.equal(await at(100000, () => preStep(
    { agent, messages: [], signal: { aborted: true }, step: 2, turn: 1 },
    async () => aborted,
  )), aborted);
  assert.equal(calls, 1);
});

test("silence threshold, capped backoff and token budget", () => {
  const config = normalizeConfig();
  const state = (extra = {}) => ({ lastVisibleAt: 0, silentReminders: 0, tokens: 3, ...extra });
  assert.equal(shouldRequestProgress(state(), config, 59999), false);
  assert.equal(shouldRequestProgress(state(), config, 60000), true);
  assert.equal(shouldRequestProgress(state({ lastReminderAt: 60000, silentReminders: 1 }), config, 179999), false);
  assert.equal(shouldRequestProgress(state({ lastReminderAt: 60000, silentReminders: 1 }), config, 180000), true);
  // Backoff doubles but is capped, and an absurd counter cannot overflow.
  assert.equal(backoffDelayMs({ silentReminders: 0 }, config), 60000);
  assert.equal(backoffDelayMs({ silentReminders: 1 }, config), 120000);
  assert.equal(backoffDelayMs({ silentReminders: 2 }, config), 240000);
  assert.equal(backoffDelayMs({ silentReminders: 3 }, config), 300000);
  assert.equal(backoffDelayMs({ silentReminders: 1000 }, config), 300000);
  // The cap never drops below the base interval.
  const slow = normalizeConfig({ intervalSeconds: 600, maxBackoffSeconds: 300 });
  assert.equal(backoffDelayMs({ silentReminders: 5 }, slow), 600000);
  // No token, no reminder, however long the silence is.
  assert.equal(shouldRequestProgress(state({ tokens: 0 }), config, 10_000_000), false);
  assert.equal(evaluateReminder(state({ tokens: 0 }), config, 10_000_000).reason, "budget");
  // An outstanding proposal blocks a second one.
  assert.equal(
    evaluateReminder(state({ pendingCheckpoint: { id: "p" } }), config, 10_000_000).reason,
    "pending-checkpoint",
  );
});

test("reminders keep coming after the third: the bucket refills", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  const run = (now) => preStepAt(preStep, agent, now);
  const propose = async (now) => {
    const result = await run(now);
    assert.equal(result.messages.length, 2);
    assert.equal(result.messages[0].source.purpose, "checkpoint");
    await commitCheckpoint(ctx, agent, result.messages[0], now);
    return result.messages[0];
  };

  assert.equal((await run(59999)).messages.length, 1);
  assert.equal((await propose(60000)).source.level, 1);
  assert.equal((await run(179999)).messages.length, 1);
  assert.equal((await propose(180000)).source.level, 1);
  assert.equal((await run(419999)).messages.length, 1);
  // Committing a checkpoint is not evidence that the model ignored it: only a
  // reliably correlated, normally completed response without text is. This test
  // never delivers one, so every checkpoint stays at Level 1.
  assert.equal((await propose(420000)).source.level, 1);

  // rc.1 stopped here forever. rc.2 keeps a bounded cadence: 300 s after the
  // last committed checkpoint the next one is proposed again.
  assert.equal((await run(719999)).messages.length, 1);
  assert.equal((await propose(720000)).source.level, 1);
  assert.equal((await run(1_019_999)).messages.length, 1);
  assert.equal((await propose(1_020_000)).source.level, 1);
  assert.equal((await run(1_319_999)).messages.length, 1);
  assert.equal((await propose(1_320_000)).source.level, 1);
});

test("visible stream text resets silence and backoff without resetting the turn count", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  agent.injected.length = 0;
  const run = (now) => at(now, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));

  const first = await run(60000);
  assert.equal(first.messages.length, 2);
  await commitCheckpoint(ctx, agent, first.messages[0], 60000);
  await at(70000, () => ctx.emit("agent/assistant-stream", {
    agent,
    frame: { type: "chunk", time: 70000, chunk: { type: "text-delta", index: 0, text: "status" } },
  }));
  await at(70000, () => ctx.emit("agent/assistant-stream", {
    agent,
    frame: { type: "chunk", time: 70000, chunk: { type: "reasoning-delta", index: 0, text: "thinking" } },
  }));
  assert.equal((await run(129999)).messages.length, 1);
  const second = await run(130000);
  assert.equal(second.messages.length, 2);
  await commitCheckpoint(ctx, agent, second.messages[0], 130000);
  assert.equal((await run(190000)).messages.length, 1);
  assert.equal((await run(250000)).messages.length, 2);
});

test("a new user task tops the bucket up to exactly one token, once per cooldown", async () => {
  const { ctx, created, preStep } = setup({ reminderBucketCapacity: 1, reminderRefillSeconds: 3600 });
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  const run = (now, messages = [{ source: { kind: "system-prompt" } }]) => at(now, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision(messages),
  ));

  let result = await run(60000);
  assert.equal(result.messages.length, 2);
  await commitCheckpoint(ctx, agent, result.messages[0], 60000);

  // A redelivered duplicate of an already counted user message grants nothing.
  result = await run(61000, [userMessage("same again", "u")]);
  assert.equal(result.messages.length, 1);
  // A genuinely new user task tops the empty bucket back up to one token.
  result = await run(62000, [userMessage("next step", "t1")]);
  assert.equal(result.messages.length, 1);
  assert.equal((await run(121999)).messages.length, 1);
  assert.equal((await run(122000)).messages.length, 2);
  await commitCheckpoint(ctx, agent, result.messages[0], 122000);

  // Inside the 300 s floor cooldown another new task gets nothing.
  result = await run(200000, [userMessage("next step", "t2")]);
  assert.equal(result.messages.length, 1);
  result = await run(330000, [userMessage("next step", "t3")]);
  assert.equal(result.messages.length, 1);
  // After the cooldown the floor is available again.
  result = await run(362000, [userMessage("next step", "t4")]);
  assert.equal(result.messages.length, 1);
  assert.equal((await run(421999)).messages.length, 1);
  assert.equal((await run(422000)).messages.length, 2);
});

test("the plugin's own notice does not count as a new user task", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  let result = await at(60000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 2);
  await commitCheckpoint(ctx, agent, result.messages[0], 60000);
  result = await at(61000, () => preStep(
    { agent, messages: [pluginNotice()], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([pluginNotice()]),
  ));
  assert.equal(result.messages.length, 1);
  // The reminder counter was not reset: the third checkpoint only arrives
  // after the 240s third backoff, not immediately.
  result = await at(182000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 2);
});

test("discarded checkpoint proposals spend no budget and are re-proposed", async () => {
  const { created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  for (const now of [60000, 60001, 60002]) {
    const result = await preStepAt(preStep, agent, now);
    assert.equal(result.messages.length, 2);
    assert.equal(result.messages[0].source.purpose, "checkpoint");
  }
  // Three discarded proposals must not consume maxRemindersPerTurn (3).
  const late = await preStepAt(preStep, agent, 1000000);
  assert.equal(late.messages.length, 2);
  assert.equal(late.messages[0].source.purpose, "checkpoint");
});

test("a committed checkpoint advances the budget exactly once", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  const first = await preStepAt(preStep, agent, 60000);
  assert.equal(first.messages.length, 2);
  await commitCheckpoint(ctx, agent, first.messages[0], 60000);

  assert.equal((await preStepAt(preStep, agent, 60001)).messages.length, 1);
  assert.equal((await preStepAt(preStep, agent, 179999)).messages.length, 1);
  assert.equal((await preStepAt(preStep, agent, 180000)).messages.length, 2);
});

test("a user/message event for another checkpoint id changes nothing", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  const first = await preStepAt(preStep, agent, 60000);
  assert.equal(first.messages.length, 2);
  await ctx.emit("session/event", agent.session, {
    type: "user/message",
    time: 60000,
    data: { ...pluginNotice(), id: "a-different-checkpoint" },
  });
  // The real commit still owns the outstanding proposal. If the foreign event
  // had cleared it, this commit would be ignored and the next call would
  // re-propose immediately.
  await ctx.emit("session/event", agent.session, {
    type: "user/message",
    time: 120000,
    data: first.messages[0],
  });
  assert.equal((await preStepAt(preStep, agent, 180000)).messages.length, 1);
});

test("a lost commit event is reconciled from the session log exactly once", async () => {
  const { created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  const first = await preStepAt(preStep, agent, 60000);
  assert.equal(first.messages.length, 2);
  // The host wrote the notice to the log but its `session/event` never arrived.
  agent.session.messages.push(first.messages[0]);

  const reconciled = await preStepAt(preStep, agent, 60001);
  assert.equal(reconciled.messages.length, 1);
  assert.equal((await preStepAt(preStep, agent, 179999)).messages.length, 1);
  assert.equal((await preStepAt(preStep, agent, 180000)).messages.length, 2);
});

test("committed checkpoints spend one token and the bucket refills over time", async () => {
  const { ctx, created, preStep } = setup({ reminderBucketCapacity: 1 });
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  const first = await preStepAt(preStep, agent, 60000);
  assert.equal(first.messages.length, 2);
  await commitCheckpoint(ctx, agent, first.messages[0], 60000);

  // Empty bucket: time alone cannot force a second notice.
  assert.equal((await preStepAt(preStep, agent, 100000)).messages.length, 1);
  assert.equal((await preStepAt(preStep, agent, 359999)).messages.length, 1);
  // The single token refunded by reminderRefillSeconds unblocks it exactly once.
  assert.equal((await preStepAt(preStep, agent, 360000)).messages.length, 2);
});

test("duplicate commit events do not double count", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  const first = await preStepAt(preStep, agent, 60000);
  assert.equal(first.messages.length, 2);
  const notice = first.messages[0];
  await commitCheckpoint(ctx, agent, notice, 60000);
  // A redelivered commit must find an empty slot and change nothing.
  await ctx.emit("session/event", agent.session, { type: "user/message", time: 61000, data: notice });

  assert.equal((await preStepAt(preStep, agent, 179999)).messages.length, 1);
  assert.equal((await preStepAt(preStep, agent, 180000)).messages.length, 2);
});

test("an outstanding proposal is dropped with the agent without injecting", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));

  const first = await preStepAt(preStep, agent, 60000);
  assert.equal(first.messages.length, 2);
  await ctx.emit("agent/disposed", { agent });

  const disposed = await preStepAt(preStep, agent, 1000000);
  assert.equal(disposed.messages.length, 1);
});

test("waterfall preserves other decision fields and message order", async () => {
  const { created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  const context = { source: { kind: "system-prompt" } };
  const nextDecision = {
    kind: "enter",
    messages: [context],
    startsRequestSeries: true,
    customField: 42,
  };
  const result = await at(60000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => nextDecision,
  ));
  assert.equal(result.kind, "enter");
  assert.equal(result.startsRequestSeries, true);
  assert.equal(result.customField, 42);
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[0].source.purpose, "checkpoint");
  assert.equal(result.messages[1], context);
});

test("subagents are excluded by default but can be enabled", async () => {
  const excluded = setup();
  const sub = createAgent(createSession({ origin: "subagent" }));
  await at(0, () => excluded.created({ agent: sub }));
  assert.equal(sub.injected.length, 0);
  const result = await at(1000000, () => excluded.preStep(
    { agent: sub, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 1);

  const included = setup({ includeSubagents: true });
  const sub2 = createAgent(createSession({ origin: "subagent" }));
  await at(0, () => included.created({ agent: sub2 }));
  assert.equal(sub2.injected.length, 1);
});

test("concurrent sessions keep independent silence state", async () => {
  const { ctx, created, preStep } = setup();
  const a = createAgent(createSession());
  const b = createAgent(createSession());
  await at(0, () => created({ agent: a }));
  await at(0, () => created({ agent: b }));
  await at(30000, () => ctx.emit("agent/assistant-stream", {
    agent: a,
    frame: { type: "chunk", time: 30000, chunk: { type: "text-delta", index: 0, text: "a" } },
  }));
  const run = (agent, now) => at(now, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal((await run(a, 60000)).messages.length, 1);
  assert.equal((await run(b, 60000)).messages.length, 2);
});

test("disposed agents stop receiving notices", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  await at(1000, () => ctx.emit("agent/disposed", { agent }));
  const result = await at(1000000, () => preStep(
    { agent, messages: [], signal: { aborted: false }, step: 2, turn: 1 },
    async () => decision([{ source: { kind: "system-prompt" } }]),
  ));
  assert.equal(result.messages.length, 1);
});

test("policy notice keeps a bounded summary for the context row", () => {
  const notice = createPolicyNotice(normalizeConfig());
  assert.ok(notice.source.summary.length <= 120);
  assert.ok(notice.content[0].text.length < 1200);
});

test("embeds the long-running-task skill through ctx.skills", () => {
  const ctx = createCtx();
  apply(ctx, {});
  const [skill] = ctx.skills.registrations;
  assert.equal(ctx.skills.registrations.length, 1);
  assert.equal(skill.name, "long-running-task");
  assert.equal(skill.source, "bundled");
  assert.ok(skill.description.length > 0);
  assert.ok(skill.content.includes("Long-Running Task"));
  assert.equal(skill.content.startsWith("---"), false);
  assert.ok(skill.content.includes("job_output"));
});

test("a missing skill body warns once and registers nothing", () => {
  const ctx = createCtx();
  const warnings = [];
  let injectCalls = 0;
  const originalInject = ctx.inject;
  ctx.inject = (names, callback) => {
    injectCalls += 1;
    return originalInject.call(ctx, names, callback);
  };
  ctx.logger = { warn: (message) => warnings.push(message) };

  assert.equal(readSkillBody(new URL("./missing-skill/SKILL.md", import.meta.url)), null);
  assert.doesNotThrow(() => installSkill(ctx, normalizeConfig(), null));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].length <= 200);
  assert.equal(injectCalls, 0);
  assert.deepEqual(ctx.skills.registrations, []);
});

test("a failing skill registration warns instead of throwing", () => {
  const ctx = createCtx();
  const warnings = [];
  ctx.logger = { warn: (message) => warnings.push(message) };
  ctx.skills.register = () => {
    throw new Error("registry unavailable");
  };

  assert.doesNotThrow(() => installSkill(ctx, normalizeConfig(), "long task body"));
  assert.equal(warnings.length, 1);
});

test("a failing skills inject warns instead of throwing", () => {
  const ctx = createCtx();
  const warnings = [];
  ctx.logger = { warn: (message) => warnings.push(message) };
  ctx.inject = () => {
    throw new Error("child context unavailable");
  };

  assert.doesNotThrow(() => installSkill(ctx, normalizeConfig(), "long task body"));
  assert.equal(warnings.length, 1);
});

test("apply never throws because of skill problems and needs no logger", () => {
  const brokenInject = createCtx();
  brokenInject.inject = () => {
    throw new Error("child context unavailable");
  };
  assert.doesNotThrow(() => apply(brokenInject, {}));

  const brokenRegistry = createCtx();
  brokenRegistry.skills.register = () => {
    throw new Error("registry unavailable");
  };
  assert.doesNotThrow(() => apply(brokenRegistry, {}));

  const mobile = createCtx();
  assert.doesNotThrow(() => apply(mobile, {}));
  assert.equal(mobile.skills.registrations.length, 1);
});

test("empty or filtered steps stay empty and uncommitted policy is retried", async () => {
  const { register, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => register({ agent }));
  assert.equal(agent.injected.length, 0);
  const messages = [userMessage()];
  const run = (step, admitted) => preStep(
    { agent, messages, step, signal: { aborted: false } },
    async () => decision(admitted),
  );
  assert.deepEqual(await run(1, []), decision());
  assert.deepEqual(await at(70000, () => run(2, [])), decision());
  for (let i = 0; i < 2; i++) {
    const result = await run(1, messages);
    assert.equal(result.messages[0].source.purpose, "policy");
    assert.equal(result.messages.length, 2);
  }
});

test("late stream and repeated steps cannot revive disposed state", async () => {
  const { ctx, created, preStep } = setup();
  const agent = createAgent(createSession());
  await at(0, () => created({ agent }));
  await ctx.emit("agent/disposed", { agent });
  await ctx.emit("agent/assistant-stream", { agent, frame: {
    type: "chunk", time: 1, chunk: { type: "text-delta", text: "late" },
  } });
  for (const now of [1000, 120000]) {
    assert.deepEqual(await at(now, () => preStep(
      { agent, messages: [], step: 2, signal: { aborted: false } },
      async () => decision(),
    )), decision());
  }
});
