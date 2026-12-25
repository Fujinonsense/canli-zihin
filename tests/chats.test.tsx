import type { FsReadOptions, On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { blankNotes, cardsOf, chatOf, cut, feed, feedOlder, fitting, follow, isMissing, rowsOf, stageOf, startOf, tableOf } from '../hooks/chats'
import type { Chat, Followed } from '../hooks/chats'
import { slotsOf, timeText } from '../hooks/timeline'
import { placeOf } from '../hooks/watch'
import type { Card } from '../types'

const T = Date.parse('2026-12-24T12:00:00.000Z')
const at = (seconds: number) => new Date(T + seconds * 1000).toISOString()

const call = (id: string, name: string, seconds: number, more: object = {}, input: object = {}) =>
  JSON.stringify({ type: 'assistant', timestamp: at(seconds), message: { content: [{ type: 'tool_use', id, name, input }] }, ...more })
const answer = (id: string, seconds: number) =>
  JSON.stringify({ type: 'user', timestamp: at(seconds), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'çıktı' }] } })
const spoken = (seconds: number) => JSON.stringify({ type: 'assistant', timestamp: at(seconds), message: { content: [{ type: 'text', text: 'tamam' }] } })
const prompt = (seconds: number) => JSON.stringify({ type: 'user', timestamp: at(seconds), message: { content: 'selam' } })
const record = (more: object = {}) =>
  JSON.stringify({ pid: 1, sessionId: 'a', cwd: 'C:\\iş\\ev', name: 'Ev', kind: 'interactive', status: 'busy', statusUpdatedAt: T, startedAt: T - 5000, ...more })

const plain = (more: Partial<Chat> = {}): Chat => ({ id: 'a', cwd: '/', name: 'Ev', status: 'busy', since: T, ...more })
const chat = (more: Partial<Followed> = {}): Followed => ({ ...follow(undefined, plain(more)), ...more })

function notesFrom(...lines: string[]) {
  const notes = blankNotes(false)
  feed(notes, `${lines.join('\n')}\n`)

  return notes
}

test('a timeline is true to the time each thing took', () => {
  const spans = [{ kind: 'run', from: 20, to: 60 }, { kind: 'read', from: 60, to: 80 }] as const

  expect(slotsOf(spans, 0, 100, 10)).toEqual([
    { kind: 'think', slots: 2 }, { kind: 'run', slots: 4 }, { kind: 'read', slots: 2 }, { kind: 'think', slots: 2 },
  ])
  // A call still going reaches to now, and what came before the first row read is unknown.
  expect(slotsOf([{ kind: 'web', from: 50, to: null }], 0, 100, 10, 30)).toEqual([
    { kind: null, slots: 3 }, { kind: 'think', slots: 2 }, { kind: 'web', slots: 5 },
  ])
  // Two calls side by side cover their stretch once: it was not mostly thinking.
  expect(slotsOf([{ kind: 'run', from: 0, to: 60 }, { kind: 'read', from: 0, to: 55 }], 0, 100, 1)).toEqual([{ kind: 'run', slots: 1 }])
  // Three of a kind at once are not three times as long.
  const three = [{ kind: 'read', from: 0, to: 30 }, { kind: 'read', from: 0, to: 30 }, { kind: 'read', from: 0, to: 30 }] as const
  expect(slotsOf(three, 0, 100, 1)).toEqual([{ kind: 'think', slots: 1 }])
  expect(slotsOf(spans, 100, 100, 10)).toEqual([{ kind: 'think', slots: 10 }])
})

test('times read as a person says them', () => {
  const minute = 60_000
  expect([38_000, 12 * minute, 134 * minute, 120 * minute, 80 * 60 * minute, -5].map(ms => timeText(ms))).toEqual([
    '38 sn', '12 dk', '2 sa 14 dk', '2 sa', '3 gün', '0 sn',
  ])
  expect(timeText(134 * minute, true)).toBe('2 sa')
})

