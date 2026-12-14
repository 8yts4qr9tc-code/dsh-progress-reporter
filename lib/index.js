/**
 * Codex-style progress reporting for DeepSeek Harness agents (0.3.0-rc.4).
 *
 * The plugin never starts an LLM request on its own:
 * - it adds a versioned policy only to an admitted request when that version is
 *   still missing from the derived session history;
 * - it asks the running model for a concise update only at a safe pre-step
 *   boundary, when visible assistant text has been silent long enough.
 *
 * A checkpoint moves through these stages:
 * 1. PROPOSED — a pre-step prepends the notice and remembers
 *    `state.pendingCheckpoint`; nothing is counted and no token is spent;
 * 2. COMMITTED — the host emits `session/event` `user/message` for that exact
 *    notice, or the derived session log already contains it; exactly one token
 *    is spent here;
 * 3. AWAITING_RESPONSE / ANSWERED / UNANSWERED — the response of the same turn
 *    and step either produced visible text or finished without it. Delivery
 *    evidence (`awaiting.delivery`: confirmed | unknown) and response evidence
 *    are kept apart: only a confirmed delivery followed by a correlated,
 *    normally completed, text-free durable `assistant/message` is UNANSWERED;
 * 4. DISCARDED / UNKNOWN — a proposal the host dropped costs nothing; one whose
 *    delivery cannot be decided keeps its token reserved so it is never
 *    double-spent, and is reported as UNKNOWN rather than as model noncompliance.
 *
 * Budget is a token bucket, not a per-turn hard cap: capacity
 * `reminderBucketCapacity`, one token refunded every `reminderRefillSeconds`.
 * A long turn therefore keeps a bounded, self-renewing reminder supply.
 *
 * The plugin also never trusts `agent/created` alone. Per-agent state is created
 * lazily, because a reloaded plugin (HMR profile recomposition, rc.1 defect)
 * would otherwise keep returning early for every agent that already existed and
 * go permanently silent without any user-visible failure.
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export const name = "progress-reporter";
export const inject = [];

/** Durable producer identity; MessageSource is merge-extensible in dsh 0.3. */
const SOURCE_KIND = "progress-reporter";
const LEGACY_SOURCE_KIND = "plugin";
const PACKAGE_NAME = "dsh-progress-reporter";
/** Bumped whenever the wording below changes materially. */
export const POLICY_VERSION = 3;
const POLICY_SUMMARY = "Progress reporting policy / 进度汇报规则";
const CHECKPOINT_SUMMARY = "Progress checkpoint requested / 已请求进度汇报";
const CHECKPOINT_SUMMARY_ESCALATED = "Progress checkpoint escalated / 进度汇报已升级";
const SKILL_NAME = "long-running-task";
const SKILL_DESCRIPTION =
  "Run long builds, training, evaluation, data or remote jobs without blocking the conversation or guessing progress.";
const SKILL_WHEN_TO_USE =
  "Use when a command is expected to run for minutes or hours, or when the user asks to start training, evaluation, a server, or a remote job.";
const SKILL_FILE = new URL("../skills/long-running-task/SKILL.md", import.meta.url);

export const DEFAULTS = Object.freeze({
  enabled: true,
  intervalSeconds: 60,
  minReportIntervalSeconds: 30,
  backoffMultiplier: 2,
  maxBackoffSeconds: 300,
  reminderBucketCapacity: 3,
  reminderRefillSeconds: 300,
  toolStepAccelerator: 6,
  includeSubagents: false,
  debugTrace: false,
  debugMaxEvents: 200,
  legacyReminderCap: false,
});

/** rc.1 and older carried a permanent per-turn cap. Parsed, deprecated, off. */
export const DEPRECATED_DEFAULTS = Object.freeze({ maxRemindersPerTurn: 3 });

/** One new user task may top the bucket up to this many tokens, with a cooldown. */
const NEW_TASK_FLOOR_TOKENS = 1;
const NEW_TASK_FLOOR_COOLDOWN_MS = 300_000;
/** Bounded bookkeeping, so state never grows with the session. */
const SEEN_USER_MESSAGE_LIMIT = 64;
const DEBUG_WINDOW_MS = 60_000;
const DEBUG_LINES_PER_WINDOW = 40;

function policyInstruction(config) {
  const seconds = config?.intervalSeconds ?? DEFAULTS.intervalSeconds;
  return [
    "Progress reporting policy / 进度汇报规则:",
    "Before a complex task, briefly state the plan.",
    "During execution, report meaningful milestones, problems, fixes, and state changes in 1-3 concise sentences of visible assistant text in the conversation language (not reasoning or tool arguments).",
    "For long training, evaluation, remote jobs, or polling, report verified progress, key metrics, anomalies, phase changes, and next actions when useful.",
    `Aim not to leave the user without visible text for more than ~${seconds} seconds while running.`,
    "Use run_in_background for multi-minute commands and check them with job_list/job_output instead of blocking silently.",
    "A request for a final report does not by itself prohibit concise interim updates; a request for no fixed schedule means report at milestones rather than by the clock — neither means silence.",
    "If the user explicitly asked for no interim updates, respect that and stay silent until the final report.",
    "After an update, continue without waiting for confirmation unless input is needed. Never fabricate progress or expose reasoning. Simple tasks need no narration.",
  ].join("\n");
}

const SILENCE_CHECKPOINT_INSTRUCTION = [
  "Progress checkpoint / 进度检查点:",
  "The user has not received a visible progress update for some time.",
  "Before your next tool call, write 1-3 short sentences in visible assistant text describing the most meaningful verified progress, current state, blocker, or next action.",
  "Use the conversation language. Do not put the update only in reasoning or a tool title.",
  "Then continue the task without waiting for a reply. Report only facts you actually know.",
  "If the user explicitly asked for no interim updates, skip this update and keep working.",
].join("\n");

