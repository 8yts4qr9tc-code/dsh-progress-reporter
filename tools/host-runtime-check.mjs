// Real-runtime integration check for dsh-progress-reporter 0.3.0-rc.4.
//
// Boots the plugin inside the REAL Cordis 4.2.0 runtime shipped in the USTC
// TokenWorks bundle (read-only, via Electron's Node so the app.asar is readable)
// and drives it with host-shaped events and a virtual clock.
//
// Run with:
//   ELECTRON_RUN_AS_NODE=1 "/Applications/USTC TokenWorks.app/Contents/MacOS/词元工坊" \
//     tools/host-runtime-check.mjs [path-to-plugin-lib-index.js]
//
// It does not contact a model, does not read the production profile and does not
// write anything.

const APP = "/Applications/USTC TokenWorks.app/Contents/Resources/app.asar/dsh/node_modules";
const CORDIS = `${APP}/@deepseek-ai/cordis/lib/index.js`;
const PLUGIN = process.argv[2]
  ?? new URL("../lib/index.js", import.meta.url).pathname;
const MINUTES = Number(process.argv[3] ?? 36);

const clock = { now: 0 };
Date.now = () => clock.now;

const { Context } = await import(CORDIS);
const { default: plugin, name } = await import(PLUGIN);

const logs = [];
const ctx = new Context();
ctx.provide("logger", {
  debug: (line) => logs.push(line),
  info: (line) => logs.push(line),
  warn: (line) => logs.push(`WARN ${line}`),
});

const DEFAULTS = {
  intervalSeconds: 60,
  minReportIntervalSeconds: 30,
  backoffMultiplier: 2,
  maxBackoffSeconds: 300,
  reminderBucketCapacity: 3,
  reminderRefillSeconds: 300,
  toolStepAccelerator: 6,
};
const fiber = ctx.plugin(plugin, DEFAULTS);
await fiber;
console.log(`plugin ${name} loaded into real cordis, active=${!fiber.disposed}`);

const session = {
  id: "integration-session",
  header: { origin: "user" },
  messages: [],
  deriveMessages() { return this.messages; },
};
const agent = { id: "integration-agent", session };

const appendAs = async (message, time) => {
  session.messages.push(message);
  await ctx.emit("session/event", session, { type: "user/message", time, data: message });
};

await ctx.emit("agent/created", { agent, source: "create" });

const step = async (turn, stepNo, inbox) => {
  const decision = await ctx.waterfall(
    "agent/pre-step",
    { agent, step: stepNo, turn, messages: inbox, signal: { aborted: false } },
    () => ({ kind: "enter", messages: inbox }),
  );
  return decision;
};

// Step 1: the real user task arrives; the host commits whatever was proposed.
const user = {
  id: "u1",
  role: "user",
  content: [{ type: "text", text: "run the Base evaluation and then the 601 evaluation" }],
  source: { kind: "user" },
};
const first = await step(1, 1, [user]);
for (const message of first.messages) await appendAs(message, clock.now);
const purposes = first.messages.map((m) => m.source?.purpose ?? m.source?.kind);
console.log("step 1 proposals:", purposes.join(","));
if (!purposes.includes("policy")) throw new Error("policy was not injected on the first step");

// 36 minutes of work: a tool-only assistant message every 20 s, a pre-step every
// 20 s, and any proposed checkpoint committed the way the host commits it.
const proposed = [];
for (let tick = 1; tick <= MINUTES * 3; tick += 1) {
  clock.now = tick * 20000;
  await ctx.emit("session/event", session, {
    type: "assistant/message",
    time: clock.now,
    data: {
      turn: 2,
      step: tick,
      message: {
        role: "assistant",
        content: [
          { type: "reasoning", text: "thinking" },
          { type: "tool-call", name: "bash", arguments: "{}" },
        ],
      },
    },
  });
  const decision = await step(2, tick + 1, []);
  const checkpoints = decision.messages.filter((m) => m.source?.purpose === "checkpoint");
  for (const message of decision.messages) await appendAs(message, clock.now);
  for (const checkpoint of checkpoints) proposed.push({ at: clock.now, level: checkpoint.source.level });
}

const gaps = proposed.map((p, i) => (i === 0 ? p.at : p.at - proposed[i - 1].at));
console.log(`checkpoints in ${MINUTES} min:`, proposed.length);
console.log("times (s):", proposed.map((p) => Math.round(p.at / 1000)).join(", "));
console.log("max gap (s):", Math.round(Math.max(...gaps) / 1000));
console.log("levels:", proposed.map((p) => p.level).join(","));
console.log("diagnostics lines:", logs.length);

if (proposed.length < MINUTES / 6) throw new Error(`too few reminders in ${MINUTES} minutes`);
if (Math.max(...gaps) > 320000) throw new Error("silence gap exceeded 320 s");
if (proposed.length <= 3) throw new Error("reminders stopped at the old per-turn cap");
await ctx.dispose?.();
console.log("OK");
