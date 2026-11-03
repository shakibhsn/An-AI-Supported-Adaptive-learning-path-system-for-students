# UIU CSE curriculum verification and change plan (planning only - nothing implemented)

Evidence: the seven official UIU syllabus PDFs (DSA I CSE 2215, OOP CSE 1115, SPL CSE 1111, OS CSE 4509, CA CSE 3313, DBMS CSE 3521; DSA II CSE 2217 supplied but **not** an active course). Project evidence: the six course manifests, the live dev database (aggregate counts only), the path engine source, and read-only simulations that wrote nothing. Instructor names/contacts in the PDFs are not copied.

**Rule applied throughout:** official *weekly outline* = primary. A topic is **CORE** only if the weekly outline names it. Items found only in the "Course Contents (UGC)" paragraph or in the CO statements are **OPTIONAL**. Existing project content that appears in neither is **EXTENSION**. Anything I cannot confirm from the PDFs is **UNVERIFIED** and is never treated as core.

## 0. Corrections to my earlier report
1. I wrote that OOP CO2 "is 40% of the final exam". Wrong: the final exam (40% of the course) assesses CO1 **and** CO2. The accurate statement: CO2 content (GUI, event handling, file I/O, collections, threads) is lecture weeks 17-23 of 23, and none of it exists on the platform.
2. I wrote that Hashing "sits in 31 learning paths". That counted path items across all paths including superseded ones. **25 active paths** contain Hashing (31 items overall).
3. "About 32 new topics" was an upper bound at fine granularity. At the granularity recommended in section 4 it is **25 new core topics** (DSA 4, OOP 7, SPL 8, OS 2, CA 2, DBMS 2).

## 1. Weekly syllabus comparison, course by course

Status: **OK** platform topic matches · **EXT** topic exists but outline names content it lacks · **NEW** no platform topic · **EXTENSION/OPTIONAL** see tiers.

### 1.1 DSA I - CSE 2215 (midterm = weeks 1-11, final = 13-23)
| Wk | Outline text | Platform | Status |
|---|---|---|---|
| 1-4 | Intro, insertion sort, complexity (single/nested loop, insertion sort best/worst/avg), Big-O, Omega, Theta | - | **NEW** Algorithm Analysis |
| 5 | Arrays: memory mapping, 1-D, 2-D (row/column-major) | Arrays | **EXT** (memory mapping, 2-D) |
| 6 | Introduction to recursion | Recursion | OK |
| 7 | Arrays: linear and binary search (best/worst/avg) | Arrays has a "Searching" subtopic | **EXT** or split (see D1) |
| 8 | Arrays: selection sort, counting sort | - | **NEW** (or Arrays subtopic) |
| 9-11 | Linked lists: singly, doubly, circular (create, display, insert, delete) | Linked Lists | **EXT** (doubly, circular) |
| 13 | Stack: implementation with arrays and linked lists | Stacks | OK |
| 14 | Queue: implementation with arrays and linked lists | Queues | OK |
| 15 | Stack applications: Tower of Hanoi, infix->postfix, postfix evaluation | Stacks | **EXT** |
| 16 | Graphs: properties, adjacency matrix/list | Graphs | OK |
| 17 | BFS and DFS (matrix and lists) | Graphs | OK |
| 18 | Graph applications, DAG, topological sort | Graphs | **EXT** |
| 19-20 | Trees: properties; traversals; applications | Trees | OK |
| 21 | Binary search tree: create, insert, delete, properties | Trees has insert/search subtopics | **NEW** or EXT (see D1) |
| 22-23 | Heap and priority queue; heap sort | - | **NEW** Heaps and Priority Queues |
| - | (no hashing) | Hashing | **EXTENSION** (Hashing is taught in DSA II weeks 19-20) |

**Graphs vs Trees order - verified from the outline:** Graphs are taught in **weeks 16-18, before Trees in weeks 19-20**. The outline states no dependency in either direction. The platform has `Graphs <- Trees`, which contradicts the weekly order.
UGC-only (optional): abstract data types, internal data representation, correctness proofs, Master Theorem, merge sort, quick sort, data structures for set operations.

