/** Pure tests: course exam configuration and question selection. Run: npx tsx tests/v2/pure2.test.ts */
import { check, finish } from './harness';
import { DEFAULT_RULES, DEFAULT_STRUCTURE, totalMarks, totalQuestions, validateRules, workMinutes } from '../../src/services/v2/courseExamConfig';
import { PoolItem, mulberry32, selectQuestions } from '../../src/services/v2/courseExamSelection';
import { UNLOCK_THRESHOLDS } from '../../src/services/v2/courseExam.service';
import { ASSESSMENT_CONFIG } from '../../src/services/assessment.service';

// ---- the owner's defaults
check(totalQuestions(DEFAULT_STRUCTURE) === 40 && totalMarks(DEFAULT_STRUCTURE) === 152, 'default structure: 40 questions, 152 marks (24 x 5 + 16 x 2)');
check(workMinutes(DEFAULT_STRUCTURE) === 108 && DEFAULT_RULES.durationSeconds === 7200, 'default expected work 108 min inside a 120 min exam');
const rep = validateRules(DEFAULT_RULES);
check(rep.errors.length === 0 && rep.warnings.length === 0 && rep.bufferPercent === 10, 'the defaults validate with a 10% buffer and no warning', JSON.stringify(rep));
check(DEFAULT_RULES.passPercentage === 80 && DEFAULT_RULES.maxAttempts === 3 && DEFAULT_RULES.cooldownHours === 24 && DEFAULT_RULES.minPoolDepth === 2 && DEFAULT_RULES.enabled === false, 'defaults: pass 80%, 3 attempts, 24 h cooldown, pool depth 2, disabled until enabled');
// ---- timing rule
check(validateRules({ ...DEFAULT_RULES, durationSeconds: 5400 }).errors.some((e) => /exceeds the duration/.test(e)), 'error when expected work (108 min) exceeds the duration (90 min)');
check(validateRules({ ...DEFAULT_RULES, durationSeconds: 6600 }).warnings.length === 1 && validateRules({ ...DEFAULT_RULES, durationSeconds: 6600 }).errors.length === 0, 'warning (not error) when the margin is under 10% (110 min)');
check(validateRules({ ...DEFAULT_RULES, durationSeconds: 100 }).errors.some((e) => /between 10 minutes and 6 hours/.test(e)), 'duration bounds are enforced');
check(validateRules({ ...DEFAULT_RULES, structure: { sections: [...DEFAULT_STRUCTURE.sections, { type: 'CODING' as any, count: 1, marksEach: 10, expectedMinutes: 20 }] } }).errors.some((e) => /coding questions are not part of Course Exam v1/.test(e)), 'a coding section is rejected (out of scope for v1)');
check(validateRules({ ...DEFAULT_RULES, structure: { sections: [{ type: 'MCQ' as any, count: 10, marksEach: 1, expectedMinutes: 1 }] } }).errors.some((e) => /unsupported type/.test(e)), 'an MCQ section is rejected in v1');
check(validateRules({ ...DEFAULT_RULES, structure: { sections: [DEFAULT_STRUCTURE.sections[0], DEFAULT_STRUCTURE.sections[0]] } }).errors.some((e) => /only one section/.test(e)), 'a question type cannot appear in two sections');
check(validateRules({ ...DEFAULT_RULES, passPercentage: 0 }).errors.length > 0 && validateRules({ ...DEFAULT_RULES, maxAttempts: 0 }).errors.length > 0, 'pass percentage and attempts are range-checked');
check(UNLOCK_THRESHOLDS.easy === ASSESSMENT_CONFIG.EASY_PASS_THRESHOLD && UNLOCK_THRESHOLDS.medium === ASSESSMENT_CONFIG.MEDIUM_PASS_THRESHOLD && UNLOCK_THRESHOLDS.easy === 80 && UNLOCK_THRESHOLDS.medium === 85, 'unlock thresholds equal the existing Topic Assessment thresholds (Easy 80, Medium 85)');

