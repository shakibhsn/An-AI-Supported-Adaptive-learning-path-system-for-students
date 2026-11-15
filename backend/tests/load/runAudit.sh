#!/bin/bash
# Pre-Day-2 capacity AUDIT driver. Usage: bash tests/load/runAudit.sh <batchLabel> <scenario:users>...      env: RPM (30) TPM (8000) MODE (actual|reserved)
# Each run gets a FRESH real backend + FRESH instrumented mock provider (so no limiter / breaker state carries over), synthetic students from one isolated minova_test
# seed, outbound network blocked, no real AI provider reachable. Nothing here touches application code or the real database.
# A run only counts if ITS OWN server logged "load server on" (an earlier version let a stale server from a previous run answer; those results were discarded).
set -u
cd "$(dirname "$0")/../.."
ROOT="$(cd .. && pwd)"; BATCH="$1"; shift
OUT="$ROOT/deliverables/phase2/day1/audit-load/$BATCH"; mkdir -p "$OUT"
RPM="${RPM:-30}"; TPM="${TPM:-8000}"; MODE="${MODE:-actual}"; MPORT=4491; SPORT=4492
freeport() { for pid in $(netstat -ano 2>/dev/null | grep -E "[:.]$1 .*LISTENING" | awk '{print $5}' | sort -u); do taskkill //F //T //PID "$pid" > /dev/null 2>&1; done; }
USERS_NEEDED=0; for it in "$@"; do USERS_NEEDED=$((USERS_NEEDED + ${it##*:})); done
npx tsx tests/load/seedLoad.ts $((USERS_NEEDED + 5)) "$OUT/seed.json" > "$OUT/seed.log" 2>&1 || { echo "seed failed"; exit 1; }
OFF=0
for item in "$@"; do
  sc="${item%%:*}"; n="${item##*:}"; label="${sc}_${n}"
  freeport $MPORT; freeport $SPORT; sleep 1
  node tests/load/mockGroqAudit.cjs $MPORT $RPM $TPM $MODE > "$OUT/mock_$label.log" 2>&1 &
  : > "$OUT/metrics_$label.jsonl"
  NODE_OPTIONS="--require ./tests/load/blockNetwork.cjs" ADAPTIVE_PROVIDER=groq npx tsx tests/load/loadServer.ts $SPORT $MPORT "$OUT/metrics_$label.jsonl" > "$OUT/server_$label.log" 2>&1 &
  up=0; for i in $(seq 1 60); do grep -q "load server on $SPORT" "$OUT/server_$label.log" 2>/dev/null && curl -s -o /dev/null "http://127.0.0.1:$SPORT/health" && { up=1; break; }; sleep 1; done
  if [ $up -eq 1 ]; then
    npx tsx tests/load/auditLoad.ts "http://127.0.0.1:$SPORT" "$OUT/seed.json" $OFF $n $sc "$OUT/result_$label.json" "http://127.0.0.1:$MPORT/stats" "$OUT/metrics_$label.jsonl" 2>>"$OUT/runner_$label.err" | tail -1 | tee -a "$OUT/summary.txt"
  else echo "INVALID RUN $label: its own server did not start" | tee -a "$OUT/summary.txt"; fi
  OFF=$((OFF + n))
  freeport $MPORT; freeport $SPORT; sleep 3
done
echo DONE >> "$OUT/summary.txt"
