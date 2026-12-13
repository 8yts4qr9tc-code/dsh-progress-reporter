/**
 * Codex-style progress reporting for DeepSeek Harness agents.
 *
 * The plugin never starts an LLM request on its own:
 * - it queues one short policy notice when an agent is created without one;
 * - it asks the running model for a concise update only at a safe pre-step
 *   boundary, after real user-visible text has been silent for too long.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export const name = "progress-reporter";
export const inject = [];

/** Durable producer identity; MessageSource is merge-extensible in dsh 0.2.2. */
const SOURCE_KIND = "progress-reporter";
const PACKAGE_NAME = "dsh-progress-reporter";
const POLICY_SUMMARY = "Codex-style progress policy / Codex 式进度规则";
const CHECKPOINT_SUMMARY = "Progress checkpoint requested / 已请求进度汇报";
const LEGACY_SOURCE_KIND = "plugin";
const SKILL_NAME = "long-running-task";
const SKILL_DESCRIPTION =
  "Run long builds, training, evaluation, data or remote jobs without blocking the conversation or guessing progress.";
const SKILL_WHEN_TO_USE =
  "Use when a command is expected to run for minutes or hours, or when the user asks to start training, evaluation, a server, or a remote job.";
const SKILL_FILE = new URL("../skills/long-running-task/SKILL.md", import.meta.url);

const DEFAULTS = Object.freeze({
  enabled: true,
  intervalSeconds: 60,
  minReportIntervalSeconds: 30,
  maxRemindersPerTurn: 3,
  backoffMultiplier: 2,
  includeSubagents: false,
});

function policyInstruction(intervalSeconds) {
  return [
    "Progress reporting policy / 进度汇报规则:",
    "Before starting a complex task, briefly state the plan. After a meaningful phase, a blocker, or a plan change, send 1-3 short sentences with what was done, what is happening now, and the next step.",
    `Do not leave the user without visible text for more than about ${intervalSeconds} seconds during long-running work.`,
    "For commands that may run for minutes (builds, training, remote jobs), start them as background jobs and report their real status with job_list/job_output instead of blocking silently.",
    "Simple questions need no plan or progress narration. Do not fabricate progress, metrics, or completion, and do not expose internal reasoning.",
    "Continue working automatically after an update unless the next action genuinely requires user input.",
  ].join("\n");
}

const SILENCE_CHECKPOINT_INSTRUCTION = [
  "Progress checkpoint / 进度检查点:",
  "The user has not received visible text for a while. Before the next tool call, send a concise update in the conversation language.",
  "Use 1-3 short bullets covering completed work, current work, and the next step or blocker. Report only facts you actually know.",
  "Then continue working automatically. Do not ask for confirmation unless the next action genuinely requires it.",
].join("\n");

function boundedInteger(value, fallback, minimum, maximum) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)));
}

export function normalizeConfig(config = {}) {
  const intervalSeconds = boundedInteger(
    config.intervalSeconds,
    DEFAULTS.intervalSeconds,
    15,
    3600,
  );
  return {
    enabled: config.enabled !== false,
    intervalSeconds,
    minReportIntervalSeconds: boundedInteger(
      config.minReportIntervalSeconds,
      DEFAULTS.minReportIntervalSeconds,
      5,
      3600,
    ),
    maxRemindersPerTurn: boundedInteger(
      config.maxRemindersPerTurn,
      DEFAULTS.maxRemindersPerTurn,
      1,
      10,
    ),
    backoffMultiplier: boundedInteger(
      config.backoffMultiplier,
      DEFAULTS.backoffMultiplier,
      1,
      4,
    ),
    includeSubagents: config.includeSubagents === true,
  };
}

export function hasVisibleAssistantText(message) {
  return Array.isArray(message?.content) && message.content.some((block) =>
    block?.type === "text" && typeof block.text === "string" && block.text.trim().length > 0,
  );
}