const ESCALATED_CHECKPOINT_INSTRUCTION = [
  "Progress checkpoint / 进度检查点 (escalated):",
  "No visible assistant progress update has been observed after the previous progress checkpoint.",
  "Before making another tool call, first emit 1-2 concise sentences of user-visible assistant text covering the latest verified milestone, problem, or current task state.",
  "A final report is still required when the work is done, but it does not replace meaningful interim communication.",
  "If the user explicitly asked for no interim updates, skip this update and keep working.",
  "Continue executing immediately after the update. Do not expose reasoning, fabricate metrics, or ask for unnecessary confirmation.",
].join("\n");

function boundedNumber(value, fallback, minimum, maximum) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, value));
}

function boundedInteger(value, fallback, minimum, maximum) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)));
}

export function normalizeConfig(config = {}) {
  const safe = config !== null && typeof config === "object" ? config : {};
  const minReportIntervalSeconds = boundedInteger(
    safe.minReportIntervalSeconds,
    DEFAULTS.minReportIntervalSeconds,
    5,
    3600,
  );
  const intervalSeconds = boundedInteger(
    safe.intervalSeconds,
    DEFAULTS.intervalSeconds,
    15,
    3600,
  );
  const legacyReminderCap = safe.legacyReminderCap === true;
  return {
    enabled: safe.enabled !== false,
    intervalSeconds,
    minReportIntervalSeconds,
    backoffMultiplier: boundedNumber(safe.backoffMultiplier, DEFAULTS.backoffMultiplier, 1, 4),
    // The cap is clamped to at least the base interval so backoff can never
    // invert: a 300 s cap with a 600 s base still waits 600 s.
    maxBackoffSeconds: boundedInteger(
      safe.maxBackoffSeconds,
      DEFAULTS.maxBackoffSeconds,
    15,
      86_400,
    ),
    reminderBucketCapacity: boundedInteger(
      safe.reminderBucketCapacity,
      DEFAULTS.reminderBucketCapacity,
      0,
      20,
    ),
    reminderRefillSeconds: boundedInteger(
      safe.reminderRefillSeconds,
      DEFAULTS.reminderRefillSeconds,
      30,
      86_400,
    ),
    toolStepAccelerator: boundedInteger(
      safe.toolStepAccelerator,
      DEFAULTS.toolStepAccelerator,
      0,
      200,
    ),
    includeSubagents: safe.includeSubagents === true,
    debugTrace: safe.debugTrace === true,
    debugMaxEvents: boundedInteger(safe.debugMaxEvents, DEFAULTS.debugMaxEvents, 10, 2000),
    // Explicit opt-in only: restores the rc.1 permanent per-turn cap for hosts
    // that intentionally want the old behaviour.
    legacyReminderCap,
    maxRemindersPerTurn: boundedInteger(
      safe.maxRemindersPerTurn,
      DEPRECATED_DEFAULTS.maxRemindersPerTurn,
      1,
      10,
    ),
  };
}

/** Whether the given raw config still carries the deprecated rc.1 field. */
export function hasDeprecatedReminderCap(config) {
  return config !== null && typeof config === "object"
    && Object.hasOwn(config, "maxRemindersPerTurn");
}

/**
 * Whether a piece of text carries information a user can read. Whitespace, pure
 * punctuation ("。", "!", "...", "———") and control fragments are not progress
 * reports. Any letter or digit in any script counts, so short Chinese ("已完成"),
 * short English ("OOM!") and bare metrics ("112/500") all qualify; there is
 * deliberately no length threshold.
 */
export function isMeaningfulText(text) {
  if (typeof text !== "string" || text.length === 0) return false;
  // Drop C0/C1 control characters before the Unicode category test.
  const stripped = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  if (stripped.trim().length === 0) return false;
  return /[\p{L}\p{N}]/u.test(stripped);
}

/** A message with any meaningful text block counts as user-visible feedback. */
export function hasVisibleAssistantText(message) {
  if (!Array.isArray(message?.content)) return false;
  return message.content.some((block) =>
    block?.type === "text" && isMeaningfulText(block.text));
}

/** A live stream chunk counts only plain text: reasoning and tool arguments do not. */
export function isVisibleStreamChunk(chunk) {
  return chunk?.type === "text-delta" && isMeaningfulText(chunk.text);
}

/** Whether one assistant message is a tool-only step (no visible text at all). */
export function isToolOnlyAssistantMessage(message) {
  if (!Array.isArray(message?.content)) return false;
  if (hasVisibleAssistantText(message)) return false;
  return message.content.some((block) =>
    block?.type === "tool-call" || block?.type === "tool_use" || block?.type === "tool_result");
}

function freshState(now = Date.now(), config = DEFAULTS) {
  return {
    lastVisibleAt: now,
    lastReminderAt: undefined,
    /** Fractional token balance; one integral token buys one checkpoint. */
    tokens: config.reminderBucketCapacity,
    lastRefillAt: now,
    /** Committed checkpoints with no visible text in between: drives backoff. */
    silentReminders: 0,
    /**
     * Responses that were reliably correlated to a checkpoint, completed
     * normally, and produced no visible text. Proposals, commits with an
     * unknown outcome, failures, retries and cancellations never land here.
     */
    consecutiveUnanswered: 0,
    /** Completed model steps that produced tool calls only. */
    silentToolSteps: 0,
    /** Deprecated rc.1 counter, only read in legacyReminderCap mode. */
    remindersThisTurn: 0,
    policyPending: false,
    pendingCheckpoint: undefined,
    awaiting: undefined,
    /** Wall clock of the last new-task floor grant. */
    floorAt: undefined,
    /** Bounded, ordered ids of user messages already counted as tasks. */
    seenUserMessages: [],
    lastDecision: undefined,
    lazyCreated: false,
  };
}

/**
 * Advance the token bucket by elapsed wall-clock time. A backwards clock never
 * refunds tokens: the reference point is only ever moved forward.
 */
