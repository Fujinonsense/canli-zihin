import type { On, ThemeSetArgs } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'

import { SCENE } from '../hooks/look'

const BAND = {
  plugin: 'canli-zihin',
  component: 'AbovePrompt',
  requestId: 'canli-zihin',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const END = { turnId: 't1', answer: 'tamam', durationMs: 64_000, isAborted: false, reason: 'answer' } as const

const TOGGLE = { command: 'canli-zihin', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } } as const

/** One model request of the turn that asks for these tools. */
async function step($: Engine, index: number, tools: string[], agentId?: string) {
  asks = tools
  const stream = $.turn.step({ turnId: 't1', index, model: 'opus', messageCount: 1, ...(agentId && { agentId }) })
  const seen: string[] = []

  for await (const chunk of stream) {
    if (chunk.kind === 'tool') {
      seen.push(chunk.name)
    }
  }

  return seen
}

let asks: string[] = []

/** Stands for the engine beneath the mod, and keeps the themes it was sent. */
function engine(on: On) {
  const themes: ThemeSetArgs[] = []
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('command.register', () => ({ value: { command: 'canli-zihin' } }))
  on('theme.set', (_, e) => {
    themes.push(e)

    return { value: { isDrawn: true, requestId: 'backdrop' } }
  })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('session.info', () => ({ value: { transcriptPath: '' } }))
  mock.store(on)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'tamam' }))
  on('turn.step', async function* (_, e) {
    for (const [index, name] of asks.entries()) {
      yield { kind: 'tool', index, id: `${e.index}-${index}`, name }
    }

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'tool_use', usage: null }
  })

  return { themes, clock: mock.clock(on, { now: 1_000_000 }) }
}

test('the whole look is accepted, sound and message shapes included', async ($, on) => {
  const { themes } = engine(on)
  await $.session.start(START)

  expect(themes.length).toBe(1)
  expect(themes[0]?.sound).toBeDefined()
  expect(themes[0]?.style).toBeDefined()
  expect(themes[0]?.colors).toBeDefined()
  expect(themes[0]?.backdrop).toMatchObject({ scene: SCENE })
})

test('the band follows a turn from thinking to done', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })

  const ui = await $.ui.mount(BAND)
  const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  expect(await has(/Düşünüyor/)).toBe(true)

  await clock.advance(5000)
  expect(await has(/5 sn/)).toBe(true)

  // Every chunk of the model's stream is passed on, the unpictured call's too.
  expect(await step($, 0, ['Bash', 'mcp__ccd_turn__update_plan'])).toEqual(['Bash', 'mcp__ccd_turn__update_plan'])
  expect(await has(/Komut çalıştırıyor/)).toBe(true)
  expect(await has(/adım/)).toBe(false)

  await clock.advance(3000)
  await step($, 1, [])
  expect(await has(/1 adım/)).toBe(true)
  expect(await has(/Düşünüyor/)).toBe(true)
  // Eight seconds in: the first five thinking, the rest the command.
  const bars = (await ui.findAll({ type: 'Box' })).map(({ props }) => [props.width, props.backgroundColor])
  expect(bars).toContainEqual(['62%', '#b79bff'])
  expect(bars).toContainEqual(['38%', '#ffc061'])

  await $.turn.complete(END)
  expect(await has(/Bitti/)).toBe(true)
  expect(await has(/1 dk 4 sn/)).toBe(true)
  await ui.unmount()
})

test("a subagent's steps stay out", async ($, on) => {
  engine(on)
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  await step($, 0, ['Bash'], 'a1')

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Düşünüyor/ })).toBeDefined()
  await ui.unmount()
})

test('the band shows quick calls one at a time', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  await $.turn.start({ text: 'selam', turnId: 't1' })
  await clock.advance(3000)

  // The second waits until the first has had its time.
  await step($, 0, ['Read', 'WebSearch'])
  expect(await has(/Okuyor/)).toBe(true)
  await clock.advance(1200)
  expect(await has(/İnternette/)).toBe(true)
  await ui.unmount()
})

test('a turn the person stops leaves nothing on screen', async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  await $.turn.start({ text: 'selam', turnId: 't1' })
  await clock.advance(3000)
  await step($, 0, ['Bash'])
  await $.turn.complete({ ...END, isAborted: true, reason: 'aborted' })
  // A step of the stopped turn that arrives late changes nothing.
  await step($, 1, ['Edit'])
  await clock.advance(60_000)

  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /Durduruldu/ })).toBeDefined()
  await band.unmount()
})

test('the command turns the look off and on', async ($, on) => {
  const { themes } = engine(on)
  await $.session.start(START)
  const off = await $.command.run(TOGGLE)
  expect(off.text).toBe('Canlı adımlar kapandı. Yeni açılan sohbetlerde de kapalı başlar.')
  const back = await $.command.run(TOGGLE)
  expect(back.text).toBe('Canlı adımlar açıldı.')
  expect(themes.length).toBe(2)
})
