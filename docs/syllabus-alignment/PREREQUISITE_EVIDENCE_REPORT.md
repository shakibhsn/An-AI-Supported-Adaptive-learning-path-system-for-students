# Prerequisite edges - evidence, risk and impact report (REPORT ONLY; nothing changed)

Scope: only the pending prerequisite-edge changes. No code, database record, schema, prerequisite or student progress was modified. All database access was read-only (dev DB `studyguard`, which is also unmigrated for the timed-assessment and syllabus migrations). Temporary analysis scripts were deleted afterwards. Builds on `PREREQUISITE_PROPOSAL.md` and `VERIFICATION_REPORT.md`; this report re-verifies them against the live data and corrects two over-stated labels (section 2).

## 1. What a prerequisite actually does in this system (verified in code)
- `Topic.prerequisiteTopicId` holds ONE parent per topic. It is read only by the path generator (`adaptiveEngine.service.ts`, via `learningPath.service.getPrerequisiteMap`) and by the reason-text builders (`insights.controller`, `profile.controller`).
- The path generator (a) adds every ancestor of a weak topic to the path, (b) orders by chain depth, then revision-first, then lowest score, and (c) treats an ancestor with NO mastery record as Weak/Critical and inserts it.
- **Prerequisites do not lock anything.** No code or screen blocks a topic, a practice set or an assessment tier because a prerequisite is unmastered (assessment tiers unlock by Easy/Medium percentage only; the front end does not use `prerequisiteTopicId`). So no edge can make a topic *inaccessible*; the worst outcome is a different path order or membership.
- A path changes only when it is next regenerated (after an assessment, practice, follow-up, or an explicit regenerate). Stored paths are untouched by an edge change. Today: 36 active paths, 195 items, all `pending`, none `completed`. Mastery rows, attempts, unlocks and history are not read by the edge logic and cannot change.
- **Cycle hazard (important):** `computeDepth` recurses with no cycle guard, so a cycle makes path regeneration throw a stack overflow. Callers: assessment submit catches it (result is kept); **practice submit and follow-up submit do not catch it** (mastery is saved, then the request returns 500). No cycle exists today (checked for all 6 courses, and for every proposed end-state graph below).
- **Edges are independent of both pending migrations.** They update an existing column; neither the timed-assessment table nor the syllabus columns are needed. `seedCourses` skips existing courses, so editing `course.json` alone would NOT change the database: applying edges needs a dedicated, dry-run-by-default sync that changes only `prerequisiteTopicId`.

## 2. Evidence and its limits (read this before the table)
- Source: the official weekly lecture outlines as recorded in the six `syllabus.json` manifests (status `PENDING_VERIFICATION`, `instructorConfirmed: false`). **Nothing in the recorded evidence states a topic-to-topic prerequisite.** The outlines give a weekly order; every edge below is therefore an inference from (W) weekly order and/or (C) conceptual/textbook reasoning. I cannot confirm from the manifests what the PDFs say about course-level prerequisites beyond: SPL names "CSE 1110" without defining it; OS lists none.
- Corrections to my earlier proposal: the labels "E" (outline states the dependency) used for Pipelining, Event Handling and RAID were over-stated. The outline lists those items near each other ("Pipelined Datapath", a GUI application with event handling, RAID in the same class as backup) but does not use dependency wording. Treat them as W + C.
- Also corrected: DSA `Sorting` spans Weeks 1-3 (insertion sort is introduced before Arrays, Wk5) and Wk8 (selection/counting sort "on arrays"). `Sorting <- Arrays` is therefore only partly supported.
- No instructor has confirmed anything. Where a choice among defensible parents is judgement, I say so.

## 3. Current graph (dev DB == seed files for all 6 courses, 0 mismatches)
DSA: Arrays, Recursion roots; Linked Lists/Stacks/Queues/Hashing <- Arrays; Trees <- Recursion; Graphs <- Trees.
OOP: Access Modifiers, Overloading, Constructors, Static Members, Exception Handling roots; Encapsulation <- Access Modifiers; Inheritance <- Encapsulation; Polymorphism, Abstract Classes <- Inheritance; Interfaces <- Abstract Classes.
SPL: Data Types, Call Stack roots; Pointers, Structures, Storage Classes <- Data Types; Dereferencing, Arrays & Pointers, Dynamic Memory <- Pointers; Deallocation <- Dynamic Memory; Strings <- Arrays & Pointers.
OS: OS Fundamentals root; Processes, Memory Management, File Systems <- OS Fundamentals; Threads <- Processes; CPU Scheduling, Synchronization <- Threads; Deadlocks <- Synchronization; Virtual Memory <- Memory Management.
CA: Computer Org. Fundamentals, Number Systems roots; Digital Logic <- Number Systems; CPU Organization, Memory Hierarchy, I/O Organization <- Comp. Org. Fund.; ISA <- CPU Organization; Pipelining <- ISA; Performance & Parallelism <- Pipelining; Cache <- Memory Hierarchy.
DBMS: Database Fundamentals root; ER Model, Transactions <- Database Fundamentals; Relational Model <- ER Model; SQL, Relational Algebra, Functional Dependencies <- Relational Model; Normalization <- Functional Dependencies; Indexing <- SQL; Concurrency Control <- Transactions.
(Rollback of any change = restore the exact "current parent" shown in the tables below.)
Students (topics with mastery rows): DSA 38, OOP 3, SPL 2, OS 2, CA 0, DBMS 0.