// ---- selection
const topics = ['t1', 't2', 't3', 't4'];
const mk = (type: string, marks: number, per: number, tag = ''): PoolItem[] => topics.flatMap((t) => Array.from({ length: per }, (_, i) => ({ versionId: `v-${type}-${t}-${i}${tag}`, questionId: `q-${type}-${t}-${i}${tag}`, topicId: t, questionType: type, marks, stemHash: `h-${type}-${t}-${i}${tag}`, expectedMinutes: 2 })));
const pool = [...mk('PROBLEM_SOLVING', 5, 12), ...mk('SHORT_ANSWER', 2, 8)];   // 48 PS, 32 SA = exactly 2x depth
const rules = { structure: DEFAULT_STRUCTURE, minPoolDepth: 2 };
const s = selectQuestions(pool, rules, topics, new Set(), mulberry32(1));
check(s.shortages.length === 0 && s.picked.length === 40, 'a 2x-deep pool yields the full 40 questions without shortage', JSON.stringify(s.shortages));
check(s.picked.filter((p) => p.questionType === 'PROBLEM_SOLVING').length === 24 && s.picked.filter((p) => p.questionType === 'SHORT_ANSWER').length === 16, 'exactly 24 problem-solving and 16 short-theory questions');
check(s.picked.reduce((m, p) => m + p.marks, 0) === 152, 'the selected marks total 152');
check(new Set(s.picked.map((p) => p.questionId)).size === 40 && new Set(s.picked.map((p) => p.stemHash)).size === 40, 'no duplicate question or duplicate text');
const ps = (t: string) => s.picked.filter((p) => p.topicId === t && p.questionType === 'PROBLEM_SOLVING').length;
check(topics.every((t) => ps(t) === 6), 'problem-solving questions are balanced across topics (24 / 4 = 6 each)');
check(topics.every((t) => s.picked.filter((p) => p.topicId === t && p.questionType === 'SHORT_ANSWER').length === 4), 'short-theory questions are balanced across topics (16 / 4 = 4 each)');
const again = selectQuestions(pool, rules, topics, new Set(), mulberry32(1));
check(JSON.stringify(again.picked.map((p) => p.versionId)) === JSON.stringify(s.picked.map((p) => p.versionId)), 'the same seed gives the same exam (reproducible)');
const other = selectQuestions(pool, rules, topics, new Set(), mulberry32(2));
check(JSON.stringify(other.picked.map((p) => p.versionId)) !== JSON.stringify(s.picked.map((p) => p.versionId)), 'a different seed gives a different exam');
const seen = new Set(s.picked.map((p) => p.versionId));
const s2 = selectQuestions(pool, rules, topics, seen, mulberry32(3));
check(s2.picked.every((p) => !seen.has(p.versionId)), 'a retake prefers questions not seen before (48/32 pool leaves 24/16 unseen)');
check(selectQuestions(pool.slice(0, 30), rules, topics, new Set(), mulberry32(1)).shortages.some((x) => x.reason === 'NOT_ENOUGH_QUESTIONS'), 'too few questions are reported as a shortage (never a smaller exam)');
const shallow = selectQuestions([...mk('PROBLEM_SOLVING', 5, 7), ...mk('SHORT_ANSWER', 2, 5)], rules, topics, new Set(), mulberry32(1));
check(shallow.shortages.length === 2 && shallow.shortages.every((x) => x.reason === 'POOL_TOO_SHALLOW'), 'a pool that fills the exam but is shallower than 2x is flagged POOL_TOO_SHALLOW');
const wrongMarks = selectQuestions(pool.map((p) => ({ ...p, marks: p.questionType === 'PROBLEM_SOLVING' ? 3 : p.marks })), rules, topics, new Set(), mulberry32(1));
check(wrongMarks.shortages.some((x) => x.type === 'PROBLEM_SOLVING'), 'questions whose marks differ from the section marks are not eligible');
const dup = selectQuestions([...pool, ...pool.map((p) => ({ ...p, versionId: p.versionId + 'd', questionId: p.questionId + 'd' }))], rules, topics, new Set(), mulberry32(1));
check(new Set(dup.picked.map((p) => p.stemHash)).size === dup.picked.length, 'duplicate text under a different question id is not served twice');
const uneven = selectQuestions([...mk('PROBLEM_SOLVING', 5, 12).filter((p) => p.topicId !== 't4' || +p.versionId.slice(-1) < 2), ...mk('SHORT_ANSWER', 2, 8)], { structure: { sections: [DEFAULT_STRUCTURE.sections[0]] }, minPoolDepth: 1 }, topics, new Set(), mulberry32(4));
check(uneven.picked.length === 24 && (uneven.perTopic.t4 ?? 0) <= 6, 'when one topic is thin, the others fill in (still 24 questions)', JSON.stringify(uneven.perTopic));
check(selectQuestions(pool, rules, ['t1', 't2'], new Set(), mulberry32(1)).picked.every((p) => ['t1', 't2'].includes(p.topicId)), 'only the configured topics are used');
finish('v2 pure logic: course exam configuration and selection');
