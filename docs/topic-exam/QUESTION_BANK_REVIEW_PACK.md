# Final Test question bank: reviewer pack (DRAFTS)

Generated 2026-11-10 by `backend/content-drafts/final-test/buildReviewPack.cjs` from `drafts/ALL_DRAFTS.json`. **Read-only.** Nothing was imported, verified or published. All 1140 questions are AI-drafted and **UNVERIFIED**; no question here is human-approved.

## Summary

| Item | Count |
|---|---|
| Topics / questions | 57 / 1140 |
| Problem-solving (5-mark / 10-mark) | 855 (513 / 342) |
| Short theory (2-mark) | 285 |
| Outline-unconfirmed, as counted by reviewScan (substring match) | 209 |
| Outline-unconfirmed, precise course + topic + subtopic match | 177 |
| Possibly ambiguous | 7 |
| 10-mark problems with a short model answer | 8 |
| Questions with no flag | 951 |

**About the two outline counts.** `reviewScan.cjs` flags a question when its subtopic name appears anywhere in SYLLABUS_NOTES section B, in any course. That over-flags (for example a generic subtopic name that also appears inside a longer entry). The precise count only matches the course, topic and subtopic named in section B. The reviewer should treat the **precise** list as the real "decide IN or OUT" work, and the extra 32 substring-only items as normal questions. Both are listed below, so nothing is hidden.

## Topic-by-topic review status

Status for every topic is **DRAFT - not reviewed**. Columns: PS = problem-solving, Th = short theory, Unconf = outline-unconfirmed (precise / substring), Amb = possibly ambiguous, Thin = short 10-mark answer, Clean = questions with no flag (substring-only outline matches do not count as flags).

| Course | Topic | Qs | PS (5m/10m) | Th | Unconf (precise/substr) | Amb | Thin | Clean PS | Clean Th | 5+5 band |
|---|---|---|---|---|---|---|---|---|---|---|
| CA | Cache Memory | 20 | 15 (9/6) | 5 | 9/9 | 0 | 1 | 7 | 3 | B |
| CA | Computer Organization Fundamentals | 20 | 15 (9/6) | 5 | 5/5 | 0 | 1 | 10 | 4 | B |
| CA | CPU Organization | 20 | 15 (9/6) | 5 | 6/6 | 0 | 0 | 11 | 3 | B |
| CA | Digital Logic and Boolean Concepts | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| CA | I/O Organization | 20 | 15 (9/6) | 5 | 0/5 | 0 | 0 | 15 | 5 | A |
| CA | Instruction Set Architecture | 20 | 15 (9/6) | 5 | 6/6 | 0 | 0 | 11 | 3 | B |
| CA | Memory Hierarchy | 20 | 15 (9/6) | 5 | 0/0 | 0 | 1 | 14 | 5 | A |
| CA | Number Systems and Data Representation | 20 | 15 (9/6) | 5 | 5/5 | 0 | 0 | 11 | 4 | B |
| CA | Performance and Parallelism | 20 | 15 (9/6) | 5 | 4/4 | 0 | 0 | 12 | 4 | B |
| CA | Pipelining | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | Concurrency Control | 20 | 15 (9/6) | 5 | 20/20 | 1 | 0 | 0 | 0 | B |
| DBMS | Database Fundamentals | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | ER Model | 20 | 15 (9/6) | 5 | 4/4 | 0 | 0 | 12 | 4 | B |
| DBMS | Functional Dependencies | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | Indexing | 20 | 15 (9/6) | 5 | 4/4 | 0 | 0 | 12 | 4 | B |
| DBMS | Normalization | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | Relational Algebra | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | Relational Model | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | SQL | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DBMS | Transactions | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DSA | Arrays | 20 | 15 (9/6) | 5 | 0/9 | 0 | 1 | 14 | 5 | A |
| DSA | Graphs | 20 | 15 (9/6) | 5 | 5/5 | 1 | 0 | 11 | 4 | B |
| DSA | Hashing | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DSA | Linked Lists | 20 | 15 (9/6) | 5 | 2/10 | 0 | 0 | 13 | 5 | A |
| DSA | Queues | 20 | 15 (9/6) | 5 | 5/5 | 0 | 0 | 11 | 4 | B |
| DSA | Recursion | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| DSA | Stacks | 20 | 15 (9/6) | 5 | 0/0 | 0 | 1 | 14 | 5 | A |
| DSA | Trees | 20 | 15 (9/6) | 5 | 5/15 | 0 | 0 | 11 | 4 | B |
| OOP | Abstract Classes | 20 | 15 (9/6) | 5 | 0/0 | 2 | 0 | 13 | 5 | A |
| OOP | Access Modifiers | 20 | 15 (9/6) | 5 | 8/8 | 0 | 0 | 9 | 3 | B |
| OOP | Constructors | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OOP | Encapsulation | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OOP | Exception Handling | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OOP | Inheritance | 20 | 15 (9/6) | 5 | 0/0 | 1 | 0 | 14 | 5 | A |
| OOP | Interfaces | 20 | 15 (9/6) | 5 | 4/4 | 0 | 0 | 12 | 4 | B |
| OOP | Overloading | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OOP | Polymorphism | 20 | 15 (9/6) | 5 | 4/4 | 0 | 0 | 12 | 4 | B |
| OOP | Static Members | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OS | CPU Scheduling | 20 | 15 (9/6) | 5 | 0/0 | 0 | 1 | 14 | 5 | A |
| OS | Deadlocks | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OS | File Systems | 20 | 15 (9/6) | 5 | 0/0 | 1 | 0 | 14 | 5 | A |
| OS | Memory Management | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| OS | OS Fundamentals | 20 | 15 (9/6) | 5 | 15/15 | 0 | 0 | 4 | 1 | B |
| OS | Processes | 20 | 15 (9/6) | 5 | 9/9 | 0 | 0 | 8 | 3 | B |
| OS | Synchronization | 20 | 15 (9/6) | 5 | 9/9 | 1 | 1 | 6 | 3 | B |
| OS | Threads | 20 | 15 (9/6) | 5 | 9/9 | 0 | 0 | 8 | 3 | B |
| OS | Virtual Memory | 20 | 15 (9/6) | 5 | 6/6 | 0 | 0 | 11 | 3 | B |
| SPL | Arrays & Pointers | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| SPL | Call Stack | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| SPL | Data Types | 20 | 15 (9/6) | 5 | 11/11 | 0 | 1 | 7 | 2 | B |
| SPL | Deallocation | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| SPL | Dereferencing | 20 | 15 (9/6) | 5 | 9/9 | 0 | 0 | 8 | 3 | B |
| SPL | Dynamic Memory | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| SPL | Pointers | 20 | 15 (9/6) | 5 | 4/4 | 0 | 0 | 12 | 4 | B |
| SPL | Storage Classes | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| SPL | Strings | 20 | 15 (9/6) | 5 | 0/0 | 0 | 0 | 15 | 5 | A |
| SPL | Structures | 20 | 15 (9/6) | 5 | 9/9 | 0 | 0 | 8 | 3 | B |

