import type { Bar, Limit, Span, Spent, Use } from '../types'

/** The ledger's finest grain: half an hour, so that a day starts on a slot in every time zone. */
export const SLOT = 1_800_000
export const HOUR = 3_600_000
export const DAY = 24 * HOUR
/** How long the ledger remembers. */
export const KEPT_DAYS = 31

/** A slot's tokens for one model: when, which (its place in `models`), and how many of each kind. */
type Row = [slot: number, model: number, ...use: Use]

/**
 * The tokens of this computer's chats from `from` on. Up to `to` they are settled. What came
 * after, up to `seen`, stands apart in `late`: answers may still grow there, so that every
 * count does it over.
 */
export type Ledger = { from: number; to: number; seen: number; models: string[]; rows: Row[]; late: Row[] }

/** One answer of the model. Its transcript holds it on several lines, each with the same count. */
export type Answer = { id: string; at: number; model: string; use: Use }
export type Answers = Map<string, Answer>

const NONE: Use = [0, 0, 0, 0]
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
const plus = (a: Use, b: Use): Use => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]]
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** The answer a transcript's line holds, if any. Most lines are told apart without parsing them. */
export function answerOf(line: string): Answer | null {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) {
    return null
  }
  let entry: unknown

  try {
    entry = JSON.parse(line)
  } catch {
    return null
  }
  if (!isRecord(entry) || entry.type !== 'assistant' || typeof entry.timestamp !== 'string' || !isRecord(entry.message)) {
    return null
  }
  const { id, model, usage } = entry.message
  const at = Date.parse(entry.timestamp)

  if (typeof model !== 'string' || !isRecord(usage) || Number.isNaN(at)) {
    return null
  }
  const use: Use = [count(usage.input_tokens), count(usage.output_tokens), count(usage.cache_read_input_tokens), count(usage.cache_creation_input_tokens)]

  // what the app itself wrote in the model's name used nothing
  return sizeOf(use) === 0 ? null : { id: typeof id === 'string' ? id : `${entry.timestamp} ${model}`, at, model, use }
}

/** An answer belongs to the moment of its first line, and its fullest count is the right one. */
export function take(answers: Answers, one: Answer): void {
  const was = answers.get(one.id)

  if (was === undefined) {
    answers.set(one.id, one)
  } else {
    answers.set(one.id, { ...was, at: Math.min(was.at, one.at), use: one.use[1] > was.use[1] ? one.use : was.use })
  }
}

/** The rows with the answers from `from` up to `to` added. `models` learns the names it lacks. */
function summed(rows: readonly Row[], models: string[], answers: Answers, from: number, to: number): Row[] {
  const sums = new Map<string, Row>(rows.map(row => [`${row[0]} ${row[1]}`, row]))

  for (const { at, model, use } of answers.values()) {
    if (at < from || at >= to) {
      continue
    }
    if (!models.includes(model)) {
      models.push(model)
    }
    const slot = Math.floor(at / SLOT)
    const key = `${slot} ${models.indexOf(model)}`
    const [, , ...held] = sums.get(key) ?? [0, 0, ...NONE]
    sums.set(key, [slot, models.indexOf(model), ...plus(held, use)])
  }

  return [...sums.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

/**
 * The ledger with the answers from `from` up to `to` settled, a stretch it did not cover yet.
 * With `seen` that stretch is the newest, and the answers after it are the late ones.
 */
export function added(was: Ledger | null, answers: Answers, from: number, to: number, seen?: number): Ledger {
  const models = [...(was?.models ?? [])]
  const end = Math.max(was?.to ?? to, to)
  const oldest = Math.floor((end - KEPT_DAYS * DAY) / SLOT)

  return {
    from: Math.min(was?.from ?? from, from), to: end, seen: seen ?? was?.seen ?? to, models,
    rows: summed(was?.rows ?? [], models, answers, from, to).filter(([slot]) => slot >= oldest),
    late: seen === undefined ? was?.late ?? [] : summed([], models, answers, to, seen),
  }
}

/** What is stored may be from another version, or not ours at all. */
export function ledgerOf(stored: unknown): Ledger | null {
  if (!isRecord(stored) || ![stored.from, stored.to, stored.seen].every(count) || ![stored.models, stored.rows, stored.late].every(Array.isArray)) {
    return null
  }
  const { models, rows, late } = stored as { models: unknown[]; rows: unknown[]; late: unknown[] }
  const isSound = models.every(model => typeof model === 'string') &&
    [...rows, ...late].every(row => Array.isArray(row) && row.length === 6 && row.every(value => typeof value === 'number' && value >= 0) && row[1] < models.length)

  return isSound ? (stored as Ledger) : null
}

export const sizeOf = (use: Use) => use[0] + use[1] + use[2] + use[3]
/** Without what was only read again from the cache. */
export const freshOf = (use: Use) => use[0] + use[1] + use[3]

export const SPANS: readonly { id: Span; name: string }[] = [
  { id: 'saat5', name: '5 saat' }, { id: 'gun', name: '24 saat' }, { id: 'hafta', name: '7 gün' }, { id: 'ay', name: '30 gün' },
]

const two = (value: number) => String(value).padStart(2, '0')
const clockOf = (at: number) => `${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`
const dateOf = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' })
const wholeDateOf = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })
const weekdayOf = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' })
const longDayOf = new Intl.DateTimeFormat('tr-TR', { weekday: 'long' })