### 1.2 OOP - CSE 1115 (Java)
| Wk | Outline text | Platform | Status |
|---|---|---|---|
| 2-3 | Java basics: application class, main, identifiers, types, operators, control statements, arrays, scope, reference variables, pass-by-value/reference, garbage collection | - | **NEW** Java Basics |
| 4-5 | Class and object: constructor, init block, `this`, default values, members, create object | Constructors | **NEW** Classes and Objects (+ Constructors OK) |
| 6 | Package, access modifiers | Access Modifiers | **EXT** (packages) |
| 7 | Encapsulation (getter/setter); method + constructor overloading | Encapsulation, Overloading | OK |
| 8 | Inheritance, `this`/`super`, Object class | Inheritance | **EXT** (Object class) |
| 9 | Method overriding, override `equals()`/`toString()` | Inheritance subtopic | **EXT** |
| 10 | Static and final | Static Members | **EXT** (`final`) |
| 11 | Subclass polymorphism | Polymorphism | OK |
| 13 | Abstraction, abstract class/method | Abstract Classes | OK |
| 14 | Interface (variables, methods); abstract class vs interface | Interfaces | OK |
| 15-16 | Exceptions: try/catch/finally, nested, throw/throws, checked/unchecked, user-defined | Exception Handling | OK |
| 17 | GUI: components, container, layout | - | **NEW** (CO2) |
| 18 | GUI event handling: source, listener, event object | - | **NEW** (CO2) |
| 19-20 | I/O: streams, buffering, file read, file write | - | **NEW** File I/O (CO2) |
| 21-22 | Collections framework, ArrayList; Comparable, Comparator, sorting | - | **NEW** Collections (CO2) |
| 23 | Thread | - | **NEW** (CO2) |
UGC-only (optional): applets, Graphics/Java2D, multimedia, JDBC, servlets, RMI, networking, Java beans.

### 1.3 SPL - CSE 1111 (C)
| Wk | Outline text | Platform | Status |
|---|---|---|---|
| 1-2 | C program structure, executing, variables and data types, input/output | Data Types | **NEW** Program Structure and I/O (+ Data Types OK) |
| 3-4 | Arithmetic/relational/logical/assignment/inc-dec operators, expression evaluation, `math.h` | - | **NEW** |
| 5-6 | if, if-else, nesting, else-if ladder, switch | - | **NEW** |
| 7-9 | for/while/do-while, break/continue, series and patterns | - | **NEW** |
| 10-11 | Arrays 1-D, 2-D, matrix operations | - | **NEW** (only an "Arrays & Pointers" topic exists) |
| 13-14 | User-defined functions | - | **NEW** |
| 15-16 | Strings and string functions | Strings | OK |
| 17-18 | Structures | Structures | OK |
| 19 | Pointers, pointer arithmetic, referencing, `&` and `*`, pass-by-reference | Pointers, Dereferencing | OK (overlapping) |
| 20 | File I/O | - | **NEW** |
| 21 | Recursion | Call Stack (not the same) | **NEW** |
UGC-only (optional): unions, enumerations, header files, variable-length argument lists, command-line parameters, error handling, graphics, linking, library functions, pointers-and-arrays, scope rules and storage classes. **Dynamic memory (malloc/free) appears nowhere in the PDF.**

### 1.4 OS - CSE 4509
| Wk | Outline text | Platform | Status |
|---|---|---|---|
| 1 | OS and its role | OS Fundamentals | OK |
| 2-3 | Structure of processes, process states, system calls | Processes | OK |
| 4-5 | CPU scheduling; thread scheduling; process and threads (model and implementation) | CPU Scheduling, Threads | OK |
| 7-10 | Synchronization: critical section, semaphores, monitors | Synchronization | OK |
| 13-14 | Memory: swapping, paging; segmentation | Memory Management | OK |
| 15-16 | Virtual memory | Virtual Memory | OK |
| 18-19 | Deadlock: resource allocation, detection, avoidance, prevention, recovery | Deadlocks | OK |
| 20-21 | Internal file representation, file systems (files, directories), implementation | File Systems | OK |
| 22 | Basic Linux commands | - | **NEW** (CO6) |
| 23 | Shell scripts | - | **NEW** (CO6) |
UGC-only (optional): inter-process communication, client-server communication, multiprocessor scheduling, protection and security, OS case studies, Linux architecture/distributions/terminal/software, cron, filters/pipes/variables (the *detail* of weeks 22-23 comes only from this list).

