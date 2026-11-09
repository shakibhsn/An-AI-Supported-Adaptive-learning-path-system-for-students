# Question bank: human-review flags (DRAFTS)

Generated 2026-11-09 by `backend/content-drafts/final-test/reviewScan.cjs`. Read-only: this flags items for a human reviewer. It verifies and publishes nothing.

Scanned 1140 draft questions in 57 topics.

| Flag | Count | What the reviewer should do |
|---|---|---|
| Near-duplicate stems (same course, trigram similarity >= 0.45) | 0 | Keep one, or make sure they test different things |
| Possibly ambiguous wording (no explicit task word or vague phrase) | 7 | Make the task explicit |
| Estimated time outside 1.0-2.4 min per mark | 0 | Confirm the time |
| 10-mark problem with a short model answer (< 220 chars) | 8 | Expand the answer or the rubric |
| Subtopic not confirmed by the course outline | 209 | Decide IN or OUT of outline before publishing |

## Near-duplicates

None found.

## Possibly ambiguous

- DBMS > Concurrency Control #10 (Deadlock Handling, 5m): "Some DBMSs use lock timeouts instead of building wait-for graphs. Give one advantage and two disadvantages of ..."
- DSA > Graphs #4 (Shortest Path, 10m): "Directed weighted graph: S->A (4), S->B (1), B->A (2), A->C (1), B->C (5), C->D (3), B->D (8). (a) Run Dijkstr..."
- OOP > Abstract Classes #4 (Abstract Class vs Interface, 10m): "Vehicles share a speed field and an accelerate(int d) method; some vehicles can also fly (takeOff(), land()) a..."
- OOP > Abstract Classes #15 (Abstract Class vs Interface, 5m): "interface MathOps { static int square(int x) { return x * x; } default int cube(int x) { return x * x * x; } }..."
- OOP > Inheritance #2 (Method Overriding, 5m): "class Animal { Animal reproduce() { return new Animal(); } void eat(String food) { } static void info() { } } ..."
- OS > File Systems #8 (Directory Structures, 10m): "In a Unix file system: create file A (with some content); ln A B; ln -s A C; then rm A. (a) Give the link coun..."
- OS > Synchronization #10 (Semaphores, 5m): "A counting semaphore (implementation that lets the value go negative to count waiters) starts at 5. Then wait ..."

## Time outliers

None found.

## Short model answers on 10-mark problems

- CA > Cache Memory #2 (Cache Performance (Hit/Miss), 10m)
- CA > Computer Organization Fundamentals #9 (Instruction Cycle, 10m)
- CA > Memory Hierarchy #2 (Memory Performance Metrics, 10m)
- DSA > Arrays #5 (Traversal, 10m)
- DSA > Stacks #4 (Tower of Hanoi, 10m)
- OS > CPU Scheduling #3 (Round Robin, 10m)
- OS > Synchronization #6 (Semaphores, 10m)
- SPL > Data Types #15 (Signed/Unsigned Modifiers, 10m)

## Outline-unconfirmed subtopics (count by course)

- CA: 40 questions
- DBMS: 28 questions
- DSA: 44 questions
- OOP: 16 questions
- OS: 48 questions
- SPL: 33 questions
