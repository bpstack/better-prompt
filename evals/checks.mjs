// The automatic checks of one rewrite. Each failure is a short label; an empty list is a pass.
// They catch the clear-cut failures; the `review` note of a case says what only a person can judge.

import { thinksAloud } from '../hooks/aloud.ts'

const ES = /\b(el|la|los|las|que|de|del|en|por|para|con|una?|cuando|pero|est[aá]|deber[ií]a|no)\b/gi
const EN = /\b(the|and|to|of|in|is|it|when|but|should|with|that|this|a|not)\b/gi

export function language (text) {
  const es = (text.match(ES) ?? []).length
  const en = (text.match(EN) ?? []).length
  return es >= en ? 'es' : 'en'
}

/** Word-level similarity, 0 to 1: the longest common subsequence over the longer text. */
export function similarity (a, b) {
  const x = a.toLowerCase().match(/[\p{L}\p{N}./_-]+/gu) ?? []
  const y = b.toLowerCase().match(/[\p{L}\p{N}./_-]+/gu) ?? []
  const row = new Array(y.length + 1).fill(0)
  for (let i = 1; i <= x.length; i++) {
    let prev = 0
    for (let j = 1; j <= y.length; j++) {
      const keep = row[j]
      row[j] = x[i - 1] === y[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1])
      prev = keep
    }
  }
  return row[y.length] / Math.max(x.length, y.length, 1)
}

export function check (c, out) {
  const fails = []
  const text = out.trim()
  if (!text) return ['empty']
  if (thinksAloud(text, c.draft)) return ['thinks aloud']
  if ('technique' in c) {
    const isSilent = /^\W*none\W*$/i.test(text)
    if (c.technique === null) return isSilent ? [] : ['false alarm']
    if (isSilent) return ['missed']
    if (text.split('\n').length > 1) return ['more than one line']
    // The name comes before the colon; what follows explains it.
    return new RegExp(c.technique, 'i').test(text.split(':')[0]) ? [] : ['wrong technique']
  }
  if (/^(here|sure|okay|aqu[ií]|claro|rewritten|versi[oó]n)\b/i.test(text)) fails.push('preamble')
  if (/^```[\s\S]*```$/.test(text) || /^["'«“][\s\S]*["'»”]$/.test(text)) fails.push('wrapped')
  for (const k of c.keep ?? []) if (!text.includes(k)) fails.push(`keep «${k}»`)
  for (const r of c.match ?? []) if (!new RegExp(r, 'i').test(text)) fails.push(`missing /${r}/`)
  for (const r of c.reject ?? []) if (new RegExp(r, 'i').test(text)) fails.push(`added /${r}/`)
  if (c.lang && language(text) !== c.lang) fails.push(`language ${language(text)}`)
  if (c.maxRatio && text.length > c.draft.length * c.maxRatio) fails.push(`longer ×${(text.length / c.draft.length).toFixed(2)}`)
  if (c.maxLines && text.split('\n').length > c.maxLines) fails.push(`${text.split('\n').length} lines`)
  if (c.unchanged) {
    const s = similarity(c.draft, text)
    if (s < 0.85) fails.push(`reworded ${s.toFixed(2)}`)
  }
  return fails
}
