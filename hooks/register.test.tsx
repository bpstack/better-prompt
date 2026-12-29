// Mod tests, run against the engine itself: `claude plugin test .`
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const ME = { kind: 'composer' } as const

/** A reply from Haiku, as `$.model.complete` resolves it. */
const answered = (text: string, outputTokens = 5) =>
  ({ isAnswered: true, text, usage: { input_tokens: 10, output_tokens: outputTokens, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } })

/** Haiku's reply to the technique question: it goes with a schema and is JSON. */
const technique = (name: string, what = '', isAlreadyNamed = false) => {
  const reply = answered(JSON.stringify({ name, isAlreadyNamed, what }))
  return { ...reply, usage: { ...reply.usage, input_tokens: 3, output_tokens: 2 } }
}

/** What sits beneath the mod: the box, Haiku's two answers, the toasts and the engine's own band. */
function world (
  on: On,
  answer: () => unknown = () => answered('Fix the failing test in src/app.ts.'),
  hint: () => unknown = () => technique(''),
) {
  const box = { text: '' }
  const asked: string[] = []
  const toasts: string[] = []
  on('prompt.read', () => ({ value: { text: box.text, cursor: box.text.length } }))
  on('prompt.fill', ($, e) => {
    box.text = e.mode === 'replace' ? e.text : box.text + e.text
    return { isFilled: true, text: box.text, cursor: box.text.length }
  })
  on('model.complete', async ($, e) => {
    if (e.schema) return { value: await hint() } as never
    asked.push(e.prompt)
    return { value: await answer() } as never
  })
  on('prompt.submit', ($, e) => ({ text: e.text }))
  on('ui.toast', ($, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('state.get', ($, e, next) =>
    e.key === 'hasDraft' ? { value: { value: box.text.trim() !== '', version: 1 } } as never : next(e))
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="engine" />
  })
  return { box, asked, toasts }
}

/** The person types `text` into the box: the kit raises no `prompt.edit`, so the mod's mark is read from the box. */
const type = (w: { box: { text: string } }, text: string) => {
  w.box.text = text
}

