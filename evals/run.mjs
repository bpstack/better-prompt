// Runs the drafts in cases.json through Haiku, once per rule variant, and writes the outputs and a report.
//   node evals/run.mjs [--variants base,base@medium] [--reps 3] [--only 01,13] [--concurrency 8] [--out evals/runs/NAME] [--cases technique]
// A variant runs at low effort, as the mod does; `NAME@medium` runs the same rules at another
// effort, and `NAME+bare` sends them with another message around the draft (PROMPTS in variants.mjs).
// The calls go through evals/mod, a small mod that calls `$.model.complete` as better-prompt does, so Haiku reads
// the same: `claude -p` alone would add its environment context, and Haiku answers differently with it.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from './checks.mjs'
import { PROMPTS, SCHEMAS, VARIANTS } from './variants.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) =>
  a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs, []))

const variants = (args.variants ?? Object.keys(VARIANTS).join(',')).split(',')
const reps = Number(args.reps ?? 3)
const concurrency = Number(args.concurrency ?? 8)
const cases = JSON.parse(readFileSync(new URL(`./${args.cases ?? 'cases'}.json`, import.meta.url), 'utf8'))
  .filter(c => !args.only || args.only.split(',').some(p => c.id.startsWith(p)))
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
const out = args.out ?? join('evals', 'runs', stamp)

/** `NAME[+MESSAGE][@EFFORT]`: the rules, the message that carries the draft and the effort. */
function parse (variant) {
  const [rest, effort = 'low'] = variant.split('@')
  const [name, message = 'mod'] = rest.split('+')
  if (!VARIANTS[name] || !PROMPTS[message]) throw new Error(`unknown variant ${variant}`)
  return { system: VARIANTS[name], message: PROMPTS[message], effort, ...SCHEMAS[name] }
}

mkdirSync(join(out, 'rules'), { recursive: true })
for (const v of variants) {
  const { system, message } = parse(v)
  writeFileSync(join(out, 'rules', `${v}.txt`), `${system}\n\n--- message ---\n${message('DRAFT')}\n`)
}

// A folder with no repo and no CLAUDE.md, so nothing of this project reaches Haiku.
const cwd = mkdtempSync(join(tmpdir(), 'better-prompt-eval-'))

const MOD = fileURLToPath(new URL('./mod', import.meta.url))
// Jobs per `claude` process: enough to make the start-up cheap, few enough to lose little if one fails.
const BATCH = 48

/** Runs the jobs in one `claude` process and resolves their results, in order. */
function runBatch (batch) {
  return new Promise((resolve, reject) => {
    const p = spawn('claude', [
      '-p', '--model', 'haiku', '--plugin-dir', MOD,
      '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json',
    ], { cwd })
    let stdout = ''
    p.stdout.on('data', d => { stdout += d })
    p.on('error', reject)
    p.on('close', () => {
      try {
        // The command's text comes after the mod's name: "better-prompt-eval: [...]".
        const { result } = JSON.parse(stdout)
        resolve(JSON.parse(result.slice(result.indexOf('['))))
      } catch { reject(new Error(`unreadable reply: ${stdout.slice(0, 300)}`)) }
    })
    const jobs = batch.map(({ v, c }) => {
      const { system, message, effort, schema } = parse(v)
      return { system, prompt: message(c.draft), effort, schema }
    })
    p.stdin.end(`/rewrite-eval ${JSON.stringify({ jobs, concurrency })}`)
  })
}

function outcome (r, toText = text => text) {
  if (!r?.isAnswered) return { error: [r?.reason, r?.error, r?.status].filter(Boolean).join(' ') || 'no result' }
  const u = r.usage
  let text
  try { text = toText(r.isSchemaApplied ? JSON.parse(r.text) : r.text).trim() } catch { return { error: `unreadable JSON: ${r.text.slice(0, 200)}` } }
  return {
    text,
    tokensIn: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    tokensOut: u.output_tokens,
    ms: r.ms,
  }
}

const jobs = variants.flatMap(v => cases.flatMap(c => Array.from({ length: reps }, (_, rep) => ({ v, c, rep }))))
const results = []
try {
  let pending = jobs
  // Two more rounds for the calls that failed; what still fails is reported as an error.
  for (let round = 1; pending.length && round <= 3; round++) {
    const failed = []
    for (let i = 0; i < pending.length; i += BATCH) {
      const batch = pending.slice(i, i + BATCH)
      const replies = await runBatch(batch).catch(e => batch.map(() => ({ reason: e.message })))
      batch.forEach((job, k) => {
        const r = outcome(replies[k], parse(job.v).toText)
        if (r.error && round < 3) return failed.push(job)
        results.push({ variant: job.v, id: job.c.id, rep: job.rep, ...r, fails: r.error ? ['error'] : check(job.c, r.text) })
      })
      process.stderr.write(`\r${results.length}/${jobs.length}`)
    }
    pending = failed
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
process.stderr.write('\n')

results.sort((a, b) => a.id.localeCompare(b.id) || variants.indexOf(a.variant) - variants.indexOf(b.variant) || a.rep - b.rep)
writeFileSync(join(out, 'results.json'), JSON.stringify({ cases: args.cases ?? 'cases', variants, reps, results }, null, 2))
console.log(`results in ${out}/results.json; report with: node evals/report.mjs ${out}`)
