import type { On } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'

import { changeOf, measuresOf, openedBy, rowsOf, sourcesOf, takenBack, testsOf, textOf } from '../hooks/results'
import { lookAt } from '../hooks/looking'
import type { Hunk } from '../hooks/results'
import { clean, inSight, runBefore, shortened, tookText } from '../hooks/steps'
import type { Call } from '../hooks/steps'
import { testsPicture } from '../hooks/tests-picture'

const BUN = `tests\\a.test.ts:
(pass) adds [12.50ms]
(fail) names the longest [3.10ms]
  AssertionError: expect(received).toEqual()
(pass) folds [0.40ms]

 2 pass
 1 fail
Ran 3 tests across 1 file. [0.59s]`

/** A report in short: how many ran, how many were down, and an exclamation mark where the run itself failed. */
const short = (text: string) => {
  const report = testsOf(text)

  return report && `${report.passed + report.failed}/${report.failed}${report.isBroken ? '!' : ''}`
}

test('a report is read whichever runner wrote it', () => {
  const names = (text: string) => testsOf(text)?.tests.map(({ name, isOk }) => `${isOk ? '+' : '-'}${name}`)

  expect(testsOf(BUN)).toEqual({
    tests: [{ name: 'adds', isOk: true, ms: 12.5 }, { name: 'names the longest', isOk: false, ms: 3.1 }, { name: 'folds', isOk: true, ms: 0.4 }],
    passed: 2,
    failed: 1,
    seconds: 0.59,
    isBroken: false,
  })
  expect(names('  ✓ a b (5 ms)\n  ✓ c (12 ms)\n  ✕ d\nTests:       1 failed, 2 passed, 3 total\nTime:        1.2 s')).toEqual(['+a b', '+c', '-d'])
  expect(names('t.py::test_a PASSED [ 50%]\nt.py::test_b[x y] FAILED [100%]\n=== 1 failed, 1 passed in 0.12s ===')).toEqual(['+t.py::test_a', '-t.py::test_b[x y]'])
  expect(testsOf('=== 1 failed, 1 passed in 0.12s ===')?.seconds).toBe(0.12)
  expect(names('test a::b ... ok\ntest a::c ... FAILED\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.10s')).toEqual(['+a::b', '-a::c'])
  expect(names('--- PASS: TestA (0.10s)\n    --- FAIL: TestA/b (0.02s)\n--- PASS: TestC (1.00s)\nFAIL\nFAIL\tex.com/a\t1.200s')).toEqual(['+TestA', '-TestA/b', '+TestC'])
  // Only the summary was printed, or only the failures and the summary.
  expect(short(' 33 pass\n 0 fail\nRan 33 tests across 2 files. [0.59s]')).toBe('33/0')
  expect(names('(fail) x [1.00ms]\n 2 pass\n 1 fail')).toEqual(['+', '+', '-x'])
})

test('a run with something down never reads as all passed', () => {
  expect(short('  3 passing (12ms)\n  1 failing\n\n  1) suite a:')).toBe('4/1')
  expect(short('=== 10 passed, 2 errors in 0.52s ===')).toBe('10/0!')
  expect(short('10 passed, 1 warning in 0.52s')).toBe('10/0')
  expect(short(' 33 pass\n 0 fail\n 1 error\nRan 33 tests across 2 files. [0.59s]')).toBe('33/0!')
  const crate = (passed: number, failed: number) => `test result: ${failed ? 'FAILED' : 'ok'}. ${passed} passed; ${failed} failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.50s`
  expect(short(`${crate(28, 2)}\n${crate(5, 0)}`)).toBe('35/2')
  expect(testsOf(`${crate(28, 2)}\n${crate(5, 0)}`)?.seconds).toBe(1)
  const node = '✔ a (1.2ms)\n✖ b (0.8ms)\n✔ c (0.1ms)\nℹ tests 3\nℹ suites 0\nℹ pass 2\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 52.5\n\n✖ failing tests:\n\n✖ b (0.8ms)'
  expect(short(node)).toBe('3/1')
  expect(testsOf(node)?.tests.map(({ name }) => name)).toEqual(['a', 'b', 'c'])
  expect(short('Test Suites: 1 failed, 2 passed, 3 total\nTests:       12 passed, 12 total\nTime:        1.2 s')).toBe('12/0!')
  expect(short(' ✓ src/a.test.ts (3 tests) 12ms\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 3 passed (4)\n   Duration  1.20s (transform 2ms)')).toBe('4/1!')
  expect(short('test_a (t.T.test_a) ... ok\ntest_b (t.T.test_b) ... FAIL\n\nRan 3 tests in 0.010s\n\nFAILED (failures=1, errors=1)')).toBe('3/2')
  expect(short('Ran 3 tests in 0.010s\n\nOK')).toBe('3/0')
  expect(short('Ran 3 tests in 0.010s\n\nOK (expected failures=1)')).toBe('3/0')
  expect(short('Ran 2 tests in 0.010s\n\nFAILED (unexpected successes=1)')).toBe('2/1')
  expect(short(`${crate(3, 0)}\nerror: 1 target failed:\n    \`-p foo --lib\``)).toBe('3/0!')
  // go without -v names only what was down: how many ran is unknown
  expect(short('--- FAIL: TestDiv (0.00s)\nFAIL\nFAIL\tex.com/m\t0.003s\nok  \tex.com/n\t0.004s\nFAIL')).toBeNull()
  // another runner beside it, one that is not read here
  expect(short(' Test Files  3 passed (3)\n      Tests  12 passed (12)\n  1 failed\n    [chromium] › a.spec.ts:9:1 › closes\n  3 passed (5.2s)')).toBe('12/0!')
  expect(short('6000 failed, 7000 passed in 62.10s (0:01:02)')).toBe('13000/6000')
})

