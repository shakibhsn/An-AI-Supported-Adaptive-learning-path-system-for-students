# UIU CSE syllabus alignment - compatibility report (no changes made)

Status: **inspection only.** No code, schema or data was modified. Source: the seven UIU syllabus PDFs you supplied (DSA I CSE 2215, DSA II CSE 2217, OOP CSE 1115, SPL CSE 1111, OS CSE 4509, CA CSE 3313, DBMS CSE 3521). Instructor names, e-mails and phone numbers in the PDFs are intentionally not copied anywhere.

This supersedes the earlier audit (`docs/SYLLABUS_AUDIT_REPORT.md`), which had to use a generic provisional reference. Several of its "missing" items (dynamic programming, greedy, MST, NP) belong to **DSA II**, not DSA I.

Reading rule used below: the **weekly Lecture Outline** is what is taught and examined, so it is treated as the primary source. Items that appear only in the "Course Contents (approved by UGC)" paragraph are marked *listed, not scheduled*.

## 1. Architecture compatibility

| Area | Finding | Verdict |
|---|---|---|
| Core engine (mastery, adaptive path, assessment, thresholds) | No course, topic or university constant in services/controllers. The only institution coupling is `UNIVERSITY_EMAIL_DOMAIN` (env, default `uiu.ac.bd`). | Already neutral - keep untouched |
| Content format | Manifest-driven JSON per course (`course.json`, assessment/diagnostic/practice/expanded/materials). Extra JSON fields are ignored by the loader. | Good - a syllabus layer can be added in JSON with no code risk |
| Seeding | `seedCourses.ts` **skips any existing course**; `seed.ts` wipes data (dev only). There is no tool to update an existing course. | **Gap** - a safe "sync" tool is needed |
| Topic model | `Topic` has only `name`, `description`, one `prerequisiteTopicId`. No order, unit, active/hidden flag. 32 foreign keys point at topics. | **Gap** - cannot express syllabus sequence, or hide an out-of-syllabus topic, without a small additive migration |
| Topic identity | Questions, materials and assessments are matched to topics by **name** in the JSON; student rows by topic **id**. | Renames must update the existing row, never delete+create |
| Prerequisites | Single parent per topic; only within one course. The syllabus's cross-course prerequisites (SPL -> OOP, DSA I -> DSA II/DBMS) are not modelled. | Informational only; acceptable |
| Course key | `Course.code` is globally unique. Frontend derives its key from `code.toLowerCase()`. | A second institution's "DSA" would collide - future issue, not needed now |
| Frontend | Per-course colour maps for the six keys, **with a `DEFAULT` fallback** (a new course key renders). Prompt chips hardcode 12 topic names for DSA/OOP/SPL. | Renaming those topics would orphan the chips (they still send, but lose context) |
| **Diagnostic retake** | Submitting a diagnostic **overwrites** mastery for each answered topic (one question per topic), it does not blend. | **Hazard** - never ask existing students to retake the full diagnostic to reach new topics |

## 2. Student data that must be preserved (dev DB, aggregate counts)

| Course | Students with mastery | Mastery rows | Assessment attempts | Learning paths | Risk of change |
|---|---|---|---|---|---|
| DSA | **38** | 285 | 24 | 39 | **High** - every topic is in use |
| OOP | 3 | 16 | 14 | 8 | Low-medium |
| OS | 2 | 18 | 0 | 2 | Low |
| SPL | 2 | 9 | 11 | 2 | Low |
| CA | 0 | 0 | 2 (unfinished) | 0 | None - free to restructure |
| DBMS | 0 | 0 | 0 | 0 | None - free to restructure |

DSA topic usage: Arrays 38 mastery rows / 14 attempts; Linked Lists, Recursion, Trees, Graphs, Hashing, Stacks, Queues 35-36 each. Hashing alone sits in 31 learning paths.

## 3. Course-by-course mapping (syllabus -> platform)

Legend: **OK** aligned · **EXT** exists but needs syllabus subtopics added · **NEW** topic to add · **OUT** exists but is not in the weekly outline.

