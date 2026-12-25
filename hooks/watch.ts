import type { EngineInterface } from 'claude-code'

import type { Card } from '../types'
import { blankNotes, cardsOf, chatOf, feed, feedOlder, folderOf, follow, isMissing } from './chats'
import type { Followed, Notes } from './chats'

/** The most read of one transcript at a time: they reach hundreds of megabytes. */
const MOST = 2_000_000
/** After a longer stretch than this between two looks, a transcript is read anew from its end. */
const LEAP = 16_000_000
/** How far back a turn's start is looked for, a piece at each look. */
const FARTHEST = 64_000_000
const MOST_CHATS = 12

type Held = { from: number; size: number; notes: Notes }

// Kept from one look to the next, so that each reads only what was added.
const records = new Map<string, { mtimeMs: number; chat: Followed }>()
const transcripts = new Map<string, Held>()

/** `<root>/projects/<folder>/<id>.jsonl`, taken apart. */
export function placeOf(transcriptPath: string): { root: string; id: string } | null {
  const found = /^(.*)[\\/]projects[\\/][^\\/]+[\\/]([\w-]+)\.jsonl$/.exec(transcriptPath)

  return found?.[1] && found[2] ? { root: found[1], id: found[2] } : null
}

/** The chats open on this computer. Beside each record lies a key: those are never touched. */
async function openChats($: EngineInterface, root: string): Promise<Followed[]> {
  const entries = (await $.fs.list(`${root}/sessions`)).filter(({ name, kind }) => kind === 'file' && /^\d+\.json$/.test(name))
  const names = new Set(entries.map(({ name }) => name))

  for (const name of records.keys()) {
    if (!names.has(name)) {
      records.delete(name)
    }
  }
  for (const { name, mtimeMs } of entries) {
    if (records.get(name)?.mtimeMs !== mtimeMs) {
      const text = await $.fs.read(`${root}/sessions/${name}`, { length: 65_536 }).catch(() => '')
      const chat = chatOf(text)

      // caught half written, it stays as it was until the next look
      if (chat !== null) {
        records.set(name, { mtimeMs, chat: follow(records.get(name)?.chat, chat) })
      }
    }
  }

  return [...records.values()]
    .map(({ chat }) => chat)
    .sort((a, b) => b.since - a.since)
    .slice(0, MOST_CHATS)
}

/** Reads what was added to a chat's transcript since the last look, then a piece of its past. */
async function notesOf($: EngineInterface, root: string, chat: Followed): Promise<Notes> {
  const path = `${root}/projects/${folderOf(chat.cwd)}/${chat.id}.jsonl`
  const { size } = await $.fs.stat(path)
  let held = transcripts.get(chat.id)
  let isFirst = false

  // after too long a stretch it starts again from the end, and the past is filled in from there
  if (held === undefined || size < held.size || size - held.size > LEAP) {
    const from = Math.max(0, size - MOST)
    held = { from, size: from, notes: blankNotes(from > 0) }
    isFirst = true
  }
  const { notes } = held
  const isBehind = () => held.from > 0 && size - held.from < FARTHEST && isMissing(chat, notes)

  while (held.size < size) {
    const length = Math.min(MOST, size - held.size)
    feed(notes, await $.fs.read(path, { offset: held.size, length }))
    held.size += length
  }
  if (!isFirst && isBehind()) {
    const from = Math.max(0, held.from - MOST)
    feedOlder(notes, await $.fs.read(path, { offset: from, length: held.from - from }), from === 0)
    held.from = from
  }
  // half a line of the chat is kept only as long as its other half is wanted
  if (!notes.isAtHead && !isBehind()) {
    notes.head = null
  }
  transcripts.set(chat.id, held)

  return notes
}

/** The cards as they stand now. A chat that cannot be read is shown without its bar. */
export async function lookAround($: EngineInterface): Promise<Card[]> {
  const place = placeOf((await $.session.info()).transcriptPath)

  if (place === null) {
    return []
  }
  const chats = await openChats($, place.root)
  const known: { chat: Followed; notes?: Notes | undefined }[] = []

  for (const chat of chats) {
    known.push({ chat, notes: await notesOf($, place.root, chat).catch(() => undefined) })
  }
  for (const id of transcripts.keys()) {
    if (!chats.some(chat => chat.id === id)) {
      transcripts.delete(id)
    }
  }

  return cardsOf(known, place.id, await $.clock.now())
}