test('a result of which only a part was kept is no report', () => {
  const start = '--- PASS: TestA (0.10s)\nok  \tex.com/a\t0.10s'
  expect(testsOf(textOf({ stdout: start, stderr: '' }))?.passed).toBe(1)
  expect(testsOf(textOf({ stdout: start, stderr: '', persistedOutputPath: 'C:/x.txt', persistedOutputSize: 90_000 }))).toBeNull()
  expect(textOf(`${start}\n`.repeat(20_000))).toBe('')
})

test('a picture of very many tests keeps those that were down', () => {
  const report = testsOf('1 failed, 1500 passed in 3.10s')

  if (!report) {
    throw new Error('no report')
  }
  const { source } = testsPicture(report, null, false)
  expect(source.match(/#ff6b81/g)?.length).toBe(1)
  expect(source.length).toBeLessThan(131_072)
})

test('words about tests are no report', () => {
  for (const text of [
    '', 'all 12 passed the gate yesterday', '✔ Validation passed with warnings', 'he passed 3 exams', '0 pass\n0 fail', 'exit code 1 failed',
    ' ✓ Compiled successfully in 2.1s\n ✓ Linting and checking validity of types\n ✓ Collecting page data\n ✓ Generating static pages (5/5)\n ✓ Finalizing page optimization',
    '  ✓ Logged in to github.com account x\n  ✓ Git operations: ssh\n  ✓ Token: ok',
    'Login: 2 failed; 5 more tries left', '14 failed logins in 60 s', '12 pass',
  ]) {
    expect(testsOf(text)).toBeNull()
  }
})

test('a line without end is passed over at once', () => {
  const long = '1 passed '.repeat(44_000)
  const from = performance.now()
  expect(testsOf(`${long}\n${'a::b'.repeat(90_000)}\n${BUN}`)?.tests.length).toBe(3)
  expect(testsOf(`✓ a${' '.repeat(390_000)}b\n${'\n'.repeat(90_000)}`)).toBeNull()
  expect(measuresOf(`${long}\n1 a\n5 b\n9 c`, 'wc -l')).toBeNull()
  expect(measuresOf(Array.from({ length: 190 }, () => `a${' '.repeat(397)}b`).join('\n'), 'wc -l')).toBeNull()
  expect(performance.now() - from).toBeLessThan(500)
})

test('lists of like things become bars, and other lists do not', () => {
  const labels = (text: string, command = '') => measuresOf(text, command)?.map(({ label, value }) => [label, value])

  expect(labels('  106 a.ts\n  393 b.ts\n   70 c d.ts\n  569 total', 'cd /x && wc -l *.ts')).toEqual([['b.ts', 393], ['a.ts', 106], ['c d.ts', 70]])
  expect(labels('4.0K\ta\n1.5M\tb\n12K\tc')).toEqual([['b', 1572864], ['c', 12288], ['a', 4096]])
  expect(labels(' a.ts | 10 +++---\n b.ts |  2 +\n c.ts | 41 ++++\n 3 files changed, 50 insertions(+)', 'git diff --stat')).toEqual([['c.ts', 41], ['a.ts', 10], ['b.ts', 2]])
  expect(labels('açılış: 120 ms\nçizim: 1.5 s\nkapanış: 80 ms')).toEqual([['çizim', 1500], ['açılış', 120], ['kapanış', 80]])

  for (const text of [
    '1 a\n2 b\n3 c\n4 d', // numbered lines
    'pid: 4120\nport: 8080\nexit: 0', // unlike things
    'node: 22.1.0\nbun: 1.3.0\ndeno: 2.0.1',
    '5 a\n5 b\n5 c', // nothing to compare
    '10 a\n12 b', // too few
    'merhaba\ndünya\n12 a\n14 b\n9 c', // mostly prose
    '10 ms a\n20 KB b\n30 % c',
    'exp: sharpness 1.47 weak, 2.00 fast = 8 s\nlinear: sharpness 1.51 weak, 2.00 fast = 4 s\nflat: sharpness 1.50 weak = 5 s', // a table
    "('Bash', 2.8)  205 s\n('Read', 3.4)  189 s\n('Edit', 1.2)  7 s",
  ]) {
    expect(measuresOf(text, 'ls && du -sh * | sort')).toBeNull()
  }
})

test('bare numbers are bars only from a command that counts', () => {
  const list = '4120 node\n88 bash\n1207 chrome'
  expect(measuresOf(list, 'ps -o pid,comm')).toBeNull()
  expect(measuresOf(list, 'gh pr list')).toBeNull()
  expect(measuresOf(`${list}\n142`, 'ps -eo pid,comm; ps -e | wc -l')).toBeNull()
  expect(measuresOf(list, 'cat log | sort | uniq -c')?.length).toBe(3)
})

test('a search gives its pages, and an opened page is known however it is spelled', () => {
  const output = { query: 'q', results: [{ tool_use_id: 'x', content: [{ title: 'Bir', url: 'https://www.a.com/x/' }, { title: 'Bir  daha', url: 'https://a.com/x#y' }, { title: 'İki', url: 'https://b.org/z?q=1' }] }, 'özet'] }

  expect(sourcesOf('WebSearch', output)).toEqual([{ title: 'Bir', url: 'https://www.a.com/x/', site: 'a.com' }, { title: 'İki', url: 'https://b.org/z?q=1', site: 'b.org' }])
  expect(sourcesOf('mcp__abc__firecrawl_search', [{ type: 'text', text: JSON.stringify({ data: { web: output.results } }) }])?.length).toBe(2)
  expect(sourcesOf('mcp__abc__search_files', output)).toBeNull()
  expect(sourcesOf('Bash', output)).toBeNull()
  expect(openedBy('WebFetch', { url: 'http://a.com/x' })).toBe('a.com/x')
  expect(openedBy('mcp__abc__firecrawl_scrape', { url: 'b.org/z?q=1#k' })).toBe('b.org/z?q=1')
  expect(openedBy('WebFetch', { url: 'http://a.com/x' }, { code: 403, result: '' })).toBeNull()
  expect(openedBy('Read', { url: 'a.com' })).toBeNull()
  expect(sourcesOf('WebSearch', { results: [{ title: 'uzun', url: `https://a.com/${'x'.repeat(2100)}` }, ...output.results] })?.length).toBe(2)
  expect(openedBy('WebFetch', { url: 'file:///C:/a.html' })).toBeNull()
})

test('a patch stands in two columns, what replaced what side by side', () => {
  const rows = rowsOf([{ lines: ['     a', '-    let x = 1', '+    let x = 2', '+    let y', '     b'] }, { lines: ['-    c', '\\ No newline at end of file'] }])

  expect(rows).toEqual([
    { left: { text: 'a', mark: null, isChanged: false }, right: { text: 'a', mark: null, isChanged: false } },
    { left: { text: 'let x = 1', mark: [8, 9], isChanged: true }, right: { text: 'let x = 2', mark: [8, 9], isChanged: true } },
    { left: null, right: { text: 'let y', mark: null, isChanged: true } },
    { left: { text: 'b', mark: null, isChanged: false }, right: { text: 'b', mark: null, isChanged: false } },
    'gap',
    { left: { text: 'c', mark: null, isChanged: true }, right: null },
  ])
})

const EDIT = {
  filePath: 'C:\\iş\\a.ts', oldString: 'x = 1', newString: 'x = $&2', originalFile: 'let x = 1\nlet y\n', userModified: false, replaceAll: false,
  structuredPatch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ['-let x = 1', '+let x = $&2', ' let y'] }],
}

