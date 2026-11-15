# Question coverage and gaps

Generated 2026-11-10 by `backend/content-drafts/final-test/buildInventory.cjs` (read-only). Database counts: `studyguard`, read-only audit of 2026-11-10T19:22:35.119Z. **No question is verified, imported or published; every draft is AI-written and not human-approved.**

Companion files: `backend/content-drafts/final-test/drafts/INVENTORY.json` (one record per question) and `REVIEW_DECISION_SHEET.csv` (one row per question, with empty columns for the reviewer's decisions; it opens in Excel).

## Summary

| Item | Count |
|---|---|
| Draft questions / topics | 1140 / 57 |
| Theory / problem-solving drafts | 285 / 855 |
| **Eligible in the Student Portal (verified + published + in outline)** | **0** |
| Topics meeting the 5 theory + 5 problem-solving minimum | **0 of 57** |
| Rubric does not add up to the marks / missing model answer | 0 / 0 |
| Exact duplicate stems / near-duplicates within a course | 0 / 0 |
| Subtopic not confirmed by the outline (precise) | 177 |
| In a topic (or subtopic) that needs a TOPIC-level outline decision | 83 |
| Wording flagged / of which likely scanner false positives | 7 / 2 |
| Short model answer on a 10-mark question | 8 |
| Subtopic drafted for the first time (no older items to compare; careful review) | 48 |
| Drafts with no quality flag at all | 891 |

## Groups

- **Group A: 30 topics ready for a normal review.** At least 5 theory and 5 problem-solving drafts carry no flag, and no topic-level outline decision is pending.
- **Group B: 23 topics with flagged theory questions.** The drafts contain 5 + 5, but at least one theory question (there are exactly 5 per topic) carries a flag, so the minimum is reached only if the reviewer accepts it or a replacement is written.
- **Group C (topic level): 4 topics whose whole place in the course needs a decision first** (SYLLABUS_NOTES section A): CA Digital Logic and Boolean Concepts; CA I/O Organization; DBMS Concurrency Control; DSA Hashing.

**Correction to the previous report.** It counted 33 topics ready for a normal review and 24 with flagged theory. Applying the topic-level outline decisions (which the earlier scan did not check) moves 4 topics into Group C: CA Digital Logic and Boolean Concepts (was B), CA I/O Organization (was B), DBMS Concurrency Control (was B), DSA Hashing (was B). DSA Graphs keeps its per-question flags for Shortest Path.

## Coverage matrix (all 57 topics)

Eligible = verified, published and in outline in the database. Draft counts are NOT eligible. "Missing" is what the topic still needs for the 5 + 5 minimum.

| Course | Topic | Theory eligible | Problem-solving eligible | Missing (theory + problem-solving) | Drafts (theory / PS) | Clean drafts (theory / PS) | Review status |
|---|---|---:|---:|---:|---|---|---|
| CA | Cache Memory | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 7 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| CA | Computer Organization Fundamentals | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 10 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| CA | CPU Organization | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 11 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| CA | Digital Logic and Boolean Concepts | 0 | 0 | 10 (5 + 5) | 5 / 15 | 0 / 0 | Group C: topic-level outline decision, then review |
| CA | I/O Organization | 0 | 0 | 10 (5 + 5) | 5 / 15 | 0 / 0 | Group C: topic-level outline decision, then review |
| CA | Instruction Set Architecture | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 11 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| CA | Memory Hierarchy | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 14 | Group A: not reviewed; normal review |
| CA | Number Systems and Data Representation | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 11 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| CA | Performance and Parallelism | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 12 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| CA | Pipelining | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | Concurrency Control | 0 | 0 | 10 (5 + 5) | 5 / 15 | 0 / 0 | Group C: topic-level outline decision, then review |
| DBMS | Database Fundamentals | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | ER Model | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 12 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| DBMS | Functional Dependencies | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | Indexing | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 12 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| DBMS | Normalization | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | Relational Algebra | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | Relational Model | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | SQL | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DBMS | Transactions | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DSA | Arrays | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 14 | Group A: not reviewed; normal review |
| DSA | Graphs | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 11 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| DSA | Hashing | 0 | 0 | 10 (5 + 5) | 5 / 15 | 0 / 0 | Group C: topic-level outline decision, then review |
| DSA | Linked Lists | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 13 | Group A: not reviewed; normal review |
| DSA | Queues | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 11 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| DSA | Recursion | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| DSA | Stacks | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 14 | Group A: not reviewed; normal review |
| DSA | Trees | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 11 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| OOP | Abstract Classes | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 13 | Group A: not reviewed; normal review |
| OOP | Access Modifiers | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 9 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| OOP | Constructors | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OOP | Encapsulation | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OOP | Exception Handling | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OOP | Inheritance | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 14 | Group A: not reviewed; normal review |
| OOP | Interfaces | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 12 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| OOP | Overloading | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OOP | Polymorphism | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 12 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| OOP | Static Members | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OS | CPU Scheduling | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 14 | Group A: not reviewed; normal review |
| OS | Deadlocks | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OS | File Systems | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 14 | Group A: not reviewed; normal review |
| OS | Memory Management | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| OS | OS Fundamentals | 0 | 0 | 10 (5 + 5) | 5 / 15 | 1 / 4 | Group B: not reviewed; 4 flagged theory question(s) to resolve |
| OS | Processes | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 8 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| OS | Synchronization | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 6 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| OS | Threads | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 8 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| OS | Virtual Memory | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 11 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| SPL | Arrays & Pointers | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| SPL | Call Stack | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| SPL | Data Types | 0 | 0 | 10 (5 + 5) | 5 / 15 | 2 / 7 | Group B: not reviewed; 3 flagged theory question(s) to resolve |
| SPL | Deallocation | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| SPL | Dereferencing | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 8 | Group B: not reviewed; 2 flagged theory question(s) to resolve |
| SPL | Dynamic Memory | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| SPL | Pointers | 0 | 0 | 10 (5 + 5) | 5 / 15 | 4 / 12 | Group B: not reviewed; 1 flagged theory question(s) to resolve |
| SPL | Storage Classes | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| SPL | Strings | 0 | 0 | 10 (5 + 5) | 5 / 15 | 5 / 15 | Group A: not reviewed; normal review |
| SPL | Structures | 0 | 0 | 10 (5 + 5) | 5 / 15 | 3 / 8 | Group B: not reviewed; 2 flagged theory question(s) to resolve |

## Gaps after review (worst case)

Every topic has exactly 5 theory drafts, so any rejected theory question leaves a gap until a replacement is written and reviewed. If every flagged theory question were rejected:

| Course | Topic | Theory gap | Problem-solving gap |
|---|---|---:|---:|
| CA | Cache Memory | 2 | 0 |
| CA | Computer Organization Fundamentals | 1 | 0 |
| CA | CPU Organization | 2 | 0 |
| CA | Digital Logic and Boolean Concepts | 5 | 5 |
| CA | I/O Organization | 5 | 5 |
| CA | Instruction Set Architecture | 2 | 0 |
| CA | Number Systems and Data Representation | 1 | 0 |
| CA | Performance and Parallelism | 1 | 0 |
| DBMS | Concurrency Control | 5 | 5 |
| DBMS | ER Model | 1 | 0 |
| DBMS | Indexing | 1 | 0 |
| DSA | Graphs | 1 | 0 |
| DSA | Hashing | 5 | 5 |
| DSA | Queues | 1 | 0 |
| DSA | Trees | 1 | 0 |
| OOP | Access Modifiers | 2 | 0 |
| OOP | Interfaces | 1 | 0 |
| OOP | Polymorphism | 1 | 0 |
| OS | OS Fundamentals | 4 | 1 |
| OS | Processes | 2 | 0 |
| OS | Synchronization | 2 | 0 |
| OS | Threads | 2 | 0 |
| OS | Virtual Memory | 2 | 0 |
| SPL | Data Types | 3 | 0 |
| SPL | Dereferencing | 2 | 0 |
| SPL | Pointers | 1 | 0 |
| SPL | Structures | 2 | 0 |

Topics with a worst-case gap: 27. Total theory replacements that could be needed: 58; problem-solving: 21.

## Group B: the flagged theory questions

Every one needs a human decision. The suggestion is a DRAFT for the reviewer, never an approval.

| Question | Subtopic | Why flagged | Issue type | Draft suggestion |
|---|---|---|---|---|
| CA-cache-memory-17 | Write Policies | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Cache Mapping Techniques, Cache Performance (Hit/Miss)). |
| CA-cache-memory-19 | Cache Replacement Policies | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Cache Mapping Techniques, Cache Performance (Hit/Miss)). |
| CA-computer-organization-fundamentals-17 | Von Neumann Architecture | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Instruction Cycle, System Buses, Computer Organization vs Architecture). |
| CA-cpu-organization-16 | Control Unit | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Datapath, ALU, Register Organization). |
| CA-cpu-organization-20 | Control Unit | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Datapath, ALU, Register Organization). |
| CA-digital-logic-and-boolean-concepts-16 | Boolean Algebra | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-digital-logic-and-boolean-concepts-17 | Logic Gates | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-digital-logic-and-boolean-concepts-18 | Karnaugh Maps | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-digital-logic-and-boolean-concepts-19 | Combinational Circuits | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-digital-logic-and-boolean-concepts-20 | Karnaugh Maps | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-i-o-organization-16 | I/O Techniques | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-i-o-organization-17 | Interrupts | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-i-o-organization-18 | DMA | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-i-o-organization-19 | Bus Arbitration | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-i-o-organization-20 | I/O Techniques | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| CA-instruction-set-architecture-16 | Addressing Modes | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Instruction Formats, Instruction Types, MIPS instruction set). |
| CA-instruction-set-architecture-18 | RISC vs CISC | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Instruction Formats, Instruction Types, MIPS instruction set). |
| CA-number-systems-and-data-representation-18 | Base Conversion | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example IEEE 754 Floating Point, Signed Number Representation, Binary Arithmetic). |
| CA-performance-and-parallelism-19 | Flynn's Taxonomy | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Performance Metrics, Amdahl's Law, Parallel Processing). |
| DBMS-concurrency-control-16 | Locking Protocols | topic-level outline decision pending; subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DBMS-concurrency-control-17 | Two-Phase Locking | topic-level outline decision pending; subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DBMS-concurrency-control-18 | Timestamp Ordering | topic-level outline decision pending; subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DBMS-concurrency-control-19 | Deadlock Handling | topic-level outline decision pending; subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DBMS-concurrency-control-20 | Locking Protocols | topic-level outline decision pending; subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DBMS-er-model-19 | Generalization & Specialization | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Entities and Attributes, Relationships and Cardinality, Keys in ER Model). |
| DBMS-indexing-19 | Multilevel Index | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Index Basics, B+ Tree Index, Hash Index). |
| DSA-graphs-20 | Shortest Path | topic-level outline decision pending; subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Graph properties, Representation, Traversal (BFS/DFS)). |
| DSA-hashing-16 | Load Factor | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DSA-hashing-17 | Hash Functions | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DSA-hashing-18 | Collision Handling | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DSA-hashing-19 | Applications | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DSA-hashing-20 | Collision Handling | topic-level outline decision pending | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question. |
| DSA-queues-16 | Circular Queues | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Implementation, Enqueue/Dequeue Operations, Applications). |
| DSA-trees-18 | Height and Balance | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Insertion, Traversal, Search). |
| OOP-access-modifiers-17 | Scope Rules | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Public/Private/Protected, Default (Package-Private), Packages). |
| OOP-access-modifiers-19 | Best Practices | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Public/Private/Protected, Default (Package-Private), Packages). |
| OOP-interfaces-18 | Default Methods | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Contract Definition, Implementation, Multiple Inheritance via Interfaces). |
| OOP-polymorphism-17 | Compile-time Polymorphism | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Dynamic Dispatch, Runtime Polymorphism, Interfaces and Polymorphism). |
| OS-os-fundamentals-17 | Dual-Mode Operation | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example System Calls). |
| OS-os-fundamentals-18 | Interrupts and Traps | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example System Calls). |
| OS-os-fundamentals-19 | Kernel Architecture | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example System Calls). |
| OS-os-fundamentals-20 | Interrupts and Traps | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example System Calls). |
| OS-processes-17 | Process Creation | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Process States, Process Control Block). |
| OS-processes-18 | Context Switching | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Process States, Process Control Block). |
| OS-synchronization-18 | Mutex Locks | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Critical Section, Semaphores). |
| OS-synchronization-19 | Classical Problems | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Critical Section, Semaphores). |
| OS-threads-18 | Threading Models | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Thread Basics, Multithreading Benefits). |
| OS-threads-19 | Thread Pools and Scheduling | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Thread Basics, Multithreading Benefits). |
| OS-virtual-memory-16 | Page Replacement Algorithms | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Demand Paging, Thrashing, Page Fault Handling). |
| OS-virtual-memory-20 | Page Replacement Algorithms | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Demand Paging, Thrashing, Page Fault Handling). |
| SPL-data-types-17 | Signed/Unsigned Modifiers | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Type Sizes, Primitive Types). |
| SPL-data-types-18 | Type Casting | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Type Sizes, Primitive Types). |
| SPL-data-types-20 | Type Casting | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Type Sizes, Primitive Types). |
| SPL-dereferencing-17 | Pointer-to-Pointer | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Dereference Operator, Common Errors). |
| SPL-dereferencing-18 | Function Pointers | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Dereference Operator, Common Errors). |
| SPL-pointers-18 | Null Pointers | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Declaration, Address-of Operator, Pointer Arithmetic). |
| SPL-structures-18 | Nested Structures | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Struct Definition, Member Access). |
| SPL-structures-19 | Struct Pointers | subtopic not confirmed by the outline | syllabus (outline) decision | Check the outline. IN: record the week and keep. OUT: reject, and write a replacement theory question on a confirmed subtopic (for example Struct Definition, Member Access). |

## Group C: decisions to track

- **Topic-level outline decisions: 4 topics + DSA Graphs > Shortest Path** (see the table above; 83 questions depend on them).
- **Subtopic outline decisions (precise): 177 questions.** Listed in the decision sheet (column subtopic_outline_unconfirmed = YES) and in QUESTION_BANK_REVIEW_PACK.md. They are not invalid; each needs an IN or OUT decision against the confirmed outline.
- **Wording: 7 questions**, of which 2 are likely scanner false positives (the stem says "say whether", a task word the scan did not know). Draft rewrites: QUESTION_REVIEW_WORKFLOW.md.
- **Short model answers on 10-mark questions: 8.** All numeric answers were re-derived and are correct; they are short because they are numeric. Draft expansions with intermediate steps: QUESTION_REVIEW_WORKFLOW.md.
- **Near-duplicates within a course: 0.** Duplicates against the 2,134 practice questions are checked by the import dry run (QUESTION_IMPORT_DRY_RUN_REPORT.md).
- **Subtopics drafted for the first time: 48 questions.** Not a blocker; there are no older items to compare against, so review them carefully.
