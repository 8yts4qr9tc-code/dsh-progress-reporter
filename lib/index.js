import { randomUUID } from "node:crypto";

export const name = "progress-reporter";
export const inject = [];

const DEFAULTS = Object.freeze({
  enabled: true,
  intervalSeconds: 60,
  includeSubagents: false,
});

function policyInstruction(intervalSeconds) {
  return [
    "Progress reporting policy / 进度汇报规则:",
    "Keep the user informed during long-running work without narrating every routine operation.",
    "Send a concise update when you complete a meaningful phase, encounter a blocker, need a user decision, or are about to begin work that may take a while.",
    `When possible, do not leave the user without visible text for more than about ${intervalSeconds} seconds.`,
    "Do not use a fixed number of tool calls as a reporting trigger.",
    "Continue working automatically after an update unless the next action genuinely requires user input.",
  ].join("\n");
}

const SILENCE_CHECKPOINT_INSTRUCTION = [
  "Progress checkpoint / 进度检查点:",
  "The user has not received visible text for the configured interval. Before making any further tool call, send a concise progress update in the conversation language.",
  "Use 1-3 short bullets covering completed work, current work, and the next step or blocker.",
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
    lastReminderAt: undefined,
  };
}

function resetState(state, now = Date.now()) {
  state.lastVisibleAt = now;
  state.lastReminderAt = undefined;
}

function isDirectUserMessage(message) {
  return message?.source?.kind === "user";
}

function isSubagent(agent) {
  return agent?.session?.header?.origin === "subagent";
}

export function shouldRequestProgress(state, config, now = Date.now()) {
  if (!config.enabled) return false;
  const lastUserFacingActivity = Math.max(state.lastVisibleAt, state.lastReminderAt ?? 0);
  return now - lastUserFacingActivity >= config.intervalSeconds * 1000;
}

function createNotice(text, summary) {
  const content = Object.freeze([Object.freeze({ type: "text", text })]);
  const source = Object.freeze({
      kind: "plugin",
      plugin: "dsh-progress-reporter",
      form: "notice",
      summary,
  });
  return Object.freeze({ id: randomUUID(), role: "user", content, source });
}

export function createPolicyNotice(config = DEFAULTS) {
  return createNotice(
    policyInstruction(config.intervalSeconds),
    "Codex-style progress policy / Codex 式进度规则",
  );
}

export function createProgressNotice() {
  return createNotice(
    SILENCE_CHECKPOINT_INSTRUCTION,
    "Progress checkpoint requested / 已请求进度汇报",
  );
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

  ctx.on("agent/session-start", ({ agent }) => {
    if (!config.enabled || (!config.includeSubagents && isSubagent(agent))) return;
    agent.inject(createPolicyNotice(config));
  });

  ctx.on("session/event", (session, event) => {
    const agent = agentsBySession.get(session);
    if (agent === undefined) return;
    const state = stateFor(agent);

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

    if (!shouldRequestProgress(state, config)) return decision;

    state.lastReminderAt = Date.now();
    return {
      kind: "enter",
      messages: [...decision.messages, createProgressNotice()],
    };
  });
}

export default apply;