## 4. Edges between EXISTING topics (the decisions)

Impact numbers come from running the real path generator in memory on each student's actual mastery, current graph vs graph with only that edge changed.

### E1. DSA `Graphs`  (current: Trees  ->  proposed: Queues)
- **Evidence:** Graphs Wk16-18 (adjacency matrix/list, BFS/DFS, DAG, topological sort); Trees Wk19-20, i.e. taught AFTER graphs. Queue Wk14; stack applications Wk15. The current edge contradicts the weekly order. The outline states no dependency in either direction.
- **Justification:** removing `Graphs <- Trees` is well supported (W). Choosing Queues is judgement (C: BFS uses a queue). The outline equally names arrays (adjacency matrix, Wk5) and linked lists (adjacency list, Wk9-11) as the representations.
- **Alternatives simulated (38 students):** Queues changes 1 path (order only); Linked Lists 1; Arrays 2; Stacks 3 (2 with new membership, avg path +0.06 because 33/35 students are Weak in Stacks); no parent 4; strict chain (Queues + Trees <- Graphs) 31/38 with avg length 5.55 -> 6.92 (not recommended).
- **Student impact (Queues):** of 35 students with a Graphs record, parent Queues is Mastered for 31, not mastered for 4, missing for 0. Next path changes for 1/38 (first step differs, same members). The 4 students with Graphs not mastered also have Trees not mastered.
- **Risks:** low. No cycle, depth stays 2, no missing-record insertion. Cosmetic: reason text "Queues unlocks ..." (the reverse lookup keeps only one child per parent).
- **Recommendation: APPROVE** (removal of Trees is evidenced; the parent choice is low-risk and reversible; instructor confirmation of Queues vs Linked Lists is desirable but not blocking).

### E2. SPL `Strings`  (current: Arrays & Pointers  ->  proposed: Data Types)
- **Evidence:** Strings Wk15-16; Data Types Wk1-2 ("declaration and use of variables & data types"). `Arrays & Pointers` is OPTIONAL (UGC paragraph only, no weekly entry), already decided to be hidden.
- **Justification:** with `Arrays & Pointers` hidden, a CORE topic would keep a hidden parent, so a weak-Strings student would be sent to a topic the student cannot see. The edge is needed for consistency with the hidden-topic decision. Data Types is an interim parent: the better parent (a SPL `Arrays` topic, Wk10-11) does not exist yet (see D3).
- **Impact:** 2 SPL students; 1 has Strings (Mastered; parent Data Types Mastered). Next path changes for 0/2.
- **Risks:** low; no cycle; depth 3 -> 3.
- **Recommendation: APPROVE** (interim; revisit as D3 when SPL Arrays exists).

### E3. OS `CPU Scheduling`  (current: Threads  ->  proposed: Processes)
- **Evidence:** Processes Wk2-3; CPU Scheduling Wk4-5 (Wk5 entry includes "Thread Scheduling (Contd.)"); Threads Wk5 ("Process and Threads"). Threads is taught as scheduling is already under way, so the current edge contradicts the order. Synchronization <- Threads (Wk7-10) is unaffected.
- **Impact:** 2/2 OS students: both Weak in Processes and CPU Scheduling. Paths change in ORDER only (CPU Scheduling moves ahead of Virtual Memory and Synchronization); same members, same first step; length 8.0 -> 8.0.
- **Risks:** low; no cycle; depth 4 -> 4. Cosmetic: Processes would then have two children (Threads, CPU Scheduling) in the reason text.
- **Recommendation: APPROVE.**

### E4. OOP `Exception Handling`  (current: none  ->  proposed: Inheritance)  [optional]
- **Evidence:** Inheritance Wk8-9; Exception Handling Wk15-16 ("User Defined Exception" is the only item that builds on inheritance). The outline states no dependency.
- **Impact:** 1 of 3 students has it (Weak; parent Inheritance Weak); order-only change. A student weak ONLY in Exception Handling would gain up to 3 revision/ancestor steps (Access Modifiers, Encapsulation, Inheritance) for one subtopic of dependency.
- **Risks:** adds a 4-deep chain on thin evidence; benefit small.
- **Recommendation: REJECT** (keep it a root unless the instructor says otherwise).

