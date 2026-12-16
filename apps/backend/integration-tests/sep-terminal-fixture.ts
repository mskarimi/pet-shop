type Priority = "verify" | "callback" | "fallback"
const priorityOrder: Record<Priority, number> = { verify: 0, callback: 1, fallback: 2 }

export function fixtureTerminal(concurrency: number) {
  const queue: { order: number; deadline: number; start: () => Promise<void> }[] = []
  const measurements: { name: string; queueDelayMs: number; responseMs: number }[] = []
  let active = 0
  let peak = 0

  function dispatch() {
    queue.sort((a, b) => a.order - b.order || a.deadline - b.deadline)
    while (active < concurrency && queue.length) {
      const job = queue.shift()!
      active++
      peak = Math.max(peak, active)
      void job.start().finally(() => {
        active--
        dispatch()
      })
    }
  }

  return {
    measurements,
    get peak() { return peak },
    run<T>(name: string, priority: Priority, deadline: Date, provider: () => Promise<T>) {
      const queuedAt = performance.now()
      return new Promise<T>((resolve, reject) => {
        queue.push({
          order: priorityOrder[priority], deadline: deadline.getTime(),
          start: async () => {
            const startedAt = performance.now()
            const sample = { name, queueDelayMs: Math.round(startedAt - queuedAt), responseMs: 0 }
            measurements.push(sample)
            try {
              resolve(await provider())
            } catch (error) {
              reject(error)
            } finally {
              sample.responseMs = Math.round(performance.now() - startedAt)
            }
          },
        })
        dispatch()
      })
    },
  }
}
