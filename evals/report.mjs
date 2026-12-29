// Turns a run's results.json into report.md (the scores) and outputs.md (every rewrite, by case).
//   node evals/report.mjs evals/runs/NAME
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from './checks.mjs'

const dir = process.argv[2]
const { cases: file = 'cases', variants, reps, results } = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'))
const cases = JSON.parse(readFileSync(new URL(`./${file}.json`, import.meta.url), 'utf8'))
  .filter(c => results.some(r => r.id === c.id))
// Scored again with the current checks, so a fixed check applies to old runs too.
for (const r of results) if (!r.error) r.fails = check(cases.find(c => c.id === r.id), r.text)
const of = (v, id) => results.filter(r => r.variant === v && (!id || r.id === id))
const avg = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
const pct = (n, d) => `${Math.round(100 * n / d)} %`

const lines = [`# Eval report`, '', `${cases.length} drafts × ${reps} reps per variant.`, '']

lines.push('## Summary', '', '| Variant | Rewrites that pass | Failed checks | Translated | Avg tokens in | Avg tokens out | Length vs draft |', '| --- | --- | --- | --- | --- | --- | --- |')
for (const v of variants) {
  const rs = of(v)
  const ratio = avg(rs.filter(r => r.text).map(r => r.text.length / cases.find(c => c.id === r.id).draft.length))
  lines.push(`| ${v} | ${rs.filter(r => !r.fails.length).length}/${rs.length} (${pct(rs.filter(r => !r.fails.length).length, rs.length)}) | ${rs.reduce((n, r) => n + r.fails.length, 0)} | ${rs.filter(r => r.fails.some(f => f.startsWith('language'))).length} | ${Math.round(avg(rs.map(r => r.tokensIn ?? 0)))} | ${Math.round(avg(rs.map(r => r.tokensOut ?? 0)))} | ×${ratio.toFixed(2)} |`)
}

lines.push('', '## By case', '', 'Rewrites that pass, out of the reps.', '', `| Case | ${variants.join(' | ')} |`, `| --- | ${variants.map(() => '---').join(' | ')} |`)
for (const c of cases) {
  lines.push(`| ${c.id} | ${variants.map(v => {
    const rs = of(v, c.id)
    const ok = rs.filter(r => !r.fails.length).length
    return ok === rs.length ? `${ok}` : `**${ok}**`
  }).join(' | ')} |`)
}

lines.push('', '## Failures', '')
for (const c of cases) {
  const failing = variants.map(v => [v, of(v, c.id).flatMap(r => r.fails)]).filter(([, f]) => f.length)
  if (!failing.length) continue
  lines.push(`- **${c.id}**: ${failing.map(([v, f]) => {
    const counts = Object.entries(f.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}))
    return `${v}: ${counts.map(([x, n]) => n > 1 ? `${x} ×${n}` : x).join(', ')}`
  }).join(' · ')}`)
}
writeFileSync(join(dir, 'report.md'), lines.join('\n') + '\n')

const outs = ['# Outputs', '']
for (const c of cases) {
  outs.push(`## ${c.id}`, '', `Risk: ${c.risk}`, c.review ? `\nReview: ${c.review}` : '', '', '```text', c.draft, '```', '')
  for (const v of variants) {
    for (const r of of(v, c.id)) {
      outs.push(`**${v} #${r.rep + 1}** ${r.fails.length ? `— ✗ ${r.fails.join(', ')}` : '— ✓'}`, '', '```text', r.text ?? r.error, '```', '')
    }
  }
}
writeFileSync(join(dir, 'outputs.md'), outs.join('\n'))
console.log(`${join(dir, 'report.md')} and ${join(dir, 'outputs.md')}`)
