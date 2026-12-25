import type { FsReadOptions, On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import { barAt, heightsOf, labelsAt } from '../hooks/chart'
import { GROWING, isUsable, strideOf } from '../hooks/count'
import { chartOf, SPENDING } from '../hooks/spending'
import { added, answerOf, DAY, freshOf, HOUR, ledgerOf, limitsOf, midnight, modelName, sizeOf, spentOf, take, tokensText, totalOf } from '../hooks/tokens'
import type { Answers, Ledger } from '../hooks/tokens'
import type { Spent, Use } from '../types'

const NOW = new Date(2026, 11, 25, 15, 10).getTime()
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

const line = (id: string, at: number, use: Use, more: Record<string, unknown> = {}, model = 'claude-opus-5-6') => JSON.stringify({
  type: 'assistant', timestamp: new Date(at).toISOString(), ...more,
  message: { id, model, role: 'assistant', content: [{ type: 'text', text: 'çğş' }], usage: { input_tokens: use[0], output_tokens: use[1], cache_read_input_tokens: use[2], cache_creation_input_tokens: use[3] } },
})
const answersOf = (...lines: string[]) => {
  const answers: Answers = new Map()
  lines.map(answerOf).forEach(one => one !== null && take(answers, one))

  return answers
}
const all = (ledger: Ledger | null) => [...(ledger?.rows ?? []), ...(ledger?.late ?? [])].reduce((sum, [, , ...use]) => sum + sizeOf(use), 0)

test('an answer is counted once, however many lines hold it, and nothing else is', () => {
  const answers = answersOf(
    line('a', NOW - 1000, [2, 10, 100, 5]), line('a', NOW - 3000, [2, 7, 100, 5]), line('b', NOW, [1, 1, 1, 1]),
    // a tool's result may carry its agent's usage: that one is in the agent's own transcript
    JSON.stringify({ type: 'user', timestamp: new Date(NOW).toISOString(), message: { role: 'user' }, toolUseResult: { usage: { output_tokens: 9 }, note: '"assistant"' } }),
    line('c', NOW, [0, 0, 0, 0], {}, '<synthetic>'), '{"type":"assistant","usage"', '',
  )
  expect([...answers.keys()]).toEqual(['a', 'b'])
  expect(answers.get('a')).toEqual({ id: 'a', at: NOW - 3000, model: 'claude-opus-5-6', use: [2, 10, 100, 5] })
})

test('an answer on the edge of two counts lands in one of them', () => {
  const edge = NOW - 5000
  const answers = answersOf(line('a', edge - 1, [1, 1, 1, 1]), line('a', edge + 1000, [1, 1, 1, 1]), line('b', edge, [2, 2, 2, 2]))
  const early = added(null, answers, edge - DAY, edge)
  const late = added(early, answers, edge, NOW)
  expect([all(early), all(late)]).toEqual([4, 12])
  expect([late.from, late.to]).toEqual([edge - DAY, NOW])
})

test('the ledger forgets what is too old, and refuses what is not one', () => {
  const old = added(null, answersOf(line('a', NOW - 32 * DAY, [1, 1, 1, 1]), line('b', NOW, [1, 1, 1, 1])), NOW - 33 * DAY, NOW + 1)
  expect(all(old)).toBe(4)
  expect(ledgerOf(JSON.parse(JSON.stringify(old)))).toEqual(old)
  expect([null, 3, {}, { ...old, rows: [[1, 7, 1, 1, 1, 1]] }, { ...old, rows: [[1, 0, 1]] }, { ...old, models: [4] }, { ...old, late: [[1, 9, 1, 1, 1, 1]] }, { ...old, seen: undefined }].map(ledgerOf)).toEqual(Array.from({ length: 8 }, () => null))
})

test('what is new is counted first, then the past in strides', () => {
  const ledger = (from: number, seen: number): Ledger => ({ from, to: seen - GROWING, seen, models: [], rows: [], late: [] })
  const newest = { to: NOW - GROWING, seen: NOW }
  expect(strideOf(null, NOW, 60_000)).toEqual({ from: NOW - DAY, ...newest })
  expect(strideOf(ledger(NOW - DAY, NOW - 60_000), NOW, 60_000)).toEqual({ from: NOW - 60_000 - GROWING, ...newest })
  expect(strideOf(ledger(NOW - DAY, NOW), NOW, 60_000)).toEqual({ from: NOW - 7 * DAY, to: NOW - DAY })
  expect(strideOf(ledger(NOW - 7 * DAY, NOW), NOW, 60_000)).toEqual({ from: NOW - 30 * DAY, to: NOW - 7 * DAY })
  expect(strideOf(ledger(NOW - 30 * DAY, NOW), NOW, 60_000)).toBe(null)
  // a computer that was off for longer than the ledger reaches starts anew, and so does one whose clock was ahead
  expect([ledger(NOW - 70 * DAY, NOW - 40 * DAY), ledger(NOW, NOW + 2 * DAY), ledger(NOW - DAY, NOW - 9 * DAY), ledger(NOW - DAY, NOW + 500)].map(one => isUsable(one, NOW)))
    .toEqual([false, false, true, true])
})

test('the late part is done over by every count, and settles once', () => {
  const edge = NOW - GROWING
  const first = added(null, answersOf(line('a', edge - 1, [0, 7, 0, 0]), line('b', edge, [0, 10, 0, 0])), NOW - DAY, edge, NOW)
  const second = added(first, answersOf(line('a', edge - 1, [0, 7, 0, 0]), line('b', edge, [0, 10, 0, 0]), line('b', edge + 9000, [0, 500, 0, 0])), edge, edge + 60_000, NOW + 60_000)
  const past = added(second, answersOf(line('c', NOW - 3 * DAY, [0, 1000, 0, 0]), line('b', edge, [0, 500, 0, 0])), NOW - 7 * DAY, NOW - DAY)
  expect([first, second, past].map(all)).toEqual([17, 507, 1507])
  expect([first, second, past].map(({ late }) => late.length)).toEqual([1, 0, 0])
  expect([past.from, past.to, past.seen]).toEqual([NOW - 7 * DAY, edge + 60_000, NOW + 60_000])
  // what a wrong clock dated in the future is not shown today, to be gone tomorrow
  expect(all(added(null, answersOf(line('d', NOW + 2 * HOUR, [0, 9, 0, 0])), NOW - DAY, edge, NOW))).toBe(0)
})

test('every span adds up to what its stretch holds', () => {
  const at = [NOW, NOW - 2 * HOUR, NOW - 20 * HOUR, NOW - 5 * DAY, NOW - 28 * DAY]
  const lines = at.map((when, i) => line(`m${i}`, when, [0, 10 ** i, 0, 0], {}, i % 2 ? 'claude-sonnet-5-6' : 'claude-opus-5-6'))
  const spent = spentOf(added(null, answersOf(...lines), NOW - 30 * DAY, NOW + 1), NOW, [])
  const sum = (span: keyof Spent['spans']) => sizeOf(totalOf(spent.spans[span].bars))
  expect([sum('saat5'), sum('gun'), sum('hafta'), sum('ay')]).toEqual([11, 111, 1111, 11111])
  expect(sizeOf(spent.today)).toBe(11)
  expect(spent.spans.ay.models).toEqual([{ name: 'Opus 5.6', use: [0, 10101, 0, 0] }, { name: 'Sonnet 5.6', use: [0, 1010, 0, 0] }])
  expect(Object.values(spent.spans).map(({ bars }) => bars.length)).toEqual([10, 24, 28, 30])
  expect(spent.spans.saat5.bars.at(-1)).toEqual({ label: '15:00', when: '15:00-15:30', use: [0, 1, 0, 0] })
  expect(spent.spans.hafta.bars.at(-2)?.when).toBe('Cuma 12:00-18:00')
  expect(midnight(NOW)).toBe(new Date(2026, 11, 25).getTime())
  expect(midnight(NOW, 1, 18)).toBe(new Date(2026, 11, 24, 18).getTime())
})

test('a span whose past is not counted yet says so', () => {
  const { spans } = spentOf(added(null, new Map(), NOW - DAY, NOW), NOW, [])
  expect(Object.values(spans).map(({ isWhole }) => isWhole)).toEqual([true, true, false, false])
  // nor is one whole that nobody has counted on for hours
  expect(spentOf(added(null, new Map(), NOW - 40 * DAY, NOW - 8 * HOUR), NOW, []).spans.gun.isWhole).toBe(false)
})

test('numbers, models and limits read as a person says them', () => {
  expect([0, 999, 1000, 45_300, 999_499, 999_960, 85_700_000, 1_428_412_000].map(tokensText))
    .toEqual(['0', '999', '1 bin', '45,3 bin', '999 bin', '1 milyon', '85,7 milyon', '1,43 milyar'])
  expect(['claude-opus-5-6', 'claude-fable-5-2-20261101', 'claude-haiku-4-5-20251001', 'us.anthropic.claude-sonnet-5-v1:0', 'gpt-9'].map(modelName))
    .toEqual(['Opus 5.6', 'Fable 5.2', 'Haiku 4.5', 'Sonnet 5', 'gpt-9'])
  const at = (ms: number) => new Date(NOW + ms).toISOString()
  expect(limitsOf([
    { kind: 'seven_day', percentUsed: 90.4, resetsAt: at(5 * DAY + 6 * HOUR) }, { kind: 'five_hour', percentUsed: 12, resetsAt: at(90 * 60_000) },
    { kind: 'five_hour', percentUsed: 50, resetsAt: at(-1) }, { kind: 'spend_limit', percentUsed: 5 },
  ], NOW)).toEqual([
    { name: 'Haftalık limit', percent: 90, left: '5 gün 6 saat sonra sıfırlanır' }, { name: '5 saatlik limit', percent: 12, left: '1 saat 30 dk sonra sıfırlanır' },
  ])
})

test('the chart leaves the cache out when asked, and finds the bar under the pointer', () => {
  const bars = [{ label: '', when: '14:00-15:00', use: [1, 2, 900, 3] as Use }, { label: '15:00', when: '15:00-16:00', use: [5, 5, 10, 5] as Use }]
  const span = { bars, models: [], isWhole: true }
  expect(chartOf(span, false, 60).bars.map(({ parts }) => parts)).toEqual([[2, 4, 900], [5, 10, 10]])
  expect(chartOf(span, true, 60).bars.map(({ parts }) => parts)).toEqual([[2, 4], [5, 10]])
  expect([chartOf(span, false, 60).rest, chartOf(span, true, 60).rest]).toEqual(['En yoğunu 14:00-15:00: 906', 'En yoğunu 15:00-16:00: 15'])
  expect([0, 29.9, 30, 60, -1].map(x => barAt(x, 60, 2))).toEqual([0, 0, 1, 1, 0])
  expect(heightsOf([0, 1, 1000], 1000, 9)).toEqual([0, 0.08, 9])
  expect(freshOf([1, 2, 900, 3])).toBe(6)
  expect(labelsAt(['18 Ara', '', '', '', '', '', '25 Ara', ''], 40)).toEqual([0, null, null, null, null, null, 30, null])
  expect(labelsAt(['11 Ara', '18 Ara', '25 Ara'], 15)).toEqual([0, null, 9])
})

/** A computer with its transcripts, its store, and chats that share both. */
function computer(on: On, files: Record<string, { text: string; at: number }>, { broken = {}, panes = [] }: { broken?: Record<string, number>; panes?: unknown[] } = {}) {
  const kept = new Map<string, { value: unknown; version: number }>()
  const reads: string[] = []
  // the engine hands on whole paths, in the computer's own spelling
  const plain = (path = '') => path.replaceAll('\\', '/')
  const bytes = (path: string) => new TextEncoder().encode(files[path]?.text ?? '')
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', () => ({ value: { command: 'x' } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'backdrop' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: ['desktop'] }) as never)
  on('session.info', () => ({ value: { transcriptPath: 'C:/ev/projects/p/ben.jsonl' } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: [{ kind: 'seven_day', percentUsed: 90 }] } }) as never)
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }) as never)
  // a path that is held by another program, that many times
  const isBroken = (path: string) => {
    const left = broken[path] ?? 0
    broken[path] = left - 1

    return left > 0
  }
  on('ui.panes', () => ({ value: panes }) as never)
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.list', (_, e) => {
    const folder = plain(e.path)

    if (isBroken(folder)) {
      return { deny: `${folder} failed: EBUSY` } as never
    }
    const under = Object.keys(files).filter(path => path.startsWith(`${folder}/`))

    const names = [...new Set(under.map(path => path.slice(folder.length + 1).split('/')[0] ?? ''))]

    return { value: names.map(name => {
      const file = files[`${folder}/${name}`]

      return { name, kind: file ? 'file' : 'dir', size: file ? bytes(`${folder}/${name}`).length : 0, mtimeMs: file?.at ?? 0, isLink: false }
    }) } as never
  })
  on('fs.stat', () => {
    throw new Error('ENOENT')
  })
  on('fs.read', (_, e) => {
    const { offset: from = 0, length = Infinity } = e as FsReadOptions
    reads.push(plain(e.path))

    if (isBroken(plain(e.path))) {
      return { deny: `${plain(e.path)} failed: EBUSY` } as never
    }

    return { value: new TextDecoder().decode(bytes(plain(e.path)).slice(from, from + length)) } as never
  })
  on('store.get', (_, e) => {
    const { value, version } = kept.get(e.key) ?? { value: undefined, version: 0 }

    return { value, ...(e.isVersioned && { version }) } as never
  })
  on('store.set', (_, e) => {
    const version = kept.get(e.key)?.version ?? 0
    const isSet = e.ifVersion === undefined || e.ifVersion === version

    if (isSet) {
      kept.set(e.key, { value: JSON.parse(JSON.stringify(e.value)), version: version + 1 })
    }

    return { value: e.ifVersion === undefined ? undefined : { isSet, version: kept.get(e.key)?.version ?? 0 } } as never
  })

  return { kept, reads, clock: mock.clock(on, { now: NOW }), ledger: () => ledgerOf(kept.get('tokenlar')?.value) }
}

