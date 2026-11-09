// READ-ONLY inspection (SELECT only): topics per course and Easy/Medium/Hard pool depth, to prepare the course-exam topic configuration proposal.
const { PrismaClient } = require('@prisma/client'); const prisma = new PrismaClient();
(async () => {
  const db = (await prisma.$queryRawUnsafe('SELECT current_database() d'))[0].d;
  const rows = await prisma.$queryRawUnsafe(`SELECT c.code, t.id, t.name, 0 so,
    (SELECT count(*)::int FROM "PracticeQuestion" q WHERE q."topicId"=t.id AND q.difficulty='EASY' AND q.subtopic IS NOT NULL AND q."isFollowUp"=false) e,
    (SELECT count(*)::int FROM "PracticeQuestion" q WHERE q."topicId"=t.id AND q.difficulty='MEDIUM' AND q.subtopic IS NOT NULL AND q."isFollowUp"=false) m,
    (SELECT count(*)::int FROM "PracticeQuestion" q WHERE q."topicId"=t.id AND q.difficulty='HARD' AND q.subtopic IS NOT NULL AND q."isFollowUp"=false) h
    FROM "Topic" t JOIN "Course" c ON c.id=t."courseId" ORDER BY c.code, t.name`).catch(async () => prisma.$queryRawUnsafe(`SELECT c.code, t.id, t.name, 0 so, 0 e, 0 m, 0 h FROM "Topic" t JOIN "Course" c ON c.id=t."courseId" ORDER BY c.code, t.name`));
  const cfg = await prisma.$queryRawUnsafe(`SELECT count(*)::int n FROM information_schema.tables WHERE table_name='CourseExamTopic'`);
  console.log(JSON.stringify({ db, v2TableExists: cfg[0].n, rows }));
  await prisma.$disconnect();
})();
