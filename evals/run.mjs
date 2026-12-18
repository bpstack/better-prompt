// Runs the drafts in cases.json through Haiku, once per rule variant, and writes the outputs and a report.
//   node evals/run.mjs [--variants base,v2] [--reps 3] [--only 01,13] [--concurrency 4] [--out evals/runs/NAME]
// Each call is `claude -p` with the variant as the whole system prompt and no tools, settings or MCP servers,
// so Haiku sees what the mod sends: the rules and the draft in <draft> tags.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check } from './checks.mjs'
import { VARIANTS } from './variants.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) =>
  a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs, []))

const variants = (args.variants ?? Object.keys(VARIANTS).join(',')).split(',')
const reps = Number(args.reps ?? 3)
const concurrency = Number(args.concurrency ?? 4)
const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'))
  .filter(c => !args.only || args.only.split(',').some(p => c.id.startsWith(p)))
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
const out = args.out ?? join('evals', 'runs', stamp)

mkdirSync(join(out, 'rules'), { recursive: true })
for (const v of variants) {
  if (!VARIANTS[v]) throw new Error(`unknown variant ${v}`)
  writeFileSync(join(out, 'rules', `${v}.txt`), VARIANTS[v])
}

// A folder with no repo and no CLAUDE.md, so nothing of this project reaches Haiku.
const cwd = mkdtempSync(join(tmpdir(), 'better-prompt-eval-'))

function haiku (rulesFile, draft) {
  return new Promise((resolve, reject) => {
    const p = spawn('claude', [
      '-p', '--model', 'haiku', '--effort', 'low',
      '--system-prompt-file', rulesFile,
      '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands',
      '--no-session-persistence', '--output-format', 'json',
    ], { cwd })
    let stdout = ''
    p.stdout.on('data', d => { stdout += d })
    p.on('error', reject)
    p.on('close', () => {
      try {
        const r = JSON.parse(stdout)
        if (r.is_error || r.terminal_reason === 'api_error') return reject(new Error(r.result ?? 'api error'))
        const u = r.usage
        resolve({
          text: r.result.trim(),
          tokensIn: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
          tokensOut: u.output_tokens,
          ms: r.duration_api_ms,
        })
      } catch (e) { reject(new Error(`unreadable reply: ${stdout.slice(0, 200)}`)) }
    })
    p.stdin.end(`<draft>\n${draft}\n</draft>`)
  })
}

async function withRetry (fn, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn() } catch (e) {
      if (i >= tries) return { error: e.message }
      await new Promise(r => setTimeout(r, 3000 * i))
    }
  }
}

const jobs = variants.flatMap(v => cases.flatMap(c => Array.from({ length: reps }, (_, rep) => ({ v, c, rep }))))
const results = []
let done = 0
async function worker () {
  for (let job; (job = jobs.shift());) {
    const r = await withRetry(() => haiku(join(process.cwd(), out, 'rules', `${job.v}.txt`), job.c.draft))
    results.push({ variant: job.v, id: job.c.id, rep: job.rep, ...r, fails: r.error ? ['error'] : check(job.c, r.text) })
    process.stderr.write(`\r${++done}/${variants.length * cases.length * reps}`)
  }
}
await Promise.all(Array.from({ length: concurrency }, worker))
process.stderr.write('\n')

results.sort((a, b) => a.id.localeCompare(b.id) || variants.indexOf(a.variant) - variants.indexOf(b.variant) || a.rep - b.rep)
writeFileSync(join(out, 'results.json'), JSON.stringify({ variants, reps, results }, null, 2))
console.log(`results in ${out}/results.json; report with: node evals/report.mjs ${out}`)