test('a transcript cut anywhere reads the same', () => {
  const text = `${[call('1', 'Bash', 10), answer('1', 40), call('2', 'Read', 50)].join('\n')}\n`

  for (const size of [1, 7, 100, 5000]) {
    const notes = blankNotes(false)

    for (let i = 0; i < text.length; i += size) {
      feed(notes, text.slice(i, i + size))
    }
    expect(notes.spans).toEqual([{ kind: 'run', from: T + 10_000, to: T + 40_000 }, { kind: 'read', from: T + 50_000, to: null }])
    expect(notes.seen).toBe(T + 10_000)
  }
})

test('a transcript read from the middle drops its first, cut line', () => {
  const notes = blankNotes(true)
  feed(notes, `${call('1', 'Bash', 10).slice(30)}\n${call('2', 'Read', 50)}\n`)
  expect(notes.spans).toEqual([{ kind: 'read', from: T + 50_000, to: null }])
})

test('rows that are not this chat at work are passed over', () => {
  const notes = notesFrom(
    call('1', 'Bash', 1, { isSidechain: true }),
    call('2', 'Bash', 2, { isMeta: true }),
    call('3', 'Bash', 3, { type: 'api-request-blob' }),
    '{"type":"assistant","message":{"content":[{"type":"tool_use"',
    'null',
    call('5', 'mcp__ccd_turn__update_plan', 5),
  )
  expect(notes.spans).toEqual([])
  // Nothing of what was said or done is kept, only names and times.
  feed(notes, `${call('6', 'Bash', 6, {}, { command: 'gizli' })}\n`)
  expect(JSON.stringify([notes, [...notes.open], [...notes.answered]])).not.toContain('gizli')
})

test('reading on backwards ends up with the same notes', () => {
  const text = `${[
    prompt(5), call('1', 'Bash', 10), call('2', 'Read', 20), answer('1', 40), `"${'ş'.repeat(300)}"`, call('3', 'Edit', 50), answer('3', 55), call('4', 'Grep', 60),
  ].join('\n')}\n`
  const whole = blankNotes(false)
  feed(whole, text)

  for (const size of [40, 150, 333, 5000]) {
    let from = Math.max(0, text.length - 200)
    const notes = blankNotes(from > 0)
    feed(notes, text.slice(from))

    while (from > 0) {
      const next = Math.max(0, from - size)
      feedOlder(notes, text.slice(next, from), next === 0)
      from = next
    }
    expect(notes.spans).toEqual(whole.spans)
    expect([notes.seen, notes.prompts]).toEqual([T + 5000, [T + 5000]])
    expect([...notes.open.keys()].sort()).toEqual(['2', '4'])
  }
})

test('a line too long to keep is dropped going backwards too', () => {
  const notes = blankNotes(true)
  feed(notes, `${'x'.repeat(2_100_000)}\n${call('2', 'Read', 50)}\n`)
  feedOlder(notes, 'x'.repeat(2_100_000), false)
  feedOlder(notes, `${call('1', 'Bash', 10)}\nxxx`, true)
  expect(notes.spans.map(({ kind }) => kind)).toEqual(['run', 'read'])
})

test('the past is read until the turn on the card began, and no further', () => {
  const later = notesFrom(call('2', 'Read', 50))
  expect(isMissing(chat(), later)).toBe(true)
  expect(isMissing(chat({ since: T + 50_000, isSure: true }), later)).toBe(false)
  // Its clock may have started over: only what was asked tells where the turn began.
  expect(isMissing(chat({ since: T + 50_000 }), later)).toBe(true)
  expect(isMissing(chat({ since: T + 50_000 }), notesFrom(prompt(1), call('2', 'Read', 50)))).toBe(false)
  // Still inside the long line the reading began in: its start is not joined to half of it.
  const inside = blankNotes(true)
  feed(inside, 'x'.repeat(100))
  expect(isMissing(chat(), inside)).toBe(false)
  feed(inside, 'x\n')
  expect(isMissing(chat(), inside)).toBe(true)
  // A quiet chat's last turn began where it was asked for.
  expect(isMissing(chat({ status: 'idle', since: T + 90_000 }), later)).toBe(true)
  expect(isMissing(chat({ status: 'idle', since: T + 90_000 }), notesFrom(prompt(1), call('2', 'Read', 50)))).toBe(false)
})

