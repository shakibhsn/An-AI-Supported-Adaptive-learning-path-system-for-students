/**
 * Idempotent seed-and-update for curated YouTube materials.
 *
 * Why: seedCourses.ts only ADDS whole courses. Playlist links corrected in src/data/courses/<course>/materials.json
 * after a database was first seeded never reached that database (e.g. OS still holds channel-index links).
 *
 * What it does, per course/topic, using the seed files as the source of truth:
 *   - a seed VIDEO/PLAYLIST with an embeddable URL already present in the DB             -> nothing
 *   - otherwise, a stale DB row of the same provider (VIDEO/PLAYLIST, URL not embeddable) -> UPDATE that row in place
 *     (same id, so student completions/activity stay attached)
 *   - otherwise                                                                           -> INSERT (only if no row has that URL)
 *   - rows whose language is empty and whose URL has a VERIFIED entry in materialLanguages.json -> fill language
 *     (only when the language column exists; the channel name alone is never used)
 * Nothing is ever deleted; valid links and non-video materials are never touched; running it twice changes nothing.
 *
 * Usage (from backend/):
 *   npx tsx scripts/updateStaleMaterials.ts --db=test            # dry run against minova_test
 *   npx tsx scripts/updateStaleMaterials.ts --db=test --apply    # apply to minova_test
 *   npx tsx scripts/updateStaleMaterials.ts                      # dry run against the dev .env database (READ-ONLY)
 * Add --course=OS (comma list allowed) to limit the plan to some courses.
 * --apply is refused on any database other than minova_test unless --approved-for-db=<that database> is passed (owner approval);
 * for such a database a rollback record (previous url/title of each row) is written first.
 */
import fs from 'fs';
import path from 'path';
import type { PrismaClient } from '@prisma/client';
import { loadAllCourses } from '../src/data/courseDataLoader';
import { classifyMaterialUrl, verifiedLanguageFor, materialLanguageSupported, MATERIAL_BASE_SELECT, normalizeLanguage } from '../src/services/materialResource.service';

export type PlannedChange =
  | { kind: 'UPDATE'; course: string; topic: string; id: string; fromUrl: string; toUrl: string; fromTitle: string; toTitle: string; language: string | null }
  | { kind: 'INSERT'; course: string; topic: string; topicId: string; title: string; url: string; provider: string | null; language: string | null; sortOrder: number }
  | { kind: 'LANGUAGE'; course: string; topic: string; id: string; title: string; language: string };

const isVideo = (t: string) => t === 'VIDEO' || t === 'PLAYLIST';

export async function planChanges(prisma: PrismaClient, withLanguage: boolean, onlyCourses?: string[]): Promise<PlannedChange[]> {
  const changes: PlannedChange[] = [];
  for (const data of loadAllCourses()) {
    if (onlyCourses && !onlyCourses.includes(data.meta.code)) continue;
    const course = await prisma.course.findUnique({ where: { code: data.meta.code }, select: { id: true } });
    if (!course) continue;
    const topics = await prisma.topic.findMany({ where: { courseId: course.id }, select: { id: true, name: true } });
    const topicByName = new Map(topics.map((t) => [t.name, t.id]));
    for (const [topicName, seeds] of Object.entries(data.materials)) {
      const topicId = topicByName.get(topicName);
      if (!topicId) continue;
      const sel = withLanguage ? { ...MATERIAL_BASE_SELECT, language: true as const } : MATERIAL_BASE_SELECT;
      const rows = (await prisma.learningMaterial.findMany({ where: { topicId }, select: sel, orderBy: { sortOrder: 'asc' } })) as Array<{ id: string; title: string; type: string; url: string; provider: string | null; language?: string | null }>;
      const claimed = new Set<string>();
      const touched = new Set<string>();
      const wanted = seeds.map((s, i) => ({ s, i })).filter(({ s }) => isVideo(s.type) && classifyMaterialUrl(s.url).embeddable);
      for (const { s, i } of wanted) {
        const lang = normalizeLanguage(s.language) ?? verifiedLanguageFor(s.url);
        const same = rows.filter((r) => r.url === s.url);
        if (same.length) { same.forEach((r) => claimed.add(r.id)); continue; }
        const stale = rows.find((r) => !claimed.has(r.id) && isVideo(r.type) && !classifyMaterialUrl(r.url).embeddable && (r.provider ?? null) === (s.provider ?? null));
        if (stale) {
          claimed.add(stale.id);
          touched.add(stale.id);
          changes.push({ kind: 'UPDATE', course: data.meta.code, topic: topicName, id: stale.id, fromUrl: stale.url, toUrl: s.url, fromTitle: stale.title, toTitle: s.title, language: withLanguage ? lang : null });
        } else {
          changes.push({ kind: 'INSERT', course: data.meta.code, topic: topicName, topicId, title: s.title, url: s.url, provider: s.provider ?? null, language: withLanguage ? lang : null, sortOrder: i });
        }
      }
      if (withLanguage) {
        for (const r of rows) {
          if (touched.has(r.id) || r.language) continue;
          const lang = isVideo(r.type) ? verifiedLanguageFor(r.url) : null;
          if (lang) changes.push({ kind: 'LANGUAGE', course: data.meta.code, topic: topicName, id: r.id, title: r.title, language: lang });
        }
      }
    }
  }
  return changes;
}

