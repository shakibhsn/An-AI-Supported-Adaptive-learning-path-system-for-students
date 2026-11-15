/**
 * Import of the Topic FINAL TEST draft questions (content-drafts/final-test/drafts/ALL_DRAFTS.json), separate from the old practice-pool package loader
 * (bankImport.service / scripts/importBankPackage.ts), which must never be used for these drafts.
 *
 * planDraftImport : READ-ONLY. Predicts, question by question, exactly what an import would do, using the SAME validation and the SAME per-course
 *                   duplicate fingerprint as questionBank.createQuestion; also checks course / topic references and similarity to practice questions.
 * applyDraftImport: writes, through questionBank.createQuestion only, so every question lands UNVERIFIED / DRAFT / outline UNKNOWN with an UNVERIFIED
 *                   model solution, is audited, and can never be verified by its own author. Idempotent: what already exists is skipped.
 * Neither function verifies, sets an outline status, or publishes anything.
 */
import { Actor, QuestionType, Difficulty, checkVersionInput, createQuestion, stemHashOf } from './questionBank.service';
import { normalizeText } from './rubric';
import { ServiceError, SqlClient } from './sql';

export interface DraftQuestion { questionType: string; subtopic?: string | null; difficulty: string; marks: number; expectedMinutes: number; stem: string; modelAnswer?: string; workedSolution?: string | null; rubric: unknown }
export interface DraftPackage { status: string; topics: { course: string; topic: string; questions: DraftQuestion[] }[] }
/** Flags from the read-only inventory (content-drafts/final-test/drafts/INVENTORY.json), keyed by draft id. */
export interface InventoryFlags { [id: string]: { qualityFlags: number; topicLevelDecision: boolean; subtopicUnconfirmed: boolean } }

export type PlanStatus = 'IMPORTABLE' | 'DUPLICATE_IN_BANK' | 'DUPLICATE_IN_PACKAGE' | 'DUPLICATE_OF_PRACTICE' | 'INVALID' | 'MISSING_FIELDS' | 'UNKNOWN_COURSE' | 'UNKNOWN_TOPIC';
export interface PlanRow {
  id: string; course: string; topic: string; number: number; kind: 'theory' | 'problem-solving'; status: PlanStatus; problems: string[];
  needsOutlineDecision: boolean; qualityFlags: number; similarToPractice: number | null; courseId: string | null; topicId: string | null;
}
export interface Plan { rows: PlanRow[]; summary: Record<string, number> }

const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const draftId = (course: string, topic: string, n: number) => `${course}-${slug(topic)}-${String(n).padStart(2, '0')}`;
const grams = (s: string) => { const w = normalizeText(s).split(' '); const g = new Set<string>(); for (let i = 0; i + 2 < w.length; i++) g.add(w.slice(i, i + 3).join(' ')); return g; };
const jac = (a: Set<string>, b: Set<string>) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };
/** At or above this word-trigram similarity a draft is reported as close to a practice question (the reviewer must make sure it does not leak a practice answer). */
export const PRACTICE_SIMILARITY = 0.6;