test('an answer as big as a picture ends its call', () => {
  const picture = JSON.stringify({
    type: 'user', timestamp: at(12), message: { content: [{ type: 'tool_result', tool_use_id: '1', content: 'x'.repeat(1_800_000) }] },
  })
  const text = `${call('1', 'Read', 10)}\n${picture}\n`
  expect(notesFrom(call('1', 'Read', 10), picture).spans).toEqual([{ kind: 'read', from: T + 10_000, to: T + 12_000 }])

  const cut = blankNotes(true)
  feed(cut, text.slice(1_000_000))
  feedOlder(cut, text.slice(0, 1_000_000), true)
  expect(cut.spans).toEqual([{ kind: 'read', from: T + 10_000, to: T + 12_000 }])
})

test('a call whose answer was not seen ends where the next message begins', () => {
  const said = (id: string, line: string) => {
    const row = JSON.parse(line) as { message: object }

    return JSON.stringify({ ...row, message: { ...row.message, id } })
  }
  const older = [said('m1', call('1', 'Bash', 10)), said('m1', call('2', 'Read', 11)), answer('2', 12)]
  const later = [said('m2', call('3', 'Edit', 40)), said('m2', call('4', 'Grep', 41))]
  const spans = [
    { kind: 'run', from: T + 10_000, to: T + 40_000 }, { kind: 'read', from: T + 11_000, to: T + 12_000 },
    { kind: 'write', from: T + 40_000, to: null }, { kind: 'read', from: T + 41_000, to: null },
  ]
  const whole = notesFrom(...older, ...later)
  expect(whole.spans).toEqual(spans)
  expect([...whole.open.keys()]).toEqual(['3', '4'])

  const back = blankNotes(true)
  feed(back, `\n${later.join('\n')}\n`)
  feedOlder(back, `${older.join('\n')}`, true)
  expect(back.spans).toEqual(spans)
  expect([...back.open.keys()]).toEqual(['3', '4'])

  // The rest of the same message is no new one.
  const middle = blankNotes(true)
  feed(middle, `\n${said('m1', call('2', 'Read', 11))}\n`)
  feedOlder(middle, said('m1', call('1', 'Bash', 10)), true)
  expect([...middle.open.keys()].sort()).toEqual(['1', '2'])
})

test('an endless line is dropped, and the next one read', () => {
  const notes = blankNotes(false)
  feed(notes, 'x'.repeat(2_100_000))
  feed(notes, 'x'.repeat(2_100_000))
  expect(notes.rest).toBe('')
  feed(notes, `son\n${call('1', 'Bash', 10)}\n`)
  expect(notes.spans.length).toBe(1)
})

test('a chat is followed through a turn whose clock starts over', () => {
  const steps = (...list: Partial<Chat>[]) => list.reduce<Followed | undefined>((was, more) => follow(was, plain(more)), undefined) as Followed
  const start = (followed: Followed, ...lines: string[]) => startOf(followed, notesFrom(...lines))
  const idle = { status: 'idle', since: T - 9000 } as const
  const busy = (seconds: number) => ({ since: T + seconds * 1000 })

  // A question answered in the middle, and then a summary: one turn, from its first second.
  const long = steps(idle, busy(0), { status: 'waiting', since: T + 20_000 }, busy(60), busy(900))
  expect(start(long, prompt(0), call('1', 'Bash', 10))).toBe(T)
  // What is told to it on the way does not start it over either, nor does the end.
  expect(start(long, prompt(0), prompt(400))).toBe(T)
  expect(start(follow(long, plain({ status: 'idle', since: T + 990_000 })), prompt(0), prompt(400), answer('1', 985))).toBe(T)
  // Asked again before the next look: a turn of its own.
  expect(start(long, prompt(0), prompt(899))).toBe(T + 899_000)
  expect(start(long, prompt(0), prompt(899), prompt(1500))).toBe(T + 899_000)
  // Told something right after a question was answered: still the same turn.
  expect(start(steps(idle, busy(0), { status: 'waiting', since: T + 20_000 }, busy(60)), prompt(0), prompt(61))).toBe(T)
  // Seen first in the middle, what was asked last is as far as the turn is known to go back.
  expect(start(steps(busy(60)), prompt(0))).toBe(T)
  expect(start(steps(busy(60)))).toBe(T + 60_000)
  // A whole turn between two looks.
  expect(start(steps(idle, busy(0), { status: 'idle', since: T + 5000 }, { status: 'idle', since: T + 90_000 }), prompt(80), call('1', 'Read', 85))).toBe(T + 80_000)
})

