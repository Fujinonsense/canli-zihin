import { atom, read, update } from 'claude-code'
import type { EngineInterface, RenderInput, RenderNode } from 'claude-code'

import type { Kind, Undone } from '../types'
import { COLORS } from './activity'
import type { Look } from './looking'
import { changeOf, measuresOf, openedBy, sourcesOf, takenBack, testsOf, textOf } from './results'
import type { Change, Measure, Side, Source, Test, Tests } from './results'
import { testsPicture } from './tests-picture'

/** A call as its own row or a folded group's list gives it. */
export type Call = { tool_use_id?: string; tool: string; input: unknown; isRunning: boolean; isErrored: boolean; isInterrupted: boolean; output?: unknown }

type Step =
  | { type: 'look'; look: Look }
  | { type: 'picture'; name: string; png: string; width: number; height: number }
  | { type: 'change'; change: Change }
  | { type: 'tests'; report: Tests }
  | { type: 'measures'; list: Measure[] }
  | { type: 'sources'; list: Source[] }

const opened = atom({ plugin: 'canli-zihin', key: 'opened' } as const, [])
const undone = atom({ plugin: 'canli-zihin', key: 'undone' } as const, {})
const whole = atom({ plugin: 'canli-zihin', key: 'whole' } as const, [])

const INK = '#f1effa'
const SOFT = '#aeadc6'
const FAINT = '#8587a6'
const TRACK = '#2b3150'
const RED = '#ff6b81'
/** A folded group shows this many cards at most, its last ones. */
const MOST_CARDS = 4
/** How many lines, bars and pages a card shows before the rest are asked for. */
const LINES = 14
const LINES_WHOLE = 120
const BARS = 8
const PAGES = 6
/** A card's drawing moves only right after its call has ended. */
const FRESH = 6000
/** One tree holds 2 MiB of pictures; the engine refuses a fuller one whole. */
const MOST_BYTES = 1_900_000
/** A change that starts later in its line than this is moved to stand after a few letters. */
const IN_SIGHT = 30
const LEAD = 12
const MOST_LETTERS = 300
/** Monospaced cells a card is wide, and a cell's shape, for fitting pictures. */
const CELLS = 92
const CELL = 7.17 / 16.2

/** What was found in a call's result. A reload starts all of these over. */
const found = new Map<string, Step | null>()
/**
 * The calls asked for since the mod loaded, in their order, and when the model went on after
 * each: what a call read is as it was at that time. Null while the model has not gone on.
 */
const asked = new Map<string, number | null>()
/** When a call's result was first drawn, for those seen as they happened. */
const shown = new Map<string, number>()
const reports: { id: string; report: Tests }[] = []

export function askedFor(id: string) {
  keep(asked, id, null, 400)
}

/** The model goes on to its next request: every call before it has ended. */
export function nextStep(now: number) {
  for (const [id, end] of asked) {
    if (end === null) {
      asked.set(id, now)
    }
  }
}

/**
 * A text as the engine draws it: it refuses a whole tree for one control character. Each such
 * sign gives way to a dot, so that every place in the text stays where it was.
 */
export const clean = (text: string) =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '·')
/** A PNG's first bytes: the engine refuses a tree whose picture is none. */
const isPng = (base64: unknown): base64 is string => typeof base64 === 'string' && base64.startsWith('iVBORw0KGgo')

const bytesOf = (base64: string) => Math.floor(base64.length * 0.75)
const fieldsOf = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
const columnsOf = (ratio: number, rows: number) => Math.min(CELLS, Math.max(2, Math.round((rows * ratio) / CELL)))
const nameOf = (path: string) => shortened(path.split(/[\\/]/).at(-1) ?? path)
/** A long name keeps its two ends, so that it leaves the title its room. */
export function shortened(name: string) {
  const letters = [...clean(name)]

  return letters.length <= 36 ? letters.join('') : `${letters.slice(0, 18).join('')}…${letters.slice(-14).join('')}`
}

export const tookText = (ms: number) => {
  const seconds = ms / 1000

  return seconds < 9.95 ? `${seconds.toFixed(1).replace('.', ',').replace(',0', '')} sn`
    : seconds < 59.5 ? `${Math.round(seconds)} sn`
    : `${Math.floor(Math.round(seconds) / 60)} dk ${Math.round(seconds) % 60} sn`
}