test('taking back restores the lines of the change, and only while they stand', () => {
  const undo = changeOf('Edit', EDIT)?.undo

  if (!undo) {
    throw new Error('no undo')
  }
  expect(takenBack('let x = $&2\nlet y\n', undo)).toBe('let x = 1\nlet y\n')
  // Windows line endings and the mark at the start stay as they are.
  expect(takenBack('\uFEFFlet x = $&2\r\nlet y\r\n', undo)).toBe('\uFEFFlet x = 1\r\nlet y\r\n')
  expect(takenBack('let x = $&2\r\nlet y\n', undo)).toBeNull()
  expect(takenBack('let x = 3\nlet y\n', undo)).toBeNull()
  expect(takenBack('let x = $&2\nlet y\n// \uFFFD\n', undo)).toBeNull()
  // What was written elsewhere since stays, as long as the place is plain.
  expect(takenBack('// new\nlet x = $&2\nlet y\nlet z\n', undo)).toBe('// new\nlet x = 1\nlet y\nlet z\n')
  expect(takenBack('\nlet x = $&2\nlet y\nlet x = $&2\nlet y\n', undo)).toBeNull()
  // Two stretches, the first of which moved the second; and lines that only went away.
  const edit = (hunks: Hunk[], oldString = '', newString = '', isAll = false) => ({ hunks, oldString, newString, isAll, whole: null })
  const two = edit([{ start: 1, lines: ['+a', '+b', ' c', ' d', ' e'] }, { start: 9, lines: [' i', ' j', ' k', '-l', '-m', ' n', ' o', ' p'] }])
  expect(takenBack([...'abcdefghijknop', ''].join('\n'), two)).toBe([...'cdefghijklmnop', ''].join('\n'))
  // An emptied file does not tell where its lines were, nor how it ended.
  expect(changeOf('Edit', { ...EDIT, oldString: 'a\nb\n', newString: '', originalFile: 'a\nb\n', structuredPatch: [{ newStart: 1, lines: ['-a', '-b'] }] })?.undo).toBeNull()
  // Of several like places the right one is known only while the file is just what the edit left.
  const block = 'k:\n  size: 1\n'
  const like = { ...EDIT, oldString: 'k:\n  size: 2', newString: 'k:\n  size: 1', originalFile: `${block}k:\n  size: 2\n${block}`, structuredPatch: [{ newStart: 3, lines: [' k:', '-  size: 2', '+  size: 1'] }] }
  const likeUndo = changeOf('Edit', like)?.undo
  expect(likeUndo && takenBack(block.repeat(3), likeUndo)).toBe(like.originalFile)
  expect(likeUndo && takenBack(block.repeat(4), likeUndo)).toBeNull()
  expect(changeOf('Edit', { ...EDIT, staged: true })).toBeNull()
  // The edited place has changed since, and the like one left was never touched.
  const yaml = (api: number, web: number) => `api:\n  a: 1\n  b: 1\n  cpu: ${api}\n  c: 1\n  d: 1\nweb:\n  a: 1\n  b: 1\n  cpu: ${web}\n  c: 1\n  d: 1\n`
  const web = { start: 8, lines: ['   a: 1', '   b: 1', '-  cpu: 2', '+  cpu: 1', '   c: 1', '   d: 1'] }
  const known = { ...edit([web], 'cpu: 2', 'cpu: 1'), whole: { before: yaml(1, 2), after: yaml(1, 1) } }
  expect(takenBack(yaml(1, 1), known)).toBe(yaml(1, 2))
  expect(takenBack(yaml(1, 4), known)).toBeNull()
  expect(takenBack(yaml(1, 2), known)).toBeNull()
  expect(takenBack(yaml(1, 4), edit([web], 'cpu: 2', 'cpu: 1'))).toBeNull()
  // The name another place had before the edit is not the edit's.
  const go = (a: string, b: string) => `a {\n\t${a}()\n\t1\n\t2\n\t3\n}\nb {\n\t${b}()\n\t1\n\t2\n\t3\n}\nc {\n\t${a}()\n}\n`
  const every = edit([
    { start: 1, lines: [' a {', '-  old()', '+  new()', '   1', '   2', '   3'] }, { start: 11, lines: ['   3', ' }', ' c {', '-  old()', '+  new()', ' }'] },
  ], 'old', 'new', true)
  expect(takenBack(go('new', 'new'), every)).toBe(go('old', 'new'))
  // Words the edit shares with the old text far beyond the patch's own lines.
  const far = Array.from({ length: 8 }, (_, i) => `\tl${i}`).join('\n')
  const long = edit([{ start: 6, lines: ['   l5', '   l6', '   l7', '-  x', '+  y', ' end'] }], `${far}\n\tx`, `${far}\n\ty`)
  expect(takenBack(`${far}\n\ty\nend\n`, long)).toBe(`${far}\n\tx\nend\n`)
  // Lines taken off the end and put back by hand since: a second time would double them.
  const tail = edit([{ start: 1, lines: [' a', ' b', '-c'] }], 'c\n', '')
  expect(takenBack('a\nb\n', tail)).toBe('a\nb\nc\n')
  expect(takenBack('a\nb\nc\n', tail)).toBeNull()
  // Put back by hand since, in a text that repeats itself: a second time would double it.
  const twice = { ...edit([{ start: 1, lines: [' a', ' b', ' c', '-a', '-b', '-c', ' a', ' b', ' c'] }], 'a\nb\nc\n', ''), whole: { before: 'a\nb\nc\na\nb\nc\na\nb\nc\n', after: 'a\nb\nc\na\nb\nc\n' } }
  expect(takenBack(twice.whole.before, twice)).toBeNull()
  // New words that run into each other: which of them were written is not certain.
  expect(takenBack('\tx\tx\t\nend\n', edit([{ start: 1, lines: ['-  xo', '+  x  x  ', ' end'] }], 'o', '\tx\t', true))).toBeNull()
  // What follows the last line break is no blank line.
  expect(takenBack('a\nb\n', edit([{ start: 1, lines: [' a', ' b', '+'] }], 'b\n', 'b\n\n'))).toBeNull()
  // The app's patches lose the tabs a line begins with: the edit's own words bring them back.
  const tabs = edit([{ start: 1, lines: [' f {', '-    a = 1', '+    a = 2', '+  b', ' }'] }], 'a = 1', 'a = 2\n\tb')
  expect(takenBack('f {\n\t\ta = 2\n\tb\n}\n', tabs)).toBe('f {\n\t\ta = 1\n}\n')
  expect(takenBack('f {\n\t\ta = 2\n  b\n}\n', tabs)).toBeNull()
  const gone = edit([{ start: 1, lines: [' f {', '-  a', ' }'] }], '\ta\n', '')
  expect(takenBack('f {\n}\n', gone)).toBe('f {\n\ta\n}\n')
  const all = edit([{ start: 1, lines: ['-  a', '-  a', '+  b', '+  b', ' c'] }], 'a', 'b', true)
  expect(takenBack('\tb\n\tb\nc', all)).toBe('\ta\n\ta\nc')
  // A file written whole may have had other line endings: no button.
  expect(changeOf('Write', { type: 'update', filePath: '/a', content: 'a', originalFile: 'b', structuredPatch: [{ newStart: 1, lines: ['-b', '+a'] }] })).toMatchObject({ added: 1, removed: 1, undo: null })
  expect(changeOf('Edit', { ...EDIT, structuredPatch: [{ newStart: 1, lines: ['-a', '+b', '\\ No newline at end of file'] }] })?.undo).toBeNull()
  expect(changeOf('Write', { type: 'create', filePath: '/a', content: 'a\nb\n', originalFile: null, structuredPatch: [] })).toMatchObject({ isNew: true, added: 2, removed: 0, undo: null })
  expect(changeOf('Edit', 'File has not been read yet')).toBeNull()
  expect(textOf({ stdout: 'a', stderr: 'b', interrupted: false })).toBe('a\nb')
})

