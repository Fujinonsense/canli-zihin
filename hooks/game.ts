import type { Found, Gain, Game, Kind } from '../types'
import { SKY } from './sky'
import type { Rank } from './sky'

/** Points that take the hole from a newborn to the heaviest one known. Then a new one begins. */
export const FULL = 4000
const BIRTH = 5
const GROWTH = 9.95

/** What a finished step is worth, by kind of work. */
const WORTH: Record<Kind, number> = { think: 0, read: 1, web: 2, run: 2, write: 3, team: 5, ask: 1, done: 0 }

export const DID: Record<Kind, string> = {
  think: '', read: 'Okudu', web: 'Webe baktı', run: 'Komut çalıştırdı', write: 'Dosya yazdı', team: 'Ajan işi bitirdi', ask: 'Cevabını aldı', done: '',
}

/** Real black holes, by mass in suns: the size this one has reached. */
export const HOLES = [
  { suns: BIRTH, name: 'Yeni doğan', fact: 'Dev bir yıldızın çöküşünden kaldı' },
  { suns: 9.6, name: 'Gaia BH1', fact: "Dünya'ya en yakını (bilinen), 1.560 ışık yılı" },
  { suns: 21, name: 'Cygnus X-1', fact: 'Hawking bunun üzerine iddiaya girdi, kaybetti' },
  { suns: 33, name: 'Gaia BH3', fact: "Samanyolu'nda yıldızdan kalan en ağırı" },
  { suns: 62, name: 'GW150914', fact: 'Uzayın titreşimi ilk kez bundan duyuldu' },
  { suns: 142, name: 'GW190521', fact: '7 milyar yıl önceki bir çarpışmadan doğdu' },
  { suns: 225, name: 'GW231123', fact: "2025'te duyurulan rekor çarpışmanın kalıntısı" },
  { suns: 8_200, name: 'Omega Centauri', fact: '10 milyon yıldızlı kümenin ortasında saklı' },
  { suns: 4_300_000, name: 'Sagittarius A*', fact: "Samanyolu'nun tam ortasında, bizim galakside" },
  { suns: 39_000_000, name: 'NGC 4258', fact: 'Çevresindeki su buharıyla tartıldı' },
  { suns: 140_000_000, name: 'Andromeda M31*', fact: 'Komşu galaksinin merkezinde' },
  { suns: 1_000_000_000, name: 'Sombrero', fact: "Sombrero Galaksisi'nin merkezinde" },
  { suns: 6_500_000_000, name: 'M87*', fact: 'Fotoğrafı çekilen ilk kara delik, 2019' },
  { suns: 40_000_000_000, name: 'TON 618', fact: "Neptün'ün yörüngesinden yaklaşık 26 kat geniş" },
] as const

export const BLANK: Game = { points: 0, streak: 0, best: 0, steps: 0, found: {} }

/** What is stored may be from another version, or not ours at all. */
export function gameOf(stored: unknown): Game {
  if (typeof stored !== 'object' || stored === null) {
    return BLANK
  }
  const kept = stored as Record<string, unknown>
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
  const found = typeof kept.found === 'object' && kept.found !== null ? Object.entries(kept.found) : []

  return {
    points: count(kept.points), streak: count(kept.streak), best: count(kept.best), steps: count(kept.steps),
    found: Object.fromEntries(found.filter(([id, times]) => SKY.some(one => one.id === id) && count(times) > 0).map(([id, times]) => [id, count(times)])),
  }
}

/** How far this hole has come, 0 to 1, and which one in a row it is. */
export function wayOf(points: number): { way: number; nth: number } {
  return { way: (points % FULL) / FULL, nth: 1 + Math.floor(points / FULL) }
}

export function sunsOf(points: number): number {
  return BIRTH * 10 ** (GROWTH * wayOf(points).way ** 0.75)
}

/** The real hole this one is as heavy as by now, the next, and how much of the way there is done. */
export function levelOf(points: number) {
  const suns = sunsOf(points)
  const at = HOLES.findLastIndex(hole => suns >= hole.suns)
  const here = HOLES[Math.max(at, 0)] ?? HOLES[0]
  const next = HOLES[at + 1] ?? null
  const low = Math.log(here.suns)
  const high = Math.log(next?.suns ?? BIRTH * 10 ** GROWTH)

  return { at, here, next, share: Math.min(Math.max((Math.log(suns) - low) / (high - low), 0), 1) }
}

/** A run without an error counts double from the tenth step and triple from the twenty-fifth. */
export function timesOf(streak: number): number {
  return streak < 10 ? 1 : streak < 25 ? 2 : 3
}

export type Fed = { game: Game; gain: Omit<Gain, 'id'>; isGrown: boolean }

function eaten(was: Game, worth: number, gain: Omit<Gain, 'id' | 'points'>, more: Partial<Game> = {}): Fed {
  const game = { ...was, points: was.points + worth, ...more }
  const isGrown = levelOf(game.points).at > levelOf(was.points).at || wayOf(game.points).nth > wayOf(was.points).nth

  return { game, gain: { ...gain, points: worth }, isGrown }
}

/** A step came to its end. `passed` is how many tests it ran, all of them green. */
export function stepped(was: Game, kind: Kind, isErrored: boolean, passed = 0): Fed {
  if (isErrored) {
    return eaten(was, 0, { kind: null, text: was.streak < 3 ? 'Hata verdi' : `${was.streak} adımlık seri bitti` }, { streak: 0, steps: was.steps + 1 })
  }
  const streak = was.streak + 1
  const bonus = passed > 0 ? Math.min(5 + Math.floor(passed / 10), 25) : 0

  return eaten(was, (WORTH[kind] + bonus) * timesOf(streak), { kind, text: passed > 0 ? `${passed} test geçti` : DID[kind] }, {
    streak, steps: was.steps + 1, best: Math.max(was.best, streak),
  })
}

export const thrown = (was: Game): Fed => eaten(was, 1, { kind: 'ask', text: 'Yıldız attın' })

const CHANCE: Record<Rank, number> = { yaygın: 0.55, nadir: 0.3, destansı: 0.12, efsane: 0.03 }
const DUST: Record<Rank, number> = { yaygın: 5, nadir: 10, destansı: 25, efsane: 60 }

/** What a finished turn turns up in the sky. `luck` and `pick` are 0 to 1. */
export function discovered(was: Game, luck: number, pick: number): { game: Game; found: Found } {
  const ranks = Object.entries(CHANCE) as [Rank, number][]
  let left = luck
  const rank = ranks.find(([, chance]) => (left -= chance) < 0)?.[0] ?? 'yaygın'
  const among = SKY.filter(one => one.rank === rank)
  const one = among[Math.min(Math.floor(pick * among.length), among.length - 1)] ?? SKY[0]
  const times = (was.found[one.id] ?? 0) + 1
  const points = times === 1 ? DUST[rank] * 2 : DUST[rank]

  return {
    game: { ...was, points: was.points + points, found: { ...was.found, [one.id]: times } },
    found: { id: one.id, isNew: times === 1, points },
  }
}

const whole = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
const short = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })

/** A big count as a person says it: 6,5 milyar. */
export function sayable(count: number): string {
  return count >= 1e9 ? `${short.format(count / 1e9)} milyar` : count >= 1e6 ? `${short.format(count / 1e6)} milyon` : whole.format(count)
}