**Bands** (every band still needs a second human reviewer to verify, mark IN_OUTLINE and publish):

- **A**: at least 5 problem-solving and 5 theory questions carry no flag. A normal review pass is enough to reach the minimum.
- **B**: the drafts contain 5 + 5, but reaching it needs some flagged questions accepted (usually outline-unconfirmed theory items, because each topic has only 5 theory drafts). The reviewer must resolve those flags first, or write replacement theory questions.
- **C**: fewer than 5 + 5 drafts exist.

- Band A: **33** topics
- Band B: **24** topics: CA Cache Memory; CA Computer Organization Fundamentals; CA CPU Organization; CA Instruction Set Architecture; CA Number Systems and Data Representation; CA Performance and Parallelism; DBMS Concurrency Control; DBMS ER Model; DBMS Indexing; DSA Graphs; DSA Queues; DSA Trees; OOP Access Modifiers; OOP Interfaces; OOP Polymorphism; OS OS Fundamentals; OS Processes; OS Synchronization; OS Threads; OS Virtual Memory; SPL Data Types; SPL Dereferencing; SPL Pointers; SPL Structures
- Band C: **0** topics

**Important: the theory margin is zero.** Every topic has exactly 5 theory drafts. If the reviewer rejects even one theory question, that topic drops below 5 theory until a replacement is written and reviewed.

**Note on how the app enforces this.** The "5 + 5" minimum is a pilot policy. The code itself (`exam.service.ts`) only blocks a Final Test when *zero* eligible questions exist, and otherwise serves up to 5 + 5. So **do not publish any question for a topic until that topic has its full 5 + 5 verified**, or students would get a shorter test.

## All 209 outline-unconfirmed questions

The reviewer decides **IN_OUTLINE** (give the week or outline reference) or **OUT** (reject or keep for practice only). "Precise" = yes means the course, topic and subtopic are named in SYLLABUS_NOTES section B.

### CA (40; precise 35)

