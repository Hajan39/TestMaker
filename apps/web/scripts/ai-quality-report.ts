/**
 * Read-only overview of how question generation is doing: which models made
 * the questions, how many of them teachers deleted, regenerated or used in a
 * test, why they regenerated them and how the model calls ended.
 *
 *   DATABASE_URL=… DATABASE_AUTH_TOKEN=… pnpm --filter @testmaker/web db:kvalita-ai
 *
 * Prints counts only — no question text, no teacher notes, no names of people
 * or schools — so the output is safe in a workflow log. It writes nothing.
 * The database must be named explicitly, like in the other scripts.
 */
import { createClient } from '@libsql/client'

const DAYS = 90

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set — name the database to read.')
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN })
  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000).toISOString()

  const table = async (title: string, sql: string, args: string[] = [since]) => {
    const result = await client.execute({ sql, args })
    console.log(`\n## ${title}`)
    if (result.rows.length === 0) return console.log('(nothing)')
    console.table(result.rows.map((row) => ({ ...row })))
  }

  console.log(`AI quality report, last ${DAYS} days (since ${since.slice(0, 10)})`)

  await table(
    'Generated questions by model: kept, deleted, used in a test',
    `select coalesce(q.model, '(unknown)') as model,
            count(*) as generated,
            sum(q.status = 'approved') as approved,
            sum(q.status = 'draft') as draft,
            sum(q.status = 'rejected') as deleted,
            sum(exists (select 1 from test_items i where i.question_id = q.id)) as in_a_test
       from questions q
      where q.source = 'ai' and q.created_at >= ?
      group by 1 order by generated desc`,
  )
  await table(
    'Generated questions by type',
    `select q.type,
            count(*) as generated,
            sum(q.status = 'rejected') as deleted,
            sum(exists (select 1 from test_items i where i.question_id = q.id)) as in_a_test
       from questions q
      where q.source = 'ai' and q.created_at >= ?
      group by 1 order by generated desc`,
  )
  await table(
    'Regenerations by reason',
    `select coalesce(reason, '(no reason)') as reason, count(*) as count, sum(note is not null and note <> '') as with_note
       from question_feedback where created_at >= ? group by 1 order by count desc`,
  )
  await table(
    'Regenerations by model and reason',
    `select coalesce(model, '(unknown)') as model, coalesce(reason, '(no reason)') as reason, count(*) as count
       from question_feedback where created_at >= ? group by 1, 2 order by count desc`,
  )
  await table(
    'Model calls by task, model and outcome',
    `select task, model, outcome, count(*) as calls, round(avg(duration_ms) / 1000.0, 1) as avg_seconds
       from ai_calls where created_at >= ? group by 1, 2, 3 order by task, calls desc`,
  )
  await table(
    'Hand-written questions (the pool for the style sample)',
    `select count(*) as manual_questions,
            (select count(distinct i.question_id) from test_items i where i.question_id is not null) as questions_used_in_tests
       from questions where source = 'manual' and status = 'approved'`,
    [],
  )
}

main().catch((error) => {
  // The Action log of this repository is public and a connection error can
  // carry the database host, which is not a masked secret value. In CI only
  // the kind of error is printed; locally the whole message helps.
  const detail = error instanceof Error ? (process.env.CI ? error.name : error.message) : 'unknown error'
  console.error('AI quality report failed:', detail)
  process.exit(1)
})