test('a change far along its line is brought into sight', () => {
  const line = `${'a'.repeat(50)}XY${'b'.repeat(9)}`
  const shown = inSight({ text: line, mark: [50, 52], isChanged: true })
  expect(shown).toEqual({ text: `…${'a'.repeat(12)}XY${'b'.repeat(9)}`, mark: [13, 15], isChanged: true })
  expect(shown?.text.slice(13, 15)).toBe('XY')
  const near = { text: 'abc', mark: [1, 2] as const, isChanged: true }
  expect(inSight(near)).toBe(near)
  expect(inSight(null)).toBeNull()
  expect(shortened('kısa ad.ts')).toBe('kısa ad.ts')
  expect(shortened(`image-${'0'.repeat(60)}.webp`)).toBe('image-000000000000…000000000.webp')
})

test('one odd sign never costs the cards', async ($, on) => {
  engine(on)
  await $.session.start(START)
  const odd = (id: string, line: string) => ended(id, 'Edit', {}, { ...EDIT, structuredPatch: [{ newStart: 1, lines: ['-a', `+${line}`] }] })
  const jpeg = ended('o9', 'Read', { file_path: '/x.png' }, { type: 'image', file: { type: 'image/png', base64: '/9j/4AAQ', dimensions: { originalWidth: 9, originalHeight: 9 } } })
  const search = ended('o8', 'WebSearch', {}, { results: [{ title: '\u00a0', url: 'https://a.com/x' }, { title: 'b\u0007', url: 'https://b.org/z' }] })
  const ui = await mount($, [odd('o1', 'x\f\u001b[?25h\u009f\ud83d'), odd('o2', 'z'.repeat(200_000)), odd('o3', 'son'), search, jpeg])
  expect((await ui.findAll({ type: 'Button', text: undefined })).filter(({ props }) => props.label === 'Geri al').length).toBe(3)
  expect(await ui.find({ type: 'Text', text: /^x··\[/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Araştırdı/ })).toBeDefined()
  await ui.unmount()
  expect(clean('😀 a\tb')).toBe('😀 a\tb')
  // A change from one such sign to a like one is marked whole.
  expect(rowsOf([{ lines: ['-abc 😀 def', '+abc 😁 def'] }])[0]).toMatchObject({ left: { mark: [4, 6] }, right: { mark: [4, 6] } })
})

test('a run is set against the last one of the same tests', () => {
  const run = (id: string, names: string[], down: string[] = []) => ({ id, report: { seconds: null, isBroken: false, passed: names.length - down.length, failed: down.length, tests: names.map(name => ({ name, isOk: !down.includes(name), ms: null })) } })
  const past = [run('1', ['a', 'b', 'c'], ['b']), run('2', ['x', 'y']), run('3', ['a', 'b', 'c', 'd'])]

  expect(runBefore('3', past)).toBe(past[0]?.report)
  expect(runBefore('2', past)).toBeNull()
  expect(runBefore('1', past)).toBeNull()
  expect(runBefore('unknown', past)).toBeNull()
  // one name that comes five times is one name
  expect(runBefore('5', [run('4', ['r', 'r', 'r', 'r', 'r', 'k'], ['k']), run('5', ['r', '1', '2', '3', '4', '5', '6', '7'])])).toBeNull()
  expect([400, 2000, 9960, 59_400, 59_600, 125_000].map(tookText)).toEqual(['0,4 sn', '2 sn', '10 sn', '59 sn', '1 dk 0 sn', '2 dk 5 sn'])
})

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

function engine(on: On, files: Record<string, string> = {}) {
  const notes: string[] = []
  const disk = { writtenAt: 1_000_000 }
  on('command.register', () => ({ value: { command: 'x' } }))
  on('tool.register', (_, e) => ({ value: { tool: e.name } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'x' } }))
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('session.info', () => ({ value: { transcriptPath: '' } }))
  on('session.append', (_, e, next) => {
    notes.push(JSON.stringify(e.message))

    return next(e)
  })
  const key = (path: string) => Object.keys(files).find(name => path.replaceAll('\\', '/').endsWith(name.replaceAll('\\', '/').replace(/^[A-Z]:/, ''))) ?? path
  on('fs.stat', (_, e) => (key(e.path) in files ? { value: { kind: 'file' as const, size: files[key(e.path)]?.length ?? 0, mtimeMs: disk.writtenAt, isLink: false, version: 7 } } : { deny: 'ENOENT' }))
  on('fs.read', (_, e) => (key(e.path) in files ? { value: e.as === 'bytes' ? { base64: e.length === 3 ? (files[key(e.path)]?.startsWith('\uFEFF') ? '77u/' : 'AAAA') : PIXEL } as never : (files[key(e.path)] ?? '').replace(/^\uFEFF/, '') } : { deny: 'ENOENT' }))
  on('fs.write', (_, e) => {
    files[key(e.path)] = e.text

    return { value: { isSet: true, version: 8 } } as never
  })
  mock.store(on)
  on('turn.step', async function* (_, e) {
    for (const [index, id] of asks.entries()) {
      yield { kind: 'tool', index, id, name: 'Bash' }
    }

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'tool_use', usage: null }
  })
  return { notes, files, disk, clock: mock.clock(on, { now: 1_000_000 }) }
}