| Question | Subtopic | Type | Precise |
|---|---|---|---|
| CA > Cache Memory #4 | Write Policies | PS 5m | yes |
| CA > Cache Memory #5 | Cache Replacement Policies | PS 5m | yes |
| CA > Cache Memory #6 | Write Policies | PS 10m | yes |
| CA > Cache Memory #9 | Cache Replacement Policies | PS 5m | yes |
| CA > Cache Memory #11 | Write Policies | PS 5m | yes |
| CA > Cache Memory #14 | Cache Replacement Policies | PS 10m | yes |
| CA > Cache Memory #15 | Write Policies | PS 5m | yes |
| CA > Cache Memory #17 | Write Policies | Theory 2m | yes |
| CA > Cache Memory #19 | Cache Replacement Policies | Theory 2m | yes |
| CA > Computer Organization Fundamentals #1 | Von Neumann Architecture | PS 5m | yes |
| CA > Computer Organization Fundamentals #7 | Von Neumann Architecture | PS 10m | yes |
| CA > Computer Organization Fundamentals #11 | Von Neumann Architecture | PS 5m | yes |
| CA > Computer Organization Fundamentals #15 | Von Neumann Architecture | PS 5m | yes |
| CA > Computer Organization Fundamentals #17 | Von Neumann Architecture | Theory 2m | yes |
| CA > CPU Organization #2 | Control Unit | PS 5m | yes |
| CA > CPU Organization #5 | Control Unit | PS 10m | yes |
| CA > CPU Organization #9 | Control Unit | PS 5m | yes |
| CA > CPU Organization #13 | Control Unit | PS 10m | yes |
| CA > CPU Organization #16 | Control Unit | Theory 2m | yes |
| CA > CPU Organization #20 | Control Unit | Theory 2m | yes |
| CA > I/O Organization #3 | Interrupts | PS 5m | no (substring only) |
| CA > I/O Organization #6 | Interrupts | PS 10m | no (substring only) |
| CA > I/O Organization #10 | Interrupts | PS 5m | no (substring only) |
| CA > I/O Organization #14 | Interrupts | PS 5m | no (substring only) |
| CA > I/O Organization #17 | Interrupts | Theory 2m | no (substring only) |
| CA > Instruction Set Architecture #2 | Addressing Modes | PS 5m | yes |
| CA > Instruction Set Architecture #3 | Addressing Modes | PS 10m | yes |
| CA > Instruction Set Architecture #4 | RISC vs CISC | PS 5m | yes |
| CA > Instruction Set Architecture #13 | RISC vs CISC | PS 10m | yes |
| CA > Instruction Set Architecture #16 | Addressing Modes | Theory 2m | yes |
| CA > Instruction Set Architecture #18 | RISC vs CISC | Theory 2m | yes |
| CA > Number Systems and Data Representation #1 | Base Conversion | PS 5m | yes |
| CA > Number Systems and Data Representation #6 | Base Conversion | PS 5m | yes |
| CA > Number Systems and Data Representation #10 | Base Conversion | PS 10m | yes |
| CA > Number Systems and Data Representation #15 | Base Conversion | PS 5m | yes |
| CA > Number Systems and Data Representation #18 | Base Conversion | Theory 2m | yes |
| CA > Performance and Parallelism #4 | Flynn's Taxonomy | PS 5m | yes |
| CA > Performance and Parallelism #8 | Flynn's Taxonomy | PS 10m | yes |
| CA > Performance and Parallelism #13 | Flynn's Taxonomy | PS 5m | yes |
| CA > Performance and Parallelism #19 | Flynn's Taxonomy | Theory 2m | yes |

### DBMS (28; precise 28)

| Question | Subtopic | Type | Precise |
|---|---|---|---|
| DBMS > Concurrency Control #1 | Locking Protocols | PS 5m | yes |
| DBMS > Concurrency Control #2 | Two-Phase Locking | PS 10m | yes |
| DBMS > Concurrency Control #3 | Timestamp Ordering | PS 10m | yes |
| DBMS > Concurrency Control #4 | Deadlock Handling | PS 5m | yes |
| DBMS > Concurrency Control #5 | Deadlock Handling | PS 10m | yes |
| DBMS > Concurrency Control #6 | Locking Protocols | PS 5m | yes |
| DBMS > Concurrency Control #7 | Two-Phase Locking | PS 5m | yes |
| DBMS > Concurrency Control #8 | Timestamp Ordering | PS 5m | yes |
| DBMS > Concurrency Control #9 | Locking Protocols | PS 10m | yes |
| DBMS > Concurrency Control #10 | Deadlock Handling | PS 5m | yes |
| DBMS > Concurrency Control #11 | Two-Phase Locking | PS 10m | yes |
| DBMS > Concurrency Control #12 | Timestamp Ordering | PS 10m | yes |
| DBMS > Concurrency Control #13 | Locking Protocols | PS 5m | yes |
| DBMS > Concurrency Control #14 | Two-Phase Locking | PS 5m | yes |
| DBMS > Concurrency Control #15 | Deadlock Handling | PS 5m | yes |
| DBMS > Concurrency Control #16 | Locking Protocols | Theory 2m | yes |
| DBMS > Concurrency Control #17 | Two-Phase Locking | Theory 2m | yes |
| DBMS > Concurrency Control #18 | Timestamp Ordering | Theory 2m | yes |
| DBMS > Concurrency Control #19 | Deadlock Handling | Theory 2m | yes |
| DBMS > Concurrency Control #20 | Locking Protocols | Theory 2m | yes |
| DBMS > ER Model #4 | Generalization & Specialization | PS 10m | yes |
| DBMS > ER Model #9 | Generalization & Specialization | PS 5m | yes |
| DBMS > ER Model #15 | Generalization & Specialization | PS 5m | yes |
| DBMS > ER Model #19 | Generalization & Specialization | Theory 2m | yes |
| DBMS > Indexing #4 | Multilevel Index | PS 10m | yes |
| DBMS > Indexing #9 | Multilevel Index | PS 5m | yes |
| DBMS > Indexing #15 | Multilevel Index | PS 10m | yes |
| DBMS > Indexing #19 | Multilevel Index | Theory 2m | yes |

### DSA (44; precise 17)