### 1.5 CA - CSE 3313 (MIPS; Patterson & Hennessy)
| Wk | Outline text | Platform | Status |
|---|---|---|---|
| 1-3 | Components, performance, power wall, multiprocessors, pitfalls, Amdahl's law | Computer Organization Fundamentals, Performance and Parallelism | OK |
| 4-8 | ISA, operations/operands, signed/unsigned, representing instructions, logical, branching, procedures, translating a program | Instruction Set Architecture, Number Systems | **EXT** (generic, not MIPS; no procedures/translation) |
| 9-11, 13 | Add/subtract, multiplication (+optimized), division (+modified), floating point and FP addition | partly inside Number Systems | **NEW** Computer Arithmetic |
| 14-15 | Logic design convention, datapath, non-pipelined MIPS | CPU Organization | **EXT** |
| 16-19 | Pipelining, hazards, pipelined datapath/control, forwarding vs stalling, branch prediction | Pipelining | OK |
| 20-21 | Memory hierarchy, basics of cache, cache miss and performance | Memory Hierarchy, Cache Memory | OK |
| 22-23 | Virtual memory, page faults, address translation | - | **NEW** Virtual Memory |
**Memory/I-O/DMA, as you asked:** memory hierarchy, cache and virtual memory ARE in the weekly outline (core). **I/O systems, channels, interrupts, DMA, interleaved memory, control unit (hardwired/microprogrammed), RISC/CISC, parallel/array/systolic machines appear only in the UGC list or CO text -> OPTIONAL**, not core. Digital Logic and Boolean Concepts appears in neither -> EXTENSION (only "Logic design convention" in week 14).

### 1.6 DBMS - CSE 3521
| Wk | Outline text | Platform | Status |
|---|---|---|---|
| 1 | Intro, relational databases, need for DBMS, data models, administration | Database Fundamentals | OK |
| 2-3 | Relational algebra basic and complex | Relational Algebra | OK |
| 4 | Security and integrity (Sec 4.3, 4.4) | - | **NEW** Security and Integrity |
| 5 | Schema models, definition and manipulation language | Database Fundamentals, SQL | **EXT** (DDL/DML) |
| 6 | Relational constraints, attributes, manipulation | Relational Model | OK |
| 7-8 | Simple and complex queries | SQL | OK |
| 9 | Views | SQL | **EXT** (views) |
| 10-11 | ER model, attributes/constraints; design case study | ER Model | OK / **EXT** (design) |
| 13 | Functional dependencies | Functional Dependencies | OK |
| 14-16 | Anomalies, normal forms, applying FDs, normalization in design | Normalization | OK |
| 17-19 | Indexing and hashing; B+ tree; dynamic hashing | Indexing | **EXT** (hashing) |
| 20-22 | Transactions: definition, states, consistency, serializability, atomicity, backup | Transactions | OK / **EXT** (backup) |
| 22-23 | RAID levels; file storage management | - | **NEW** File Storage and RAID |
UGC-only (optional): data dictionary/directory systems, database administration (partly weekly), survey of existing DBMSs, commercial-language applications, file organization and retrieval.

## 2. Core / Optional / Extension / Unverified lists

| Course | CORE (existing) | CORE (new, section 4) | OPTIONAL (UGC/CO only) | EXTENSION (project only) | UNVERIFIED |
|---|---|---|---|---|---|
| DSA | Arrays, Recursion, Linked Lists, Stacks, Queues, Graphs, Trees | Algorithm Analysis, Searching & Elementary Sorting, Binary Search Trees, Heaps & Priority Queues | merge/quick sort, Master theorem, correctness proofs, ADTs, set-operation structures | **Hashing** (visible) | - |
| OOP | all 10 existing: Encapsulation, Access Modifiers, Inheritance, Polymorphism, Overloading, Abstract Classes, Interfaces, Constructors, Static Members, Exception Handling | Java Basics, Classes and Objects, GUI Basics, Event Handling, File I/O, Collections, Threads | applets, Java2D, multimedia, JDBC, servlets, RMI, networking, beans | - | - |
| SPL | Data Types, Strings, Structures, Pointers, Dereferencing | Program Structure & I/O, Operators & Expressions, Decision Making, Loops, Arrays, Functions, File Handling, Recursion | Arrays & Pointers, Storage Classes, unions/enums/headers/varargs/command-line/error handling/graphics/linking | Dynamic Memory, Deallocation, Call Stack | - |
| OS | all 9 existing | Linux Commands, Shell Scripting | IPC, client-server, multiprocessor scheduling, protection/security, Linux architecture/cron | - | - |
| CA | Computer Org Fundamentals, ISA, Memory Hierarchy, Cache, Pipelining, CPU Organization, Performance & Parallelism, Number Systems (signed/FP parts) | Computer Arithmetic, Virtual Memory | I/O Organization (I/O, DMA, interrupts), interleaved memory, control-unit design, RISC/CISC, parallel machines | Digital Logic and Boolean Concepts | whether prerequisite CSE 225/226 cover digital logic (their titles are not in the PDF) |
| DBMS | all except Concurrency Control | Security and Integrity, File Storage and RAID | data dictionary, survey of DBMSs, commercial applications | Concurrency Control (locking, 2PL, timestamps) | - |