const P = 'C:/ev/projects/p'

test('every chat and its agents are counted, once, from their transcripts', async ($, on) => {
  const files = {
    [`${P}/ben.jsonl`]: { at: NOW, text: `${line('a', NOW - 40 * DAY, [9, 9, 9, 9])}\n${line('b', NOW - 3 * DAY, [0, 100, 0, 0])}\n${'x'.repeat(2_500_000)}\n${line('c', NOW - HOUR, [1, 0, 0, 0])}\n` },
    [`${P}/ben/subagents/agent-1.jsonl`]: { at: NOW, text: line('d', NOW - HOUR, [10, 0, 0, 0]) },
    [`${P}/ben/subagents/workflows/w/agent-2.jsonl`]: { at: NOW, text: line('e', NOW - 20 * DAY, [0, 1000, 0, 0]) },
    [`${P}/ben/tool-results/x.jsonl`]: { at: NOW, text: line('z', NOW - HOUR, [7, 7, 7, 7]) },
    // a chat taken up again in a new file repeats the old one's lines
    ['C:/ev/projects/q/kopya.jsonl']: { at: NOW, text: `${line('b', NOW - 3 * DAY, [0, 100, 0, 0])}\n${line('f', NOW - 2 * HOUR, [0, 0, 5, 0])}\n` },
    ['C:/ev/projects/q/eski.jsonl']: { at: NOW - 50 * DAY, text: line('y', NOW - 50 * DAY, [7, 7, 7, 7]) },
  }
  const { clock, ledger, reads } = computer(on, files)
  await $.session.start(START)
  await clock.advance(2000)
  expect(all(ledger())).toBe(1 + 10 + 100 + 1000 + 5)
  expect(ledger()?.from).toBe(NOW - 30 * DAY)
  expect(reads.some(path => path.includes('eski') || path.includes('tool-results'))).toBe(false)

  // later only what was written since is added
  files[`${P}/ben.jsonl`]!.text += `${line('c', NOW - HOUR, [1, 0, 0, 0])}\n${line('g', NOW + 30_000, [0, 0, 0, 3])}\n`
  files[`${P}/ben.jsonl`]!.at = NOW + 30_000
  await clock.advance(120_000)
  expect(all(ledger())).toBe(1116 + 3)
})

