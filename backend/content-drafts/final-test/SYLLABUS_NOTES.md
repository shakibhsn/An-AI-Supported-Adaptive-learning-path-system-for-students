No syllabus topics were added. Every draft uses a topic and subtopic name from `FINAL_TEST_QUESTION_COVERAGE_PLAN.md` (taken from `topic-sources.json`). The reviewer should decide the items below before anything is published.

### A. Topics with no weekly-outline evidence

| Course > Topic | Where it is mentioned | Decision needed |
|---|---|---|
| CA > Digital Logic and Boolean Concepts | Only implied by the prerequisites CSE 225/226. Their titles are not in the outline PDF. Wk14 names only "Logic Design Convention". | Keep it as a Final Test topic, or treat it as prerequisite knowledge |
| CA > I/O (I/O systems, interrupts, DMA) | Only in the UGC course-contents paragraph. It is not in the weekly outline. | IN or OUT of the course |
| DBMS > Concurrency Control | The weekly outline has only "Transaction: consistency and serializability" (Wk21). Locking, 2PL, timestamp ordering and deadlock handling are not named. | Confirm these subtopics with the course teacher |
| DSA > Graphs > Shortest Path; DSA > Hashing | These are DSA II (CSE 2217) content, not in the CSE 2215 outline | Keep them in this course or move them to DSA II |

### B. Subtopics named by the practice bank but not by the outline ("outline-unconfirmed")

Questions for these subtopics were drafted so the topic is fully covered. The reviewer can still reject them.

- **CA:** Cache Replacement Policies, Write Policies; Von Neumann Architecture (UGC paragraph only); Control Unit (UGC only); RISC vs CISC (UGC only), Addressing Modes; Base Conversion; Flynn's Taxonomy (UGC only).
- **DBMS:** Locking Protocols, Two-Phase Locking, Deadlock Handling, Timestamp Ordering; Generalization & Specialization; Multilevel Index.
- **DSA:** Arrays > Insertion/Deletion; Graphs > Connectivity, Shortest Path; Linked Lists > Searching; Queues > Circular Queues (the outline names circular *linked lists*); Trees > Height and Balance (AVL is not in the outline).
- **OOP:** Access Modifiers > Scope Rules, Best Practices; Interfaces > Default Methods; Polymorphism > Compile-time Polymorphism.
- **OS:** OS Fundamentals > Kernel Architecture, Dual-Mode Operation, Interrupts and Traps; Processes > Process Creation, Context Switching; Synchronization > Mutex Locks, Classical Problems; Threads > Threading Models, Thread Pools and Scheduling; Virtual Memory > Page Replacement Algorithms.
- **SPL:** Data Types > Type Casting, Signed/Unsigned Modifiers; Dereferencing > Function Pointers, Pointer-to-Pointer (this topic overlaps Pointers in the same week); Pointers > Null Pointers; Structures > Struct Pointers, Nested Structures.

### C. Outline subtopics that had no practice questions (now drafted for the first time)

CA ISA: MIPS instruction set, Procedures, Translating a program. DBMS: Schema models, Data definition and manipulation languages, Database design case study, Hashing (static and dynamic), Views, Data definition and manipulation statements, Atomicity and backup. DSA: Memory mapping, 1-D arrays, 2-D arrays, Graph properties, Directed acyclic graphs, Topological sort, Graph applications, Doubly/Circular linked lists, Tower of Hanoi, Infix to postfix, Postfix evaluation. OOP: Packages, Object class, Overriding equals()/toString(), final keyword. OS: Swapping.

These questions have no older practice items to compare against. They need careful review.

### D. Language and environment assumptions

- SPL questions use C. OOP questions use Java. DBMS SQL follows PostgreSQL where dialects differ (for example `LIMIT`, `LEAST`, partial unique indexes). CA uses MIPS (Patterson & Hennessy). OS uses POSIX/Linux examples.
- Code execution is disabled, so every code question is answered by tracing or writing code that a human or the AI marks against the rubric. No question requires running code.
