import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Card, Found, Gain, Game, Kind, Mood, Run, Span, Spent, Turn } from '../types'
import { COLORS, ENDS, kindOf, LABELS, PHONE, sceneOf } from './activity'
import { EACH, fitting, tableOf } from './chats'
import { countOn, LEDGER } from './count'
import { BLANK, discovered, gameOf, levelOf, sayable, stepped, sunsOf, thrown, timesOf, wayOf } from './game'
import type { Fed } from './game'
import { heightOf, HOLE_ROWS, TOKEN_ROWS } from './hud'
import type { HudProps } from './hud'
import { LOOKS, problems, SCENE } from './look'
import { LOOK_SPEC, lookAt } from './looking'
import { testsOf, textOf } from './results'
import { pictureOf, RANKS, SKY } from './sky'
import { SPENDING, spendingPanel } from './spending'
import { askedFor, cardsOf, keepLook, nextStep } from './steps'
import { STILL, VEILED } from './still'
import { slotsOf } from './timeline'
import type { Span as Stretch } from './timeline'
import { ledgerOf, limitsOf, sizeOf, spentOf, tokensText, totalOf } from './tokens'
import { lookAround, placeOf } from './watch'

const MOD = 'canli-zihin'

const CALM: Mood = { kind: null, last: 'think', beat: 0, isHurt: false, isCheering: false }

const mood = atom({ plugin: 'canli-zihin', key: 'mood' } as const, CALM, { shape: 'mood-2' })
const work = atom({ plugin: 'canli-zihin', key: 'work' } as const, null)
const cards = atom({ plugin: 'canli-zihin', key: 'cards' } as const, [])
const isBare = atom({ plugin: 'canli-zihin', key: 'isBare' } as const, false)
const isOff = atom({ plugin: 'canli-zihin', key: 'isOff' } as const, false)
const game = atom({ plugin: 'canli-zihin', key: 'game' } as const, BLANK)
const gains = atom({ plugin: 'canli-zihin', key: 'gains' } as const, [])
const found = atom({ plugin: 'canli-zihin', key: 'found' } as const, null)
const room = atom({ plugin: 'canli-zihin', key: 'room' } as const, 0)
const spent = atom({ plugin: 'canli-zihin', key: 'spent' } as const, null)
const span = atom({ plugin: 'canli-zihin', key: 'span' } as const, 'gun')
const isFresh = atom({ plugin: 'canli-zihin', key: 'isFresh' } as const, false)

/** A colour stays at least this long, so that quick calls do not flicker. */
const MIN_SHOWN = 1000
/** How long a finished call's colour stays before "thinking" comes back. */
const LINGER = 1900
/** How long the mint of a finished turn stays before the fire burns low. */
const FAREWELL = 4200
/** How often the other chats are looked at. */
const EVERY = 3000
/** The band's timeline is cut into this many slots, 2% each. */
const SLOTS = 50
/** No panel is drawn in a gutter that leaves it fewer cells than this. */
const NARROWEST = 20
/** The panel's width where there is room for whole words. */
const WIDEST = 54
/** The message box and the row under it, at their lowest. */
const PROMPT_ROWS = 4
const FOOT = 0.5
const TRACK = '#232a52'
/** The two switches as the person left them, for the chats opened after. */
const HIDDEN = 'sohbetler-gizli'
const SHUT = 'kapali'
/** Where the one hole that every chat feeds is kept, and the pane that shows what was found. */
const KEPT = 'kara-delik'
const ALBUM = 'gokyuzu'
/** How often a change is tried again when another chat writes at the same moment. */
const TRIES = 8
/** The tokens are looked at every so many looks, and counted this often; at every look, and oftener, while their panel is open. */
const LOOKS_EACH = 5
const PACE = 60_000
const PACE_OPEN = 8_000
/** Rows over the prompt that the display keeps the tokens in while a long prompt is typed. The app never tells of more than 14. */
const STILL_TALL = 6
/** Points across a character cell beside the prompt. */
const CELL = 7.2
/** The narrowest gutter the scene is told of, in points. */
const SLIT = 24
/** The hole's own display: its width at most, and at least. */
const DISPLAY = 52
const SMALLEST = 34
/** Stars set off this far apart, so that each is seen, and no more than this many wait. */
const APART = 550
/** The scene throws no star in for a press sooner than this after the last one. */
const REST = 500
const QUEUE = 6
/** How long the disk stays red after an error, and the poles lit in a celebration. */
const HURT = 1700
const CHEER = 2600
/** A turn of fewer steps than this turns up nothing. */
const WORTHY = 3