export function refillBudget(state, config, now = Date.now()) {
  const capacity = config.reminderBucketCapacity;
  if (!Number.isFinite(state.tokens)) state.tokens = capacity;
  if (!Number.isFinite(state.lastRefillAt)) {
    state.lastRefillAt = now;
    return state.tokens;
  }
  if (!Number.isFinite(now) || now <= state.lastRefillAt) {
    // Clock rollback (or an identical timestamp): keep the later reference so
    // the elapsed interval is not counted twice once the clock catches up.
    if (Number.isFinite(now)) state.lastRefillAt = Math.max(state.lastRefillAt, now);
    state.tokens = Math.min(capacity, state.tokens);
    return state.tokens;
  }
  const refillMs = Math.max(1, config.reminderRefillSeconds) * 1000;
  const elapsed = now - state.lastRefillAt;
  state.tokens = Math.min(capacity, state.tokens + elapsed / refillMs);
  state.lastRefillAt = now;
  return state.tokens;
}

/**
 * Exponential backoff, capped by `maxBackoffSeconds` and never below the base
 * interval. The exponent is bounded so an absurd `silentReminders` value cannot
 * produce Infinity or a meaningless wait.
 */
export function backoffDelayMs(state, config) {
  const baseMs = Math.max(config.intervalSeconds, config.minReportIntervalSeconds) * 1000;
  const capMs = Math.max(baseMs, config.maxBackoffSeconds * 1000);
  const exponent = Math.min(Math.max(0, state.silentReminders ?? 0), 16);
  const scaled = baseMs * Math.pow(config.backoffMultiplier, exponent);
  if (!Number.isFinite(scaled)) return capMs;
  return Math.min(capMs, scaled);
}

/**
 * Decide whether a checkpoint may be proposed now, and why not when it may not.
 * The returned reason is the diagnostic vocabulary: budget, cooldown, pending
 * delivery, legacy cap, or disabled.
 */
export function evaluateReminder(state, config, now = Date.now()) {
  if (!config.enabled) return { ok: false, reason: "disabled", silentMs: 0, delayMs: 0 };
  if (state.pendingCheckpoint) {
    return { ok: false, reason: "pending-checkpoint", silentMs: 0, delayMs: 0 };
  }
  if (config.legacyReminderCap && state.remindersThisTurn >= config.maxRemindersPerTurn) {
    return { ok: false, reason: "legacy-cap", silentMs: 0, delayMs: 0 };
  }
  const lastActivity = Math.max(state.lastVisibleAt ?? 0, state.lastReminderAt ?? 0);
  const silentMs = Math.max(0, now - lastActivity);
  const delayMs = backoffDelayMs(state, config);
  if (!(state.tokens >= 1)) return { ok: false, reason: "budget", silentMs, delayMs };
  if (silentMs >= delayMs) return { ok: true, reason: "interval", silentMs, delayMs };
  const baseMs = Math.max(config.intervalSeconds, config.minReportIntervalSeconds) * 1000;
  // Tool-step acceleration only ever shortens the *first* wait after visible
  // text: once a checkpoint went unanswered the time backoff stays in charge.
  if (config.toolStepAccelerator > 0
    && state.silentReminders === 0
    && state.silentToolSteps >= config.toolStepAccelerator
    && silentMs >= Math.max(1, config.minReportIntervalSeconds) * 1000) {
    return { ok: true, reason: "tool-steps", silentMs, delayMs };
  }
  return { ok: false, reason: "cooldown", silentMs, delayMs };
}

/** Boolean form kept for compatibility with the rc.1 public surface. */
export function shouldRequestProgress(state, config, now = Date.now()) {
  return evaluateReminder(state, config, now).ok;
}

/**
 * Whether durable `turn`/`step` identify the step the checkpoint was proposed
 * for. Both sides must carry finite values: in DSH 0.3.0-rc.1 the pre-step
 * payload, `start` frames and durable `assistant/message`/`assistant/attempt`
 * always carry them (dsh-agent-loop `turn()`/`step()`), so a missing value is
 * not host-shaped evidence and never correlates.
 */
function isSameStep(awaiting, turn, step) {
  if (!awaiting) return false;
  if (!Number.isFinite(turn) || !Number.isFinite(step)) return false;
  if (!Number.isFinite(awaiting.turn) || !Number.isFinite(awaiting.step)) return false;
  return turn === awaiting.turn && step === awaiting.step;
}

/**
 * `chunk`/`end` frames carry only `attemptId` (no turn/step). A chunk belongs to
 * the awaited response only when its attempt was bound by a matching `start`
 * frame; a retry rebinds to the newest attempt, so stale chunks never match.
 */
function isAwaitedAttempt(awaiting, attemptId) {
  return Boolean(awaiting) && typeof awaiting.attemptId === "string"
    && attemptId === awaiting.attemptId;
}

/**
 * Record visible assistant text.
 *
 * Silence timing always resets, because the user really did see something. The
 * checkpoint state, however, only settles when the text belongs to the response
 * that followed that checkpoint: text from another step, turn or attempt (a late
 * fragment, a concurrent response, a replayed message) must not retroactively
 * turn an unanswered checkpoint into an answered one.
 */
function noteVisibleText(state, time, sameResponse) {
  if (!Number.isFinite(time)) return;
  state.lastVisibleAt = Math.max(state.lastVisibleAt, time);
  state.lastReminderAt = undefined;
  state.silentReminders = 0;
  state.silentToolSteps = 0;
  if (state.awaiting) {
    if (!sameResponse) return;
    state.lastOutcome = "answered";
    state.awaiting = undefined;
    state.consecutiveUnanswered = 0;
    return;
  }
  state.consecutiveUnanswered = 0;
}

/**
 * Reset the silence baseline for a genuinely new user task. Budget, the bucket
 * reference point and the new-task floor clock are deliberately untouched.
 */