/**
 * The picture a Read showed the model: the record's own bytes, or the file's where the record is
 * no PNG. The file only while it is the one that was read: not written since the model went on.
 */
async function pictureOf($: EngineInterface, input: unknown, output: unknown, seenAt: number | null): Promise<Step | null> {
  const file = fieldsOf(fieldsOf(output).file)
  const path = String(fieldsOf(input).file_path ?? '')
  const size = fieldsOf(file.dimensions)
  const [width, height] = [Number(size.originalWidth), Number(size.originalHeight)]

  if (fieldsOf(output).type !== 'image' || !(width > 0) || !(height > 0)) {
    return null
  }
  if (file.type === 'image/png' && isPng(file.base64)) {
    return { type: 'picture', name: nameOf(path), png: file.base64, width, height }
  }
  if (seenAt === null || !/\.png$/i.test(path) || width > 4096 || height > 4096) {
    return null
  }
  try {
    const { size: length, mtimeMs } = await $.fs.stat(path)

    if (length === undefined || length > MOST_BYTES || mtimeMs === undefined || mtimeMs > seenAt) {
      return null
    }
    const { base64 } = await $.fs.read(path, { as: 'bytes' })

    return isPng(base64) ? { type: 'picture', name: nameOf(path), png: base64, width, height } : null
  } catch {
    return null
  }
}

async function stepOf($: EngineInterface, { tool_use_id: id = '', tool, input, output, isErrored, isInterrupted }: Call, seenAt: number | null): Promise<Step | null> {
  if (isInterrupted || output === undefined) {
    return null
  }
  if (tool === 'Bash' || tool === 'PowerShell') {
    // failing tests end the command in an error, and are what the person most wants to see
    const text = textOf(output)
    const report = testsOf(text)
    const list = report === null && !isErrored ? measuresOf(text, String(fieldsOf(input).command ?? '')) : null

    return report !== null ? { type: 'tests', report } : list !== null ? { type: 'measures', list } : null
  }
  if (isErrored) {
    return null
  }
  if (tool === 'Read') {
    return pictureOf($, input, output, seenAt)
  }
  const look = looks.get(id) ?? null
  const change = changeOf(tool, output)
  const list = sourcesOf(tool, output)

  return look !== null ? { type: 'look', look } : change !== null ? { type: 'change', change } : list !== null ? { type: 'sources', list } : null
}

/** Keeps the newest entries of a map that rows fill as they are drawn. */
function keep<T>(map: Map<string, T>, id: string, value: T, most: number) {
  map.delete(id)
  map.set(id, value)

  for (const oldest of map.keys()) {
    if (map.size <= most) {
      break
    }
    map.delete(oldest)
  }
}

/** The looks taken since the mod was loaded: their record in the chat holds words alone. */
const looks = new Map<string, Look>()

export function keepLook(id: string, look: Look) {
  keep(looks, id, look, 40)
}

/** The run before this one of mostly the same tests, both seen as they ran. */
export function runBefore(id: string, past: readonly { id: string; report: Tests }[]): Tests | null {
  const at = past.findIndex(one => one.id === id)
  const names = new Set(past[at]?.report.tests.map(({ name }) => name).filter(Boolean))

  for (const { report } of past.slice(0, Math.max(at, 0)).reverse()) {
    const shared = new Set(report.tests.map(({ name }) => name).filter(name => names.has(name))).size

    if (shared > 0 && shared >= names.size / 2) {
      return report
    }
  }

  return null
}

async function learn($: EngineInterface, call: Call, now: number) {
  const id = call.tool_use_id

  if (id === undefined) {
    return null
  }

  if (call.isRunning) {
    return null
  }
  if (!found.has(id)) {
    const end = asked.get(id)
    const step = await stepOf($, call, end === undefined ? null : end ?? now)
    keep(found, id, step, 400)

    if (end !== undefined && !shown.has(id)) {
      keep(shown, id, now, 400)
    }
    if (step?.type === 'tests' && end !== undefined && !reports.some(one => one.id === id)) {
      reports.push({ id, report: step.report })
      const order = [...asked.keys()]
      reports.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).splice(0, reports.length - 40)
    }
  }

  return found.get(id) ?? null
}

/** Changes being taken back right now: a second press waits for nothing and does nothing. */
const pressed = new Set<string>()

async function pressBack($: EngineInterface, id: string, change: Change) {
  if (pressed.has(id)) {
    return
  }
  pressed.add(id)

  try {
    await takeBack($, id, change)
  } finally {
    pressed.delete(id)
  }
}

