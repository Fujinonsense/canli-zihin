import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { sceneOf } from '../hooks/activity'
import { BLANK, discovered, FULL, gameOf, HOLES, levelOf, sayable, stepped, sunsOf, thrown } from '../hooks/game'
import { blend, heightOf, isMoving, massAt, played, stretches } from '../hooks/hud'
import type { HudProps } from '../hooks/hud'
import { LOOKS, SCENE } from '../hooks/look'
import { pictureOf, SKY } from '../hooks/sky'
import type { Game, Mood } from '../types'

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const END = { turnId: 't1', answer: 'tamam', durationMs: 64_000, isAborted: false, reason: 'answer' } as const
const BACKDROP = {
  plugin: 'canli-zihin', component: 'Backdrop', requestId: 'backdrop', surface: 'desktop', props: { plugin: 'canli-zihin', scene: SCENE },
} as const
const beside = (maxColumns: number) => ({
  plugin: 'canli-zihin', component: 'BesidePrompt', requestId: 'canli-zihin', surface: 'desktop',
  props: { maxColumns, floatRows: 14, floatColumns: 260, isWorking: true, view: {} },
}) as const
const GREEN = 'bun test v1.2\n\n 55 pass\n 0 fail\nRan 55 tests across 3 files. [0.67s]'

let answers: Record<string, unknown> = {}

function engine(on: On, stored?: unknown, surfaces: string[] = ['desktop']) {
  const opened: string[] = []
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', () => ({ value: { command: 'x' } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'backdrop' } }))
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.surfaces', () => ({ value: surfaces }) as never)
  on('session.info', () => ({ value: { transcriptPath: '' } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('ui.pointer', () => ({}))
  on('ui.message', () => ({}))
  on('tool.call', (_, e) => (answers[e.tool_use_id ?? ''] ?? { result: 'tamam', text: 'tamam' }) as never)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'tamam' }))
  on('turn.step', async function* (_, e) {
    yield { kind: 'tool', index: 0, id: `c${e.index}`, name: 'Bash' }

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'tool_use', usage: null }
  })
  // the store as every chat on the computer shares it: `meddle` stands for another chat's write
  const disk = { isBusy: false, value: stored, version: stored === undefined ? 0 : 1, meddle: undefined as (() => void) | undefined }
  on('store.get', (_, e) => {
    if (disk.isBusy) {
      throw new Error('the lock is held')
    }
    const { value, version } = e.key === 'kara-delik' ? disk : { value: undefined, version: 0 }
    const { meddle } = e.isVersioned ? disk : { meddle: undefined }
    disk.meddle = e.isVersioned ? undefined : disk.meddle
    meddle?.()

    return { value, ...(e.isVersioned && { version }) } as never
  })
  on('store.set', (_, e) => {
    if (disk.isBusy) {
      throw new Error('the lock is held')
    }
    if (e.key !== 'kara-delik') {
      return { value: undefined } as never
    }
    const isSet = e.ifVersion === undefined || e.ifVersion === disk.version

    if (isSet) {
      disk.value = e.value
      disk.version += 1
    }

    return { value: { isSet, version: disk.version } } as never
  })

  return { opened, disk, clock: mock.clock(on, { now: 1_000_000 }) }
}

const scene = async ($: Engine) => {
  const ui = await $.ui.mount(BACKDROP as never)
  const shader = await ui.find({ type: 'Shader' as never })
  await ui.unmount()

  return shader?.props.values as Record<string, number>
}

/** Five steps of the model, each asking for a command. */
async function steps($: Engine, clock: { advance: (ms: number) => Promise<void> }) {
  for (let index = 0; index < 5; index++) {
    for await (const _ of $.turn.step({ turnId: 't1', index, model: 'opus', messageCount: 1 })) {
      // drained
    }
    await clock.advance(1000)
  }
}

const run = ($: Engine, id: string, tool = 'Bash') => $.tool.call({ tool, tool_use_id: id, command: 'x' } as never)

