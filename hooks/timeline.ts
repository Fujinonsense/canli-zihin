import type { Kind, Run } from '../types'

/** One stretch of work. `to` is null while it is still going. */
export type Span = { kind: Kind; from: number; to: number | null }

/**
 * Cuts the time from `from` to `to` into `count` equal slots. Each gets the kind that most
 * of it went to: the time between calls is thinking, and the time before `seen`, of which
 * nothing is known, is null. Equal neighbours come back as one run.
 */
export function slotsOf(spans: readonly Span[], from: number, to: number, count: number, seen = from): Run[] {
  const runs: Run[] = []
  const step = (to - from) / count

  if (!(step > 0)) {
    return [{ kind: 'think', slots: count }]
  }
  for (let i = 0; i < count; i++) {
    const start = from + i * step
    const kind = start + step / 2 < seen ? null : kindIn(spans, start, start + step, to)
    const last = runs.at(-1)

    if (last !== undefined && last.kind === kind) {
      last.slots += 1
    } else {
      runs.push({ kind, slots: 1 })
    }
  }

  return runs
}

function kindIn(spans: readonly Span[], start: number, end: number, now: number): Kind {
  const spent = new Map<Kind, number>()
  const until = new Map<Kind, number>()
  let covered = start
  let working = 0

  // calls that ran side by side cover their stretch of time once, all of them and each kind
  for (const span of spans) {
    const from = Math.max(span.from, start)
    const to = Math.min(span.to ?? now, end)

    if (to > from) {
      const before = until.get(span.kind) ?? start
      spent.set(span.kind, (spent.get(span.kind) ?? 0) + Math.max(0, to - Math.max(from, before)))
      until.set(span.kind, Math.max(before, to))
      working += Math.max(0, to - Math.max(from, covered))
      covered = Math.max(covered, to)
    }
  }
  let kind: Kind = 'think'
  let most = end - start - working

  for (const [other, time] of spent) {
    if (time > most) {
      kind = other
      most = time
    }
  }

  return kind
}

/** `38 sn`, `12 dk`, `2 sa 14 dk`, `3 gün`; `isShort` keeps the first number alone. */
export function timeText(ms: number, isShort = false): string {
  const minutes = Math.floor(Math.max(ms, 0) / 60_000)
  const hours = Math.floor(minutes / 60)

  if (minutes < 1) {
    return `${Math.floor(Math.max(ms, 0) / 1000)} sn`
  }
  if (hours < 1) {
    return `${minutes} dk`
  }
  if (hours < 24) {
    return isShort || minutes % 60 === 0 ? `${hours} sa` : `${hours} sa ${minutes % 60} dk`
  }

  return `${Math.floor(hours / 24)} gün`
}