const secondsText = (total: number) =>
  total < 60 ? `${total} sn` : `${Math.floor(total / 60)} dk ${total % 60} sn`

async function dress($: EngineInterface) {
  for (const look of LOOKS) {
    try {
      return await $.theme.set(look)
    } catch (error) {
      $.ui.log(`${MOD}: ${String(error)}`)
    }
  }
}

/** What the running turn is at. A reload starts it over, as it does the theme. */
const live = {
  current: null as Kind | null,
  shownAt: 0,
  asked: 0,
  waiting: undefined as Timer | undefined,
  turnId: undefined as string | undefined,
  startedAt: 0,
  clock: undefined as Timer | undefined,
  calls: [] as Stretch[],
  spans: [] as Stretch[],
  watch: undefined as Timer | undefined,
  isLooking: false,
  looks: 0,
  isTallying: false,
  follower: undefined as Timer | undefined,
  /** The most rows seen over the prompt in this turn, and the width of the window they were seen in. */
  reach: { columns: 0, rows: 0 },
  stars: 0,
  thrownAt: 0,
  gutter: -1,
  launcher: undefined as Timer | undefined,
  calm: undefined as Timer | undefined,
  hurt: undefined as Timer | undefined,
  queue: Promise.resolve() as Promise<unknown>,
}

/** A terminal or a run without a window shows none of this, and feeds nothing. */
async function isSeen($: EngineInterface) {
  const surfaces = await $.session.surfaces().catch(() => [])

  return surfaces.some(surface => surface === 'desktop' || surface === 'mobile')
}

/** One after the other, so that no two changes of this chat start from the same count. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = live.queue.then(work)
  live.queue = mine.catch(() => undefined)

  return mine
}

/**
 * Changes the hole. Every open chat feeds the same one, so the change is made to what is stored
 * now, and made again if another chat wrote in between. The streak alone is this chat's own.
 */
function alter<T extends { game: Game }>($: EngineInterface, change: (was: Game) => T): Promise<T | null> {
  return inTurn(async () => {
    const { streak } = await read($, game)

    let refusals = 0

    for (let i = 0; i < TRIES && refusals < 2; i++) {
      try {
        const { value, version } = await $.store.get(KEPT, { isVersioned: true })
        const next = change({ ...gameOf(value), streak })
        const { isSet } = await $.store.set(KEPT, { ...next.game, streak: 0 }, { ifVersion: version })

        if (isSet) {
          await update($, game, () => next.game)

          return next
        }
      } catch {
        // the store was busy for too long, and nothing was written
        refusals += 1
      }
    }

    return null
  })
}

/** Takes in what the other chats fed it. */
function catchUp($: EngineInterface): Promise<void> {
  return inTurn(async () => {
    const was = await read($, game)
    const now = { ...gameOf(await $.store.get(KEPT)), streak: was.streak }

    if (JSON.stringify(now) !== JSON.stringify(was)) {
      await update($, game, () => now)
    }
  })
}

async function show($: EngineInterface, kind: Kind | null, at: number) {
  live.current = kind
  live.shownAt = at
  await update($, mood, (was): Mood => ({ ...was, kind, last: kind ?? was.last }))
}

/** Lets a star go, or has it wait its turn. */
async function launch($: EngineInterface) {
  if (live.launcher !== undefined) {
    live.stars = Math.min(live.stars + 1, QUEUE)

    return
  }
  live.launcher = $.clock.after(APART, () => {
    live.launcher = undefined

    if (live.stars > 0) {
      live.stars -= 1
      launch($).catch(() => undefined)
    }
  })
  await update($, mood, (was): Mood => ({ ...was, beat: was.beat === 0 ? 1 : 0 }))
}

