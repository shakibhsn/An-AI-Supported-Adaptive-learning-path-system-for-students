# Final Test question import: dry-run report

Generated 2026-11-10 by `backend/scripts/importFinalTestDrafts.ts` against `studyguard`, inside a **READ ONLY transaction**. **Nothing was imported, verified or published.**

It predicts, question by question, what a real import would do. It uses the same validation and the same per-course duplicate fingerprint as the question bank's own `createQuestion`, checks the course and topic references against the database, and compares each draft with the practice questions of its topic.

## Summary

| Item | Count |
|---|---|
| Drafts in the package | 1140 |
| **Could be imported as DRAFT** | **1138** |
| Rejected: invalid (fails the question bank's validation) | 0 |
| Rejected: missing required fields (incl. a model answer for the grader) | 0 |
| Rejected: unknown course / unknown topic | 0 / 0 |
| Duplicates: already in the bank / repeated in the package / identical to a practice question | 0 / 0 / 2 |
| Close to a practice question (similarity >= 0.6; check for answer leakage) | 1 |
| Outline decision pending (topic or subtopic) | 237 |
| Carry a quality flag (outline, wording, short answer) | 249 |
| **Require human review after import** | **1138** (every importable draft) |

**How an import would land:** every question UNVERIFIED, DRAFT (not published), outline UNKNOWN, with its model answer stored as an UNVERIFIED solution, audited as `QUESTION_CREATE`, authored by the importing account (which can then never verify it). **Students see none of it** until a different reviewer verifies it, marks it IN_OUTLINE and someone publishes it. Practice questions, assessment questions, historical attempts and course / topic rows are not touched; the import only inserts new question rows.

## By topic

| Course | Topic | Importable theory | Importable problem-solving | Not importable | Outline decision pending | Close to practice |
|---|---|---:|---:|---:|---:|---:|
| CA | Cache Memory | 5 | 15 | 0 | 9 | 0 |
| CA | Computer Organization Fundamentals | 5 | 15 | 0 | 5 | 0 |
| CA | CPU Organization | 5 | 15 | 0 | 6 | 0 |
| CA | Digital Logic and Boolean Concepts | 5 | 15 | 0 | 20 | 0 |
| CA | I/O Organization | 5 | 15 | 0 | 20 | 0 |
| CA | Instruction Set Architecture | 5 | 15 | 0 | 6 | 0 |
| CA | Memory Hierarchy | 5 | 15 | 0 | 0 | 0 |
| CA | Number Systems and Data Representation | 5 | 15 | 0 | 5 | 0 |
| CA | Performance and Parallelism | 5 | 15 | 0 | 4 | 0 |
| CA | Pipelining | 5 | 15 | 0 | 0 | 0 |
| DBMS | Concurrency Control | 5 | 15 | 0 | 20 | 0 |
| DBMS | Database Fundamentals | 5 | 15 | 0 | 0 | 0 |
| DBMS | ER Model | 5 | 15 | 0 | 4 | 0 |
| DBMS | Functional Dependencies | 5 | 15 | 0 | 0 | 0 |
| DBMS | Indexing | 5 | 15 | 0 | 4 | 0 |
| DBMS | Normalization | 5 | 15 | 0 | 0 | 0 |
| DBMS | Relational Algebra | 5 | 15 | 0 | 0 | 0 |
| DBMS | Relational Model | 5 | 15 | 0 | 0 | 0 |
| DBMS | SQL | 5 | 15 | 0 | 0 | 0 |
| DBMS | Transactions | 5 | 15 | 0 | 0 | 0 |
| DSA | Arrays | 5 | 15 | 0 | 0 | 0 |
| DSA | Graphs | 5 | 15 | 0 | 5 | 0 |
| DSA | Hashing | 5 | 15 | 0 | 20 | 0 |
| DSA | Linked Lists | 5 | 15 | 0 | 2 | 0 |
| DSA | Queues | 5 | 15 | 0 | 5 | 0 |
| DSA | Recursion | 5 | 15 | 0 | 0 | 0 |
| DSA | Stacks | 5 | 15 | 0 | 0 | 0 |
| DSA | Trees | 5 | 15 | 0 | 5 | 0 |
| OOP | Abstract Classes | 5 | 15 | 0 | 0 | 0 |
| OOP | Access Modifiers | 5 | 15 | 0 | 8 | 0 |
| OOP | Constructors | 5 | 15 | 0 | 0 | 0 |
| OOP | Encapsulation | 5 | 15 | 0 | 0 | 0 |
| OOP | Exception Handling | 5 | 15 | 0 | 0 | 0 |
| OOP | Inheritance | 5 | 15 | 0 | 0 | 0 |
| OOP | Interfaces | 5 | 15 | 0 | 4 | 0 |
| OOP | Overloading | 5 | 15 | 0 | 0 | 0 |
| OOP | Polymorphism | 5 | 15 | 0 | 4 | 0 |
| OOP | Static Members | 5 | 15 | 0 | 0 | 1 |
| OS | CPU Scheduling | 5 | 15 | 0 | 0 | 0 |
| OS | Deadlocks | 5 | 15 | 0 | 0 | 0 |
| OS | File Systems | 5 | 15 | 0 | 0 | 0 |
| OS | Memory Management | 4 | 15 | 1 | 0 | 0 |
| OS | OS Fundamentals | 5 | 15 | 0 | 15 | 0 |
| OS | Processes | 4 | 15 | 1 | 9 | 0 |
| OS | Synchronization | 5 | 15 | 0 | 9 | 0 |
| OS | Threads | 5 | 15 | 0 | 9 | 0 |
| OS | Virtual Memory | 5 | 15 | 0 | 6 | 0 |
| SPL | Arrays & Pointers | 5 | 15 | 0 | 0 | 0 |
| SPL | Call Stack | 5 | 15 | 0 | 0 | 0 |
| SPL | Data Types | 5 | 15 | 0 | 11 | 0 |
| SPL | Deallocation | 5 | 15 | 0 | 0 | 0 |
| SPL | Dereferencing | 5 | 15 | 0 | 9 | 0 |
| SPL | Dynamic Memory | 5 | 15 | 0 | 0 | 0 |
| SPL | Pointers | 5 | 15 | 0 | 4 | 0 |
| SPL | Storage Classes | 5 | 15 | 0 | 0 | 0 |
| SPL | Strings | 5 | 15 | 0 | 0 | 0 |
| SPL | Structures | 5 | 15 | 0 | 9 | 0 |

## Not importable

| Question | Status | Why |
|---|---|---|
| OS-memory-management-16 | DUPLICATE_OF_PRACTICE | identical to a practice question of this topic (students may already know the answer) |
| OS-processes-18 | DUPLICATE_OF_PRACTICE | identical to a practice question of this topic (students may already know the answer) |

## Close to a practice question

| Question | Similarity | Note |
|---|---|---|
| OOP-static-members-16 | 0.63 | reviewer: make sure it does not reveal a practice answer |

## The controlled import (NOT run; each step needs your approval)

1. Take a fresh backup and restore-check (`BACKUP_AND_RECOVERY_READINESS.md`).
2. Import a small, decided set first, for example the clean questions of one Group A topic:

```bash
cd backend
npx tsx scripts/importFinalTestDrafts.ts --apply --confirm-db=studyguard --approved-for-db=studyguard --author-email=<the existing Developer's email> --topics="DBMS:Normalization" --only-clean
```

3. Re-run the dry run: the imported questions now show as `DUPLICATE_IN_BANK` (proving idempotence), and the availability audit still shows 0 eligible (they are drafts).
4. A **different** reviewer verifies, sets the outline (IN with the week) and verifies the solution; then someone publishes the complete 5 + 5 set of the topic.
5. Repeat per topic or group.

**Rollback of an import** (nothing is published, so no student sees anything): archive the imported questions in the Developer console (they stay in the history), or restore the backup taken in step 1 into a scratch database and compare. The import never deletes or changes an existing row.