let asks: string[] = []

/** The model's next request, in which it asks for these calls. */
async function ask($: Engine, ...ids: string[]) {
  asks = ids

  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'opus', messageCount: 1 })) {
    // drained
  }
}

const ended = (id: string, tool: string, input: unknown, output: unknown, more: Partial<Call> = {}): Call =>
  ({ tool_use_id: id, tool, input, output, isRunning: false, isErrored: false, isInterrupted: false, ...more })

const group = (calls: Call[], more: object = {}) => ({
  plugin: 'canli-zihin', component: 'ToolGroup', requestId: `g-${calls[0]?.tool_use_id}`, surface: 'desktop', props: { calls, isActive: false, isExpanded: false, isCallsOnly: true, ...more },
}) as const

const mount = ($: Engine, calls: Call[], more: object = {}) => $.ui.mount(group(calls, more) as never)

test('a folded line keeps its row and gets the cards of its calls', async ($, on) => {
  engine(on)
  await $.session.start(START)
  const bash = ended('b1', 'Bash', { command: 'bun test' }, `Exit code 1\n${BUN}`, { isErrored: true })
  await ask($, 'b1')
  const running = await mount($, [{ ...bash, isRunning: true, isErrored: false, output: undefined }])
  expect(JSON.stringify(await running.drawn())).not.toContain('testi')
  await running.unmount()

  const ui = await mount($, [bash, ended('r1', 'Read', { file_path: '/a.ts' }, { type: 'text', file: {} })])
  const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  // the engine's own row: it refuses to stand under a Box that has a width
  expect(JSON.stringify(await ui.drawn())).toContain('"type":"engine"')
  expect(await has(/3 testi çalıştırdı, 1 tanesi düştü/)).toBe(true)
  expect(await has(/^names the longest$/)).toBe(true)
  expect(await has(/^0,6 sn$/)).toBe(true)
  const source = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(source.match(/<rect class="b"/g)?.length).toBe(3)
  await ui.unmount()

  // The next run of the same tests carries the one before it.
  await ask($, 'b2')
  const good = await mount($, [ended('b2', 'Bash', {}, BUN.replace('(fail)', '(pass)').replace('2 pass', '3 pass').replace('1 fail', '0 fail'))])
  expect(await good.find({ type: 'Text', text: /hepsi geçti/ })).toBeDefined()
  expect(await good.find({ type: 'Text', text: /bir önceki deneme: 1 test düşmüştü/ })).toBeDefined()
  await good.unmount()
  const broken = await mount($, [ended('b4', 'Bash', {}, 'Exit code 1\n 2 pass\n 0 fail', { isErrored: true })])
  expect(await broken.find({ type: 'Text', text: /2 test geçti ama çalıştırma hatayla bitti/ })).toBeDefined()
  await broken.unmount()
})

