# Scratch / restore-check database inventory (read-only; updated 2026-11-06)

**Nothing was dropped, truncated, overwritten or modified.** Every database was inspected inside a READ ONLY transaction. Deletion is the owner's decision, **one database at a time, by its exact full name**.

PostgreSQL stores no creation date; "created" is the modification time of the database's `PG_VERSION` file in the data directory, which is set when the database is created (UTC).

## Evidence used for every row
- **Nothing unique inside any scratch copy:** every primary key in every copy was compared with dev as it is now - **0 rows exist in any scratch copy that dev lacks**.
- **Content equality:** a per-table content checksum shows live dev is **byte-identical in all 18 tables** to the restored copies of its 05:28 and 05:40 backups, and the two independent restores agree with each other.
- **Dumps are readable** by `pg_restore` (19-20 table-data entries each).

## Databases of this project

| Exact full database name | Created (UTC) | Size | Purpose / relationship to the backup and restore checks | Holds the ONLY verified restore? | Needed for rollback? | Independent verified backup? | Recommendation |
|---|---|---|---|---|---|---|---|
| `studyguard` | 2026-09-10 05:30 | 12.4 MB | **The real dev database** - shared by the Original and the Copy version. Not a scratch database. | n/a | n/a | yes (4 dumps) | **KEEP** |
| `minova_test` | 2026-11-03 20:06 | 10.1 MB | Automated-test database; every integration/UI suite uses it | n/a | no | yes (dump of 2026-11-06 04:59, checksum sidecar) | **KEEP** |
| `minova_restore_check` | 2026-11-04 04:45 | 12.0 MB | Early restore check of an older dev backup (dev as of 2026-11-03 20:31). Its original dump file no longer exists. | no (3 newer verified restores exist) | **no** | no dump of that exact moment; but 0 of its 4,013 rows are absent from dev | **SAFE TO DROP** - caveat: it is the only copy of any *older version* of rows that have since been updated in dev |
| `minova_restore_check_20261104_161035` | 2026-11-04 16:10 | 12.0 MB | Restore of `db-backups/studyguard-2026-11-04T16-10-35-710Z.dump`, then the language migration rehearsed on it (already applied to dev since) | no | **no** | **yes** - that dump (readable, SHA-256 sidecar) | **SAFE TO DROP** |
| `minova_restore_check_20261105_091150` | 2026-11-05 09:11 | 12.0 MB | **Provenance now established.** Made by the **Copy checkout's own variant** of `backupAndVerifyDev.ts` (`E:\job field\An AI-Supported ...\backend\scripts`), which dumped `studyguard` to `E:\job field\db-backups\studyguard-2026-11-05T09-11-50-049Z.dump` (556,338 bytes, same timestamp `09-11-50` as this database's `091150`) and restored it here. It is the restore check of the Copy-version work, not of my work. | it is the verified restore of **that** dump (taken after the language migration, before the Copy's port changes) | no | **yes** - `E:\job field\db-backups\studyguard-2026-11-05T09-11-50-049Z.dump` (readable by pg_restore, 19 table-data entries; no checksum sidecar; outside this project's backup folder) | **KEEP** - it belongs to the Copy-version workflow; only the owner of that work should decide. Contents are not unique (0 rows missing from dev). |
| `minova_exam_migration_check_20261106_052844` | 2026-11-06 05:28 | 12.3 MB | Restore of `db-backups/studyguard-before-topic-exam-2026-11-06T05-28-44-240Z.dump` with the **exam migration applied** (6 empty exam tables, not seeded) | restore verified (0 differences before migrating) | no | **yes** - that dump (checksum sidecar) | **KEEP until the dev migration decision**; it is the only copy in the migrated state. Then safe to drop. |
| `minova_restore_check_20261106_054047` | 2026-11-06 05:40 | 12.1 MB | Restore of the **fresh pre-migration backup** `db-backups/studyguard/studyguard__before-topic-exam-migration__2026-11-06T05-40-47-364Z.dump`; the migration, the 48-topic seed and the rollback were rehearsed on it, so it is back at the pre-migration state | **yes** - the restore proof for the dump that is the dev rollback source | no (the dump is) | **yes** - read-only dump + SHA-256 | **KEEP until the dev migration is executed and verified**, then safe to drop |