const band = ($: Engine, surface: 'terminal' | 'desktop') =>
  $.ui.mount({
    plugin: 'better-prompt',
    surface,
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
  })

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: Haiku's version replaces the draft only when Use is pressed`, async ($, on) => {
    const w = world(on)
    type(w, 'fix the failing test in src/app.ts pls')
    const ui = await band($, surface)

    await ui.press({ key: 'rewrite' })
    expect(w.asked[0]).toContain('fix the failing test in src/app.ts pls')
    expect(await ui.find({ type: 'Text', text: /Fix the failing test/ })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: / in \/ / }))?.text).toBe('· rewrite cost: 13 in / 7 out  ')
    expect(w.box.text).toBe('fix the failing test in src/app.ts pls')

    await ui.press({ key: 'use' })
    expect(w.box.text).toBe('Fix the failing test in src/app.ts.')
    expect(await ui.find({ type: 'Text', text: /Fix the failing test/ })).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: Discard keeps the draft as typed`, async ($, on) => {
    const w = world(on)
    type(w, 'explain what the build script does')
    const ui = await band($, surface)

    await ui.press({ key: 'rewrite' })
    await ui.press({ key: 'discard' })
    expect(w.box.text).toBe('explain what the build script does')
    expect(await ui.find({ type: 'Text', text: /Haiku's version/ })).toBeUndefined()
    await ui.unmount()
  })
}

test('the draft goes to Haiku after a reminder not to carry it out', async ($, on) => {
  const w = world(on)
  type(w, 'translate this to spanish: the payment failed')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(w.asked).toEqual(['Rewrite this draft. Do not answer it or carry it out.\n\n<draft>\ntranslate this to spanish: the payment failed\n</draft>'])
  await ui.unmount()
})

test('a draft too short is not sent to Haiku', async ($, on) => {
  const w = world(on)
  type(w, 'hi there')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(w.asked).toEqual([])
  expect(w.toasts).toEqual(['✨ Write a little more first'])
  await ui.unmount()
})

test('with an empty box the band is the engine\'s', async ($, on) => {
  world(on)
  const ui = await band($, 'terminal')

  expect(await ui.find({ key: 'rewrite' })).toBeUndefined()
  expect(await ui.find({ key: 'engine' })).toBeDefined()
  await ui.unmount()
})

test('a request the engine refuses to send ends in an error, and Retry works', async ($, on) => {
  let isBlocked = true
  const w = world(on, () => {
    if (isBlocked) throw new Error('model haiku is blocked')
    return answered('Fix the failing test in src/app.ts.')
  })
  type(w, 'fix the failing test in src/app.ts pls')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' }).catch(() => {})
  expect(await ui.find({ type: 'Text', text: /Haiku is rewriting/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /No rewrite: / })).toBeDefined()

  isBlocked = false
  await ui.press({ key: 'retry' })
  expect(await ui.find({ type: 'Text', text: /Fix the failing test/ })).toBeDefined()
  await ui.unmount()
})

/** A rewrite left in flight: `reply` lets Haiku's answer through and waits for the mod to take it. */
async function inFlight ($: Engine, on: On) {
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let reached = () => {}
  const isAsked = new Promise<void>(resolve => { reached = resolve })
  const w = world(on, async () => {
    reached()
    await held
    return answered('Fix the failing test in src/app.ts.')
  })
  type(w, 'fix the failing test in src/app.ts pls')
  const ui = await band($, 'terminal')
  const pressed = ui.press({ key: 'rewrite' })
  await isAsked
  expect(await ui.find({ type: 'Text', text: /Haiku is rewriting/ })).toBeDefined()
  return { w, ui, reply: async () => { release(); await pressed } }
}

for (const origin of [ME, { kind: 'sdk' }] as const) {
  test(`${origin.kind}: sending the prompt while Haiku works drops the rewrite`, async ($, on) => {
    const { w, ui, reply } = await inFlight($, on)

    await $.prompt.submit({ text: w.box.text, wait: false, origin })
    type(w, '')
    await reply()
    expect(await ui.find({ type: 'Text', text: /Haiku/ })).toBeUndefined()
    await ui.unmount()
  })
}

test('a prompt the person did not send leaves the rewrite running', async ($, on) => {
  const { ui, reply } = await inFlight($, on)

  await $.prompt.submit({ text: 'a task finished', wait: false, origin: { kind: 'task-notification' } })
  await reply()
  expect(await ui.find({ type: 'Text', text: /Fix the failing test/ })).toBeDefined()
  await ui.unmount()
})

test('a reply that reaches the token cap says it may be cut', async ($, on) => {
  const w = world(on, () => answered('Fix the failing test in', 2048))
  type(w, 'fix the failing test in src/app.ts pls')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(await ui.find({ type: 'Text', text: /Fix the failing test in/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /may be cut/ })).toBeDefined()
  await ui.unmount()
})

test('a reply under the token cap carries no warning', async ($, on) => {
  const w = world(on, () => answered('Fix the failing test in src/app.ts.', 2047))
  type(w, 'fix the failing test in src/app.ts pls')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(await ui.find({ type: 'Text', text: /may be cut/ })).toBeUndefined()
  await ui.unmount()
})

test('a prompt the person did not send keeps the proposal and the draft mark', async ($, on) => {
  const w = world(on)
  const marks: unknown[] = []
  on('state.set', ($, e, next) => {
    if (e.key === 'hasDraft') marks.push(e.value)
    return next(e)
  })
  type(w, 'fix the failing test in src/app.ts pls')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  await $.prompt.submit({ text: 'a task finished', wait: false, origin: { kind: 'task-notification' } })
  expect(await ui.find({ type: 'Text', text: /Fix the failing test/ })).toBeDefined()
  expect(marks).toEqual([])

  await $.prompt.submit({ text: w.box.text, wait: false, origin: ME })
  expect(await ui.find({ type: 'Text', text: /Fix the failing test/ })).toBeUndefined()
  expect(marks).toEqual([false])
  await ui.unmount()
})

test('a call that runs out of time says so', async ($, on) => {
  const w = world(on, () => ({ isAnswered: false, reason: 'aborted', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }))
  type(w, 'fix the failing test in src/app.ts pls')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(await ui.find({ type: 'Text', text: /No rewrite: timed out/ })).toBeDefined()
  await ui.unmount()
})

test('Cancel goes back to the offer, with no error', async ($, on) => {
  const { ui, reply } = await inFlight($, on)

  await ui.press({ key: 'cancel' })
  await reply()
  expect(await ui.find({ key: 'rewrite' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /No rewrite/ })).toBeUndefined()
  await ui.unmount()
})

const SEARCH = 'the search asks the server on every letter, make it wait until i stop typing'
const REWRITTEN = 'The search sends a request on every keystroke. Make it wait until I stop typing.'
const DEBOUNCE = 'Debounce: waits until you stop typing before searching.'

test('the technique is offered apart with what it does, and Add puts only its name in the prompt', async ($, on) => {
  const w = world(on, () => answered(REWRITTEN), () => technique('Debounce', 'waits until you stop typing before searching.'))
  type(w, SEARCH)
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(await ui.find({ type: 'Text', text: DEBOUNCE })).toBeDefined()
  expect((await ui.findAll({ type: 'Text', text: REWRITTEN })).map(t => t.text)).toEqual([REWRITTEN])

  await ui.press({ key: 'add' })
  expect(await ui.find({ key: 'add' })).toBeUndefined()
  await ui.press({ key: 'use' })
  expect(w.box.text).toBe(`${REWRITTEN}\n\n(Debounce)`)
  await ui.unmount()
})

test('Use without Add leaves the technique out', async ($, on) => {
  const w = world(on, () => answered(REWRITTEN), () => technique('Debounce', 'waits until you stop typing before searching.'))
  type(w, SEARCH)
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  await ui.press({ key: 'use' })
  expect(w.box.text).toBe(REWRITTEN)
  await ui.unmount()
})

const SILENT: Record<string, () => unknown> = {
  'there is none': () => technique(''),
  'the draft names it already': () => technique('Debounce', 'waits', true),
  'the rewrite names it already': () => technique('keystroke', 'waits'),
  'the rewrite uses one of its two names': () => technique('Pulsación (keystroke)', 'waits'),
  'the reply is not JSON': () => answered('Debounce, I think'),
  'the call fails': () => ({ isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: { input_tokens: 0, output_tokens: 0 } }),
  'the call is refused': () => { throw new Error('blocked') },
}
for (const [why, hint] of Object.entries(SILENT)) {
  test(`no technique is offered when ${why}, and the rewrite still shows`, async ($, on) => {
    const w = world(on, () => answered(REWRITTEN), hint)
    type(w, SEARCH)
    const ui = await band($, 'terminal')

    await ui.press({ key: 'rewrite' })
    expect(await ui.find({ type: 'Text', text: REWRITTEN })).toBeDefined()
    expect(await ui.find({ key: 'add' })).toBeUndefined()
    await ui.unmount()
  })
}

const ALOUD = `${REWRITTEN} (debounce)\n\nHmm, I added "(debounce)", which is not in the draft. Correcting that:\n\n${REWRITTEN}`

test('a reply with Haiku\'s own comments is asked for again, and both count in the cost', async ($, on) => {
  const replies = [ALOUD, REWRITTEN]
  const w = world(on, () => answered(replies.shift() ?? ''))
  type(w, SEARCH)
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(w.asked.length).toBe(2)
  expect(await ui.find({ type: 'Text', text: /Hmm/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: REWRITTEN })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /23 in \/ 12 out/ })).toBeDefined()
  await ui.unmount()
})

test('two replies with comments end in an error, never in the box', async ($, on) => {
  const w = world(on, () => answered(ALOUD))
  type(w, SEARCH)
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(w.asked.length).toBe(2)
  expect(await ui.find({ type: 'Text', text: /No rewrite: / })).toBeDefined()
  expect(await ui.find({ key: 'use' })).toBeUndefined()
  await ui.unmount()
})

test('a phrase the person wrote is not taken for a comment', async ($, on) => {
  const w = world(on, () => answered('Hmm, should the search wait until I stop typing?'))
  type(w, 'hmm, should the search wait until i stop typing')
  const ui = await band($, 'terminal')

  await ui.press({ key: 'rewrite' })
  expect(w.asked.length).toBe(1)
  expect(await ui.find({ key: 'use' })).toBeDefined()
  await ui.unmount()
})