test('two chats never count the same stretch twice', async ($, on) => {
  const { clock, ledger, kept } = computer(on, { [`${P}/ben.jsonl`]: { at: NOW, text: line('a', NOW - HOUR, [1, 1, 1, 1]) } })
  kept.set('sayan', { value: { by: 'baska', until: NOW + 20_000 }, version: 1 })
  await $.session.start(START)
  await clock.advance(10_000)
  expect(ledger()).toBe(null)
  // the other chat was closed in the middle of it: its word runs out
  await clock.advance(40_000)
  expect(all(ledger())).toBe(4)
})

test('the panel shows a span, switches to another, and leaves the cache out', async ($, on) => {
  const { clock } = computer(on, { [`${P}/ben.jsonl`]: { at: NOW, text: `${line('a', NOW - HOUR, [10, 20, 9000, 70])}\n${line('b', NOW - 3 * DAY, [0, 5000, 0, 0])}\n` } })
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'canli-zihin', component: 'Pane', requestId: SPENDING, surface: 'desktop', props: { bodyColumns: 60, bodyRows: 60, view: {} } } as never)
  await clock.advance(20_000)
  expect(await ui.find({ type: 'Text', text: '9,1 bin token' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Haftalık limit: %90 dolu' })).toBeDefined()
  await ui.press({ key: 'aralik-hafta' })
  expect(await ui.find({ type: 'Text', text: '14,1 bin token' })).toBeDefined()
  await ui.press({ key: 'onbellek' })
  expect(await ui.find({ type: 'Text', text: '5,1 bin token' })).toBeDefined()
})

for (const [way, isAtOnce] of [['line by line', false], ['at its end, all at once', true]] as const) {
  test(`an answer that is still being written when it is counted loses nothing: ${way}`, async ($, on) => {
    const files = { [`${P}/ben.jsonl`]: { at: NOW, text: '' } }
    const { clock, ledger } = computer(on, files)
    // forty answers of half a minute each, one after the other
    const written = Array.from({ length: 40 }, (_, i) => NOW + i * 30_000).flatMap((start, i) => [
      { at: isAtOnce ? start + 29_000 : start + 5000, text: line(`m${i}`, start + 5000, [0, isAtOnce ? 1000 : 3, 0, 0]) },
      { at: start + 29_000, text: line(`m${i}`, start + 29_000, [0, 1000, 0, 0]) },
    ])
    await $.session.start(START)

    for (let now = NOW; now < NOW + 21 * 60_000; now += 10_000) {
      files[`${P}/ben.jsonl`] = { at: now, text: written.filter(({ at }) => at <= now).map(({ text }) => `${text}\n`).join('') }
      await clock.advance(10_000)
    }
    expect(all(ledger())).toBe(40_000)
    await clock.advance(20 * 60_000)
    expect([all(ledger()), ledger()?.late]).toEqual([40_000, []])
  })
}

test('a file or folder that cannot be read for a moment is counted later, and one that never can stops nothing', async ($, on) => {
  const files = {
    [`${P}/ben.jsonl`]: { at: NOW, text: line('a', NOW - HOUR, [1, 0, 0, 0]) },
    [`${P}/kilitli.jsonl`]: { at: NOW, text: line('b', NOW - HOUR, [100, 0, 0, 0]) },
    ['C:/ev/projects/q/diger.jsonl']: { at: NOW, text: line('c', NOW - HOUR, [10, 0, 0, 0]) },
  }
  const { clock, ledger } = computer(on, files, { broken: { 'C:/ev/projects': 1, 'C:/ev/projects/q': 1, [`${P}/ben.jsonl`]: 8, [`${P}/kilitli.jsonl`]: Infinity } })
  await $.session.start(START)
  await clock.advance(5000)
  expect(ledger()).toBe(null)
  await clock.advance(360_000)
  expect(all(ledger())).toBe(11)
})

test('an answer across the edge of two stretches is counted once, also where much was written meanwhile', async ($, on) => {
  const edge = NOW - DAY
  const { clock, ledger } = computer(on, { [`${P}/ben.jsonl`]: { at: NOW, text: [
    line('a', edge - 100_000, [1, 0, 0, 0]), 'x'.repeat(2_500_000), line('b', edge - 30_000, [10, 0, 0, 0]), line('a', edge + 10_000, [1, 0, 0, 0]), '',
  ].join('\n') } })
  await $.session.start(START)
  await clock.advance(10_000)
  expect(all(ledger())).toBe(11)
})

test('a clock that was ahead does not stop the count', async ($, on) => {
  const { clock, ledger, kept } = computer(on, { [`${P}/ben.jsonl`]: { at: NOW, text: line('a', NOW - HOUR, [5, 0, 0, 0]) } })
  kept.set('tokenlar', { value: { from: NOW - 28 * DAY, to: NOW + 2 * DAY, seen: NOW + 2 * DAY, models: [], rows: [], late: [] }, version: 1 })
  await $.session.start(START)
  await clock.advance(10_000)
  expect(all(ledger())).toBe(5)
})

test('the panel is counted for while the mod is switched off, and only while it is open', async ($, on) => {
  const files = { [`${P}/ben.jsonl`]: { at: NOW, text: line('a', NOW - HOUR, [5, 0, 0, 0]) } }
  const panes: unknown[] = []
  const { clock, ledger, kept, reads } = computer(on, files, { panes })
  kept.set('kapali', { value: true, version: 1 })
  await $.session.start(START)
  await clock.advance(60_000)
  expect(ledger()).toBe(null)

  panes.push({ id: SPENDING, isShown: true })
  const ui = await $.ui.mount({ plugin: 'canli-zihin', component: 'Pane', requestId: SPENDING, surface: 'desktop', props: { bodyColumns: 60, bodyRows: 60, view: {} } } as never)
  await clock.advance(20_000)
  expect(await ui.find({ type: 'Text', text: '5 token' })).toBeDefined()

  // behind another tab for a while, and back without being drawn anew
  panes[0] = { id: SPENDING, isShown: false }
  await clock.advance(60_000)
  const seen = ledger()?.seen
  await clock.advance(60_000)
  expect(ledger()?.seen).toBe(seen)
  panes[0] = { id: SPENDING, isShown: true }
  await clock.advance(20_000)
  expect(ledger()?.seen).toBeGreaterThan(seen ?? Infinity)

  panes.pop()
  await clock.advance(10_000)
  const many = reads.length
  await clock.advance(300_000)
  expect(reads.length).toBe(many)
})

test('a long prompt being typed does not take the tokens out of the display', async ($, on) => {
  const { clock } = computer(on, { [`${P}/ben.jsonl`]: { at: NOW, text: line('a', NOW - HOUR, [5, 0, 0, 0]) } })
  await $.session.start(START)
  await clock.advance(5000)
  const heightAt = async (floatRows: number, floatColumns = 260) => {
    const ui = await $.ui.mount({
      plugin: 'canli-zihin', component: 'BesidePrompt', requestId: 'canli-zihin', surface: 'desktop',
      props: { maxColumns: 76, floatRows, floatColumns, isWorking: false, view: {} },
    } as never)

    const height = Number((await ui.find({ key: 'gosterge' }))?.props?.height)
    await ui.unmount()

    return height
  }
  // 14 is the most the app ever tells of, however tall the window
  const [tall, typing, typed, small] = [await heightAt(14), await heightAt(9), await heightAt(4), await heightAt(13, 200)]
  expect(typing).toBe(tall)
  expect(typed).toBe(small)
  expect((tall ?? 0) - (small ?? 0)).toBeGreaterThan(7)
})
