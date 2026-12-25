import type { Card, Kind } from '../types'
import { kindOf, LABELS, SHORT } from './activity'
import { slotsOf, timeText } from './timeline'
import type { Span } from './timeline'

/** The most a chat's bar can show, in slots of 4% each. */
const SLOTS = 25
/** A line still unfinished at this length is given up; a picture's is up to 2 MB. */
const LONGEST = 4_000_000
export const KEPT = 3000
const WRAP_UP = 'mcp__ccd_turn__wrap_up'

/** What the app writes of a chat that is open now. Times are milliseconds. */
export type Chat = {
  id: string
  cwd: string
  name: string
  status: 'busy' | 'waiting' | 'idle'
  since: number
}

/** Reads one of the app's records of an open chat; null for anything but a person's chat. */
export function chatOf(text: string): Chat | null {
  let row: unknown

  try {
    row = JSON.parse(text)
  } catch {
    return null // half written: the next look finds it whole
  }
  if (typeof row !== 'object' || row === null) {
    return null
  }
  const { sessionId, cwd, name, status, statusUpdatedAt, startedAt, kind } = row as Record<string, unknown>
  const since = typeof statusUpdatedAt === 'number' ? statusUpdatedAt : startedAt

  // the id becomes part of a path
  if (kind !== 'interactive' || typeof sessionId !== 'string' || !/^[\w-]+$/.test(sessionId)) {
    return null
  }
  if (typeof cwd !== 'string' || typeof since !== 'number') {
    return null
  }

  return {
    id: sessionId,
    cwd,
    name: typeof name === 'string' && name.trim() !== '' ? name.trim() : 'Adsız sohbet',
    status: status === 'busy' || status === 'waiting' ? status : 'idle',
    since,
  }
}

/**
 * A chat as it was followed from look to look, because its record tells only when its status
 * last changed: an answered question or a long turn's summary starts that clock over.
 */
export type Followed = Chat & {
  /** The earliest time its turn is known to have gone on; `isSure` when its start was seen. */
  began: number | null
  isSure: boolean
  /** When it was last put to work. */
  again: number | null
}

export function follow(was: Followed | undefined, chat: Chat): Followed {
  const started = chat.status === 'busy' ? chat.since : null

  if (was === undefined || was.id !== chat.id) {
    return { ...chat, began: started, again: started, isSure: false }
  }
  if (was.status === 'idle' && chat.status !== 'idle') {
    return { ...chat, began: chat.since, again: chat.since, isSure: true }
  }
  if (was.status === 'idle' && was.since !== chat.since) {
    return { ...chat, began: null, again: null, isSure: false } // a whole turn between two looks
  }

  // an answered question does not put it to work anew
  const again = was.status === 'waiting' ? was.again : (started ?? was.again)

  return { ...chat, began: was.began ?? started, again, isSure: was.isSure }
}

export const folderOf = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, '-')

/**
 * What a chat's transcript told of its tool calls: their names and times, and nothing else.
 * It is fed the file's end piece by piece, cut anywhere, and can then be fed backwards.
 */
export type Notes = {
  spans: Span[]
  open: Map<string, Span | null>
  /** Answers to calls made before the part that was read. */
  answered: Map<string, number>
  /** The first and the newest message of Claude's that was read. */
  first: { id: unknown; at: number } | null
  message: unknown
  /** The time of the first row read; what came before is unknown. */
  seen: number | null
  /** The time of the last row read. */
  last: number | null
  /** When the turns that were read were asked for, the newest last. */
  prompts: number[]
  /** The last call ended the turn with a question. */
  isBlocked: boolean
  /** The cut line the reading began with, for the piece before it; null when it is too long. */
  head: string | null
  rest: string
  /** Dropping everything up to the next line's start. */
  isSkipping: boolean
  isAtHead: boolean
}

export const blankNotes = (isMidLine: boolean): Notes => ({
  spans: [], open: new Map(), answered: new Map(), first: null, message: undefined, seen: null, last: null, prompts: [], isBlocked: false,
  head: '', rest: '', isSkipping: isMidLine, isAtHead: isMidLine,
})

const joined = (a: string | null, b: string) => (a === null || a.length + b.length > LONGEST ? null : a + b)

export function feed(notes: Notes, piece: string) {
  const lines = piece.split('\n')
  const last = lines.pop() ?? ''

  for (const line of lines) {
    if (notes.isSkipping) {
      notes.head = notes.isAtHead ? joined(notes.head, line) : notes.head
      notes.isSkipping = false
      notes.isAtHead = false
    } else {
      readLine(notes, notes.rest + line)
    }
    notes.rest = ''
  }
  if (notes.isAtHead) {
    notes.head = joined(notes.head, last)
  } else if (!notes.isSkipping) {
    notes.rest += last
    notes.isSkipping = notes.rest.length > LONGEST
  }
  if (notes.isSkipping) {
    notes.rest = ''
  }
}

