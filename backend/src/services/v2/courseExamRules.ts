/** Shared, read-only pieces used by BOTH the official course exam and the testing sessions (neutral module: touches CourseExamConfig only). */
import { SqlClient } from './sql';
import { CourseExamRules, DEFAULT_RULES, ExamStructure } from './courseExamConfig';

export interface ServedQuestion { position: number; versionId: string; questionId: string; topicId: string; type: string; marks: number; stem: string; options: unknown; rubric: unknown; solutionStatus: string; workedSolution: unknown }

export async function getRules(db: SqlClient, courseId: string): Promise<{ rules: CourseExamRules; exists: boolean }> {
  const r = await db.query<any>(`SELECT enabled,"durationSeconds","passPercentage",structure,"maxAttempts","cooldownHours","reviewMode","minPoolDepth" FROM "CourseExamConfig" WHERE "courseId"=$1`, [courseId]);
  if (!r.length) return { rules: { ...DEFAULT_RULES, enabled: false }, exists: false };
  const x = r[0];
  return { exists: true, rules: { enabled: x.enabled, durationSeconds: x.durationSeconds, passPercentage: x.passPercentage, structure: x.structure as ExamStructure, maxAttempts: x.maxAttempts, cooldownHours: x.cooldownHours, reviewMode: x.reviewMode, minPoolDepth: x.minPoolDepth } };
}
