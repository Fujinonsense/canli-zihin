import type { Tests } from './results'

const WIDE = 700
const TALL = 92
const STRIP = 12
const MOST = 900

const OK = '#2f8f70'
const LIT = '#62f0b4'
const DOWN = '#ff6b81'
const QUIET = '#2b3352'

const n = (value: number) => String(Math.round(value * 10) / 10)

/**
 * A run of tests as a picture: a bar as long as each test took where the report says, a tile
 * for each where it does not. Below it, the run before, when some of its tests were down.
 */
export function testsPicture({ tests }: Tests, before: Tests | null, isFresh: boolean): { source: string; isTimed: boolean; longest: number } {
  const longest = Math.max(0, ...tests.map(({ ms }) => ms ?? 0))
  const isTimed = longest > 0 && tests.length <= 240 && tests.filter(({ ms }) => ms !== null).length >= tests.length * 0.6
  // Of too many tests, those that were down are never the ones left out.
  let room = MOST - Math.min(MOST, tests.filter(({ isOk }) => !isOk).length)
  const shown = tests.length <= MOST ? tests : tests.filter(({ isOk }) => !isOk || room-- > 0).slice(0, MOST)
  const down = new Set(before?.tests.filter(test => !test.isOk).map(({ name }) => name))
  const wasDown = (name: string) => name !== '' && down.has(name)
  const colour = ({ name, isOk }: Tests['tests'][number]) => (!isOk ? DOWN : wasDown(name) ? LIT : OK)
  // The delay of each piece makes the run play once, in its own order.
  const moves = isFresh
    ? '<style>@media(prefers-reduced-motion:no-preference){.b{transform-box:fill-box;transform-origin:bottom;animation:b .4s both cubic-bezier(.2,.8,.2,1)}.t{animation:t .25s both}@keyframes b{from{transform:scaleY(0)}}@keyframes t{from{opacity:0}}}</style>'
    : ''
  const wait = (i: number, step: number) => (isFresh ? ` style="animation-delay:${Math.round(i * Math.min(step, 900 / shown.length))}ms"` : '')
  const size = isTimed ? WIDE / shown.length : Math.max(9, Math.min(22, Math.sqrt((WIDE * 60) / shown.length)))
  const gap = Math.min(4, size * 0.22)
  const across = isTimed ? shown.length : Math.floor(WIDE / size)
  const pieces = shown.map((test, i) => {
    const x = (i % across) * size
    const tall = isTimed ? Math.max(4, ((test.ms ?? 0) / longest) * TALL) : size - gap
    const y = isTimed ? TALL - tall : Math.floor(i / across) * size

    // A test can be down in no time: its whole column is tinted, so that it is not missed.
    const behind = isTimed && !test.isOk ? `<rect x="${n(x)}" y="0" width="${n(size - gap)}" height="${TALL}" rx="2.5" fill="${DOWN}" opacity=".2"/>` : ''

    return `${behind}<rect class="${isTimed ? 'b' : 't'}" x="${n(x)}" y="${n(y)}" width="${n(size - gap)}" height="${n(tall)}" rx="2.5" fill="${colour(test)}"${wait(i, 28)}/>`
  })
  const body = isTimed ? TALL : Math.ceil(shown.length / across) * size - gap
  // The strip lines up only under bars, one for one.
  const strip = before === null || !isTimed ? [] : shown.map(({ name }, i) =>
    `<rect x="${n(i * size)}" y="${body + 8}" width="${n(size - gap)}" height="${STRIP}" rx="2.5" fill="${wasDown(name) ? DOWN : QUIET}"/>`)
  const height = n(body + (strip.length > 0 ? 8 + STRIP : 0))

  return {
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${height}" viewBox="0 0 ${WIDE} ${height}">${moves}${pieces.join('')}${strip.join('')}</svg>`,
    isTimed,
    longest,
  }
}