| Question | Subtopic | Type | Precise |
|---|---|---|---|
| DSA > Arrays #6 | Searching | PS 5m | no (substring only) |
| DSA > Arrays #7 | Searching | PS 10m | no (substring only) |
| DSA > Arrays #8 | Insertion | PS 5m | no (substring only) |
| DSA > Arrays #9 | Insertion | PS 10m | no (substring only) |
| DSA > Arrays #10 | Deletion | PS 5m | no (substring only) |
| DSA > Arrays #11 | Deletion | PS 5m | no (substring only) |
| DSA > Arrays #18 | Insertion | Theory 2m | no (substring only) |
| DSA > Arrays #19 | Searching | Theory 2m | no (substring only) |
| DSA > Arrays #20 | Deletion | Theory 2m | no (substring only) |
| DSA > Graphs #4 | Shortest Path | PS 10m | yes |
| DSA > Graphs #5 | Connectivity | PS 5m | yes |
| DSA > Graphs #10 | Shortest Path | PS 5m | yes |
| DSA > Graphs #12 | Connectivity | PS 10m | yes |
| DSA > Graphs #20 | Shortest Path | Theory 2m | yes |
| DSA > Linked Lists #2 | Insertion | PS 5m | no (substring only) |
| DSA > Linked Lists #3 | Deletion | PS 10m | no (substring only) |
| DSA > Linked Lists #4 | Searching | PS 5m | yes |
| DSA > Linked Lists #8 | Insertion | PS 5m | no (substring only) |
| DSA > Linked Lists #9 | Deletion | PS 5m | no (substring only) |
| DSA > Linked Lists #10 | Searching | PS 10m | yes |
| DSA > Linked Lists #14 | Insertion | PS 10m | no (substring only) |
| DSA > Linked Lists #15 | Deletion | PS 5m | no (substring only) |
| DSA > Linked Lists #17 | Insertion | Theory 2m | no (substring only) |
| DSA > Linked Lists #20 | Deletion | Theory 2m | no (substring only) |
| DSA > Queues #1 | Circular Queues | PS 5m | yes |
| DSA > Queues #2 | Circular Queues | PS 10m | yes |
| DSA > Queues #9 | Circular Queues | PS 5m | yes |
| DSA > Queues #13 | Circular Queues | PS 10m | yes |
| DSA > Queues #16 | Circular Queues | Theory 2m | yes |
| DSA > Trees #1 | Insertion | PS 5m | no (substring only) |
| DSA > Trees #3 | Search | PS 5m | no (substring only) |
| DSA > Trees #4 | Height and Balance | PS 10m | yes |
| DSA > Trees #6 | Insertion | PS 10m | no (substring only) |
| DSA > Trees #7 | Height and Balance | PS 5m | yes |
| DSA > Trees #8 | Search | PS 10m | no (substring only) |
| DSA > Trees #10 | Insertion | PS 5m | no (substring only) |
| DSA > Trees #11 | Height and Balance | PS 10m | yes |
| DSA > Trees #13 | Search | PS 5m | no (substring only) |
| DSA > Trees #14 | Insertion | PS 5m | no (substring only) |
| DSA > Trees #15 | Height and Balance | PS 5m | yes |
| DSA > Trees #16 | Search | Theory 2m | no (substring only) |
| DSA > Trees #18 | Height and Balance | Theory 2m | yes |
| DSA > Trees #19 | Insertion | Theory 2m | no (substring only) |
| DSA > Trees #20 | Search | Theory 2m | no (substring only) |

### OOP (16; precise 16)

| Question | Subtopic | Type | Precise |
|---|---|---|---|
| OOP > Access Modifiers #5 | Scope Rules | PS 5m | yes |
| OOP > Access Modifiers #6 | Best Practices | PS 5m | yes |
| OOP > Access Modifiers #7 | Scope Rules | PS 10m | yes |
| OOP > Access Modifiers #11 | Best Practices | PS 10m | yes |
| OOP > Access Modifiers #12 | Scope Rules | PS 5m | yes |
| OOP > Access Modifiers #15 | Best Practices | PS 5m | yes |
| OOP > Access Modifiers #17 | Scope Rules | Theory 2m | yes |
| OOP > Access Modifiers #19 | Best Practices | Theory 2m | yes |
| OOP > Interfaces #4 | Default Methods | PS 5m | yes |
| OOP > Interfaces #8 | Default Methods | PS 10m | yes |
| OOP > Interfaces #12 | Default Methods | PS 5m | yes |
| OOP > Interfaces #18 | Default Methods | Theory 2m | yes |
| OOP > Polymorphism #2 | Compile-time Polymorphism | PS 5m | yes |
| OOP > Polymorphism #7 | Compile-time Polymorphism | PS 10m | yes |
| OOP > Polymorphism #12 | Compile-time Polymorphism | PS 5m | yes |
| OOP > Polymorphism #17 | Compile-time Polymorphism | Theory 2m | yes |

### OS (48; precise 48)

