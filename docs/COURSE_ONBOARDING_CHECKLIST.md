# New CSE Course — Syllabus Audit Checklist

Use this **before** a course folder under `backend/src/data/courses/<folder>/` is seeded for students. A course is *not releasable* until every **Gate** item is ticked and the sign-off at the bottom is filled in.

Folder contract (from `courseDataLoader.ts`): `course.json` (required) + optional `diagnostic.json`, `practice.json`, `expanded.json`, `assessment.json`, `materials.json`. The loader accepts a course with only topics — passing the loader says nothing about completeness, which is why this checklist exists.

## A. Reference syllabus (Gate)
- [ ] Obtain the **authoritative outline** (university course outline / department syllabus). Save it in `docs/syllabi/<code>.md` with source and date.
- [ ] If none exists, record that fact and cross-check against ≥ 2 independent references (a standard textbook's table of contents + ACM/IEEE CS curriculum knowledge area or the GATE/NPTEL outline). Note which sections are "optional".
- [ ] Reviewer (a subject teacher, not the author) agrees the reference.

## B. Topic coverage map (Gate)
- [ ] Build a table: *syllabus unit → platform topic(s)*. Every syllabus unit maps to ≥ 1 topic; every topic maps to a unit.
- [ ] Classify each syllabus item: Complete / Partially Covered / Missing / Needs Verification. **No "Needs Verification" at release.**
- [ ] Explicitly list foundational concepts, advanced concepts, and practical/application topics; none of the three categories is empty.
- [ ] Course description in `course.json` makes no promise (e.g. "complexity", "design principles") that no topic delivers.
- [ ] The first topic is a true entry point (could a student with only the stated prerequisites start here?). Beware of courses that start mid-way (e.g. pointers with no control flow).
- [ ] Topic count sanity: compare against similar courses; a ≤ 8-topic course for a full-semester subject needs justification.
- [ ] Subtopics for each topic are **written down** (outside the question bank) and each has ≥ 1 assessment question (≥ 5 recommended; flag < 5).

## C. Prerequisite graph (Gate)
- [ ] Every `prerequisite` string exists as a topic name in the same course (loader only warns, it doesn't fail).
- [ ] No cycles.
- [ ] Each prerequisite is *genuinely required*, not just "taught earlier". Check each edge: "can a student attempt topic B without A?"
- [ ] Topics that really need two prerequisites are noted. The schema supports **one** parent (`prerequisiteTopicId`); pick the most blocking one and record the other in the coverage map.
- [ ] Entry topics (`prerequisite: null`) are legitimately introductory.
- [ ] Dead-end topics (nothing depends on them) are leaves for a reason, not forgotten dependencies.
- [ ] No near-duplicate topics; where subtopics overlap between topics, one is designated primary.

## D. Learning materials (Gate)
- [ ] ≥ 3 resources per topic with at least one **explanation** (article/doc) and one **video/playlist**.
- [ ] Every URL opens (manual check, dated) and the page/video **actually teaches that topic** — not a channel index, not a whole-course playlist unless a start video is given.
- [ ] No URL reused across topics unless it truly serves both; label matches destination.
- [ ] At least one practice resource per topic that targets that topic.
- [ ] Difficulty labels (BEGINNER/INTERMEDIATE/ADVANCED) consistent; durations only where known.
- [ ] No invented resources: every entry has a verifiable source.

## E. Question banks (Gate)
- [ ] **Diagnostic**: ≥ 1 question per topic; answer keys spread across A–D (no letter > ~40%), because diagnostic/practice questions are served in stored order.
- [ ] **Practice**: ≥ 3 per topic (all topics, none at 0).
- [ ] **Follow-up**: ≥ 5 per topic (the follow-up endpoint selects at course level; sparse banks make remediation re-tests meaningless).
- [ ] **Rolling practice** (`expanded.json`): EASY and HARD, plus MEDIUM if the engine expects it.
- [ ] **Assessment**: ≥ 30 per topic, 10 Easy / 10 Medium / 10 Hard, mix of MCQ / SHORT_ANSWER / PROBLEM_SOLVING; every subtopic ≥ 5; short/problem questions carry `expectedConcepts`.
- [ ] Automatic checks pass: no duplicate question text, every MCQ has 4 options with a valid `correctAnswer`, no unknown topic names (the seeder skips them with a warning — treat any warning as failure).
- [ ] Difficulty labels are real (Hard is genuinely harder), reviewed by a subject expert on a sample (≥ 10%).
- [ ] Factual review of every question that references code, formulae, or algorithm steps.

## F. Verification pass (Gate)
- [ ] Seed into a **scratch database**; confirm DB topic/question/material counts equal the JSON counts.
- [ ] One test student walks the whole learning path: diagnostic → weakest topic → materials → practice → follow-up → assessment → mastery update.
- [ ] Learning path ordering respects prerequisites.
- [ ] AI assistant answers a sample of topic questions without contradicting the course content.

## G. Release sign-off

| Item | Value |
|---|---|
| Course code / folder | |
| Reference syllabus (source, date) | |
| Reviewer (subject expert) | |
| Coverage map attached (`docs/syllabi/`) | ☐ |
| Missing-topic count at release (must be 0 core) | |
| Needs-Verification count (must be 0) | |
| Resources verified on (date) | |
| Sections A–F all ticked | ☐ |
| Approved by | |

## H. Suggested automation (not yet implemented)
A read-only script (`npm run audit:courses`) can enforce C, D (duplicates/channel-URL patterns), and E (counts, key distribution, subtopic ≥ 5) automatically for every folder under `data/courses/` and fail CI. The throwaway scripts used for this audit (inventory, key distribution, URL reuse) can serve as the starting point.
