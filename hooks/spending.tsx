import type { Elements } from 'claude-code'

import type { Span, Spent, Use } from '../types'
import type { ChartProps } from './chart'
import { freshOf, sizeOf, SPANS, tokensText, totalOf } from './tokens'

/** The panel of what was spent, by its id. */
export const SPENDING = 'tokenlar'

const TRACK = '#232a52'
const FULL = '#ff6b7d'
const NEAR = '#ffc061'
const CALM = '#5fdca4'

/** The kinds of token as a person tells them apart. Their colours hold for the colour-blind too. */
const KINDS = [
  { name: 'Yazdığı', note: 'Cevaplar ve düşünme', color: '#d9822b', of: (use: Use) => use[1] },
  { name: 'Yeni okuduğu', note: 'Mesajların, dosyalar, komut çıktıları', color: '#8f6ff0', of: (use: Use) => use[0] + use[3] },
  { name: 'Önbellekten', note: 'Her adımda yeniden gönderilen talimatlar, araç listesi ve o anki sohbet', color: '#1f9ab8', of: (use: Use) => use[2] },
] as const

const shareText = (part: number, whole: number) => {
  const share = whole === 0 ? 0 : (part / whole) * 100

  return share > 0 && share < 1 ? '%1 altı' : `%${Math.round(share)}`
}

/** The chart of a span, with the cache or without. */
export function chartOf({ bars }: Spent['spans'][Span], isFresh: boolean, columns: number): ChartProps {
  const kinds = isFresh ? KINDS.slice(0, 2) : KINDS
  const sum = (use: Use) => (isFresh ? freshOf(use) : sizeOf(use))
  const most = bars.reduce((top, bar) => (sum(bar.use) > sum(top.use) ? bar : top), bars[0] ?? { label: '', when: '', use: [0, 0, 0, 0] })

  return {
    columns, rows: 9,
    bars: bars.map(({ label, when, use }) => ({ label, when, parts: kinds.map(({ of }) => of(use)), text: tokensText(sum(use)) })),
    colors: kinds.map(({ color }) => color),
    rest: sum(most.use) === 0 ? 'Bu aralıkta token harcanmadı' : `En yoğunu ${most.when}: ${tokensText(sum(most.use))}`,
  }
}

type Told = {
  spent: Spent | null
  span: Span
  isFresh: boolean
  columns: number
  choose: (span: Span) => void
  turn: (isFresh: boolean) => void
}

export function spendingPanel({ Box, Button, Client, Text }: Pick<Elements['desktop'], 'Box' | 'Button' | 'Client' | 'Text'>, told: Told) {
  const { spent, span, isFresh, columns } = told

  if (spent === null) {
    return (
      <Box flexDirection="column" gap={0.5}>
        <Text weight="semibold">Tokenlar sayılıyor</Text>
        <Text dimColor>Sohbet kayıtların okunuyor. Son 24 saat birkaç saniye içinde burada olur.</Text>
      </Box>
    )
  }
  const { bars, models, isWhole } = spent.spans[span]
  const all = totalOf(bars)
  const shown = isFresh ? freshOf(all) : sizeOf(all)
  const name = SPANS.find(({ id }) => id === span)?.name ?? ''
  const chart = chartOf(spent.spans[span], isFresh, columns)
  const weigh = (use: Use) => (isFresh ? freshOf(use) : sizeOf(use))
  const heaviest = Math.max(...models.map(({ use }) => weigh(use)), 1)

  return (
    <Box flexDirection="column" gap={1.2} width={columns}>
      <Box gap={0.8}>
        {SPANS.map(one => (
          <Button key={`aralik-${one.id}`} label={one.name} variant={one.id === span ? 'primary' : 'secondary'} onPress={() => told.choose(one.id)} />
        ))}
      </Box>
      <Box flexDirection="column">
        <Text size="title" weight="semibold">{`${tokensText(shown)} token`}</Text>
        <Text dimColor>{`Son ${name}, bu bilgisayardaki bütün sohbetler ve ajanları`}</Text>
        {!isWhole && <Text color={NEAR}>Geçmiş hâlâ sayılıyor, bu sayı büyüyecek.</Text>}
      </Box>
      <Client key="tokenlar-grafik" module="./chart.tsx" width={columns} height={chart.rows + 2.6} props={chart} />
      <Box flexDirection="column" gap={0.5}>
        {KINDS.map(({ name: kind, note, color, of }, i) => {
          const isLeft = isFresh && i === 2

          return (
            <Box gap={1} alignItems="center">
              <Box width={1.2} height={0.6} flexShrink={0} backgroundColor={isLeft ? TRACK : color} />
              <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
                <Text dimColor={isLeft}>{kind}</Text>
                <Text size="footnote" dimColor>{note}</Text>
              </Box>
              <Text weight="semibold" dimColor={isLeft}>{tokensText(of(all))}</Text>
              <Box width={6} flexShrink={0} justifyContent="flex-end"><Text dimColor>{isLeft ? '' : shareText(of(all), shown)}</Text></Box>
            </Box>
          )
        })}
      </Box>
      <Box>
        <Button key="onbellek" label={isFresh ? 'Önbellekle göster' : 'Önbelleksiz göster'} variant="secondary" onPress={() => told.turn(!isFresh)} />
      </Box>
      {models.length > 0 && (
        <Box flexDirection="column" gap={0.6}>
          <Text weight="semibold">Modeller</Text>
          {models.map(({ name: model, use }) => (
            <Box flexDirection="column" gap={0.2}>
              <Box justifyContent="space-between" gap={2}>
                <Text>{model}</Text>
                <Text>{tokensText(weigh(use))}</Text>
              </Box>
              <Box width="100%" height={0.3} backgroundColor={TRACK}>
                <Box width={`${Math.round((weigh(use) / heaviest) * 100)}%`} height={0.3} backgroundColor="#aeadc6" />
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {spent.limits.length > 0 && (
        <Box flexDirection="column" gap={0.6}>
          <Text weight="semibold">Plan limitleri</Text>
          {spent.limits.map(({ name: limit, percent, left }) => (
            <Box flexDirection="column" gap={0.2}>
              <Box justifyContent="space-between" gap={2}>
                <Text>{`${limit}: %${percent} dolu`}</Text>
                <Text dimColor>{left}</Text>
              </Box>
              <Box width="100%" height={0.3} backgroundColor={TRACK}>
                <Box width={`${Math.min(percent, 100)}%`} height={0.3} backgroundColor={percent >= 90 ? FULL : percent >= 70 ? NEAR : CALM} />
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  )
}