function resetOnUserTask(state, now = Date.now()) {
  state.lastVisibleAt = now;
  state.lastReminderAt = undefined;
  state.silentReminders = 0;
  state.consecutiveUnanswered = 0;
  state.silentToolSteps = 0;
  state.remindersThisTurn = 0;
  state.awaiting = undefined;
}

function createNotice(text, summary, purpose, extra = {}) {
  const content = Object.freeze([Object.freeze({ type: "text", text })]);
  const source = Object.freeze({
    kind: SOURCE_KIND,
    plugin: PACKAGE_NAME,
    form: "notice",
    summary,
    purpose,
    ...extra,
  });
  return Object.freeze({ id: randomUUID(), role: "user", content, source });
}

export function createPolicyNotice(config = DEFAULTS) {
  return createNotice(policyInstruction(config), POLICY_SUMMARY, "policy", {
    policyVersion: POLICY_VERSION,
  });
}

/** Checkpoint notice; `level` 2 is the escalation after repeated silence. */
export function createProgressNotice(level = 1) {
  const escalated = level >= 2;
  return createNotice(
    escalated ? ESCALATED_CHECKPOINT_INSTRUCTION : SILENCE_CHECKPOINT_INSTRUCTION,
    escalated ? CHECKPOINT_SUMMARY_ESCALATED : CHECKPOINT_SUMMARY,
    "checkpoint",
    { level: escalated ? 2 : 1 },
  );
}

/** Whether a source belongs to this plugin's durable notices. */
function isPluginSource(source) {
  if (source === null || typeof source !== "object") return false;
  if (source.kind !== SOURCE_KIND && source.kind !== LEGACY_SOURCE_KIND) return false;
  return source.plugin === PACKAGE_NAME;
}

/**
 * Policy generation of a message, so an old policy is never mistaken for the
 * current one: 0 = 0.2.x legacy, 1 = rc.1, `POLICY_VERSION` = current.
 */
export function policyVersionOf(message) {
  const source = message?.source;
  if (!isPluginSource(source)) return 0;
  const declaredPolicy = source.purpose === "policy";
  const legacyPolicy = source.kind === LEGACY_SOURCE_KIND
    && (source.summary === POLICY_SUMMARY
      || (typeof source.summary === "string" && source.summary.startsWith("Codex-style progress policy")));
  if (!declaredPolicy && !legacyPolicy) return 0;
  if (source.kind === LEGACY_SOURCE_KIND) return 0;
  if (typeof source.policyVersion !== "number" || !Number.isFinite(source.policyVersion)) return 1;
  return source.policyVersion;
}

function isPolicyMessage(message) {
  return policyVersionOf(message) > 0;
}

function isCheckpointMessage(message) {
  return isPluginSource(message?.source) && message.source.purpose === "checkpoint";
}

/**
 * Read the derived history for a policy of at least `version`. On resume the
 * Session is seeded with its stored log before `agent/created` fires, so this is
 * the authoritative check that keeps a resumed session from growing a second
 * copy. Compaction folds the policy into a replacement summary, so the same
 * check also tells whether the policy still exists afterwards.
 */
