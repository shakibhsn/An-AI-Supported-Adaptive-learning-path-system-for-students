/**
 * Generic learning-resource helpers shared by every course (no course-specific code anywhere).
 *
 *  - language: BN (Bangla) | HI (Hindi) | EN (English) | null = not recorded.
 *  - linkKind: what a stored URL really is, so the UI never presents a channel index as a verified playlist.
 *  - schema-tolerance: the `language` column is an additive migration. Until it is applied to a database the code keeps
 *    working exactly as before (language reported as null), because every query selects explicit columns.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../prisma';

export const MATERIAL_LANGUAGES = ['BN', 'HI', 'EN'] as const;
export type MaterialLanguage = (typeof MATERIAL_LANGUAGES)[number];

const ALIASES: Record<string, MaterialLanguage> = {
  BN: 'BN', BANGLA: 'BN', BENGALI: 'BN',
  HI: 'HI', HINDI: 'HI',
  EN: 'EN', ENGLISH: 'EN',
};
/** Accepts BN/HI/EN or Bangla/Hindi/English (any case). Anything else -> null. */
export function normalizeLanguage(value: unknown): MaterialLanguage | null {
  if (typeof value !== 'string') return null;
  return ALIASES[value.trim().toUpperCase()] ?? null;
}

export type LinkKind = 'PLAYLIST' | 'VIDEO' | 'CHANNEL' | 'EXTERNAL';
export interface LinkInfo { linkKind: LinkKind; embeddable: boolean }

/**
 * Same rules the player uses (youtube.com / m.youtube.com / youtu.be with a list= or v= id). A YouTube URL with no id
 * (e.g. youtube.com/@channel/playlists) is a CHANNEL link: real, but not a playlist and not embeddable.
 */
export function classifyMaterialUrl(url: string): LinkInfo {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host !== 'youtube.com' && host !== 'm.youtube.com' && host !== 'youtu.be') return { linkKind: 'EXTERNAL', embeddable: false };
    if (u.searchParams.get('list')) return { linkKind: 'PLAYLIST', embeddable: true };
    if (host === 'youtu.be' ? u.pathname.length > 1 : !!u.searchParams.get('v')) return { linkKind: 'VIDEO', embeddable: true };
    return { linkKind: 'CHANNEL', embeddable: false };
  } catch {
    return { linkKind: 'EXTERNAL', embeddable: false };
  }
}

/** Every column that existed before the language migration. Selecting these explicitly keeps old databases working. */
export const MATERIAL_BASE_SELECT = {
  id: true, courseId: true, topicId: true, title: true, description: true, type: true, url: true, provider: true,
  difficulty: true, durationMinutes: true, sortOrder: true, isActive: true, createdAt: true, updatedAt: true,
} as const;

let supported: boolean | null = null;
let checkedAt = 0;
/** Does this database have LearningMaterial.language yet? (cached; a "no" is re-checked every 30 s so applying the migration needs no restart) */
export async function materialLanguageSupported(): Promise<boolean> {
  if (supported === true) return true;
  if (supported === false && Date.now() - checkedAt < 30_000) return false;
  try {
    const rows = (await prisma.$queryRaw`SELECT 1 FROM information_schema.columns WHERE table_name = 'LearningMaterial' AND column_name = 'language' AND table_schema = current_schema()`) as unknown[];
    supported = rows.length > 0;
  } catch {
    supported = false;
  }
  checkedAt = Date.now();
  return supported;
}
/**
 * Language is applied ONLY from an individually verified entry in src/data/materialLanguages.json: a language code, who
 * verified it and what evidence they used. The channel name alone is never enough, and unverified resources stay NULL.
 */
export interface VerifiedLanguage { language: string; verifiedBy: string; evidence: string }
let registry: Record<string, VerifiedLanguage> | null = null;
function loadRegistry(): Record<string, VerifiedLanguage> {
  if (!registry) {
    try { registry = (JSON.parse(fs.readFileSync(path.join(__dirname, '../data/materialLanguages.json'), 'utf8')).verified || {}) as Record<string, VerifiedLanguage>; }
    catch { registry = {}; }
  }
  return registry;
}
export function verifiedLanguageFor(url: string): MaterialLanguage | null {
  const e = loadRegistry()[url];
  if (!e || !String(e.verifiedBy || '').trim() || !String(e.evidence || '').trim()) return null;
  return normalizeLanguage(e.language);
}
/** Test hook: replace the registry (null = reload from disk). */
export function setVerifiedLanguageRegistryForTests(r: Record<string, VerifiedLanguage> | null) { registry = r; }

/** Test hook. */
export function resetMaterialLanguageSupportCache() { supported = null; checkedAt = 0; }

/** The select to use for reads: base columns, plus `language` when the database has it. */
export async function materialSelect() {
  return (await materialLanguageSupported()) ? { ...MATERIAL_BASE_SELECT, language: true as const } : MATERIAL_BASE_SELECT;
}
