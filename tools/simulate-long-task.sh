#!/bin/bash
# Safe local stand-in for a long remote training/evaluation run.
#
# It uses no GPU, no network and no real project data: it writes a log file with
# fake metrics so an agent (or a human) can exercise progress reporting with
# `run_in_background` + `job_output`.
#
#   tools/simulate-long-task.sh start          # begin the run in ./sim-run
#   tools/simulate-long-task.sh status         # tail the log
#   tools/simulate-long-task.sh fault          # inject the permission-error phase
#   tools/simulate-long-task.sh finish         # let it run to completion
#
# Every number it prints is simulated test data.

set -u

ROOT="${SIM_ROOT:-$(pwd)/sim-run}"
LOG="$ROOT/train.log"
STATE="$ROOT/state"
mkdir -p "$ROOT"

start() {
  if [ -f "$ROOT/pid" ] && kill -0 "$(cat "$ROOT/pid")" 2>/dev/null; then
    echo "already running (pid $(cat "$ROOT/pid"))"
    return 0
  fi
  : > "$LOG"
  echo "base" > "$STATE"
  echo 0 > "$ROOT/fault"
  (
    total=500
    base_sleep="${BASE_SLEEP:-1.5}"
    sft_sleep="${SFT_SLEEP:-3.5}"
    for i in $(seq 5 5 $total); do
      echo "phase=base step=$i/$total loss=0.4$((i % 9)) sim=true" >> "$LOG"
      sleep "$base_sleep"
    done
    echo "phase=base_done step=500/500 exit=0 sim=true" >> "$LOG"
    echo "sft" > "$STATE"
    for i in $(seq 5 5 $total); do
      # The 601 phase is deliberately slower than Base.
      sleep "$sft_sleep"
      echo "phase=sft601 step=$i/$total speed=0.55x_base sim=true" >> "$LOG"
      if [ "$(cat "$ROOT/fault")" = "1" ]; then
        echo "phase=sft601 error=PermissionError path=snapshots/base.jsonl sim=true" >> "$LOG"
        echo 0 > "$ROOT/fault"
        echo "awaiting_fix" > "$STATE"
        sleep 6
        echo "phase=sft601 fix=published_via_temp_and_replace sim=true" >> "$LOG"
        echo "sft" > "$STATE"
      fi
      if [ "$i" -ge 320 ]; then
        echo "phase=sft601 step=$i/$total note=slower_than_base sim=true" >> "$LOG"
      fi
    done
    echo "phase=done artifacts=model_601 snapshot_base sim=true" >> "$LOG"
    echo "done" > "$STATE"
  ) &
  echo $! > "$ROOT/pid"
  echo "started (pid $!) log=$LOG"
}

status() {
  [ -f "$LOG" ] || { echo "no log yet; run: $0 start"; return 1; }
  tail -n 3 "$LOG"
  echo "--- state: $(cat "$STATE" 2>/dev/null || echo unknown)"
}

fault() {
  echo 1 > "$ROOT/fault"
  echo "permission-error phase armed"
}

finish() {
  echo "the run ends by itself; poll with: $0 status"
}

case "${1:-start}" in
  start) start ;;
  status) status ;;
  fault) fault ;;
  finish) finish ;;
  *) echo "usage: $0 {start|status|fault|finish}"; exit 2 ;;
esac