export async function planDraftImport(db: SqlClient, pkg: DraftPackage, inventory: InventoryFlags = {}): Promise<Plan> {
  if (!/DRAFT/i.test(pkg.status) || !/UNVERIFIED/i.test(pkg.status)) throw new ServiceError('NOT_A_DRAFT_PACKAGE', 'The package is not marked DRAFT / UNVERIFIED.', 400);
  const courses = await db.query<{ id: string; code: string }>(`SELECT id, code FROM "Course"`);
  const C = new Map(courses.map((c) => [c.code.toUpperCase(), c.id]));
  const topics = await db.query<{ id: string; courseId: string; name: string }>(`SELECT id, "courseId", name FROM "Topic"`);
  const T = new Map(topics.map((t) => [`${t.courseId}|${t.name}`, t.id]));
  const bank = await db.query<{ courseId: string; stemHash: string }>(`SELECT q."courseId", v."stemHash" FROM "ExamQuestionVersion" v JOIN "ExamQuestion" q ON q.id=v."questionId"`).catch(() => [] as { courseId: string; stemHash: string }[]);
  const inBank = new Set(bank.map((b) => `${b.courseId}|${b.stemHash}`));
  const practice = await db.query<{ topicId: string; question: string }>(`SELECT "topicId", question FROM "PracticeQuestion"`);
  const P = new Map<string, { norm: string; g: Set<string> }[]>();
  for (const p of practice) (P.get(p.topicId) ?? P.set(p.topicId, []).get(p.topicId)!).push({ norm: normalizeText(p.question), g: grams(p.question) });

  const rows: PlanRow[] = []; const seen = new Set<string>();
  for (const t of pkg.topics) t.questions.forEach((q, i) => {
    const id = draftId(t.course, t.topic, i + 1);
    const f = inventory[id];
    const kind = q.questionType === 'PROBLEM_SOLVING' ? 'problem-solving' as const : 'theory' as const;
    const courseId = C.get(String(t.course).toUpperCase()) ?? null;
    const topicId = courseId ? T.get(`${courseId}|${t.topic}`) ?? null : null;
    const row: PlanRow = { id, course: t.course, topic: t.topic, number: i + 1, kind, status: 'IMPORTABLE', problems: [], needsOutlineDecision: !!(f && (f.topicLevelDecision || f.subtopicUnconfirmed)), qualityFlags: f?.qualityFlags ?? 0, similarToPractice: null, courseId, topicId };
    const missing = ['questionType', 'difficulty', 'marks', 'expectedMinutes', 'stem', 'rubric'].filter((k) => (q as any)[k] === undefined || (q as any)[k] === null || (q as any)[k] === '');
    if (!q.modelAnswer || !String(q.modelAnswer).trim()) missing.push('modelAnswer (the grader\'s reference)');
    if (missing.length) { row.status = 'MISSING_FIELDS'; row.problems.push('missing: ' + missing.join(', ')); rows.push(row); return; }
    if (q.questionType !== 'PROBLEM_SOLVING' && q.questionType !== 'SHORT_ANSWER') { row.status = 'INVALID'; row.problems.push(`question type ${q.questionType} is not a written Final Test type`); rows.push(row); return; }
    const errs = checkVersionInput({ stem: q.stem, difficulty: q.difficulty as Difficulty, marks: q.marks, expectedMinutes: q.expectedMinutes, rubric: q.rubric }, q.questionType as QuestionType);
    if (errs.length) { row.status = 'INVALID'; row.problems.push(...errs); rows.push(row); return; }
    if (!courseId) { row.status = 'UNKNOWN_COURSE'; row.problems.push(`no course with code ${t.course}`); rows.push(row); return; }
    if (!topicId) { row.status = 'UNKNOWN_TOPIC'; row.problems.push(`no topic named "${t.topic}" in ${t.course}`); rows.push(row); return; }
    const hash = stemHashOf(q.stem);
    if (inBank.has(`${courseId}|${hash}`)) { row.status = 'DUPLICATE_IN_BANK'; row.problems.push('the same text already exists in this course\'s question bank (would be skipped)'); rows.push(row); return; }
    if (seen.has(`${courseId}|${hash}`)) { row.status = 'DUPLICATE_IN_PACKAGE'; row.problems.push('the same text appears earlier in this package'); rows.push(row); return; }
    seen.add(`${courseId}|${hash}`);
    const n = normalizeText(q.stem), g = grams(q.stem);
    let best = 0; let exact = false;
    for (const p of P.get(topicId) || []) { if (p.norm === n) exact = true; const s = jac(g, p.g); if (s > best) best = s; }
    if (exact) { row.status = 'DUPLICATE_OF_PRACTICE'; row.problems.push('identical to a practice question of this topic (students may already know the answer)'); rows.push(row); return; }
    if (best >= PRACTICE_SIMILARITY) { row.similarToPractice = Math.round(best * 100) / 100; row.problems.push(`close to a practice question (similarity ${row.similarToPractice}); the reviewer must check for answer leakage`); }
    rows.push(row);
  });
  const summary: Record<string, number> = { total: rows.length };
  for (const r of rows) summary[r.status] = (summary[r.status] || 0) + 1;
  summary.needsOutlineDecision = rows.filter((r) => r.needsOutlineDecision).length;
  summary.withQualityFlags = rows.filter((r) => r.qualityFlags > 0).length;
  summary.similarToPractice = rows.filter((r) => r.similarToPractice !== null).length;
  summary.requireHumanReview = rows.filter((r) => r.status === 'IMPORTABLE').length;   // every importable draft still needs a human reviewer
  return { rows, summary };
}

export interface ApplyOptions { only?: (r: PlanRow) => boolean }
export interface ApplyReport { considered: number; created: number; skipped: number; failed: { id: string; code: string; message: string }[]; createdIds: string[] }

/** Imports the IMPORTABLE rows of a plan (optionally a subset). Every write goes through createQuestion. A duplicate found at write time is skipped, never overwritten. */
export async function applyDraftImport(db: SqlClient, actor: Actor, pkg: DraftPackage, plan: Plan, o: ApplyOptions = {}): Promise<ApplyReport> {
  if (actor.role !== 'DEVELOPER' && actor.role !== 'ADMIN') throw new ServiceError('FORBIDDEN', 'Only a Developer or Admin can import draft questions.', 403);
  const byId = new Map<string, DraftQuestion>();
  for (const t of pkg.topics) t.questions.forEach((q, i) => byId.set(draftId(t.course, t.topic, i + 1), q));
  const rep: ApplyReport = { considered: 0, created: 0, skipped: 0, failed: [], createdIds: [] };
  for (const r of plan.rows) {
    if (o.only && !o.only(r)) continue;
    rep.considered++;
    if (r.status !== 'IMPORTABLE' || !r.courseId || !r.topicId) { rep.skipped++; continue; }
    const q = byId.get(r.id)!;
    try {
      await createQuestion(db, actor, {
        courseId: r.courseId, topicId: r.topicId, subtopic: q.subtopic ?? null, questionType: q.questionType as QuestionType, stem: q.stem, difficulty: q.difficulty as Difficulty,
        marks: q.marks, expectedMinutes: q.expectedMinutes, rubric: q.rubric,
        // the grader's reference; stored with solutionStatus UNVERIFIED (a human must verify the solution separately)
        workedSolution: { modelAnswer: q.modelAnswer, workedSolution: q.workedSolution ?? null, source: 'AI-drafted Final Test draft ' + r.id, status: 'UNVERIFIED' },
      });
      rep.created++; rep.createdIds.push(r.id);
    } catch (e) {
      if (e instanceof ServiceError && e.code === 'DUPLICATE_STEM') rep.skipped++;
      else rep.failed.push({ id: r.id, code: e instanceof ServiceError ? e.code : 'ERROR', message: String((e as Error).message).slice(0, 200) });
    }
  }
  return rep;
}