/** Takes in the piece of the file right before all that was read so far. */
export function feedOlder(notes: Notes, piece: string, isStart: boolean) {
  const lines = piece.split('\n')
  const last = lines.pop() ?? ''
  const whole = joined(last, notes.head ?? '') !== null && notes.head !== null ? last + notes.head : null

  if (lines.length === 0 && !isStart) {
    notes.head = whole // one line longer than the piece

    return
  }
  const first = isStart ? '' : (lines.shift() ?? '')
  const older = { ...blankNotes(false), answered: notes.answered }

  for (const line of whole === null ? lines : [...lines, whole]) {
    readLine(older, line)
  }
  for (const [id, span] of older.open) {
    if (notes.first !== null && notes.first.id !== older.message) {
      close(span, notes.first.at)
    } else {
      notes.open.set(id, span)
    }
  }
  notes.message = notes.first === null ? older.message : notes.message
  notes.first = older.first ?? notes.first
  notes.head = isStart ? '' : joined(first, '')
  notes.spans = [...older.spans, ...notes.spans]
  notes.seen = older.seen ?? notes.seen
  notes.prompts = [...older.prompts, ...notes.prompts].slice(-KEPT)
  notes.last ??= older.last
}

type Item = { type?: unknown; id?: unknown; name?: unknown; tool_use_id?: unknown; text?: unknown; input?: { blocked?: unknown } }
type Row = { type?: unknown; timestamp?: unknown; isSidechain?: unknown; isMeta?: unknown; promptSource?: unknown; isCompactSummary?: unknown; message?: { id?: unknown; content?: unknown } }

function readLine(notes: Notes, line: string) {
  // most of the file is text and pictures: look before parsing
  if (line.length > LONGEST || !/"type":\s*"(assistant|user)"/.test(line) || line.includes('"api-request-blob"')) {
    return
  }
  let row: Row | null

  try {
    row = JSON.parse(line) as Row | null
  } catch {
    return
  }
  const at = typeof row?.timestamp === 'string' ? Date.parse(row.timestamp) : NaN

  // of the app's own rows, only those that start a turn count
  const isAside = row?.isMeta === true && row.promptSource !== 'system'

  if (!row || row.isSidechain === true || isAside || row.isCompactSummary === true || Number.isNaN(at)) {
    return
  }
  const content = row.message?.content
  const items: (Item | null)[] = Array.isArray(content) ? content : [{ type: 'text', text: content }]

  if (row.type === 'assistant') {
    const id = row.message?.id
    notes.seen ??= at
    notes.last = at

    // every call is answered before the next message: one still open lost its answer to the reading
    if (id !== notes.message) {
      notes.open.forEach(span => close(span, at))
      notes.open.clear()
    }
    notes.message = id
    notes.first ??= { id, at }
    items.filter(item => item?.type === 'tool_use').forEach(item => begin(notes, item as Item, at))
  } else if (row.type === 'user') {
    const answers = items.filter(item => item?.type === 'tool_result')
    notes.seen ??= at
    notes.last = at

    // no answer, and not the note that the person stopped the turn: something new was asked
    if (answers.length === 0 && !items.some(item => typeof item?.text === 'string' && item.text.startsWith('[Request interrupted'))) {
      notes.prompts = [...notes.prompts, at].slice(-KEPT)
      notes.isBlocked = false
    }
    answers.forEach(item => end(notes, item?.tool_use_id, at))
  }
}

function close(span: Span | null, at: number) {
  if (span !== null) {
    span.to = Math.max(span.from, at)
  }
}

function begin(notes: Notes, item: Item, at: number) {
  if (typeof item.id !== 'string' || typeof item.name !== 'string' || notes.open.has(item.id)) {
    return
  }
  const kind = kindOf(item.name)
  const to = notes.answered.get(item.id) ?? null
  notes.answered.delete(item.id)
  const span = kind === null ? null : { kind, from: at, to }
  notes.isBlocked = item.name === WRAP_UP && item.input?.blocked === true

  if (to === null) {
    notes.open.set(item.id, span)
  }
  if (span !== null) {
    notes.spans.push(span)

    if (notes.spans.length > KEPT) {
      notes.spans.shift()
      notes.seen = notes.spans[0]?.from ?? at
    }
  }
}

function end(notes: Notes, id: unknown, at: number) {
  if (typeof id !== 'string') {
    return
  }
  const span = notes.open.get(id)

  if (span === undefined) {
    notes.answered.set(id, at)
  } else {
    close(span, at)
    notes.open.delete(id)
  }
}

/** When the turn on a chat's card ended: an app opened again gives its quiet chats a new clock. */
const endOf = (chat: Chat, notes: Notes | undefined) =>
  chat.status === 'busy' ? Infinity : chat.status === 'idle' ? Math.min(chat.since, notes?.last ?? Infinity) : chat.since

/** When it began; null when that is not known (yet). */
export function startOf(chat: Followed, notes: Notes | undefined): number | null {
  const { began, again, isSure } = chat
  const prompts = notes?.prompts ?? []
  // asked as it was put to work: a turn of its own, right behind the last one
  const own = again === null ? undefined : prompts.find(prompt => Math.abs(prompt - again) <= 5000)
  const start = own !== undefined ? Math.min(own, again ?? own) : isSure ? began : Math.min(began ?? Infinity, prompts.at(-1) ?? Infinity)

  return start !== null && start < endOf(chat, notes) && start !== Infinity ? start : null
}

