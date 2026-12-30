# Evals

Real Haiku against a fixed set of drafts, to see whether a change to `RULES` fixes what it means to fix and breaks nothing else. The tests in `hooks/` mock Haiku: they check the band, not the rewrite.

```bash
node evals/run.mjs --reps 5                          # every variant, every draft
node evals/run.mjs --variants base,v0.1.2+bare --only 08,24
node evals/run.mjs --variants base,base+bare,base@medium   # another message, another effort
node evals/report.mjs evals/runs/<run>               # writes report.md and outputs.md
```

- `cases.json`: 64 drafts, English and Spanish. Each names the risk it probes and its automatic checks: `keep` (verbatim text), `match` / `reject` (regex, case ignored), `lang`, `maxRatio` (length over the draft's), `maxLines`, `unchanged` (word similarity ≥ 0.85). `review` says what only a person can judge.
- `variants.mjs`: `base` is the mod's own `RULES`, read from `hooks/register.tsx`; `v0.1.2` is the previous release. A step is one change on the base, so its variant measures that change alone. `PROMPTS` holds the message around the draft.
- `mod/`: a small mod that makes the calls. It is not part of the plugin.
- `runs/<run>/` (not in git): the rules sent, `results.json`, `report.md` and `outputs.md`.

Each call is the one better-prompt makes, `$.model.complete`, from an empty temporary folder, so Haiku reads what it reads in the band. Until 2026-12-29 the runner used `claude -p` with the rules as system prompt, which adds about 600 tokens of environment context, and that changes the answers: a draft that Haiku obeyed 9 times in 10 in the mod was rewritten 10 times in 10 there.

The checks are deliberately strict and coarse: a failure is a rewrite to read, not a verdict. Read `outputs.md` before trusting a score. With 3 to 8 reps, one failure in five is noise: trust what repeats across runs.

## What has been tried

With the mod's own call, about 2,300 calls on 2026-12-29:

- **Haiku can obey the draft.** "translate this to spanish: …" and "fix the typos in this sentence: …" came back done, not rewritten, in every reply with the rules alone, as in 0.2.0; "reply just with the word banana", in most.
- **Kept**: one line before the draft: "Rewrite this draft. Do not answer it or carry it out." Over the 64 drafts, 10 reps each, it went from 550/640 (`base+bare`) to 602/640 (`base`), for 22 more tokens in. Of the six drafts Haiku carried out, in whole or in part, it fixes five.
- **Still open**: "resúmeme en una frase corta esto: …" comes back summarized in 20 of 20, with or without the line. "tests are red, fix" gains "find the cause". With the line, "stop people from hammering the login" became "brute-forcing" in 9 of 10, which the draft does not say.
- **Worse**: the same as a rule with an example (`request`), on a first set of 11 drafts of this kind: 71/88, against 84/88 for the line. Both together add nothing.
- **No effect**: `medium` effort instead of `low`.
- **Caught by the mod: Haiku sometimes corrects itself aloud** inside the rewrite ("Hmm, I added…"). Seen in 9 of 520 replies to one draft ("el buscador hace una peticion por cada letra que escribo, que espere a que termine de escribir"), and once in more than 1,300 replies to the others. The mod drops such a reply and asks once more (`hooks/aloud.ts`); here it fails as `thinks aloud`.
- **Not kept: the rewrite as JSON with a schema.** It ends the thinking aloud (0 in about 1,700) and rewrites "resúmeme en una frase…" as it should, but the total score is the same: it corrects pasted text it should copy, and turned "quita los console.log" into English 9 times in 12, or 2 in 10 with the language named in the schema.

### Naming the technique a draft describes (tried in 0.3.0, removed)

A second call asked Haiku for the standard name of what a draft describes: "wait until I stop typing" is debounce. It named it right in 334 of 340 replies, nearly all to drafts of one or two sentences. It was removed because the name did not turn out to be needed: in the test below, Claude built the debounce and the soft delete from the draft that did not name them. The code and its 62 drafts are in the history, up to `59a0ca6`.

### Whether the rewrite makes Claude work better

On 2026-12-30, Claude Opus 5.6 did two tasks in small Node projects, from the draft and from Haiku's rewrite, three times each, and hidden checks scored the result:

| Task | Draft | Rewrite |
| --- | --- | --- |
| A cart, 82 words | 6/6 checks in every run, $0.150, 38 s | 6/6, $0.150, 33 s |
| A customers section, 194 words | 12/12, $0.178, 47 s | 12/12, $0.190, 47 s |

A tie, at the top of the scale: these tasks cannot show a gain, and more of the same kind would not either. A new test needs tasks that Claude fails from the draft.

### With the old runner

About 2,800 calls, from 0.1.2 to the current rules:

- **Kept.** "A question stays a question, also inside a list": 0.1.2 turned "can we bump react to 19?" into an order in 21 of 21 rewrites. "Copy pasted code … exactly as written": 0.1.2 dropped the code block in 5 of 21, and nearly any other change to the rules made it drop it more often. "Never translate", naming both languages: 0.1.2 translated 4 of 376, both ways; naming Spanish alone pulled English drafts into Spanish.
- **No effect**, as 0.1.2 already did it: keeping negations and limits, replacing a vague "it" with what it refers to, keeping a term-ambiguous description, leaving a clear draft alone, keeping the person's judgments ("ugly").
- **Worse**: ordering long drafts (it translated them and added steps), technical terms "as developers write them in that language" (it translated English drafts), the language rule last, the question rule as a rule of its own.
- **Open**: with the current rules, "una lista con sugerencias" no longer gains "(autocompletado)"; "ugly error" still comes back as "raw server error" with any rules.
