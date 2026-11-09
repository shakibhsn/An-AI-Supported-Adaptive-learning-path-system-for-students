# Course-exam question bank - import package coverage (files only; NOTHING imported)
Generated from `studyguard` by a read-only query (ids only) and the course `assessment.json` files. Every item is a **draft**: it can only be loaded as UNVERIFIED / DRAFT / outline UNKNOWN, with no model solution attached. Coverage below assumes the questions were later VERIFIED and PUBLISHED (what the exam selector would see); it does not make them so.

Rules simulated: default exam (24 problem-solving x 5 + 16 short theory x 2), pool depth 2, all topics of the course, 200 random selections.

| Course | Problem solving | Short theory | Topics | Matched legacy ids | Problems | Needed (2x depth) PS/SA | Shortages over 200 selections | Per-topic PS supply (min-max) |
|---|---|---|---|---|---|---|---|---|
| DSA | 48 | 48 | 8 | 96/96 | 0 | 48 / 32 | 0/200 | PS 6-6, SA 6-6 |
| OOP | 60 | 60 | 10 | 120/120 | 0 | 48 / 32 | 0/200 | PS 6-6, SA 6-6 |
| SPL | 60 | 60 | 10 | 120/120 | 0 | 48 / 32 | 0/200 | PS 6-6, SA 6-6 |
| OS | 54 | 54 | 9 | 108/108 | 0 | 48 / 32 | 0/200 | PS 6-6, SA 6-6 |
| CA | 60 | 60 | 10 | 120/120 | 0 | 48 / 32 | 0/200 | PS 6-6, SA 6-6 |
| DBMS | 60 | 60 | 10 | 120/120 | 0 | 48 / 32 | 0/200 | PS 6-6, SA 6-6 |

Files: `backend/content-drafts/bank-import-package/<COURSE>.json` (UNVERIFIED drafts, ids only, no secrets). Loader: `scripts/importBankPackage.ts` (dry run by default; needs separate approval, the v2 tables, and an existing Developer account as author).
