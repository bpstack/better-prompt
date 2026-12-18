# Evals

Real Haiku against a fixed set of drafts, to see whether a change to `RULES` fixes what it means to fix and breaks nothing else. The tests in `hooks/` mock Haiku: they check the band, not the rewrite.

```bash
node evals/run.mjs --reps 5                          # every variant, every draft
node evals/run.mjs --variants base,v0.1.2 --only 08,24
node evals/report.mjs evals/runs/<run>               # writes report.md and outputs.md
```

- `cases.json`: 24 drafts, English and Spanish. Each names the risk it probes and its automatic checks: `keep` (verbatim text), `match` / `reject` (regex, case ignored), `lang`, `maxRatio` (length over the draft's), `maxLines`, `unchanged` (word similarity ≥ 0.85). `review` says what only a person can judge.
- `variants.mjs`: `base` is the mod's own `RULES`, read from `hooks/register.tsx`; `v0.1.2` is the previous release. A step is one change on the base, so its variant measures that change alone.
- `runs/<run>/` (not in git): the rules sent, `results.json`, `report.md` and `outputs.md`.

Each call is `claude -p --model haiku --effort low` with the variant as the whole system prompt, and no tools, settings or MCP servers, from an empty temporary folder. Claude Code still adds its environment context (about 600 tokens: OS, folder), which the mod's call does not carry, so **tokens in** reads higher than in the band; it is the same for every variant.

The checks are deliberately strict and coarse: a failure is a rewrite to read, not a verdict. Read `outputs.md` before trusting a score. With 3 to 8 reps, one failure in five is noise: trust what repeats across runs.

## What has been tried

About 2,800 calls, from 0.1.2 to the current rules:

- **Kept.** "A question stays a question, also inside a list": 0.1.2 turned "can we bump react to 19?" into an order in 21 of 21 rewrites. "Copy pasted code … exactly as written": 0.1.2 dropped the code block in 5 of 21, and nearly any other change to the rules made it drop it more often. "Never translate", naming both languages: 0.1.2 translated 4 of 376, both ways; naming Spanish alone pulled English drafts into Spanish.
- **No effect**, as 0.1.2 already did it: keeping negations and limits, replacing a vague "it" with what it refers to, keeping a term-ambiguous description, leaving a clear draft alone, keeping the person's judgments ("ugly").
- **Worse**: ordering long drafts (it translated them and added steps), technical terms "as developers write them in that language" (it translated English drafts), the language rule last, the question rule as a rule of its own.
- **Open**: with the current rules, "una lista con sugerencias" no longer gains "(autocompletado)"; "ugly error" still comes back as "raw server error" with any rules.
