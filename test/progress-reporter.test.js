import test from "node:test";
import assert from "node:assert/strict";
import {
  apply,
  hasVisibleAssistantText,
  normalizeConfig,
  shouldRequestProgress,
} from "../lib/index.js";

function harness(config = {}) {
  const handlers = new Map();
  const ctx = {
    on(event, handler) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
  };
  apply(ctx, config);

  return {
    emit(event, ...args) {
      for (const handler of handlers.get(event) ?? []) handler(...args);
    },
    async preStep(payload, decision = { kind: "enter", messages: payload.messages }) {
      const [handler] = handlers.get("agent/pre-step") ?? [];
      assert.ok(handler, "pre-step handler should be registered");
      return handler(payload, async () => decision);
    },
  };
}

function agent(origin) {
  const injected = [];
  return {
    session: { header: origin === undefined ? {} : { origin } },
    injected,
    inject(message) {
      injected.push(message);
    },
  };
}

function payload(target, messages = []) {
  return {
    agent: target,
    messages,
    turn: 1,
    step: 1,
    signal: new AbortController().signal,
  };
}

test("normalizes unsafe or missing configuration", () => {
  assert.deepEqual(normalizeConfig({ intervalSeconds: 2, toolCallThreshold: 999 }), {
    enabled: true,
    intervalSeconds: 15,
    includeSubagents: false,
  });
});

test("recognizes visible assistant text but ignores reasoning-only output", () => {
  assert.equal(hasVisibleAssistantText({ content: [{ type: "reasoning", text: "thinking" }] }), false);
  assert.equal(hasVisibleAssistantText({ content: [{ type: "text", text: "进度更新" }] }), true);
});

test("requests progress only after the configured silence interval", () => {
  const config = normalizeConfig({ intervalSeconds: 15 });
  const state = { lastVisibleAt: 1_000, lastReminderAt: undefined };
  assert.equal(shouldRequestProgress(state, config, 15_999), false);
  assert.equal(shouldRequestProgress(state, config, 16_000), true);
  assert.equal(shouldRequestProgress({ ...state, lastReminderAt: 10_000 }, config, 24_999), false);
  assert.equal(shouldRequestProgress({ ...state, lastReminderAt: 10_000 }, config, 25_000), true);
});

test("injects Codex-style reporting policy when a top-level agent is created", () => {
  const app = harness({ intervalSeconds: 60 });
  const target = agent();
  app.emit("agent/created", { agent: target, source: "startup" });

  assert.equal(target.injected.length, 1);
  assert.match(target.injected[0].content[0].text, /meaningful phase/);
  assert.match(target.injected[0].content[0].text, /fixed number of tool calls/);
});

test("does not inject the reporting policy into subagents by default", () => {
  const app = harness({ intervalSeconds: 60 });
  const child = agent("subagent");
  app.emit("agent/created", { agent: child, source: "startup" });
  assert.equal(child.injected.length, 0);
});

test("tool-call count never triggers a checkpoint", async () => {
  const app = harness({ intervalSeconds: 3600 });
  const target = agent();
  app.emit("agent/created", { agent: target });
  for (let index = 0; index < 100; index += 1) {
    app.emit("session/event", target.session, { type: "tool/call", time: index, data: {} });
  }

  const decision = await app.preStep(payload(target));
  assert.equal(decision.messages.length, 0);
});

test("injects a checkpoint after the silence interval", async () => {
  const app = harness({ intervalSeconds: 15 });
  const target = agent();
  app.emit("agent/created", { agent: target });
  app.emit("session/event", target.session, {
    type: "assistant/message",
    time: Date.now() - 16_000,
    data: { message: { content: [{ type: "text", text: "starting" }] } },
  });

  const decision = await app.preStep(payload(target));
  assert.equal(decision.messages.length, 1);
  assert.equal(decision.messages[0].source.kind, "plugin");
  assert.equal(decision.messages[0].source.plugin, "dsh-progress-reporter");
});

test("visible text resets the silence timer and prevents an immediate reminder", async () => {
  const app = harness({ intervalSeconds: 15 });
  const target = agent();
  app.emit("agent/created", { agent: target });
  app.emit("session/event", target.session, {
    type: "assistant/message",
    time: Date.now(),
    data: { message: { content: [{ type: "text", text: "still working" }] } },
  });

  const decision = await app.preStep(payload(target));
  assert.equal(decision.messages.length, 0);
});

test("direct user input and subagents are not interrupted", async () => {
  const app = harness({ intervalSeconds: 15 });
  const child = agent("subagent");
  app.emit("agent/created", { agent: child });
  app.emit("session/event", child.session, {
    type: "assistant/message",
    time: Date.now() - 16_000,
    data: { message: { content: [{ type: "text", text: "starting" }] } },
  });
  assert.equal((await app.preStep(payload(child))).messages.length, 0);

  const top = agent();
  app.emit("agent/created", { agent: top });
  app.emit("session/event", top.session, {
    type: "assistant/message",
    time: Date.now() - 16_000,
    data: { message: { content: [{ type: "text", text: "starting" }] } },
  });
  const userMessage = { source: { kind: "user" }, content: [{ type: "text", text: "continue" }] };
  assert.equal((await app.preStep(payload(top, [userMessage]))).messages.length, 1);
});