### E5-E8. CA (0 students, so no path impact)
| # | Topic | Current | Proposed | Evidence (weeks) | Recommendation |
|---|---|---|---|---|---|
| E5 | Instruction Set Architecture | CPU Organization | Computer Org. Fundamentals | ISA Wk4-8 is taught before the datapath (CPU Org. Wk14-15); Fundamentals Wk1-2. Note ISA Wk5 also covers signed/unsigned numbers (overlaps Number Systems); single-parent limit | **APPROVE** |
| E6 | CPU Organization | Computer Org. Fundamentals | Instruction Set Architecture | Datapath/MIPS implementation Wk14-15 after ISA Wk4-8 (C: the datapath implements the ISA) | **APPROVE** - but see ordering hazard |
| E7 | Pipelining | Instruction Set Architecture | CPU Organization | Wk16-19 ("Pipelined Datapath & Control", hazards) after the non-pipelined datapath Wk14-15. Outline does not state the dependency (W + C) | **APPROVE** |
| E8 | Performance and Parallelism | Pipelining | Computer Org. Fundamentals | Performance Wk2, Power Wall/Amdahl Wk3 are taught before pipelining Wk16-19; the current edge contradicts the order. Wk2 also appears under Fundamentals | **APPROVE** |
- **Ordering hazard (found by simulation):** applying E6 BEFORE E5 creates a cycle (CPU Org. <- ISA <- CPU Org.). Apply E5 -> E6 -> E7 -> E8 in one transaction, with an acyclicity check before commit. The final CA graph has no cycle (max depth 4 -> 3).
- **Risk:** none for students (0 records); the only risk is the cycle if mis-ordered.

### E9-E10. DBMS (0 students)
| # | Topic | Current | Proposed | Evidence | Recommendation |
|---|---|---|---|---|---|
| E9 | Relational Model | ER Model | Database Fundamentals | Relational Model Wk6 is taught before ER Model Wk10-11, so the current edge contradicts the order; Wk1 already introduces relational databases | **APPROVE** |
| E10 | Relational Algebra | Relational Model | Database Fundamentals | Algebra Wk2-3 is taught BEFORE the Relational Model unit (Wk6), but the Database Fundamentals evidence supporting it is Wk1 only (Wk5 is later). Conceptually algebra operates on relations, so an instructor may prefer to keep Relational Model as its parent and treat Wk6 as a revisit | **NEEDS INSTRUCTOR CONFIRMATION** (no student impact either way) |
- DBMS final graph: no cycle, max depth 4 -> 3 (E9 and E10 together).

## 5. Edges that attach NEW topics (cannot affect any existing student)
Each points from a topic that does not exist yet to an existing or new parent. They matter only when the topic is authored (separate approval). Weekly check run against the manifests:

| Course | Edge (child <- parent) | Weekly order | Recommendation |
|---|---|---|---|
| DSA | Searching <- Arrays | parent Wk5 before child Wk7 | Approve |
| DSA | Sorting <- Arrays | child spans Wk1-3 AND Wk8; insertion sort precedes Arrays | **Needs Instructor Confirmation** |
| DSA | Binary Search Trees <- Trees | Wk19-20 then Wk21 | Approve |
| DSA | Heaps and Priority Queues <- Trees | Wk19-20 then Wk22-23 (C only: a heap is a binary tree) | Needs Instructor Confirmation |
| DSA | Algorithm Analysis (root) | Wk1-4 | Approve (no edge) |
| OOP | Classes and Objects <- Java Basics | Wk2-3 then Wk4-5 | Approve |
| OOP | Event Handling <- GUI Basics | Wk17 then Wk18 (co-occurrence, not stated dependency) | Approve |
| OOP | Java Basics, GUI Basics, File I/O, Collections, Threads (roots) | - | Approve (no edge) |
| SPL | Operators and Expressions <- Data Types | Wk1-2 then Wk3-4 | Approve |
| SPL | Decision Making <- Operators | Wk3-4 then Wk5-6 (C) | Approve |
| SPL | Loops <- Decision Making | Wk5-6 then Wk7-9 | Approve |
| SPL | Arrays <- Loops | Wk7-9 then Wk10-11 (C) | Approve |
| SPL | Functions <- Arrays | Wk10-11 then Wk13-14 (order only; functions do not logically need arrays) | Needs Instructor Confirmation |
| SPL | Recursion <- Functions | Wk13-14 then Wk21 | Approve |
| SPL | File Handling <- Pointers (optional) | Wk19 then Wk20 (C: FILE pointers) | Needs Instructor Confirmation |
| OS | Linux Commands <- OS Fundamentals; Shell Scripting <- Linux Commands | Wk1 -> Wk22 -> Wk23 | Approve |
| CA | Computer Arithmetic <- Number Systems | Wk5/13 and Wk9-13 (overlap) | Approve |
| CA | Virtual Memory <- Cache Memory | Wk20-21 then Wk22-23 | Approve |
| DBMS | Security and Integrity <- Database Fundamentals | Wk1/5 and Wk4 (overlap) | Approve |
| DBMS | File Storage and RAID <- Transactions | RAID shares a Wk22 class with backup/atomicity (co-occurrence) | Needs Instructor Confirmation |
Graph checks (existing + phase-1 + new edges): no cycles, no dangling parents, in every course. Max depth: DSA 2, OOP 4, SPL 6 (Recursion), OS 4, CA 3, DBMS 3.

