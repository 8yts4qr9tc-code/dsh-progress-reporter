---
name: long-running-task
description: Run long builds, training, evaluation, data or remote jobs without blocking the conversation or guessing progress. Use when a command is expected to run for minutes or hours, or when the user asks to start training, evaluation, a server, or a remote job.
---

# Long-Running Task

Keep the conversation responsive and report only real, observed state.

## Before starting

1. Confirm the concrete command, working directory, log path, and job identity
   (run name, checkpoint directory, GPU/host). If the user has not supplied
   them, ask one short question rather than inventing values.
2. When bash offers `run_in_background`, set it to true on the original
   command. Keep the returned job id. Do not detach it with nohup or &.
   If a foreground call already returned a job id, follow that job and
   never start a duplicate.
3. Record the job id and log path in a short status note before moving on.

## While it runs

- Use completion notifications. For interim status use `job_output` with
  `job_id`, `wait: true` and bounded `timeout_ms`, or check `job_list`
  with backoff. Retain observed output because stream reads are incremental.
- Read the real log tail before saying anything about state. Reports must use
  observed facts: current phase, step/epoch and loss/GPU metrics read from the
  log, exit code, artifacts written. Never invent percentages, ETAs, or metrics.
- Send a 1-3 sentence update at meaningful boundaries: phase change, first
  metrics, anomaly (NaN loss, OOM, repeated retries, stalled log), completion.
  A short task needs no narration.
- If the log stops changing for longer than expected, say so and check the
  process/job status rather than assuming success.

## Finishing

- Check the exit code and inspect the artifacts the task promised.
- Report the final result, key metrics with their source line, file paths, and
  any caveat. Do not repeat earlier narration.
- Never kill, restart, or delete a training run, server, or results directory
  unless the user explicitly asks. Prefer `job_kill` with a stated reason.
- A single blocking tool call cannot emit new visible progress. If no
  non-blocking mechanism is available, warn the user before starting and
  report immediately when the call returns.
