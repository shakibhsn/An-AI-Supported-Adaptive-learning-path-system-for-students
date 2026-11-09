/** Proposed migration 20261113090000_user_studentid_optional in an in-memory PostgreSQL: semantics, existing rows untouched, rollback guard. */
import fs from 'fs';
import path from 'path';
import { check, withDb } from './harness';

const dir = path.join(__dirname, '../../prisma/proposed/20261113090000_user_studentid_optional');
withDb('optional Student ID migration (in-memory PostgreSQL)', async ({ raw }) => {
  const before = (await raw.query(`SELECT id,"studentId" FROM "User" ORDER BY id`)).rows;
  const nullable = async () => (await raw.query(`SELECT is_nullable n FROM information_schema.columns WHERE table_name='User' AND column_name='studentId'`)).rows[0].n === 'YES';
  check(!(await nullable()), 'before: Student ID is required');
  const ins = (id: string, sid: string | null, email: string) => raw.query(`INSERT INTO "User"(id,name,"studentId",email,"passwordHash","updatedAt") VALUES ($1,'N',$2,$3,'h',now())`, [id, sid, email]);
  let refused = false; try { await ins('n0', null, 'n0@x.test'); } catch { refused = true; }
  check(refused, 'before: a NULL Student ID is refused by the database');

  await raw.exec(fs.readFileSync(path.join(dir, 'migration.sql'), 'utf8'));
  check(await nullable(), 'after the migration: Student ID is optional');
  check(JSON.stringify((await raw.query(`SELECT id,"studentId" FROM "User" WHERE id IN ('u1','u2','u3') ORDER BY id`)).rows) === JSON.stringify(before), 'existing accounts and their Student IDs are unchanged');
  await ins('n1', null, 'n1@x.test'); await ins('n2', null, 'n2@x.test');
  check((await raw.query(`SELECT count(*)::int n FROM "User" WHERE "studentId" IS NULL`)).rows[0].n === 2, 'two accounts without a Student ID can coexist (unique index allows several NULLs)');
  let dup = false; try { await ins('n3', 'S1', 'n3@x.test'); } catch { dup = true; }
  check(dup, 'a real Student ID still cannot be shared by two accounts');
  let dupMail = false; try { await ins('n4', null, 'n1@x.test'); } catch { dupMail = true; }
  check(dupMail, 'a duplicate email is still refused');

  let guard = false; try { await raw.exec(fs.readFileSync(path.join(dir, 'rollback.sql'), 'utf8')); } catch (e: any) { guard = /cannot restore NOT NULL/.test(String(e.message)); await raw.exec('ROLLBACK').catch(() => undefined); }
  check(guard && (await nullable()), 'rollback refuses (and changes nothing) while accounts without a Student ID exist');
  await raw.query(`DELETE FROM "User" WHERE "studentId" IS NULL`);
  await raw.exec(fs.readFileSync(path.join(dir, 'rollback.sql'), 'utf8'));
  check(!(await nullable()), 'after those accounts are gone, the rollback restores the required column');
});