### DSA - CSE 2215 "Data Structure and Algorithms I" (platform course `DSA`)
| Syllabus (weeks) | Platform today | Status |
|---|---|---|
| Intro, complexity analysis, loops, best/worst/avg, Big-O/Omega/Theta (1-4) | none | **NEW** Algorithm Analysis |
| Arrays: memory mapping, 1-D, 2-D row/column-major (5) | Arrays | **EXT** (2-D mapping) |
| Recursion (6) | Recursion | OK |
| Linear and binary search (7) | only a subtopic | **NEW** Searching |
| Selection sort, counting sort, (insertion sort wk1), heap sort (8, 23) | none | **NEW** Sorting |
| Linked lists: singly, doubly, circular (9-11) | Linked Lists | **EXT** (doubly, circular) |
| Stack: array/LL implementation; Hanoi, infix->postfix, postfix evaluation (13, 15) | Stacks | **EXT** |
| Queue (14) | Queues | OK |
| Graphs: properties, adjacency matrix/list, BFS/DFS, DAG, topological sort (16-18) | Graphs | **EXT** (topological sort, DAG) |
| Trees: properties, traversals, applications (19-20) | Trees | OK / **EXT** |
| Binary search tree: create, insert, delete (21) | only a subtopic | **NEW** Binary Search Trees |
| Heap and priority queue (22-23) | none | **NEW** Heaps & Priority Queues |
| (not in DSA I) hash tables | Hashing | **OUT** - belongs to DSA II (31 learning paths use it) |

Prerequisite conflict: the syllabus teaches **Graphs (wk 16-18) before Trees (wk 19-23)**; the platform has `Graphs <- Trees`.

### DSA - CSE 2217 "DSA II" (not currently a platform course)
Analysis; divide and conquer, merge/quick sort, max-subarray; recurrences and Master theorem; greedy (activity selection, Huffman, fractional knapsack, coin change); dynamic programming (Fibonacci, coin change, 0/1 knapsack); disjoint sets; MST (Kruskal, Prim); shortest paths (Bellman-Ford, Dijkstra); hash tables and open addressing; string matching (naive, Rabin-Karp); NP-completeness. About 11 topics. **Decision needed** (section 6).

### OOP - CSE 1115 (Java; platform course `OOP`)
| Syllabus | Platform today | Status |
|---|---|---|
| Java basics: control flow, arrays, scope, reference variables, pass-by-value/reference, garbage collection | none | **NEW** |
| Class and object, initialization block, `this`, default values | Constructors (partly) | **NEW** Classes & Objects |
| Package, access modifiers | Access Modifiers | **EXT** (packages) |
| Encapsulation, getters/setters | Encapsulation | OK |
| Method and constructor overloading | Overloading | OK |
| Inheritance, `super`, Object class | Inheritance | **EXT** |
| Method overriding, `equals()`, `toString()` | subtopic only | **NEW** Method Overriding & Object class |
| `static` and `final` | Static Members | **EXT** (`final`) |
| Subclass polymorphism | Polymorphism | OK |
| Abstraction, abstract class; interface; abstract vs interface | Abstract Classes, Interfaces | OK |
| Exceptions: try/catch/finally, throw/throws, checked/unchecked, user-defined | Exception Handling | OK |
| **GUI basics, event handling** (CO2) | none | **NEW** x2 |
| **File I/O: streams, buffering, read/write** (CO2) | none | **NEW** |
| **Collections, ArrayList, Comparable/Comparator, sorting** (CO2) | none | **NEW** x2 |
| **Threads** (CO2) | none | **NEW** |
About 9 new topics. CO2 (GUI, files, collections, threads) is **40% of the final exam** and is entirely absent.

### SPL - CSE 1111 (C; platform course `SPL`)
| Syllabus | Platform today | Status |
|---|---|---|
| Program structure, variables, data types, input/output | Data Types | **EXT** |
| Operators, expressions, `math.h` | none | **NEW** |
| Decision making: if/else, switch | none | **NEW** |
| Loops, break/continue, patterns | none | **NEW** |
| Arrays 1-D, 2-D, matrix operations | only "Arrays & Pointers" | **NEW** |
| User-defined functions | none | **NEW** |
| Strings and string functions | Strings | OK |
| Structures | Structures | OK |
| Pointers, arithmetic, `&`/`*`, pass-by-reference | Pointers, Dereferencing, Arrays & Pointers | OK / **EXT** |
| File I/O | none | **NEW** |
| Recursion | Call Stack (partly) | **NEW** Recursion |
| Scope rules and storage classes (UGC contents) | Storage Classes | OK |
| (not in outline or contents) malloc/calloc/free | Dynamic Memory, Deallocation | **OUT** |
Listed-not-scheduled: unions, enums, header files, variable-length arguments, command-line parameters, error handling, graphics, linking, library functions. About 7 new topics. SPL currently starts at pointers; the syllabus starts at control flow.