## Not part of this project (not inspected, not touched)
`fintrack` (created 2026-09-21) and `fintrack_test` (2026-11-05), about 8 MB each - another application on the same server. `postgres` - the PostgreSQL system database.

## Backup files
| Location | File | Size (bytes) | Checksum sidecar |
|---|---|---|---|
| `E:\trimester 12\fydp 2\db-backups\` | `studyguard-2026-11-04T16-10-35-710Z.dump` | 555,865 | **new** (`.sha256` + `.checksum.json`, read-only, verified) |
| same | `studyguard-before-topic-exam-2026-11-06T05-28-44-240Z.dump` | 561,715 | **new** (verified) |
| same | `minova_test-before-topic-exam-2026-11-06T04-59-01-427Z.dump` | 60,808 | **new** (verified) |
| `...\db-backups\studyguard\` | `studyguard__before-topic-exam-migration__2026-11-06T05-40-47-364Z.dump` | 561,715 | yes (made at creation; read-only dump) |
| `...\db-backups\` | `rollback-materials-studyguard-2026-11-04T16-47-55-262Z.json` | 3,120 | n/a (a data record of the 18 OS links) |
| `E:\job field\db-backups\` | `studyguard-2026-11-05T09-11-50-049Z.dump` (made by the Copy checkout) | 556,338 | none (not in this project's folder; not touched) |

## Rollback of the dev migration does not depend on any scratch database
It depends on (1) the fresh read-only dump with its checksum and (2) `rollback.sql`.

## Shared-database note
The Copy version's `.env` also targets `studyguard`. Any migration applied to dev reaches the Copy's backend too. The exam migration is additive (new tables only), so the Copy's older code is unaffected.

## Added 2026-11-06 06:43 UTC
| Exact full name | Purpose | Backup / restore status | Rollback dependency | Recommendation |
|---|---|---|---|---|
| `minova_restore_check_20261106_064343` | Restore check of the one-time pre-migration backup `studyguard__before-topic-exam-migration__2026-11-06T06-43-43-292Z.dump` (SHA-256 `3785f289...ba2a1`) | Restore matched dev: 18 tables, 4,095 rows, content identical | The dump is the rollback source, not this database | KEEP until the migration is executed and verified |

## Added 2026-11-06 17:31 (pre-migration rehearsal)
| Exact full name | Purpose | Backup / restore status | Rollback dependency | Recommendation |
|---|---|---|---|---|
| `minova_exam_migration_check_20261106_173139` | Fresh restore of the verified 06:43 backup with the three proposed migrations applied (left migrated, not seeded); rehearsal of migrate, seed, student smoke test, rollback and re-apply | Restored from `studyguard__before-topic-exam-migration__2026-11-06T06-43-43-292Z.dump` (SHA-256 verified) | None (the dump is the rollback source) | KEEP until the dev migration is decided |

## Added 2026-11-06 21:28-21:30 local (dev migration execution)
| Exact full name | Purpose | Backup / restore status | Rollback dependency | Recommendation |
|---|---|---|---|---|
| `minova_restore_check_20261106_152838` | Isolated restore check of the fresh pre-migration backup `studyguard__pre-topic-exam-migration-final__2026-11-06T15-28-38-294Z.dump` (4,097 rows matched); also the byte-for-byte baseline used to verify dev after the migration | Verified (SHA-256 `db5665d1...9212`) | The dump is the rollback source, not this database | KEEP |
| `minova_exam_migration_check_20261106_212942` | Throwaway restore of that fresh dump on which the EXACT `prisma migrate deploy` command and the seed were rehearsed before touching dev (migrated + seeded) | Restored from the fresh dump | None | KEEP |
