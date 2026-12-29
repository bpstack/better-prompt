// Runs eval jobs through `$.model.complete`, the call the mod makes, so Haiku reads what it reads in the band.
// evals/run.mjs loads it with --plugin-dir and sends `/rewrite-eval {"jobs":[...],"concurrency":8}`.
export function register (on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'rewrite-eval', description: 'Run eval jobs for better-prompt' })
    return next(e)
  })

  on('command.run', { command: 'rewrite-eval' }, async ($, e) => {
    const { jobs, concurrency } = JSON.parse(e.args)
    const results = []
    let next = 0
    async function worker () {
      while (next < jobs.length) {
        const i = next++
        const { system, prompt, effort, schema } = jobs[i]
        const start = Date.now()
        try {
          const r = await $.model.complete({ model: 'haiku', system, prompt, effort, schema, maxTokens: 2048, timeoutMs: 30000 })
          results[i] = { ...r, ms: Date.now() - start }
        } catch (error) {
          results[i] = { isAnswered: false, reason: String(error) }
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, worker))
    return { text: JSON.stringify(results) }
  })
}