**Subtopics in existing questions that the outline does not state** (kept in the database; tagged UNVERIFIED/EXTENSION at subtopic level, not removed): DSA Graphs "Shortest Path" (DSA II content), Trees "Height and Balance", Queues "Circular Queues", Arrays "Insertion/Deletion"; OOP Interfaces "Default Methods", Polymorphism "Compile-time"; SPL Dereferencing "Function Pointers"/"Pointer-to-Pointer", Pointers "Null Pointers"; CA "Von Neumann", "RISC vs CISC", "Addressing Modes", "Base Conversion", cache replacement/write policies; OS "Dual-Mode", "Thread Pools", "Mutex Locks", "Page Replacement"; DBMS "Generalization & Specialization", "Multilevel Index", "Timestamp Ordering". Many OS/DBMS subtopics are standard textbook content but the weekly lines are only headings - they cannot be confirmed from the PDF, so they are flagged for your review rather than assumed.

## 3. Missing, extra, duplicated and misnamed

- **Missing core topics:** 25 (section 4). Largest gaps: SPL (control flow, functions, arrays), OOP CO2 half, DSA complexity/heaps/BST, OS Linux/shell (CO6).
- **Extra (not in outline):** DSA Hashing; SPL Dynamic Memory, Deallocation, Call Stack; CA Digital Logic; DBMS Concurrency Control. UGC-only existing topics: SPL Arrays & Pointers, Storage Classes; CA I/O Organization.
- **Overlapping topics:** SPL Pointers vs Dereferencing (both = week 19); OOP Constructors / Overloading (constructor overloading, week 7) / Inheritance (overriding); OOP Polymorphism vs Overloading; DSA Trees vs BST; OS Memory Management vs Virtual Memory; DBMS Transactions vs Concurrency Control (serializability).
- **Names:** no rename is required. Topic names are keys in the JSON banks and in frontend prompt chips. Use the new `unit` field for the outline's own wording ("Static & Final", "Class and Object", "Indexing and Hashing"). Any future rename must be an explicit `renamedFrom` that updates the same row.
- **Inconsistencies inside the syllabi (for the instructors):** CA lists CO4 as *interleaved memory* but maps CO4 to weeks 20-23 (cache, virtual memory); OS maps weeks 7-10 (synchronization) to CO2 and CO4 ("concurrency and synchronization") to deadlock weeks 18-19; DSA I lists CO4 in the exam table though only CO1-CO3 are defined; CA's midterm row says CO1, CO2 but floating point (week 13, CO2) is after the midterm; OOP weeks 4 and 5 are identical rows.