| Question | Subtopic | Type | Precise |
|---|---|---|---|
| OS > OS Fundamentals #2 | Dual-Mode Operation | PS 5m | yes |
| OS > OS Fundamentals #3 | Interrupts and Traps | PS 10m | yes |
| OS > OS Fundamentals #4 | Kernel Architecture | PS 5m | yes |
| OS > OS Fundamentals #6 | Dual-Mode Operation | PS 10m | yes |
| OS > OS Fundamentals #7 | Interrupts and Traps | PS 5m | yes |
| OS > OS Fundamentals #8 | Kernel Architecture | PS 10m | yes |
| OS > OS Fundamentals #10 | Dual-Mode Operation | PS 5m | yes |
| OS > OS Fundamentals #11 | Interrupts and Traps | PS 10m | yes |
| OS > OS Fundamentals #12 | Kernel Architecture | PS 5m | yes |
| OS > OS Fundamentals #14 | Dual-Mode Operation | PS 5m | yes |
| OS > OS Fundamentals #15 | Interrupts and Traps | PS 5m | yes |
| OS > OS Fundamentals #17 | Dual-Mode Operation | Theory 2m | yes |
| OS > OS Fundamentals #18 | Interrupts and Traps | Theory 2m | yes |
| OS > OS Fundamentals #19 | Kernel Architecture | Theory 2m | yes |
| OS > OS Fundamentals #20 | Interrupts and Traps | Theory 2m | yes |
| OS > Processes #2 | Process Creation | PS 10m | yes |
| OS > Processes #3 | Context Switching | PS 5m | yes |
| OS > Processes #5 | Process Creation | PS 5m | yes |
| OS > Processes #7 | Context Switching | PS 10m | yes |
| OS > Processes #9 | Process Creation | PS 5m | yes |
| OS > Processes #11 | Context Switching | PS 5m | yes |
| OS > Processes #12 | Process Creation | PS 10m | yes |
| OS > Processes #17 | Process Creation | Theory 2m | yes |
| OS > Processes #18 | Context Switching | Theory 2m | yes |
| OS > Synchronization #4 | Mutex Locks | PS 5m | yes |
| OS > Synchronization #5 | Classical Problems | PS 10m | yes |
| OS > Synchronization #7 | Mutex Locks | PS 5m | yes |
| OS > Synchronization #8 | Classical Problems | PS 10m | yes |
| OS > Synchronization #11 | Mutex Locks | PS 10m | yes |
| OS > Synchronization #12 | Classical Problems | PS 5m | yes |
| OS > Synchronization #15 | Mutex Locks | PS 5m | yes |
| OS > Synchronization #18 | Mutex Locks | Theory 2m | yes |
| OS > Synchronization #19 | Classical Problems | Theory 2m | yes |
| OS > Threads #3 | Threading Models | PS 5m | yes |
| OS > Threads #4 | Thread Pools and Scheduling | PS 5m | yes |
| OS > Threads #7 | Threading Models | PS 10m | yes |
| OS > Threads #8 | Thread Pools and Scheduling | PS 10m | yes |
| OS > Threads #11 | Threading Models | PS 5m | yes |
| OS > Threads #12 | Thread Pools and Scheduling | PS 10m | yes |
| OS > Threads #15 | Thread Pools and Scheduling | PS 5m | yes |
| OS > Threads #18 | Threading Models | Theory 2m | yes |
| OS > Threads #19 | Thread Pools and Scheduling | Theory 2m | yes |
| OS > Virtual Memory #1 | Page Replacement Algorithms | PS 10m | yes |
| OS > Virtual Memory #2 | Page Replacement Algorithms | PS 10m | yes |
| OS > Virtual Memory #8 | Page Replacement Algorithms | PS 5m | yes |
| OS > Virtual Memory #13 | Page Replacement Algorithms | PS 5m | yes |
| OS > Virtual Memory #16 | Page Replacement Algorithms | Theory 2m | yes |
| OS > Virtual Memory #20 | Page Replacement Algorithms | Theory 2m | yes |

### SPL (33; precise 33)

| Question | Subtopic | Type | Precise |
|---|---|---|---|
| SPL > Data Types #2 | Signed/Unsigned Modifiers | PS 5m | yes |
| SPL > Data Types #3 | Type Casting | PS 10m | yes |
| SPL > Data Types #5 | Signed/Unsigned Modifiers | PS 10m | yes |
| SPL > Data Types #7 | Type Casting | PS 5m | yes |
| SPL > Data Types #9 | Signed/Unsigned Modifiers | PS 5m | yes |
| SPL > Data Types #11 | Type Casting | PS 10m | yes |
| SPL > Data Types #13 | Type Casting | PS 5m | yes |
| SPL > Data Types #15 | Signed/Unsigned Modifiers | PS 10m | yes |
| SPL > Data Types #17 | Signed/Unsigned Modifiers | Theory 2m | yes |
| SPL > Data Types #18 | Type Casting | Theory 2m | yes |
| SPL > Data Types #20 | Type Casting | Theory 2m | yes |
| SPL > Dereferencing #2 | Pointer-to-Pointer | PS 5m | yes |
| SPL > Dereferencing #3 | Function Pointers | PS 10m | yes |
| SPL > Dereferencing #6 | Pointer-to-Pointer | PS 10m | yes |
| SPL > Dereferencing #7 | Function Pointers | PS 5m | yes |
| SPL > Dereferencing #10 | Pointer-to-Pointer | PS 5m | yes |
| SPL > Dereferencing #11 | Function Pointers | PS 10m | yes |
| SPL > Dereferencing #15 | Function Pointers | PS 5m | yes |
| SPL > Dereferencing #17 | Pointer-to-Pointer | Theory 2m | yes |
| SPL > Dereferencing #18 | Function Pointers | Theory 2m | yes |
| SPL > Pointers #4 | Null Pointers | PS 5m | yes |
| SPL > Pointers #8 | Null Pointers | PS 10m | yes |
| SPL > Pointers #12 | Null Pointers | PS 5m | yes |
| SPL > Pointers #18 | Null Pointers | Theory 2m | yes |
| SPL > Structures #4 | Struct Pointers | PS 5m | yes |
| SPL > Structures #5 | Nested Structures | PS 10m | yes |
| SPL > Structures #7 | Struct Pointers | PS 5m | yes |
| SPL > Structures #9 | Nested Structures | PS 5m | yes |
| SPL > Structures #11 | Struct Pointers | PS 10m | yes |
| SPL > Structures #12 | Nested Structures | PS 10m | yes |
| SPL > Structures #15 | Struct Pointers | PS 5m | yes |
| SPL > Structures #18 | Nested Structures | Theory 2m | yes |
| SPL > Structures #19 | Struct Pointers | Theory 2m | yes |

