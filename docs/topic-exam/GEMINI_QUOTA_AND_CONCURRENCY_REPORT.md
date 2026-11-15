# Gemini quota, queue and concurrency report

2026-11-11. **Everything here is measured with mocks or modelled with a fake clock. Nothing was measured against the real Gemini API**, whose quota for this key is unknown until the approved verification and evaluation runs.

## 1. The limits in the app (all configuration-driven)

| Setting | Default | What it limits |
|---|---|---|
| `GEMINI_RPM_LIMIT` | 10 | Gemini requests per minute, **for the whole app** (Final Test grading, advisor and fallback share it); 0 = no limit |
| `GEMINI_MAX_CONCURRENT` / `GEMINI_MAX_QUEUE` | 2 / 5 | Gemini requests in flight, and in-process waiters, at the client gate |
| `FINAL_TEST_GRADING_CONCURRENCY` | 2 | Answers the background worker grades at once (keep it at or below `GEMINI_MAX_CONCURRENT`) |
| `FINAL_TEST_GRADING_MAX_WAIT_MS` | 30 min | **soft** wait (new meaning, see section 2) |
| `FINAL_TEST_GRADING_STALL_MS` | 5 min | **new:** "stalled" = no answer settled for this long; 0 = the old strict rule |
| `FINAL_TEST_GRADING_HARD_MAX_WAIT_MS` | 3 h | **new:** absolute limit even while the queue moves (never below the soft wait) |
| `FINAL_TEST_GRADING_LEASE_MS` | 90 s | How long one worker owns an answer (crash recovery) |
| `FINAL_TEST_GRADING_MAX_ATTEMPTS` | 3 | Real failures per answer before it goes to a teacher (rate-limit waits do not count) |

No number was raised. Concurrency stays at 2, and the per-minute budget stays at 10 until the real quota is known.

## 2. The 30-minute problem, and the change made

**Problem:** a pilot of 34 students means 340 written answers. At 10 requests per minute that is about 34 minutes. With the strict rule (every answer older than 30 minutes goes to a teacher), the last answers would go to a teacher even though the queue was still moving normally. The model below puts that at **39 answers**.

**Change (code, configuration-driven, tested):** past the soft wait, an answer goes to a teacher only if the queue has also **stalled**, meaning no answer settled for `FINAL_TEST_GRADING_STALL_MS`. An absolute limit (`FINAL_TEST_GRADING_HARD_MAX_WAIT_MS`) still applies. `FINAL_TEST_GRADING_STALL_MS=0` restores the old behaviour exactly.

- The progress clock is kept in the backend process. After a restart it starts fresh, so a long queue gets a new 5-minute window instead of going to review at once.
- An answer that waits is never counted as zero. It either gets graded or goes to a teacher.
- Code: `waitedTooLong` in `backend/src/services/finalTestGrading.service.ts`; settings in `finalTestGradingCore.ts`; documented in `backend/.env.example`.

**Modelled with the real limiter class and the real rule, on a fake clock** (`tests/finalTestQueueModel.test.ts`, 12 / 12; about 3 s per call, all submits at the same moment):

| Students | Answers | To a teacher, strict 30-min rule | To a teacher, stall-aware rule | Last answer graded |
|---|---:|---:|---:|---|
| 5 | 50 | 0 | 0 | about 4.5 min |
| 10 | 100 | 0 | 0 | about 9.5 min |
| 20 | 200 | 0 | 0 | about 19.5 min |
| 34 | 340 | **39** | **0** | about 33.5 min |

Further model results:
- **Provider outage from minute 20 to 40:** once no answer had settled for 5 minutes, the overdue answers (140) went to a teacher, as intended. To ride out longer outages, raise `FINAL_TEST_GRADING_STALL_MS`.
- **At 2 RPM:** still fully AI-graded (about 169 min).
- **At 1 RPM:** the 3-hour limit applies (159 answers to a teacher).
- **At 20 RPM:** even the strict rule is fine (about 17 min).

## 3. Queue position and estimate (new)

While an attempt is queued, the provisional result now carries:

```
queue: { answersAhead, yourAnswersLeft, estimatedMinutes, answersPerMinute, note }
```

- **answersAhead:** pending answers of attempts submitted earlier. These are counts only, never another student's identity or answers.
- **estimatedMinutes:** `ceil((ahead + own) / GEMINI_RPM_LIMIT)`, or null when no limit is configured.

The Student Portal's "Grading in progress" screen shows it, for example: "120 answers from earlier submissions are ahead of yours. Estimated time: about 13 minutes."

## 4. Mock tests (real app, `minova_test`, mock Gemini 25 ms per call; `tests/finalTestGrading.test.ts` 111 / 111)

| Scenario | Result |
|---|---|
| 5, 10, 20 and 34 students submit at the same moment | every submit accepted at once; every attempt completed; exactly 10 Gemini calls per student (no duplicate, none missed); never more than 2 in flight |
| 34 students start at the same moment | 34 attempts, one each, about 0.7 s for all |
| Isolation, 34 students | 68 cross-checks, no student saw another's answers or result |
| Worker crash with 2 answers leased | a leased answer is never given to a second worker; after the lease expires it is claimed again; the attempt completes with each answer graded exactly once |
| 31-minute-old answer in a moving queue | still AI-graded |
| Stalled queue (no progress for 6 min) | answers older than 30 min go to a teacher (`TIMED_OUT_WAITING`), not zero |
| Seven 429 rate-limit replies | waited out and retried without using up attempts; completed |
| Switch-off while queued | answers go to teacher review; nothing lost; no keyword grading |

## 5. Database behaviour

- The worker takes one row lock (`SELECT ... FOR UPDATE`) per attempt per claim or commit, inside short transactions, and never holds a lock during the Gemini call.
- With concurrency 2 it needs at most about 2 or 3 connections from Prisma's default pool, besides normal request traffic.
- The queue lives in `ExamAttempt.results` (JSON). There is no new table and no migration.
- Each poll of a queued result also counts the pending answers of the queued attempts (at most 500 rows). The pending screen polls every 4 s, so 34 students mean about 8 small reads per second. That is light, but it has not been measured on the lab PCs.

## 6. Recommendations for a 30 to 34 student pilot

1. **Before the pilot:** learn the real quota. Run the approved verification, then the gold-set pass (88 calls at 10 per minute also shows the real latency). Only then consider raising `GEMINI_RPM_LIMIT`, and never above the key's real per-minute quota minus headroom for the tutor and advisor.
2. **Stagger submissions:** let the students finish in two waves of about 17, around 10 minutes apart. This halves the longest wait at 10 RPM.
3. **Keep `review_only` ready** as the emergency switch (section 3.3 of `BACKUP_AND_RECOVERY_READINESS.md`), with a teacher available to mark.
4. **Tell students** that results can take up to about 35 minutes and that the page can be closed (it says so itself).

## 7. Untested

- The real Gemini per-minute and per-day quota of this key, its real latency for the grading prompt, and its error rate.
- Behaviour on the lab network, and on the lab PCs' browsers under 34 simultaneous users.
- Whether the shared budget leaves enough room for the tutor and advisor if they are enabled during a pilot. They are off today.