/** Writes a change back out, if the file still is what the change left. */
async function takeBack($: EngineInterface, id: string, { path, undo }: Change) {
  // a second press finds the file already back, and must not say that nothing was done
  const tell = (how: Undone) => update($, undone, was => (was[id] === 'done' ? was : { ...was, [id]: how }))

  if (undo === null) {
    return
  }
  try {
    const { version } = await $.fs.stat(path)
    // Whether reading as text keeps the mark at a file's start is the engine's to decide, so the bytes tell.
    const isMarked = (await $.fs.read(path, { as: 'bytes', length: 3 })).base64 === '77u/'
    const text = (await $.fs.read(path)).replace(/^\uFEFF/, '')
    const before = takenBack(isMarked ? `\uFEFF${text}` : text, undo)

    if (before === null || version === undefined || !(await $.fs.write(path, before, { ifVersion: version })).isSet) {
      return await tell('late')
    }
    await tell('done')
  } catch {
    return await tell('failed')
  }
  // The model must not go on as if its change still stood.
  await $.session.append({
    message: { type: 'user', content: [{ type: 'text', text: `The person pressed "Geri al" on your change to ${path}: those lines are back to what they were before it. Read the file again before you edit it.` }] },
  }).catch(() => undefined)
}

const UNDONE: Record<Undone, string> = {
  done: 'Geri alındı',
  late: 'Dosya bu arada değişmiş, dokunmadım',
  failed: 'Dosyaya yazılamadı',
}

/** A line whose change starts beyond the column's edge, cut so that the change shows. */
export function inSight(side: Side): Side {
  const cut = (side?.mark?.[0] ?? 0) - LEAD

  return side === null || side.mark === null || side.mark[0] < IN_SIGHT ? side
    : { ...side, text: `…${side.text.slice(cut)}`, mark: [LEAD + 1, side.mark[1] - cut + 1] }
}