## The 7 possibly ambiguous questions

Five were flagged only because the stem uses the word "some"; two have no explicit task word. The reviewer confirms the task is explicit or rewrites the wording.

### DBMS > Concurrency Control #10: Deadlock Handling (PS 5m)

**Stem:**

```text
Some DBMSs use lock timeouts instead of building wait-for graphs. Give one advantage and two disadvantages of timeouts.
```

**Model answer** (234 characters):

```text
Advantage: very simple and cheap (no graph maintenance). Disadvantages: a long but legitimate wait is wrongly treated as deadlock (unnecessary rollbacks); real deadlocks persist until the timeout expires; choosing the timeout is hard.
```

**Why flagged:** vague wording: "Some"

### DSA > Graphs #4: Shortest Path (PS 10m)

**Stem:**

```text
Directed weighted graph: S->A (4), S->B (1), B->A (2), A->C (1), B->C (5), C->D (3), B->D (8).
(a) Run Dijkstra from S. Show the distance table after each vertex is finalised and the order in which vertices are finalised.
(b) Give the shortest path from S to D and its length.
(c) Explain why Dijkstra can give a wrong answer if some edge weights are negative, and name an algorithm that handles them.
```

**Model answer** (408 characters):

```text
(a) Finalise S (0): A 4, B 1. Finalise B (1): A = min(4, 1 + 2) = 3, C 6, D 9. Finalise A (3): C = min(6, 4) = 4. Finalise C (4): D = min(9, 7) = 7. Finalise D (7). Order S, B, A, C, D. (b) S -> B -> A -> C -> D, length 7. (c) Dijkstra assumes a finalised distance can never decrease later; a negative edge can lower it after finalisation. Bellman-Ford handles negative weights (and detects negative cycles).
```

**Why flagged:** vague wording: "some"

### OOP > Abstract Classes #4: Abstract Class vs Interface (PS 10m)

**Stem:**

```text
Vehicles share a speed field and an accelerate(int d) method; some vehicles can also fly (takeOff(), land()) and some animals can fly too.
(a) Decide what should be an abstract class and what should be an interface, and justify using at least three differences between the two (Java 8).
(b) Write the skeleton of Vehicle, Flyable, Car, Plane and FlyingCar.
(c) Explain why FlyingCar could not extend two abstract classes.
```

**Model answer** (826 characters):

```text
(a) Vehicle = abstract class (shared state speed and implemented accelerate). Flyable = interface (a capability for unrelated types: vehicles and animals). Differences: abstract classes can have instance fields and constructors; interfaces only have constants; a class extends one class but implements many interfaces; interface methods are public (abstract or default/static in Java 8). (b) abstract class Vehicle { protected int speed; void accelerate(int d) { speed += d; } abstract int wheels(); } interface Flyable { void takeOff(); void land(); } class Car extends Vehicle { int wheels() { return 4; } } class Plane extends Vehicle implements Flyable { ... } class FlyingCar extends Vehicle implements Flyable { ... } (c) Java has single inheritance of classes, avoiding ambiguity in inherited state and implementations.
```

**Why flagged:** vague wording: "some"

### OOP > Abstract Classes #15: Abstract Class vs Interface (PS 5m)

**Stem:**

```text
interface MathOps { static int square(int x) { return x * x; } default int cube(int x) { return x * x * x; } }
class Calc implements MathOps { }
For each call say whether it compiles and its value: (a) MathOps.square(3); (b) new Calc().cube(2); (c) new Calc().square(3); (d) Calc.square(3).
```

**Model answer** (198 characters):

```text
(a) Compiles, 9. (b) Compiles, 8 (default method inherited). (c) Error: static interface methods are not inherited by implementing classes or called through instances. (d) Error for the same reason.
```

**Why flagged:** no explicit task word

### OOP > Inheritance #2: Method Overriding (PS 5m)

**Stem:**

```text
class Animal { Animal reproduce() { return new Animal(); } void eat(String food) { } static void info() { } }
For each declaration in class Dog extends Animal say whether it OVERRIDES, OVERLOADS, HIDES or fails to compile:
(a) Dog reproduce() { return new Dog(); }
(b) void eat(int grams) { }
(c) static void info() { }
(d) String reproduce() { return "pup"; }
```

**Model answer** (240 characters):

```text
(a) Overrides (covariant return type Dog is a subtype of Animal). (b) Overloads (different parameter list). (c) Hides the static method (static methods are not overridden). (d) Compile error: same signature with an incompatible return type.
```

**Why flagged:** no explicit task word

### OS > File Systems #8: Directory Structures (PS 10m)

**Stem:**

```text
In a Unix file system: create file A (with some content); ln A B; ln -s A C; then rm A.
(a) Give the link count of the inode after each step.
(b) After rm A, what happens when you read B and when you read C? Why?
(c) Explain the difference between hard and symbolic links, including why hard links to directories are normally forbidden and why symlinks can cross file systems.
```