export function sessionHasPolicy(session, version = POLICY_VERSION) {
  if (session === null || typeof session !== "object") return false;
  if (typeof session.deriveMessages !== "function") return false;
  try {
    return session.deriveMessages().some((message) => policyVersionOf(message) >= version);
  } catch {
    // A session that cannot derive history is left alone rather than risking a
    // duplicate injection.
    return true;
  }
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

/**
 * Advance the budget exactly once for a checkpoint the host really committed.
 * Clearing `pendingCheckpoint` here makes a duplicate commit event, a duplicate
 * reconciliation pass or a late event a no-op instead of a second charge.
 */
function commitCheckpoint(state, time, delivery = "confirmed") {
  state.lastReminderAt = Number.isFinite(time) ? time : Date.now();
  state.tokens = Math.max(0, (Number.isFinite(state.tokens) ? state.tokens : 0) - 1);
  state.remindersThisTurn += 1;
  state.silentReminders += 1;
  const pending = state.pendingCheckpoint;
  if (pending) {
    state.awaiting = {
      id: pending.id,
      turn: pending.turn,
      step: pending.step,
      level: pending.level,
      // A conservatively reserved token is not proof of delivery.
      delivery,
      attemptId: undefined,
    };
  }
  state.pendingCheckpoint = undefined;
}

/**
 * Settle an outstanding proposal at the next pre-step. The commit event may be
 * lost, so the derived session log is the fallback source of truth.
 * - present in the log → COMMITTED (exactly one token);
 * - absent → DISCARDED (no token, the slot is free to propose again);
 * - unreadable → treated as committed, because a reserved token is safer than
 *   repeating a model-visible notice, and the outcome is reported as UNKNOWN.
 */
export function reconcileCheckpoint(state, session) {
  const pending = state.pendingCheckpoint;
  if (!pending) return undefined;
  let messages;
  try {
    if (session === null || typeof session !== "object"
      || typeof session.deriveMessages !== "function") {
      commitCheckpoint(state, pending.at, "unknown");
      return "unknown";
    }
    messages = session.deriveMessages();
  } catch {
    commitCheckpoint(state, pending.at, "unknown");
    return "unknown";
  }
  if (!Array.isArray(messages)) {
    commitCheckpoint(state, pending.at, "unknown");
    return "unknown";
  }
  // `pending.id` is the UUID this plugin generated for the notice, so the id
  // alone identifies the committed copy in the host's derived log.
  if (messages.some((message) => message?.id === pending.id)) {
    // `at` is the proposal time: the closest available commit timestamp when the
    // host's `session/event` never reached this plugin.
    commitCheckpoint(state, pending.at, "confirmed");
    return "committed";
  }
  state.pendingCheckpoint = undefined;
  return "discarded";
}

/** Only these fields may ever reach a diagnostic line. */
export const DEBUG_FIELDS = Object.freeze([
  "event",
  "action",
  "reason",
  "agentIdHash",
  "sessionIdHash",
  "turnIdHash",
  "requestIdHash",
  "checkpointIdHash",
  "step",
  "decisionKind",
  "incomingMessageCount",
  "hasNewDirectUserMessage",
  "silentSeconds",
  "silentToolSteps",
  "availableReminderBudget",
  "consecutiveUnanswered",
  "pendingCheckpoint",
  "skipReason",
  "visibleTextLength",
  "policyVersion",
  "level",
  "lazyState",
  "status",
]);

/** Stable short hash; raw ids never leave the process. */
export function hashId(value) {
  if (value === undefined || value === null || value === "") return undefined;
  try {
    return createHash("sha256").update(String(value)).digest("hex").slice(0, 12);
  } catch {
    return "redacted";
  }
}

/**
 * Bounded, rate-limited, redacted diagnostics. Disabled by default; when
 * enabled it emits one-line JSON through the host logger (or only into the
 * ring buffer when no logger exists) and never touches user content.
 */
export function createDiagnostics(ctx, config) {
  const buffer = [];
  let windowStartedAt = Date.now();
  let windowLines = 0;
  let suppressed = 0;
  if (!config?.debugTrace) {
    return {
      enabled: false,
      record() {},
      snapshot() {
        return [];
      },
      suppressed() {
        return 0;
      },
    };
  }
  const record = (fields) => {
    try {
      const now = Date.now();
      if (now - windowStartedAt >= DEBUG_WINDOW_MS) {
        windowStartedAt = now;
        windowLines = 0;
      }
      const entry = { timestamp: now };
      for (const key of DEBUG_FIELDS) {
        const value = fields?.[key];
        if (value === undefined) continue;
        entry[key] = value;
      }
      buffer.push(entry);
      while (buffer.length > config.debugMaxEvents) buffer.shift();
      if (windowLines >= DEBUG_LINES_PER_WINDOW) {
        suppressed += 1;
        return;
      }
      windowLines += 1;
      const line = JSON.stringify(entry);
      const logger = ctx?.logger;
      // `debug` first, `info` as a fallback, never `warn`: diagnostics are not
      // failures, and a missing logger downgrades to the ring buffer only.
      if (typeof logger?.debug === "function") logger.debug(line);
      else if (typeof logger?.info === "function") logger.info(line);
    } catch {
      // Diagnostics must never affect the plugin's own behaviour.
    }
  };
  return {
    enabled: true,
    record,
    snapshot: () => buffer.slice(),
    suppressed: () => suppressed,
  };
}

function sourceKind(source) {
  if (typeof source === "string") return source;
  if (source !== null && typeof source === "object") {
    if (typeof source.kind === "string") return source.kind;
    if (typeof source.origin === "string") return source.origin;
  }
  return undefined;
}

/**
 * Seed the bounded user-message dedupe window from derived session history so
 * replaying historical user messages after a resume never counts as a new task.
 */
function seedSeenUserMessages(state, session) {
  if (session === null || typeof session !== "object"
    || typeof session.deriveMessages !== "function") return;
  try {
    const messages = session.deriveMessages();
    if (!Array.isArray(messages)) return;
    for (const message of messages) {
      if (!isDirectUserMessage(message)) continue;
      const id = typeof message.id === "string" && message.id.length > 0 ? message.id : undefined;
      if (id === undefined || state.seenUserMessages.includes(id)) continue;
      state.seenUserMessages.push(id);
      if (state.seenUserMessages.length > SEEN_USER_MESSAGE_LIMIT) state.seenUserMessages.shift();
    }
  } catch {
    // Unreadable history leaves the dedupe window empty; never throw.
  }
}

/**
 * Consume the direct user messages of this step and report whether a genuinely
 * new task arrived. Identity comes only from the host's message id: a duplicate
 * delivery is ignored, and a message without a stable id is ignored so it can
 * neither repeatedly reset silence nor earn a budget floor (DSH's
 * `createUserMessage` always assigns a stable id). Two identical user texts
 * keep their distinct ids and therefore stay distinct tasks.
 */
function takeNewUserTask(state, messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { isNew: false, reliable: false };
  }
  let isNew = false;
  for (const message of messages) {
    if (!isDirectUserMessage(message)) continue;
    const id = typeof message.id === "string" && message.id.length > 0 ? message.id : undefined;
    if (id === undefined) continue;
    if (state.seenUserMessages.includes(id)) continue;
    state.seenUserMessages.push(id);
    if (state.seenUserMessages.length > SEEN_USER_MESSAGE_LIMIT) state.seenUserMessages.shift();
    isNew = true;
  }
  return { isNew, reliable: isNew };
}

/**
 * Process-wide, weakly keyed budget ledger shared by successive instances of
 * this plugin (HMR recomposition re-runs `apply` without re-emitting
 * `agent/created`). It holds at most one entry per live agent object and is
 * garbage-collected with the agent, so it is bounded and never persisted.
 * If the host ever loads a new instance in another realm, the lookup simply
 * misses and the conservative lazy single token applies.
 */
const LEDGER_KEY = Symbol.for("dsh-progress-reporter.budget-ledger.v1");
function budgetLedger() {
  try {
    const existing = globalThis[LEDGER_KEY];
    if (existing instanceof WeakMap) return existing;
    const created = new WeakMap();
    Object.defineProperty(globalThis, LEDGER_KEY, { value: created, configurable: true });
    return created;
  } catch {
    return new WeakMap();
  }
}