### OS - CSE 4509 (platform course `OS`) - best aligned
| Syllabus | Platform today | Status |
|---|---|---|
| Role of OS; system calls | OS Fundamentals | OK |
| Process structure and states | Processes | OK |
| CPU and thread scheduling | CPU Scheduling, Threads | OK |
| Critical section, semaphores, monitors | Synchronization | OK |
| Swapping, paging, segmentation; virtual memory | Memory Management, Virtual Memory | OK |
| Deadlock: allocation, detection, avoidance, prevention, recovery | Deadlocks | OK |
| Internal file representation, directories, implementation | File Systems | OK |
| **Basic Linux commands** (CO6) | none | **NEW** |
| **Shell scripts** (CO6) | none | **NEW** |
| Inter-process communication, client-server (CO2; listed) | none | **NEW** (listed, not scheduled) |
CO6 (Linux and shell scripting) is a whole course outcome with no coverage. Syllabus order is memory -> deadlock -> files; the platform's prerequisite chain differs slightly (CPU Scheduling <- Threads).

### CA - CSE 3313 (MIPS, Patterson & Hennessy; platform course `CA`)
| Syllabus (weeks) | Platform today | Status |
|---|---|---|
| Components, performance, power wall, multiprocessors, Amdahl (1-3) | Computer Organization Fundamentals, Performance and Parallelism | OK |
| ISA, MIPS operations/operands, instruction representation, logical, branching, procedures, translating a program (4-8) | Instruction Set Architecture (generic) | **EXT** - rework to MIPS |
| Signed/unsigned numbers (5) | Number Systems... | OK |
| Arithmetic: add/subtract, multiplication, division, floating point (9-11, 13) | partly inside Number Systems | **NEW** Computer Arithmetic |
| Datapath, non-pipelined MIPS (14-15) | CPU Organization | **EXT** |
| Pipelining, hazards, pipelined datapath, forwarding/stalling, branch prediction (16-19) | Pipelining | OK |
| Memory hierarchy, cache, miss, performance (20-21) | Memory Hierarchy, Cache Memory | OK |
| **Virtual memory, page faults, address translation** (22-23) | none | **NEW** |
| Digital logic | Digital Logic and Boolean Concepts | **OUT** - covered by the prerequisite courses |
| I/O systems, DMA, interrupts (UGC contents) | I/O Organization | **OUT** of weekly outline (listed) |
| Interleaved memory (CO4 statement) | none | *Needs verification* - named in CO4 but not in the weekly plan |
About 3 new topics plus MIPS rework.

### DBMS - CSE 3521 (platform course `DBMS`)
| Syllabus | Platform today | Status |
|---|---|---|
| Intro, data models, administration | Database Fundamentals | OK |
| Relational algebra basic/complex | Relational Algebra | OK |
| Security and integrity | none | **NEW** |
| Schemas, DDL/DML | Database Fundamentals, SQL | **EXT** |
| Relational constraints; simple and complex queries | Relational Model, SQL | OK |
| Views | none | **NEW** (or fold into SQL) |
| ER model and design case study | ER Model | OK / **EXT** (design) |
| Functional dependencies; normalization and normal forms | Functional Dependencies, Normalization | OK |
| Indexing, B+ tree | Indexing | OK |
| Hashing: static and dynamic | none | **NEW** (or fold into Indexing) |
| Transactions: states, consistency, serializability, atomicity, backup | Transactions | OK / **EXT** (backup) |
| RAID, file storage management | none | **NEW** |
| (not in outline) locking, 2PL, timestamp ordering | Concurrency Control | **OUT** |
About 3-4 new topics.

## 4. Totals and content effort

About **32 new topics** for the six existing courses (DSA 5, OOP 9, SPL 7, OS 3, CA 3, DBMS 3-4), plus extensions to about 15 existing topics, and about 11 more if DSA II becomes a seventh course.
Each new topic follows the platform standard: 30 assessment questions (10 easy / 10 medium / 10 hard; 18 MCQ, 6 short, 6 problem-solving), 4 rolling-practice, 1 diagnostic, about 5 practice, 3-4 materials. That is roughly **960 assessment questions**, 130 rolling-practice questions and 100+ materials. Question accuracy needs subject review; **materials must be real, verified links** (the syllabi cite textbooks and, for DSA II, geeksforgeeks.org and shafaetsplanet.com as references).