## 4. Correct ordering from the official outline (proposed `sortOrder`, gaps of 10)
Display and default order follow the weekly sequence; prerequisites (section 5) are a separate concept.
- **DSA:** Algorithm Analysis 10 (wk1-4) · Arrays 20 (5) · Recursion 30 (6) · Searching & Elementary Sorting 40 (7-8) · Linked Lists 50 (9-11) · Stacks 60 (13, 15) · Queues 70 (14) · Graphs 80 (16-18) · Trees 90 (19-20) · Binary Search Trees 100 (21) · Heaps & Priority Queues 110 (22-23) · Hashing 900 (EXTENSION)
- **OOP:** Java Basics 10 (2-3) · Classes and Objects 20 (4-5) · Constructors 25 (4-5) · Access Modifiers 30 (6) · Encapsulation 40 (7) · Overloading 50 (7) · Inheritance 60 (8-9) · Static Members 70 (10) · Polymorphism 80 (11) · Abstract Classes 90 (13) · Interfaces 100 (14) · Exception Handling 110 (15-16) · GUI Basics 120 (17) · Event Handling 130 (18) · File I/O 140 (19-20) · Collections 150 (21-22) · Threads 160 (23)
- **SPL:** Program Structure & I/O 10 (1-2) · Data Types 15 · Operators & Expressions 20 (3-4) · Decision Making 30 (5-6) · Loops 40 (7-9) · Arrays 50 (10-11) · Functions 60 (13-14) · Strings 70 (15-16) · Structures 80 (17-18) · Pointers 90 (19) · Dereferencing 95 (19) · File Handling 100 (20) · Recursion 110 (21)
- **OS:** OS Fundamentals 10 · Processes 20 · CPU Scheduling 30 · Threads 40 · Synchronization 50 · Memory Management 60 · Virtual Memory 70 · Deadlocks 80 · File Systems 90 · Linux Commands 100 · Shell Scripting 110
- **CA:** Comp. Org. Fundamentals 10 · Performance and Parallelism 15 (wk2-3) · ISA 20 (4-8) · Number Systems 25 (wk5) · Computer Arithmetic 30 (9-13) · CPU Organization 40 (14-15) · Pipelining 50 (16-19) · Memory Hierarchy 60 · Cache Memory 65 (20-21) · Virtual Memory 70 (22-23)
- **DBMS:** Database Fundamentals 10 · Relational Algebra 20 (2-3) · Security and Integrity 30 (4) · Relational Model 40 (6) · SQL 50 (7-9) · ER Model 60 (10-11) · Functional Dependencies 70 · Normalization 80 · Indexing 90 (17-19) · Transactions 100 (20-22) · File Storage and RAID 110 (22-23)

Recommended granularity rule (my modelling choice, **not** an outline fact): a new platform topic where the outline gives a heading its own class and no existing topic is its natural home; otherwise extend the existing topic. This is decision D1.

## 5. Prerequisite impact report

**Engine facts that drive the risk** (read from `adaptiveEngine.service.ts`): (a) the path orders topics by prerequisite depth, then revision-first, then **lowest score first** - the weekly sequence is not used at all; (b) every weak topic pulls in its full ancestor chain; (c) **a prerequisite with no mastery record is treated as Weak/Critical and inserted into the path**. Consequence: re-parenting an existing topic onto a *new* topic would inject the new topic into students' paths before any baseline exists. **New topics may therefore be children of existing topics, but existing topics must not be re-parented onto new topics until baselines exist.**

Existing edges that contradict the weekly order or the outline:
| Course | Edge | Problem |
|---|---|---|
| DSA | Graphs <- Trees | Outline teaches Graphs (16-18) before Trees (19-20) |
| SPL | Strings <- Arrays & Pointers <- Pointers | Strings (15-16) are taught before Pointers (19); Arrays & Pointers is UGC-only |
| CA | ISA <- CPU Organization | ISA (4-8) is taught before the datapath (14-15) |
| CA | Performance <- Pipelining | Performance/Amdahl are weeks 2-3, before pipelining (16-19) |
| DBMS | Relational Model <- ER Model | Relational model (2-8) precedes ER (10-11) |
| DBMS | Indexing <- SQL | Indexing (17-19) follows normalization, not SQL |
| OS | CPU Scheduling <- Threads | Scheduling (4-5) is taught before the threads model (5) |
| OOP | (none contradict) | Exception Handling has no parent but is taught after inheritance |

**Simulated effect on existing students** (real mastery data, real path generator, nothing written):
| Proposal | Students whose next regenerated path differs |
|---|---|
| DSA P1: Graphs <- Queues only | **1 of 38** (first step changes for 1) |
| DSA P2: P1 plus Trees <- Graphs ("outline chain") | **31 of 38** (not supported by outline text) |
| DSA: exclude Hashing from paths | 33 of 38 (25 active paths contain it) |
| DSA: weekly-order tie-break in the engine (+P1) | 33 of 38 |
| OOP: Exception Handling <- Inheritance | 1 of 3 |
| OOP: weekly-order tie-break | 2 of 3 |
| SPL: Strings <- Data Types | 0 of 2 |
| SPL: hide optional + extension topics from paths | 1 of 2 |
| OS: CPU Scheduling <- Processes | 2 of 2 (one reorder, no first-step change) |
| OS: weekly-order tie-break | 0 of 2 |
| CA, DBMS | no students |

