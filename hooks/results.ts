/** What a tool's stored result holds, as the cards show it. Nothing here draws or reads a file. */

export type Test = { name: string; isOk: boolean; ms: number | null }
/**
 * `passed` and `failed` are the runner's own totals; `tests` holds one for each, up to a limit.
 * `isBroken`: something failed that is no test, such as a file that did not compile.
 */
export type Tests = { tests: Test[]; passed: number; failed: number; seconds: number | null; isBroken: boolean }
export type Measure = { label: string; value: number; text: string }
export type Source = { title: string; url: string; site: string }
/** A line of the two columns: null where that side has no line, and `mark` is the part that changed. */
export type Side = { text: string; mark: readonly [number, number] | null; isChanged: boolean } | null
export type Row = { left: Side; right: Side } | 'gap'
export type Change = { path: string; name: string; isNew: boolean; rows: Row[]; added: number; removed: number; undo: Undo | null }
/** A stretch of a patch: where it starts in the new file, and its lines, each with its sign. */
export type Hunk = { start: number; lines: string[] }
/** What it takes to take an edit back: its patch, its own words, and the file's two texts where the record kept them. */
export type Undo = { hunks: Hunk[]; oldString: string; newString: string; isAll: boolean; whole: { before: string; after: string } | null }

type Fields = Record<string, unknown>

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const stringOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** A longer result is not read at all: what is left out could be the one test that was down. */
const MOST = 400_000
/** A longer line is data, not a line of a report; reading it with patterns would also take seconds. */
const LONGEST_LINE = 400

/** The text of a result: a command's two streams, a tool's text blocks, or the error the model read. Empty where only a part was kept. */
export function textOf(output: unknown): string {
  const whole = typeof output === 'string' ? output
    : Array.isArray(output) ? output.map(textOf).join('\n')
    : !isFields(output) ? ''
    : output.persistedOutputPath !== undefined || output.unsavedOutputNote !== undefined ? ''
    : 'stdout' in output ? [output.stdout, output.stderr].map(stringOf).filter(Boolean).join('\n')
    : 'text' in output ? stringOf(output.text)
    : 'content' in output ? textOf(output.content)
    : ''
  const text = whole.length > MOST ? '' : whole

  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[\d;]*[A-Za-z]/g, '').replace(/\r\n?/g, '\n')
}

const msOf = (value: string | undefined, unit: string | undefined) =>
  value === undefined ? null : Number(value) * (unit === 's' ? 1000 : unit === 'm' ? 60_000 : 1)

/** What a runner's own closing lines say. A run without them is no report: a ✓ alone may be anything. */
type Totals = { passed: number; failed: number; seconds: number | null; isBroken: boolean }
type Runner = { totals: (lines: readonly string[]) => Totals | null; test: (line: string) => Test | null }

const countIn = (text: string, word: string) => Number(new RegExp(`(\\d+) ${word}\\b`).exec(text)?.[1] ?? 0)
const matches = (lines: readonly string[], pattern: RegExp) => lines.map(line => pattern.exec(line)).filter(found => found !== null)
const sum = (found: readonly RegExpExecArray[], group = 1) => found.reduce((all, one) => all + Number(one[group] ?? 0), 0)
const secondsIn = (lines: readonly string[], pattern: RegExp) => {
  const found = matches(lines, pattern)

  return found.length === 0 ? null : found.reduce((all, [, took, unit]) => all + (msOf(took, unit) ?? 0) / 1000, 0)
}

const named = (pattern: RegExp, read: (found: RegExpExecArray) => Test) => (line: string) => {
  const found = pattern.exec(line)

  return found === null ? null : read(found)
}
/** jest, vitest, mocha and node mark a test with a sign; the lines that sum up a file are left out. */
const signed = named(/^\s*([✓✔√✕✗✖×]) (.+?)(?:\s+\(?([\d.]+) ?(ms|s)\)?)?$/, ([, sign = '', name = '', took, unit]) =>
  ({ name, isOk: '✓✔√'.includes(sign), ms: msOf(took, unit) }))
