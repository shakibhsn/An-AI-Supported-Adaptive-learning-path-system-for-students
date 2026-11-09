-- Rollback for 20261109090000_coding: removes ONLY the three new tables (children first). No existing table is touched.
DROP TABLE IF EXISTS "CodeSubmission";
DROP TABLE IF EXISTS "CodingTestCase";
DROP TABLE IF EXISTS "CodingProblem";
