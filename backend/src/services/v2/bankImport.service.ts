/**
 * Bulk loader for DRAFT exam questions. It can only ever create questions in the lowest-trust state: UNVERIFIED, DRAFT (not published),
 * outline UNKNOWN, no model solution attached. It goes through the normal question-bank service (same validation, duplicate check, audit),
 * so importing can never grant trust; verification and publication stay with the audited human workflow.
 * Idempotent: an item whose legacy question id or normalised text already exists is skipped, so a repeated run creates nothing new.
 */
import { Actor, QuestionType, Difficulty, createQuestion } from './questionBank.service';
import { SqlClient, ServiceError } from './sql';

export interface ImportItem {
  courseId: string; topicId: string; subtopic?: string | null; questionType: QuestionType; difficulty: Difficulty;
  marks: number; expectedMinutes: number; stem: string; rubric: unknown; expectedConcepts?: string[]; legacyPracticeQuestionId?: string | null;
}
export interface ImportReport { total: number; created: number; skippedExisting: number; failed: { index: number; code: string; message: string }[]; dryRun: boolean }

export async function importDrafts(db: SqlClient, actor: Actor, items: ImportItem[], o: { dryRun?: boolean } = {}): Promise<ImportReport> {
  const rep: ImportReport = { total: items.length, created: 0, skippedExisting: 0, failed: [], dryRun: !!o.dryRun };
  if (actor.role !== 'DEVELOPER' && actor.role !== 'ADMIN') throw new ServiceError('FORBIDDEN', 'Only a Developer or Admin can import draft questions.', 403);
  const legacy = new Set((await db.query<{ l: string }>(`SELECT "legacyPracticeQuestionId" l FROM "ExamQuestion" WHERE "legacyPracticeQuestionId" IS NOT NULL`)).map((r) => r.l));
  for (const [index, it] of items.entries()) {
    if (it.legacyPracticeQuestionId && legacy.has(it.legacyPracticeQuestionId)) { rep.skippedExisting++; continue; }
    if (o.dryRun) { rep.created++; continue; }
    try {
      await createQuestion(db, actor, { courseId: it.courseId, topicId: it.topicId, subtopic: it.subtopic ?? null, questionType: it.questionType, stem: it.stem, difficulty: it.difficulty,
        marks: it.marks, expectedMinutes: it.expectedMinutes, rubric: it.rubric, expectedConcepts: it.expectedConcepts, legacyPracticeQuestionId: it.legacyPracticeQuestionId ?? null });
      rep.created++;
    } catch (e) {
      if (e instanceof ServiceError && e.code === 'DUPLICATE_STEM') rep.skippedExisting++;
      else rep.failed.push({ index, code: e instanceof ServiceError ? e.code : 'ERROR', message: String((e as Error).message).slice(0, 200) });
    }
  }
  return rep;
}
