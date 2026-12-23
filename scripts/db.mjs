// PostgreSQL nhúng (PGlite) mô phỏng API của Supabase, dùng cho chạy thử và kiểm thử.
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

export async function createDb() {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec('create role anon nologin; create role authenticated nologin;')
  const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8')
  await db.exec(schema)
  await db.exec(schema) // chạy lần hai để chắc chắn file cài đặt chạy lại được

  const { rows } = await db.query(`
    select p.proname name, p.proargnames names, array(select format_type(t, null) from unnest(p.proargtypes) t) types
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)
  const fns = new Map(rows.map((r) => [r.name, Object.fromEntries(r.types.map((t, i) => [r.names[i], t]))]))

  // Gọi hàm giống PostgREST: tham số theo tên, chạy với quyền "anon"
  async function rpc(name, args = {}) {
    const sig = fns.get(name)
    if (!sig) throw Object.assign(new Error(`Không có hàm ${name}`), { code: 'PGRST202' })
    const keys = Object.keys(args).filter((k) => args[k] !== undefined)
    for (const k of keys) if (!sig[k]) throw Object.assign(new Error(`Hàm ${name} không có tham số ${k}`), { code: 'PGRST202' })
    const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}::text::${sig[k]}`).join(', ')}) r`
    const params = keys.map((k) => (args[k] === null ? null : typeof args[k] === 'object' ? JSON.stringify(args[k]) : String(args[k])))
    return db.transaction(async (tx) => {
      await tx.exec('set local role anon')
      return (await tx.query(sql, params)).rows[0].r
    })
  }
  return { db, rpc }
}
