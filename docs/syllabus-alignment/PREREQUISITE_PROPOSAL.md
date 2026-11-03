# Proposed prerequisite edges - FOR APPROVAL (nothing applied)

Per your decision 5, **no prerequisite has been changed.** This is the complete edge list for all six courses with syllabus evidence. Please approve, reject or amend each row.

## How to read this
- **Basis:** **W** = supported by the weekly sequence in the official outline. **C** = conceptual (textbook-level) and *not stated* in the PDF - flagged so you can decide whether to accept it. **E** = the outline text itself states the dependency.
- **Impact** = how many existing students' *next regenerated* learning path would differ (simulation on real mastery data with the real path generator; nothing was written). Stored paths do not change until a student's next regeneration. Impact is "-" where the course has no students.
- **Single parent only:** the platform stores one parent per topic, so a true second prerequisite (for example Stacks implemented with linked lists) cannot be expressed.
- **Safety rule for phase 1:** the path engine inserts any prerequisite that has no mastery record into the path as "Weak/Critical". Therefore **no existing topic is re-parented onto a new topic until students have baselines.** Such edges are listed separately as *deferred (phase 2)*.
- The weekly order itself is carried by `sortOrder` (display only). The engine's tie-break is unchanged, as you decided.

## DSA I (38 students)
| Topic | Current parent | Proposed parent | Change | Basis / evidence | Impact |
|---|---|---|---|---|---|
| Arrays | none | none | no | Wk5 follows analysis (Wk1-4) but the outline states no dependency | - |
| Recursion | none | none | no | Wk6 | - |
| Linked Lists | Arrays | Arrays | no | W: arrays Wk5, lists Wk9-11 | - |
| Stacks | Arrays | Arrays | no | W: Wk13 "implementation using Arrays and Linked Lists" (a second parent, Linked Lists, cannot be stored) | - |
| Queues | Arrays | Arrays | no | W: Wk14 | - |
| **Graphs** | **Trees** | **Queues** | **YES** | **W: Graphs are taught Wk16-18, before Trees Wk19-20, so `Graphs <- Trees` contradicts the outline.** Queue (Wk14) and stack applications (Wk15) precede graphs; BFS/DFS (Wk17) use a queue/stack (C). | **1 of 38** (first step changes for 1) |
| Trees | Recursion | Recursion | no | W/C: Wk6 then Wk19-20 (traversals) | - |
| Hashing (extension) | Arrays | Arrays | no | Not in DSA I; excluded from paths per your decision 3 | - |
| *Algorithm Analysis* (new) | - | none | new root | Wk1-4 start the course | - |
| *Searching* (new) | - | Arrays | new, child of existing | W: heading "Arrays: Linear and Binary Search" Wk7 | - |
| *Sorting* (new) | - | Arrays | new, child of existing | W: heading "Arrays: Selection Sort, Linear Time Sort" Wk8 | - |
| *Binary Search Trees* (new) | - | Trees | new, child of existing | W: Trees Wk19-20 then BST Wk21 | - |
| *Heaps and Priority Queues* (new) | - | Trees | new, child of existing | C: a heap is a binary tree; outline places it Wk22-23 after BST | - |
Alternatives considered for Graphs: keep `Trees` (contradicts the outline); **strict outline chain `Graphs <- Queues` plus `Trees <- Graphs` - changes 31 of 38 students' paths and the outline does not make Trees depend on Graphs, so I do not recommend it.**

