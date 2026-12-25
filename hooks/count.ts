import type { EngineInterface, FsEntry } from 'claude-code'

import { added, answerOf, DAY, ledgerOf, take } from './tokens'
import type { Answers, Ledger } from './tokens'

/**
 * Counts the tokens of every chat on this computer from their transcripts, which reach
 * gigabytes. Each is read from its end back to where the ledger is settled, so a look costs
 * what was written lately. One open chat counts for all of them.
 */

export const LEDGER = 'tokenlar'
const LEASE = 'sayan'
const LEASED = 45_000
const PIECE = 2_000_000
/** A line longer than this holds a picture or a tool's output, never the model's answer. */
const LONGEST = 8_000_000
/**
 * No answer takes longer than this from its first line to its last, on the disk too; the longest
 * of thousands took three minutes. What is younger is not settled yet. And a stretch is read
 * from this much before its start, as an answer belongs to the moment of its first line.
 */
export const GROWING = 15 * 60_000
/** A clock that was ahead and is right again leaves a ledger from the future. */
const AHEAD = 60_000
/** A file that cannot be read stops the count for this long, and is left out from then on. */
const PATIENCE = 120_000
/** A break after this much, so that a first count of gigabytes leaves the computer its breath. */
const BREATH = 64_000_000
/** The first count goes back in three strides, so that today shows within seconds. */
const STRIDES = [DAY, 7 * DAY, 30 * DAY]

type Place = { path: string; size: number }

/** Since when each path could not be read. */
const misses = new Map<string, number>()

/**
 * What `work` gets from a file or folder, or `without` where it is gone. One that cannot be read
 * right now fails the count: the next look does it over, and nothing is written down as counted.
 */
async function tried<T>($: EngineInterface, path: string, without: T, work: () => Promise<T>): Promise<T> {
  try {
    const answer = await work()
    misses.delete(path)

    return answer
  } catch (error) {
    if (/ENOENT|ENOTDIR/.test(String(error))) {
      return without
    }
    const now = await $.clock.now()
    const since = misses.get(path) ?? now
    misses.set(path, since)

    if (now - since < PATIENCE) {
      throw error
    }

    return without
  }
}

function list($: EngineInterface, path: string): Promise<FsEntry[]> {
  return tried($, path, [], () => $.fs.list(path))
}

function transcriptsIn(folder: string, entries: readonly FsEntry[], since: number): Place[] {
  return entries
    .filter(({ name, kind, mtimeMs }) => kind === 'file' && name.endsWith('.jsonl') && mtimeMs >= since)
    .map(({ name, size }) => ({ path: `${folder}/${name}`, size }))
}

/** The transcripts in a folder and in all those under it. */
async function dig($: EngineInterface, folder: string, since: number): Promise<Place[]> {
  const entries = await list($, folder)
  const folders = entries.filter(({ kind }) => kind === 'dir')
  const deeper = await Promise.all(folders.map(({ name }) => dig($, `${folder}/${name}`, since)))

  return [...transcriptsIn(folder, entries, since), ...deeper.flat()]
}

/** The transcripts written to since then: the chats' own, and their agents' beside them. */
async function writtenSince($: EngineInterface, root: string, since: number): Promise<Place[]> {
  const places: Place[] = []

  // without this one there is nothing to count: its failure is never an empty computer
  for (const project of await $.fs.list(`${root}/projects`)) {
    if (project.kind === 'dir') {
      const folder = `${root}/projects/${project.name}`
      const entries = await list($, folder)
      // an agent at work writes to its chat's transcript too, sooner or later: old chats are let be
      const written = new Map(entries.map(({ name, mtimeMs }) => [name, mtimeMs]))
      const chats = entries.filter(({ name, kind }) => kind === 'dir' && (written.get(`${name}.jsonl`) ?? Infinity) >= since - DAY)
      const agents = await Promise.all(chats.map(({ name }) => dig($, `${folder}/${name}/subagents`, since)))
      places.push(...transcriptsIn(folder, entries, since), ...agents.flat())
    }
  }

  return places
}

