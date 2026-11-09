# Full Topic Exam - eligibility reconciliation (generated from live data, read-only)

Database read: `studyguard` (read-only). Manifests: `src/data/courses/<course>/syllabus.json`. Rule: `src/services/topicExamSeed.service.ts` (no topic names in code).

## Counts

- Topics configured in the database: **57** (the earlier "56" was the 57 minus Hashing)
- Proposed exam-eligible: **48**
- Excluded: **9** (Hashing + 8 inactive/hidden)

## Excluded topics and the exact reason

| Course | Topic | Manifest tier | Manifest isActive | In adaptive paths | visibleExtension | pendingVerification | Exam eligible | Active | Student-visible |
|---|---|---|---|---|---|---|---|---|---|
| CA | Digital Logic and Boolean Concepts | EXTENSION | false | false | - | The titles of the prerequisites CSE 225 and CSE 226 are not in the PDF, so whether they cover digital logic cannot be confirmed | no | no | no |
| CA | I/O Organization | OPTIONAL | false | false | - | - | no | no | no |
| DBMS | Concurrency Control | EXTENSION | false | false | - | Existing subtopics "Locking Protocols", "Two-Phase Locking", "Deadlock Handling", "Timestamp Ordering" are not in the outline | no | no | no |
| DSA | Hashing | EXTENSION | true | false | true | - | no | yes | yes |
| SPL | Arrays & Pointers | OPTIONAL | false | false | - | - | no | no | no |
| SPL | Call Stack | EXTENSION | false | false | - | - | no | no | no |
| SPL | Deallocation | EXTENSION | false | false | - | - | no | no | no |
| SPL | Dynamic Memory | EXTENSION | false | false | - | - | no | no | no |
| SPL | Storage Classes | OPTIONAL | false | false | - | - | no | no | no |

- **CA / Digital Logic and Boolean Concepts**: inactive in the manifest (EXTENSION): hidden, no exam (manifest: tier EXTENSION, isActive false, in adaptive paths false)
- **CA / I/O Organization**: inactive in the manifest (OPTIONAL): hidden, no exam (manifest: tier OPTIONAL, isActive false, in adaptive paths false)
- **DBMS / Concurrency Control**: inactive in the manifest (EXTENSION): hidden, no exam (manifest: tier EXTENSION, isActive false, in adaptive paths false)
- **DSA / Hashing**: EXTENSION topic: visible, no exam (manifest: tier EXTENSION, isActive true, in adaptive paths false; note: Owner decision: keep visible as an extension; exclude from official adaptive paths and course averages; delete nothing.)
- **SPL / Arrays & Pointers**: inactive in the manifest (OPTIONAL): hidden, no exam (manifest: tier OPTIONAL, isActive false, in adaptive paths false)
- **SPL / Call Stack**: inactive in the manifest (EXTENSION): hidden, no exam (manifest: tier EXTENSION, isActive false, in adaptive paths false)
- **SPL / Deallocation**: inactive in the manifest (EXTENSION): hidden, no exam (manifest: tier EXTENSION, isActive false, in adaptive paths false)
- **SPL / Dynamic Memory**: inactive in the manifest (EXTENSION): hidden, no exam (manifest: tier EXTENSION, isActive false, in adaptive paths false)
- **SPL / Storage Classes**: inactive in the manifest (OPTIONAL): hidden, no exam (manifest: tier OPTIONAL, isActive false, in adaptive paths false)

## The 48 proposed eligible topics