**Model answer** (587 characters):

```text
(a) After create: 1; after ln A B: 2; ln -s A C does not change it (C is a new inode holding the path "A"): 2; after rm A: 1. (b) B still reads the content (the inode remains, link count 1); C is a dangling symlink ("No such file or directory") because the name A no longer exists. (c) A hard link is another directory entry for the same inode; a symlink is a separate file containing a path. Hard links to directories could create cycles and break the tree (traversal, link counts); a symlink only stores a path, so it can point anywhere, even across file systems or to missing targets.
```

**Why flagged:** vague wording: "some"

### OS > Synchronization #10: Semaphores (PS 5m)

**Stem:**

```text
A counting semaphore (implementation that lets the value go negative to count waiters) starts at 5. Then wait is called 7 times and signal 4 times (in some order).
(a) What is the final value?
(b) What does a negative value mean in this implementation?
```

**Model answer** (89 characters):

```text
(a) 5 - 7 + 4 = 2. (b) Its magnitude is the number of processes blocked on the semaphore.
```

**Why flagged:** vague wording: "some"

## The 8 short model answers on 10-mark problems

A 10-mark answer under 220 characters may be too thin to grade partial credit fairly. The reviewer expands the model answer, adds worked-solution detail, or confirms that the rubric is enough.

### CA > Cache Memory #2: Cache Performance (Hit/Miss) (PS 10m)

**Stem:**

```text
(a) An L1 cache has a hit time of 1 cycle, a miss rate of 5% and a miss penalty of 100 cycles. Compute the AMAT.
(b) An L2 cache is added with hit time 10 cycles and a local miss rate of 20%; memory still takes 100 cycles. Compute the new AMAT.
(c) A processor has base CPI 1.0, 1.3 memory accesses per instruction, an L1 miss rate of 2% and a miss penalty of 100 cycles. What is the effective CPI?
(d) How much faster would a perfect cache make it?
```

**Model answer** (187 characters):

```text
(a) AMAT = 1 + 0.05 x 100 = 6 cycles. (b) L1 miss penalty = 10 + 0.2 x 100 = 30; AMAT = 1 + 0.05 x 30 = 2.5 cycles. (c) CPI = 1 + 1.3 x 0.02 x 100 = 3.6. (d) 3.6 / 1.0 = 3.6 times faster.
```

**Rubric:** AMAT 6 (2); AMAT 2.5 with L2 (3); CPI 3.6 (3); 3.6 times (2)

### CA > Computer Organization Fundamentals #9: Instruction Cycle (PS 10m)

**Stem:**

```text
Fetch takes 2 cycles and decode 1 cycle for every instruction; execute takes 1 cycle for ALU instructions, 3 for loads and 2 for branches. The mix is 50% ALU, 30% loads, 20% branches; the clock is 1 GHz.
(a) Compute the average CPI.
(b) Compute the MIPS rating.
(c) If loads are improved to 2 execute cycles, what is the speedup?
```

**Model answer** (199 characters):

```text
(a) Execute average = 0.5 x 1 + 0.3 x 3 + 0.2 x 2 = 1.8; CPI = 2 + 1 + 1.8 = 4.8. (b) 1000 MHz / 4.8 = 208.3 MIPS. (c) New execute average = 0.5 + 0.6 + 0.4 = 1.5; CPI 4.5; speedup 4.8 / 4.5 = 1.067.
```

**Rubric:** CPI 4.8 (3); 208.3 MIPS (3); speedup 1.067 (4)

### CA > Memory Hierarchy #2: Memory Performance Metrics (PS 10m)

**Stem:**

```text
A two-level memory has level 1 access time T1 = 10 ns and level 2 T2 = 100 ns; on a level-1 miss, level 1 is checked first and then level 2 is accessed.
(a) With hit ratio 0.9, compute the average access time.
(b) Compute the access efficiency T1 / Tavg.
(c) What hit ratio is needed for an average of 15 ns?
(d) Why do small changes in hit ratio matter so much?
```

**Model answer** (202 characters):

```text
(a) 0.9 x 10 + 0.1 x (10 + 100) = 9 + 11 = 20 ns. (b) 10 / 20 = 0.5. (c) 10 + (1 - h) x 100 = 15 -> h = 0.95. (d) Each miss costs about 10 times a hit, so the miss rate is multiplied by a large penalty.
```

**Rubric:** correct 20 ns (3); efficiency 0.5 (2); h = 0.95 (3); explanation (2)

### DSA > Arrays #5: Traversal (PS 10m)

**Stem:**

```text
A = [3, -1, 4, 1, -5, 9, 2] (indices 0..6).
(a) Build the prefix-sum array P where P[i] = A[0] + ... + A[i].
(b) Using only P, compute sum(A[2..5]) and sum(A[0..3]).
(c) For q range-sum queries on an array of n elements, compare the total cost with and without the prefix array.
```

**Model answer** (215 characters):

```text
(a) P = [3, 2, 6, 7, 2, 11, 13]. (b) sum(A[2..5]) = P[5] - P[1] = 11 - 2 = 9; sum(A[0..3]) = P[3] = 7. (c) Without P each query scans up to n elements: O(n x q). With P: O(n) to build plus O(1) per query = O(n + q).
```

