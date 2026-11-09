# Topic Final Test - question coverage plan (all 57 topics)

**Status: PLAN ONLY.** Nothing here is created, imported, verified or published. Every question written from this plan is entered through the Developer Question Bank as an **UNVERIFIED DRAFT**, verified by a *different* reviewer with the checklist, marked in the outline, and published only by an explicit click. `FINAL_TEST_SOURCE=bank`; no fallback to the 2,113 practice questions.

## Per-topic quota (every topic)

| Item | Count | Marks each | Estimated minutes each | Complexity (derived from minutes) | Difficulty |
|---|---|---|---|---|---|
| Problem solving - moderate | 9 | 5 | 9 (8-10) | Moderate | Medium |
| Problem solving - complex | 6 | 10 | 18 (15-20) | Complex | Hard |
| Short theory | 5 | 2 | 3 (3-4) | Standard | Medium |

Total per topic: 20 questions, 120 marks, about 216 estimated minutes of question material (a Final Test serves a subset; with the default 5 problem-solving + 5 theory the test is about 60-80 minutes).

**Complexity** is derived from each question's estimated minutes (no database column): under 5 min = Standard, 5-12 = Moderate, 12+ = Complex, configurable with `FINAL_TEST_COMPLEXITY_MINUTES`. Estimated minutes stay editable per question (a new version once published).

## Question kinds per course (15 problem-solving slots)

- **CA**: 7 x Numerical calculation (math); 4 x Circuit / datapath / pipeline trace; 4 x Design and justification
- **OS**: 7 x Algorithm simulation with numeric metrics (math); 4 x Code / pseudocode tracing; 4 x Design and analysis
- **DBMS**: 6 x Formal derivation (closure, keys, normal forms, algebra, index/hash calculations) (math); 5 x Query writing (SQL / relational algebra, written - not executed); 4 x Design and analysis
- **DSA**: 4 x Complexity and address / recurrence calculation (math); 5 x Algorithm tracing; 6 x Algorithm design in pseudocode (written - not executed)
- **OOP**: 6 x Code tracing / output analysis (shown, not executed); 5 x Class design in code (written - not executed); 4 x Debugging and analysis
- **SPL**: 6 x Code tracing / output and memory diagrams (shown, not executed); 4 x Debugging and analysis; 3 x Function writing in C (written - not executed); 2 x Numeric reasoning: sizes, ranges, addresses (math)