test('a command that waited for a yes is still the stage', () => {
  const asked = follow(follow(undefined, plain({ since: T })), plain({ status: 'waiting', since: T + 10_000 }))
  const granted = follow(asked, plain({ since: T + 60_000 }))
  expect(stageOf(granted, notesFrom(prompt(0), call('1', 'Bash', 10)))).toEqual({ kind: 'run', since: T })
})

test('a quiet chat ended with its last row, whatever clock the app gives it', () => {
  const reopened = chat({ status: 'idle', since: T + 40 * 3_600_000 })
  const notes = notesFrom(prompt(0), call('1', 'Bash', 12), answer('1', 24), spoken(30))
  expect(cardsOf([{ chat: reopened, notes }], '', T + 41 * 3_600_000)[0]).toMatchObject({
    kind: null, time: '1 gün', runs: [{ kind: 'think', slots: 10 }, { kind: 'run', slots: 10 }, { kind: 'think', slots: 5 }],
  })
  // The note that a turn was stopped is no new question.
  const stop = JSON.stringify({ type: 'user', timestamp: at(30), message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })
  expect(notesFrom(prompt(0), stop).prompts).toEqual([T])
  // A turn the app starts by itself is one, though its row is marked as an aside.
  const own = (promptSource?: string) => JSON.stringify({ ...JSON.parse(prompt(20)), isMeta: true, promptSource })
  expect(notesFrom(prompt(0), own('system')).prompts).toEqual([T, T + 20_000])
  expect(notesFrom(prompt(0), own()).prompts).toEqual([T])
})

test('a question the person answered no longer waits', () => {
  const blocked = call('1', 'mcp__ccd_turn__wrap_up', 5, {}, { blocked: true })
  const idle = chat({ status: 'idle', since: T + 90_000 })
  expect(stageOf(idle, notesFrom(blocked, answer('1', 6))).kind).toBe('ask')
  expect(stageOf(idle, notesFrom(blocked, answer('1', 6), prompt(50))).kind).toBe(null)
})

test('the stage is the call a chat waits on', () => {
  const stage = (more: Partial<Chat>, ...lines: string[]) => stageOf(chat(more), notesFrom(...lines)).kind

  expect(stage({})).toBe('think')
  expect(stage({}, call('1', 'Edit', 5))).toBe('write')
  expect(stage({}, call('1', 'Edit', 5), answer('1', 6))).toBe('think')
  expect(stage({}, call('1', 'Bash', 5), call('2', 'AskUserQuestion', 6), call('3', 'Read', 7))).toBe('ask')
  // Left open by a turn that was stopped, before this one began.
  expect(stage({}, call('1', 'Bash', -60))).toBe('think')
  expect(stage({ status: 'waiting' })).toBe('ask')
  expect(stage({ status: 'idle' }, call('1', 'Bash', 5))).toBe(null)
  expect(stage({ status: 'idle' }, call('1', 'mcp__ccd_turn__wrap_up', 5, {}, { blocked: true }))).toBe('ask')
  expect(stage({ status: 'idle' }, call('1', 'mcp__ccd_turn__wrap_up', 5))).toBe(null)
  expect(stageOf(chat(), undefined).kind).toBe('think')
})

