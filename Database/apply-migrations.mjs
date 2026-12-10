// Applies Database/supabase/migrations/*.sql to your Supabase database, in order, once each.
// Usage (PowerShell):
//   cd Database; npm install
//   $env:SUPABASE_DB_URL = "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
//   node apply-migrations.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const url = process.env.SUPABASE_DB_URL
if (!url) {
  console.error('Set SUPABASE_DB_URL to your Supabase connection string (Project Settings → Database → Session pooler).')
  process.exit(1)
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'supabase', 'migrations')
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
await client.connect()
await client.query('create table if not exists public._migrations (name text primary key, applied_at timestamptz not null default now())')
await client.query('alter table public._migrations enable row level security')
const done = new Set((await client.query('select name from public._migrations')).rows.map((r) => r.name))

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if (done.has(file)) { console.log('skip   ', file); continue }
  try {
    await client.query('begin')
    await client.query(fs.readFileSync(path.join(dir, file), 'utf8'))
    await client.query('insert into public._migrations (name) values ($1)', [file])
    await client.query('commit')
    console.log('applied', file)
  } catch (e) {
    await client.query('rollback')
    console.error('FAILED ', file, '-', e.message)
    await client.end()
    process.exit(1)
  }
}
await client.end()
console.log('Database is up to date.')
