# Full Topic Exam - the two caveats, and the final 48-topic seed preview

Generated read-only from the dev topic list and the course manifests, using the real rule function (`topicExamSeed.service.ts`). No topic name is hard-coded.

## Caveat 1 - "exam-eligible" and "student-visible" are derived, not literal manifest fields

Every manifest topic states **explicitly**: `tier`, `isActive`, `pathRules.includeInAdaptivePaths`, `pathRules.includeInCourseAverage` (and `visibleExtension` for extensions). The seed derives eligibility from those and nothing else:

```
examEligible   = isActive AND tier == CORE AND includeInAdaptivePaths != false
studentVisible = isActive AND (tier != EXTENSION OR visibleExtension == true)
```

For all 48 proposed topics the explicit fields are `tier=CORE, isActive=true, includeInAdaptivePaths=true, includeInCourseAverage=true` (verified per topic below). No topic is eligible by default, by omission, or by name.

**RESOLVED (uncommitted working-tree change).** Every topic that exists today (57) now states its decision LITERALLY in its `syllabus.json`: `"exam": { "eligible": true|false, "reason": "..." }` (228 added lines, nothing removed or reformatted). The 48 eligible topics say `eligible: true`; the 9 excluded say `eligible: false` with their reason. The seed uses the literal field, cross-checks it against the rule, STOPS (exit 3, nothing written) if they disagree, and refuses to include an eligible topic that has no literal field unless `--allow-derived` is passed. The syllabus validator now rejects an existing topic without a literal decision, a non-boolean, a missing reason, or an `eligible: true` that contradicts the topic's own facts. Topics not yet in the database (planned) are not given a decision; the owner states it when they are authored.

## Caveat 2 - 25 of the 48 eligible topics carry free-text `pendingVerification` notes (27 notes)

These notes come from the syllabus audit. They say that something in the *syllabus source* could not be confirmed. They do **not** change `isActive`, `tier` or the path flags, so they do not affect eligibility under the rule. By kind:

- 25 note(s): subtopic wording not confirmed in the syllabus outline
- 2 note(s): other

**What each kind means for the exam.** The exam draws from the existing curated assessment bank for the topic; the notes say nothing about those questions being wrong. They mean the *outline wording* of some subtopics (or a prerequisite course title) could not be confirmed against the supplied syllabus PDF. The exam therefore (a) still labels every explanation and solution UNVERIFIED unless an instructor marks it, and (b) never claims instructor approval of a topic.

**How this caveat is accounted for / resolved.** (1) Every note is listed verbatim below. (2) The owner can exclude any topic at any time by setting `TopicExamSettings.examEligible = false` (admin-editable; the seed never overwrites such an edit). (3) No topic is silently dropped or silently trusted: the decision is shown here for the owner to confirm or amend before the migration.

### The notes, verbatim, by topic

- **CA / Cache Memory**
  - Existing subtopics "Cache Replacement Policies" and "Write Policies" are not stated at weekly level
- **CA / Computer Organization Fundamentals**
  - Existing subtopic "Von Neumann Architecture" appears only in the UGC paragraph (Von Neumann SISD organization)
- **CA / CPU Organization**
  - Existing subtopic "Control Unit" (hardwired/microprogrammed) appears only in the UGC paragraph
- **CA / Instruction Set Architecture**
  - Existing subtopics "RISC vs CISC" (UGC only) and "Addressing Modes" (not stated) need review
- **CA / Number Systems and Data Representation**
  - Existing subtopic "Base Conversion" is not stated
- **CA / Performance and Parallelism**
  - Existing subtopic "Flynn's Taxonomy" / parallel machine classes appear only in the UGC paragraph
- **DBMS / ER Model**
  - Existing subtopic "Generalization & Specialization" is not stated
- **DBMS / Indexing**
  - Existing subtopic "Multilevel Index" is not stated
- **DSA / Arrays**
  - Existing subtopics "Insertion" and "Deletion" are not stated in the outline
- **DSA / Graphs**
  - Existing subtopic "Shortest Path" is DSA II content (CSE 2217), not in this outline
  - Existing subtopic "Connectivity" is not stated
- **DSA / Linked Lists**
  - Existing subtopic "Searching" is not stated in the outline
- **DSA / Queues**
  - Existing subtopic "Circular Queues" is not stated (the outline names circular linked lists, not circular queues)
- **DSA / Trees**
  - Existing subtopic "Height and Balance": balance/AVL is not in the outline
- **OOP / Access Modifiers**
  - Existing subtopics "Scope Rules" and "Best Practices" are not stated
- **OOP / Interfaces**
  - Existing subtopic "Default Methods" is not stated
- **OOP / Polymorphism**
  - Existing subtopic "Compile-time Polymorphism" is not stated
- **OS / OS Fundamentals**
  - Existing subtopics "Kernel Architecture", "Dual-Mode Operation", "Interrupts and Traps" are not stated at weekly level
- **OS / Processes**
  - Existing subtopics "Process Creation" and "Context Switching" are not stated
- **OS / Synchronization**
  - Existing subtopics "Mutex Locks" and "Classical Problems" are not stated
- **OS / Threads**
  - Existing subtopics "Threading Models" and "Thread Pools and Scheduling" are not stated
- **OS / Virtual Memory**
  - Existing subtopic "Page Replacement Algorithms" is not stated
- **SPL / Data Types**
  - Existing subtopics "Type Casting" and "Signed/Unsigned Modifiers" are not stated
- **SPL / Dereferencing**
  - Overlaps with Pointers (same week)
  - Existing subtopics "Function Pointers" and "Pointer-to-Pointer" are not stated
- **SPL / Pointers**
  - Existing subtopic "Null Pointers" is not stated
- **SPL / Structures**
  - Existing subtopics "Struct Pointers" and "Nested Structures" are not stated

## Final seed preview - the 48 eligible topics (explicit manifest fields shown per topic)

### CA (8)

- Cache Memory - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Computer Organization Fundamentals - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- CPU Organization - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Instruction Set Architecture - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Memory Hierarchy - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Number Systems and Data Representation - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Performance and Parallelism - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Pipelining - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true

### DBMS (9)

- Database Fundamentals - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- ER Model - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Functional Dependencies - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Indexing - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Normalization - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Relational Algebra - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Relational Model - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- SQL - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Transactions - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true

### DSA (7)

- Arrays - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Graphs - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Linked Lists - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Queues - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Recursion - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Stacks - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Trees - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note

### OOP (10)

- Abstract Classes - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Access Modifiers - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Constructors - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Encapsulation - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Exception Handling - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Inheritance - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Interfaces - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Overloading - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Polymorphism - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Static Members - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true

### OS (9)

- CPU Scheduling - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Deadlocks - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- File Systems - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Memory Management - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- OS Fundamentals - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Processes - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Synchronization - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Threads - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Virtual Memory - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note

### SPL (5)

- Data Types - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Dereferencing - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Pointers - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note
- Strings - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true
- Structures - tier=CORE isActive=true includeInAdaptivePaths=true includeInCourseAverage=true - has pendingVerification note

Excluded (9): see `ELIGIBILITY_RECONCILIATION.md` (Hashing visible but no exam; 8 inactive/hidden). They are never seeded as eligible.
