/** M6: individual TOPIC_FINAL testing grants (grant, batch, scope rules, revoke, extend, monitor) and the M6 database constraints. In-memory PostgreSQL. */
import { check, rejects, withDb } from './harness';
import { dev1, fakeClock } from './fixtures';
import { batchGrant, expandItems, monitorGrants } from '../../src/services/v2/testingAdmin.service';
import { extendOverride, grantOverride, revokeOverride } from '../../src/services/v2/testingExam.service';
import { startTestingFinal } from '../../src/services/testingFinal.service';

withDb('Topic Final Test testing grants (M6, v2, in-memory PostgreSQL)', async ({ sql, raw }) => {
  const clock = fakeClock(); const day = 86400_000; const now = () => clock.now();
  await raw.query(`INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ('dev1','Dev One','DEV1','dev1@uiu.test','h',now())`);
  await raw.query(`INSERT INTO "UserRole"(id,"userId",role,"updatedAt") VALUES ('r1','dev1','DEVELOPER',now())`);
  const exp = (d = 1) => new Date(clock.t + d * day);
  const reason = 'Final Test check with the student';

  // ---- constraints (M6)
  const ins = (scope: string, topic: string | null, diff: string | null, pol = 'NONE') => raw.query(`INSERT INTO "TestingOverride"(id,"studentId","grantedById","courseId","scopeType","topicId",difficulty,reason,"expiresAt","unverifiedPolicy") VALUES (gen_random_uuid()::text,'u1','dev1','c1',$1,$2,$3,'a long enough reason',now()+interval '1 day',$4)`, [scope, topic, diff, pol]);
  let ok = true; try { await ins('TOPIC_FINAL', 't1', null); } catch { ok = false; } check(ok, 'DB (M6): a TOPIC_FINAL row with a topic and no level is accepted');
  await rejects(ins('TOPIC_FINAL', 't1', 'HARD'), /TO_scope_fields_chk/, 'DB (M6): a TOPIC_FINAL row with a level is rejected');
  await rejects(ins('TOPIC_FINAL', null, null), /TO_scope_fields_chk/, 'DB (M6): a TOPIC_FINAL row without a topic is rejected');
  await rejects(ins('TOPIC_FINAL', 't1', null, 'LISTED_ONLY'), /TO_unverified_chk/, 'DB (M6): unverified questions stay impossible on a TOPIC_FINAL grant');
  await rejects(ins('SOMETHING_ELSE', 't1', null), /TO_scope_chk/, 'DB (M6): an unknown scope is still rejected');
  ok = true; try { await ins('TOPIC_ASSESSMENT', 't1', 'EASY'); await ins('COURSE_EXAM', null, null); } catch { ok = false; } check(ok, 'DB (M6): the existing TOPIC_ASSESSMENT and COURSE_EXAM shapes are still accepted');
  await raw.query(`DELETE FROM "TestingOverride"`);

  // ---- single grant: scoping rules
  const g1 = await grantOverride(sql, dev1, { studentId: 'u1', courseId: 'c1', scopeType: 'TOPIC_FINAL', topicId: 't1', reason, expiresAt: exp() }, now);
  check(!!g1.overrideId, 'GRANT: one student gets the Final Test of one topic');
  await rejects(grantOverride(sql, dev1, { studentId: 'u1', courseId: 'c1', scopeType: 'TOPIC_FINAL', topicId: 't1', difficulty: 'HARD', reason, expiresAt: exp() }, now), /SCOPE_FIELDS/, 'GRANT: a Final Test grant cannot carry a level');
  await rejects(grantOverride(sql, dev1, { studentId: 'u1', courseId: 'c1', scopeType: 'TOPIC_FINAL', topicId: 't4', reason, expiresAt: exp() }, now), /INVALID_TOPIC/, 'GRANT: a topic of another course is refused (course + topic scoping)');
  await rejects(grantOverride(sql, dev1, { studentId: 'u1', courseId: 'c1', scopeType: 'TOPIC_FINAL', topicId: null, reason, expiresAt: exp() }, now), /SCOPE_FIELDS/, 'GRANT: a Final Test grant needs a topic');
  const audit = await raw.query(`SELECT after FROM "AuditLog" WHERE action='TESTING_GRANT' AND "entityId"=$1`, [g1.overrideId]);
  check(audit.rows.length === 1 && audit.rows[0].after.scopeType === 'TOPIC_FINAL' && audit.rows[0].after.topicId === 't1', 'AUDIT: the grant is logged with its scope and topic');

  // ---- batch: Easy/Medium/Hard behaviour preserved + Final Test per topic
  const plan = expandItems([{ type: 'TOPIC_ASSESSMENT', topicIds: ['t1', 't2'], difficulties: ['EASY', 'HARD'] }, { type: 'TOPIC_FINAL', topicIds: ['t1', 't2', 't1'] }]);
  check(plan.length === 6 && plan.filter((p) => p.scopeType === 'TOPIC_FINAL').map((p) => p.topicId).join() === 't1,t2' && plan.filter((p) => p.scopeType === 'TOPIC_ASSESSMENT').length === 4, 'BATCH: 2 topics x (Easy, Hard) + 2 Final Tests = 6 grants (duplicates collapsed)');
  const b = await batchGrant(sql, dev1, { students: [{ userId: 'u1' }, { userId: 'u2' }], courseId: 'c1', items: [{ type: 'TOPIC_FINAL', topicIds: ['t1', 't2'] }], reason, expiresAt: exp() }, now);
  const u1 = b.results.find((r) => r.userId === 'u1')!, u2 = b.results.find((r) => r.userId === 'u2')!;
  check(u1.alreadyActive.length === 1 && u1.alreadyActive[0].topicId === 't1' && u1.created.length === 1 && u1.created[0].topicId === 't2', 'BATCH: an identical active Final Test grant is not duplicated; the other topic is granted');
  check(u2.created.length === 2 && u2.created.every((c) => c.scopeType === 'TOPIC_FINAL'), 'BATCH: several students are granted independently');
  const easy = await grantOverride(sql, dev1, { studentId: 'u3', courseId: 'c1', scopeType: 'TOPIC_ASSESSMENT', topicId: 't1', difficulty: 'EASY', reason, expiresAt: exp() }, now);
  check(!!easy.overrideId, 'COMPATIBILITY: an Easy grant still works exactly as before');

  // ---- start: wrong student, wrong scope, and the topic always comes from the grant
  const calls: { user: string; topic: string; opts: any }[] = [];
  const starter = async (user: string, topic: string, opts: any) => { calls.push({ user, topic, opts }); const id = 'ex' + calls.length; await raw.query(`INSERT INTO "ExamAttempt"(id,"userId","topicId","attemptNumber","isDevTest",status,"startedAt","deadlineAt","configSnapshot","servedQuestions","updatedAt") VALUES ($1,$2,$3,1,true,'in_progress',now(),now()+interval '1 hour',$4::jsonb,'[]'::jsonb,now())`, [id, user, topic, JSON.stringify({ testingOverrideId: opts.testingOverrideId })]); return { ok: true as const, attemptId: id, resumed: false }; };
  await rejects(startTestingFinal(sql, 'u2', g1.overrideId, now, starter), /NOT_FOUND/, 'START: another student cannot use this grant');
  await rejects(startTestingFinal(sql, 'u3', easy.overrideId, now, starter), /WRONG_SCOPE/, 'START: an Easy grant cannot start a Final Test');
  const s1 = await startTestingFinal(sql, 'u1', g1.overrideId, now, starter);
  check(!s1.resumed && calls.length === 1 && calls[0].topic === 't1' && calls[0].opts.isDevTest === true && calls[0].opts.skipUnlock === true && calls[0].opts.testingOverrideId === g1.overrideId, 'START: the attempt is for the grant\'s own topic, isolated (isDevTest) and linked to the grant');
  const again = await startTestingFinal(sql, 'u1', g1.overrideId, now, starter);
  check(again.resumed && again.attemptId === s1.attemptId && calls.length === 1, 'START: pressing Start again resumes the same attempt (no second session used)');
  const o1 = (await raw.query(`SELECT status,"sessionsUsed" FROM "TestingOverride" WHERE id=$1`, [g1.overrideId])).rows[0];
  check(o1.sessionsUsed === 1 && o1.status === 'EXHAUSTED', 'START: the session is counted once; a 1-session grant is then used up');
  check((await raw.query(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_FINAL_START' AND "entityId"=$1`, [s1.attemptId])).rows[0].n === 1, 'AUDIT: the start is logged');

  // ---- monitor
  await raw.query(`UPDATE "ExamAttempt" SET status='completed', "submittedAt"=now(), percentage=72 WHERE id=$1`, [s1.attemptId]);
  const mon = await monitorGrants(sql, dev1, { scopeType: 'TOPIC_FINAL' }, now);
  const row = mon.rows.find((r) => r.overrideId === g1.overrideId)!;
  check(mon.rows.every((r) => r.scopeType === 'TOPIC_FINAL') && row.state === 'COMPLETED' && row.attempts.length === 1 && row.attempts[0].kind === 'FINAL_TEST' && row.attempts[0].percentage === 72, 'MONITOR: Final Test grants can be filtered and show their attempt and result');
  check((await startTestingFinal(sql, 'u1', g1.overrideId, now, starter).catch((e) => e.code)) === 'OVERRIDE_EXHAUSTED', 'START: a used-up grant cannot start a new attempt');

  // ---- revoke / extend / re-grant
  const g2 = u2.created.find((c) => c.topicId === 't1')!.overrideId;
  await revokeOverride(sql, dev1, g2, 'demonstration finished', now);
  check((await startTestingFinal(sql, 'u2', g2, now, starter).catch((e) => e.code)) === 'OVERRIDE_REVOKED', 'REVOKE: a revoked Final Test grant cannot start');
  await rejects(extendOverride(sql, dev1, g2, exp(2), 'more time please', now), /OVERRIDE_REVOKED/, 'EXTEND: a revoked grant cannot be revived');
  const g3 = u2.created.find((c) => c.topicId === 't2')!.overrideId;
  clock.advance(2 * day);
  check((await startTestingFinal(sql, 'u2', g3, now, starter).catch((e) => e.code)) === 'OVERRIDE_EXPIRED', 'EXPIRE: an expired grant cannot start');
  check((await raw.query(`SELECT status FROM "TestingOverride" WHERE id=$1`, [g3])).rows[0].status === 'EXPIRED', 'EXPIRE: the grant is marked EXPIRED');
  const ext = await extendOverride(sql, dev1, g3, exp(1), 'student needs another day', now);
  check(ext.status === 'ACTIVE', 'EXTEND: an expired grant with attempts left becomes ACTIVE with the new expiry');
  await rejects(extendOverride(sql, dev1, g3, exp(31), 'too long a period', now), /INVALID_EXPIRY/, 'EXTEND: at most 30 days');
  await rejects(extendOverride(sql, dev1, g3, new Date(clock.t - 1000), 'already past', now), /INVALID_EXPIRY/, 'EXTEND: the new expiry must be in the future');
  check((await raw.query(`SELECT count(*)::int n FROM "AuditLog" WHERE action='TESTING_EXTEND' AND "entityId"=$1`, [g3])).rows[0].n === 1, 'AUDIT: the extension is logged with old and new expiry');
  const s3 = await startTestingFinal(sql, 'u2', g3, now, starter);
  check(!s3.resumed && calls[calls.length - 1].topic === 't2', 'EXTEND: after extending, the student can start the Linked-List-style second topic only (topic t2)');
  const regrant = await grantOverride(sql, dev1, { studentId: 'u2', courseId: 'c1', scopeType: 'TOPIC_FINAL', topicId: 't1', reason, expiresAt: exp() }, now);
  const s4 = await startTestingFinal(sql, 'u2', regrant.overrideId, now, starter);
  check(!s4.resumed && calls[calls.length - 1].topic === 't1', 'RE-GRANT: a new grant after a revoke works');
  await rejects(extendOverride(sql, { id: 'u1', role: 'STUDENT' as any }, g3, exp(1), 'not allowed here', now), /FORBIDDEN/, 'EXTEND: students cannot extend');
});
