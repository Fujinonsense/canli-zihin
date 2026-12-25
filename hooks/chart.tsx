import type { ClientSurface } from 'claude-code'

/** A bar's parts stand on one another in the order given, the first at the foot. */
export type ChartProps = {
  columns: number
  rows: number
  bars: { label: string; when: string; parts: number[]; text: string }[]
  colors: string[]
  /** What is said while the pointer is on no bar. */
  rest: string
}

const INK = '#f1effa'
const SOFT = '#aeadc6'
const LINE = '#232a52'
/** Two points of ground between two bars, and between two parts of one. */
const GAP = 0.28
const SEAM = 0.13

const latest = new WeakMap<object, ChartProps>()

/** The bar a column lies on. */
export const barAt = (x: number, columns: number, many: number) => Math.min(Math.max(Math.floor((x / columns) * many), 0), many - 1)

/** Each part's height in rows; one too thin to be seen is still a hairline. */
export function heightsOf(parts: readonly number[], most: number, rows: number): number[] {
  return parts.map(part => (part <= 0 || most <= 0 ? 0 : Math.max((part / most) * rows, 0.08)))
}

/** Where each bar's label starts, or null: the last is always there, and one that would run into the next is not. */
export function labelsAt(labels: readonly string[], columns: number): (number | null)[] {
  const wide = columns / Math.max(labels.length, 1)
  let free = columns

  return labels.reduceRight<(number | null)[]>((places, label, i) => {
    const left = Math.max(Math.min(i * wide, columns - label.length), 0)
    const isFree = label !== '' && left + label.length <= free
    free = isFree ? left - 1 : free

    return [isFree ? left : null, ...places]
  }, [])
}

/** Bars over time. The one under the pointer is told in words. */
export default function Chart(told: ChartProps, surface: ClientSurface<number | null>) {
  const { Box, Text } = surface.elements
  const isFirst = !latest.has(surface)
  latest.set(surface, told)

  if (isFirst) {
    surface.onPointer(event => {
      const now = latest.get(surface) ?? told
      const at = event.type === 'leave' ? null : barAt(event.fine?.x ?? event.x + 0.5, now.columns, now.bars.length)

      if (at !== (surface.state ?? null)) {
        surface.setState(at)
      }
    })
  }
  const { bars, columns, rows, colors } = told
  const at = surface.state ?? null
  const one = at === null ? undefined : bars[at]
  const most = Math.max(...bars.map(({ parts }) => parts.reduce((sum, part) => sum + part, 0)), 0)
  const wide = columns / Math.max(bars.length, 1)

  return (
    <Box flexDirection="column" width={columns} height={rows + 2.6}>
      <Box height={1.3} width={columns} justifyContent="space-between" gap={2}>
        <Text bold color={one === undefined ? SOFT : INK} wrap="truncate-end">{one === undefined ? told.rest : one.when}</Text>
        <Text color={INK}>{one?.text ?? ''}</Text>
      </Box>
      <Box height={rows} width={columns}>
        {bars.map(({ parts }, i) => {
          let foot = 0

          return heightsOf(parts, most, rows - SEAM * parts.length).map((height, k) => {
            const bottom = foot
            foot += height > 0 ? height + SEAM : 0

            return height === 0 ? null : (
              <Box
                position="absolute"
                left={i * wide}
                bottom={bottom}
                width={Math.max(wide - GAP, 0.2)}
                height={height}
                backgroundColor={at === null || at === i ? colors[k] ?? INK : `${colors[k] ?? INK}66`}
              />
            )
          })
        })}
      </Box>
      <Box height={0.08} width={columns} backgroundColor={LINE} />
      <Box height={1.1} width={columns}>
        {labelsAt(bars.map(({ label }) => label), columns).map((left, i) => left === null ? null : (
          <Box position="absolute" left={left}><Text color={SOFT}>{bars[i]?.label ?? ''}</Text></Box>
        ))}
      </Box>
    </Box>
  )
}