## OOP (3 students) - no existing edge contradicts the outline
| Topic | Current parent | Proposed | Change | Basis / evidence | Impact |
|---|---|---|---|---|---|
| Access Modifiers | none | none | no | Wk6 | - |
| Encapsulation | Access Modifiers | same | no | W: Wk6 then Wk7 | - |
| Inheritance | Encapsulation | same | no | W: Wk7 then Wk8 | - |
| Polymorphism | Inheritance | same | no | W: Wk8 then Wk11 | - |
| Abstract Classes | Inheritance | same | no | W: Wk8 then Wk13 | - |
| Interfaces | Abstract Classes | same | no | W: Wk13 then Wk14 | - |
| Overloading, Constructors, Static Members | none | none | no | roots | - |
| Exception Handling | none | **Inheritance (optional)** | optional | C only: user-defined exceptions are subclasses; the outline (Wk15-16) states no dependency | 1 of 3 (no first-step change) |
| *Java Basics* (new) | - | none | new root | Wk2-3 | - |
| *Classes and Objects* (new) | - | Java Basics | new -> new | W: Wk2-3 then Wk4-5 | - |
| *GUI Basics* (new) | - | none | new root | outline states no dependency | - |
| *Event Handling* (new) | - | GUI Basics | new -> new | **E:** Wk18 outcome is a "GUI application involving multiple event handling" | - |
| *File I/O*, *Collections*, *Threads* (new) | - | none | new roots | outline states no dependency (conceptual links such as Collections -> Interfaces are **not** proposed) | - |
Deferred (phase 2): `Constructors <- Classes and Objects` (same Wk4-5 unit); `Access Modifiers <- Classes and Objects`.

## SPL (2 students)
| Topic | Current parent | Proposed | Change | Basis / evidence | Impact |
|---|---|---|---|---|---|
| Data Types | none | none | no | Wk1-2 | - |
| Pointers | Data Types | same | no | Wk19 | - |
| Dereferencing | Pointers | same | no | W: same Wk19 unit | - |
| Structures | Data Types | same | no | Wk17-18 | - |
| **Strings** | **Arrays & Pointers** | **Data Types** | **YES** | **W: Strings Wk15-16 are taught before Pointers Wk19, and Arrays & Pointers is UGC-only (hidden).** | **0 of 2** |
| Arrays & Pointers, Dynamic Memory, Deallocation, Storage Classes, Call Stack (hidden) | unchanged | unchanged | no | hidden topics keep their edges untouched so they can be re-enabled | - |
| *Program Structure and I/O* (new) | - | none | new root | Wk1-2 | - |
| *Operators and Expressions* (new) | - | Data Types | new, child of existing | W: Wk1-2 then Wk3-4 | - |
| *Decision Making* (new) | - | Operators and Expressions | new -> new | W + C: conditions use the relational/logical operators of Wk3-4 | - |
| *Loops* (new) | - | Decision Making | new -> new | W: Wk5-6 then Wk7-9 | - |
| *Arrays* (new) | - | Loops | new -> new | W: Wk7-9 then Wk10-11 | - |
| *Functions* (new) | - | Arrays | new -> new | W: Wk10-11 then Wk13-14 (C) | - |
| *Recursion* (new) | - | Functions | new -> new | W: Wk13-14 then Wk21 | - |
| *File Handling* (new) | - | Pointers (optional) | new, child of existing | W: Wk19 then Wk20; C: FILE pointers | - |
Deferred (phase 2): `Strings <- Arrays (new)`, `Pointers <- Functions (new)`, `Data Types <- Program Structure and I/O`.

## OS (2 students)
| Topic | Current parent | Proposed | Change | Basis / evidence | Impact |
|---|---|---|---|---|---|
| OS Fundamentals | none | none | no | Wk1 | - |
| Processes | OS Fundamentals | same | no | W: Wk1 then Wk2-3 | - |
| Threads | Processes | same | no | W: Wk5 "Process and Threads" | - |
| **CPU Scheduling** | **Threads** | **Processes** | **YES** | **W: scheduling (Wk4-5) is taught right after processes (Wk2-3); the threads model is Wk5, i.e. not before scheduling begins.** | **2 of 2** (one reorder; no first-step change) |
| Synchronization | Threads | same | no | W: Wk5 then Wk7-10 | - |
| Deadlocks | Synchronization | same | no | W: Wk7-10 then Wk18-19 | - |
| Memory Management | OS Fundamentals | same | no | Wk13-14 | - |
| Virtual Memory | Memory Management | same | no | Wk13-14 then Wk15-16 | - |
| File Systems | OS Fundamentals | same | no | Wk20-21 | - |
| *Linux Commands* (new) | - | OS Fundamentals | new, child of existing | W: Wk22 | - |
| *Shell Scripting* (new) | - | Linux Commands | new -> new | W: Wk22 then Wk23 | - |