/** The cards of these calls, or null when none has anything to show. */
export async function cardsOf($: EngineInterface, e: RenderInput & { surface: 'desktop' }, calls: readonly Call[]): Promise<RenderNode | null> {
  const { Box, Button, Image, Link, Svg, Text } = $.ui.resolve(e)
  const now = await $.clock.now()
  const steps: { id: string; step: Step }[] = []

  for (const call of calls) {
    const step = await learn($, call, now)

    if (step !== null && call.tool_use_id !== undefined) {
      steps.push({ id: call.tool_use_id, step })
    }
  }
  const known = await read($, opened)
  const fresh = [...new Set(calls.map(call => (call.isRunning || call.isErrored || call.isInterrupted ? null : openedBy(call.tool, call.input, call.output))).filter(page => page !== null))].filter(page => !known.includes(page))

  if (fresh.length > 0) {
    // a drawing writes nothing itself: the search's card lights up right after
    $.clock.after(1, () => {
      update($, opened, was => [...new Set([...was, ...fresh])]).catch(() => undefined)
    })
  }
  if (steps.length === 0) {
    return null
  }
  const taken = await read($, undone)
  const wide = await read($, whole)
  let room = MOST_BYTES

  const card = (id: string, kind: Kind, title: string, side: RenderNode | string, body: RenderNode, width?: true) => (
    <Box key={`adim-${id}`} flexDirection="row" gap={1.4} width="100%">
      <Box width={0.5} flexShrink={0} backgroundColor={COLORS[kind]} />
      <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0.55} minWidth={0} paddingY={0.35} width={width && '100%'}>
        <Box justifyContent="space-between" alignItems="center" gap="md">
          <Text color={INK} weight="semibold">{title}</Text>
          {typeof side === 'string' ? <Text color={SOFT} tabular>{side}</Text> : side}
        </Box>
        {body}
      </Box>
    </Box>
  )
  const noRoom = <Text color={SOFT} size="footnote">Resim buraya sığmadı, üstteki satırı açınca görünür</Text>
  const picture = (png: string, columns: number, rows: number, alt: string) => <Image source={{ png }} columns={columns} rows={rows} alt={alt} />

  const draw = ({ id, step }: { id: string; step: Step }): RenderNode => {
    if (step.type === 'look') {
      const { whole: all, near, file } = step.look
      const weight = bytesOf(all.png) + bytesOf(near.png)

      if (weight > room) {
        return card(id, 'read', 'Görüntüye baktı', nameOf(file), noRoom)
      }
      room -= weight
      const shape = [all.width / all.height, near.width / near.height] as const
      const rows = Math.max(2, Math.floor(Math.min(((CELLS - 2) * CELL) / (shape[0] + shape[1]), 20)))

      return card(id, 'read', 'Görüntüye baktı', nameOf(file), (
        <Box mono gap={2} flexWrap="wrap">
          {picture(all.png, columnsOf(shape[0], rows), rows, `${nameOf(file)}, bakılan yer çerçeveli`)}
          {picture(near.png, columnsOf(shape[1], rows), rows, 'Bakılan yerin büyütülmüş hâli')}
        </Box>
      ))
    }
    if (step.type === 'picture') {
      if (bytesOf(step.png) > room) {
        return card(id, 'read', 'Görüntüye baktı', step.name, noRoom)
      }
      room -= bytesOf(step.png)
      const ratio = step.width / step.height
      const rows = Math.max(2, Math.floor(Math.min((CELLS * CELL) / ratio, 18)))

      return card(id, 'read', 'Görüntüye baktı', step.name, (
        <Box mono>{picture(step.png, columnsOf(ratio, rows), rows, step.name)}</Box>
      ))
    }
    if (step.type === 'tests') {
      const { tests, passed, failed, seconds, isBroken } = step.report
      const count = passed + failed
      const down = tests.filter(test => !test.isOk)
      const before = runBefore(id, reports)
      const names = (list: readonly Test[]) => list.map(({ name }) => clean(name)).filter(Boolean)
      const here = new Set(tests.map(({ name }) => name).filter(Boolean))
      const wasDown = before === null ? [] : before.tests.filter(({ name, isOk }) => !isOk && here.has(name))
      const isFresh = now - (shown.get(id) ?? -FRESH) < FRESH
      const isDown = isBroken || calls.some(call => call.tool_use_id === id && call.isErrored)
      const { source, isTimed, longest } = testsPicture(step.report, wasDown.length > 0 ? before : null, isFresh)
      const title = failed > 0 ? `${count} testi çalıştırdı, ${failed} tanesi düştü`
        : isDown ? `${count} test geçti ama çalıştırma hatayla bitti` : `${count} testi çalıştırdı, hepsi geçti`

      return card(id, 'run', title, seconds === null ? '' : tookText(seconds * 1000), (
        <Box flexDirection="column" gap={0.4}>
          <Svg source={source} alt={title} />
          {isTimed && <Text color={SOFT} size="footnote">{`Çubuklar testlerin süresi, en uzunu ${longest < 1000 ? `${Math.ceil(longest)} ms` : tookText(longest)}`}</Text>}
          {names(down).slice(0, 5).map(name => <Text color={RED} wrap="truncate">{name}</Text>)}
          {names(down).length > 5 && <Text color={SOFT}>{`${names(down).length - 5} düşen test daha`}</Text>}
          {wasDown.length > 0 && <Text color={SOFT} size="footnote">{`Alt sıra bir önceki deneme: ${wasDown.length} test düşmüştü`}</Text>}
        </Box>
      ), true)
    }
    if (step.type === 'measures') {
      const rows = step.list.slice(0, wide.includes(id) ? 40 : BARS)
      const top = Math.max(...step.list.map(({ value }) => value), 1)

      return card(id, 'run', 'Ölçtü', more(id, step.list.length - rows.length, 'satır', ''), (
        <Box flexDirection="column" gap={0.35} width="100%">
          {rows.map(({ label, value, text }) => (
            <Box width="100%" gap="md" alignItems="center">
              <Box width="38%" flexShrink={0}><Text color={INK} wrap="truncate-start">{clean(label)}</Text></Box>
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Box width={`${Math.max(1, Math.round((value / top) * 100))}%`} height={0.6} backgroundColor={COLORS.run} />
              </Box>
              <Box width={9} flexShrink={0} justifyContent="flex-end"><Text color={SOFT} tabular>{text}</Text></Box>
            </Box>
          ))}
        </Box>
      ), true)
    }
    if (step.type === 'sources') {
      const isLit = ({ url }: Source) => known.includes(openedBy('WebFetch', { url }) ?? '') || fresh.includes(openedBy('WebFetch', { url }) ?? '')
      const lit = step.list.filter(isLit).length
      const most = wide.includes(id) ? 40 : PAGES
      // those read stay in sight, in the search's own order
      const chosen = new Set([...step.list.filter(isLit), ...step.list.filter(source => !isLit(source))].slice(0, most))
      const pages = step.list.filter(source => chosen.has(source))

      return card(id, 'web', 'Araştırdı', more(id, step.list.length - pages.length, 'kaynak', lit === 0 ? `${step.list.length} kaynak` : `${step.list.length} kaynak, okunan ${lit}`), (
        <Box flexDirection="column" gap={0.3} width="100%">
          {pages.map(source => (
            <Box width="100%" gap="sm" alignItems="center">
              <Box width={0.9} height={0.45} flexShrink={0} backgroundColor={isLit(source) ? COLORS.web : TRACK} />
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text color={isLit(source) ? INK : FAINT} wrap="truncate"><Link href={source.url} label={clean(source.title).trim() || source.site} /></Text>
              </Box>
              <Text color={isLit(source) ? SOFT : FAINT}>{source.site}</Text>
            </Box>
          ))}
        </Box>
      ), true)
    }
    const { change } = step
    const how = taken[id]
    const lines = change.rows.slice(0, wide.includes(id) ? LINES_WHOLE : LINES)
    const isText = /\.(?:md|markdown|txt)$/i.test(change.name)
    const count = [change.added > 0 && `+${change.added}`, change.removed > 0 && `−${change.removed}`].filter(Boolean).join(' ')

    return card(id, 'write', change.isNew ? 'Yeni dosya yazdı' : isText ? 'Metni değiştirdi' : 'Kodu değiştirdi', (
      <Box gap="sm" alignItems="center">
        {more(id, change.rows.length - lines.length, 'satır', `${shortened(change.name)} ${count}`)}
        {how !== undefined && <Text color={how === 'done' ? COLORS.write : RED}>{UNDONE[how]}</Text>}
        {how === undefined && change.undo !== null && <Button key={`geri-${id}`} label="Geri al" onPress={() => pressBack($, id, change)} />}
      </Box>
    ), (
      <Box mono flexDirection="column" width="100%" backgroundColor="#141829" paddingY={0.4}>
        {lines.map(row => (row === 'gap' ? (
          <Box width="100%" paddingX={1}><Text color={FAINT}>…</Text></Box>
        ) : (
          <Box width="100%">
            {!change.isNew && cell(row.left, RED, '50%')}
            {cell(row.right, COLORS.write, change.isNew ? '100%' : '50%')}
          </Box>
        )))}
      </Box>
    ), true)
  }

  /** The words at a card's right end, with a button for what it leaves out. */
  const more = (id: string, rest: number, what: string, words: string) => (
    <Box gap="sm" alignItems="center">
      {words !== '' && <Text color={SOFT} tabular>{words}</Text>}
      {rest > 0 && <Button key={`hepsi-${id}`} plain dimColor label={`${rest} ${what} daha`} onPress={() => update($, whole, was => [...was, id].slice(-100))} />}
    </Box>
  )

  const cell = (line: Side, color: string, width: string) => {
    // a column shows far fewer letters, and the engine draws only so many in one tree
    const seen = inSight(line)
    const side = seen && { ...seen, text: clean(seen.text.slice(0, MOST_LETTERS)) }
    const [from, to] = (side?.mark ?? [0, 0]).map(at => Math.min(at, MOST_LETTERS)) as [number, number]

    return (
      <Box width={width} flexShrink={0} paddingX={1} backgroundColor={side?.isChanged ? `${color}1f` : undefined}>
        <Text color={side?.isChanged ? INK : FAINT} wrap="truncate">
          {side === null || side.text === '' ? ' ' : to === 0 ? side.text : side.text.slice(0, from)}
          {side !== null && to > 0 && <Text backgroundColor={`${color}55`}>{side.text.slice(from, to)}</Text>}
          {side !== null && to > 0 && side.text.slice(to)}
        </Text>
      </Box>
    )
  }

  const hidden = steps.length - MOST_CARDS
  // the last one first, so that it has the room for its picture
  const drawn = steps.slice(-MOST_CARDS).reverse().map(draw).reverse()

  return (
    <Box flexDirection="column" gap={0.8} width="100%" paddingY={0.4}>
      {hidden > 0 && <Text color={SOFT} size="footnote">{`${hidden} adımın kartı daha var, üstteki satırı açınca görünür`}</Text>}
      {drawn}
    </Box>
  )
}