/** Carry the budget and silence clock of a previous instance into a lazy state. */
function restoreFromLedger(state, prior, config) {
  if (prior === null || typeof prior !== "object") return false;
  if (!Number.isFinite(prior.tokens) || !Number.isFinite(prior.lastRefillAt)) return false;
  state.tokens = Math.min(config.reminderBucketCapacity, Math.max(0, prior.tokens));
  state.lastRefillAt = prior.lastRefillAt;
  if (Number.isFinite(prior.floorAt)) state.floorAt = prior.floorAt;
  if (Number.isFinite(prior.lastVisibleAt)) state.lastVisibleAt = prior.lastVisibleAt;
  if (Number.isFinite(prior.lastReminderAt)) state.lastReminderAt = prior.lastReminderAt;
  if (Number.isFinite(prior.silentReminders)) state.silentReminders = Math.max(0, prior.silentReminders);
  if (Array.isArray(prior.seenUserMessages)) {
    state.seenUserMessages = prior.seenUserMessages
      .filter((id) => typeof id === "string").slice(-SEEN_USER_MESSAGE_LIMIT);
  }
  // An outstanding proposal stays reconcilable from the session log, so a
  // notice the old instance proposed is still charged exactly once.
  const pending = prior.pendingCheckpoint;
  if (pending !== null && typeof pending === "object" && typeof pending.id === "string") {
    state.pendingCheckpoint = { ...pending };
  }
  return true;
}

/** Install progress checkpoint tracking for every top-level agent. */
export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig);
  const states = new WeakMap();
  const agentsBySession = new WeakMap();
  const ledger = budgetLedger();
  // A disposed agent must never be resurrected by a late pre-step event: lazy
  // creation exists for agents that predate this plugin instance, not for dead
  // ones.
  const disposedAgents = new WeakSet();
  const debug = createDiagnostics(ctx, config);

  // Contribute the packaged long-task guidance through the public registry.
  // `skills.register()` is a runtime effect of this plugin context, so Cordis
  // removes it automatically when the plugin unloads. A disabled plugin must
  // contribute nothing, model-facing or otherwise.
  installSkill(ctx, config);

  /**
   * The rc.1 fatal path: state existed only for agents created while this very
   * plugin instance was loaded. Any agent that predates the instance (profile
   * recomposition, plugin reload, late activation) returned early forever and
   * the plugin went silently inert. State is therefore created lazily here.
   */
  const stateFor = (agent, reason) => {
    if (!config.enabled) return undefined;
    if (agent === null || typeof agent !== "object") return undefined;
    if (disposedAgents.has(agent)) return undefined;
    if (excluded(agent, config)) return undefined;
    let state = states.get(agent);
    if (state) return state;
    const now = Date.now();
    state = freshState(now, config);
    state.policyPending = !sessionHasPolicy(agent.session);
    state.lazyCreated = true;
    // An agent that predates this plugin instance may have been working for a
    // long time. When a previous instance left a ledger entry, its live balance
    // and silence clock continue, so reloading never mints budget. Otherwise it
    // gets one immediately available reminder — enough to break the old
    // silent-forever failure, but not a full bucket.
    const restored = restoreFromLedger(state, ledger.get(agent), config);
    if (!restored) {
      state.tokens = Math.min(config.reminderBucketCapacity, NEW_TASK_FLOOR_TOKENS);
      state.lastRefillAt = now;
      seedSeenUserMessages(state, agent.session);
    }
    states.set(agent, state);
    ledger.set(agent, state);
    if (agent.session !== null && typeof agent.session === "object") {
      agentsBySession.set(agent.session, agent);
    }
    debug.record({
      event: "state",
      action: "create",
      reason,
      lazyState: true,
      status: restored ? "ledger" : "fresh",
      agentIdHash: hashId(agent.id),
      sessionIdHash: hashId(agent.session?.id),
      availableReminderBudget: state.tokens,
      pendingCheckpoint: false,
    });
    return state;
  };

  ctx.on("agent/created", (payload) => {
    try {
      const agent = payload?.agent;
      if (!config.enabled || agent === null || typeof agent !== "object") return;
      if (excluded(agent, config)) return;
      if (agent.session !== null && typeof agent.session === "object") {
        agentsBySession.set(agent.session, agent);
      }
      disposedAgents.delete(agent);
      // The host announces each agent exactly once (AgentRegistry.announce
      // throws on a repeat); a duplicate delivery must never reset live state.
      if (states.has(agent)) return;
      const now = Date.now();
      const state = freshState(now, config);
      state.policyPending = !sessionHasPolicy(agent.session);
      seedSeenUserMessages(state, agent.session);
      const origin = sourceKind(payload.source);
      // A resumed, cleared or compacted agent starts with an empty bucket. The
      // previous state is gone, and the derived session history carries no
      // per-notice timestamps, so the balance cannot be reconstructed reliably:
      // starting empty is the conservative choice, natural refill recovers one
      // token per reminderRefillSeconds, and a genuinely new user task can still
      // claim the single floor token. Repeated resume therefore can never mint a
      // fresh budget. Only a genuinely new agent starts at full capacity.
      if (origin === "resume" || origin === "clear" || origin === "compaction") {
        state.tokens = 0;
        state.lastRefillAt = now;
      }
      states.set(agent, state);
      ledger.set(agent, state);
      debug.record({
        event: "state",
        action: "created",
        reason: origin,
        lazyState: false,
        agentIdHash: hashId(agent.id),
        sessionIdHash: hashId(agent.session?.id),
        availableReminderBudget: state.tokens,
        pendingCheckpoint: false,
      });
    } catch {
      // Never break agent creation because of reporting bookkeeping.
    }
  });

  ctx.on("agent/disposed", (payload) => {
    try {
      const agent = payload?.agent;
      if (agent === null || typeof agent !== "object") return;
      if (agent.session !== null && typeof agent.session === "object"
        && agentsBySession.get(agent.session) === agent) {
        agentsBySession.delete(agent.session);
      }
      disposedAgents.add(agent);
      states.delete(agent);
      ledger.delete(agent);
    } catch {
      // Ignore.
    }
  });

  ctx.on("agent/assistant-stream", (payload) => {
    try {
      const agent = payload?.agent;
      const frame = payload?.frame;
      if (agent === null || typeof agent !== "object" || frame === null || typeof frame !== "object") return;
      const state = states.get(agent);
      if (!state) return;
      if (frame.type === "start") {
        // The only frame with turn/step: bind the awaited checkpoint to the
        // newest attempt of its step (a retry replaces the previous binding).
        if (isSameStep(state.awaiting, frame.turn, frame.step) && typeof frame.attemptId === "string") {
          state.awaiting.attemptId = frame.attemptId;
        }
        return;
      }
      if (frame.type === "chunk") {
        if (!isVisibleStreamChunk(frame.chunk)) return;
        const awaited = state.awaiting;
        noteVisibleText(state, frame.time, isAwaitedAttempt(awaited, frame.attemptId));
        if (awaited && !state.awaiting) recordAnswered(state, awaited, "stream", debug);
        debug.record({
          event: "text",
          action: "visible",
          status: "stream",
          requestIdHash: hashId(frame.attemptId),
          visibleTextLength: frame.chunk.text.trim().length,
          availableReminderBudget: state.tokens,
        });
      }
      // `end` frames carry no turn/step and follow the durable event that
      // already settled the window, so they are not used as evidence.
    } catch {
      // A broken listener must never break the agent loop.
    }
  });

  ctx.on("session/event", (session, event) => {
    try {
      if (event === null || typeof event !== "object") return;
      const agent = session !== null && typeof session === "object" ? agentsBySession.get(session) : undefined;
      const state = agent ? states.get(agent) : undefined;
      if (!state) return;

      if (event.type === "user/message") {
        const message = event.data;
        // Policy delivery completes only for the current policy generation.
        if (isPolicyMessage(message)) {
          if (policyVersionOf(message) >= POLICY_VERSION) state.policyPending = false;
          return;
        }
        // The pre-step only proposes the checkpoint. The budget is spent here,
        // when the host confirms this exact notice was committed.
        if (state.pendingCheckpoint && isCheckpointMessage(message)
          && message.id === state.pendingCheckpoint.id) {
          const spent = state.pendingCheckpoint.level;
          commitCheckpoint(state, event.time);
          debug.record({
            event: "checkpoint",
            action: "committed",
            reason: "session-event",
            checkpointIdHash: hashId(message.id),
            level: spent,
            availableReminderBudget: state.tokens,
            consecutiveUnanswered: state.consecutiveUnanswered,
            pendingCheckpoint: false,
          });
          return;
        }
        // Late, reliable delivery evidence for a token already reserved as
        // UNKNOWN: upgrade the evidence, never charge again.
        if (state.awaiting && state.awaiting.delivery !== "confirmed"
          && isCheckpointMessage(message) && message.id === state.awaiting.id) {
          state.awaiting.delivery = "confirmed";
          debug.record({
            event: "checkpoint",
            action: "delivery-confirmed",
            reason: "late-session-event",
            checkpointIdHash: hashId(message.id),
            availableReminderBudget: state.tokens,
          });
        }
        return;
      }

      if (event.type === "assistant/message") {
        const data = event.data ?? {};
        const message = data.message;
        const awaited = state.awaiting;
        const sameStep = isSameStep(awaited, data.turn, data.step);
        if (hasVisibleAssistantText(message)) {
          noteVisibleText(state, event.time, sameStep);
          if (awaited && !state.awaiting) recordAnswered(state, awaited, "message", debug);
          debug.record({
            event: "text",
            action: "visible",
            status: "message",
            availableReminderBudget: state.tokens,
            consecutiveUnanswered: state.consecutiveUnanswered,
          });
          return;
        }
        if (sameStep) settleTextFree(state, data, debug);
        if (isToolOnlyAssistantMessage(message)) {
          // One completed model step produced tool calls only. A parallel batch
          // is a single message and therefore a single step.
          state.silentToolSteps += 1;
        }
        return;
      }

      if (event.type === "assistant/attempt") {
        noteFailedAttempt(state, event, debug);
        return;
      }

      // Compaction replaces the condensed span with one summary message; the
      // policy at the start of the session may be inside that span. The next
      // safe pre-step checks the derived history again and restores the policy
      // in the same request instead of starting an extra LLM request.
      if (event.type === "compaction/end") {
        state.policyPending = true;
      }
    } catch {
      // Ignore.
    }
  });

