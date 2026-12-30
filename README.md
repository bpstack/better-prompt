# Better Prompt

A Claude Code mod: Haiku rewrites the draft in your prompt box, clearer and keeping its intent. You read it and choose whether to use it. Nothing is sent for you.

![Better Prompt rewriting a draft](.github/demo.gif)

## Use

Type a draft, then click **✨ Rewrite with Haiku**, or press `ctrl+x tab` and `m`.

- **`u` Use** puts Haiku's version in the box. You send it yourself.
- **`d` Discard** leaves your draft as it was.
- **`c` Cancel** stops Haiku while it works.

```text
❯ the signup form lets people send it with empty stuff or a wrong email and then they get an ugly error from the server, i want it to tell them right under each field whats wrong before it sends anything
```

```text
✨ Haiku's version · rewrite cost: 518 in / 63 out  u: Use  d: Discard
The signup form lets users submit with empty fields or an invalid email, and then they get a raw error from the server. I want the form to show a validation message directly under each field that is wrong, before anything is sent.
```

**Read it before you use it:** Haiku can drop or add a detail.

## When it helps

It lets you see your request in order before you send it.

| Your prompt | Worth it? |
| --- | --- |
| Long, messy or dictated | Yes, this is where it helps most |
| Short but confusing | Yes |
| Short and clear | No |
| Mostly code or logs | No, details matter too much there |

It does not save tokens: each rewrite is an extra call to Haiku, and the band shows its cost. Nor did it make Claude work better in [a small test](evals/README.md#whether-the-rewrite-makes-claude-work-better): Claude understood the messy drafts just as well.

## Install

```text
/plugin marketplace add bpstack/better-prompt
/plugin install better-prompt@better-prompt
```

Needs a Claude Code version with mods. Tested on 2.1.304 and 2.1.358.

To update:

```bash
claude plugin marketplace update better-prompt
claude plugin update better-prompt@better-prompt
```

Then run `/reload-plugins`. To update automatically: `/plugin` → **Marketplaces** → **better-prompt** → **Enable auto-update**.

## How it works

Haiku sees only your draft, not the conversation or your files. It is told to keep every fact, doubt and question, to keep your language, and to add nothing. The code is in [`hooks/register.tsx`](hooks/register.tsx).

## Development

```bash
claude plugin validate .
claude plugin test .
```

The tests mock Haiku. To try a change to the rules on real rewrites, see [`evals/`](evals/README.md).

To release, set the same new `version` in `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, and push. Users only get a change when the version goes up.

MIT © bpstack