Recommendation: DSA **P1** only; the outline does not make Trees depend on Graphs, so the strict chain would be an invention. Treat the weekly order as **display order** (`sortOrder`); changing the engine's tie-break is a separate approval (D4). Existing students' stored paths do not change until their next regeneration.

## 6. Existing student data impact report (dev DB, aggregates)

| Course | Students w/ mastery | Mastery rows | Attempts | Active paths | Notes |
|---|---|---|---|---|---|
| DSA | 38 | 285 | 24 | 29 | every topic in use; Arrays 38 rows / 14 attempts |
| OOP | 3 | 16 | 14 | 3 | |
| OS | 2 | 18 | 0 | 2 | |
| SPL | 2 | 9 | 11 | 2 | |
| CA / DBMS | 0 | 0 | 2 unfinished / 0 | 0 | free to restructure |

Per change:
- **Hide/tier existing topics:** DSA Hashing stays visible (35 mastery rows, 1 attempt); SPL Arrays & Pointers 0 rows/1 attempt, Storage Classes 1/1, Dynamic Memory 1/1, Deallocation 1/1, Call Stack 1/1 (one active path contains hidden topics); CA Digital Logic and I/O Organization 0; DBMS Concurrency Control 0. Nothing is deleted; mastery, attempts and history stay. Rule needed for an attempt in progress on a topic that becomes hidden: let it finish.
- **Course averages:** progress screens average all mastery rows; excluding extension topics changes displayed DSA averages for up to 35 students.
- **New topics:** no student rows exist, so no student data is touched. They appear in a path only after a baseline exists.
- **Questions:** additive. Past attempts keep their frozen served snapshot, so adding questions cannot alter history.
- **Materials:** additive; 3 broken links and 43 topic slots that point at a YouTube channel index are fix candidates (section 8), only with approval.
- **Question limits:** an attempt draws **10 questions per difficulty (6 MCQ, 2 short, 2 problem-solving) from a pool of 10 per difficulty**, so an existing topic cannot gain subtopics without enlarging its pool or replacing questions - decision D2.

## 7. Proposed database migration (additive; not applied)

```prisma
model Topic {
  // existing fields unchanged
  syllabusTier String  @default("CORE")   // CORE | OPTIONAL | EXTENSION | UNVERIFIED
  isActive     Boolean @default(true)     // false = hidden from the normal student view (never deleted)
  sortOrder    Int?                       // official weekly sequence
  unit         String?                    // outline wording, e.g. "Weeks 9-11"
  @@index([courseId, isActive, sortOrder])
}
model DiagnosticAttempt {
  // existing fields unchanged
  kind String @default("FULL")            // FULL | SUPPLEMENTARY
}
```
SQL is five `ADD COLUMN ... DEFAULT` statements and one index; rollback is the matching `DROP`. Defaults mean **every existing row behaves exactly as today** until tiers are assigned in a separate data step. No FK, no data rewrite, no lock beyond a short ALTER.

Verification plan: (1) apply to `minova_test` and run every existing suite; (2) `pg_dump -Fc` backup of dev before anything touches it, restore-tested into a scratch database; (3) data-integrity script comparing row counts and checksums of `TopicMastery`, `AssessmentAttempt`, `LearningPath*`, `PracticeQuestionAttempt` before/after; (4) **production migration only after your separate review.**

Code that must honour visibility (all identified by search): `courses.controller` topic list, `learningPath.service` (topics + mastery), `insights.controller`, `progress.controller` (averages), `ai.controller` analyze, `advisor.service`, the gaps route, `profile.controller`, and the frontend topic lists. Rules proposed: learning view, gaps, paths, averages and assessments use only `isActive` topics; history and profile screens still show hidden topics' past records.

**Supplementary diagnostic design** (your decision 6): `GET /diagnostic?scope=new` returns diagnostic questions only for active core topics where this student has **no mastery row**. Submission is stored as `kind = SUPPLEMENTARY` with its answers. **Phase 1 stores only** - it creates no mastery rows and changes no path. After validation (tests plus your approval) a separate backfill creates mastery rows **create-only, never updating an existing row**. This avoids the hazard that a normal diagnostic submission *overwrites* mastery with a one-question score.

## 8. Question and material update plan