## 6. Deferred edges (an EXISTING topic gets a NEW parent) - do not decide now
These would insert a baseline-less new topic into existing students' paths (treated as Weak/Critical), so they stay deferred until baselines exist (the supplementary-diagnostic decision).
| Edge | Evidence | Recommendation / risk |
|---|---|---|
| OOP Access Modifiers <- Classes and Objects | Wk4-5 then Wk6 | Needs Instructor Confirmation; OOP chain depth 4 -> 6 |
| OOP Constructors <- Classes and Objects | same weeks (Wk4-5; the outline repeats Wk4/Wk5 rows) | Needs Instructor Confirmation |
| SPL Strings <- Arrays (new) | Arrays Wk10-11 before Strings Wk15-16; strings are character arrays (better than E2's interim parent) | Approve in principle, when SPL Arrays exists |
| SPL Pointers <- Functions (new) | Functions Wk13-14; Wk19 covers pass-by-reference with pointer arguments | Needs Instructor Confirmation; makes `Deallocation` 9 levels deep (4 -> 9), so one weak topic would pull in up to 9 steps |
| SPL Data Types <- Program Structure and I/O | both Wk1-2 (no ordering evidence) | **Reject** |

## 7. Special handling for existing student records
- **None required for mastery, attempts, history or unlocks** - they are not read by the edge logic. No mastery row is created or changed by an edge change.
- **Stored paths** stay as they are until the next regeneration. Students whose next path would differ: DSA 1 (E1), OS 2 (E3), SPL 0 (E2), OOP 1 only if E4 (not recommended). If you want those paths refreshed immediately instead of on the next activity, that is a write needing its own approval; I recommend waiting for natural regeneration.
- **Completed items:** none exist in active paths (all 195 pending), so no completion state can be lost. (Existing behaviour, unrelated to edges: regeneration creates a fresh path.)
- **No missing-record insertion:** for E1, E2, E3 the new parent has a record for every student who has the child (E1: 31 Mastered, 4 not mastered, 0 missing).
- **Application procedure (if approved):** a dry-run-by-default tool that changes only `prerequisiteTopicId`, prints the exact before/after for every edge, refuses to commit if the resulting graph has a cycle or a dangling parent, applies CA edges in the order E5->E8 in one transaction, updates the matching `course.json` values so the seed and database stay consistent, and writes a restore list. Needs a backup first (the verified dev backup procedure already exists) and no schema change.
- **Recommended hardening (separate, code change, needs approval):** add a cycle guard to `computeDepth` so a bad edge can never cause a 500 in practice/follow-up submit.

## 8. Summary of recommendations
| Edge | Recommendation |
|---|---|
| E1 DSA Graphs <- Queues | Approve |
| E2 SPL Strings <- Data Types | Approve (interim) |
| E3 OS CPU Scheduling <- Processes | Approve |
| E4 OOP Exception Handling <- Inheritance | Reject |
| E5 CA ISA <- Comp. Org. Fundamentals | Approve |
| E6 CA CPU Organization <- ISA | Approve (apply after E5) |
| E7 CA Pipelining <- CPU Organization | Approve |
| E8 CA Performance & Parallelism <- Comp. Org. Fundamentals | Approve |
| E9 DBMS Relational Model <- Database Fundamentals | Approve |
| E10 DBMS Relational Algebra <- Database Fundamentals | Needs Instructor Confirmation |
| New-topic edges | Approve in principle (applies only once the topic is authored), except 5 that need instructor confirmation: Sorting, Heaps, Functions, File Handling, RAID |
| Deferred edges | Defer; Strings <- Arrays approve in principle; Data Types <- Program Structure reject; the rest need confirmation |

## 9. Missing / uncertain information
No instructor confirmation; the outlines give weekly order, not dependencies; course-level prerequisites (SPL's "CSE 1110", OS none) are not defined in the sources; weekly order and conceptual order can differ (E10, Sorting); the platform can express only one parent per topic, so true multiple prerequisites (Stacks need arrays AND linked lists; Graphs need a queue AND a stack) cannot be represented.
