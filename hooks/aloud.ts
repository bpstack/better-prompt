// Now and then Haiku corrects itself inside the reply ("Hmm, I added… Correcting that:") and writes the rewrite twice.

// Only phrases Haiku says about its own work. "Wait until…" or "The draft is not saved" can be the person's.
const ALOUD = /^\W*(hmm+\b|wait, (i|the|that)\b|correcting (that|this|it)\b|let me (correct|redo|re-?read|re-?write)\b|the draft asks\b|rewritten (prompt|draft):|per the rules\b)/gim

/** Whether the reply holds a comment of Haiku's: a phrase of that kind that the draft does not have. */
export function thinksAloud (reply: string, draft: string) {
  const said = draft.toLowerCase()
  return [...reply.matchAll(ALOUD)].some(m => !said.includes((m[1] ?? '').toLowerCase()))
}
