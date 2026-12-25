import type { ClientSurface } from 'claude-code'

/** What the display is told. The numbers it shows on the way there are its own. */
export type HudProps = {
  columns: number
  /** The hole's mass in suns, the real hole it is as heavy as, and the share of the way to the next. */
  suns: number
  name: string
  share: number
  next: string
  line: string
  lineColor: string
  title: string
  color: string
  streak: string
  times: number
  gains: { id: number; text: string; points: number; color: string }[]
  /** The tokens spent: the last day hour by hour, 0 to 1, and sums. Null where there is no room for them. */
  tokens: { hours: number[]; sums: { label: string; text: string }[] } | null
}

type Pop = HudProps['gains'][number] & { at: number }
export type Show = { now: number; from: number; to: number; since: number; share: number; name: string; grownAt: number; pops: Pop[]; last: number }

const ROLL = 900
const POP = 1500
const GROWN = 3600
const TICK = 33
/** The rows above the digits, one for each thing just eaten. */
const ROWS = 3
/** The hole's own part, in rows, and the tokens' under it. */
export const HOLE_ROWS = ROWS + 7
export const TOKEN_ROWS = 7.4
export const heightOf = (told: Pick<HudProps, 'tokens'>) => HOLE_ROWS + (told.tokens === null ? 0 : TOKEN_ROWS)
const HOURS_ROWS = 1.7
const CW = 7.2
const CH = 16.2

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const eased = (t: number) => 1 - (1 - Math.min(Math.max(t, 0), 1)) ** 3

/** The mass on screen: it runs through every size between, so by its logarithm. */
export const massAt = (show: Show) => 10 ** mix(Math.log10(show.from), Math.log10(show.to), eased((show.now - show.since) / ROLL))

/** The display `ms` later, with what it is told now. */
export function played(was: Show | undefined, told: HudProps, ms: number): Show {
  if (was === undefined) {
    return { now: 0, from: told.suns, to: told.suns, since: -ROLL, share: told.share, name: told.name, grownAt: -GROWN, pops: [], last: told.gains.at(-1)?.id ?? 0 }
  }
  const now = was.now + ms
  const isMoved = told.suns !== was.to
  const fresh = told.gains.filter(gain => gain.id > was.last)

  return {
    now,
    from: isMoved ? massAt(was) : was.from,
    to: told.suns,
    since: isMoved ? was.now : was.since,
    share: told.name === was.name ? mix(was.share, told.share, Math.min(ms / 160, 1)) : 0,
    name: told.name,
    grownAt: told.name === was.name ? was.grownAt : now,
    pops: [...was.pops.filter(pop => now - pop.at < POP), ...fresh.map(gain => ({ ...gain, at: now }))].slice(-ROWS),
    last: told.gains.at(-1)?.id ?? was.last,
  }
}

export const isMoving = (show: Show, told: HudProps) =>
  show.to !== told.suns || show.name !== told.name || (told.gains.at(-1)?.id ?? 0) > show.last || show.pops.length > 0 ||
  show.now - show.since < ROLL || show.now - show.grownAt < GROWN || Math.abs(show.share - told.share) > 0.002

/** Five by seven dots a digit, a row a number. */
const DIGITS = [
  [14, 17, 17, 17, 17, 17, 14], [4, 12, 4, 4, 4, 4, 14], [14, 17, 1, 6, 8, 16, 31], [30, 1, 1, 14, 1, 1, 30], [2, 6, 10, 18, 31, 2, 2],
  [31, 16, 30, 1, 1, 17, 14], [6, 8, 16, 30, 17, 17, 14], [31, 1, 2, 4, 8, 8, 8], [14, 17, 17, 14, 17, 17, 14], [14, 17, 17, 15, 1, 2, 12],
] as const

/** The lit stretches of a row of five dots, as start and length. */
export function stretches(row: number): [number, number][] {
  const found: [number, number][] = []

  for (let dot = 0; dot < 5; dot++) {
    if ((row >> (4 - dot)) & 1) {
      const last = found.at(-1)

      if (last !== undefined && last[0] + last[1] === dot) {
        last[1] += 1
      } else {
        found.push([dot, 1])
      }
    }
  }

  return found
}

const channels = (color: string) => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16))
const hex = (value: number) => Math.round(Math.min(Math.max(value, 0), 255)).toString(16).padStart(2, '0')

export function blend(a: string, b: string, t: number): string {
  const to = channels(b)

  return `#${channels(a).map((value, i) => hex(mix(value, to[i] ?? 0, t))).join('')}`
}

const faded = (color: string, share: number) => `${color}${hex(share * 255)}`
const WHITE = '#ffffff'
const SOFT = '#aeadc6'
const TRACK = '#2a3160'

const latest = new WeakMap<object, HudProps>()

