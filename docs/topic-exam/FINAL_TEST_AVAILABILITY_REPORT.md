# Final Test availability report

Generated 2026-11-12 by `backend/scripts/finalTestAvailabilityAudit.ts`. **Read-only** (a READ ONLY transaction): nothing was imported, verified, published or changed.

Database: `studyguard`. Latest migration: `20261114090000_testing_topic_final`. `FINAL_TEST_SOURCE`: (unset: default "bank"). Question-bank tables present: yes.

## Summary

| What | Count |
|---|---|
| Topics | 57 |
| **Topics a student can take the Final Test for today (5 theory + 5 problem-solving published and eligible)** | **0** |
| Topics with any published eligible question | 0 |
| Published eligible theory questions | 0 |
| Published eligible problem-solving questions | 0 |
| Draft questions written on disk (not in the database) | 1140 (285 theory, 855 problem-solving) |

**What "available" means here.** A question is available to students only if it is ACTIVE, the current published version of its question, VERIFIED, PUBLISHED, marked IN_OUTLINE, and a written type. That is exactly the predicate the Final Test engine uses (`FINAL_TEST_SOURCE=bank`, no fallback to the 2,134 practice questions). The Student Portal shows the Final Test with "not enough eligible questions" until a topic has some; the pilot rule is a full **5 theory + 5 problem-solving** set published together.

> **Result: no topic has a published Final Test question, so no student can take any Final Test in this database today.** The draft questions exist only as files on disk.

## By course and topic

DB = rows in this database. Draft files = questions written on disk, **not imported, not verified, AI-drafted**. Flags come from the draft review scan: outline-unconfirmed (the subtopic is not confirmed by the course outline), ambiguous (wording), thin (short 10-mark model answer).

| Course | Topic | Published theory | Published problem-solving | DB draft / unpublished | DB unverified | DB rejected | DB outside or unknown outline | Draft files: theory / problem-solving | Draft flags: outline / ambiguous / thin | Student Portal | Blocker |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CA | Cache Memory | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 9 / 0 / 1 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| CA | Computer Organization Fundamentals | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 5 / 0 / 1 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| CA | CPU Organization | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 6 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| CA | Digital Logic and Boolean Concepts | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| CA | I/O Organization | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| CA | Instruction Set Architecture | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 6 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| CA | Memory Hierarchy | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 1 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| CA | Number Systems and Data Representation | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 5 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| CA | Performance and Parallelism | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 4 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| CA | Pipelining | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | Concurrency Control | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 20 / 1 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| DBMS | Database Fundamentals | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | ER Model | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 4 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| DBMS | Functional Dependencies | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | Indexing | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 4 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| DBMS | Normalization | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | Relational Algebra | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | Relational Model | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | SQL | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DBMS | Transactions | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DSA | Arrays | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 1 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DSA | Graphs | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 5 / 1 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| DSA | Hashing | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DSA | Linked Lists | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 2 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DSA | Queues | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 5 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| DSA | Recursion | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DSA | Stacks | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 1 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| DSA | Trees | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 5 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OOP | Abstract Classes | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 2 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OOP | Access Modifiers | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 8 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OOP | Constructors | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OOP | Encapsulation | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OOP | Exception Handling | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OOP | Inheritance | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 1 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OOP | Interfaces | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 4 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OOP | Overloading | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OOP | Polymorphism | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 4 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OOP | Static Members | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OS | CPU Scheduling | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 1 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OS | Deadlocks | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OS | File Systems | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 1 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OS | Memory Management | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| OS | OS Fundamentals | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 15 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OS | Processes | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 9 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OS | Synchronization | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 9 / 1 / 1 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OS | Threads | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 9 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| OS | Virtual Memory | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 6 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| SPL | Arrays & Pointers | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| SPL | Call Stack | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| SPL | Data Types | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 11 / 0 / 1 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| SPL | Deallocation | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| SPL | Dereferencing | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 9 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| SPL | Dynamic Memory | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| SPL | Pointers | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 4 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |
| SPL | Storage Classes | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| SPL | Strings | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 0 / 0 / 0 | NOT AVAILABLE | Import as DRAFT, human review, publish |
| SPL | Structures | 0 | 0 | 0 | 0 | 0 | 0 | 5 / 15 | 9 / 0 / 0 | NOT AVAILABLE | As band A, plus resolve flagged theory questions |

## By course

| Course | Topics | Ready for students | Published theory | Published problem-solving |
|---|---|---|---|---|
| CA | 10 | 0 | 0 | 0 |
| DBMS | 10 | 0 | 0 | 0 |
| DSA | 8 | 0 | 0 | 0 |
| OOP | 10 | 0 | 0 | 0 |
| OS | 9 | 0 | 0 | 0 |
| SPL | 10 | 0 | 0 | 0 |

## What it takes to publish (nothing below was done)

1. **Approval to import** the draft questions into the database as DRAFT (they are not there today).
2. **A human reviewer** who is not the author checks each question (stem, outline, solution, rubric, difficulty), including the outline-unconfirmed ones. See `QUESTION_REVIEW_WORKFLOW.md`.
3. **A way to verify in the app:** a second account, or the audited verifier exception. The author can never verify their own question; neither a second account nor the exception exists or was enabled.
4. **Explicit publication** of each topic's complete 5 + 5 set.