test('the hole climbs through the real ones, each heavier than the last', () => {
  expect(HOLES.every((hole, i) => i === 0 || hole.suns > (HOLES[i - 1]?.suns ?? 0))).toBe(true)
  expect(levelOf(0)).toMatchObject({ at: 0, share: 0 })
  expect(sunsOf(0)).toBe(5)
  expect(levelOf(FULL - 1).here.name).toBe('TON 618')
  // every level is reached, in order, and the way to the next never runs backwards
  let was = levelOf(0)
  const seen = new Set([was.at])

  for (let points = 1; points < FULL; points++) {
    const now = levelOf(points)
    expect(now.at === was.at ? now.share >= was.share : now.at > was.at).toBe(true)
    seen.add(now.at)
    was = now
  }
  expect(seen.size).toBe(HOLES.length)
  // past the heaviest, a new one is born
  expect(levelOf(FULL).at).toBe(0)
  expect([12, 4_300_000, 6_500_000_000].map(sayable)).toEqual(['12', '4,3 milyon', '6,5 milyar'])
})

test('a run without an error multiplies, an error ends it, green tests add', () => {
  let game: Game = BLANK

  for (let i = 0; i < 10; i++) {
    game = stepped(game, 'write', false).game
  }
  // nine at 3, and the tenth counts double
  expect(game).toMatchObject({ points: 33, streak: 10, best: 10, steps: 10 })
  const failed = stepped(game, 'run', true)
  expect(failed.game).toMatchObject({ points: 33, streak: 0, best: 10, steps: 11 })
  expect(failed.gain).toMatchObject({ kind: null, points: 0, text: '10 adımlık seri bitti' })
  expect(stepped(BLANK, 'run', false, 55).gain).toEqual({ kind: 'run', text: '55 test geçti', points: 12 })
  expect(thrown(BLANK).game.points).toBe(1)
  expect(stepped({ ...BLANK, points: FULL - 1 }, 'team', false).isGrown).toBe(true)
})

test('what is stored is read with care', () => {
  expect(gameOf(undefined)).toEqual(BLANK)
  expect(gameOf('x')).toEqual(BLANK)
  expect(gameOf({ points: -4, streak: 'a', best: Number.NaN, steps: 3.7, found: { sirius: 2, uydurma: 4, vega: 'x' } })).toEqual({ ...BLANK, steps: 3, found: { sirius: 2 } })
})

test('a finished turn turns up a sight, the rare ones rarely', () => {
  const ranks = Array.from({ length: 1000 }, (_, i) => SKY.find(one => one.id === discovered(BLANK, i / 1000, 0.5).found.id)?.rank)
  const count = (rank: string) => ranks.filter(one => one === rank).length
  const near = (rank: string, share: number) => Math.abs(count(rank) - share) <= 1
  expect([near('yaygın', 550), near('nadir', 300), near('destansı', 120), near('efsane', 30)]).toEqual([true, true, true, true])
  const first = discovered(BLANK, 0, 0)
  expect(first.found).toEqual({ id: 'sirius', isNew: true, points: 10 })
  const again = discovered(first.game, 0, 0)
  expect(again.found).toEqual({ id: 'sirius', isNew: false, points: 5 })
  expect(again.game).toMatchObject({ points: 15, found: { sirius: 2 } })
  expect(discovered(BLANK, 0.9999999, 0.9999999).found.id).toBe('hac')
  // no two sights share a name or an id, and all lines fit the display
  expect(new Set(SKY.map(one => one.id)).size).toBe(SKY.length)
  expect([...SKY.map(one => one.fact), ...HOLES.map(hole => hole.fact)].filter(line => line.length > 52)).toEqual([])
  expect(SKY.map(one => pictureOf(one, true)).every(svg => svg.length < 6000 && !/NaN|undefined/.test(svg))).toBe(true)
})

const TOLD: HudProps = { columns: 52, suns: 5, name: 'a', share: 0, next: '', line: '', lineColor: '#ffffff', title: 'a', color: '#b79bff', streak: '', times: 1, gains: [], tokens: null }

