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
  return {
    session: { header: origin === undefined ? {} : { origin } },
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
    toolCallThreshold: 100,
    minimumSteps: 3,
    repeatAfterSteps: 2,
    includeSubagents: false,
  });
});

test("recognizes visible assistant text but ignores reasoning-only output", () => {
  assert.equal(hasVisibleAssistantText({ content: [{ type: "reasoning", text: "thinking" }] }), false);
  assert.equal(hasVisibleAssistantText({ content: [{ type: "text", text: "进度更新" }] }), true);
});

test("requests progress when either threshold is reached", () => {
  const config = normalizeConfig({ intervalSeconds: 15, toolCallThreshold: 2, minimumSteps: 1 });
  const base = { lastVisibleAt: 1_000, stepsSinceVisible: 1, toolCallsSinceVisible: 2 };
  assert.equal(shouldRequestProgress(base, config, 2_000), true);
  assert.equal(shouldRequestProgress({ ...base, toolCallsSinceVisible: 0 }, config, 16_000), true);
});

test("injects a checkpoint after repeated tool calls", async () => {
  const app = harness({ intervalSeconds: 3600, toolCallThreshold: 2, minimumSteps: 1 });
  const target = agent();
  app.emit("agent/created", { agent: target });
  app.emit("session/event", target.session, { type: "tool/call", time: 1, data: {} });
  app.emit("session/event", target.session, { type: "tool/call", time: 2, data: {} });

  const decision = await app.preStep(payload(target));
  assert.equal(decision.messages.length, 1);
  assert.equal(decision.messages[0].source.kind, "plugin");
  assert.equal(decision.messages[0].source.plugin, "dsh-progress-reporter");
});

test("visible text resets counters and prevents an immediate reminder", async () => {
  const app = harness({ intervalSeconds: 3600, toolCallThreshold: 1, minimumSteps: 1 });
  const target = agent();
  app.emit("agent/created", { agent: target });
  app.emit("session/event", target.session, { type: "tool/call", time: 1, data: {} });
  app.emit("session/event", target.session, {
    type: "assistant/message",
    time: Date.now(),
    data: { message: { content: [{ type: "text", text: "still working" }] } },
  });

  const decision = await app.preStep(payload(target));
  assert.equal(decision.messages.length, 0);
});

test("direct user input and subagents are not interrupted", async () => {
  const app = harness({ intervalSeconds: 15, toolCallThreshold: 1, minimumSteps: 1 });
  const child = agent("subagent");
  app.emit("agent/created", { agent: child });
  app.emit("session/event", child.session, { type: "tool/call", time: 1, data: {} });
  assert.equal((await app.preStep(payload(child))).messages.length, 0);

  const top = agent();
  app.emit("agent/created", { agent: top });
  app.emit("session/event", top.session, { type: "tool/call", time: 1, data: {} });
  const userMessage = { source: { kind: "user" }, content: [{ type: "text", text: "continue" }] };
  assert.equal((await app.preStep(payload(top, [userMessage]))).messages.length, 1);
});