const FILE_LINE = /\(\d+ tests?\b/

const RUNNERS: readonly Runner[] = [
  { // bun
    totals: lines => {
      const [passed, failed, errors] = [matches(lines, /^\s*(\d+) pass$/), matches(lines, /^\s*(\d+) fail$/), matches(lines, /^\s*([1-9]\d*) errors?$/)]

      return passed.length === 0 || failed.length === 0 ? null
        : { passed: sum(passed), failed: sum(failed), seconds: secondsIn(lines, /^Ran \d+ tests? across .*\[([\d.]+)(ms|s)\]$/), isBroken: errors.length > 0 }
    },
    test: named(/^\((pass|fail)\) (.+?)(?: \[([\d.]+)(ms|s)\])?$/, ([, end, name = '', took, unit]) => ({ name, isOk: end === 'pass', ms: msOf(took, unit) })),
  },
  { // jest
    totals: lines => {
      const found = matches(lines, /^Tests:\s+(?:\d+ [a-z]+, )*\d+ total$/)

      return found.length === 0 ? null : {
        passed: found.reduce((all, [line]) => all + countIn(line, 'passed'), 0),
        failed: found.reduce((all, [line]) => all + countIn(line, 'failed'), 0),
        seconds: secondsIn(lines, /^Time:\s+([\d.]+) (ms|s|m)\b/),
        isBroken: lines.some(line => /^Test Suites: [1-9]\d* failed/.test(line)),
      }
    },
    test: signed,
  },
  { // vitest
    totals: lines => {
      const found = matches(lines, /^\s*Tests\s+(?:\d+ [a-z ]+ \| )*\d+ [a-z ]+ \(\d+\)$/)

      return found.length === 0 ? null : {
        passed: found.reduce((all, [line]) => all + countIn(line, 'passed'), 0),
        failed: found.reduce((all, [line]) => all + countIn(line, 'failed'), 0),
        seconds: secondsIn(lines, /^\s*Duration\s+([\d.]+)(ms|s|m)\b/),
        isBroken: lines.some(line => /^\s*Test Files\s+[1-9]\d* failed|^\s*Errors\s+[1-9]\d* errors?$/.test(line)),
      }
    },
    test: signed,
  },
  { // mocha
    totals: lines => {
      const passed = matches(lines, /^\s+(\d+) passing \([\d.]+(?:ms|s|m)\)$/)

      return passed.length === 0 ? null
        : { passed: sum(passed), failed: sum(matches(lines, /^\s+(\d+) failing$/)), seconds: secondsIn(lines, /^\s+\d+ passing \(([\d.]+)(ms|s|m)\)$/), isBroken: false }
    },
    test: signed,
  },
  { // node --test
    totals: lines => {
      const of = (word: string) => matches(lines, new RegExp(`^[ℹ#] ${word} ([\\d.]+)$`))

      return of('tests').length === 0 || of('pass').length === 0 || of('fail').length === 0 ? null
        : { passed: sum(of('pass')), failed: sum(of('fail')) + sum(of('cancelled')), seconds: sum(of('duration_ms')) / 1000, isBroken: false }
    },
    test: signed,
  },
  { // pytest
    totals: lines => {
      const found = matches(lines, /^(?:=+ )?\d+ (?:passed|failed|errors?|skipped|deselected|xfailed|xpassed|warnings?)(?:, \d+ [a-z]+)* in ([\d.]+)(s)\b/)

      return found.length === 0 ? null : {
        passed: found.reduce((all, [line]) => all + countIn(line, 'passed'), 0),
        failed: found.reduce((all, [line]) => all + countIn(line, 'failed'), 0),
        seconds: sum(found),
        isBroken: found.some(([line]) => countIn(line, 'errors?') > 0),
      }
    },
    test: named(/^(\S+::\S.*?) (PASSED|FAILED)\b/, ([, name = '', end]) => ({ name, isOk: end === 'PASSED', ms: null })),
  },
  { // cargo, one closing line for each crate
    totals: lines => {
      const found = matches(lines, /^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;/)

      return found.length === 0 ? null : { passed: sum(found), failed: sum(found, 2), seconds: secondsIn(lines, /^test result: .*; finished in ([\d.]+)(s)$/), isBroken: lines.some(line => /^error(?:\[\w+\])?: /.test(line)) }
    },
    test: named(/^test (.+?) \.\.\. (ok|FAILED)$/, ([, name = '', end]) => ({ name, isOk: end === 'ok', ms: null })),
  },
  { // go -v names its tests and counts none; without -v it names only those that were down
    totals: lines => {
      const packages = matches(lines, /^(?:ok|FAIL)\s+\S+\s+(?:([\d.]+)s|\(cached\)|\[.*\])/)
      const [passed, failed] = [matches(lines, /^\s*--- PASS: \S/), matches(lines, /^\s*--- FAIL: \S/)]

      return packages.length === 0 || !lines.some(line => /^\s*(?:--- PASS: |=== RUN )/.test(line)) ? null
        : { passed: passed.length, failed: failed.length, seconds: sum(packages), isBroken: failed.length === 0 && lines.some(line => /^FAIL\b/.test(line)) }
    },
    test: named(/^\s*--- (PASS|FAIL): (\S+) \(([\d.]+)s\)$/, ([, end, name = '', took]) => ({ name, isOk: end === 'PASS', ms: msOf(took, 's') })),
  },
  { // unittest
    totals: lines => {
      const ran = matches(lines, /^Ran (\d+) tests? in ([\d.]+)s$/)
      const ends = matches(lines, /^(?:OK|FAILED)(?: \((.*)\))?$/)
      const of = (word: string) => sum(ends.flatMap(([line]) => matches([line], new RegExp(`(?:\\(|, )${word}=(\\d+)`))))
      const failed = of('failures') + of('errors') + of('unexpected successes')

      return ran.length === 0 || ran.length !== ends.length ? null : { passed: Math.max(0, sum(ran) - failed - of('skipped')), failed, seconds: sum(ran, 2), isBroken: false }
    },
    test: named(/^(\w+ \([\w.]+\)).* \.\.\. (ok|FAIL|ERROR)$/, ([, name = '', end]) => ({ name, isOk: end === 'ok', ms: null })),
  },
]

/** The closing words of runners that are not read here, where a test of theirs was down. */
const OTHERS_DOWN = /^\s+[1-9]\d* failed$|^FAILED \| |^Failed!\s+- |^Tests: .*(?:Failures|Errors): [1-9]|^\d+ examples?, [1-9]\d* failures?/

const unnamed = (count: number, isOk: boolean) => Array.from({ length: Math.max(0, Math.min(count, 5000)) }, (): Test => ({ name: '', isOk, ms: null }))

/** The tests a command ran, or null when its output is no test report. The runner's own totals are the truth. */
export function testsOf(text: string): Tests | null {
  const lines = text.split('\n').map(line => line.trimEnd()).filter(line => line !== '' && line.length <= LONGEST_LINE)
  const runs = RUNNERS.flatMap(runner => {
    const totals = runner.totals(lines)

    return totals === null ? [] : [{ totals, runner }]
  })

  if (runs.length === 0) {
    return null
  }
  const total = (of: (totals: Totals) => number) => runs.reduce((all, { totals }) => all + of(totals), 0)
  const [passed, failed] = [total(one => one.passed), total(one => one.failed)]
  // node tells its failures twice, the second time under a heading of their own
  const again = lines.findIndex(line => /^✖ failing tests:$/.test(line))
  const [only] = runs.length === 1 ? runs : []
  const read = only === undefined ? [] : lines.slice(0, again < 0 ? undefined : again)
    .map(line => (FILE_LINE.test(line) && only.runner.test === signed ? null : only.runner.test(line))).filter(test => test !== null)
  // Names that do not fit the totals are of something else, such as whole suites.
  const [good, bad] = [read.filter(test => test.isOk).length, read.filter(test => !test.isOk).length]
  const fits = read.filter(({ isOk }) => (isOk ? good <= passed : bad <= failed))
  const tests = [...unnamed(good <= passed ? passed - good : passed, true), ...fits, ...unnamed(bad <= failed ? failed - bad : failed, false)]
  const timed = runs.map(({ totals }) => totals.seconds).filter(seconds => seconds !== null)

  return tests.length === 0 ? null : {
    tests, passed, failed,
    seconds: timed.length === 0 ? null : timed.reduce((all, one) => all + one, 0),
    isBroken: runs.some(({ totals }) => totals.isBroken) || lines.some(line => OTHERS_DOWN.test(line)),
  }
}

const UNITS: Record<string, readonly [family: string, size: number]> = {
  b: ['size', 1], bytes: ['size', 1], bayt: ['size', 1],
  k: ['size', 1024], kb: ['size', 1024], kib: ['size', 1024],
  m: ['size', 1024 ** 2], mb: ['size', 1024 ** 2], mib: ['size', 1024 ** 2],
  g: ['size', 1024 ** 3], gb: ['size', 1024 ** 3], gib: ['size', 1024 ** 3],
  t: ['size', 1024 ** 4], tb: ['size', 1024 ** 4],
  ms: ['time', 1], s: ['time', 1000], sn: ['time', 1000], '%': ['share', 1],
}
const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)`
const UNIT = String.raw`(bytes|bayt|[KMGT]i?B?|B|ms|sn|s|%)`
const FIRST = new RegExp(String.raw`^\s*${NUMBER} ?${UNIT}?\s+(\S.*)$`, 'i')
const LAST = new RegExp(String.raw`(?<![\d.,])${NUMBER} ?${UNIT}$`, 'i')
const APART = /[:=|]\s*$|\s{2}$|\t$/
/** Commands whose bare numbers are measures (a `wc` that reads a pipe gives one number and no name). From any other, they may as well be ids or line numbers. */
const COUNTS = /(?:^|[;&(\n])\s*(?:wc|du)\s|\buniq\s+-\w*c|\s--stat\b/
const STAT = /^\s*(\S.*?)\s+\|\s+(\d+) [+-]+$/
const TOTAL = /^(?:total|toplam)$/i
/** A name that holds more numbers, columns or code: the line is a row of some table, not one measure. */
const NO_NAME = /\s{2,}|[|{}'"]|(?:^|[\s(])-?\d+(?:[.:]\d+)?(?=[\s,;)%]|$)|.{61}/

/** A list of like things measured (`wc -l`, `du`, `uniq -c`, `git diff --stat`, times), or null. */
export function measuresOf(text: string, command: string): Measure[] | null {
  const lines = text.split('\n').map(line => line.trimEnd()).filter(line => line !== '')

  if (lines.length < 3 || lines.length > 200 || lines.some(line => line.length > LONGEST_LINE)) {
    return null
  }
  const take = (label = '', digits = '', unit = '') => ({ label: label.trim(), number: Number(digits.replaceAll(',', '')), digits, unit })
  const lists = [
    lines.flatMap(line => { const found = STAT.exec(line); return found ? [take(found[1], found[2])] : [] }),
    lines.flatMap(line => { const found = FIRST.exec(line); return found ? [take(found[3], found[1], found[2])] : [] }),
    lines.flatMap(line => {
      const found = LAST.exec(line)
      const label = line.slice(0, found?.index)

      return found && APART.test(label) && label.trim().length > 1 ? [take(label.trim().replace(/\s*[:=|]$/, ''), found[1], found[2])] : []
    }),
  ]
  const list = lists.find(found => found.length >= 3 && found.length >= lines.length * 0.7)?.filter(({ label }) => !TOTAL.test(label))

  if (list === undefined || list.length < 3 || list.filter(({ label }) => NO_NAME.test(label)).length > list.length * 0.2) {
    return null
  }
  const families = new Set(list.map(({ unit }) => UNITS[unit.toLowerCase()]?.[0] ?? ''))
  const isBare = list.some(({ unit }) => unit === '') && !COUNTS.test(command)
  const isCount = list.every(({ number }, i) => i === 0 || number === (list[i - 1]?.number ?? 0) + 1)
  const measures = list.map(({ label, number, digits, unit }) => ({
    label, value: number * (UNITS[unit.toLowerCase()]?.[1] ?? 1), text: unit === '' ? digits : `${digits}${unit.length > 1 ? ' ' : ''}${unit}`,
  }))

  // Lines numbered one by one are a listing, and equal ones have nothing to compare.
  return families.size > 1 || isBare || isCount || new Set(measures.map(({ value }) => value)).size < 2 ? null : measures.sort((a, b) => b.value - a.value)
}

/** The address two spellings of one page share, or null when it is no web page. */
export function pageOf(url: unknown): string | null {
  const found = /^(?:https?:\/\/)?(?:www\.)?([\w-]+(?:\.[\w-]+)+(?::\d+)?)(\/[^\s#?]*)?(\?[^\s#]*)?/i.exec(stringOf(url).trim())

  return found === null ? null : `${(found[1] ?? '').toLowerCase()}${(found[2] ?? '').replace(/\/+$/, '')}${found[3] ?? ''}`
}

function* linksIn(value: unknown, depth = 0): Generator<{ title: string; url: string }> {
  if (depth > 8) {
    return
  }
  if (Array.isArray(value)) {
    for (const one of value) {
      yield* linksIn(one, depth + 1)
    }
  } else if (isFields(value)) {
    if (/^https?:/.test(stringOf(value.url)) && stringOf(value.title) !== '') {
      yield { title: stringOf(value.title), url: stringOf(value.url) }
    } else {
      yield* linksIn(Object.values(value), depth + 1)
    }
  }
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The pages a search found, in its order, or null when the call was no web search. */
export function sourcesOf(tool: string, output: unknown): Source[] | null {
  if (tool !== 'WebSearch' && !/^mcp__.*(?:web|firecrawl|exa|tavily|brave).*search|^mcp__.*search_web/i.test(tool)) {
    return null
  }
  const text = textOf(output)
  const links = tool === 'WebSearch' ? [...linksIn(output)] : [...linksIn(parsed(text))]
  const written = links.length > 0 ? links : [...text.matchAll(/\[([^\]\n]{3,200})\]\((https?:[^\s)]{1,2040})\)/g)].map(([, title = '', url = '']) => ({ title, url }))
  const pages = new Map<string, Source>()

  for (const { title, url } of written) {
    const page = pageOf(url)

    // the engine draws no link longer than 2,048 characters
    if (page !== null && !pages.has(page) && pages.size < 60 && url.length <= 2048) {
      pages.set(page, { title: title.replace(/\s+/g, ' ').trim(), url, site: page.replace(/[/?:].*$/, '') })
    }
  }

  return pages.size < 2 ? null : [...pages.values()]
}

/** The page a call opened, if it opened one: a page that answered with an error was not read. */
export function openedBy(tool: string, input: unknown, output?: unknown): string | null {
  const code = isFields(output) ? Number(output.code) : 0

  return isFields(input) && !(code >= 400) && (tool === 'WebFetch' || /^mcp__.*(?:scrape|fetch|navigate|preview_start|crawl)$/i.test(tool)) ? pageOf(input.url) : null
}

/** Where two lines part, as the stretch of the first one that is its own. */
function markOf(line: string, other: string): readonly [number, number] | null {
  let start = 0
  let end = 0
  const most = Math.min(line.length, other.length)

  while (start < most && line[start] === other[start]) {
    start += 1
  }
  while (end < most - start && line[line.length - 1 - end] === other[other.length - 1 - end]) {
    end += 1
  }

  // never through the middle of a sign that takes two places
  const isSecondHalf = (at: number) => /[\udc00-\udfff]/.test(line[at] ?? '')
  start -= isSecondHalf(start) ? 1 : 0
  end -= end > 0 && isSecondHalf(line.length - end) ? 1 : 0

  // Lines with little in common are marked whole by their colour alone.
  return start + end < most * 0.35 || line.length - end <= start ? null : [start, line.length - end]
}

const tabless = (line: string) => line.replaceAll('\t', '  ')

/** A patch as rows of two columns, the lines that replaced each other side by side. */
export function rowsOf(patch: unknown): Row[] {
  const rows: Row[] = []

  for (const hunk of Array.isArray(patch) ? patch : []) {
    const lines = isFields(hunk) && Array.isArray(hunk.lines) ? hunk.lines.map(line => tabless(stringOf(line))) : []
    let gone: string[] = []
    let come: string[] = []
    const flush = () => {
      for (let i = 0; i < Math.max(gone.length, come.length); i++) {
        const left = gone[i]
        const right = come[i]
        rows.push({
          left: left === undefined ? null : { text: left, mark: right === undefined ? null : markOf(left, right), isChanged: true },
          right: right === undefined ? null : { text: right, mark: left === undefined ? null : markOf(right, left), isChanged: true },
        })
      }
      gone = []
      come = []
    }

    if (rows.length > 0) {
      rows.push('gap')
    }
    for (const line of lines) {
      if (line.startsWith('-')) {
        // a new pair starts where a removed line follows added ones
        if (come.length > 0) {
          flush()
        }
        gone.push(line.slice(1))
      } else if (line.startsWith('+')) {
        come.push(line.slice(1))
      } else if (!line.startsWith('\\')) {
        flush()
        const side: Side = { text: line.slice(1), mark: null, isChanged: false }
        rows.push({ left: side, right: side })
      }
    }
    flush()
  }

  return dedent(rows)
}

const sidesOf = (row: Row) => (row === 'gap' ? [] : [row.left, row.right].filter(side => side !== null))

function dedent(rows: Row[]): Row[] {
  const depth = Math.min(...rows.flatMap(sidesOf).filter(({ text }) => text.trim() !== '').map(({ text }) => text.length - text.trimStart().length))

  if (!Number.isFinite(depth) || depth === 0) {
    return rows
  }
  const less = (side: Side): Side =>
    side && { ...side, text: side.text.slice(depth), mark: side.mark && [Math.max(0, side.mark[0] - depth), Math.max(0, side.mark[1] - depth)] }

  return rows.map(row => (row === 'gap' ? row : { left: less(row.left), right: less(row.right) }))
}

/** A file that a call wrote, or null when nothing changed or the record does not say. */
export function changeOf(tool: string, output: unknown): Change | null {
  if ((tool !== 'Edit' && tool !== 'Write') || !isFields(output) || stringOf(output.filePath) === '' || output.staged === true) {
    return null
  }
  const path = stringOf(output.filePath)
  const isNew = tool === 'Write' && output.type === 'create'
  const content = stringOf(output.content)
  const rows = isNew
    ? content.replace(/\r?\n$/, '').split(/\r?\n/).map((line): Row => ({ left: null, right: { text: tabless(line), mark: null, isChanged: true } }))
    : rowsOf(output.structuredPatch)
  if (!rows.some(row => sidesOf(row).some(side => side.isChanged))) {
    return null
  }

  return {
    path,
    name: path.split(/[\\/]/).at(-1) ?? path,
    isNew,
    rows,
    added: rows.filter(row => row !== 'gap' && row.right?.isChanged).length,
    removed: rows.filter(row => row !== 'gap' && row.left?.isChanged).length,
    // A file written whole takes on the line endings it was written with; the record does not tell the old ones.
    undo: tool === 'Edit' ? undoOfEdit(output) : null,
  }
}

/** An edit as it can be taken back, or null where its patch does not say how the file ended. */
function undoOfEdit(output: Fields): Undo | null {
  const patch = Array.isArray(output.structuredPatch) ? output.structuredPatch : []
  const hunks = patch.flatMap(hunk => (isFields(hunk) && Array.isArray(hunk.lines) ? [{ start: Number(hunk.newStart), lines: hunk.lines.map(stringOf) }] : []))

  const [oldString, newString, isAll] = [plain(stringOf(output.oldString)), plain(stringOf(output.newString)), output.replaceAll === true]
  const before = typeof output.originalFile === 'string' ? plain(output.originalFile) : null
  // Lines that are deleted go with the line break after them.
  const gone = newString === '' && !oldString.endsWith('\n') && before?.includes(`${oldString}\n`) ? `${oldString}\n` : oldString
  const after = before === null || oldString === '' ? null : isAll ? before.split(gone).join(newString) : before.replace(gone, () => newString)

  // A stretch that left no line behind is an emptied file, and does not tell where it was.
  return hunks.length > 0 && hunks.every(hunk => hunk.start >= 1 && hunk.lines.every(line => /^[-+ ]/.test(line)) && leftBy(hunk).length > 0)
    ? { hunks, oldString, newString, isAll, whole: before === null || after === null ? null : { before, after } }
    : null
}

const plain = (text: string) => text.replaceAll('\r\n', '\n')
/** The app writes a patch's lines with two spaces for each tab they begin with. */
const untabbed = (line: string) => line.replace(/^\t+/, tabs => '  '.repeat(tabs.length))
const leftBy = ({ lines }: Hunk) => lines.filter(line => !line.startsWith('-')).map(line => line.slice(1))
const beforeOf = ({ lines }: Hunk) => lines.filter(line => !line.startsWith('+')).map(line => line.slice(1))
const isAt = (lines: readonly string[], part: readonly string[], at: number) =>
  at >= 0 && at + part.length <= lines.length && part.every((line, i) => untabbed(lines[at + i] ?? '') === line)

/** The app's patches hold this many unchanged lines on each side of a change, fewer only at an end of the file. */
const AROUND = 3

/** Whether lines that were only taken away are still away: at an end of the file, no unchanged line beyond them says so. */
function isStillAway({ lines }: Hunk, from: number, to: number, length: number) {
  const first = lines.findIndex(line => !line.startsWith(' '))
  const last = lines.length - 1 - lines.findLastIndex(line => !line.startsWith(' '))

  return lines.some(line => line.startsWith('+')) || ((first >= AROUND || from === 0) && (last >= AROUND || to === length))
}

/** Where the first stretch of a patch stands in the file, all its others in their place after it; null unless that is one place only. */
function placeOf(lines: readonly string[], hunks: readonly Hunk[]): number | null {
  const first = hunks[0]?.start ?? 1
  const parts = hunks.map(hunk => ({ part: leftBy(hunk), at: hunk.start - first }))
  const places = lines.flatMap((_, top) => (parts.every(({ part, at }) => isAt(lines, part, top + at)) ? [top] : []))

  return places.length === 1 ? places[0] ?? null : null
}

function spotsOf(text: string, words: string): number[] {
  const spots: number[] = []

  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    spots.push(at)
  }

  return spots
}

/**
 * What to write to take a change out of a file, given the file as it stands: null when what the
 * change left is no longer there. Edits made elsewhere since stay, and so do the file's own line
 * endings and its mark at the start.
 */
export function takenBack(now: string, undo: Undo): string | null {
  const isWindows = now.includes('\r\n')
  const mark = now.startsWith('\uFEFF') ? '\uFEFF' : ''
  const text = plain(now.slice(mark.length))
  const spelled = (back: string) => mark + (isWindows ? back.replaceAll('\n', '\r\n') : back)

  // A file of both kinds of line ending, or in another encoding than UTF-8, would not come back as it was.
  if (spelled(text) !== now || now.includes('\uFFFD')) {
    return null
  }
  const { hunks, oldString, newString, isAll, whole } = undo

  if (whole !== null && text === whole.after.replace(/^\uFEFF/, '')) {
    return spelled(whole.before.replace(/^\uFEFF/, ''))
  }
  if (whole !== null && text === whole.before) {
    return null // it is back already, by hand or by git
  }
  const lines = text.split('\n')
  // What follows the last line break is no line: a patch's blank line must not match it.
  const body = text.endsWith('\n') ? lines.slice(0, -1) : lines
  const top = placeOf(body, hunks)
  const first = hunks[0]?.start ?? 1

  // The place is sure only if it was the one place right after the edit too: the like one left now may be another.
  if (top === null || (whole === null ? top !== first - 1 : placeOf(whole.after.replace(/\n$/, '').split('\n'), hunks) === null)) {
    return null
  }
  const at = (hunk: Hunk) => top + hunk.start - first

  if (!hunks.every(hunk => isStillAway(hunk, at(hunk), at(hunk) + leftBy(hunk).length, body.length))) {
    return null
  }

  if (![text, oldString, newString].some(one => one.includes('\t'))) {
    for (const hunk of [...hunks].reverse()) {
      lines.splice(at(hunk), leftBy(hunk).length, ...beforeOf(hunk))
    }

    return spelled(lines.join('\n'))
  }
  // The patch has lost the tabs: the edit's own words are put back, and the patch only proves the outcome.
  const starts = [0]
  for (const line of lines) {
    starts.push((starts.at(-1) ?? 0) + line.length + 1)
  }
  const stretches = hunks.map(hunk => [starts[at(hunk)] ?? 0, Math.min(text.length, starts[at(hunk) + leftBy(hunk).length] ?? 0)] as const)
  const [from, to] = [stretches[0]?.[0] ?? 0, stretches.at(-1)?.[1] ?? 0]
  const swap = (spot: number, words: string) => text.slice(0, spot) + words + text.slice(spot + newString.length)
  const spots = newString === '' ? Array.from({ length: to - from + 1 }, (_, i) => from + i)
    : spotsOf(text, newString).filter(spot => spot < to && spot + newString.length > from)

  // Trying every place in a huge file would take seconds.
  if (spots.length * text.length > 60_000_000 || (isAll && newString === '')) {
    return null
  }
  // Where the new words run into each other, which of them the edit wrote is not certain.
  const isTangled = isAll && stretches.some(([begin, end]) => {
    const part = text.slice(begin, end)
    const turned = (one: string) => [...one].reverse().join('')

    return part.split(newString).join(oldString) !== turned(turned(part).split(turned(newString)).join(turned(oldString)))
  })

  if (isTangled) {
    return null
  }
  const backs = isAll
    ? [stretches.reduceRight((all, [begin, end]) => all.slice(0, begin) + all.slice(begin, end).split(newString).join(oldString) + all.slice(end), text)]
    : spots.flatMap(spot => (newString === '' ? [swap(spot, oldString), swap(spot, `${oldString}\n`)] : [swap(spot, oldString)]))
  let grown = 0
  const placed = hunks.map(hunk => {
    const place = at(hunk) + grown
    grown += beforeOf(hunk).length - leftBy(hunk).length

    return { place, part: beforeOf(hunk) }
  })
  const right = new Set(backs.filter(back => {
    const was = back.split('\n')

    return was.length === lines.length + grown && placed.every(({ place, part }) => isAt(was, part, place))
  }))

  return right.size === 1 ? spelled([...right][0] ?? '') : null
}