test('the display runs up to a new mass, then rests', () => {
  const still = played(undefined, { ...TOLD, gains: [{ id: 4, text: 'eski', points: 1, color: '#ffffff' }] }, 0)
  // what was gained before it was drawn does not pop up again
  expect(still.pops).toEqual([])
  const told = { ...TOLD, suns: 5000, name: 'b', share: 0.5, gains: [{ id: 5, text: 'yeni', points: 3, color: '#ffffff' }] }
  expect(isMoving(still, told)).toBe(true)
  let show = played(still, told, 33)
  expect(show.pops.length).toBe(1)
  const masses: number[] = []

  for (let i = 0; i < 200; i++) {
    masses.push(massAt(show))
    show = played(show, told, 33)
  }
  expect(masses.every((mass, i) => i === 0 || mass >= (masses[i - 1] ?? 0))).toBe(true)
  expect(Math.round(masses.at(-1) ?? 0)).toBe(5000)
  expect(isMoving(show, told)).toBe(false)
  // a second change in the middle of the first goes on from where the digits are
  const halfway = played(played(still, told, 33), { ...told, suns: 9000 }, 300)
  expect(massAt(halfway)).toBeGreaterThan(5)
  expect(stretches(0b10111)).toEqual([[0, 1], [2, 3]])
  expect(blend('#000000', '#ffffff', 0.5)).toBe('#808080')
})

test('the scene is told of the work, an error and a celebration', () => {
  const mood: Mood = { kind: 'run', last: 'run', beat: 0, isHurt: false, isCheering: false }
  expect(sceneOf(mood, BLANK, 548)).toMatchObject({ heat: 1, mass: 0, fever: 0, r: 0.86 })
  expect(sceneOf({ ...mood, isHurt: true }, BLANK, 0)).toMatchObject({ r: 1, g: 0.09 })
  expect(sceneOf({ ...mood, kind: null }, BLANK, 0).heat).toBe(0.35)
  expect(sceneOf({ ...mood, kind: null, isCheering: true }, BLANK, 99_999)).toMatchObject({ heat: 3, room: 1 })
})

test('each finished step feeds the hole and lets one star go', async ($, on) => {
  const { clock, disk } = engine(on)
  answers = { c1: { result: { stdout: GREEN, stderr: '' }, text: GREEN }, c2: { result: 'Exit code 1', text: 'Exit code 1', isError: true } }
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  const before = await scene($)
  const ran = await run($, 'c0')
  // the result goes on as it came
  expect(ran.text).toBe('tamam')
  await clock.advance(10)
  const after = await scene($)
  expect(after.beat).not.toBe(before.beat)
  expect(after.heat).toBe(1)

  // green tests light the poles for a while, and the star of this step waits its turn
  await run($, 'c1')
  await clock.advance(10)
  expect((await scene($)).heat).toBe(3)
  expect((await scene($)).beat).toBe(after.beat)
  await clock.advance(600)
  expect((await scene($)).beat).not.toBe(after.beat)
  await clock.advance(3000)
  expect((await scene($)).heat).toBe(1)

  // an error lets none go: the disk turns red, and back
  const { beat } = await scene($)
  await run($, 'c2')
  await clock.advance(10)
  expect(await scene($)).toMatchObject({ r: 1, g: 0.09, beat })
  await clock.advance(2000)
  expect((await scene($)).g).not.toBe(0.09)

  // bookkeeping and a subagent's calls are not eaten
  const ui = await $.ui.mount(beside(76) as never)
  const told = async () => (await ui.find({ type: 'Client' }))?.props.props as HudProps
  const { suns } = await told()
  expect((await told()).gains.map(gain => gain.points)).toEqual([2, 12, 0])
  await run($, 'c3', 'mcp__ccd_turn__update_plan')
  await $.tool.call({ tool: 'Bash', tool_use_id: 'c4', command: 'x', agentId: 'a1' } as never)
  await clock.advance(10)
  expect((await told()).suns).toBe(suns)

  // the finished turn is kept, with what it turned up only if it was one of some steps
  await $.turn.complete(END)
  expect(disk.value).toMatchObject({ points: 14, streak: 0, best: 2, steps: 3 })
  expect((await told()).line).not.toContain('keşif')
  await ui.unmount()
})

