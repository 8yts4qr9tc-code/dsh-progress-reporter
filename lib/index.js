import z from "@deepseek-ai/schemastery";
import { createUserMessage } from "@deepseek-ai/dsh-llm";

export const name = "progress-reporter";
export const inject = [];

export const Config = z.object({
  enabled: z.boolean().default(true),
  intervalSeconds: z.number().min(15).max(3600).default(90),
  toolCallThreshold: z.number().min(1).max(100).default(6),
  minimumSteps: z.number().min(1).max(100).default(3),
  repeatAfterSteps: z.number().min(1).max(100).default(2),
  includeSubagents: z.boolean().default(false),
});

const DEFAULTS = Object.freeze({
  enabled: true,
  intervalSeconds: 90,
  toolCallThreshold: 6,
  minimumSteps: 3,
  repeatAfterSteps: 2,
  includeSubagents: false,
});

const PROGRESS_INSTRUCTION = [
  "Progress checkpoint / 进度检查点:",
  "Before making any further tool call, send the user a concise progress update in the conversation language.",
  "Use 2-4 short bullets covering: completed work, current work, and next step or blocker.",
  "Then continue working automatically. Do not ask for confirmation unless the next action genuinely requires it.",
].join("\n");

function boundedInteger(value, fallback, minimum, maximum) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)));
}

export function normalizeConfig(config = {}) {
  return {
    enabled: config.enabled !== false,
    intervalSeconds: boundedInteger(config.intervalSeconds, DEFAULTS.intervalSeconds, 15, 3600),
    toolCallThreshold: boundedInteger(config.toolCallThreshold, DEFAULTS.toolCallThreshold, 1, 100),
    minimumSteps: boundedInteger(config.minimumSteps, DEFAULTS.minimumSteps, 1, 100),
    repeatAfterSteps: boundedInteger(config.repeatAfterSteps, DEFAULTS.repeatAfterSteps, 1, 100),
    includeSubagents: config.includeSubagents === true,
  };
}

export function hasVisibleAssistantText(message) {
  return Array.isArray(message?.content) && message.content.some((block) =>
    block?.type === "text" && typeof block.text === "string" && block.text.trim().length > 0,
  );
}

function freshState(now = Date.now()) {
  return {
    lastVisibleAt: now,
    stepsSinceVisible: 0,
    toolCallsSinceVisible: 0,
    reminderAtStepCount: undefined,
  };
}

function resetState(state, now = Date.now()) {
  state.lastVisibleAt = now;
  state.stepsSinceVisible = 0;
  state.toolCallsSinceVisible = 0;
  state.reminderAtStepCount = undefined;
}

function isDirectUserMessage(message) {
  return message?.source?.kind === "user";
}

function isSubagent(agent) {
  return agent?.session?.header?.origin === "subagent";
}

export function shouldRequestProgress(state, config, now = Date.now()) {
  if (!config.enabled || state.stepsSinceVisible < config.minimumSteps) return false;

  const dueByTime = now - state.lastVisibleAt >= config.intervalSeconds * 1000;
  const dueByTools = state.toolCallsSinceVisible >= config.toolCallThreshold;
  if (!dueByTime && !dueByTools) return false;

  if (state.reminderAtStepCount === undefined) return true;
  return state.stepsSinceVisible - state.reminderAtStepCount >= config.repeatAfterSteps;
}

export function createProgressNotice() {
  return createUserMessage({
    content: [{ type: "text", text: PROGRESS_INSTRUCTION }],
    source: {
      kind: "plugin",
      plugin: "dsh-progress-reporter",
      form: "notice",
      summary: "Progress checkpoint requested / 已请求进度汇报",
    },
  });
}

/** Install progress checkpoint tracking for every top-level agent. */
export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig);
  const states = new WeakMap();
  const agentsBySession = new WeakMap();

  function stateFor(agent) {
    let state = states.get(agent);
    if (state === undefined) {
      state = freshState();
      states.set(agent, state);
    }
    return state;
  }

  ctx.on("agent/created", ({ agent }) => {
    agentsBySession.set(agent.session, agent);
    states.set(agent, freshState());
  });

  ctx.on("agent/disposed", ({ agent }) => {
    agentsBySession.delete(agent.session);
    states.delete(agent);
  });

  ctx.on("session/event", (session, event) => {
    const agent = agentsBySession.get(session);
    if (agent === undefined) return;
    const state = stateFor(agent);

    if (event.type === "tool/call") {
      state.toolCallsSinceVisible += 1;
      return;
    }

    if (event.type === "assistant/message" && hasVisibleAssistantText(event.data.message)) {
      resetState(state, event.time);
    }
  });

  ctx.on("agent/pre-step", async ({ agent, messages, signal }, next) => {
    const decision = await next();
    if (decision.kind === "reject" || signal.aborted) return decision;

    const state = stateFor(agent);
    if (messages.some(isDirectUserMessage) || decision.messages.some(isDirectUserMessage)) {
      resetState(state);
      return decision;
    }

    if (!config.includeSubagents && isSubagent(agent)) return decision;

    state.stepsSinceVisible += 1;
    if (!shouldRequestProgress(state, config)) return decision;

    state.reminderAtStepCount = state.stepsSinceVisible;
    return {
      kind: "enter",
      messages: [...decision.messages, createProgressNotice()],
    };
  });
}

export default apply;