**Rubric:** prefix array 3, 2, 6, 7, 2, 11, 13 (3); sum(A[2..5]) = P[5] - P[1] = 9 (2); sum(A[0..3]) = P[3] = 7 (1); O(n x q) without prefix sums versus O(n + q) with them (3); correct handling of the left boundary (P[l-1], or P[r] when l = 0) (1)

### DSA > Stacks #4: Tower of Hanoi (PS 10m)

**Stem:**

```text
(a) List the moves of the recursive solution for n = 3 disks from peg A to peg C using B.
(b) Write the recurrence for the number of moves and solve it.
(c) How many moves for n = 10?
(d) For n = 64 at one move per second, roughly how many years would it take?
```

**Model answer** (188 characters):

```text
(a) A->C, A->B, C->B, A->C, B->A, B->C, A->C (7 moves). (b) T(n) = 2T(n - 1) + 1, T(0) = 0, so T(n) = 2^n - 1. (c) 1023. (d) 2^64 - 1 is about 1.8 x 10^19 seconds, about 5.8 x 10^11 years.
```

**Rubric:** seven moves in order (3); recurrence (2); 2^n - 1 solution (2); 1023 moves (1); about 5.8 x 10^11 years (2)

### OS > CPU Scheduling #3: Round Robin (PS 10m)

**Stem:**

```text
Processes: P1 (arrival 0, burst 8), P2 (1, 4), P3 (2, 9), P4 (3, 5). Round Robin with quantum 4 ms. Convention: a process arriving at the same moment a quantum expires is queued BEFORE the pre-empted process.
(a) Draw the Gantt chart.
(b) Give each completion time and the average waiting and turnaround times.
(c) How many context switches occur (count every change of the running process)?
```

**Model answer** (210 characters):

```text
(a) P1 0-4, P2 4-8, P3 8-12, P4 12-16, P1 16-20, P3 20-24, P4 24-25, P3 25-26. (b) Completion: P2 8, P1 20, P4 25, P3 26. Turnaround 20, 7, 24, 22 (avg 18.25); waiting 12, 3, 15, 17 (avg 11.75). (c) 7 switches.
```

**Rubric:** Gantt chart (3); completion times (2); averages (3); 7 context switches (2)

### OS > Synchronization #6: Semaphores (PS 10m)

**Stem:**

```text
Semaphores a = 0 and b = 0. Three threads run concurrently:
T1: print("A"); signal(a);
T2: wait(a); print("B"); signal(b);
T3: wait(b); print("C");
(a) What output(s) are possible?
(b) If T3 is changed to just print("C") (no wait), list all possible outputs and their number.
(c) Write semaphore code that forces the order B, A using one semaphore.
```

**Model answer** (176 characters):

```text
(a) Only ABC. (b) A must precede B, C is free: CAB, ACB, ABC - 3 outputs. (c) Semaphore s = 0. Thread printing B: print("B"); signal(s). Thread printing A: wait(s); print("A").
```

**Rubric:** only ABC (3); three outputs listed (4); ordering code (3)

### SPL > Data Types #15: Signed/Unsigned Modifiers (PS 10m)

**Stem:**

```text
unsigned char x = 0xB6;
Give the value (decimal and hex) of: (a) x >> 2  (b) x & 0x0F  (c) x | 0x01  (d) (unsigned char) ~x  (e) bit 3 of x, i.e. (x >> 3) & 1
(f) Why is >> on a negative signed int not portable?
```

**Model answer** (187 characters):

```text
x = 182 = 1011 0110. (a) 45 = 0x2D. (b) 6 = 0x06. (c) 183 = 0xB7. (d) 73 = 0x49. (e) 0. (f) Right-shifting a negative signed value is implementation-defined (arithmetic or logical shift).
```

**Rubric:** (a) value 45 (2); (b) value 6 (2); (c) value 183 (1.5); (d) value 73 (1.5); (e) bit 3 is 0 (1); (f) implementation-defined (2)

## Human reviewer checklist

**Who reviews.** A second Developer account held by a different person. The author can never verify their own question (the app enforces this). AI-drafted content is never treated as human-approved: every item needs a real review.

**Per question** (these match the in-app checklist):

1. **Stem correct:** clear, solvable, university level, all needed data given, no contradictions.
2. **In outline:** the topic and subtopic are taught in this course. Mark IN_OUTLINE with the week reference, or reject. Every question on the precise list above needs an explicit decision.
3. **Solution correct:** re-solve independently and check every number in the model answer and worked solution (795 numeric answers were recomputed by code, but code checks are not a human review).
4. **Rubric sums to marks:** each criterion is observable and fair, and partial credit is sensible.
5. **Difficulty appropriate:** 5-mark = MEDIUM (about 9 min), 10-mark = HARD (about 18 min), theory = 2 marks (about 3 min).
6. **No duplicate** of another bank question or of a practice question.
7. **Time reasonable** for a student at pass level.
8. **No answer leak** in the stem.

**Per topic, before publishing anything:**

- [ ] At least 5 problem-solving and 5 theory questions VERIFIED and IN_OUTLINE.
- [ ] Flags on those questions resolved (ambiguous wording fixed, short answers expanded).
- [ ] A spread of subtopics (the selector rotates across subtopics).
- [ ] Publish the whole set for the topic together, not one question at a time.

**Suggested order:** band A topics first (normal review), then band B topics (resolve the theory flags or write replacements).