test('a call on a line of its own gets its card too, under the row the app draws', async ($, on) => {
  engine(on)
  await $.session.start(START)
  const call = ended('u1', 'Bash', { command: 'bun test' }, BUN)
  const ui = await $.ui.mount({ plugin: 'canli-zihin', component: 'ToolUse', requestId: 'u1', surface: 'desktop', props: { ...call, isExpanded: false } } as never)
  const tree = JSON.stringify(await ui.drawn())
  expect(tree).toContain('"type":"engine"')
  expect(tree).toContain('testi')
  await ui.unmount()
})

test('an unfolded group, a quiet one and a switched off mod draw as the app does', async ($, on) => {
  engine(on)
  await $.session.start(START)
  const calls = [ended('b1', 'Bash', {}, BUN)]
  const plain = async (ui: { drawn: () => Promise<unknown>; unmount: () => Promise<void> }) => {
    const text = JSON.stringify(await ui.drawn())
    await ui.unmount()

    return text.includes('"type":"engine"') && !text.includes('testi')
  }
  expect(await plain(await mount($, calls, { isExpanded: true }))).toBe(true)
  expect(await plain(await mount($, [ended('b3', 'Bash', {}, 'merhaba')]))).toBe(true)
  await $.command.run({ command: 'canli-zihin', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } })
  expect(await plain(await mount($, calls))).toBe(true)
})