/** Lights the poles for a while. */
async function cheer($: EngineInterface) {
  live.calm?.cancel()
  live.calm = $.clock.after(CHEER, () => {
    update($, mood, (was): Mood => ({ ...was, isCheering: false })).catch(() => undefined)
  })
  await update($, mood, (was): Mood => ({ ...was, isCheering: true }))
}

async function hurt($: EngineInterface) {
  live.hurt?.cancel()
  live.hurt = $.clock.after(HURT, () => {
    update($, mood, (was): Mood => ({ ...was, isHurt: false })).catch(() => undefined)
  })
  await update($, mood, (was): Mood => ({ ...was, isHurt: true }))
}

/** Feeds the hole, and shows what that added. */
async function feed($: EngineInterface, eat: (was: Game) => Fed) {
  const fed = await alter($, eat)

  if (fed === null) {
    return
  }
  const { gain, isGrown } = fed
  await update($, gains, (was): Gain[] => [...was, { ...gain, id: (was.at(-1)?.id ?? 0) + 1 }].slice(-6))

  if (isGrown) {
    await cheer($)
  }
}

/** A finished turn turns up something in the sky. */
async function explore($: EngineInterface) {
  if (((await read($, work))?.calls ?? 0) < WORTHY || (await read($, isOff)) || !(await isSeen($))) {
    return
  }
  const [luck, pick] = [Math.random(), Math.random()]
  const seen = await alter($, was => discovered(was, luck, pick))
  await update($, found, (): Found | null => seen?.found ?? null)
}

/** A step of the turn has its result: the hole gets it. */
async function swallow($: EngineInterface, tool: string, ran: { isError?: boolean; result?: unknown; text?: string }) {
  const kind = kindOf(tool)

  if (kind === null || (await read($, isOff)) || !(await isSeen($))) {
    return
  }
  const isErrored = ran.isError === true
  const report = kind === 'run' && !isErrored ? testsOf(textOf(ran.result) || (ran.text ?? '')) : null
  const passed = report !== null && report.failed === 0 && !report.isBroken ? report.passed : 0
  await feed($, was => stepped(was, kind, isErrored, passed)).catch(() => undefined)
  await (isErrored ? hurt($) : launch($))

  if (passed > 0) {
    await cheer($)
  }
}

/** Shows a picture, once the one on screen has had its time. The last call wins. */
async function aim($: EngineInterface, kind: Kind | null, hold = MIN_SHOWN) {
  live.asked += 1
  const mine = live.asked
  live.waiting?.cancel()

  if (kind === live.current) {
    return
  }
  const now = await $.clock.now()
  const wait = live.shownAt + hold - now

  if (mine !== live.asked) {
    return
  }
  if (wait > 0) {
    live.waiting = $.clock.after(wait, () => {
      if (mine === live.asked) {
        show($, kind, now + wait).catch(() => undefined)
      }
    })

    return
  }
  await show($, kind, now)
}

async function change($: EngineInterface, next: (now: Turn) => Turn) {
  await update($, work, now => (now === null ? now : next(now)))
}

async function countSeconds($: EngineInterface) {
  const now = await $.clock.now()
  const seconds = Math.round((now - live.startedAt) / 1000)
  const runs = slotsOf([...live.spans, ...live.calls], live.startedAt, now, SLOTS)
  await change($, was => ({ ...was, seconds, runs }))
}

/** The tools the last step asked for have run: they join the timeline. */
async function settle($: EngineInterface) {
  const calls = live.calls
  live.calls = []

  if (calls.length === 0) {
    return
  }
  const now = await $.clock.now()
  live.spans = [...live.spans, ...calls.map(call => ({ ...call, to: now }))].slice(-1000)
  const runs = slotsOf(live.spans, live.startedAt, now, SLOTS)
  await change($, was => ({ ...was, calls: was.calls + calls.length, runs }))
}

/** Looks at every open chat, and draws again only if something on a card changed. */
async function refresh($: EngineInterface) {
  if (live.isLooking) {
    return
  }
  live.isLooking = true

  try {
    const next = await lookAround($)
    const was = await read($, cards)

    if (JSON.stringify(next) !== JSON.stringify(was)) {
      await update($, cards, () => next)
    }
  } finally {
    live.isLooking = false
  }
}