/** A live stream chunk counts only plain text: reasoning and tool arguments do not. */
export function isVisibleStreamChunk(chunk) {
  return chunk?.type === "text-delta"
    && typeof chunk.text === "string"
    && chunk.text.trim().length > 0;
}

function freshState(now = Date.now()) {
  return {
    lastVisibleAt: now,
    lastReminderAt: undefined,
    remindersThisTurn: 0,
    silentReminders: 0,
    policyPending: false,
  };
}

function resetOnUserTask(state, now = Date.now()) {
  state.lastVisibleAt = now;
  state.lastReminderAt = undefined;
  state.remindersThisTurn = 0;
  state.silentReminders = 0;
}

function noteVisibleText(state, time) {
  if (!Number.isFinite(time)) return;
  state.lastVisibleAt = Math.max(state.lastVisibleAt, time);
  state.lastReminderAt = undefined;
  state.silentReminders = 0;
}

/** Trim the YAML frontmatter; the registry expects the instruction body only. */
function stripFrontmatter(markdown) {
  if (!markdown.startsWith("---\n")) return markdown;
  const end = markdown.indexOf("\n---\n", 4);
  return end === -1 ? markdown : markdown.slice(end + 5);
}

/** The package's long-task skill, embedded through the public skills registry. */
function embeddedSkillBody() {
  try {
    const body = stripFrontmatter(readFileSync(SKILL_FILE, "utf8")).trim();
    return body.length === 0 ? null : body;
  } catch {
    return null;
  }
}

function isDirectUserMessage(message) {
  return message?.source?.kind === "user";
}

function isSubagent(agent) {
  return agent?.session?.header?.origin === "subagent";
}

function excluded(agent, config) {
  return !config.includeSubagents && isSubagent(agent);
}

export function shouldRequestProgress(state, config, now = Date.now()) {
  if (!config.enabled) return false;
  if (state.remindersThisTurn >= config.maxRemindersPerTurn) return false;
  const lastUserFacingActivity = Math.max(state.lastVisibleAt, state.lastReminderAt ?? 0);
  const factor = Math.pow(config.backoffMultiplier, state.silentReminders);
  const delay = Math.max(config.intervalSeconds, config.minReportIntervalSeconds) * 1000 * factor;
  return now - lastUserFacingActivity >= delay;
}

function createNotice(text, summary, purpose) {
  const content = Object.freeze([Object.freeze({ type: "text", text })]);
  const source = Object.freeze({
    kind: SOURCE_KIND,
    plugin: PACKAGE_NAME,
    form: "notice",
    summary,
    purpose,
  });
  return Object.freeze({ id: randomUUID(), role: "user", content, source });
}

export function createPolicyNotice(config = DEFAULTS) {
  return createNotice(policyInstruction(config.intervalSeconds), POLICY_SUMMARY, "policy");
}

export function createProgressNotice() {
  return createNotice(SILENCE_CHECKPOINT_INSTRUCTION, CHECKPOINT_SUMMARY, "checkpoint");
}

/** Whether a source belongs to this plugin's durable notices. */
function isPluginSource(source) {
  if (source === null || typeof source !== "object") return false;
  if (source.kind !== SOURCE_KIND && source.kind !== LEGACY_SOURCE_KIND) return false;
  return source.plugin === PACKAGE_NAME;
}

function isPolicyMessage(message) {
  const source = message?.source;
  if (!isPluginSource(source)) return false;
  if (source.purpose === "policy") return true;
  // Sessions created by 0.2.1-local.1 stored the policy with a generic
  // `plugin` kind and no purpose field; keep those sessions deduplicated.
  return source.kind === LEGACY_SOURCE_KIND
    && (source.summary === POLICY_SUMMARY
      || (typeof source.summary === "string" && source.summary.startsWith("Codex-style progress policy")));
}

/**
 * Read the derived history for an already-injected policy. On resume the
 * Session is seeded with its stored log before `agent/created` fires, so this
 * is the authoritative check that keeps a resumed session from growing a
 * second copy. Compaction folds the policy into a replacement summary, so the
 * same check also tells whether the policy still exists afterwards.
 */
