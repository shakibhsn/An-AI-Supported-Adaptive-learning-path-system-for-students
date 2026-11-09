/** Student directory (identity), multi-student / multi-assessment grants, duplicate and failure handling, monitor and history. In-memory PostgreSQL. */
import { check, rejects, withDb } from './harness';
import { dev1, dev2, fakeClock, seedPublished } from './fixtures';
import { MAX_BATCH_STUDENTS, batchGrant, expandItems, monitorGrants, searchStudents, studentTestingHistory } from '../../src/services/v2/testingAdmin.service';
import { revokeOverride } from '../../src/services/v2/testingExam.service';

withDb('Developer testing access: directory, batch grants, monitor (v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock(); const day = 86400_000;
  const mkUser = (id: string, name: string, sid: string, email: string) => raw.query(`INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ($1,$2,$3,$4,'SECRET-HASH',now())`, [id, name, sid, email]);
  await mkUser('dev1', 'Dev One', 'DEV1', 'dev1@uiu.test'); await mkUser('dev2', 'Dev Two', 'DEV2', 'dev2@uiu.test');
  await raw.query(`INSERT INTO "UserRole"(id,"userId",role,"updatedAt") VALUES ('r1','dev1','DEVELOPER',now()),('r2','dev2','DEVELOPER',now())`);
  await mkUser('a1', 'Ahmed Khan', '011221001', 'ahmed.khan@uiu.test'); await mkUser('a2', 'Ahmed Khan', '011221002', 'a.khan2@uiu.test'); await mkUser('a3', 'Ahmad Khan', '011221003', 'ahmad.khan@uiu.test');
  await mkUser('n1', 'No Id Student', '   ', 'noid@uiu.test');
  for (let i = 0; i < 60; i++) await mkUser('bulk' + i, 'Bulk Student ' + i, '0112' + String(30000 + i), `bulk${i}@uiu.test`);
  await seedPublished(sql, 'c1', ['t1', 't2'], 1, 0, 'ta');     // one published question per topic (also gives the grading-job fixture a question)
  const A = dev1, B = dev2;

  // ------------------------------------------------ directory
  await rejects(searchStudents(sql, { id: 'u1', role: 'STUDENT' as any }, { q: 'a' }), /FORBIDDEN/, 'directory: a student cannot use it');
  const exact = await searchStudents(sql, A, { q: '011221002' });
  check(exact.students[0].id === 'a2' && exact.total === 1, 'directory: an exact Student ID finds exactly that account');
  const part = await searchStudents(sql, A, { q: '01122100' });
  check(part.total === 3 && part.students.map((s) => s.id).sort().join() === 'a1,a2,a3', 'directory: a partial Student ID finds all matching accounts');
  const byName = await searchStudents(sql, A, { q: 'ahmed khan' });
  check(byName.total === 2 && byName.students.every((s) => s.name === 'Ahmed Khan') && new Set(byName.students.map((s) => s.studentId)).size === 2, 'directory: two students with the SAME name are both listed with different Student IDs and emails, so they can be told apart');
  check((await searchStudents(sql, A, { q: 'ahmad' })).students[0].id === 'a3', 'directory: a similar name is a different account');
  check((await searchStudents(sql, A, { q: 'a.khan2@uiu.test' })).students[0].id === 'a2', 'directory: search by registered email');
  check((await searchStudents(sql, A, { q: 'a.khan2' })).students[0].id === 'a2', 'directory: search by the login handle (the part of the email before @; there is no separate username column)');
  const none = await searchStudents(sql, A, { q: '%' });
  check(none.total === 0, 'directory: wildcard characters are searched literally (no accidental "match everything")');
  const pg1 = await searchStudents(sql, A, { q: 'Bulk', limit: 25, offset: 0 }), pg3 = await searchStudents(sql, A, { q: 'Bulk', limit: 25, offset: 50 });
  check(pg1.total === 60 && pg1.students.length === 25 && pg3.students.length === 10, 'directory: paging works over a long list (60 matches: 25 + 25 + 10)');
  const first = await searchStudents(sql, A, { q: '' }); check(first.total === 69 && first.students.length === 25, 'directory: with no search text it lists everyone, page by page (not limited to a small group)', String(first.total));
  const all = JSON.stringify(first.students) + JSON.stringify(byName.students);
  check(!/SECRET-HASH|passwordHash|token/i.test(all), 'directory: no password hash or token is ever returned');
  check(Object.keys(first.students[0]).sort().join() === 'email,id,name,notSelectableReason,registeredAt,role,selectable,studentId', 'directory: only the identification fields are returned');
  const dv = (await searchStudents(sql, A, { q: 'dev' })).students;
  check(dv.every((s) => !s.selectable) && /not testing students|own account/.test(dv.map((s) => s.notSelectableReason).join()), 'directory: Developer accounts (and your own) cannot be selected as testing students');
  const noId = (await searchStudents(sql, A, { q: 'noid' })).students[0];
  check(noId.id === 'n1' && noId.studentId === null && noId.selectable, 'directory: an account with no Student ID on record shows null (nothing is invented) and can still be found by name/email');

  // ------------------------------------------------ batch grants
  const exp = new Date(clock.now().getTime() + 3 * day);
  const items = [{ type: 'TOPIC_ASSESSMENT' as const, topicIds: ['t1', 't2'], difficulties: ['EASY' as const, 'MEDIUM' as const] }, { type: 'COURSE_EXAM' as const }];
  check(expandItems(items).length === 5 && expandItems([{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1', 't1'], difficulties: ['EASY', 'EASY'] }]).length === 1, 'plan: 2 topics x 2 levels + the course exam = 5 grants per student; repeats collapse');
  const ids = [{ userId: 'a1', expectedEmail: 'ahmed.khan@uiu.test', expectedStudentId: '011221001' }, { userId: 'a2', expectedEmail: 'a.khan2@uiu.test', expectedStudentId: '011221002' }];
  const r1 = await batchGrant(sql, A, { students: ids, courseId: 'c1', items, reason: 'demonstration with selected students', expiresAt: exp }, clock.now);
  check(r1.totals.students === 2 && r1.totals.granted === 2 && r1.totals.grantsCreated === 10 && r1.results.every((r) => r.status === 'GRANTED' && r.created.length === 5), 'batch: two selected students each receive their 5 grants, reported per student', JSON.stringify(r1.totals));
  const g1 = await sql.query<any>(`SELECT "studentId", "scopeType", "topicId", difficulty, "grantedById", status, "maxSessions" FROM "TestingOverride" ORDER BY "studentId"`);
  check(g1.length === 10 && new Set(g1.map((g) => g.studentId)).size === 2 && g1.every((g) => g.grantedById === 'dev1' && g.status === 'ACTIVE'), 'batch: only the selected students got grants, each recorded with the granting Developer');
  check(!g1.some((g) => g.studentId === 'a3' || g.studentId === 'n1'), 'batch: an unselected student with a similar name received nothing');
  const aud = (await sql.query<any>(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_GRANT'`))[0].n; check(aud === 10, 'batch: every grant is audited with the Developer identity (10 TESTING_GRANT entries)');
  // different grants for different students
  const r2 = await batchGrant(sql, A, { students: [{ userId: 'a3' }], courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1'], difficulties: ['HARD'] }], reason: 'a different grant for another student', expiresAt: exp }, clock.now);
  const a3g = await sql.query<any>(`SELECT "topicId", difficulty, "scopeType" FROM "TestingOverride" WHERE "studentId"='a3'`);
  check(r2.totals.grantsCreated === 1 && a3g.length === 1 && a3g[0].difficulty === 'HARD' && a3g[0].topicId === 't1', 'batch: a different student can receive a different assessment (one topic, Hard only); nothing else is unlocked');
  // duplicates
  const r3 = await batchGrant(sql, A, { students: ids, courseId: 'c1', items, reason: 'demonstration with selected students', expiresAt: exp }, clock.now);
  check(r3.totals.grantsCreated === 0 && r3.results.every((r) => r.status === 'ALREADY_ACTIVE' && r.alreadyActive.length === 5), 'batch: sending the same request again creates no duplicate grants (they are reported as already active)');
  check((await sql.query<any>(`SELECT count(*)::int n FROM "TestingOverride"`))[0].n === 11, 'batch: the grant table still has exactly the 11 grants');
  const r3b = await batchGrant(sql, A, { students: [ids[0]], courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1'], difficulties: ['EASY'] }], reason: 'another session when needed', expiresAt: exp, allowAnother: true }, clock.now);
  check(r3b.totals.grantsCreated === 1, 'batch: "create another" explicitly adds a second grant for the same assessment');
  // concurrent identical submissions (double click) cannot both create
  await mkUser('c1u', 'Concurrent One', '0119999', 'conc1@uiu.test');
  const par = await Promise.all([1, 2, 3].map(() => batchGrant(sql, A, { students: [{ userId: 'c1u' }], courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t2'], difficulties: ['HARD'] }], reason: 'double click protection test', expiresAt: exp }, clock.now)));
  check(par.reduce((n, r) => n + r.totals.grantsCreated, 0) === 1 && (await sql.query<any>(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId"='c1u'`))[0].n === 1, 'batch: three simultaneous identical submissions create exactly ONE grant');
  // identity mismatch, self, developer, unknown
  const r4 = await batchGrant(sql, A, { students: [{ userId: 'bulk1', expectedEmail: 'bulk1@uiu.test', expectedStudentId: '011230001' }, { userId: 'bulk2', expectedEmail: 'someone.else@uiu.test' }, { userId: 'bulk3', expectedStudentId: 'WRONG' }, { userId: 'dev1' }, { userId: 'dev2' }, { userId: 'ghost' }], courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1'], difficulties: ['EASY'] }], reason: 'identity checks in one request', expiresAt: exp }, clock.now);
  const by = Object.fromEntries(r4.results.map((r) => [r.userId, r]));
  check(by.bulk1.status === 'GRANTED' && by.bulk2.error?.code === 'IDENTITY_MISMATCH' && by.bulk3.error?.code === 'IDENTITY_MISMATCH', 'batch: a confirmed email / Student ID that does not belong to the selected account is refused for that student only');
  check(by.dev1.error?.code === 'SELF_GRANT' && by.dev2.error?.code === 'NOT_A_STUDENT' && by.ghost.error?.code === 'NOT_FOUND', 'batch: yourself, another Developer and an unknown account are refused with clear reasons');
  check(r4.totals.granted === 1 && r4.totals.failed === 5 && (await sql.query<any>(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId" IN ('bulk2','bulk3','dev1','dev2','ghost')`))[0].n === 0, 'batch: failed students have no grant at all; the successful student keeps theirs (partial success is reported per student)');
  // atomic per student
  const bad = await batchGrant(sql, A, { students: [{ userId: 'bulk4' }, { userId: 'bulk5' }], courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1'], difficulties: ['EASY'] }, { type: 'COURSE_EXAM', unverifiedPolicy: 'LISTED_ONLY', questionVersionIds: ['no-such-question'] }], reason: 'atomic failure check', expiresAt: exp }, clock.now);
  check(bad.totals.failed === 2 && bad.results.every((r) => r.error?.code === 'UNKNOWN_QUESTION') && (await sql.query<any>(`SELECT count(*)::int n FROM "TestingOverride" WHERE "studentId" IN ('bulk4','bulk5')`))[0].n === 0, 'batch: if one of a student\'s grants fails, none of that student\'s grants are left behind (no half-active access)');
  // whole-request validation
  await rejects(batchGrant(sql, A, { students: ids, courseId: 'c1', items, reason: 'short', expiresAt: exp }, clock.now), /REASON_REQUIRED/, 'batch: a missing reason rejects the whole request before anything is created');
  await rejects(batchGrant(sql, A, { students: ids, courseId: 'c1', items, reason: 'a valid long enough reason', expiresAt: new Date(clock.now().getTime() - 1000) }, clock.now), /INVALID_EXPIRY/, 'batch: an expiry in the past is refused');
  await rejects(batchGrant(sql, A, { students: ids, courseId: 'c1', items, reason: 'a valid long enough reason', expiresAt: new Date(clock.now().getTime() + 31 * day) }, clock.now), /INVALID_EXPIRY/, 'batch: more than 30 days is refused');
  await rejects(batchGrant(sql, A, { students: [], courseId: 'c1', items, reason: 'a valid long enough reason', expiresAt: exp }, clock.now), /NO_STUDENTS/, 'batch: no students selected is refused');
  await rejects(batchGrant(sql, A, { students: ids, courseId: 'c1', items: [], reason: 'a valid long enough reason', expiresAt: exp }, clock.now), /NO_ASSESSMENTS/, 'batch: no assessment selected is refused (nothing is unlocked by default)');
  await rejects(batchGrant(sql, A, { students: ids, courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1', 't-other'], difficulties: ['EASY'] }], reason: 'a valid long enough reason', expiresAt: exp }, clock.now), /INVALID_TOPIC/, 'batch: a topic from another course is refused');
  await rejects(batchGrant(sql, { id: 'u1', role: 'STUDENT' as any }, { students: ids, courseId: 'c1', items, reason: 'a valid long enough reason', expiresAt: exp }, clock.now), /FORBIDDEN/, 'batch: a student cannot grant');
  const many = Array.from({ length: MAX_BATCH_STUDENTS + 1 }, (_, i) => ({ userId: 'x' + i }));
  await rejects(batchGrant(sql, A, { students: many, courseId: 'c1', items, reason: 'a valid long enough reason', expiresAt: exp }, clock.now), /TOO_MANY_STUDENTS/, 'batch: the safety cap is 500 students per request (not 25-30); the 60-student directory list above was selectable');
  // bigger than 30: forty students at once
  const forty = await batchGrant(sql, A, { students: Array.from({ length: 40 }, (_, i) => ({ userId: 'bulk' + (10 + i) })), courseId: 'c1', items: [{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1'], difficulties: ['EASY'] }], reason: 'forty students in one go', expiresAt: exp }, clock.now);
  check(forty.totals.granted === 40 && forty.totals.failed === 0, 'batch: forty students are granted in one request (no 25-30 limit)');

  // ------------------------------------------------ monitor
  const attemptOf = (id: string, over: string, uid: string, status: string, pct: number | null) => raw.query(`INSERT INTO "TestingAssessmentAttempt"(id,"overrideId","userId","courseId","topicId",difficulty,"questionIds",status,percentage,score,"maxScore","completedAt") VALUES ($1,$2,$3,'c1','t1','EASY','[]',$4,$5,$5,100, CASE WHEN $4='completed' THEN now() ELSE NULL END)`, [id, over, uid, status, pct]);
  const grantOf = async (uid: string, topic: string | null, diff: string | null) => (await sql.query<any>(`SELECT id FROM "TestingOverride" WHERE "studentId"=$1 AND COALESCE("topicId",'')=COALESCE($2,'') AND COALESCE(difficulty,'')=COALESCE($3,'') ORDER BY "createdAt" LIMIT 1`, [uid, topic, diff]))[0].id;
  const gA1 = await grantOf('a1', 't1', 'EASY'), gA2 = await grantOf('a2', 't1', 'EASY'), gA2m = await grantOf('a2', 't2', 'MEDIUM'), gCe = await grantOf('a1', null, null);
  await attemptOf('att1', gA1, 'a1', 'in_progress', null); await attemptOf('att2', gA2, 'a2', 'completed', 85);
  await raw.query(`INSERT INTO "TestingExamAttempt"(id,"overrideId","studentId","courseId",status,"deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ('ex1',$1,'a1','c1','grading', now() + interval '1 hour','{}','[]',now())`, [gCe]);
  const qv = (await sql.query<any>(`SELECT id FROM "ExamQuestionVersion" ORDER BY id LIMIT 2`)).map((r) => r.id);
  await raw.query(`INSERT INTO "AnswerGradingJob"(id,"testingAttemptId","questionVersionId","answerText","maxMarks",status) VALUES ('j1','ex1',$1,'x',5,'NEEDS_REVIEW'),('j2','ex1',$2,'y',5,'QUEUED')`, [qv[0], qv[1]]);
  await revokeOverride(sql, A, gA2m, 'revoked for the monitor test', clock.now);
  const mon = await monitorGrants(sql, A, { courseId: 'c1', limit: 200 }, clock.now);
  const st = (id: string) => mon.rows.find((r) => r.overrideId === id)!;
  check(st(gA1).state === 'TESTING' && st(gA2).state === 'COMPLETED' && st(gA2m).state === 'REVOKED' && st(gCe).state === 'GRADING', 'monitor: not-started / testing / grading / completed / revoked states are derived from the real attempts');
  check(st(gA2).attempts[0].percentage === 85 && st(gA2).label === 'TESTING_SESSION - NOT COUNTED', 'monitor: the result is shown and labelled TESTING_SESSION - NOT COUNTED');
  check(st(gCe).attempts[0].kind === 'COURSE_EXAM' && st(gCe).attempts[0].needsReview === 1 && st(gCe).attempts[0].gradingPending === 1, 'monitor: pending and review-needed grading is visible for course-exam testing attempts');
  check(mon.counts.NOT_STARTED > 20 && mon.counts.TESTING === 1 && mon.counts.COMPLETED === 1 && mon.counts.REVOKED === 1 && mon.counts.GRADING === 1, 'monitor: summary counts per state', JSON.stringify(mon.counts));
  check((await monitorGrants(sql, A, { state: 'TESTING' }, clock.now)).rows.every((r) => r.state === 'TESTING') && (await monitorGrants(sql, A, { level: 'HARD' } as any, clock.now)) !== undefined, 'monitor: filter by state');
  check((await monitorGrants(sql, A, { difficulty: 'MEDIUM' }, clock.now)).rows.every((r) => r.difficulty === 'MEDIUM'), 'monitor: filter by level');
  check((await monitorGrants(sql, A, { scopeType: 'COURSE_EXAM' }, clock.now)).rows.every((r) => r.scopeType === 'COURSE_EXAM'), 'monitor: filter by course exam');
  const byStu = await monitorGrants(sql, A, { studentQuery: '011221002' }, clock.now); check(byStu.rows.length > 0 && byStu.rows.every((r) => r.student.id === 'a2'), 'monitor: filter by student (Student ID text)');
  check((await monitorGrants(sql, A, { limit: 5, offset: 0 }, clock.now)).rows.length === 5 && (await monitorGrants(sql, A, { limit: 5, offset: 5 }, clock.now)).rows[0].overrideId !== (await monitorGrants(sql, A, { limit: 5, offset: 0 }, clock.now)).rows[0].overrideId, 'monitor: paging');
  // expiry
  clock.advance(4 * day);
  const later = await monitorGrants(sql, A, { courseId: 'c1', limit: 200 }, clock.now);
  const gA3 = await grantOf('a3', 't1', 'HARD');
  check(later.rows.find((r) => r.overrideId === gA1)!.state === 'TESTING' && later.counts.EXPIRED > 20 && later.rows.find((r) => r.overrideId === gA3)!.state === 'EXPIRED', 'monitor: after the expiry time unused grants show EXPIRED (a started attempt stays TESTING)');
  const hist = await studentTestingHistory(sql, A, 'a1', clock.now);
  check(hist.student.id === 'a1' && hist.student.email === 'ahmed.khan@uiu.test' && hist.grants.length >= 6 && hist.grants.every((g) => g.student.id === 'a1') && !JSON.stringify(hist).includes('SECRET-HASH'), 'history: one student\'s full testing history with identity, only theirs, no credentials');
  await rejects(studentTestingHistory(sql, { id: 'u1', role: 'STUDENT' as any }, 'a1'), /FORBIDDEN/, 'history: a student cannot read it');
  await rejects(studentTestingHistory(sql, A, 'nobody'), /NOT_FOUND/, 'history: unknown account is 404');

  // ------------------------------------------------ official data untouched
  check((await sql.query<any>(`SELECT count(*)::int n FROM "AssessmentAttempt"`))[0].n === 0 && (await sql.query<any>(`SELECT count(*)::int n FROM "TopicMastery"`))[0].n === 0 && (await sql.query<any>(`SELECT count(*)::int n FROM "CourseExamResult"`))[0].n === 0, 'ISOLATION: no official attempt, mastery or course-exam result was created by any grant or testing record');
  void B;
});