test('a narrow display says the streak in few words, and nothing in it wraps', async ($, on) => {
  const { clock } = engine(on, { points: 4300, streak: 0, best: 357, steps: 800, found: {} })
  answers = {}
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })

  for (let step = 0; step < 27; step++) {
    await run($, `n${step}`)
  }
  await clock.advance(10)
  const told = async (maxColumns: number) => {
    const ui = await $.ui.mount(beside(maxColumns) as never)
    const { props } = (await ui.find({ type: 'Client' }))?.props as { props: HudProps }
    await ui.unmount()

    return props
  }
  const [wide, narrow] = [await told(76), await told(40)]
  expect(wide.streak).toMatch(/^hatasız 27 adım, puan x3$/)
  expect(narrow.streak).toMatch(/^27 adım, x3$/)
  expect(narrow.title).toBe(wide.title)
  expect(narrow.title.length + 2 + narrow.streak.length).toBeLessThanOrEqual(narrow.columns)
})

test('the display with the tokens fits into the most room the app gives', () => {
  const tokens = { hours: [], sums: [] }
  expect(heightOf({ tokens })).toBeLessThanOrEqual(14 + 4 - 0.5)
  expect(heightOf({ tokens: null })).toBeLessThan(heightOf({ tokens }))
})

test('nothing veils the scene behind the text, but on a phone, which draws no bubbles', async ($, on) => {
  expect(LOOKS[0]?.backdrop).toMatchObject({ scene: SCENE, glass: { blur: 0, opacity: 0 } })
  engine(on)
  await $.session.start(START)
  const veilOn = async (surface: 'desktop' | 'mobile') => {
    const ui = await $.ui.mount({ ...BACKDROP, requestId: surface, surface } as never)
    const [shader, still] = [await ui.find({ type: 'Shader' }), await ui.find({ type: 'Svg' })]
    await ui.unmount()

    return [(shader?.props.values as { room: number }).room, String(still?.props.source).endsWith('opacity="0.74"/></svg>')]
  }
  expect(await veilOn('desktop')).toEqual([1, false])
  expect(await veilOn('mobile')).toEqual([-1, true])
})

test('a turn of some steps turns up a sight, and the next turn clears it', async ($, on) => {
  const { clock } = engine(on, { points: 3300, streak: 0, best: 41, steps: 900, found: { vega: 2 } })
  answers = {}
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })

  for (let index = 0; index < 5; index++) {
    for await (const _ of $.turn.step({ turnId: 't1', index, model: 'opus', messageCount: 1 })) {
      // drained
    }
    await clock.advance(1000)
  }
  const ui = await $.ui.mount(beside(76) as never)
  const told = async () => (await ui.find({ type: 'Client' }))?.props.props as HudProps
  expect(await told()).toMatchObject({ name: 'Sombrero', times: 1, streak: '' })
  await $.turn.complete(END)
  expect((await told()).line).toMatch(/^(Yeni keşif \d+\/24|Yine buldu): .+, \+\d+$/)
  expect((await scene($)).heat).toBeGreaterThan(1.5)
  await $.turn.start({ text: 'selam', turnId: 't2' })
  expect((await told()).line).toBe("Sombrero Galaksisi'nin merkezinde")
  await ui.unmount()
})

test('a press on the display opens the album', async ($, on) => {
  const { opened, clock } = engine(on)
  await $.session.start(START)
  const ui = await $.ui.mount(beside(76) as never)
  await (ui as unknown as { pointer: (event: object) => Promise<void> }).pointer({ type: 'down', x: 2, y: 2, button: 'left' })
  await clock.advance(50)
  expect(opened).toContain('gokyuzu')
  await ui.unmount()

  const album = await $.ui.mount({ plugin: 'canli-zihin', component: 'Pane', requestId: 'gokyuzu', surface: 'desktop', props: { title: 'x', isFocused: false, bodyColumns: 90, placement: 'dock', view: {}, scroll: { offset: 0, bodyRows: 40 } } } as never)
  expect((await album.findAll({ type: 'Svg' })).length).toBe(SKY.length)
  expect(await album.find({ type: 'Text', text: /^0 \/ 24 keşif$/ })).toBeDefined()
  await album.unmount()
})

test('the hole keeps to its gutter, and the display leaves a narrow one', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  const wide = await $.ui.mount(beside(76) as never)
  await clock.advance(10)
  expect(Math.round(((await scene($)).room ?? 0) * 2400)).toBe(Math.round(76 * 7.2))
  expect(await wide.find({ type: 'Client' })).toBeDefined()
  await wide.unmount()
  const narrow = await $.ui.mount(beside(30) as never)
  expect(await narrow.find({ type: 'Client' })).toBeUndefined()
  await narrow.unmount()
})