/** Whether the part before what was read still belongs to the turn on the card. */
export function isMissing(chat: Followed, notes: Notes): boolean {
  // not before the cut line it began in has come to its end
  if (notes.isAtHead || notes.spans.length >= KEPT) {
    return false
  }
  const start = startOf(chat, notes)

  return (!chat.isSure && notes.prompts.length === 0) || (start !== null && (notes.seen ?? Infinity) > start)
}

/** A chat's stage: the kind of the call it waits on, `think` between calls, null when idle. */
export function stageOf(chat: Followed, notes: Notes | undefined): { kind: Kind | null; since: number } {
  if (chat.status === 'waiting') {
    return { kind: 'ask', since: chat.since }
  }
  if (chat.status === 'idle') {
    return { kind: notes?.isBlocked ? 'ask' : null, since: endOf(chat, notes) }
  }
  const since = startOf(chat, notes) ?? chat.since
  // a call the person stopped is never answered, so those of an earlier turn do not count
  const calls = [...(notes?.open.values() ?? [])]
    .flatMap(span => (span && span.from >= since - 5000 ? [span] : []))
    .sort((a, b) => a.from - b.from)
  const asking = calls.find(span => span.kind === 'ask')

  return asking ? { kind: 'ask', since: asking.from } : { kind: calls.at(-1)?.kind ?? 'think', since }
}

const RANK = (card: { kind: Kind | null }) => (card.kind === 'ask' ? 0 : card.kind === null ? 2 : 1)

/** The cards, those that wait for the person first, then the working ones, then the quiet. */
export function cardsOf(chats: readonly { chat: Followed; notes?: Notes | undefined }[], hereId: string, now: number): Card[] {
  return chats
    .map(({ chat, notes }) => {
      const { kind, since } = stageOf(chat, notes)
      const start = startOf(chat, notes)
      const end = Math.min(endOf(chat, notes), now)
      const runs = start === null ? [] : slotsOf(notes?.spans ?? [], start, end, SLOTS, notes?.seen ?? end)

      return { since, card: { id: chat.id, name: chat.name, isHere: chat.id === hereId, kind, time: timeText(now - since), short: timeText(now - since, true), runs } }
    })
    .sort((a, b) => RANK(a.card) - RANK(b.card) || b.since - a.since || (a.card.id < b.card.id ? -1 : 1))
    .map(({ card }) => card)
}

// 2 sa 14 dk, or 2:14 sa
const tight = (time: string) =>
  time.replace(/^(\d+) sa (\d+) dk$/, (_, hours: string, minutes: string) => `${hours}:${minutes.padStart(2, '0')} sa`)

const longest = (texts: readonly string[]) => Math.max(0, ...texts.map(text => [...text].length))

export type Table = { name: number; label: number; time: number; rows: { card: Card; name: string; label: string; time: string }[] }

/**
 * The cards as a table `room` cells wide, two cells between its columns: the stages lose
 * words first, then the times their minutes, so that the names stay readable.
 */
export function tableOf(cards: readonly Card[], room: number): Table {
  const forms = [
    { label: LABELS, time: (card: Card) => card.time },
    { label: SHORT, time: (card: Card) => card.time },
    { label: SHORT, time: (card: Card) => tight(card.time) },
    { label: SHORT, time: (card: Card) => card.short },
    { label: null, time: (card: Card) => card.short },
  ]
  const tables = forms.map(form => {
    const rows = cards.map(card => ({ card, label: card.kind === null || form.label === null ? '' : form.label[card.kind], time: form.time(card) }))
    const label = longest(rows.map(row => row.label))
    // a cell to spare: some letters are a hair wider than one, and `1 gün` would break in two
    const time = longest(rows.map(row => row.time)) + 1

    return { label, time, name: room - time - 2 - (label > 0 ? label + 2 : 0), rows }
  })
  const wanted = Math.min(longest(cards.map(card => card.name)), 24)
  const table = tables.find(({ name }) => name >= wanted) ?? (tables.at(-1) as (typeof tables)[number])

  return { ...table, rows: table.rows.map(row => ({ ...row, name: cut(row.card.name, table.name) })) }
}

export function cut(text: string, room: number): string {
  const letters = [...text]

  return letters.length <= room ? text : `${letters.slice(0, Math.max(room - 1, 0)).join('').trimEnd()}…`
}

/** What a chat takes, in rows: its line, its bar and the room to the next one. */
export const EACH = 1.75
/** What the thin border and its inset take, as measured on the app's screen. */
const FRAME = 1.6

/** The rows a panel of `count` chats takes, with a line for those left out. */
export const rowsOf = (count: number, more: number) => FRAME + count * EACH + (more > 0 ? 1 : 0)

/** The cards that fit in `rows`, and how many are left out. */
export function fitting(cards: readonly Card[], rows: number, most = 8): { shown: Card[]; more: number } {
  let count = Math.min(cards.length, most)

  while (count > 0 && rowsOf(count, cards.length - count) > rows) {
    count -= 1
  }

  return { shown: cards.slice(0, count), more: cards.length - count }
}