test('only a whole record of a person\'s chat counts', () => {
  expect(chatOf(record())).toEqual({ id: 'a', cwd: 'C:\\iş\\ev', name: 'Ev', status: 'busy', since: T })
  expect(chatOf(record({ status: 'başka', name: ' ' }))).toMatchObject({ status: 'idle', name: 'Adsız sohbet' })
  expect([record().slice(0, 40), 'null', '3', record({ kind: 'bg' }), record({ sessionId: '../x' }), record({ cwd: 1 })].map(chatOf)).toEqual([
    null, null, null, null, null, null,
  ])
  expect(placeOf('C:\\u\\.claude\\projects\\C--ev\\ab-1.jsonl')).toEqual({ root: 'C:\\u\\.claude', id: 'ab-1' })
  expect(placeOf('/h/projects/x/.claude/projects/-ev/ab.jsonl')).toEqual({ root: '/h/projects/x/.claude', id: 'ab' })
  expect(placeOf('')).toBe(null)
})

test('those that wait come first, then the busy, then the quiet', () => {
  const list = [
    { chat: chat({ id: 'eski', status: 'idle', since: T - 9 }) },
    { chat: chat({ id: 'yeni', status: 'idle', since: T - 1 }) },
    { chat: chat({ id: 'iş', since: T - 60_000 }) },
    { chat: chat({ id: 'soru', status: 'waiting', since: T - 99 }) },
  ] as const
  const cards = cardsOf(list, 'iş', T)

  expect(cards.map(({ id }) => id)).toEqual(['soru', 'iş', 'yeni', 'eski'])
  expect(cards[1]).toMatchObject({ isHere: true, kind: 'think', time: '1 dk', runs: [{ kind: null, slots: 25 }] })
  expect(cards[0]?.runs).toEqual([])
  // The last turn of a quiet chat stays on its card: half a minute, a third of it at a command.
  const quiet = { chat: chat({ status: 'idle', since: T + 30_000 }), notes: notesFrom(prompt(0), call('1', 'Bash', 12), answer('1', 24), spoken(30)) }
  expect(cardsOf([quiet], '', T + 90_000)[0]).toMatchObject({
    kind: null, time: '1 dk', runs: [{ kind: 'think', slots: 10 }, { kind: 'run', slots: 10 }, { kind: 'think', slots: 5 }],
  })
  expect(fitting(cards, 100).shown.length).toBe(4)
  // What is left out has its own line, and whatever is shown fits whole.
  expect(fitting(cards, 7)).toMatchObject({ shown: [{ id: 'soru' }, { id: 'iş' }], more: 2 })
  expect(fitting(cards, 3)).toMatchObject({ shown: [], more: 4 })
  const many = Array<Card>(12).fill(cards[2] as Card)

  for (let rows = 0; rows < 40; rows++) {
    const { shown, more } = fitting(many, rows)
    expect(shown.length === 0 || rowsOf(shown.length, more) <= rows).toBe(true)
    expect(shown.length + more).toBe(12)
  }
  // The room the app gave on the person's own screen holds seven chats.
  expect(fitting(many.slice(0, 7), 14 + 4 - 0.5)).toMatchObject({ more: 0 })
})