test('a panel that takes the whole gutter is told to the scene as none, not as unknown', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  expect((await scene($)).room).toBe(1)
  const wide = await $.ui.mount(beside(76) as never)
  await clock.advance(10)
  await wide.unmount()
  const none = await $.ui.mount(beside(0) as never)
  await clock.advance(10)
  const told = ((await scene($)).room ?? 0) * 2400
  expect(told > 2400 * 0.004 && told <= 24).toBe(true)
  await none.unmount()
})

test('two chats feed the same hole, and neither loses a point', async ($, on) => {
  const { clock, disk } = engine(on, { points: 100, streak: 0, best: 5, steps: 40, found: { vega: 1 } })
  answers = {}
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  const other = (points: number, found = {}) => {
    const was = disk.value as Game
    disk.value = { ...was, points: was.points + points, steps: was.steps + 1, found: { ...was.found, ...found } }
    disk.version += 1
  }
  // the other chat writes between this one's read and its write
  disk.meddle = () => other(50, { sirius: 1 })
  await run($, 'm1')
  await clock.advance(10)
  expect(disk.value).toMatchObject({ points: 152, steps: 42, found: { vega: 1, sirius: 1 } })

  // three at once are three steps in a row
  await Promise.all([run($, 'm2'), run($, 'm3'), run($, 'm4')])
  await clock.advance(10)
  expect(disk.value).toMatchObject({ points: 158, steps: 45, streak: 0 })
  const ui = await $.ui.mount(beside(76) as never)
  const told = async () => (await ui.find({ type: 'Client' }))?.props.props as HudProps
  expect((await told()).streak).toBe('hatasız 4 adım')

  // what the other chat eats shows here too, and leaves this chat's streak alone
  const { suns } = await told()
  other(700)
  await clock.advance(3100)
  expect((await told()).suns).toBeGreaterThan(suns)
  expect((await told()).streak).toBe('hatasız 4 adım')
  await ui.unmount()
})

test('a run without a window feeds nothing and looks at no chat', async ($, on) => {
  const { clock, disk } = engine(on, undefined, [])
  answers = {}
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  expect((await run($, 'n1')).text).toBe('tamam')
  await steps($, clock)
  await $.turn.complete(END)
  await clock.advance(10_000)
  expect(disk.value).toBeUndefined()
})

test('a store that is busy for too long costs a point, and nothing else', async ($, on) => {
  const { clock, disk } = engine(on, { points: 10, streak: 0, best: 0, steps: 1, found: {} })
  answers = {}
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  await steps($, clock)
  disk.isBusy = true
  expect((await run($, 'b1')).text).toBe('tamam')
  await clock.advance(10)
  await $.turn.complete(END)
  // the turn is over, and the fire burns low all the same
  await clock.advance(6000)
  expect((await scene($)).heat).toBe(0.35)
  const off = await $.command.run({ command: 'canli-zihin', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } })
  expect(off.text).toContain('kapandı')
  disk.isBusy = false
  await $.command.run({ command: 'canli-zihin', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } })
  await run($, 'b2')
  await clock.advance(10)
  expect(disk.value).toMatchObject({ points: 12, steps: 2 })
})

test('a cleared chat starts empty', async ($, on) => {
  const { clock } = engine(on)
  answers = {}
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  await steps($, clock)
  await $.turn.complete(END)
  const ui = await $.ui.mount(beside(76) as never)
  const line = async () => ((await ui.find({ type: 'Client' }))?.props.props as HudProps).line
  expect(await line()).toContain('keşif')
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { command: '', reason: '' } } as never)
  expect(await line()).not.toContain('keşif')
  await ui.unmount()
})

test('two windows on one chat do not redraw each other for ever', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  const wide = await $.ui.mount(beside(76) as never)
  const slim = await $.ui.mount({ ...beside(50), requestId: 'pencere-2' } as never)
  await clock.advance(50)
  const rooms = new Set<number | undefined>()

  for (let i = 0; i < 40; i++) {
    await wide.find({ type: 'Client' })
    await slim.find({ type: 'Client' })
    await clock.advance(5)
    rooms.add((await scene($)).room)
  }
  expect(rooms.size).toBe(1)
  await wide.unmount()
  await slim.unmount()
})