| Course | Topic | Manifest tier | Manifest isActive | In adaptive paths | visibleExtension | pendingVerification | Exam eligible | Active | Student-visible |
|---|---|---|---|---|---|---|---|---|---|
| CA | Cache Memory | CORE | true | true | - | Existing subtopics "Cache Replacement Policies" and "Write Policies" are not stated at weekly level | yes | yes | yes |
| CA | Computer Organization Fundamentals | CORE | true | true | - | Existing subtopic "Von Neumann Architecture" appears only in the UGC paragraph (Von Neumann SISD organization) | yes | yes | yes |
| CA | CPU Organization | CORE | true | true | - | Existing subtopic "Control Unit" (hardwired/microprogrammed) appears only in the UGC paragraph | yes | yes | yes |
| CA | Instruction Set Architecture | CORE | true | true | - | Existing subtopics "RISC vs CISC" (UGC only) and "Addressing Modes" (not stated) need review | yes | yes | yes |
| CA | Memory Hierarchy | CORE | true | true | - | - | yes | yes | yes |
| CA | Number Systems and Data Representation | CORE | true | true | - | Existing subtopic "Base Conversion" is not stated | yes | yes | yes |
| CA | Performance and Parallelism | CORE | true | true | - | Existing subtopic "Flynn's Taxonomy" / parallel machine classes appear only in the UGC paragraph | yes | yes | yes |
| CA | Pipelining | CORE | true | true | - | - | yes | yes | yes |
| DBMS | Database Fundamentals | CORE | true | true | - | - | yes | yes | yes |
| DBMS | ER Model | CORE | true | true | - | Existing subtopic "Generalization & Specialization" is not stated | yes | yes | yes |
| DBMS | Functional Dependencies | CORE | true | true | - | - | yes | yes | yes |
| DBMS | Indexing | CORE | true | true | - | Existing subtopic "Multilevel Index" is not stated | yes | yes | yes |
| DBMS | Normalization | CORE | true | true | - | - | yes | yes | yes |
| DBMS | Relational Algebra | CORE | true | true | - | - | yes | yes | yes |
| DBMS | Relational Model | CORE | true | true | - | - | yes | yes | yes |
| DBMS | SQL | CORE | true | true | - | - | yes | yes | yes |
| DBMS | Transactions | CORE | true | true | - | - | yes | yes | yes |
| DSA | Arrays | CORE | true | true | - | Existing subtopics "Insertion" and "Deletion" are not stated in the outline | yes | yes | yes |
| DSA | Graphs | CORE | true | true | - | Existing subtopic "Shortest Path" is DSA II content (CSE 2217), not in this outline,Existing subtopic "Connectivity" is not stated | yes | yes | yes |
| DSA | Linked Lists | CORE | true | true | - | Existing subtopic "Searching" is not stated in the outline | yes | yes | yes |
| DSA | Queues | CORE | true | true | - | Existing subtopic "Circular Queues" is not stated (the outline names circular linked lists, not circular queues) | yes | yes | yes |
| DSA | Recursion | CORE | true | true | - | - | yes | yes | yes |
| DSA | Stacks | CORE | true | true | - | - | yes | yes | yes |
| DSA | Trees | CORE | true | true | - | Existing subtopic "Height and Balance": balance/AVL is not in the outline | yes | yes | yes |
| OOP | Abstract Classes | CORE | true | true | - | - | yes | yes | yes |
| OOP | Access Modifiers | CORE | true | true | - | Existing subtopics "Scope Rules" and "Best Practices" are not stated | yes | yes | yes |
| OOP | Constructors | CORE | true | true | - | - | yes | yes | yes |
| OOP | Encapsulation | CORE | true | true | - | - | yes | yes | yes |
| OOP | Exception Handling | CORE | true | true | - | - | yes | yes | yes |
| OOP | Inheritance | CORE | true | true | - | - | yes | yes | yes |
| OOP | Interfaces | CORE | true | true | - | Existing subtopic "Default Methods" is not stated | yes | yes | yes |
| OOP | Overloading | CORE | true | true | - | - | yes | yes | yes |
| OOP | Polymorphism | CORE | true | true | - | Existing subtopic "Compile-time Polymorphism" is not stated | yes | yes | yes |
| OOP | Static Members | CORE | true | true | - | - | yes | yes | yes |
| OS | CPU Scheduling | CORE | true | true | - | - | yes | yes | yes |
| OS | Deadlocks | CORE | true | true | - | - | yes | yes | yes |
| OS | File Systems | CORE | true | true | - | - | yes | yes | yes |
| OS | Memory Management | CORE | true | true | - | - | yes | yes | yes |
| OS | OS Fundamentals | CORE | true | true | - | Existing subtopics "Kernel Architecture", "Dual-Mode Operation", "Interrupts and Traps" are not stated at weekly level | yes | yes | yes |
| OS | Processes | CORE | true | true | - | Existing subtopics "Process Creation" and "Context Switching" are not stated | yes | yes | yes |
| OS | Synchronization | CORE | true | true | - | Existing subtopics "Mutex Locks" and "Classical Problems" are not stated | yes | yes | yes |
| OS | Threads | CORE | true | true | - | Existing subtopics "Threading Models" and "Thread Pools and Scheduling" are not stated | yes | yes | yes |
| OS | Virtual Memory | CORE | true | true | - | Existing subtopic "Page Replacement Algorithms" is not stated | yes | yes | yes |
| SPL | Data Types | CORE | true | true | - | Existing subtopics "Type Casting" and "Signed/Unsigned Modifiers" are not stated | yes | yes | yes |
| SPL | Dereferencing | CORE | true | true | - | Overlaps with Pointers (same week),Existing subtopics "Function Pointers" and "Pointer-to-Pointer" are not stated | yes | yes | yes |
| SPL | Pointers | CORE | true | true | - | Existing subtopic "Null Pointers" is not stated | yes | yes | yes |
| SPL | Strings | CORE | true | true | - | - | yes | yes | yes |
| SPL | Structures | CORE | true | true | - | Existing subtopics "Struct Pointers" and "Nested Structures" are not stated | yes | yes | yes |

