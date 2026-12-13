/**
 * Codex-style progress reporting for DeepSeek Harness agents.
 *
 * The plugin never starts an LLM request on its own:
 * - it adds policy only to an admitted request when missing;
 * - it asks the running model for a concise update only at a safe pre-step
 *   boundary, after real user-visible text has been silent for too long.
 *
 * A checkpoint moves through three stages:
 * 1. proposed — a pre-step prepends the notice and remembers
 *    `state.pendingCheckpoint`; nothing is counted yet;
 * 2. committed — the host emits `session/event` `user/message` for that exact
 *    notice, or the derived session log already contains it; the per-turn
 *    budget advances exactly once;
 * 3. answered — visible assistant text resets silence and backoff.
 *
 * A proposal the host discards (cancelled request, or a later waterfall
 * listener dropping it from the inbox) consumes no budget and is retried at
 * the next pre-step. Only a committed notice spends a reminder.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export const name = "progress-reporter";
export const inject = [];

/** Durable producer identity; MessageSource is merge-extensible in dsh 0.3. */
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
    "For commands that may run for minutes (builds, training, remote jobs), use run_in_background when available and report their real status with job_list/job_output instead of blocking silently.",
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
    // This is a floor, not a hard cap. shouldRequestProgress() computes
    // delay = max(intervalSeconds, minReportIntervalSeconds) *
    // backoffMultiplier ** silentReminders, so every committed checkpoint
    // doubles the wait at the default multiplier.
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
    pendingCheckpoint: undefined,
  };
}