/** That hour by the clock here, `back` days ago. A day is not always 24 hours long. */
export function midnight(now: number, back = 0, hour = 0): number {
  const day = new Date(now)

  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - back, hour).getTime()
}

/** Where a span's bars start, and what they are called. The last one is still filling. */
function startsOf(span: Span, now: number): { at: number; label: string; when: string }[] {
  const steps = (many: number, wide: number, every: number) => {
    const last = Math.floor(now / wide) * wide

    return Array.from({ length: many }, (_, i) => last - (many - 1 - i) * wide)
      .map((at, i) => ({ at, label: (many - 1 - i) % every === 0 ? clockOf(at) : '', when: `${clockOf(at)}-${clockOf(at + wide)}` }))
  }

  if (span === 'saat5') {
    return steps(10, SLOT, 3)
  }
  if (span === 'gun') {
    return steps(24, HOUR, 6)
  }
  if (span === 'hafta') {
    return Array.from({ length: 28 }, (_, i) => ({ back: 6 - Math.floor(i / 4), hour: (i % 4) * 6 })).map(({ back, hour }) => {
      const at = midnight(now, back, hour)

      return { at, label: hour === 0 ? weekdayOf.format(at) : '', when: `${longDayOf.format(at)} ${two(hour)}:00-${two((hour + 6) % 24)}:00` }
    })
  }

  return Array.from({ length: 30 }, (_, i) => midnight(now, 29 - i)).map((at, i) => ({ at, label: (29 - i) % 7 === 0 ? dateOf.format(at) : '', when: wholeDateOf.format(at) }))
}

function useBetween(rows: readonly Row[], from: number, to: number): Use {
  return rows.reduce<Use>((sum, [slot, , ...use]) => (slot * SLOT >= from && slot * SLOT < to ? plus(sum, use) : sum), NONE)
}

function barsOf(rows: readonly Row[], span: Span, now: number): Bar[] {
  const starts = startsOf(span, now)

  return starts.map(({ at, label, when }, i) => ({ label, when, use: useBetween(rows, at, starts[i + 1]?.at ?? Infinity) }))
}

/** A ledger not brought up to date for longer than this lacks its newest part. */
const STALE = 600_000

/** Everything the display and the panel show, worked out once a look. */
export function spentOf(ledger: Ledger, now: number, limits: Limit[]): Spent {
  const rows = [...ledger.rows, ...ledger.late]
  const spans = Object.fromEntries(SPANS.map(({ id }) => {
    const from = startsOf(id, now)[0]?.at ?? now
    const models = ledger.models
      .map((model, i) => ({ name: modelName(model), use: useBetween(rows.filter(row => row[1] === i), from, Infinity) }))
      .filter(({ use }) => sizeOf(use) > 0)
      .sort((a, b) => sizeOf(b.use) - sizeOf(a.use))

    return [id, { bars: barsOf(rows, id, now), models, isWhole: ledger.from <= from + HOUR && ledger.seen >= now - STALE }]
  })) as Spent['spans']

  return { spans, today: useBetween(rows, midnight(now), Infinity), limits }
}

export const totalOf = (parts: readonly { use: Use }[]): Use => parts.reduce<Use>((sum, { use }) => plus(sum, use), NONE)

/** `claude-opus-5-6` as a person says it. */
export function modelName(id: string): string {
  const [, family, version] = /^(?:.*\.)?claude-([a-z]+)-(\d+(?:-\d{1,2})?)(?:-|$|@)/.exec(id) ?? []

  return family && version ? `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version.replace('-', '.')}` : id
}

const digits = (value: number) => value.toLocaleString('tr-TR', { maximumFractionDigits: value < 100 ? 1 : 0 })

/** Tokens as a person says them: 85,7 milyon. */
export function tokensText(value: number): string {
  // 999.960 would round to "1.000 bin": it is a million by then
  return value >= 999_500_000 ? `${(value / 1e9).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} milyar`
    : value >= 999_500 ? `${digits(value / 1e6)} milyon`
      : value >= 1000 ? `${digits(value / 1000)} bin` : String(value)
}

const LIMITS: Record<string, string> = { five_hour: '5 saatlik limit', seven_day: 'Haftalık limit' }

export function limitsOf(windows: readonly { kind: string; percentUsed: number; resetsAt?: string }[], now: number): Limit[] {
  return windows.flatMap(({ kind, percentUsed, resetsAt }) => {
    const name = LIMITS[kind]
    const left = resetsAt === undefined ? NaN : Date.parse(resetsAt) - now

    // a window that has turned over since is not known any more
    return name === undefined || left <= 0 ? [] : [{ name, percent: Math.round(percentUsed), left: Number.isNaN(left) ? '' : leftText(left) }]
  })
}

function leftText(ms: number): string {
  const minutes = Math.ceil(ms / 60_000)
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60)]

  return `${days > 0 ? `${days} gün ${hours} saat` : hours > 0 ? `${hours} saat ${minutes % 60} dk` : `${minutes} dk`} sonra sıfırlanır`
}