Order (one course at a time, each batch reviewed by you before merge): **CA** -> **DBMS** -> **OS** -> **SPL** -> **OOP** -> **DSA** last (38 students).
Volume at recommended granularity: 25 new topics = about **750 assessment** (30 each: 10/10/10 easy/medium/hard; 18 MCQ, 6 short, 6 problem-solving, every one tagged to an outline subtopic), 100 rolling-practice, 25 diagnostic, 75+ practice, about 75 materials; plus pool growth for about 20 extended topics if D2 allows it.
Automated validation per batch: JSON schema; exact/near-duplicate text across the whole bank; MCQ has 4 options and a valid key; **answer-key spread across A-D** (the existing banks skew to "B"); every short/problem item has a rubric; difficulty mix; at least 5 questions per subtopic; every CORE outline line is mapped to a topic (coverage matrix); code questions compiled/run where possible. Human review checks correctness, difficulty and outline fit.
Materials policy: only (a) the syllabus's own cited textbooks/references, recorded as text citations without invented URLs, (b) URLs that return success **and** that a person confirms match the topic; YouTube playlists/videos are checked through oEmbed and still need a topic check; otherwise none rather than a guess.
Existing-link check just run: of 112 unique URLs, 99 resolve; **3 return 404** (GeeksforGeeks RISC-vs-CISC, GeeksforGeeks dereference article, Programiz arrays); **8 LeetCode tag pages answered 403** to the automated check (probably bot blocking, unverified); **2 YouTube channel index pages** (`@nesoacademy/playlists`, `@GateSmashers/playlists`) serve 43 topic slots and are not topic resources. No existing material is replaced without approval.

## 9. Regression testing plan
- **Existing suites must stay green:** 20 adaptive, 38 comparison harness, 36 reliability, 68 integration (minova_test), 12 browser.
- **Migration:** apply and roll back on `minova_test`; defaults leave all behaviour identical; row counts/checksums unchanged.
- **Visibility:** a hidden topic never appears in course topics, gaps, paths, averages, assessment start, advisor digest or AI analysis, but remains in history, profile and the database.
- **Path golden tests:** fixed synthetic students (mirroring the real footprint, not copies of real students) with expected paths; unchanged unless an approved rule says otherwise; assert new topics are never ancestors of existing topics.
- **Supplementary diagnostic:** only unseen topics are served; create-only; an existing mastery row is never overwritten; phase 1 stores without affecting mastery; no double-submit.
- **Sync tool:** dry run writes nothing; idempotent; rename keeps the row id; never deletes a topic with student data; transaction rolls back cleanly.
- **Content and syllabus validators:** every CORE outline line mapped; per-topic structure (30 / 10-10-10 / 18-6-6); duplicates and key-spread; prerequisite graph has no cycles and no dangling parents.
- **Frontend:** tier badge for the Hashing extension; hidden topics not rendered; prompt chips tolerate topic changes.
- **Post-change read-only audit on dev:** counts of users, mastery, attempts, paths, activity unchanged.

## 10. Decisions and items for your review
- **D1 Granularity.** Accept the section 4 split (25 new topics)? Open choices: DSA Searching/Sorting and BST as separate topics or Arrays/Trees subtopics; SPL "Program Structure & I/O" separate from Data Types; OOP "Classes and Objects" separate from Constructors.
- **D2 Question pool.** Keep each pool at 30 and put new subtopics in new sibling topics, or let extended topics' pools grow beyond 30 (attempt size stays 10)? I recommend growing pools.
- **D3 Extension handling.** Hashing visible but excluded from path generation and course averages, or included? (Excluding changes 33/38 DSA paths' length.)
- **D4 Weekly order in paths.** Display-only `sortOrder` (recommended), or change the engine's tie-break (33/38 DSA paths change)?
- **D5 Prerequisite edits.** Approve DSA Graphs <- Queues; confirm the CA, DBMS, SPL, OS, OOP edits in section 5 (CA/DBMS have no students).
- **D6 Optional (UGC-only) tier.** Hidden by default (recommended) or shown in an "Advanced" section?
- **D7 History views** of hidden topics: keep visible in history/profile (recommended)?
- **D8 Supplementary diagnostic phases:** store-only first, backfill later - agreed?
- **D9 Materials:** allow syllabus-cited textbook references as text-only entries? Approve fixing the 3 dead links and the 2 channel-index entries.
- **D10 Instructor confirmation** of the syllabus inconsistencies in section 3 (CA interleaved memory/CO4, OS CO mapping, DSA I CO4) and of the UNVERIFIED subtopic list in section 2.

Nothing has been modified. All simulations and link checks were read-only.