/** Takes in what the ledger holds by now, whichever chat counted it. */
async function showSpent($: EngineInterface) {
  const ledger = ledgerOf(await $.store.get(LEDGER))

  if (ledger === null) {
    return
  }
  const now = await $.clock.now()
  const { rateLimits } = await $.session.usage().catch(() => ({ rateLimits: [] }))
  const next = spentOf(ledger, now, limitsOf(rateLimits, now))

  if (JSON.stringify(next) !== JSON.stringify(await read($, spent))) {
    await update($, spent, (): Spent => next)
  }
}

/** Shows what was spent, and counts on where it is time and no other chat does. */
async function tally($: EngineInterface) {
  const panes = await $.ui.panes().catch(() => [])
  const isOpen = panes.some(({ id, isShown }) => id === SPENDING && isShown)
  live.looks += 1

  if (live.isTallying || (!isOpen && live.looks % LOOKS_EACH !== 1)) {
    return
  }
  live.isTallying = true

  try {
    const place = placeOf((await $.session.info()).transcriptPath)
    await showSpent($)

    while (place !== null && (live.watch ?? live.follower) !== undefined && (await countOn($, place.root, isOpen ? PACE_OPEN : PACE))) {
      await showSpent($)
    }
  } finally {
    live.isTallying = false
  }
}

/** Counts for as long as the tokens' panel is open where nothing else looks: the mod is switched off there. */
function follow($: EngineInterface) {
  if (live.watch !== undefined || live.follower !== undefined) {
    return
  }
  const look = async () => {
    const pane = (await $.ui.panes()).find(({ id }) => id === SPENDING)

    if (live.watch !== undefined || pane === undefined) {
      live.follower?.cancel()
      live.follower = undefined
    } else if (pane.isShown) {
      // behind another tab it only waits: nothing draws it anew when it comes back
      await tally($)
    }
  }
  live.follower = $.clock.every(EVERY, () => {
    look().catch(() => undefined)
  })
}

/**
 * Whether the tokens fit into the display. The rows over the prompt grow fewer as it is typed
 * into, and the display must not jump for that: the most seen in this turn count.
 */
function isTall(columns: number, rows: number): boolean {
  live.reach = { columns, rows: live.reach.columns === columns ? Math.max(live.reach.rows, rows) : rows }

  return live.reach.rows + PROMPT_ROWS - FOOT >= HOLE_ROWS + TOKEN_ROWS && rows >= STILL_TALL
}

/** Starts looking at the hole and the other chats, or stops, as the two switches stand. */
async function watch($: EngineInterface) {
  const isIdle = (await read($, isOff)) || !(await isSeen($))
  const isAlone = await read($, isBare)
  live.watch?.cancel()
  live.watch = undefined

  if (isIdle) {
    return
  }
  const look = () => {
    catchUp($).catch(() => undefined)
    tally($).catch(() => undefined)

    if (!isAlone) {
      refresh($).catch(() => undefined)
    }
  }
  live.watch = $.clock.every(EVERY, look)
  look()
}

/** A timeline as the boxes that fill its track. */
function filled(runs: readonly Run[]) {
  const total = runs.reduce((sum, { slots }) => sum + slots, 0)

  return runs.map(({ kind, slots }) => ({ width: `${Math.round((slots / total) * 100)}%`, color: kind === null ? TRACK : COLORS[kind] }))
}

/** The tokens' part of the display. */
async function pulse($: EngineInterface, columns: number): Promise<HudProps['tokens']> {
  const now = await read($, spent)

  if (now === null) {
    return { hours: Array.from({ length: 24 }, () => 0), sums: [] }
  }
  const { saat5, gun, hafta } = now.spans
  const hours = gun.bars.map(({ use }) => sizeOf(use))
  const most = Math.max(...hours, 1)
  const sums = [
    { label: 'Son 5 saat', text: tokensText(sizeOf(totalOf(saat5.bars))) },
    { label: 'Bugün', text: tokensText(sizeOf(now.today)) },
    { label: 'Son 7 gün', text: hafta.isWhole ? tokensText(sizeOf(totalOf(hafta.bars))) : 'sayılıyor' },
  ]

  return { hours: hours.map(hour => hour / most), sums: columns < 44 ? sums.slice(0, 2) : sums }
}