/**
 * Record a checkpoint answered by visible text of its own response.
 */
function recordAnswered(state, awaiting, status, debug) {
  debug.record({
    event: "checkpoint",
    action: "answered",
    reason: status,
    status: awaiting.delivery,
    checkpointIdHash: hashId(awaiting.id),
    level: awaiting.level,
    step: awaiting.step,
    consecutiveUnanswered: state.consecutiveUnanswered,
    availableReminderBudget: state.tokens,
  });
}

/**
 * Settle the window from the durable, text-free `assistant/message` of the
 * awaited turn/step. The host publishes it before the matching `end` frame
 * (dsh-session-store `commit()` notifies observers synchronously inside
 * `AssistantStreamAttempt.settle()`). Confirmed silence requires:
 * - delivery evidence `confirmed` (a reserved UNKNOWN token is not proof),
 * - a normally completed message (`interrupted` is an aborted partial).
 * Everything else is UNKNOWN and never raises the confirmed-ignore count.
 */
function settleTextFree(state, data, debug) {
  const awaiting = state.awaiting;
  if (!awaiting) return;
  const unanswered = awaiting.delivery === "confirmed" && data.interrupted !== true;
  state.awaiting = undefined;
  if (unanswered) {
    state.lastOutcome = "unanswered";
    state.consecutiveUnanswered += 1;
  } else {
    state.lastOutcome = "unknown";
  }
  debug.record({
    event: "checkpoint",
    action: unanswered ? "unanswered" : "unknown",
    reason: data.interrupted === true ? "interrupted" : "message",
    status: awaiting.delivery,
    checkpointIdHash: hashId(awaiting.id),
    level: awaiting.level,
    turnIdHash: hashId(data.turn),
    step: data.step,
    consecutiveUnanswered: state.consecutiveUnanswered,
    availableReminderBudget: state.tokens,
  });
}