## CA (no students - free to change)
| Topic | Current parent | Proposed | Change | Basis / evidence |
|---|---|---|---|---|
| Computer Organization Fundamentals | none | none | no | Wk1-2 |
| Number Systems and Data Representation | none | none | no | Wk5, Wk13 |
| **Instruction Set Architecture** | **CPU Organization** | **Computer Organization Fundamentals** | **YES** | **W: ISA (Wk4-8) is taught before the datapath (Wk14-15)** |
| **CPU Organization** | **Computer Org. Fundamentals** | **Instruction Set Architecture** | **YES** | **W: Wk14-15 "MIPS Datapath" after the ISA weeks** |
| **Pipelining** | **Instruction Set Architecture** | **CPU Organization** | **YES** | **W/E: Wk18 "Pipelined Datapath" follows Wk15 "Simple Non-Pipelined ... Datapath"** |
| **Performance and Parallelism** | **Pipelining** | **Computer Organization Fundamentals** | **YES** | **W: Performance/Amdahl are Wk2-3, before pipelining (Wk16-19)** |
| Memory Hierarchy | Computer Org. Fundamentals | same | no | Wk20 |
| Cache Memory | Memory Hierarchy | same | no | Wk20-21 |
| Digital Logic (hidden), I/O Organization (hidden) | unchanged | unchanged | no | hidden, preserved |
| *Computer Arithmetic* (new) | - | Number Systems and Data Representation | new, child of existing | W: signed numbers Wk5 then arithmetic Wk9-13 |
| *Virtual Memory* (new) | - | Cache Memory | new, child of existing | W: Wk20-21 then Wk22-23 |

## DBMS (no students - free to change)
| Topic | Current parent | Proposed | Change | Basis / evidence |
|---|---|---|---|---|
| Database Fundamentals | none | none | no | Wk1, Wk5 |
| **Relational Model** | **ER Model** | **Database Fundamentals** | **YES** | **W: the relational model (Wk1, Wk6) precedes ER (Wk10-11)** |
| **Relational Algebra** | **Relational Model** | **Database Fundamentals** | **YES** | **W: relational algebra (Wk2-3) precedes the relational-model unit (Wk6); Wk1 already introduces relational databases** |
| ER Model | Database Fundamentals | same | no | Wk10-11 |
| SQL | Relational Model | same | no | W: Wk6 then Wk7-9 |
| Functional Dependencies | Relational Model | same | no | W: Wk6 then Wk13 |
| Normalization | Functional Dependencies | same | no | Wk13 then Wk14-16 |
| Indexing | SQL | same | no | W: SQL (Wk7-9) precedes indexing (Wk17-19). *Correction: my earlier report flagged this edge; it does not contradict the outline.* |
| Transactions | Database Fundamentals | same | no | Wk20-22 |
| Concurrency Control (hidden) | Transactions | same | no | hidden, preserved |
| *Security and Integrity* (new) | - | Database Fundamentals | new, child of existing | W: Wk1 then Wk4 |
| *File Storage and RAID* (new) | - | Transactions | new, child of existing | **E:** RAID appears in the same Wk22 class as "atomicity and back up system" |

## Summary of the proposed changes
| Course | Edges to change | Optional | Students affected (next regeneration) |
|---|---|---|---|
| DSA | 1 (`Graphs <- Queues`) | - | 1 of 38 |
| SPL | 1 (`Strings <- Data Types`) | File Handling parent | 0 of 2 |
| OS | 1 (`CPU Scheduling <- Processes`) | - | 2 of 2 |
| OOP | 0 | Exception Handling <- Inheritance | 1 of 3 if accepted |
| CA | 4 | - | none |
| DBMS | 2 | - | none |
Every new-topic edge points from a **new** topic to an **existing or new** parent, so none can inject a new topic into an existing student's path.

Needed from you: approve/reject each **YES** row, the optional rows, and the deferred phase-2 list (which I will not touch until baselines exist).