test('the button takes a change back once, and the model is told', async ($, on) => {
  const { files, notes } = engine(on, { 'C:/iş/a.ts': 'let x = $&2\nlet y\n' })
  await $.session.start(START)
  const ui = await mount($, [ended('e1', 'Edit', {}, EDIT)])
  expect(await ui.find({ type: 'Text', text: /Kodu değiştirdi/ })).toBeDefined()
  // pressed twice before the card is drawn again: the second press changes nothing, and says nothing
  await Promise.all([ui.press({ key: 'geri-e1' }), ui.press({ key: 'geri-e1' }).catch(() => undefined)])
  expect(files['C:/iş/a.ts']).toBe(EDIT.originalFile)
  expect(notes.length).toBe(1)
  expect(await ui.find({ type: 'Text', text: /Geri alındı/ })).toBeDefined()
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test("the mark at a file's start stays through the button", async ($, on) => {
  const { files } = engine(on, { 'C:/iş/a.ts': '\uFEFFlet x = $&2\r\nlet y\r\n' })
  await $.session.start(START)
  const ui = await mount($, [ended('e3', 'Edit', {}, EDIT)])
  await ui.press({ key: 'geri-e3' })
  expect(files['C:/iş/a.ts']).toBe('\uFEFFlet x = 1\r\nlet y\r\n')
  await ui.unmount()
})

test('the close look answers in words the app takes, and its card shows both pictures', async ($, on) => {
  engine(on)
  const picture = { png: PIXEL, width: 640, height: 400 }
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify({ whole: picture, near: picture, size: [1395, 1009], area: [1, 2, 30, 40] }), stderr: '' } }) as never)
  await $.session.start(START)
  const input = { file_path: 'C:\\resim\\a.png', x: 1, y: 2, width: 30, height: 40 }
  const ran = await $.tool.run({ tool: 'mcp__canli-zihin__buyut', tool_use_id: 'l1', ...input } as never)
  expect(ran.result).toBe('C:\\resim\\a.png 1 2 30 40')
  expect(ran.content?.map(({ type }) => type)).toEqual(['text', 'image'])
  const ui = await mount($, [ended('l1', 'mcp__canli-zihin__buyut', input, ran.result)])
  expect(await ui.findAll({ type: 'Image' })).toHaveLength(2)
  await ui.unmount()
})