export async function applyChanges(prisma: PrismaClient, changes: PlannedChange[], withLanguage: boolean) {
  await prisma.$transaction(async (tx) => {
    for (const c of changes) {
      if (c.kind === 'UPDATE') {
        await tx.learningMaterial.update({ where: { id: c.id }, data: { url: c.toUrl, title: c.toTitle, ...(withLanguage && c.language ? { language: c.language } : {}) }, select: { id: true } });
      } else if (c.kind === 'INSERT') {
        const exists = await tx.learningMaterial.findFirst({ where: { topicId: c.topicId, url: c.url }, select: { id: true } });
        if (!exists) {
          const owner = await tx.topic.findUniqueOrThrow({ where: { id: c.topicId }, select: { courseId: true } });
          await tx.learningMaterial.create({ data: { courseId: owner.courseId, topicId: c.topicId, title: c.title, type: c.url.includes('list=') ? 'PLAYLIST' : 'VIDEO', url: c.url, provider: c.provider, sortOrder: c.sortOrder, ...(withLanguage && c.language ? { language: c.language } : {}) }, select: { id: true } });
        }
      } else if (withLanguage) {
        await tx.learningMaterial.update({ where: { id: c.id }, data: { language: c.language }, select: { id: true } });
      }
    }
  });
}

async function main() {
  const useTest = process.argv.includes('--db=test');
  if (useTest) await import('../tests/integration/testEnv'); else await import('dotenv/config');
  const { prisma } = await import('../src/prisma');
  const [{ current_database }] = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[];
  const apply = process.argv.includes('--apply');
  const approval = process.argv.find((a) => a.startsWith('--approved-for-db='));
  if (apply && current_database !== 'minova_test' && approval !== `--approved-for-db=${current_database}`) {
    console.log(`REFUSING --apply: "${current_database}" is not minova_test. Applying elsewhere needs the owner's explicit approval, passed as --approved-for-db=${current_database}.`);
    process.exit(2);
  }
  const withLanguage = await materialLanguageSupported();
  console.log(`Database: ${current_database}   language column: ${withLanguage ? 'present' : 'absent (language changes skipped)'}   mode: ${apply ? 'APPLY' : 'DRY RUN (nothing is written)'}`);
  const courseArg = process.argv.find((a) => a.startsWith('--course='));
  const changes = await planChanges(prisma, withLanguage, courseArg ? courseArg.slice(9).split(',').map((c) => c.trim().toUpperCase()) : undefined);
  for (const c of changes) {
    if (c.kind === 'UPDATE') console.log(`UPDATE  ${c.course} / ${c.topic}\n        title: ${c.fromTitle}  ->  ${c.toTitle}\n        url:   ${c.fromUrl}  ->  ${c.toUrl}${c.language ? '\n        language: ' + c.language : ''}`);
    else if (c.kind === 'INSERT') console.log(`INSERT  ${c.course} / ${c.topic}: ${c.title} (${c.url})${c.language ? ' language ' + c.language : ''}`);
    else console.log(`LANG    ${c.course} / ${c.topic}: ${c.title} -> ${c.language}`);
  }
  const n = (k: string) => changes.filter((c) => c.kind === k).length;
  console.log(`\n${n('UPDATE')} update(s), ${n('INSERT')} insert(s), ${n('LANGUAGE')} language fill(s), 0 deletions.`);
  if (apply) {
    if (current_database !== 'minova_test') {
      // rollback record: the exact previous url/title of every row that is about to change
      const ids = changes.filter((c) => c.kind === 'UPDATE').map((c) => (c as { id: string }).id);
      const before = await prisma.learningMaterial.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, url: true } });
      const file = `E:/trimester 12/fydp 2/db-backups/rollback-materials-${current_database}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(before, null, 2));
      console.log(`Rollback record written: ${file} (${before.length} rows)`);
    }
    await applyChanges(prisma, changes, withLanguage);
    console.log('Applied.');
  }
  await prisma.$disconnect();
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