/** The hole's mass, rolling up in lit digits, with what each step added rising off it. */
export default function Hud(told: HudProps, surface: ClientSurface<Show>) {
  const { Box, Text } = surface.elements
  const isFirst = !latest.has(surface)
  latest.set(surface, told)

  if (isFirst) {
    surface.every(TICK, () => {
      const now = latest.get(surface) ?? told
      const show = surface.state ?? played(undefined, now, 0)

      if (surface.state === undefined || isMoving(show, now)) {
        surface.setState(played(show, now, surface.isMotionReduced ? GROWN : TICK))
      }
    })
    surface.onPointer(event => {
      if (event.type === 'down') {
        surface.post({ asked: (event.fine?.y ?? event.y) >= HOLE_ROWS ? 'token' : 'album' })
      }
    })
  }
  const show = surface.state ?? played(undefined, told, 0)
  const grown = 1 - Math.min((show.now - show.grownAt) / GROWN, 1)
  const digits = Math.round(massAt(show)).toLocaleString('de-DE')
  const width = [...digits].reduce((sum, mark) => sum + (mark === '.' ? 3 : 6.4), 0)
  const dot = Math.min(5, ((told.columns - 9) * CW) / width)
  const tall = (dot * 1.12 * 7) / CH
  const glow = blend(told.color, WHITE, 0.35 + 0.4 * grown)
  let at = 0

  const number = [...digits].map(mark => {
    const left = at
    at += mark === '.' ? 3 : 6.4
    const rows = mark === '.' ? [0, 0, 0, 0, 0, 0, 16] : DIGITS[Number(mark)] ?? []

    return rows.flatMap((row, y) => stretches(row).map(([from, length]) => (
      <Box
        position="absolute"
        left={((left + from) * dot) / CW}
        top={(y * dot * 1.12) / CH}
        width={(length * dot) / CW}
        height={(dot * 0.86) / CH}
        backgroundColor={blend(WHITE, glow, y / 6)}
      />
    )))
  })

  return (
    <Box flexDirection="column" width={told.columns} height={heightOf(told)}>
      <Box height={ROWS} width={told.columns}>
        {show.pops.map((pop, i) => {
          const age = (show.now - pop.at) / POP
          const seen = Math.min(age * 8, 1) * (1 - age) ** 0.6

          return (
            <Box position="absolute" left={0} top={ROWS - (show.pops.length - i) - 0.5 * eased(age * 3)}>
              <Text bold color={faded(pop.color, seen)}>{pop.points > 0 ? `+${pop.points}  ${pop.text}` : pop.text}</Text>
            </Box>
          )
        })}
      </Box>
      <Box height={tall + 0.5} width={told.columns}>
        {number}
        <Box position="absolute" left={(at * dot) / CW + 0.8} top={tall - 1}>
          <Text color={SOFT}>Güneş</Text>
        </Box>
      </Box>
      <Box width={told.columns} height={0.3} backgroundColor={TRACK}>
        <Box width={show.share * told.columns} height={0.3} backgroundColor={blend(told.color, WHITE, 0.15 + 0.6 * grown)} />
      </Box>
      <Box height={0.4} />
      <Box width={told.columns} justifyContent="space-between" gap={2}>
        <Text bold color={blend('#f1effa', told.color, grown)} wrap="truncate-end">{grown > 0 ? `${told.name} boyuna ulaştı` : told.title}</Text>
        {told.streak !== '' && (
          <Box flexShrink={0}>
            <Text bold={told.times > 1} color={told.times > 1 ? told.color : SOFT}>{told.streak}</Text>
          </Box>
        )}
      </Box>
      <Text color={told.lineColor} wrap="truncate-end">{told.line}</Text>
      <Text color={SOFT} wrap="truncate-end">{told.next}</Text>
      {told.tokens !== null && (
        <Box position="absolute" top={HOLE_ROWS + 0.9} left={0} width={told.columns} flexDirection="column">
          <Text bold color="#f1effa">Harcadığın token, son 24 saat</Text>
          <Box height={0.3} />
          <Box height={HOURS_ROWS} width={told.columns}>
            {told.tokens.hours.map((share, i, { length }) => (
              <Box
                position="absolute"
                left={(i * told.columns) / length}
                bottom={0}
                width={told.columns / length - 0.4}
                height={Math.max(share * HOURS_ROWS, 0.12)}
                backgroundColor={i === length - 1 ? told.color : share > 0 ? '#6d7bd0' : TRACK}
              />
            ))}
          </Box>
          <Box height={0.5} />
          <Box width={told.columns} justifyContent="space-between" gap={2}>
            {told.tokens.sums.length === 0 && <Text color={SOFT}>Harcanan tokenlar sayılıyor</Text>}
            {told.tokens.sums.map(({ label, text }) => (
              <Box flexDirection="column">
                <Text color={SOFT}>{label}</Text>
                <Text bold color="#f1effa">{text}</Text>
              </Box>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  )
}