Code appears only as text to read (code tracing, output analysis, debugging, algorithm design, pseudocode, writing a function on paper). **No code is executed**; code execution stays disabled. Put code between lines of three backticks (```) so it shows as a code block.

## Writing standard (applies to every question)

- University level, moderately challenging to complex; no recall-only problem-solving items; no two questions testing the same fact with different numbers (the reviewer checks "no duplicate").
- Each question has: statement, subtopic, type, difficulty, marks, estimated minutes, a **model answer**, a **worked solution** (every number checked - for math items the final value and the intermediate values), and a **marking rubric** whose criteria add up exactly to the marks.
- Rubrics give partial credit by criterion (method / setup, correct intermediate working, final answer, justification). Never "exact wording only"; accept equivalent correct methods and notations.
- 5-mark items: 3-4 criteria (for example method 2, working 2, answer 1). 10-mark items: 5-6 criteria. 2-mark theory: 2 criteria of 1 mark.
- Subtopics marked *outline (no questions yet)* come from the course outline and currently have no practice questions; they are placed first in the complex rotation so they are covered. Subtopics marked *outline-unconfirmed* exist in the practice bank but the outline does not name them - the reviewer decides IN or OUT of outline before publishing.

## Topic-by-topic plan

### CA

#### Cache Memory (Weeks 20-21)

Outline: Wk20: Basics of Cache / Wk21: Cache Miss, Cache performance

Quantitative focus: hit ratio, AMAT, miss penalty, direct-mapped / set-associative address split (tag, index, offset), number of tag bits.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Cache Mapping Techniques | existing practice subtopic | 4 (3 / 1) | 2 |
| Write Policies *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| Cache Performance (Hit/Miss) | existing practice subtopic | 4 (3 / 1) | 1 |
| Cache Replacement Policies *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Cache Mapping Techniques - Numerical calculation - 5m/9min; #2 Write Policies - Circuit / datapath / pipeline trace - 10m/18min; #3 Cache Performance (Hit/Miss) - Design and justification - 5m/9min; #4 Cache Replacement Policies - Numerical calculation - 10m/18min; #5 Cache Mapping Techniques - Circuit / datapath / pipeline trace - 5m/9min; #6 Write Policies - Design and justification - 5m/9min; #7 Cache Performance (Hit/Miss) - Numerical calculation - 10m/18min; #8 Cache Replacement Policies - Circuit / datapath / pipeline trace - 5m/9min; #9 Cache Mapping Techniques - Design and justification - 10m/18min; #10 Write Policies - Numerical calculation - 5m/9min; #11 Cache Performance (Hit/Miss) - Circuit / datapath / pipeline trace - 5m/9min; #12 Cache Replacement Policies - Design and justification - 10m/18min; #13 Cache Mapping Techniques - Numerical calculation - 5m/9min; #14 Write Policies - Numerical calculation - 10m/18min; #15 Cache Performance (Hit/Miss) - Numerical calculation - 5m/9min.

#### Computer Organization Fundamentals (Weeks 1-2)

Outline: Wk1: Introduction to Computer Architecture / Wk2: Components of Computer, Performance of Processor

Quantitative focus: CPU time = IC x CPI x clock period, comparing two processors, MIPS.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Instruction Cycle | existing practice subtopic | 4 (3 / 1) | 2 |
| Von Neumann Architecture *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| System Buses | existing practice subtopic | 4 (3 / 1) | 1 |
| Computer Organization vs Architecture | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Instruction Cycle - Numerical calculation - 5m/9min; #2 Von Neumann Architecture - Circuit / datapath / pipeline trace - 10m/18min; #3 System Buses - Design and justification - 5m/9min; #4 Computer Organization vs Architecture - Numerical calculation - 10m/18min; #5 Instruction Cycle - Circuit / datapath / pipeline trace - 5m/9min; #6 Von Neumann Architecture - Design and justification - 5m/9min; #7 System Buses - Numerical calculation - 10m/18min; #8 Computer Organization vs Architecture - Circuit / datapath / pipeline trace - 5m/9min; #9 Instruction Cycle - Design and justification - 10m/18min; #10 Von Neumann Architecture - Numerical calculation - 5m/9min; #11 System Buses - Circuit / datapath / pipeline trace - 5m/9min; #12 Computer Organization vs Architecture - Design and justification - 10m/18min; #13 Instruction Cycle - Numerical calculation - 5m/9min; #14 Von Neumann Architecture - Numerical calculation - 10m/18min; #15 System Buses - Numerical calculation - 5m/9min.

#### CPU Organization (Weeks 14-15)

Outline: Wk14: Logic Design Convention, Building a Datapath / Wk15: Simple Non-Pipelined Implementation of MIPS Datapath

Quantitative focus: datapath cycle time from component delays, control signal values for given instructions.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Control Unit *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Register Organization | existing practice subtopic | 4 (2 / 2) | 1 |
| Datapath | existing practice subtopic | 4 (3 / 1) | 1 |
| ALU | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Control Unit - Numerical calculation - 5m/9min; #2 Register Organization - Circuit / datapath / pipeline trace - 10m/18min; #3 Datapath - Design and justification - 5m/9min; #4 ALU - Numerical calculation - 10m/18min; #5 Control Unit - Circuit / datapath / pipeline trace - 5m/9min; #6 Register Organization - Design and justification - 5m/9min; #7 Datapath - Numerical calculation - 10m/18min; #8 ALU - Circuit / datapath / pipeline trace - 5m/9min; #9 Control Unit - Design and justification - 10m/18min; #10 Register Organization - Numerical calculation - 5m/9min; #11 Datapath - Circuit / datapath / pipeline trace - 5m/9min; #12 ALU - Design and justification - 10m/18min; #13 Control Unit - Numerical calculation - 5m/9min; #14 Register Organization - Numerical calculation - 10m/18min; #15 Datapath - Numerical calculation - 5m/9min.

#### Digital Logic and Boolean Concepts (Extension)

Outline: Not in the weekly outline or UGC paragraph; Wk14 names only "Logic Design Convention".

Quantitative focus: Boolean simplification, K-map minimisation (3-4 variables), truth tables, gate counts.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Boolean Algebra | existing practice subtopic | 4 (3 / 1) | 2 |
| Combinational Circuits | existing practice subtopic | 4 (2 / 2) | 1 |
| Logic Gates | existing practice subtopic | 4 (3 / 1) | 1 |
| Karnaugh Maps | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Boolean Algebra - Numerical calculation - 5m/9min; #2 Combinational Circuits - Circuit / datapath / pipeline trace - 10m/18min; #3 Logic Gates - Design and justification - 5m/9min; #4 Karnaugh Maps - Numerical calculation - 10m/18min; #5 Boolean Algebra - Circuit / datapath / pipeline trace - 5m/9min; #6 Combinational Circuits - Design and justification - 5m/9min; #7 Logic Gates - Numerical calculation - 10m/18min; #8 Karnaugh Maps - Circuit / datapath / pipeline trace - 5m/9min; #9 Boolean Algebra - Design and justification - 10m/18min; #10 Combinational Circuits - Numerical calculation - 5m/9min; #11 Logic Gates - Circuit / datapath / pipeline trace - 5m/9min; #12 Karnaugh Maps - Design and justification - 10m/18min; #13 Boolean Algebra - Numerical calculation - 5m/9min; #14 Combinational Circuits - Numerical calculation - 10m/18min; #15 Logic Gates - Numerical calculation - 5m/9min.

#### I/O Organization (Optional (UGC only))

Outline: UGC Course Contents: "I/O systems, channels, interrupts, DMA". Not in the weekly outline.

Quantitative focus: polling vs interrupt vs DMA CPU-time fractions, transfer rates, interrupt overhead.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Interrupts | existing practice subtopic | 4 (3 / 1) | 2 |
| DMA | existing practice subtopic | 4 (2 / 2) | 1 |
| I/O Techniques | existing practice subtopic | 4 (3 / 1) | 1 |
| Bus Arbitration | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Interrupts - Numerical calculation - 5m/9min; #2 DMA - Circuit / datapath / pipeline trace - 10m/18min; #3 I/O Techniques - Design and justification - 5m/9min; #4 Bus Arbitration - Numerical calculation - 10m/18min; #5 Interrupts - Circuit / datapath / pipeline trace - 5m/9min; #6 DMA - Design and justification - 5m/9min; #7 I/O Techniques - Numerical calculation - 10m/18min; #8 Bus Arbitration - Circuit / datapath / pipeline trace - 5m/9min; #9 Interrupts - Design and justification - 10m/18min; #10 DMA - Numerical calculation - 5m/9min; #11 I/O Techniques - Circuit / datapath / pipeline trace - 5m/9min; #12 Bus Arbitration - Design and justification - 10m/18min; #13 Interrupts - Numerical calculation - 5m/9min; #14 DMA - Numerical calculation - 10m/18min; #15 I/O Techniques - Numerical calculation - 5m/9min.

#### Instruction Set Architecture (Weeks 4-8)

Outline: Wk4: Introduction to ISA, Operations of Computer, Operands of Computer / Wk5: Signed & Unsigned number, Representing Instructions / Wk6: Logical Operations, Branching Instructions / Wk7: Procedures / Wk8: Translating a Program, Fallacies and pitfalls

Quantitative focus: MIPS instruction encoding (R/I/J fields to binary/hex), branch target addresses, procedure stack usage.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Addressing Modes *(outline-unconfirmed)* | existing practice subtopic | 2 (1 / 1) | 1 |
| Instruction Formats | existing practice subtopic | 2 (1 / 1) | 1 |
| RISC vs CISC *(outline-unconfirmed)* | existing practice subtopic | 2 (2 / 0) | 1 |
| Instruction Types | existing practice subtopic | 2 (0 / 2) | 1 |
| MIPS instruction set | outline (no questions yet) | 3 (3 / 0) | 1 |
| Procedures | outline (no questions yet) | 2 (0 / 2) | 0 |
| Translating a program | outline (no questions yet) | 2 (2 / 0) | 0 |

Slots: #1 MIPS instruction set - Numerical calculation - 5m/9min; #2 Procedures - Circuit / datapath / pipeline trace - 10m/18min; #3 Translating a program - Design and justification - 5m/9min; #4 Addressing Modes - Numerical calculation - 10m/18min; #5 Instruction Formats - Circuit / datapath / pipeline trace - 5m/9min; #6 RISC vs CISC - Design and justification - 5m/9min; #7 Instruction Types - Numerical calculation - 10m/18min; #8 MIPS instruction set - Circuit / datapath / pipeline trace - 5m/9min; #9 Procedures - Design and justification - 10m/18min; #10 Translating a program - Numerical calculation - 5m/9min; #11 Addressing Modes - Circuit / datapath / pipeline trace - 5m/9min; #12 Instruction Formats - Design and justification - 10m/18min; #13 RISC vs CISC - Numerical calculation - 5m/9min; #14 Instruction Types - Numerical calculation - 10m/18min; #15 MIPS instruction set - Numerical calculation - 5m/9min.

#### Memory Hierarchy (Week 20)

Outline: Wk20: Introduction to Memory Hierarchy, Basics of Cache

Quantitative focus: effective access time across levels, cost per bit, locality-based miss estimates.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Memory Hierarchy Levels | existing practice subtopic | 4 (3 / 1) | 2 |
| Memory Performance Metrics | existing practice subtopic | 4 (2 / 2) | 1 |
| Locality of Reference | existing practice subtopic | 4 (3 / 1) | 1 |
| Primary vs Secondary Memory | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Memory Hierarchy Levels - Numerical calculation - 5m/9min; #2 Memory Performance Metrics - Circuit / datapath / pipeline trace - 10m/18min; #3 Locality of Reference - Design and justification - 5m/9min; #4 Primary vs Secondary Memory - Numerical calculation - 10m/18min; #5 Memory Hierarchy Levels - Circuit / datapath / pipeline trace - 5m/9min; #6 Memory Performance Metrics - Design and justification - 5m/9min; #7 Locality of Reference - Numerical calculation - 10m/18min; #8 Primary vs Secondary Memory - Circuit / datapath / pipeline trace - 5m/9min; #9 Memory Hierarchy Levels - Design and justification - 10m/18min; #10 Memory Performance Metrics - Numerical calculation - 5m/9min; #11 Locality of Reference - Circuit / datapath / pipeline trace - 5m/9min; #12 Primary vs Secondary Memory - Design and justification - 10m/18min; #13 Memory Hierarchy Levels - Numerical calculation - 5m/9min; #14 Memory Performance Metrics - Numerical calculation - 10m/18min; #15 Locality of Reference - Numerical calculation - 5m/9min.

#### Number Systems and Data Representation (Weeks 5 and 13)

Outline: Wk5: Signed & Unsigned number / Wk13: Floating Point

Quantitative focus: base conversion, two's complement arithmetic and overflow, IEEE 754 single-precision encode/decode.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| IEEE 754 Floating Point | existing practice subtopic | 4 (3 / 1) | 2 |
| Base Conversion *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| Binary Arithmetic | existing practice subtopic | 4 (3 / 1) | 1 |
| Signed Number Representation | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 IEEE 754 Floating Point - Numerical calculation - 5m/9min; #2 Base Conversion - Circuit / datapath / pipeline trace - 10m/18min; #3 Binary Arithmetic - Design and justification - 5m/9min; #4 Signed Number Representation - Numerical calculation - 10m/18min; #5 IEEE 754 Floating Point - Circuit / datapath / pipeline trace - 5m/9min; #6 Base Conversion - Design and justification - 5m/9min; #7 Binary Arithmetic - Numerical calculation - 10m/18min; #8 Signed Number Representation - Circuit / datapath / pipeline trace - 5m/9min; #9 IEEE 754 Floating Point - Design and justification - 10m/18min; #10 Base Conversion - Numerical calculation - 5m/9min; #11 Binary Arithmetic - Circuit / datapath / pipeline trace - 5m/9min; #12 Signed Number Representation - Design and justification - 10m/18min; #13 IEEE 754 Floating Point - Numerical calculation - 5m/9min; #14 Base Conversion - Numerical calculation - 10m/18min; #15 Binary Arithmetic - Numerical calculation - 5m/9min.

#### Performance and Parallelism (Weeks 2-3)

Outline: Wk2: Performance of Processor / Wk3: Power Wall, Multiprocessor, Pitfalls, Amdahl's Law

Quantitative focus: Amdahl's law speedup, CPI weighting, power and frequency scaling.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Performance Metrics | existing practice subtopic | 4 (3 / 1) | 2 |
| Amdahl's Law | existing practice subtopic | 4 (2 / 2) | 1 |
| Parallel Processing | existing practice subtopic | 4 (3 / 1) | 1 |
| Flynn's Taxonomy *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Performance Metrics - Numerical calculation - 5m/9min; #2 Amdahl's Law - Circuit / datapath / pipeline trace - 10m/18min; #3 Parallel Processing - Design and justification - 5m/9min; #4 Flynn's Taxonomy - Numerical calculation - 10m/18min; #5 Performance Metrics - Circuit / datapath / pipeline trace - 5m/9min; #6 Amdahl's Law - Design and justification - 5m/9min; #7 Parallel Processing - Numerical calculation - 10m/18min; #8 Flynn's Taxonomy - Circuit / datapath / pipeline trace - 5m/9min; #9 Performance Metrics - Design and justification - 10m/18min; #10 Amdahl's Law - Numerical calculation - 5m/9min; #11 Parallel Processing - Circuit / datapath / pipeline trace - 5m/9min; #12 Flynn's Taxonomy - Design and justification - 10m/18min; #13 Performance Metrics - Numerical calculation - 5m/9min; #14 Amdahl's Law - Numerical calculation - 10m/18min; #15 Parallel Processing - Numerical calculation - 5m/9min.

#### Pipelining (Weeks 16-19)

Outline: Wk16: Pipelining Overview / Wk17: Pipeline Hazards / Wk18: Pipelined Datapath & Control / Wk19: Forwarding vs Stalling, Branch Prediction

Quantitative focus: pipeline speedup, cycles for n instructions, stall counts with/without forwarding, branch penalty CPI.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Pipeline Hazards | existing practice subtopic | 4 (3 / 1) | 2 |
| Hazard Resolution | existing practice subtopic | 4 (2 / 2) | 1 |
| Branch Prediction | existing practice subtopic | 4 (3 / 1) | 1 |
| Pipeline Stages | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Pipeline Hazards - Numerical calculation - 5m/9min; #2 Hazard Resolution - Circuit / datapath / pipeline trace - 10m/18min; #3 Branch Prediction - Design and justification - 5m/9min; #4 Pipeline Stages - Numerical calculation - 10m/18min; #5 Pipeline Hazards - Circuit / datapath / pipeline trace - 5m/9min; #6 Hazard Resolution - Design and justification - 5m/9min; #7 Branch Prediction - Numerical calculation - 10m/18min; #8 Pipeline Stages - Circuit / datapath / pipeline trace - 5m/9min; #9 Pipeline Hazards - Design and justification - 10m/18min; #10 Hazard Resolution - Numerical calculation - 5m/9min; #11 Branch Prediction - Circuit / datapath / pipeline trace - 5m/9min; #12 Pipeline Stages - Design and justification - 10m/18min; #13 Pipeline Hazards - Numerical calculation - 5m/9min; #14 Hazard Resolution - Numerical calculation - 10m/18min; #15 Branch Prediction - Numerical calculation - 5m/9min.

### DBMS

#### Concurrency Control (Extension)

Outline: Weekly outline has only "Transaction: consistency and serializability" (Wk21). Locking, two-phase locking and timestamp ordering are not named.

Quantitative focus: conflict-serializability via precedence graphs, 2PL schedules, timestamp-ordering outcomes.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Locking Protocols *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Deadlock Handling *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| Two-Phase Locking *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 1 |
| Timestamp Ordering *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Locking Protocols - Formal derivation - 5m/9min; #2 Deadlock Handling - Query writing - 10m/18min; #3 Two-Phase Locking - Design and analysis - 5m/9min; #4 Timestamp Ordering - Formal derivation - 10m/18min; #5 Locking Protocols - Query writing - 5m/9min; #6 Deadlock Handling - Design and analysis - 5m/9min; #7 Two-Phase Locking - Formal derivation - 10m/18min; #8 Timestamp Ordering - Query writing - 5m/9min; #9 Locking Protocols - Design and analysis - 10m/18min; #10 Deadlock Handling - Formal derivation - 5m/9min; #11 Two-Phase Locking - Query writing - 5m/9min; #12 Timestamp Ordering - Design and analysis - 10m/18min; #13 Locking Protocols - Formal derivation - 5m/9min; #14 Deadlock Handling - Query writing - 10m/18min; #15 Two-Phase Locking - Formal derivation - 5m/9min.

#### Database Fundamentals (Weeks 1 and 5)

Outline: Wk1: Introduction to database, relational database, necessity of database management systems. Different data models and administration of database. / Wk5: Introduction to schema models, definition and manipulation language

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Three-Schema Architecture | existing practice subtopic | 3 (2 / 1) | 1 |
| DBMS vs File System | existing practice subtopic | 2 (1 / 1) | 1 |
| Database Languages | existing practice subtopic | 2 (2 / 0) | 1 |
| Data Models & Users | existing practice subtopic | 2 (1 / 1) | 1 |
| Schema models | outline (no questions yet) | 3 (2 / 1) | 1 |
| Data definition and manipulation languages | outline (no questions yet) | 3 (1 / 2) | 0 |

Slots: #1 Schema models - Formal derivation - 5m/9min; #2 Data definition and manipulation languages - Query writing - 10m/18min; #3 Three-Schema Architecture - Design and analysis - 5m/9min; #4 DBMS vs File System - Formal derivation - 10m/18min; #5 Database Languages - Query writing - 5m/9min; #6 Data Models & Users - Design and analysis - 5m/9min; #7 Schema models - Formal derivation - 10m/18min; #8 Data definition and manipulation languages - Query writing - 5m/9min; #9 Three-Schema Architecture - Design and analysis - 10m/18min; #10 DBMS vs File System - Formal derivation - 5m/9min; #11 Database Languages - Query writing - 5m/9min; #12 Data Models & Users - Design and analysis - 10m/18min; #13 Schema models - Formal derivation - 5m/9min; #14 Data definition and manipulation languages - Query writing - 10m/18min; #15 Three-Schema Architecture - Formal derivation - 5m/9min.

#### ER Model (Weeks 10-11)

Outline: Wk10: Entity relationship data model: attributes and constraints. / Wk11: Entity relationship data model: case study to design database.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Relationships and Cardinality | existing practice subtopic | 3 (0 / 3) | 1 |
| Generalization & Specialization *(outline-unconfirmed)* | existing practice subtopic | 3 (3 / 0) | 1 |
| Entities and Attributes | existing practice subtopic | 3 (0 / 3) | 1 |
| Keys in ER Model | existing practice subtopic | 3 (3 / 0) | 1 |
| Database design case study | outline (no questions yet) | 3 (3 / 0) | 1 |

Slots: #1 Database design case study - Formal derivation - 5m/9min; #2 Relationships and Cardinality - Query writing - 10m/18min; #3 Generalization & Specialization - Design and analysis - 5m/9min; #4 Entities and Attributes - Formal derivation - 10m/18min; #5 Keys in ER Model - Query writing - 5m/9min; #6 Database design case study - Design and analysis - 5m/9min; #7 Relationships and Cardinality - Formal derivation - 10m/18min; #8 Generalization & Specialization - Query writing - 5m/9min; #9 Entities and Attributes - Design and analysis - 10m/18min; #10 Keys in ER Model - Formal derivation - 5m/9min; #11 Database design case study - Query writing - 5m/9min; #12 Relationships and Cardinality - Design and analysis - 10m/18min; #13 Generalization & Specialization - Formal derivation - 5m/9min; #14 Entities and Attributes - Query writing - 10m/18min; #15 Keys in ER Model - Formal derivation - 5m/9min.

#### Functional Dependencies (Week 13)

Outline: Wk13: Database theories: functional dependencies, impact of functional dependencies.

Quantitative focus: attribute closure, candidate keys, minimal cover.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| FD Basics & Notation | existing practice subtopic | 5 (3 / 2) | 2 |
| Armstrong's Axioms & Closure | existing practice subtopic | 5 (3 / 2) | 2 |
| Keys from FDs | existing practice subtopic | 5 (3 / 2) | 1 |

Slots: #1 FD Basics & Notation - Formal derivation - 5m/9min; #2 Armstrong's Axioms & Closure - Query writing - 10m/18min; #3 Keys from FDs - Design and analysis - 5m/9min; #4 FD Basics & Notation - Formal derivation - 10m/18min; #5 Armstrong's Axioms & Closure - Query writing - 5m/9min; #6 Keys from FDs - Design and analysis - 5m/9min; #7 FD Basics & Notation - Formal derivation - 10m/18min; #8 Armstrong's Axioms & Closure - Query writing - 5m/9min; #9 Keys from FDs - Design and analysis - 10m/18min; #10 FD Basics & Notation - Formal derivation - 5m/9min; #11 Armstrong's Axioms & Closure - Query writing - 5m/9min; #12 Keys from FDs - Design and analysis - 10m/18min; #13 FD Basics & Notation - Formal derivation - 5m/9min; #14 Armstrong's Axioms & Closure - Query writing - 10m/18min; #15 Keys from FDs - Formal derivation - 5m/9min.

#### Indexing (Weeks 17-19)

Outline: Wk17: Indexing and Hashing: introduction, importance, types, applications / Wk18: Indexing: B+ tree structure, manipulation of B+ tree structure / Wk19: Hashing: Dynamic hash structure and its manipulation

Quantitative focus: B+ tree order from block / key / pointer sizes, height for N records, block accesses; static and extendible hashing.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Index Basics | existing practice subtopic | 3 (0 / 3) | 1 |
| B+ Tree Index | existing practice subtopic | 3 (3 / 0) | 1 |
| Hash Index | existing practice subtopic | 3 (0 / 3) | 1 |
| Multilevel Index *(outline-unconfirmed)* | existing practice subtopic | 3 (3 / 0) | 1 |
| Hashing (static and dynamic) | outline (no questions yet) | 3 (3 / 0) | 1 |

Slots: #1 Hashing (static and dynamic) - Formal derivation - 5m/9min; #2 Index Basics - Query writing - 10m/18min; #3 B+ Tree Index - Design and analysis - 5m/9min; #4 Hash Index - Formal derivation - 10m/18min; #5 Multilevel Index - Query writing - 5m/9min; #6 Hashing (static and dynamic) - Design and analysis - 5m/9min; #7 Index Basics - Formal derivation - 10m/18min; #8 B+ Tree Index - Query writing - 5m/9min; #9 Hash Index - Design and analysis - 10m/18min; #10 Multilevel Index - Formal derivation - 5m/9min; #11 Hashing (static and dynamic) - Query writing - 5m/9min; #12 Index Basics - Design and analysis - 10m/18min; #13 B+ Tree Index - Formal derivation - 5m/9min; #14 Hash Index - Query writing - 10m/18min; #15 Multilevel Index - Formal derivation - 5m/9min.

#### Normalization (Weeks 14-16)

Outline: Wk14: anomaly problems, normalization, different normal forms / Wk15: application of functional dependencies to normalize the database into different normal forms / Wk16: Application of Normalization in designing database on real life problems

Quantitative focus: highest normal form, lossless-join and dependency-preserving decomposition to 3NF / BCNF.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| 3NF | existing practice subtopic | 4 (3 / 1) | 2 |
| BCNF | existing practice subtopic | 4 (2 / 2) | 1 |
| 1NF | existing practice subtopic | 4 (3 / 1) | 1 |
| 2NF | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 3NF - Formal derivation - 5m/9min; #2 BCNF - Query writing - 10m/18min; #3 1NF - Design and analysis - 5m/9min; #4 2NF - Formal derivation - 10m/18min; #5 3NF - Query writing - 5m/9min; #6 BCNF - Design and analysis - 5m/9min; #7 1NF - Formal derivation - 10m/18min; #8 2NF - Query writing - 5m/9min; #9 3NF - Design and analysis - 10m/18min; #10 BCNF - Formal derivation - 5m/9min; #11 1NF - Query writing - 5m/9min; #12 2NF - Design and analysis - 10m/18min; #13 3NF - Formal derivation - 5m/9min; #14 BCNF - Query writing - 10m/18min; #15 1NF - Formal derivation - 5m/9min.

#### Relational Algebra (Weeks 2-3)

Outline: Wk2: Relational Algebra: Basic Operations / Wk3: Relational Algebra: complex Operations

Quantitative focus: evaluating expressions on small relations, result cardinality, equivalent rewrites.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Join Operations | existing practice subtopic | 5 (3 / 2) | 2 |
| Set Operators | existing practice subtopic | 5 (3 / 2) | 2 |
| Basic Operators | existing practice subtopic | 5 (3 / 2) | 1 |

Slots: #1 Join Operations - Formal derivation - 5m/9min; #2 Set Operators - Query writing - 10m/18min; #3 Basic Operators - Design and analysis - 5m/9min; #4 Join Operations - Formal derivation - 10m/18min; #5 Set Operators - Query writing - 5m/9min; #6 Basic Operators - Design and analysis - 5m/9min; #7 Join Operations - Formal derivation - 10m/18min; #8 Set Operators - Query writing - 5m/9min; #9 Basic Operators - Design and analysis - 10m/18min; #10 Join Operations - Formal derivation - 5m/9min; #11 Set Operators - Query writing - 5m/9min; #12 Basic Operators - Design and analysis - 10m/18min; #13 Join Operations - Formal derivation - 5m/9min; #14 Set Operators - Query writing - 10m/18min; #15 Basic Operators - Formal derivation - 5m/9min.

#### Relational Model (Week 6)

Outline: Wk6: Relational Database: constraints, attributes, manipulations.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Keys | existing practice subtopic | 5 (3 / 2) | 2 |
| Integrity Constraints | existing practice subtopic | 5 (3 / 2) | 2 |
| Relational Model Basics | existing practice subtopic | 5 (3 / 2) | 1 |

Slots: #1 Keys - Formal derivation - 5m/9min; #2 Integrity Constraints - Query writing - 10m/18min; #3 Relational Model Basics - Design and analysis - 5m/9min; #4 Keys - Formal derivation - 10m/18min; #5 Integrity Constraints - Query writing - 5m/9min; #6 Relational Model Basics - Design and analysis - 5m/9min; #7 Keys - Formal derivation - 10m/18min; #8 Integrity Constraints - Query writing - 5m/9min; #9 Relational Model Basics - Design and analysis - 10m/18min; #10 Keys - Formal derivation - 5m/9min; #11 Integrity Constraints - Query writing - 5m/9min; #12 Relational Model Basics - Design and analysis - 10m/18min; #13 Keys - Formal derivation - 5m/9min; #14 Integrity Constraints - Query writing - 10m/18min; #15 Relational Model Basics - Formal derivation - 5m/9min.

#### SQL (Weeks 7-9)

Outline: Wk7: Relational Database: simple query details / Wk8: Relational Database: complex query details / Wk9: Relational Database: View concepts

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| JOIN Operations | existing practice subtopic | 3 (2 / 1) | 1 |
| Subqueries | existing practice subtopic | 2 (1 / 1) | 1 |
| Aggregate Functions & GROUP BY | existing practice subtopic | 2 (2 / 0) | 1 |
| SELECT Queries | existing practice subtopic | 2 (1 / 1) | 1 |
| Views | outline (no questions yet) | 3 (2 / 1) | 1 |
| Data definition and manipulation statements | outline (no questions yet) | 3 (1 / 2) | 0 |

Slots: #1 Views - Formal derivation - 5m/9min; #2 Data definition and manipulation statements - Query writing - 10m/18min; #3 JOIN Operations - Design and analysis - 5m/9min; #4 Subqueries - Formal derivation - 10m/18min; #5 Aggregate Functions & GROUP BY - Query writing - 5m/9min; #6 SELECT Queries - Design and analysis - 5m/9min; #7 Views - Formal derivation - 10m/18min; #8 Data definition and manipulation statements - Query writing - 5m/9min; #9 JOIN Operations - Design and analysis - 10m/18min; #10 Subqueries - Formal derivation - 5m/9min; #11 Aggregate Functions & GROUP BY - Query writing - 5m/9min; #12 SELECT Queries - Design and analysis - 10m/18min; #13 Views - Formal derivation - 5m/9min; #14 Data definition and manipulation statements - Query writing - 10m/18min; #15 JOIN Operations - Formal derivation - 5m/9min.

#### Transactions (Weeks 20-22)

Outline: Wk20: Transaction: definition, characteristics, importance, states / Wk21: Transaction: consistency and serializability / Wk22: Transaction: atomicity and back up system.

Quantitative focus: schedule classification (recoverable, cascadeless, strict), log-based recovery outcomes.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| ACID Properties | existing practice subtopic | 4 (2 / 2) | 2 |
| Schedules & Recovery | existing practice subtopic | 4 (3 / 1) | 1 |
| Transaction States | existing practice subtopic | 3 (1 / 2) | 1 |
| Atomicity and backup | outline (no questions yet) | 4 (3 / 1) | 1 |

Slots: #1 Atomicity and backup - Formal derivation - 5m/9min; #2 ACID Properties - Query writing - 10m/18min; #3 Schedules & Recovery - Design and analysis - 5m/9min; #4 Transaction States - Formal derivation - 10m/18min; #5 Atomicity and backup - Query writing - 5m/9min; #6 ACID Properties - Design and analysis - 5m/9min; #7 Schedules & Recovery - Formal derivation - 10m/18min; #8 Transaction States - Query writing - 5m/9min; #9 Atomicity and backup - Design and analysis - 10m/18min; #10 ACID Properties - Formal derivation - 5m/9min; #11 Schedules & Recovery - Query writing - 5m/9min; #12 Transaction States - Design and analysis - 10m/18min; #13 Atomicity and backup - Formal derivation - 5m/9min; #14 ACID Properties - Query writing - 10m/18min; #15 Schedules & Recovery - Formal derivation - 5m/9min.

### DSA

#### Arrays (Week 5)

Outline: Wk5: Arrays: Memory Mapping, 1D Array, 2D Array (Row-major, Column-Major)

Quantitative focus: address calculation for 1-D and 2-D arrays (row- and column-major, any lower bounds), prefix sums, operation counts.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Traversal | existing practice subtopic | 2 (1 / 1) | 1 |
| Searching | existing practice subtopic | 2 (1 / 1) | 1 |
| Insertion *(outline-unconfirmed)* | existing practice subtopic | 2 (2 / 0) | 1 |
| Deletion *(outline-unconfirmed)* | existing practice subtopic | 2 (0 / 2) | 1 |
| Memory mapping | outline (no questions yet) | 3 (3 / 0) | 1 |
| 1-D arrays | outline (no questions yet) | 2 (0 / 2) | 0 |
| 2-D arrays (row-major, column-major) | outline (no questions yet) | 2 (2 / 0) | 0 |

Slots: #1 Memory mapping - Complexity and address / recurrence calculation - 5m/9min; #2 1-D arrays - Algorithm tracing - 10m/18min; #3 2-D arrays (row-major, column-major) - Algorithm design in pseudocode - 5m/9min; #4 Traversal - Complexity and address / recurrence calculation - 10m/18min; #5 Searching - Algorithm tracing - 5m/9min; #6 Insertion - Algorithm design in pseudocode - 5m/9min; #7 Deletion - Complexity and address / recurrence calculation - 10m/18min; #8 Memory mapping - Algorithm tracing - 5m/9min; #9 1-D arrays - Algorithm design in pseudocode - 10m/18min; #10 2-D arrays (row-major, column-major) - Complexity and address / recurrence calculation - 5m/9min; #11 Traversal - Algorithm tracing - 5m/9min; #12 Searching - Algorithm design in pseudocode - 10m/18min; #13 Insertion - Algorithm tracing - 5m/9min; #14 Deletion - Algorithm design in pseudocode - 10m/18min; #15 Memory mapping - Algorithm design in pseudocode - 5m/9min.

#### Graphs (Weeks 16-18)

Outline: Wk16: Introduction to Graphs, Properties of Graphs, Graph Representations: Adjacency Matrix and Adjacency List / Wk17: Graph Traversals: BFS and DFS using Adjacency Matrix and Adjacency Lists / Wk18: Applications of Graphs, Directed Acyclic Graph, Topological Sort

Quantitative focus: edge counts and degree sums, BFS/DFS orders, topological orders, shortest-path tables.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Representation | existing practice subtopic | 2 (2 / 0) | 1 |
| Shortest Path *(outline-unconfirmed)* | existing practice subtopic | 2 (1 / 1) | 1 |
| Connectivity *(outline-unconfirmed)* | existing practice subtopic | 2 (1 / 1) | 1 |
| Traversal (BFS/DFS) | existing practice subtopic | 1 (1 / 0) | 1 |
| Graph properties | outline (no questions yet) | 2 (1 / 1) | 1 |
| Directed acyclic graphs | outline (no questions yet) | 2 (1 / 1) | 0 |
| Topological sort | outline (no questions yet) | 2 (2 / 0) | 0 |
| Graph applications | outline (no questions yet) | 2 (0 / 2) | 0 |

Slots: #1 Graph properties - Complexity and address / recurrence calculation - 5m/9min; #2 Directed acyclic graphs - Algorithm tracing - 10m/18min; #3 Topological sort - Algorithm design in pseudocode - 5m/9min; #4 Graph applications - Complexity and address / recurrence calculation - 10m/18min; #5 Representation - Algorithm tracing - 5m/9min; #6 Shortest Path - Algorithm design in pseudocode - 5m/9min; #7 Connectivity - Complexity and address / recurrence calculation - 10m/18min; #8 Traversal (BFS/DFS) - Algorithm tracing - 5m/9min; #9 Graph properties - Algorithm design in pseudocode - 10m/18min; #10 Directed acyclic graphs - Complexity and address / recurrence calculation - 5m/9min; #11 Topological sort - Algorithm tracing - 5m/9min; #12 Graph applications - Algorithm design in pseudocode - 10m/18min; #13 Representation - Algorithm tracing - 5m/9min; #14 Shortest Path - Algorithm design in pseudocode - 10m/18min; #15 Connectivity - Algorithm design in pseudocode - 5m/9min.

#### Hashing (Extension (taught in DSA II, CSE 2217, Weeks 19-20))

Outline: Not in the DSA I weekly outline or its UGC contents paragraph. The supplied DSA II outline teaches hash tables in Weeks 19-20.

Quantitative focus: probe sequences (linear, quadratic, double hashing), load factor, expected probes.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Load Factor | existing practice subtopic | 4 (3 / 1) | 2 |
| Collision Handling | existing practice subtopic | 4 (2 / 2) | 1 |
| Applications | existing practice subtopic | 4 (3 / 1) | 1 |
| Hash Functions | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Load Factor - Complexity and address / recurrence calculation - 5m/9min; #2 Collision Handling - Algorithm tracing - 10m/18min; #3 Applications - Algorithm design in pseudocode - 5m/9min; #4 Hash Functions - Complexity and address / recurrence calculation - 10m/18min; #5 Load Factor - Algorithm tracing - 5m/9min; #6 Collision Handling - Algorithm design in pseudocode - 5m/9min; #7 Applications - Complexity and address / recurrence calculation - 10m/18min; #8 Hash Functions - Algorithm tracing - 5m/9min; #9 Load Factor - Algorithm design in pseudocode - 10m/18min; #10 Collision Handling - Complexity and address / recurrence calculation - 5m/9min; #11 Applications - Algorithm tracing - 5m/9min; #12 Hash Functions - Algorithm design in pseudocode - 10m/18min; #13 Load Factor - Algorithm tracing - 5m/9min; #14 Collision Handling - Algorithm design in pseudocode - 10m/18min; #15 Applications - Algorithm design in pseudocode - 5m/9min.

#### Linked Lists (Weeks 9-11)

Outline: Wk9: Linked List: Singly (Creation, Display, Insertion) / Wk10: Singly (Deletion), Doubly (Creation, Insertion) / Wk11: Doubly (Deletion), Circular (Creation, Display, Insertion, Deletion)

Quantitative focus: pointer-update counts and complexity of singly / doubly / circular operations.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Deletion | existing practice subtopic | 3 (2 / 1) | 1 |
| Insertion | existing practice subtopic | 2 (1 / 1) | 1 |
| Searching *(outline-unconfirmed)* | existing practice subtopic | 2 (2 / 0) | 1 |
| Traversal | existing practice subtopic | 2 (1 / 1) | 1 |
| Doubly linked lists | outline (no questions yet) | 3 (2 / 1) | 1 |
| Circular linked lists | outline (no questions yet) | 3 (1 / 2) | 0 |

Slots: #1 Doubly linked lists - Complexity and address / recurrence calculation - 5m/9min; #2 Circular linked lists - Algorithm tracing - 10m/18min; #3 Deletion - Algorithm design in pseudocode - 5m/9min; #4 Insertion - Complexity and address / recurrence calculation - 10m/18min; #5 Searching - Algorithm tracing - 5m/9min; #6 Traversal - Algorithm design in pseudocode - 5m/9min; #7 Doubly linked lists - Complexity and address / recurrence calculation - 10m/18min; #8 Circular linked lists - Algorithm tracing - 5m/9min; #9 Deletion - Algorithm design in pseudocode - 10m/18min; #10 Insertion - Complexity and address / recurrence calculation - 5m/9min; #11 Searching - Algorithm tracing - 5m/9min; #12 Traversal - Algorithm design in pseudocode - 10m/18min; #13 Doubly linked lists - Algorithm tracing - 5m/9min; #14 Circular linked lists - Algorithm design in pseudocode - 10m/18min; #15 Deletion - Algorithm design in pseudocode - 5m/9min.

#### Queues (Week 14)

Outline: Wk14: Queue: Implementation using Arrays and Linked Lists

Quantitative focus: circular-queue index arithmetic (front, rear, size mod capacity).

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Circular Queues *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Applications | existing practice subtopic | 4 (2 / 2) | 1 |
| Implementation | existing practice subtopic | 4 (3 / 1) | 1 |
| Enqueue/Dequeue Operations | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Circular Queues - Complexity and address / recurrence calculation - 5m/9min; #2 Applications - Algorithm tracing - 10m/18min; #3 Implementation - Algorithm design in pseudocode - 5m/9min; #4 Enqueue/Dequeue Operations - Complexity and address / recurrence calculation - 10m/18min; #5 Circular Queues - Algorithm tracing - 5m/9min; #6 Applications - Algorithm design in pseudocode - 5m/9min; #7 Implementation - Complexity and address / recurrence calculation - 10m/18min; #8 Enqueue/Dequeue Operations - Algorithm tracing - 5m/9min; #9 Circular Queues - Algorithm design in pseudocode - 10m/18min; #10 Applications - Complexity and address / recurrence calculation - 5m/9min; #11 Implementation - Algorithm tracing - 5m/9min; #12 Enqueue/Dequeue Operations - Algorithm design in pseudocode - 10m/18min; #13 Circular Queues - Algorithm tracing - 5m/9min; #14 Applications - Algorithm design in pseudocode - 10m/18min; #15 Implementation - Algorithm design in pseudocode - 5m/9min.

#### Recursion (Week 6)

Outline: Wk6: Introduction to Recursion

Quantitative focus: recurrence relations, number of calls, stack depth.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Stack Usage | existing practice subtopic | 4 (3 / 1) | 2 |
| Recursive Case | existing practice subtopic | 4 (2 / 2) | 1 |
| Base Case | existing practice subtopic | 4 (3 / 1) | 1 |
| Tracing and Complexity | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Stack Usage - Complexity and address / recurrence calculation - 5m/9min; #2 Recursive Case - Algorithm tracing - 10m/18min; #3 Base Case - Algorithm design in pseudocode - 5m/9min; #4 Tracing and Complexity - Complexity and address / recurrence calculation - 10m/18min; #5 Stack Usage - Algorithm tracing - 5m/9min; #6 Recursive Case - Algorithm design in pseudocode - 5m/9min; #7 Base Case - Complexity and address / recurrence calculation - 10m/18min; #8 Tracing and Complexity - Algorithm tracing - 5m/9min; #9 Stack Usage - Algorithm design in pseudocode - 10m/18min; #10 Recursive Case - Complexity and address / recurrence calculation - 5m/9min; #11 Base Case - Algorithm tracing - 5m/9min; #12 Tracing and Complexity - Algorithm design in pseudocode - 10m/18min; #13 Stack Usage - Algorithm tracing - 5m/9min; #14 Recursive Case - Algorithm design in pseudocode - 10m/18min; #15 Base Case - Algorithm design in pseudocode - 5m/9min.

#### Stacks (Weeks 13 and 15)

Outline: Wk13: Stack: Implementation using Arrays and Linked Lists / Wk15: Stack: Application, Tower of Hanoi, Infix to Postfix, Postfix Expression Evaluation

Quantitative focus: infix to postfix conversion and postfix evaluation, Tower of Hanoi move count 2^n - 1.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Overflow/Underflow | existing practice subtopic | 2 (1 / 1) | 1 |
| Applications | existing practice subtopic | 2 (1 / 1) | 1 |
| Push/Pop Operations | existing practice subtopic | 2 (2 / 0) | 1 |
| Implementation | existing practice subtopic | 2 (0 / 2) | 1 |
| Tower of Hanoi | outline (no questions yet) | 3 (3 / 0) | 1 |
| Infix to postfix conversion | outline (no questions yet) | 2 (0 / 2) | 0 |
| Postfix expression evaluation | outline (no questions yet) | 2 (2 / 0) | 0 |

Slots: #1 Tower of Hanoi - Complexity and address / recurrence calculation - 5m/9min; #2 Infix to postfix conversion - Algorithm tracing - 10m/18min; #3 Postfix expression evaluation - Algorithm design in pseudocode - 5m/9min; #4 Overflow/Underflow - Complexity and address / recurrence calculation - 10m/18min; #5 Applications - Algorithm tracing - 5m/9min; #6 Push/Pop Operations - Algorithm design in pseudocode - 5m/9min; #7 Implementation - Complexity and address / recurrence calculation - 10m/18min; #8 Tower of Hanoi - Algorithm tracing - 5m/9min; #9 Infix to postfix conversion - Algorithm design in pseudocode - 10m/18min; #10 Postfix expression evaluation - Complexity and address / recurrence calculation - 5m/9min; #11 Overflow/Underflow - Algorithm tracing - 5m/9min; #12 Applications - Algorithm design in pseudocode - 10m/18min; #13 Push/Pop Operations - Algorithm tracing - 5m/9min; #14 Implementation - Algorithm design in pseudocode - 10m/18min; #15 Tower of Hanoi - Algorithm design in pseudocode - 5m/9min.

#### Trees (Weeks 19-20)

Outline: Wk19: Introduction to Trees, Properties of Trees / Wk20: Tree Traversal Algorithms, Tree Applications

Quantitative focus: height bounds, node counts of full / complete trees, traversal reconstruction.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Search | existing practice subtopic | 4 (3 / 1) | 2 |
| Insertion | existing practice subtopic | 4 (2 / 2) | 1 |
| Traversal | existing practice subtopic | 4 (3 / 1) | 1 |
| Height and Balance *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Search - Complexity and address / recurrence calculation - 5m/9min; #2 Insertion - Algorithm tracing - 10m/18min; #3 Traversal - Algorithm design in pseudocode - 5m/9min; #4 Height and Balance - Complexity and address / recurrence calculation - 10m/18min; #5 Search - Algorithm tracing - 5m/9min; #6 Insertion - Algorithm design in pseudocode - 5m/9min; #7 Traversal - Complexity and address / recurrence calculation - 10m/18min; #8 Height and Balance - Algorithm tracing - 5m/9min; #9 Search - Algorithm design in pseudocode - 10m/18min; #10 Insertion - Complexity and address / recurrence calculation - 5m/9min; #11 Traversal - Algorithm tracing - 5m/9min; #12 Height and Balance - Algorithm design in pseudocode - 10m/18min; #13 Search - Algorithm tracing - 5m/9min; #14 Insertion - Algorithm design in pseudocode - 10m/18min; #15 Traversal - Algorithm design in pseudocode - 5m/9min.

### OOP

#### Abstract Classes (Week 13)

Outline: Wk13: Abstraction, Abstract Class, abstract method

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Abstract Class vs Interface | existing practice subtopic | 4 (3 / 1) | 2 |
| Instantiation Rules | existing practice subtopic | 4 (2 / 2) | 1 |
| Use Cases | existing practice subtopic | 4 (3 / 1) | 1 |
| Abstract Methods | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Abstract Class vs Interface - Code tracing / output analysis - 5m/9min; #2 Instantiation Rules - Class design in code - 10m/18min; #3 Use Cases - Debugging and analysis - 5m/9min; #4 Abstract Methods - Code tracing / output analysis - 10m/18min; #5 Abstract Class vs Interface - Class design in code - 5m/9min; #6 Instantiation Rules - Debugging and analysis - 5m/9min; #7 Use Cases - Code tracing / output analysis - 10m/18min; #8 Abstract Methods - Class design in code - 5m/9min; #9 Abstract Class vs Interface - Debugging and analysis - 10m/18min; #10 Instantiation Rules - Code tracing / output analysis - 5m/9min; #11 Use Cases - Class design in code - 5m/9min; #12 Abstract Methods - Debugging and analysis - 10m/18min; #13 Abstract Class vs Interface - Code tracing / output analysis - 5m/9min; #14 Instantiation Rules - Class design in code - 10m/18min; #15 Use Cases - Code tracing / output analysis - 5m/9min.

#### Access Modifiers (Week 6)

Outline: Wk6: Package, access modifier

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Scope Rules *(outline-unconfirmed)* | existing practice subtopic | 3 (0 / 3) | 1 |
| Default (Package-Private) | existing practice subtopic | 3 (3 / 0) | 1 |
| Public/Private/Protected | existing practice subtopic | 3 (0 / 3) | 1 |
| Best Practices *(outline-unconfirmed)* | existing practice subtopic | 3 (3 / 0) | 1 |
| Packages | outline (no questions yet) | 3 (3 / 0) | 1 |

Slots: #1 Packages - Code tracing / output analysis - 5m/9min; #2 Scope Rules - Class design in code - 10m/18min; #3 Default (Package-Private) - Debugging and analysis - 5m/9min; #4 Public/Private/Protected - Code tracing / output analysis - 10m/18min; #5 Best Practices - Class design in code - 5m/9min; #6 Packages - Debugging and analysis - 5m/9min; #7 Scope Rules - Code tracing / output analysis - 10m/18min; #8 Default (Package-Private) - Class design in code - 5m/9min; #9 Public/Private/Protected - Debugging and analysis - 10m/18min; #10 Best Practices - Code tracing / output analysis - 5m/9min; #11 Packages - Class design in code - 5m/9min; #12 Scope Rules - Debugging and analysis - 10m/18min; #13 Default (Package-Private) - Code tracing / output analysis - 5m/9min; #14 Public/Private/Protected - Class design in code - 10m/18min; #15 Best Practices - Code tracing / output analysis - 5m/9min.

#### Constructors (Weeks 4-5)

Outline: Wk4/5: Class and Object (Constructor, ...)

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Constructor Chaining | existing practice subtopic | 4 (3 / 1) | 2 |
| this/super Calls | existing practice subtopic | 4 (2 / 2) | 1 |
| Default Constructors | existing practice subtopic | 4 (3 / 1) | 1 |
| Parameterized Constructors | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Constructor Chaining - Code tracing / output analysis - 5m/9min; #2 this/super Calls - Class design in code - 10m/18min; #3 Default Constructors - Debugging and analysis - 5m/9min; #4 Parameterized Constructors - Code tracing / output analysis - 10m/18min; #5 Constructor Chaining - Class design in code - 5m/9min; #6 this/super Calls - Debugging and analysis - 5m/9min; #7 Default Constructors - Code tracing / output analysis - 10m/18min; #8 Parameterized Constructors - Class design in code - 5m/9min; #9 Constructor Chaining - Debugging and analysis - 10m/18min; #10 this/super Calls - Code tracing / output analysis - 5m/9min; #11 Default Constructors - Class design in code - 5m/9min; #12 Parameterized Constructors - Debugging and analysis - 10m/18min; #13 Constructor Chaining - Code tracing / output analysis - 5m/9min; #14 this/super Calls - Class design in code - 10m/18min; #15 Default Constructors - Code tracing / output analysis - 5m/9min.

#### Encapsulation (Week 7)

Outline: Wk7: OOP Feature: Encapsulation (getter/setter)

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Getters and Setters | existing practice subtopic | 4 (3 / 1) | 2 |
| Data Hiding | existing practice subtopic | 4 (2 / 2) | 1 |
| Access Control | existing practice subtopic | 4 (3 / 1) | 1 |
| Benefits | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Getters and Setters - Code tracing / output analysis - 5m/9min; #2 Data Hiding - Class design in code - 10m/18min; #3 Access Control - Debugging and analysis - 5m/9min; #4 Benefits - Code tracing / output analysis - 10m/18min; #5 Getters and Setters - Class design in code - 5m/9min; #6 Data Hiding - Debugging and analysis - 5m/9min; #7 Access Control - Code tracing / output analysis - 10m/18min; #8 Benefits - Class design in code - 5m/9min; #9 Getters and Setters - Debugging and analysis - 10m/18min; #10 Data Hiding - Code tracing / output analysis - 5m/9min; #11 Access Control - Class design in code - 5m/9min; #12 Benefits - Debugging and analysis - 10m/18min; #13 Getters and Setters - Code tracing / output analysis - 5m/9min; #14 Data Hiding - Class design in code - 10m/18min; #15 Access Control - Code tracing / output analysis - 5m/9min.

#### Exception Handling (Weeks 15-16)

Outline: Wk15: Exception - try/catch/finally, nested try/catch, throw vs. throws, method stack / Wk16: Checked/unchecked exception. User Defined Exception

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Custom Exceptions | existing practice subtopic | 4 (3 / 1) | 2 |
| Throw/Throws | existing practice subtopic | 4 (2 / 2) | 1 |
| Try/Catch | existing practice subtopic | 4 (3 / 1) | 1 |
| Finally Block | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Custom Exceptions - Code tracing / output analysis - 5m/9min; #2 Throw/Throws - Class design in code - 10m/18min; #3 Try/Catch - Debugging and analysis - 5m/9min; #4 Finally Block - Code tracing / output analysis - 10m/18min; #5 Custom Exceptions - Class design in code - 5m/9min; #6 Throw/Throws - Debugging and analysis - 5m/9min; #7 Try/Catch - Code tracing / output analysis - 10m/18min; #8 Finally Block - Class design in code - 5m/9min; #9 Custom Exceptions - Debugging and analysis - 10m/18min; #10 Throw/Throws - Code tracing / output analysis - 5m/9min; #11 Try/Catch - Class design in code - 5m/9min; #12 Finally Block - Debugging and analysis - 10m/18min; #13 Custom Exceptions - Code tracing / output analysis - 5m/9min; #14 Throw/Throws - Class design in code - 10m/18min; #15 Try/Catch - Code tracing / output analysis - 5m/9min.

#### Inheritance (Weeks 8-9)

Outline: Wk8: Inheritance, this and super keyword, Object Class / Wk9: Method Overriding, override equals() and toString() method

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Method Overriding | existing practice subtopic | 3 (2 / 1) | 1 |
| super/base Usage | existing practice subtopic | 2 (1 / 1) | 1 |
| Single Inheritance | existing practice subtopic | 2 (2 / 0) | 1 |
| Class Hierarchies | existing practice subtopic | 2 (1 / 1) | 1 |
| Object class | outline (no questions yet) | 3 (2 / 1) | 1 |
| Overriding equals() and toString() | outline (no questions yet) | 3 (1 / 2) | 0 |

Slots: #1 Object class - Code tracing / output analysis - 5m/9min; #2 Overriding equals() and toString() - Class design in code - 10m/18min; #3 Method Overriding - Debugging and analysis - 5m/9min; #4 super/base Usage - Code tracing / output analysis - 10m/18min; #5 Single Inheritance - Class design in code - 5m/9min; #6 Class Hierarchies - Debugging and analysis - 5m/9min; #7 Object class - Code tracing / output analysis - 10m/18min; #8 Overriding equals() and toString() - Class design in code - 5m/9min; #9 Method Overriding - Debugging and analysis - 10m/18min; #10 super/base Usage - Code tracing / output analysis - 5m/9min; #11 Single Inheritance - Class design in code - 5m/9min; #12 Class Hierarchies - Debugging and analysis - 10m/18min; #13 Object class - Code tracing / output analysis - 5m/9min; #14 Overriding equals() and toString() - Class design in code - 10m/18min; #15 Method Overriding - Code tracing / output analysis - 5m/9min.

#### Interfaces (Week 14)

Outline: Wk14: Interface- variables, methods, abstract class vs. interface

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Multiple Inheritance via Interfaces | existing practice subtopic | 4 (3 / 1) | 2 |
| Contract Definition | existing practice subtopic | 4 (2 / 2) | 1 |
| Implementation | existing practice subtopic | 4 (3 / 1) | 1 |
| Default Methods *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Multiple Inheritance via Interfaces - Code tracing / output analysis - 5m/9min; #2 Contract Definition - Class design in code - 10m/18min; #3 Implementation - Debugging and analysis - 5m/9min; #4 Default Methods - Code tracing / output analysis - 10m/18min; #5 Multiple Inheritance via Interfaces - Class design in code - 5m/9min; #6 Contract Definition - Debugging and analysis - 5m/9min; #7 Implementation - Code tracing / output analysis - 10m/18min; #8 Default Methods - Class design in code - 5m/9min; #9 Multiple Inheritance via Interfaces - Debugging and analysis - 10m/18min; #10 Contract Definition - Code tracing / output analysis - 5m/9min; #11 Implementation - Class design in code - 5m/9min; #12 Default Methods - Debugging and analysis - 10m/18min; #13 Multiple Inheritance via Interfaces - Code tracing / output analysis - 5m/9min; #14 Contract Definition - Class design in code - 10m/18min; #15 Implementation - Code tracing / output analysis - 5m/9min.

#### Overloading (Week 7)

Outline: Wk7: Method overloading (constructor overloading)

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Ambiguity Resolution | existing practice subtopic | 4 (3 / 1) | 2 |
| Method Signatures | existing practice subtopic | 4 (2 / 2) | 1 |
| Constructor Overloading | existing practice subtopic | 4 (3 / 1) | 1 |
| Return Type Rules | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Ambiguity Resolution - Code tracing / output analysis - 5m/9min; #2 Method Signatures - Class design in code - 10m/18min; #3 Constructor Overloading - Debugging and analysis - 5m/9min; #4 Return Type Rules - Code tracing / output analysis - 10m/18min; #5 Ambiguity Resolution - Class design in code - 5m/9min; #6 Method Signatures - Debugging and analysis - 5m/9min; #7 Constructor Overloading - Code tracing / output analysis - 10m/18min; #8 Return Type Rules - Class design in code - 5m/9min; #9 Ambiguity Resolution - Debugging and analysis - 10m/18min; #10 Method Signatures - Code tracing / output analysis - 5m/9min; #11 Constructor Overloading - Class design in code - 5m/9min; #12 Return Type Rules - Debugging and analysis - 10m/18min; #13 Ambiguity Resolution - Code tracing / output analysis - 5m/9min; #14 Method Signatures - Class design in code - 10m/18min; #15 Constructor Overloading - Code tracing / output analysis - 5m/9min.

#### Polymorphism (Week 11)

Outline: Wk11: SubClass Polymorphism, Benefit of Polymorphism

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Dynamic Dispatch | existing practice subtopic | 4 (3 / 1) | 2 |
| Runtime Polymorphism | existing practice subtopic | 4 (2 / 2) | 1 |
| Interfaces and Polymorphism | existing practice subtopic | 4 (3 / 1) | 1 |
| Compile-time Polymorphism *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Dynamic Dispatch - Code tracing / output analysis - 5m/9min; #2 Runtime Polymorphism - Class design in code - 10m/18min; #3 Interfaces and Polymorphism - Debugging and analysis - 5m/9min; #4 Compile-time Polymorphism - Code tracing / output analysis - 10m/18min; #5 Dynamic Dispatch - Class design in code - 5m/9min; #6 Runtime Polymorphism - Debugging and analysis - 5m/9min; #7 Interfaces and Polymorphism - Code tracing / output analysis - 10m/18min; #8 Compile-time Polymorphism - Class design in code - 5m/9min; #9 Dynamic Dispatch - Debugging and analysis - 10m/18min; #10 Runtime Polymorphism - Code tracing / output analysis - 5m/9min; #11 Interfaces and Polymorphism - Class design in code - 5m/9min; #12 Compile-time Polymorphism - Debugging and analysis - 10m/18min; #13 Dynamic Dispatch - Code tracing / output analysis - 5m/9min; #14 Runtime Polymorphism - Class design in code - 10m/18min; #15 Interfaces and Polymorphism - Code tracing / output analysis - 5m/9min.

#### Static Members (Week 10)

Outline: Wk10: Static & Final keyword

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Class-level vs Instance-level | existing practice subtopic | 3 (0 / 3) | 1 |
| Static Variables | existing practice subtopic | 3 (3 / 0) | 1 |
| Static Initialization | existing practice subtopic | 3 (0 / 3) | 1 |
| Static Methods | existing practice subtopic | 3 (3 / 0) | 1 |
| final keyword | outline (no questions yet) | 3 (3 / 0) | 1 |

Slots: #1 final keyword - Code tracing / output analysis - 5m/9min; #2 Class-level vs Instance-level - Class design in code - 10m/18min; #3 Static Variables - Debugging and analysis - 5m/9min; #4 Static Initialization - Code tracing / output analysis - 10m/18min; #5 Static Methods - Class design in code - 5m/9min; #6 final keyword - Debugging and analysis - 5m/9min; #7 Class-level vs Instance-level - Code tracing / output analysis - 10m/18min; #8 Static Variables - Class design in code - 5m/9min; #9 Static Initialization - Debugging and analysis - 10m/18min; #10 Static Methods - Code tracing / output analysis - 5m/9min; #11 final keyword - Class design in code - 5m/9min; #12 Class-level vs Instance-level - Debugging and analysis - 10m/18min; #13 Static Variables - Code tracing / output analysis - 5m/9min; #14 Static Initialization - Class design in code - 10m/18min; #15 Static Methods - Code tracing / output analysis - 5m/9min.

### OS

#### CPU Scheduling (Weeks 4-5)

Outline: Wk4: CPU Scheduling / Wk5: CPU Scheduling, Thread Scheduling (Contd.)

Quantitative focus: Gantt charts and average waiting / turnaround / response time for FCFS, SJF, SRTF, priority, RR (given quantum).

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Round Robin | existing practice subtopic | 4 (3 / 1) | 2 |
| Priority Scheduling | existing practice subtopic | 4 (2 / 2) | 1 |
| SJF | existing practice subtopic | 4 (3 / 1) | 1 |
| FCFS | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Round Robin - Algorithm simulation with numeric metrics - 5m/9min; #2 Priority Scheduling - Code / pseudocode tracing - 10m/18min; #3 SJF - Design and analysis - 5m/9min; #4 FCFS - Algorithm simulation with numeric metrics - 10m/18min; #5 Round Robin - Code / pseudocode tracing - 5m/9min; #6 Priority Scheduling - Design and analysis - 5m/9min; #7 SJF - Algorithm simulation with numeric metrics - 10m/18min; #8 FCFS - Code / pseudocode tracing - 5m/9min; #9 Round Robin - Design and analysis - 10m/18min; #10 Priority Scheduling - Algorithm simulation with numeric metrics - 5m/9min; #11 SJF - Code / pseudocode tracing - 5m/9min; #12 FCFS - Design and analysis - 10m/18min; #13 Round Robin - Algorithm simulation with numeric metrics - 5m/9min; #14 Priority Scheduling - Algorithm simulation with numeric metrics - 10m/18min; #15 SJF - Algorithm simulation with numeric metrics - 5m/9min.

#### Deadlocks (Weeks 18-19)

Outline: Wk18: Deadlock (Resource allocation And Deadlock, Deadlock) / Wk19: Deadlock (Detection, Avoidance, Prevention And Recovery)

Quantitative focus: Banker's algorithm safety sequence and request granting, resource-allocation graph detection.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Necessary Conditions | existing practice subtopic | 4 (3 / 1) | 2 |
| Avoidance (Banker's Algorithm) | existing practice subtopic | 4 (2 / 2) | 1 |
| Detection and Recovery | existing practice subtopic | 4 (3 / 1) | 1 |
| Prevention | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Necessary Conditions - Algorithm simulation with numeric metrics - 5m/9min; #2 Avoidance (Banker's Algorithm) - Code / pseudocode tracing - 10m/18min; #3 Detection and Recovery - Design and analysis - 5m/9min; #4 Prevention - Algorithm simulation with numeric metrics - 10m/18min; #5 Necessary Conditions - Code / pseudocode tracing - 5m/9min; #6 Avoidance (Banker's Algorithm) - Design and analysis - 5m/9min; #7 Detection and Recovery - Algorithm simulation with numeric metrics - 10m/18min; #8 Prevention - Code / pseudocode tracing - 5m/9min; #9 Necessary Conditions - Design and analysis - 10m/18min; #10 Avoidance (Banker's Algorithm) - Algorithm simulation with numeric metrics - 5m/9min; #11 Detection and Recovery - Code / pseudocode tracing - 5m/9min; #12 Prevention - Design and analysis - 10m/18min; #13 Necessary Conditions - Algorithm simulation with numeric metrics - 5m/9min; #14 Avoidance (Banker's Algorithm) - Algorithm simulation with numeric metrics - 10m/18min; #15 Detection and Recovery - Algorithm simulation with numeric metrics - 5m/9min.

#### File Systems (Weeks 20-21)

Outline: Wk20/21: Internal representation of Files; File Systems (files, directories) File System Implementation

Quantitative focus: maximum file size with direct / single / double indirect blocks, block counts for contiguous / linked / indexed allocation.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| File Allocation Methods | existing practice subtopic | 4 (3 / 1) | 2 |
| Inodes and Indexing | existing practice subtopic | 4 (2 / 2) | 1 |
| Directory Structures | existing practice subtopic | 4 (3 / 1) | 1 |
| Free Space Management | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 File Allocation Methods - Algorithm simulation with numeric metrics - 5m/9min; #2 Inodes and Indexing - Code / pseudocode tracing - 10m/18min; #3 Directory Structures - Design and analysis - 5m/9min; #4 Free Space Management - Algorithm simulation with numeric metrics - 10m/18min; #5 File Allocation Methods - Code / pseudocode tracing - 5m/9min; #6 Inodes and Indexing - Design and analysis - 5m/9min; #7 Directory Structures - Algorithm simulation with numeric metrics - 10m/18min; #8 Free Space Management - Code / pseudocode tracing - 5m/9min; #9 File Allocation Methods - Design and analysis - 10m/18min; #10 Inodes and Indexing - Algorithm simulation with numeric metrics - 5m/9min; #11 Directory Structures - Code / pseudocode tracing - 5m/9min; #12 Free Space Management - Design and analysis - 10m/18min; #13 File Allocation Methods - Algorithm simulation with numeric metrics - 5m/9min; #14 Inodes and Indexing - Algorithm simulation with numeric metrics - 10m/18min; #15 Directory Structures - Algorithm simulation with numeric metrics - 5m/9min.

#### Memory Management (Weeks 13-14)

Outline: Wk13: Memory Management (Swapping, Paging) / Wk14: Memory Management (Segmentation)

Quantitative focus: logical-to-physical translation with page tables and segments, internal fragmentation, page-table size.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Paging | existing practice subtopic | 3 (0 / 3) | 1 |
| Contiguous Allocation | existing practice subtopic | 3 (3 / 0) | 1 |
| Address Binding | existing practice subtopic | 3 (0 / 3) | 1 |
| Segmentation | existing practice subtopic | 3 (3 / 0) | 1 |
| Swapping | outline (no questions yet) | 3 (3 / 0) | 1 |

Slots: #1 Swapping - Algorithm simulation with numeric metrics - 5m/9min; #2 Paging - Code / pseudocode tracing - 10m/18min; #3 Contiguous Allocation - Design and analysis - 5m/9min; #4 Address Binding - Algorithm simulation with numeric metrics - 10m/18min; #5 Segmentation - Code / pseudocode tracing - 5m/9min; #6 Swapping - Design and analysis - 5m/9min; #7 Paging - Algorithm simulation with numeric metrics - 10m/18min; #8 Contiguous Allocation - Code / pseudocode tracing - 5m/9min; #9 Address Binding - Design and analysis - 10m/18min; #10 Segmentation - Algorithm simulation with numeric metrics - 5m/9min; #11 Swapping - Code / pseudocode tracing - 5m/9min; #12 Paging - Design and analysis - 10m/18min; #13 Contiguous Allocation - Algorithm simulation with numeric metrics - 5m/9min; #14 Address Binding - Algorithm simulation with numeric metrics - 10m/18min; #15 Segmentation - Algorithm simulation with numeric metrics - 5m/9min.

#### OS Fundamentals (Week 1)

Outline: Wk1: Introduction, Course Overview, Operating System- its role in computer systems

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| System Calls | existing practice subtopic | 4 (3 / 1) | 2 |
| Kernel Architecture *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| Dual-Mode Operation *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 1 |
| Interrupts and Traps *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 System Calls - Algorithm simulation with numeric metrics - 5m/9min; #2 Kernel Architecture - Code / pseudocode tracing - 10m/18min; #3 Dual-Mode Operation - Design and analysis - 5m/9min; #4 Interrupts and Traps - Algorithm simulation with numeric metrics - 10m/18min; #5 System Calls - Code / pseudocode tracing - 5m/9min; #6 Kernel Architecture - Design and analysis - 5m/9min; #7 Dual-Mode Operation - Algorithm simulation with numeric metrics - 10m/18min; #8 Interrupts and Traps - Code / pseudocode tracing - 5m/9min; #9 System Calls - Design and analysis - 10m/18min; #10 Kernel Architecture - Algorithm simulation with numeric metrics - 5m/9min; #11 Dual-Mode Operation - Code / pseudocode tracing - 5m/9min; #12 Interrupts and Traps - Design and analysis - 10m/18min; #13 System Calls - Algorithm simulation with numeric metrics - 5m/9min; #14 Kernel Architecture - Algorithm simulation with numeric metrics - 10m/18min; #15 Dual-Mode Operation - Algorithm simulation with numeric metrics - 5m/9min.

#### Processes (Weeks 2-3)

Outline: Wk2/3: The Structure of Processes, Process States, System call

Quantitative focus: number of processes created by fork() sequences, context-switch overhead fractions.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Process States | existing practice subtopic | 4 (3 / 1) | 2 |
| Process Creation *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| Context Switching *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 1 |
| Process Control Block | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Process States - Algorithm simulation with numeric metrics - 5m/9min; #2 Process Creation - Code / pseudocode tracing - 10m/18min; #3 Context Switching - Design and analysis - 5m/9min; #4 Process Control Block - Algorithm simulation with numeric metrics - 10m/18min; #5 Process States - Code / pseudocode tracing - 5m/9min; #6 Process Creation - Design and analysis - 5m/9min; #7 Context Switching - Algorithm simulation with numeric metrics - 10m/18min; #8 Process Control Block - Code / pseudocode tracing - 5m/9min; #9 Process States - Design and analysis - 10m/18min; #10 Process Creation - Algorithm simulation with numeric metrics - 5m/9min; #11 Context Switching - Code / pseudocode tracing - 5m/9min; #12 Process Control Block - Design and analysis - 10m/18min; #13 Process States - Algorithm simulation with numeric metrics - 5m/9min; #14 Process Creation - Algorithm simulation with numeric metrics - 10m/18min; #15 Context Switching - Algorithm simulation with numeric metrics - 5m/9min.

#### Synchronization (Weeks 7-10)

Outline: Wk7-10: Process Synchronization, Critical Section problems, Semaphores, Monitors

Quantitative focus: semaphore value traces and possible outputs of interleavings.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Semaphores | existing practice subtopic | 4 (3 / 1) | 2 |
| Critical Section | existing practice subtopic | 4 (2 / 2) | 1 |
| Mutex Locks *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 1 |
| Classical Problems *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Semaphores - Algorithm simulation with numeric metrics - 5m/9min; #2 Critical Section - Code / pseudocode tracing - 10m/18min; #3 Mutex Locks - Design and analysis - 5m/9min; #4 Classical Problems - Algorithm simulation with numeric metrics - 10m/18min; #5 Semaphores - Code / pseudocode tracing - 5m/9min; #6 Critical Section - Design and analysis - 5m/9min; #7 Mutex Locks - Algorithm simulation with numeric metrics - 10m/18min; #8 Classical Problems - Code / pseudocode tracing - 5m/9min; #9 Semaphores - Design and analysis - 10m/18min; #10 Critical Section - Algorithm simulation with numeric metrics - 5m/9min; #11 Mutex Locks - Code / pseudocode tracing - 5m/9min; #12 Classical Problems - Design and analysis - 10m/18min; #13 Semaphores - Algorithm simulation with numeric metrics - 5m/9min; #14 Critical Section - Algorithm simulation with numeric metrics - 10m/18min; #15 Mutex Locks - Algorithm simulation with numeric metrics - 5m/9min.

#### Threads (Week 5)

Outline: Wk5: Process and Threads (process model and implementation); Thread Scheduling

Quantitative focus: speedup of multithreaded work (Amdahl), many-to-one vs one-to-one blocking analysis.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Threading Models *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Multithreading Benefits | existing practice subtopic | 4 (2 / 2) | 1 |
| Thread Basics | existing practice subtopic | 4 (3 / 1) | 1 |
| Thread Pools and Scheduling *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Threading Models - Algorithm simulation with numeric metrics - 5m/9min; #2 Multithreading Benefits - Code / pseudocode tracing - 10m/18min; #3 Thread Basics - Design and analysis - 5m/9min; #4 Thread Pools and Scheduling - Algorithm simulation with numeric metrics - 10m/18min; #5 Threading Models - Code / pseudocode tracing - 5m/9min; #6 Multithreading Benefits - Design and analysis - 5m/9min; #7 Thread Basics - Algorithm simulation with numeric metrics - 10m/18min; #8 Thread Pools and Scheduling - Code / pseudocode tracing - 5m/9min; #9 Threading Models - Design and analysis - 10m/18min; #10 Multithreading Benefits - Algorithm simulation with numeric metrics - 5m/9min; #11 Thread Basics - Code / pseudocode tracing - 5m/9min; #12 Thread Pools and Scheduling - Design and analysis - 10m/18min; #13 Threading Models - Algorithm simulation with numeric metrics - 5m/9min; #14 Multithreading Benefits - Algorithm simulation with numeric metrics - 10m/18min; #15 Thread Basics - Algorithm simulation with numeric metrics - 5m/9min.

#### Virtual Memory (Weeks 15-16)

Outline: Wk15/16: Memory Management (Virtual Memory)

Quantitative focus: page faults for FIFO / LRU / OPT on a reference string, effective access time with a fault rate, TLB EAT.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Page Replacement Algorithms *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Thrashing | existing practice subtopic | 4 (2 / 2) | 1 |
| Demand Paging | existing practice subtopic | 4 (3 / 1) | 1 |
| Page Fault Handling | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Page Replacement Algorithms - Algorithm simulation with numeric metrics - 5m/9min; #2 Thrashing - Code / pseudocode tracing - 10m/18min; #3 Demand Paging - Design and analysis - 5m/9min; #4 Page Fault Handling - Algorithm simulation with numeric metrics - 10m/18min; #5 Page Replacement Algorithms - Code / pseudocode tracing - 5m/9min; #6 Thrashing - Design and analysis - 5m/9min; #7 Demand Paging - Algorithm simulation with numeric metrics - 10m/18min; #8 Page Fault Handling - Code / pseudocode tracing - 5m/9min; #9 Page Replacement Algorithms - Design and analysis - 10m/18min; #10 Thrashing - Algorithm simulation with numeric metrics - 5m/9min; #11 Demand Paging - Code / pseudocode tracing - 5m/9min; #12 Page Fault Handling - Design and analysis - 10m/18min; #13 Page Replacement Algorithms - Algorithm simulation with numeric metrics - 5m/9min; #14 Thrashing - Algorithm simulation with numeric metrics - 10m/18min; #15 Demand Paging - Algorithm simulation with numeric metrics - 5m/9min.

### SPL

#### Arrays & Pointers (Optional (UGC only))

Outline: UGC Course Contents: "Pointers and arrays". Not named in the weekly outline.

Quantitative focus: address arithmetic for 1-D / 2-D arrays and decayed pointers.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Multi-dimensional Arrays | existing practice subtopic | 4 (3 / 1) | 2 |
| Array Decay | existing practice subtopic | 4 (2 / 2) | 1 |
| Pointer vs Array | existing practice subtopic | 4 (3 / 1) | 1 |
| Pointer Indexing | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Multi-dimensional Arrays - Code tracing / output and memory diagrams - 5m/9min; #2 Array Decay - Debugging and analysis - 10m/18min; #3 Pointer vs Array - Function writing in C - 5m/9min; #4 Pointer Indexing - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Multi-dimensional Arrays - Code tracing / output and memory diagrams - 5m/9min; #6 Array Decay - Debugging and analysis - 5m/9min; #7 Pointer vs Array - Function writing in C - 10m/18min; #8 Pointer Indexing - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Multi-dimensional Arrays - Code tracing / output and memory diagrams - 10m/18min; #10 Array Decay - Debugging and analysis - 5m/9min; #11 Pointer vs Array - Function writing in C - 5m/9min; #12 Pointer Indexing - Code tracing / output and memory diagrams - 10m/18min; #13 Multi-dimensional Arrays - Debugging and analysis - 5m/9min; #14 Array Decay - Code tracing / output and memory diagrams - 10m/18min; #15 Pointer vs Array - Code tracing / output and memory diagrams - 5m/9min.

#### Call Stack (Extension)

Outline: Not in the weekly outline or the UGC contents paragraph.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Stack Frames | existing practice subtopic | 4 (3 / 1) | 2 |
| Recursion and the Stack | existing practice subtopic | 4 (2 / 2) | 1 |
| Stack Overflow | existing practice subtopic | 4 (3 / 1) | 1 |
| Function Calls | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Stack Frames - Code tracing / output and memory diagrams - 5m/9min; #2 Recursion and the Stack - Debugging and analysis - 10m/18min; #3 Stack Overflow - Function writing in C - 5m/9min; #4 Function Calls - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Stack Frames - Code tracing / output and memory diagrams - 5m/9min; #6 Recursion and the Stack - Debugging and analysis - 5m/9min; #7 Stack Overflow - Function writing in C - 10m/18min; #8 Function Calls - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Stack Frames - Code tracing / output and memory diagrams - 10m/18min; #10 Recursion and the Stack - Debugging and analysis - 5m/9min; #11 Stack Overflow - Function writing in C - 5m/9min; #12 Function Calls - Code tracing / output and memory diagrams - 10m/18min; #13 Stack Frames - Debugging and analysis - 5m/9min; #14 Recursion and the Stack - Code tracing / output and memory diagrams - 10m/18min; #15 Stack Overflow - Code tracing / output and memory diagrams - 5m/9min.

#### Data Types (Weeks 1-2)

Outline: Wk1/2: ... Declaration and use of variables & data types ...

Quantitative focus: value ranges of signed / unsigned types, overflow and conversion results.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Type Casting *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Signed/Unsigned Modifiers *(outline-unconfirmed)* | existing practice subtopic | 4 (2 / 2) | 1 |
| Type Sizes | existing practice subtopic | 4 (3 / 1) | 1 |
| Primitive Types | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Type Casting - Code tracing / output and memory diagrams - 5m/9min; #2 Signed/Unsigned Modifiers - Debugging and analysis - 10m/18min; #3 Type Sizes - Function writing in C - 5m/9min; #4 Primitive Types - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Type Casting - Code tracing / output and memory diagrams - 5m/9min; #6 Signed/Unsigned Modifiers - Debugging and analysis - 5m/9min; #7 Type Sizes - Function writing in C - 10m/18min; #8 Primitive Types - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Type Casting - Code tracing / output and memory diagrams - 10m/18min; #10 Signed/Unsigned Modifiers - Debugging and analysis - 5m/9min; #11 Type Sizes - Function writing in C - 5m/9min; #12 Primitive Types - Code tracing / output and memory diagrams - 10m/18min; #13 Type Casting - Debugging and analysis - 5m/9min; #14 Signed/Unsigned Modifiers - Code tracing / output and memory diagrams - 10m/18min; #15 Type Sizes - Code tracing / output and memory diagrams - 5m/9min.

#### Deallocation (Extension)

Outline: Not in the weekly outline or the UGC contents paragraph.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Dangling Pointers | existing practice subtopic | 4 (3 / 1) | 2 |
| Memory Leaks | existing practice subtopic | 4 (2 / 2) | 1 |
| Double-Free | existing practice subtopic | 4 (3 / 1) | 1 |
| free() | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Dangling Pointers - Code tracing / output and memory diagrams - 5m/9min; #2 Memory Leaks - Debugging and analysis - 10m/18min; #3 Double-Free - Function writing in C - 5m/9min; #4 free() - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Dangling Pointers - Code tracing / output and memory diagrams - 5m/9min; #6 Memory Leaks - Debugging and analysis - 5m/9min; #7 Double-Free - Function writing in C - 10m/18min; #8 free() - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Dangling Pointers - Code tracing / output and memory diagrams - 10m/18min; #10 Memory Leaks - Debugging and analysis - 5m/9min; #11 Double-Free - Function writing in C - 5m/9min; #12 free() - Code tracing / output and memory diagrams - 10m/18min; #13 Dangling Pointers - Debugging and analysis - 5m/9min; #14 Memory Leaks - Code tracing / output and memory diagrams - 10m/18min; #15 Double-Free - Code tracing / output and memory diagrams - 5m/9min.

#### Dereferencing (Week 19)

Outline: Wk19: ... Directly and indirectly referencing a variable, Pointer operators & and * ...

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Function Pointers *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Dereference Operator | existing practice subtopic | 4 (2 / 2) | 1 |
| Common Errors | existing practice subtopic | 4 (3 / 1) | 1 |
| Pointer-to-Pointer *(outline-unconfirmed)* | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Function Pointers - Code tracing / output and memory diagrams - 5m/9min; #2 Dereference Operator - Debugging and analysis - 10m/18min; #3 Common Errors - Function writing in C - 5m/9min; #4 Pointer-to-Pointer - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Function Pointers - Code tracing / output and memory diagrams - 5m/9min; #6 Dereference Operator - Debugging and analysis - 5m/9min; #7 Common Errors - Function writing in C - 10m/18min; #8 Pointer-to-Pointer - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Function Pointers - Code tracing / output and memory diagrams - 10m/18min; #10 Dereference Operator - Debugging and analysis - 5m/9min; #11 Common Errors - Function writing in C - 5m/9min; #12 Pointer-to-Pointer - Code tracing / output and memory diagrams - 10m/18min; #13 Function Pointers - Debugging and analysis - 5m/9min; #14 Dereference Operator - Code tracing / output and memory diagrams - 10m/18min; #15 Common Errors - Code tracing / output and memory diagrams - 5m/9min.

#### Dynamic Memory (Extension)

Outline: Not in the weekly outline or the UGC contents paragraph.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| malloc/calloc | existing practice subtopic | 4 (3 / 1) | 2 |
| Heap vs Stack | existing practice subtopic | 4 (2 / 2) | 1 |
| Allocation Errors | existing practice subtopic | 4 (3 / 1) | 1 |
| realloc | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 malloc/calloc - Code tracing / output and memory diagrams - 5m/9min; #2 Heap vs Stack - Debugging and analysis - 10m/18min; #3 Allocation Errors - Function writing in C - 5m/9min; #4 realloc - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 malloc/calloc - Code tracing / output and memory diagrams - 5m/9min; #6 Heap vs Stack - Debugging and analysis - 5m/9min; #7 Allocation Errors - Function writing in C - 10m/18min; #8 realloc - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 malloc/calloc - Code tracing / output and memory diagrams - 10m/18min; #10 Heap vs Stack - Debugging and analysis - 5m/9min; #11 Allocation Errors - Function writing in C - 5m/9min; #12 realloc - Code tracing / output and memory diagrams - 10m/18min; #13 malloc/calloc - Debugging and analysis - 5m/9min; #14 Heap vs Stack - Code tracing / output and memory diagrams - 10m/18min; #15 Allocation Errors - Code tracing / output and memory diagrams - 5m/9min.

#### Pointers (Week 19)

Outline: Wk19: Pointer: Introduction to pointers and pointer arithmetic, Directly and indirectly referencing a variable, Pointer operators & and *, Pass-by-reference with pointer arguments.

Quantitative focus: pointer arithmetic results in bytes and elements.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Pointer Arithmetic | existing practice subtopic | 4 (3 / 1) | 2 |
| Declaration | existing practice subtopic | 4 (2 / 2) | 1 |
| Null Pointers *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 1 |
| Address-of Operator | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Pointer Arithmetic - Code tracing / output and memory diagrams - 5m/9min; #2 Declaration - Debugging and analysis - 10m/18min; #3 Null Pointers - Function writing in C - 5m/9min; #4 Address-of Operator - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Pointer Arithmetic - Code tracing / output and memory diagrams - 5m/9min; #6 Declaration - Debugging and analysis - 5m/9min; #7 Null Pointers - Function writing in C - 10m/18min; #8 Address-of Operator - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Pointer Arithmetic - Code tracing / output and memory diagrams - 10m/18min; #10 Declaration - Debugging and analysis - 5m/9min; #11 Null Pointers - Function writing in C - 5m/9min; #12 Address-of Operator - Code tracing / output and memory diagrams - 10m/18min; #13 Pointer Arithmetic - Debugging and analysis - 5m/9min; #14 Declaration - Code tracing / output and memory diagrams - 10m/18min; #15 Null Pointers - Code tracing / output and memory diagrams - 5m/9min.

#### Storage Classes (Optional (UGC only))

Outline: UGC Course Contents: "scope rules and storage classes". Not named in the weekly outline.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| static | existing practice subtopic | 4 (3 / 1) | 2 |
| extern | existing practice subtopic | 4 (2 / 2) | 1 |
| register | existing practice subtopic | 4 (3 / 1) | 1 |
| auto | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 static - Code tracing / output and memory diagrams - 5m/9min; #2 extern - Debugging and analysis - 10m/18min; #3 register - Function writing in C - 5m/9min; #4 auto - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 static - Code tracing / output and memory diagrams - 5m/9min; #6 extern - Debugging and analysis - 5m/9min; #7 register - Function writing in C - 10m/18min; #8 auto - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 static - Code tracing / output and memory diagrams - 10m/18min; #10 extern - Debugging and analysis - 5m/9min; #11 register - Function writing in C - 5m/9min; #12 auto - Code tracing / output and memory diagrams - 10m/18min; #13 static - Debugging and analysis - 5m/9min; #14 extern - Code tracing / output and memory diagrams - 10m/18min; #15 register - Code tracing / output and memory diagrams - 5m/9min.

#### Strings (Weeks 15-16)

Outline: Wk15/16: Introduction, Initialization and use of string, Different string handling functions

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| String Functions | existing practice subtopic | 4 (3 / 1) | 2 |
| Char Arrays vs Pointers | existing practice subtopic | 4 (2 / 2) | 1 |
| String Manipulation | existing practice subtopic | 4 (3 / 1) | 1 |
| Null Termination | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 String Functions - Code tracing / output and memory diagrams - 5m/9min; #2 Char Arrays vs Pointers - Debugging and analysis - 10m/18min; #3 String Manipulation - Function writing in C - 5m/9min; #4 Null Termination - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 String Functions - Code tracing / output and memory diagrams - 5m/9min; #6 Char Arrays vs Pointers - Debugging and analysis - 5m/9min; #7 String Manipulation - Function writing in C - 10m/18min; #8 Null Termination - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 String Functions - Code tracing / output and memory diagrams - 10m/18min; #10 Char Arrays vs Pointers - Debugging and analysis - 5m/9min; #11 String Manipulation - Function writing in C - 5m/9min; #12 Null Termination - Code tracing / output and memory diagrams - 10m/18min; #13 String Functions - Debugging and analysis - 5m/9min; #14 Char Arrays vs Pointers - Code tracing / output and memory diagrams - 10m/18min; #15 String Manipulation - Code tracing / output and memory diagrams - 5m/9min.

#### Structures (Weeks 17-18)

Outline: Wk17/18: Introduction and use of structures.

Quantitative focus: structure size with padding / alignment.

| Subtopic | Source | Problem solving (5 / 10 marks) | Theory |
|---|---|---|---|
| Struct Pointers *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 2 |
| Struct Definition | existing practice subtopic | 4 (2 / 2) | 1 |
| Nested Structures *(outline-unconfirmed)* | existing practice subtopic | 4 (3 / 1) | 1 |
| Member Access | existing practice subtopic | 3 (1 / 2) | 1 |

Slots: #1 Struct Pointers - Code tracing / output and memory diagrams - 5m/9min; #2 Struct Definition - Debugging and analysis - 10m/18min; #3 Nested Structures - Function writing in C - 5m/9min; #4 Member Access - Numeric reasoning: sizes, ranges, addresses - 10m/18min; #5 Struct Pointers - Code tracing / output and memory diagrams - 5m/9min; #6 Struct Definition - Debugging and analysis - 5m/9min; #7 Nested Structures - Function writing in C - 10m/18min; #8 Member Access - Numeric reasoning: sizes, ranges, addresses - 5m/9min; #9 Struct Pointers - Code tracing / output and memory diagrams - 10m/18min; #10 Struct Definition - Debugging and analysis - 5m/9min; #11 Nested Structures - Function writing in C - 5m/9min; #12 Member Access - Code tracing / output and memory diagrams - 10m/18min; #13 Struct Pointers - Debugging and analysis - 5m/9min; #14 Struct Definition - Code tracing / output and memory diagrams - 10m/18min; #15 Nested Structures - Code tracing / output and memory diagrams - 5m/9min.

## Review and publication workflow (existing Developer workflow, unchanged)

1. Author enters the question in Developer console > Question bank > New question (UNVERIFIED DRAFT).
2. A different Developer opens Verify..., confirms every checklist item (stem correct, in outline, solution correct, rubric sums to marks, difficulty appropriate, no duplicate, time reasonable, no answer leak) or requests changes.
3. Outline... marks it IN outline with the syllabus reference (week).
4. Publish - explicit click per question. Editing a published question creates a new draft version; the published one stays until the new one is verified and published.
5. Re-run `node scripts/auditQuestionBank.cjs studyguard docs/topic-exam/QUESTION_BANK_AUDIT.md` to see which topics reach the ready state.

## Pilot draft

A complete pilot set for **DSA > Arrays** (15 problem-solving + 5 theory, with model answers, worked solutions and rubrics; all numbers checked by `validateArraysDraft.cjs`) is in `backend/content-drafts/final-test/DSA_Arrays.draft.json`. It is a file only: UNVERIFIED, not imported, not published.