test('the close look opens pictures of this computer only', async () => {
  const never = { process: { run: () => { throw new Error('ran') } } } as never

  for (const file_path of ['\\\\evil\\s\\a.png', '//evil/s/a.png', 'a.png', '\\\\?\\UNC\\evil\\a.png', '']) {
    await expect(lookAt(never, { file_path, x: 0, y: 0, width: 9, height: 9 })).rejects.toThrow(/full path/)
  }
  await expect(lookAt(never, { file_path: 'C:\\a.png', x: 0, y: 0, width: 9, height: 9 })).rejects.toThrow(/ran/)
})

test('a file that changed again is left alone', async ($, on) => {
  const { files, notes } = engine(on, { 'C:/iş/a.ts': 'başka' })
  await $.session.start(START)
  const ui = await mount($, [ended('e2', 'Edit', {}, EDIT)])
  await ui.press({ key: 'geri-e2' })
  expect(files['C:/iş/a.ts']).toBe('başka')
  expect(notes.length).toBe(0)
  expect(await ui.find({ type: 'Text', text: /dokunmadım/ })).toBeDefined()
  await ui.unmount()
})

test('a picture is shown from its file only while it is the one that was read', async ($, on) => {
  const { clock, disk } = engine(on, { '/shot.png': 'x' })
  await $.session.start(START)
  const output = { type: 'image', file: { type: 'image/jpeg', base64: 'x', dimensions: { originalWidth: 200, originalHeight: 100 } } }
  const see = async (id: string) => {
    const ui = await mount($, [ended(id, 'Read', { file_path: '/shot.png' }, output)])
    const isShown = (await ui.find({ type: 'Text', text: /Görüntüye baktı/ })) !== undefined
    await ui.unmount()

    return isShown
  }
  await ask($, 'p1', 'p3')
  expect(await see('p1')).toBe(true)
  // From before the mod loaded: nobody knows what the file was then.
  expect(await see('p2')).toBe(false)
  // Drawn late, after the model went on and wrote the file again.
  await ask($, 'x')
  await clock.advance(60_000)
  disk.writtenAt = 1_050_000
  expect(await see('p3')).toBe(false)
})

test("a search's page lights up when it is opened", async ($, on) => {
  const { clock } = engine(on)
  await $.session.start(START)
  const search = ended('s1', 'WebSearch', { query: 'q' }, { query: 'q', results: [{ content: [{ title: 'Bir', url: 'https://a.com/x' }, { title: 'İki', url: 'https://b.org/z' }] }] })
  const ui = await mount($, [search])
  expect(await ui.find({ type: 'Text', text: /^2 kaynak$/ })).toBeDefined()

  const fetch = await mount($, [ended('f1', 'WebFetch', { url: 'https://www.b.org/z/' }, { result: '' })])
  await clock.advance(5)
  expect(await ui.find({ type: 'Text', text: /okunan 1/ })).toBeDefined()
  await fetch.unmount()
  await ui.unmount()
})