test('a narrow panel drops words before numbers, and lines up', () => {
  const card = (name: string, kind: Card['kind'], time: string, short: string): Card => ({ id: name, name, isHere: false, kind, time, short, runs: [] })
  const cards = [card('Kitap listesi', 'run', '2 sa 14 dk', '2 sa'), card('Site', 'ask', '9 dk', '9 dk'), card('Bir hayli uzun sohbet adı', null, '3 gün', '3 gün')]
  const lines = (room: number) => tableOf(cards, room).rows.map(({ name, label, time }) => [name, label, time])

  expect(lines(57)).toEqual([['Kitap listesi', 'Komut çalıştırıyor', '2 sa 14 dk'], ['Site', 'Seni bekliyor', '9 dk'], ['Bir hayli uzun sohbet a…', '', '3 gün']])
  expect(lines(47)[0]).toEqual(['Kitap listesi', 'Komut', '2 sa 14 dk'])
  expect(lines(44)[0]).toEqual(['Kitap listesi', 'Komut', '2:14 sa'])
  expect(lines(42)[0]).toEqual(['Kitap listesi', 'Komut', '2 sa'])
  expect(lines(17)).toEqual([['Kitap li…', '', '2 sa'], ['Site', '', '9 dk'], ['Bir hayl…', '', '3 gün']])

  // `1 gün` is a hair wider than five cells on the person's screen, and broke in two
  for (let room = 17; room < 60; room++) {
    const { name, label, time, rows } = tableOf(cards, room)
    expect(name + time + 2 + (label > 0 ? label + 2 : 0)).toBe(room)
    expect(rows.every(row => row.name.length <= name && row.label.length <= label && row.time.length < time)).toBe(true)
  }
  expect([cut('Bilgisayar', 10), cut('Bilgisayar düzeni', 11), cut('😀😀😀', 2)]).toEqual(['Bilgisayar', 'Bilgisayar…', '😀…'])
})

const ROOT = '/ev/.claude'
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const GUTTER = {
  plugin: 'canli-zihin',
  component: 'BesidePrompt',
  requestId: 'canli-zihin',
  surface: 'desktop',
  props: { maxColumns: 76, floatRows: 14, floatColumns: 260, isWorking: false, view: {} },
} as const
const command = (name: string) =>
  ({ command: name, args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } }) as const

/** A computer with these files, which keeps what was read of them. */
function computer(on: On, files: Record<string, string>, stored: Record<string, unknown> = {}) {
  const reads: { path: string; length: number }[] = []
  const stamps = new Map<string, number>()
  const missing = (path: string) => ({ deny: `${path} failed: ENOENT` })
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', () => ({ value: { command: 'x' } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'backdrop' } }))
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('session.info', () => ({ value: { transcriptPath: `${ROOT}/projects/-ev/a.jsonl` } }))
  // The engine hands on whole paths, in the computer's own spelling.
  const plain = (path = '') => path.replace(/^[A-Z]:/, '').replaceAll('\\', '/')
  on('fs.list', (_, e) => ({
    value: Object.keys(files).filter(path => path.startsWith(`${plain(e.path)}/`)).map(path => ({
      name: path.slice(plain(e.path).length + 1), kind: 'file' as const, size: files[path]?.length ?? 0, mtimeMs: stamps.get(path) ?? 1, isLink: false,
    })),
  }))
  on('fs.stat', (_, e) => {
    const text = files[plain(e.path)]

    return text === undefined ? missing(e.path) : { value: { kind: 'file' as const, size: text.length, mtimeMs: 1, isLink: false, version: 1 } }
  })
  on('fs.read', (_, e) => {
    const { offset = 0, length = Infinity } = e as FsReadOptions
    const text = files[plain(e.path)]
    reads.push({ path: plain(e.path), length })

    return text === undefined ? missing(e.path) : { value: text.slice(offset, offset + length) }
  })
  mock.store(on, stored)

  return { reads, stamps, clock: mock.clock(on, { now: T + 60_000 }) }
}

const two = () => ({
  [`${ROOT}/sessions/1.json`]: record({ cwd: '/ev', name: 'Bilgisayar düzeni' }),
  [`${ROOT}/sessions/1.abc.key`]: 'anahtar',
  [`${ROOT}/sessions/2.json`]: record({ sessionId: 'b', cwd: '/iş', name: 'Takvim', status: 'idle', statusUpdatedAt: T - 3 * 3_600_000 }),
  [`${ROOT}/projects/-ev/a.jsonl`]: `${call('1', 'Bash', 30)}\n`,
  [`${ROOT}/projects/--/b.jsonl`]: '',
})