/** What the display under the hole says. */
async function display($: EngineInterface, columns: number, hasTokens: boolean): Promise<HudProps> {
  const now = await read($, game)
  const { kind, last } = await read($, mood)
  const seen = await read($, found)
  const sight = SKY.find(one => one.id === seen?.id)
  const { here, next, share } = levelOf(now.points)
  const { nth } = wayOf(now.points)
  const times = timesOf(now.streak)
  const count = Object.keys(now.found).length
  const title = `${nth > 1 ? `${nth}. delik, ` : ''}${here.name}`
  const streak = now.streak < 3 ? '' : `hatasız ${now.streak} adım${times > 1 ? `, puan x${times}` : ''}`
  const isWide = title.length + 2 + streak.length <= columns

  return {
    columns, share, times, title,
    tokens: hasTokens ? await pulse($, columns) : null,
    suns: sunsOf(now.points),
    name: here.name,
    color: COLORS[kind ?? last],
    streak: isWide || streak === '' ? streak : `${now.streak} adım${times > 1 ? `, x${times}` : ''}`,
    line: sight === undefined || seen === null ? here.fact : `${seen.isNew ? `Yeni keşif ${count}/${SKY.length}` : 'Yine buldu'}: ${sight.name}, ${sight.rank}, +${seen.points}`,
    lineColor: sight === undefined ? '#c9c8dc' : RANKS[sight.rank],
    next: sight !== undefined ? sight.fact
      : next === null ? 'Bilinen en ağır delik. Sırada yeni bir tane var' : `Sırada ${next.name}, ${sayable(next.suns)} Güneş`,
    gains: (await read($, gains)).map(({ id, kind: of, text, points }) => ({ id, text, points, color: of === null ? '#ff6b7d' : COLORS[of] })),
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: MOD,
      description: 'Canlı adımları ve renkleri kapatır ya da geri açar',
    })
    await $.command.register({
      name: 'sohbetler',
      description: 'Soldaki sohbet panelini gizler ya da geri getirir',
    })
    await $.tool.register({ ...LOOK_SPEC, isReadOnly: true, isConcurrencySafe: true, isDeferred: false }).catch(error => $.ui.log(`${MOD}: ${String(error)}`))
    await $.command.register({
      name: ALBUM,
      description: 'Kara deliğin bulduğu gök cisimlerinin albümünü açar',
    })
    await $.command.register({
      name: 'token',
      description: 'Harcadığın tokenları saatlere ve günlere göre gösterir',
    })
    await update($, mood, (): Mood => CALM)
    await update($, work, () => null)
    await catchUp($).catch(() => undefined)
    const isHidden = await $.store.get(HIDDEN).catch(() => false)
    await update($, isBare, () => isHidden === true)
    const isShut = await $.store.get(SHUT).catch(() => false)
    await update($, isOff, () => isShut === true)

    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))

    if (unpainted !== undefined) {
      $.ui.log(`${MOD}: ${unpainted}`)
    }
    if (!(await read($, isOff))) {
      await dress($)
    }
    await watch($)

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // the app goes on after these two, with another conversation, and no session.start follows a clear
    if (e.reason !== 'clear' && e.reason !== 'resume') {
      live.watch?.cancel()
      live.follower?.cancel()
    } else {
      live.turnId = undefined
      live.clock?.cancel()
      await update($, work, () => null).catch(() => undefined)
      await update($, found, () => null).catch(() => undefined)
    }

    return next(e)
  })

  on('command.run', { command: MOD }, async $ => {
    const off = !(await read($, isOff))
    await update($, isOff, () => off)
    await $.store.set(SHUT, off).catch(() => undefined)
    await (off ? $.theme.clear() : dress($))
    await watch($)
    // a panel that is open goes on being counted for
    follow($)

    return { text: off ? 'Canlı adımlar kapandı. Yeni açılan sohbetlerde de kapalı başlar.' : 'Canlı adımlar açıldı.' }
  })

  on('command.run', { command: 'sohbetler' }, async $ => {
    const isHidden = !(await read($, isBare))
    await update($, isBare, () => isHidden)
    await $.store.set(HIDDEN, isHidden).catch(() => undefined)
    await watch($)

    return { text: isHidden ? 'Sohbet paneli gizlendi.' : 'Sohbet paneli geri geldi.' }
  })

  on('command.run', { command: ALBUM }, async $ => {
    await $.ui.open({ id: ALBUM, title: 'Gökyüzü albümü' })

    return { text: 'Albüm açıldı.' }
  })

  on('command.run', { command: 'token' }, async $ => {
    await $.ui.open({ id: SPENDING, title: 'Token harcaması' })
    await showSpent($).catch(() => undefined)

    return { text: 'Token paneli açıldı.' }
  })

  // Main loop only, here and below: a subagent's work shows as the call that started it.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      live.turnId = e.turnId
      live.reach.rows = 0
      live.calls = []
      live.spans = []
      live.startedAt = await $.clock.now()
      await update($, work, () => ({ end: null, seconds: 0, calls: 0, runs: slotsOf([], 0, 0, SLOTS) }))
      await update($, found, () => null)
      live.clock?.cancel()
      live.clock = $.clock.every(1000, () => {
        countSeconds($).catch(() => undefined)
      })
      await aim($, 'think', 0)
    }

    return next(e)
  })

  // The hole eats a step once it has run. The call goes through untouched, and what it came to
  // is handed back as it is; the feeding happens after that, on its own.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)

    if (e.agentId === undefined && ran.deny === undefined) {
      const { isError, result, text } = ran
      $.clock.after(1, () => {
        swallow($, e.tool, { ...(isError !== undefined && { isError }), result, ...(text !== undefined && { text }) }).catch(() => undefined)
      })
    }

    return ran
  }).catch((_, e, next) => next(e))

  // The model's stream names each tool as the model starts to write the call.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      nextStep(await $.clock.now())
    }
    if (e.agentId === undefined && e.turnId === live.turnId) {
      await settle($)
      await aim($, 'think', LINGER)
    }
    for await (const chunk of next(e)) {
      yield chunk

      if (chunk.kind === 'tool' && e.agentId === undefined) {
        askedFor(chunk.id)
      }
      const kind = chunk.kind === 'tool' ? kindOf(chunk.name) : null

      if (kind !== null && e.agentId === undefined && e.turnId === live.turnId) {
        live.calls.push({ kind, from: await $.clock.now(), to: null })
        await aim($, kind)
      }
    }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      live.turnId = undefined
      live.clock?.cancel()
      await settle($)
      await change($, was => ({
        ...was,
        end: e.reason,
        seconds: Math.round(e.durationMs / 1000),
      }))

      if (e.reason === 'answer') {
        await explore($).catch(() => undefined)
        await aim($, 'done', 0)
        await aim($, null, FAREWELL)
      } else {
        await aim($, null, 0)
      }
    }

    return next(e)
  })

  // A run of calls folds into one line, and its cards stand under that line. Unfolded, by the
  // person or for the whole transcript, the rows show everything themselves.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const row = await next(e)

    if (e.surface !== 'desktop' || e.props.isExpanded || (await read($, isOff))) {
      return row
    }
    const { Box } = $.ui.resolve(e)
    const steps = await cardsOf($, e, e.props.calls)

    return steps === null ? row : <Box flexDirection="column">{row}{steps}</Box>
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const row = await next(e)

    if (e.surface !== 'desktop' || e.props.isExpanded === true || (await read($, isOff))) {
      return row
    }
    const { Box } = $.ui.resolve(e)
    const steps = await cardsOf($, e, [e.props])

    return steps === null ? row : <Box flexDirection="column">{row}{steps}</Box>
  })

  on('tool.run', { tool: 'mcp__canli-zihin__buyut' }, async ($, e) => {
    try {
      const look = await lookAt($, e)
      const [x, y, width, height] = look.area
      keepLook(e.tool_use_id, look)

      return {
        // the app takes words alone here; the pictures go to the model below, and to the card from what was just kept
        result: `${look.file} ${look.area.join(' ')}`,
        content: [
          { type: 'text', text: `${look.file} is ${look.size[0]} x ${look.size[1]} px. This is x ${x}, y ${y}, ${width} x ${height} px of it.` },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: look.near.png } },
        ],
      }
    } catch (error) {
      return { deny: error instanceof Error ? error.message : String(error) }
    }
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    const isOurs = e.props.plugin === MOD && e.props.scene === SCENE

    if (!isOurs || (e.surface !== 'desktop' && e.surface !== 'mobile')) {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)
    // A phone draws no bubbles, so there the words lie on the scene itself.
    const isPhone = e.surface === 'mobile'
    const values = sceneOf(await read($, mood), await read($, game), isPhone ? PHONE : await read($, room))

    return (
      <Shader module="./hole.ts" values={values}>
        <Svg source={isPhone ? VEILED : STILL} alt="Yazının sağındaki boşlukta, ateşten diskiyle bir kara delik" />
      </Shader>
    )
  })

  // The scene itself draws the star a press throws in; here it is counted.
  on('ui.pointer', async ($, e, next) => {
    const now = await $.clock.now()

    if (e.scene === SCENE && now - live.thrownAt > REST) {
      live.thrownAt = now
      await feed($, thrown)
    }

    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    if (e.element === 'gosterge') {
      const isToken = (e.data as { asked?: unknown } | null)?.asked === 'token'
      await $.ui.open(isToken ? { id: SPENDING, title: 'Token harcaması' } : { id: ALBUM, title: 'Gökyüzü albümü' })
    }

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: ALBUM }, async ($, e, next) => {
    if (e.surface !== 'desktop') {
      return next(e)
    }
    const { Box, Svg, Text } = $.ui.resolve(e)
    const { found: seen, steps, best, points } = await read($, game)
    const { nth } = wayOf(points)
    const count = Object.keys(seen).length
    const across = Math.max(1, Math.floor(e.props.bodyColumns / 40))

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text size="title" weight="semibold">{`${count} / ${SKY.length} keşif`}</Text>
          <Text dimColor>En az üç adımlık her iş bitince gökyüzünden bir şey çıkar.</Text>
          <Text dimColor>{`${sayable(steps)} adım yutuldu, en uzun hatasız seri ${best}, ${nth}. kara delik`}</Text>
        </Box>
        {Array.from({ length: Math.ceil(SKY.length / across) }, (_, row) => (
          <Box gap={2}>
            {SKY.slice(row * across, (row + 1) * across).map(one => {
              const times = seen[one.id] ?? 0

              return (
                <Box gap={1.5} width={`${Math.floor(100 / across)}%`} alignItems="center">
                  <Box width={11} flexShrink={0}><Svg source={pictureOf(one, times > 0)} alt={times > 0 ? one.name : 'Henüz bulunmadı'} width={76} height={76} /></Box>
                  <Box flexDirection="column" flexShrink={1} minWidth={0}>
                    <Text weight="semibold" dimColor={times === 0}>{times > 0 ? one.name : 'Henüz bulunmadı'}</Text>
                    <Text size="footnote" color={RANKS[one.rank]}>{times > 1 ? `${one.rank}, ${times} kez` : one.rank}</Text>
                    {times > 0 && <Text size="footnote" dimColor>{one.fact}</Text>}
                  </Box>
                </Box>
              )
            })}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: SPENDING }, async ($, e, next) => {
    if (e.surface !== 'desktop') {
      return next(e)
    }
    // drawn again by what it shows; a timer that is there already stays the one
    $.clock.after(1, () => follow($))

    return spendingPanel($.ui.resolve(e), {
      spent: await read($, spent), span: await read($, span), isFresh: await read($, isFresh),
      columns: Math.max(Math.min(e.props.bodyColumns, 84), 30),
      choose: one => update($, span, (): Span => one),
      turn: without => update($, isFresh, () => without),
    })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, work)

    if (e.surface === 'terminal' || e.props.hasSurvey || now === null || (await read($, isOff))) {
      return next(e)
    }
    const kind = (await read($, mood)).kind ?? 'think'
    const { label, color } = (now.end && ENDS[now.end]) ?? { label: LABELS[kind], color: COLORS[kind] }
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" gap={0.3} width="100%">
        <Box justifyContent="space-between" gap="md">
          <Text color={color} weight="semibold">
            {label}
          </Text>
          <Text dimColor>
            {now.calls === 0 ? '' : `${now.calls} adım, `}
            {secondsText(now.seconds)}
          </Text>
        </Box>
        <Box height={0.3} width="100%" backgroundColor={TRACK}>
          {filled(now.runs).map(run => (
            <Box width={run.width} height={0.3} backgroundColor={run.color} />
          ))}
        </Box>
      </Box>
    )
  })

  // The sidebar's own rows are the app's. The nearest a mod can draw is the empty gutter
  // beside them: a cell of no width at the prompt's right edge, with a box that floats back
  // over the whole pane to its left end.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const { maxColumns, floatColumns, floatRows } = e.props

    if (e.surface !== 'desktop') {
      return next(e)
    }
    // none at all, as beside an open panel, is still a measure: 0 is for a chat not measured yet
    const gutter = Math.max(Math.round(maxColumns * CELL), SLIT)

    if (gutter !== live.gutter) {
      // A drawing writes nothing itself: the hole moves to its place by this gutter right after.
      // Nor does it read what it writes: two windows on one chat would redraw each other for ever.
      live.gutter = gutter
      $.clock.after(1, () => {
        update($, room, () => gutter).catch(() => {
          live.gutter = -1 // told again at the next drawing
        })
      })
    }
    if (await read($, isOff)) {
      return next(e)
    }
    // a chat the app opened draws nowhere at first: it starts looking once it is on screen
    if (live.watch === undefined) {
      $.clock.after(1, () => {
        if (live.watch === undefined) {
          watch($).catch(() => undefined)
        }
      })
    }
    const width = Math.min(WIDEST, maxColumns - 3)
    const isListed = width >= NARROWEST && !(await read($, isBare))
    // It stands on the foot of the row under the prompt, so that nothing above the prompt
    // moves it: `floatRows` count from the prompt's top, which is never lower than this.
    const { shown, more } = isListed ? fitting(await read($, cards), floatRows + PROMPT_ROWS - FOOT) : { shown: [], more: 0 }
    const columns = Math.min(DISPLAY, maxColumns - 4)
    const isShown = columns >= SMALLEST

    if (shown.length === 0 && !isShown) {
      return next(e)
    }
    const { Box, Client, Text } = $.ui.resolve(e)
    // a margin of one cell at either side, and a little for the thin border
    const table = tableOf(shown, width - 3)
    const told = isShown ? await display($, columns, isTall(floatColumns, floatRows)) : null

    return (
      <Box width={0}>
        {shown.length > 0 && (
          <Box
            position="absolute"
            bottom={FOOT}
            left={maxColumns - floatColumns + 1}
            width={width}
            flexDirection="column"
            paddingX={1}
            borderStyle="round"
            borderColor="#343c6e"
            backgroundColor="#0c0f1fe6"
          >
            {table.rows.map(({ card, name, label, time }) => (
              <Box flexDirection="column" height={EACH}>
                <Box gap={2} height={1}>
                  <Box width={table.name} flexGrow={1}>
                    <Text bold={card.isHere} color={card.kind === null ? '#aeadc6' : '#f1effa'} wrap="truncate-end">{name}</Text>
                  </Box>
                  {table.label > 0 && (
                    <Box width={table.label}>
                      <Text color={card.kind === null ? '#aeadc6' : COLORS[card.kind]} wrap="truncate-end">{label}</Text>
                    </Box>
                  )}
                  <Box width={table.time} justifyContent="flex-end">
                    <Text color={card.kind === null ? '#aeadc6' : '#f1effa'} wrap="truncate-end">{time}</Text>
                  </Box>
                </Box>
                <Box width="100%" height={0.35} backgroundColor={TRACK}>
                  {filled(card.runs).map(run => (
                    <Box width={run.width} height={0.35} backgroundColor={card.kind === null ? `${run.color}70` : run.color} />
                  ))}
                </Box>
              </Box>
            ))}
            {more > 0 && <Text color="#aeadc6">{`+${more} sohbet daha`}</Text>}
          </Box>
        )}
        {told !== null && (
          <Box position="absolute" bottom={FOOT} left={(maxColumns - columns) / 2} width={columns} height={heightOf(told)}>
            <Client key="gosterge" module="./hud.tsx" width={columns} height={heightOf(told)} props={told} />
          </Box>
        )}
      </Box>
    )
  })
}