function resetOnUserTask(state, now = Date.now()) {
  state.lastVisibleAt = now;
  state.lastReminderAt = undefined;
  state.remindersThisTurn = 0;
  state.silentReminders = 0;
  state.pendingCheckpoint = undefined;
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

/** Read the packaged long-task skill body; null when it is missing or empty. */
export function readSkillBody(fileUrl = SKILL_FILE) {
  try {
    const body = stripFrontmatter(readFileSync(fileUrl, "utf8")).trim();
    return body.length === 0 ? null : body;
  } catch {
    return null;
  }
}

const SKILL_WARNING =
  "dsh-progress-reporter: bundled long-running-task skill unavailable or not registered; continuing without it.";

/**
 * Contribute the package's long-task skill through the public skills registry.
 * Skill problems must never break plugin loading: a missing body or a broken
 * logger/inject/register implementation logs one bounded warning instead.
 */
export function installSkill(ctx, config, body = undefined) {
  if (!config?.enabled) return;
  const content = body === undefined ? readSkillBody() : body;

  let warned = false;
  const warn = () => {
    if (warned) return;
    warned = true;
    try {
      ctx.logger?.warn?.(SKILL_WARNING);
    } catch {
      // Hosts without a logger (or with a broken one) still load the plugin.
    }
  };

  if (typeof content !== "string" || content.length === 0) {
    warn();
    return;
  }

  const register = (skillsCtx) => {
    try {
      const skills = skillsCtx?.skills;
      if (skills === null || typeof skills !== "object"
        || typeof skills.register !== "function") {
        warn();
        return;
      }
      skills.register({
        name: SKILL_NAME,
        description: SKILL_DESCRIPTION,
        whenToUse: SKILL_WHEN_TO_USE,
        content,
        source: "bundled",
      });
    } catch {
      warn();
    }
  };

  if (typeof ctx.inject !== "function") {
    warn();
    return;
  }
  try {
    // The skills service may be provided after this plugin loads; a child
    // plugin keeps this entry pending until the registry is available.
    ctx.inject(["skills"], register);
  } catch {
    warn();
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
  // Never propose a second checkpoint while one is outstanding: the first
  // proposal may still be committed (or reconciled) by the host.
  if (state.pendingCheckpoint) return false;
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

function isCheckpointMessage(message) {
  const source = message?.source;
  return isPluginSource(source) && source.purpose === "checkpoint";
}

/**
 * Advance the per-turn budget exactly once for a checkpoint the host really
 * committed to the session log. `pendingCheckpoint` is cleared here, so a
 * duplicate commit event or a reconciliation pass cannot count twice.
 */
function commitCheckpoint(state, time) {
  state.lastReminderAt = Number.isFinite(time) ? time : Date.now();
  state.remindersThisTurn += 1;
  state.silentReminders += 1;
  state.pendingCheckpoint = undefined;
}

/**
 * Settle an outstanding proposal at the next pre-step. The commit event may be
 * lost, so the derived session log is the fallback source of truth. A notice
 * absent from the log was discarded: free the slot without touching counters
 * so the caller can propose again in the same step. An unreadable log is
 * treated as committed rather than risking repeated model-visible notices.
 */
function reconcileCheckpoint(state, session) {
  const pending = state.pendingCheckpoint;
  if (!pending) return;
  let messages;
  try {
    if (session === null || typeof session !== "object"
      || typeof session.deriveMessages !== "function") {
      commitCheckpoint(state, pending.at);
      return;
    }
    messages = session.deriveMessages();
  } catch {
    commitCheckpoint(state, pending.at);
    return;
  }
  if (!Array.isArray(messages)) {
    commitCheckpoint(state, pending.at);
    return;
  }
  // `pending.id` is the UUID this plugin generated for the notice, so the id
  // alone identifies the committed copy in the host's derived log.
  if (messages.some((message) => message?.id === pending.id)) {
    // `at` is the proposal time: the closest available commit timestamp when
    // the host's `session/event` never reached this plugin.
    commitCheckpoint(state, pending.at);
    return;
  }
  state.pendingCheckpoint = undefined;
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
  // contribute nothing, model-facing or otherwise, so installSkill() returns
  // before reading the file in that case.
  installSkill(ctx, config);

  ctx.on("agent/created", ({ agent }) => {
    if (!config.enabled || excluded(agent, config)) return;
    agentsBySession.set(agent.session, agent);
    const state = freshState();
    state.policyPending = !sessionHasPolicy(agent.session);
    states.set(agent, state);
  });

  ctx.on("agent/disposed", ({ agent }) => {
    agentsBySession.delete(agent.session);
    states.delete(agent);
  });

  ctx.on("agent/assistant-stream", ({ agent, frame }) => {
    if (frame?.type !== "chunk" || !isVisibleStreamChunk(frame.chunk)) return;
    const state = states.get(agent);
    if (state) noteVisibleText(state, frame.time);
  });

  ctx.on("session/event", (session, event) => {
    const agent = agentsBySession.get(session);
    const state = states.get(agent);
    if (!state) return;
    // A later waterfall listener or cancellation can discard a proposal.
    // Only a committed notice completes policy delivery.
    if (event.type === "user/message" && isPolicyMessage(event.data)) {
      state.policyPending = false;
    }

    // The pre-step only proposes the checkpoint. Counters advance here, when
    // the host confirms this exact notice was committed to the session log.
    if (event.type === "user/message"
      && state.pendingCheckpoint
      && isCheckpointMessage(event.data)
      && event.data.id === state.pendingCheckpoint.id) {
      commitCheckpoint(state, event.time);
    }

    if (event.type === "assistant/message" && hasVisibleAssistantText(event.data.message)) {
      noteVisibleText(state, event.time);
      return;
    }

    // Compaction replaces the condensed span with one summary message; the
    // policy at the start of the session may be inside that span. The next
    // safe pre-step checks the derived history again and restores the policy
    // in the same request instead of starting an extra LLM request.
    if (event.type === "compaction/end") {
      state.policyPending = true;
    }
  });

  ctx.on("agent/pre-step", async (payload, next) => {
    const decision = await next();
    const { agent, messages, signal, step } = payload;
    if (decision.kind === "reject" || signal.aborted) return decision;

    const state = states.get(agent);
    if (!state) return decision;
    // Match the host model-selection guard. A filtered final inbox must
    // never turn an otherwise finished turn into another model request.
    if (!decision.messages.length && (step === 1 || messages.length)) return decision;
    if (decision.messages.some(isDirectUserMessage)) resetOnUserTask(state);

    // A proposal whose commit confirmation never arrived is settled from the
    // session log here, before the policy and checkpoint decisions below.
    if (state.pendingCheckpoint) reconcileCheckpoint(state, agent.session);

    const notices = [];
    if (state.policyPending) {
      if (sessionHasPolicy(agent.session)) state.policyPending = false;
      else if (!decision.messages.some(isPolicyMessage)) notices.push(createPolicyNotice(config));
    }

    if (shouldRequestProgress(state, config)) {
      const notice = createProgressNotice();
      notices.push(notice);
      // Proposal only: the budget moves when this id is committed.
      state.pendingCheckpoint = { id: notice.id, at: Date.now() };
    }

    if (notices.length === 0) return decision;
    return { ...decision, messages: [...notices, ...decision.messages] };
  });
}

export default apply;