/** Reads a transcript from its end back to `since`. */
async function readBack($: EngineInterface, { path, size }: Place, since: number, answers: Answers, onRead: (bytes: number) => Promise<void>) {
  let end = size
  let rest = ''
  let isDone = false

  while (end > 0 && !isDone) {
    const from = Math.max(0, end - PIECE)
    const text = (await $.fs.read(path, { offset: from, length: end - from })) + rest
    const lines = text.split('\n')
    // the first line's start lies in the piece before
    rest = from > 0 ? lines.shift() ?? '' : ''

    if (rest.length > LONGEST) {
      rest = ''
    }
    for (const line of lines) {
      const answer = answerOf(line)

      if (answer !== null) {
        take(answers, answer)
        isDone ||= answer.at < since - GROWING
      }
    }
    await onRead(end - from)
    end = from
  }
}

/** Whether a ledger can be gone on with: neither older than what it covers, nor from the future. */
export const isUsable = (was: Ledger, now: number) => was.to >= now - 30 * DAY && was.seen <= now + AHEAD

/** The stretch to settle next: the newest first, which ends in the late part, then a stride further back. */
export function strideOf(was: Ledger | null, now: number, pace: number): { from: number; to: number; seen?: number } | null {
  const settled = now - GROWING

  if (was === null) {
    return { from: now - DAY, to: settled, seen: now }
  }
  if (now - was.seen >= pace) {
    return { from: was.to, to: Math.max(was.to, settled), seen: now }
  }
  const further = STRIDES.find(stride => was.from > now - stride + DAY / 2)

  return further === undefined ? null : { from: now - further, to: was.from }
}

const me = `${Math.random()}`

/** Whether this chat is the one to count now. Another's word lapses by itself if it is closed. */
async function isMine($: EngineInterface, now: number): Promise<boolean> {
  const { value, version } = await $.store.get(LEASE, { isVersioned: true })
  const { by, until } = (value ?? {}) as { by?: string; until?: number }

  if (by !== me && typeof until === 'number' && until > now && until <= now + LEASED) {
    return false
  }

  return (await $.store.set(LEASE, { by: me, until: now + LEASED }, { ifVersion: version })).isSet
}

/** Lets the next chat count at once. Where this fails, the word lapses by itself. */
async function release($: EngineInterface) {
  const { value, version } = await $.store.get(LEASE, { isVersioned: true })

  if ((value as { by?: string } | undefined)?.by === me) {
    await $.store.set(LEASE, { by: me, until: 0 }, { ifVersion: version })
  }
}

const isSame = (a: Ledger | null, b: Ledger | null) => a?.from === b?.from && a?.to === b?.to && a?.seen === b?.seen

/**
 * Counts one stretch and writes it down, if it is time and no other chat is at it. Answers
 * whether anything was added, so that a first count goes on to its next stride at once.
 */
export async function countOn($: EngineInterface, root: string, pace: number): Promise<boolean> {
  const now = await $.clock.now()
  const kept = ledgerOf(await $.store.get(LEDGER))
  const was = kept !== null && isUsable(kept, now) ? kept : null
  const stride = strideOf(was, now, pace)

  if (stride === null || !(await isMine($, now))) {
    return false
  }

  try {
    return await settle($, root, now, kept, was, stride)
  } finally {
    await release($).catch(() => undefined)
  }
}

async function settle(
  $: EngineInterface, root: string, now: number, kept: Ledger | null, was: Ledger | null, { from, to, seen }: { from: number; to: number; seen?: number },
): Promise<boolean> {
  const answers: Answers = new Map()
  let sinceBreath = 0
  let leasedAt = now
  let isLost = false

  for (const place of await writtenSince($, root, from)) {
    await tried($, place.path, undefined, () => readBack($, place, from, answers, async bytes => {
      sinceBreath += bytes

      if (sinceBreath > BREATH) {
        sinceBreath = 0
        await $.clock.sleep(40)
        const at = await $.clock.now()

        if (at - leasedAt > LEASED / 3) {
          // a store that is busy says nothing about whose turn it is: the next breath asks again
          const isStillMine = await isMine($, at).catch(() => null)
          leasedAt = isStillMine === null ? leasedAt : at
          isLost ||= isStillMine === false
        }
      }
    }))

    if (isLost) {
      return false
    }
  }
  const next = added(was, answers, from, to, seen)

  // written only over the very ledger it was added to: two counts of one stretch never both land
  for (let i = 0; i < 4; i++) {
    const { value, version } = await $.store.get(LEDGER, { isVersioned: true })

    if (!isSame(ledgerOf(value), kept)) {
      return false
    }
    if ((await $.store.set(LEDGER, next, { ifVersion: version })).isSet) {
      return true
    }
  }

  return false
}
