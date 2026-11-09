#!/bin/bash
# Progressive controlled load test on minova_test with the local mock Groq: 10 -> 30 -> 50 -> 100 users; a stage runs only if the previous one passed
# (HTTP error rate < 1 %, no 5xx, every session completed). Usage: bash tests/load/runStages.sh <outDir> [mockRpm=30]
set -u
cd "$(dirname "$0")/../.."
OUT="$1"; RPM="${2:-30}"; mkdir -p "$OUT"
MPORT=4391; SPORT=4392
node tests/load/mockGroq.cjs $MPORT "$RPM" 700 2500 > "$OUT/mock.log" 2>&1 & MOCK=$!
npx tsx tests/load/seedLoad.ts 200 "$OUT/seed.json" > "$OUT/seed.log" 2>&1 || { echo "seed failed"; taskkill //F //T //PID $MOCK > /dev/null 2>&1; exit 1; }
: > "$OUT/metrics.jsonl"
npx tsx tests/load/loadServer.ts $SPORT $MPORT "$OUT/metrics.jsonl" > "$OUT/server.log" 2>&1 & SRV=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$SPORT/health" && break; sleep 1; done
OFF=0
for N in 10 30 50 100; do
  npx tsx tests/load/runLoad.ts "http://127.0.0.1:$SPORT" "$OUT/seed.json" $OFF $N "$OUT/stage_$N.json" "http://127.0.0.1:$MPORT/stats" "$OUT/metrics.jsonl" | tail -1 | tee -a "$OUT/summary.txt"
  OFF=$((OFF + N))
  node -e "const r=require('$OUT/stage_$N.json'); process.exit(r.httpErrorRatePct < 1 && r.status5xx === 0 && r.completedSessions === r.users ? 0 : 1)" || { echo "STAGE $N did not pass - stopping" | tee -a "$OUT/summary.txt"; break; }
  sleep 5
done
for P in $SRV $MOCK; do taskkill //F //T //PID $P > /dev/null 2>&1 || kill $P 2>/dev/null; done; wait 2>/dev/null
echo DONE >> "$OUT/summary.txt"