/**
 * The durable `assistant/attempt` marks a failed, aborted or message-less
 * attempt (`{turn, step, stream}`, no success flag). The host may retry the same
 * step (`agent/request-error` -> retry), and the checkpoint is still in that
 * retry's context, so the window stays open; only the attempt binding is
 * dropped. A step that never retries is closed as UNKNOWN at the next pre-step.
 */
function noteFailedAttempt(state, event, debug) {
  const awaiting = state.awaiting;
  const data = event.data ?? {};
  if (!isSameStep(awaiting, data.turn, data.step)) return;
  awaiting.attemptId = undefined;
  debug.record({
    event: "checkpoint",
    action: "attempt-failed",
    reason: "attempt-event",
    checkpointIdHash: hashId(awaiting.id),
    level: awaiting.level,
    step: data.step,
    consecutiveUnanswered: state.consecutiveUnanswered,
  });
}

/**
 * A window whose step is over without a correlated settlement (no durable
 * response, a failed step without retry, a delivery reconciled only after its
 * step) can no longer be judged: close it as UNKNOWN.
 */
function closeStaleAwaiting(state, turn, step, debug) {
  const awaiting = state.awaiting;
  if (!awaiting) return;
  if (!Number.isFinite(turn) || !Number.isFinite(step)) return;
  if (isSameStep(awaiting, turn, step)) return;
  state.awaiting = undefined;
  state.lastOutcome = "unknown";
  debug.record({
    event: "checkpoint",
    action: "unknown",
    reason: "step-passed",
    status: awaiting.delivery,
    checkpointIdHash: hashId(awaiting.id),
    level: awaiting.level,
    step: awaiting.step,
    consecutiveUnanswered: state.consecutiveUnanswered,
  });
}

  ctx.on("agent/pre-step", async (payload, next) => {
    const decision = await next();
    try {
      const agent = payload?.agent;
      const signal = payload?.signal;
      const step = payload?.step;
      const turn = payload?.turn;
      const inbox = Array.isArray(payload?.messages) ? payload.messages : [];
      if (decision === null || typeof decision !== "object") return decision;
      if (decision.kind === "reject" || signal?.aborted) return decision;

      const state = stateFor(agent, "pre-step");
      if (!state) return decision;
      // Match the host model-selection guard. A filtered final inbox must never
      // turn an otherwise finished turn into another model request.
      if (!decision.messages.length && (step === 1 || inbox.length)) return decision;

      const now = Date.now();
      refillBudget(state, config, now);

      // A proposal whose commit confirmation never arrived is settled from the
      // session log here, before the policy and checkpoint decisions below.
      let reconciliation;
      if (state.pendingCheckpoint) reconciliation = reconcileCheckpoint(state, agent?.session);
      closeStaleAwaiting(state, turn, step, debug);

      const incoming = Array.isArray(decision.messages) ? decision.messages : [];
      const newTask = takeNewUserTask(state, incoming);
      if (newTask.isNew) {
        resetOnUserTask(state, now);
        // A genuinely new user task may top the bucket up to exactly one token,
        // at most once per cooldown, and only after natural refill could not
        // cover it. Repeated resumes, Goal continuation, other plugins' notices
        // and time-context never reach this branch.
        const floorGrant = Math.min(config.reminderBucketCapacity, NEW_TASK_FLOOR_TOKENS);
        if (newTask.reliable
          && floorGrant > 0
          && state.tokens < floorGrant
          && (state.floorAt === undefined || now - state.floorAt >= NEW_TASK_FLOOR_COOLDOWN_MS)) {
          state.tokens = floorGrant;
          state.floorAt = now;
          debug.record({
            event: "budget",
            action: "floor",
            reason: "new-task",
            availableReminderBudget: state.tokens,
            pendingCheckpoint: false,
          });
        }
      }

      const notices = [];
      if (state.policyPending) {
        if (sessionHasPolicy(agent?.session)) state.policyPending = false;
        else if (!incoming.some(isPolicyMessage)) notices.push(createPolicyNotice(config));
      }

      const verdict = evaluateReminder(state, config, now);
      state.lastDecision = verdict;
      if (verdict.ok) {
        // Level 2 only after reliable repeated silence; UNKNOWN delivery never
        // escalates the wording.
        const level = state.consecutiveUnanswered >= 2 ? 2 : 1;
        const notice = createProgressNotice(level);
        notices.push(notice);
        // Proposal only: the budget moves when this id is committed.
        state.pendingCheckpoint = { id: notice.id, at: now, turn, step, level };
      }

      debug.record({
        event: "pre-step",
        action: verdict.ok ? "propose" : "skip",
        skipReason: verdict.ok ? undefined : verdict.reason,
        reason: verdict.reason,
        agentIdHash: hashId(agent?.id),
        sessionIdHash: hashId(agent?.session?.id),
        turnIdHash: hashId(turn),
        step,
        incomingMessageCount: inbox.length,
        hasNewDirectUserMessage: newTask.isNew,
        silentSeconds: Number.isFinite(verdict.silentMs) ? Math.round(verdict.silentMs / 1000) : undefined,
        silentToolSteps: state.silentToolSteps,
        availableReminderBudget: Number.isFinite(state.tokens) ? Math.round(state.tokens * 100) / 100 : undefined,
        consecutiveUnanswered: state.consecutiveUnanswered,
        pendingCheckpoint: Boolean(state.pendingCheckpoint),
        level: state.pendingCheckpoint?.level,
        status: reconciliation,
        policyVersion: POLICY_VERSION,
      });

      if (notices.length === 0) return decision;
      return { ...decision, messages: [...notices, ...decision.messages] };
    } catch {
      return decision;
    }
  });
}

export default apply;