test('every open chat gets a card in the gutter', async ($, on) => {
  const files = two()
  const { clock, reads, stamps } = computer(on, files)
  await $.session.start(START)
  await clock.settle()
  const ui = await $.ui.mount(GUTTER)
  const texts = async () => (await ui.findAll({ type: 'Text' })).map(({ text }) => text)

  expect(await texts()).toEqual(['Bilgisayar düzeni', 'Komut çalıştırıyor', '1 dk', 'Takvim', '', '3 sa 1 dk'])
  // It floats back over the pane: from the prompt's right edge to the pane's left end.
  const floating = (await ui.findAll({ type: 'Box' })).find(({ props }) => props.position === 'absolute')
  // It counts from the window's foot: with `anchor` the band above the prompt would push it about.
  expect(floating?.props).toMatchObject({ bottom: 0.5, left: -183, width: 54 })
  expect(floating?.props.anchor).toBeUndefined()

  // Half a minute unknown, half a minute at the command; the chat's next step is seen on the next look.
  files[`${ROOT}/projects/-ev/a.jsonl`] += `${answer('1', 61)}\n${call('2', 'Edit', 62)}\n`
  await clock.advance(3000)
  expect(await texts()).toContain('Yazıyor')

  // A chat that closes takes its card with it, and one caught half written stays.
  delete (files as Record<string, string>)[`${ROOT}/sessions/2.json`]
  files[`${ROOT}/sessions/1.json`] = '{"pid":1,'
  stamps.set(`${ROOT}/sessions/1.json`, 2)
  await clock.advance(3000)
  expect(await texts()).toEqual(['Bilgisayar düzeni', 'Yazıyor', '1 dk'])

  expect(reads.some(({ path }) => path.endsWith('.key'))).toBe(false)
  await ui.unmount()
})

test('a huge transcript is read from its end, and then only as it grows', async ($, on) => {
  const path = `${ROOT}/projects/-ev/a.jsonl`
  const files: Record<string, string> = { ...two(), [path]: `${'x'.repeat(5_000_000)}\n${call('1', 'Read', 30)}\n` }
  const { clock, reads } = computer(on, files)
  await $.session.start(START)
  await clock.settle()
  const lengths = () => reads.filter(read => read.path === path).map(({ length }) => length)

  // From there back, a piece at each look, for the turn's start; never past the file's.
  expect(lengths()).toEqual([2_000_000])
  await clock.advance(9000)
  expect(lengths().length).toBe(3)
  await clock.advance(9000)
  expect(lengths().length).toBe(3)
  files[path] += `${answer('1', 70)}\n`
  await clock.advance(3000)
  expect(lengths()[3]).toBe(answer('1', 70).length + 1)
  files[path] += `${'y'.repeat(6_000_000)}\n${call('2', 'WebSearch', 71)}\n`
  const ahead = lengths().length
  await clock.advance(3000)
  // A few megabytes at once are read on in pieces, and what was known of the chat stays.
  expect(lengths().slice(ahead).length).toBe(4)
  expect(Math.max(...lengths())).toBe(2_000_000)
  await clock.advance(9000)
  expect(lengths().slice(ahead).length).toBe(4)
  // Far too much for one look: it starts again from the end, and the gap is read after it.
  files[path] += `${'z'.repeat(20_000_000)}\n${call('3', 'WebSearch', 72)}\n`
  await clock.advance(3000)
  expect(lengths().slice(ahead + 4)).toEqual([2_000_000])
  await clock.advance(60_000)
  expect(lengths().slice(ahead + 5).length).toBeGreaterThan(3)
  const settled = reads.length
  await clock.advance(9000)
  expect(reads.slice(settled).filter(read => read.path === path)).toEqual([])

  const ui = await $.ui.mount(GUTTER)
  expect(await ui.find({ type: 'Text', text: /Webde|İnternette/ })).toBeDefined()
  await ui.unmount()
})