## 5. Proposed architecture (modular, institution-neutral)

1. **Syllabus manifest per course (JSON only, zero code risk).** A `syllabus.json` beside `course.json`: `syllabusId` (e.g. `uiu-cse-fall-2026`), official course code/title, source, units with week ranges and `scheduled`/`listed` flags, each mapped to platform topics and subtopics. The engine never reads it; it feeds a coverage validator and the sync tool.
2. **Coverage validator (read-only script).** Fails if a scheduled syllabus line has no topic, a topic has fewer than the platform minimum questions, or a subtopic has under 5 questions. Replaces the manual checklist.
3. **Sync tool (new, dry-run by default).** Diffs manifest vs database and only: adds topics, questions, materials; renames a topic by explicit `renamedFrom` (same row id); updates prerequisites; **never deletes** anything that has student data. Runs in one transaction, preceded by a database backup.
4. **Small additive migration (needs approval).** `Topic.isActive Boolean @default(true)`, `Topic.sortOrder Int?`, `Topic.unit String?`. Non-destructive (ADD COLUMN with defaults). Lets out-of-syllabus topics be hidden without deleting student history, and shows topics in syllabus order. Every topic-listing query (about a dozen) must then filter on it; I would add tests that a hidden topic never reaches the UI, learning path, gaps or assessments.
5. **Neutrality for the future.** When a second syllabus exists, `courseDataLoader.ts` gets a single path indirection (`data/syllabi/<syllabusId>/<course>/`, selected by one env var). Adding a syllabus then means adding a folder. A composite (syllabus, code) key for `Course` is a later migration, deliberately not done now.
6. **Frontend (separate approval).** Replace the hardcoded prompt-chip topic names with data from the API; the colour maps already fall back to `DEFAULT`.

## 6. Decisions needed before anything changes

1. **DSA scope.** `DSA` = DSA I only (recommended, matches the six-course list), or also add **DSA II as a seventh course** (the PDF supplied)? And where does **Hashing** go: it is DSA II content, but 35 students have mastery on it and 31 paths include it. Options: (a) keep it visible as an "extension" in DSA, (b) hide it from DSA (needs the `isActive` migration; history kept), (c) move it to DSA II.
2. **Source of truth.** Confirm: weekly Lecture Outline = scheduled/primary; UGC-only items = optional "listed" tier (add later, not now).
3. **Out-of-syllabus existing topics** (SPL Dynamic Memory and Deallocation, CA Digital Logic and I/O Organization, DBMS Concurrency Control, DSA Hashing): keep as visible enrichment, hide, or retire. No deletion is proposed for any topic with student data.
4. **Schema.** Approve the additive `isActive/sortOrder/unit` migration (recommended), or accept no hiding and no ordering.
5. **Existing students and new topics.** Because a diagnostic retake overwrites mastery, new topics should be reached through the per-topic assessment (it works without prior mastery) or a *new-topics-only* supplementary diagnostic. Please confirm.
6. **Content authoring.** AI-drafted questions in review batches by course, with you (or a teacher) approving each batch? Reference materials limited to links that are actually verified.
7. **CA scope items.** Interleaved memory (in CO4, not in the weekly plan) and I/O/DMA (in the UGC list only): include or not.
8. **Prerequisites that follow the syllabus order** (e.g. Graphs before Trees in DSA I). Changing them alters existing students' next generated paths. Apply, or keep today's chain?

## 7. Safe rollout order (after approval)

| Step | Work | Risk |
|---|---|---|
| 1 | Write `syllabus.json` for the six courses and the read-only coverage validator (no database touched) | None |
| 2 | Author new-topic content as JSON drafts, in reviewed batches (CA, DBMS first) | None until applied |
| 3 | Build the sync tool; rehearse on **`minova_test`** with synthetic students that mimic the real footprint (not copies of real students) | Low |
| 4 | Additive migration, if approved; tests that hidden topics never leak | Low-medium |
| 5 | Back up, then apply: **CA and DBMS** (no students) -> SPL, OS, OOP (2-3 students) -> **DSA last** (38 students) | Rising |
| 6 | Frontend tolerance changes, if approved | Low |
Rollback at every step: pre-change `pg_dump`, plus the sync tool's change log. Existing assessment snapshots (`servedQuestions`) are frozen per attempt, so history is unaffected by new questions. Retained topic ids never change.