## Reconciliation checks

- PASS: every configured topic appears exactly once in the table
- PASS: eligible + excluded = all topics (none omitted, none counted twice)
- PASS: every configured topic matches exactly one manifest entry (no topic is classified by default)
- PASS: every eligible topic is explicitly isActive=true, tier=CORE and includeInAdaptivePaths=true in its manifest
- PASS: every eligible topic is also student-visible and active under the rule
- PASS: every excluded topic has a concrete manifest reason (inactive, non-CORE or outside paths)
- PASS: Hashing is excluded and still visible
- PASS: every hidden or inactive topic is excluded

## Caveat: pendingVerification notes

25 of the 48 eligible topics carry a "pendingVerification" note in the manifest. These are free-text caveats about the SYLLABUS SOURCE (for example that a subtopic is mentioned only in the UGC paragraph or that a prerequisite title is unconfirmed). They do not say the topic is inactive or hidden, and the manifest keeps those topics isActive=true and in the adaptive paths, so the rule treats them as eligible. This is flagged so the owner can decide whether any of them should be excluded.

- CA / Cache Memory: Existing subtopics "Cache Replacement Policies" and "Write Policies" are not stated at weekly level
- CA / Computer Organization Fundamentals: Existing subtopic "Von Neumann Architecture" appears only in the UGC paragraph (Von Neumann SISD organization)
- CA / CPU Organization: Existing subtopic "Control Unit" (hardwired/microprogrammed) appears only in the UGC paragraph
- CA / Instruction Set Architecture: Existing subtopics "RISC vs CISC" (UGC only) and "Addressing Modes" (not stated) need review
- CA / Number Systems and Data Representation: Existing subtopic "Base Conversion" is not stated
- CA / Performance and Parallelism: Existing subtopic "Flynn's Taxonomy" / parallel machine classes appear only in the UGC paragraph
- DBMS / ER Model: Existing subtopic "Generalization & Specialization" is not stated
- DBMS / Indexing: Existing subtopic "Multilevel Index" is not stated
- DSA / Arrays: Existing subtopics "Insertion" and "Deletion" are not stated in the outline
- DSA / Graphs: Existing subtopic "Shortest Path" is DSA II content (CSE 2217), not in this outline
- DSA / Linked Lists: Existing subtopic "Searching" is not stated in the outline
- DSA / Queues: Existing subtopic "Circular Queues" is not stated (the outline names circular linked lists, not circular queues)
- DSA / Trees: Existing subtopic "Height and Balance": balance/AVL is not in the outline
- OOP / Access Modifiers: Existing subtopics "Scope Rules" and "Best Practices" are not stated
- OOP / Interfaces: Existing subtopic "Default Methods" is not stated
- OOP / Polymorphism: Existing subtopic "Compile-time Polymorphism" is not stated
- OS / OS Fundamentals: Existing subtopics "Kernel Architecture", "Dual-Mode Operation", "Interrupts and Traps" are not stated at weekly level
- OS / Processes: Existing subtopics "Process Creation" and "Context Switching" are not stated
- OS / Synchronization: Existing subtopics "Mutex Locks" and "Classical Problems" are not stated
- OS / Threads: Existing subtopics "Threading Models" and "Thread Pools and Scheduling" are not stated
- OS / Virtual Memory: Existing subtopic "Page Replacement Algorithms" is not stated
- SPL / Data Types: Existing subtopics "Type Casting" and "Signed/Unsigned Modifiers" are not stated
- SPL / Dereferencing: Overlaps with Pointers (same week)
- SPL / Pointers: Existing subtopic "Null Pointers" is not stated
- SPL / Structures: Existing subtopics "Struct Pointers" and "Nested Structures" are not stated

## What the manifests state explicitly, and what is derived

- **Explicit in every manifest entry:** `tier`, `isActive`, `pathRules.includeInAdaptivePaths` / `includeInCourseAverage`, and `visibleExtension` for extension topics.
- **Not literal manifest fields:** "exam-eligible" and "student-visible". They are *derived* by the documented rule above from the explicit fields. A topic is called student-visible when it is active and is not a non-visible extension.
- **Currently in the dev app:** the topic-visibility migration from the syllabus work was never applied, so all 57 topics still appear to students today. The exam settings change only the exam; they do not hide a topic elsewhere.