test('a clock the app starts over in the middle of a turn does not start the card over', async ($, on) => {
  const files = two()
  const path = `${ROOT}/sessions/1.json`
  const { clock, stamps } = computer(on, files)
  await $.session.start(START)
  await clock.advance(120_000)
  const time = async () => {
    const ui = await $.ui.mount(GUTTER)
    const texts = (await ui.findAll({ type: 'Text' })).map(({ text }) => text)
    await ui.unmount()

    return texts[2]
  }
  const change = async (more: object) => {
    files[path] = record({ cwd: '/ev', name: 'Bilgisayar düzeni', ...more })
    stamps.set(path, (stamps.get(path) ?? 1) + 1)
    await clock.advance(3000)
  }

  await change({ statusUpdatedAt: T + 170_000 })
  expect(await time()).toBe('3 dk')
  await change({ status: 'idle', statusUpdatedAt: T + 184_000 })
  await change({ statusUpdatedAt: T + 187_000 })
  expect(await time()).toBe('2 sn')
})

test('a chat that writes all the time still gets its past read', async ($, on) => {
  const path = `${ROOT}/projects/-ev/a.jsonl`
  const files: Record<string, string> = { ...two(), [path]: `${prompt(0)}\n${call('1', 'Read', 1)}\n${answer('1', 50)}\n${'x'.repeat(3_000_000)}\n${call('2', 'Bash', 55)}\n` }
  const { clock } = computer(on, files)
  await $.session.start(START)

  for (let i = 0; i < 4; i++) {
    await clock.advance(3000)
    files[path] += `${'z'.repeat(50)}\n`
  }
  await clock.settle()
  const ui = await $.ui.mount(GUTTER)
  // The first fifty seconds went to reading.
  const bars = (await ui.findAll({ type: 'Box' })).map(({ props }) => props.backgroundColor)
  expect(bars).toContain('#5fd4ff')
  await ui.unmount()
})

test('a cleared conversation does not freeze the cards of the others', async ($, on) => {
  const { clock, reads, stamps } = computer(on, two())
  await $.session.start(START)
  await clock.settle()
  const looked = async () => {
    const before = reads.length
    records += 1
    stamp(records)
    await clock.advance(6000)

    return reads.length > before
  }
  let records = 1
  const stamp = (mtimeMs: number) => stamps.set(`${ROOT}/sessions/2.json`, mtimeMs)
  const resume = { sessionId: 'a' } as never
  expect(await looked()).toBe(true)
  await $.session.end({ reason: 'clear', sessionId: 'a', resume })
  expect(await looked()).toBe(true)
  await $.session.end({ reason: 'other', sessionId: 'a', resume })
  expect(await looked()).toBe(false)
})

test('a narrow gutter, the terminal and both switches show no card', async ($, on) => {
  const { clock, reads } = computer(on, two())
  await $.session.start(START)
  await clock.settle()
  const has = async (props: object = {}, surface: 'desktop' | 'terminal' = 'desktop') => {
    const ui = await $.ui.mount({ ...GUTTER, surface, props: { ...GUTTER.props, ...props } })
    const found = await ui.find({ type: 'Text', text: /Takvim/ })
    await ui.unmount()

    return found !== undefined
  }

  expect(await has()).toBe(true)
  expect(await has({ maxColumns: 22 })).toBe(false)
  expect(await has({}, 'terminal')).toBe(false)

  for (const name of ['sohbetler', 'canli-zihin']) {
    await $.command.run(command(name))
    expect(await has()).toBe(false)
    const before = reads.length
    await clock.advance(30_000)
    expect(reads.length).toBe(before)
    await $.command.run(command(name))
    await clock.settle()
    expect(await has()).toBe(true)
  }
})

test('cards hidden once stay hidden the next time', async ($, on) => {
  const { clock, reads } = computer(on, two(), { 'sohbetler-gizli': true })
  await $.session.start(START)
  await clock.advance(9000)
  expect(reads).toEqual([])
})

test('a computer whose files cannot be read shows nothing and breaks nothing', async ($, on) => {
  const { clock } = computer(on, {})
  await $.session.start(START)
  await clock.advance(9000)
  const ui = await $.ui.mount(GUTTER)
  expect(await ui.find({ type: 'Text', text: /./ })).toBeUndefined()
  await ui.unmount()
})
