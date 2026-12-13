# Changelog

## 0.2.0 - 2026-08-18

- Replace the fixed tool-call threshold with Codex-style time and meaningful-state guidance.
- Ask agents to report meaningful phase completion, blockers, decisions, and upcoming lengthy work.
- Use a 60-second silence checkpoint at the next official step boundary.
- Remove step-count and tool-count configuration.

## 0.1.1 - 2026-08-18

- Remove runtime dependencies so desktop preinstallation is self-contained.

## 0.1.0 - 2026-08-18

- Add time-based and tool-call-based progress checkpoints.
- Reset silence tracking when visible assistant text appears.
- Exclude subagents by default.
- Add bounded configuration and bilingual documentation.

## 0.2.1-local.1 (本地适配，未发布)

- 适配 DSH 0.2.2-rc.5：`agent/session-start` 已移除，规则注入改挂 `agent/created`。
- `peerDependencies` 更新为 `^0.2.2-rc.5`。详见 FORK-NOTES.md。
