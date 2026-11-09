# Review package - UNVERIFIED drafts for OS, CA, DBMS (174 solutions)
Status: **all UNVERIFIED. Kept in `backend/content-drafts/`. Not promoted to `src/`, not imported or seeded, not VERIFIED, not PUBLISHED.** Promotion needs your separate approval after instructor review. Nothing here touches a database, historical attempt or existing question.

## 1. Course-wise summary
| Course | Problem-Solving questions | Drafted | With a stated final answer | Machine-checked rows | Flagged for reviewer | State |
|---|---|---|---|---|---|---|
| OS | 54 | 54 | 10 | see section 4 | 0 | draft complete, awaiting review |
| CA | 60 | 60 | 14 | see section 4 | 2 (#52, #17) | draft complete, awaiting review |
| DBMS | 60 | 60 | 21 | see section 4 | 0 (see section 5 for conventions) | draft complete, awaiting review |
| Total | 174 | 174 | 45 | 60 checks, 60 passed | | none verified |
Per-topic counts: `backend/content-drafts/DRAFT_SUMMARY.json`. Draft file per course: `backend/content-drafts/<course>/workedSolutions.draft.json`.

## 2. Question-to-solution mapping
`backend/content-drafts/review-package/QUESTION_SOLUTION_MAPPING.csv` has one row per question (174 rows): course, zero-based index in that course's Problem-Solving list, topic, subtopic, difficulty, maxScore, draft status, whether a final answer is stated, reviewer-note flag, and the full question text. The link is the **exact question text** (the same key the live OOP/SPL/DSA solutions use), so no question ID or text was altered. Check run: every question matched exactly once; no orphan solution.

## 3. Marking criteria
`backend/content-drafts/review-package/MARKING_CRITERIA.csv` lists all 659 criteria (course, question index, criterion number, marks, criterion text). They are copied from each question's existing `expectedConcepts` and the 5 marks split across them (first criteria get the extra marks; if a question has more concepts than marks, the trailing ones are merged). Every question's criteria sum to its maxScore. Partial credit inside a criterion is the marker's discretion. **Reviewer decision needed:** whether this mark split is acceptable or the instructor wants weighted criteria (for example calculation steps worth more than the final value).

## 4. Calculation verification evidence
`backend/content-drafts/review-package/verifyCalculations.cjs` recomputes the answers in code (no database, no network) and writes `CALCULATION_EVIDENCE.md`. **60 checks, 60 passed.** Covered: FIFO/LRU/OPT page-fault counts, SRTF/Round Robin/FCFS schedules, paging translation, first/best-fit allocation, inode maximum size, binary addition, two's complement, fraction conversion, IEEE 754, signed overflow, Boolean equivalences (truth tables), K-map answers, NAND constructions, CPU time and Amdahl figures, functional-dependency closures, candidate keys, minimal-cover redundancy tests, schedule serializability and two-phase-locking. Not machine-checkable (needs a human): prose explanations, designs, SQL text and relational-algebra text (their logic was reasoned, not executed against a database).
Re-run: `node content-drafts/review-package/verifyCalculations.cjs`; draft rules: `node content-drafts/validateDrafts.cjs`.

## 5. Convention issues that need an instructor decision
**CA #52 - stalls without forwarding.** Pipeline IF-ID-EX-MEM-WB; ADD writes R1 in WB (cycle 5); SUB would read in ID (cycle 3).
- If the register file writes in the first half and reads in the second half of a cycle, SUB can read in cycle 5: **2 stalls**.
- If a same-cycle read of a value being written is not allowed, SUB reads in cycle 6: **3 stalls**.
- The question's expected-concepts text only says "multiple stall cycles". The draft states 2 and notes 3. The instructor must say which convention the course uses (the grader and the answer key should match).

**CA #17 - K-map.** Minterms 0,1,2,5,6,7 give two equally minimal sums of products: `A'B' + BC' + AC` and `A'C' + B'C + AB`. Both are in the draft and both were checked equal to the function. The marking rule should accept either.

## 6. Textbook assumptions that need instructor confirmation
**OS**
- #48/#52: classic Unix inode (12 direct pointers; 4 KB blocks, 1024 pointers per indirect block); "10th block" taken as logical block 9 (zero-based) and the draft says counting from 1 gives the same direct-pointer result.
- #18, #20, #22, #23: arrival at the stated times, ties broken by arrival order, context-switch time ignored in schedules; the 8-15 ms quantum advice follows the usual "about 80% of bursts finish within one quantum" rule of thumb.
- #24, #27, #29: semaphore pseudocode with wait/signal; the readers-writers version is the "readers-preference" one (writers can starve, stated in the draft).
- #30, #33, #34: Banker's validation order (Request <= Need, then <= Available).
- #10: overhead figure c/(q+c) and the example numbers (1 ms, 4 ms) are illustrative.
- #43: the draft remarks that 3 frames give 9 faults (Belady's anomaly); this is verified but goes beyond the question.
- #47: OPT trace tie-breaking and the claim "no algorithm can beat OPT" (standard result).

**CA**
- 5-stage MIPS-like pipeline; forwarding from EX/MEM; branch resolved in EX/MEM; register file write-then-read in one cycle (see #52).
- #22: single-bus datapath = 3 cycles and three-bus = 1 cycle (typical Hamacher/Mano-style datapath; other textbooks differ).
- #5: counts three memory accesses for indirect addressing (fetch + pointer + operand).
- #20: stack grows downward and SP is decremented before the push.
- #23: micro-operation names (MAR/MDR/IR, PC+1 versus +4) follow a generic register-transfer notation.
- #32, #34, #35: example latencies and "hundreds of times cheaper per byte" are illustrative orders of magnitude, not measured data.
- #36, #40: write-allocate versus no-allocate and the write buffer are described as options.
- #28: opcode-expansion example (4+4+4+4 layout) is illustrative.
- #53: 2-bit saturating counter with static backward-taken/forward-not-taken fallback.

**DBMS**
- SQL is written in portable ANSI style; #58 uses SQL Server style `INCLUDE` and `CLUSTERED` syntax (other systems differ, for example PostgreSQL `INCLUDE` only on B-tree indexes and no clustered keyword).
- Relational algebra uses the symbols π, σ, ⋈, ÷, −, ∩, ∪ with set semantics.
- #6: ISBN chosen as the key (one row per edition, not per physical copy).
- #36: two acceptable 1NF repairs are shown; the course may prefer only the separate-relation form.
- #35: the FD set was found already minimal (verified by closure tests); candidate keys A, E, CD, BC.
- #47: write-ahead logging with redo-then-undo recovery (ARIES-style outline, simplified).
- #49/#52: wait-die as the example prevention scheme; victim criteria (least work, youngest) are examples.
- #59: B+ tree split convention (leaf: copy the separator up; internal: move the middle key up) and a maximum of 4 keys in the example leaf.
- #53: strict 2PL is shown to allow deadlock while preserving serializability.

## 7. Review workflow proposed (needs your approval to start)
1. Instructor reviews each course using the CSV files, `workedSolutions.draft.json` and the evidence file; records accept / edit / reject per question and decides the section 5 conventions.
2. Edits are made to the drafts (still UNVERIFIED).
3. Only items the instructor accepts become candidates for the question-bank VERIFIED state, via the audited verification process in `UNIFIED_ARCHITECTURE_V2.md` (section 6). Promotion into `src/` or the database is a separate approval.