export function sessionHasPolicy(session) {
  if (session === null || typeof session !== "object") return false;
  if (typeof session.deriveMessages !== "function") return false;
  try {
    return session.deriveMessages().some(isPolicyMessage);
  } catch {
    // A session that cannot derive history is left alone rather than
    // risking a duplicate injection.
    return true;
  }
}

/** Install progress checkpoint tracking for every top-level agent. */
export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig);
  const states = new WeakMap();
  const agentsBySession = new WeakMap();

  // Contribute the packaged long-task guidance through the public registry.
  // `skills.register()` is a runtime effect of this plugin context, so Cordis
  // removes it automatically when the plugin unloads. A disabled plugin must
  // contribute nothing, model-facing or otherwise, so it also skips the read.
  const skillBody = config.enabled ? embeddedSkillBody() : null;
  if (skillBody !== null && typeof ctx.inject === "function") {
    // The skills service may be provided after this plugin loads; a child
    // plugin keeps this entry pending until the registry is available.
    ctx.inject(["skills"], (skillsCtx) => {
      skillsCtx.skills.register({
        name: SKILL_NAME,
        description: SKILL_DESCRIPTION,
        whenToUse: SKILL_WHEN_TO_USE,
        content: skillBody,
        source: "bundled",
      });
    });
  }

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
    if (!config.enabled || excluded(agent, config)) return;
    if (sessionHasPolicy(agent.session)) return;
    agent.inject(createPolicyNotice(config));
  });

  ctx.on("agent/disposed", ({ agent }) => {
    agentsBySession.delete(agent.session);
    states.delete(agent);
  });

  ctx.on("agent/assistant-stream", ({ agent, frame }) => {
    if (frame?.type !== "chunk" || !isVisibleStreamChunk(frame.chunk)) return;
    if (!config.enabled || excluded(agent, config)) return;
    noteVisibleText(stateFor(agent), frame.time);
  });

  ctx.on("session/event", (session, event) => {
    const agent = agentsBySession.get(session);
    if (agent === undefined) return;
    if (!config.enabled || excluded(agent, config)) return;

    if (event.type === "assistant/message" && hasVisibleAssistantText(event.data.message)) {
      noteVisibleText(stateFor(agent), event.time);
      return;
    }

    // Compaction replaces the condensed span with one summary message; the
    // policy at the start of the session may be inside that span. The next
    // safe pre-step checks the derived history again and restores the policy
    // in the same request instead of starting an extra LLM request.
    if (event.type === "compaction/end" && !sessionHasPolicy(session)) {
      stateFor(agent).policyPending = true;
    }
  });

  ctx.on("agent/pre-step", async (payload, next) => {
    const decision = await next();
    const { agent, messages, signal, step } = payload;
    if (decision.kind === "reject" || signal.aborted) return decision;

    const state = stateFor(agent);
    const remembered = messages.some(isDirectUserMessage)
      || decision.messages.some(isDirectUserMessage);
    if (remembered) resetOnUserTask(state);

    if (excluded(agent, config)) return decision;

    // A turn whose first step admits no message is about to end without a
    // model call; never turn that boundary into a request for a notice.
    if (step === 1 && decision.messages.length === 0) return decision;

    const notices = [];
    if (state.policyPending) {
      if (sessionHasPolicy(agent.session)) {
        state.policyPending = false;
      } else {
        notices.push(createPolicyNotice(config));
        state.policyPending = false;
      }
    }

    if (config.enabled && shouldRequestProgress(state, config)) {
      notices.push(createProgressNotice());
      state.lastReminderAt = Date.now();
      state.remindersThisTurn += 1;
      state.silentReminders += 1;
    }

    if (notices.length === 0) return decision;
    return { ...decision, messages: [...notices, ...decision.messages] };
  });
}

export default apply;
