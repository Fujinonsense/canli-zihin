// A black hole in the empty gutter beside the conversation. Every pixel follows its own ray of
// light round it. Each step Claude finishes leaves the text as a star, falls, is torn apart and
// joins the disk of fire, and the hole grows with all it has eaten. A press on bare sky throws
// a star in from there.
//
// Lengths are in units of the hole's own radius (rs = 1) unless a name says points. A ray is
// known by its impact parameter `b`, how far off the hole it aims: under 2.598 it falls in.
//
// All math is on plain numbers, with vectors only where the engine hands one over or wants
// one back. That keeps this very file runnable as ordinary TypeScript in the CPU preview.

import {
  PI, atan, buffer, clamp, composer, cos, dt, exp, floor, fract, fwidth, int, log, max, min,
  mix, mod, picture, pointers, pow, shader, sin, size, smoothstep, sqrt, still, time,
  unsigned, values, vec2, vec4,
} from 'claude-code/shader'
import type { Buffer } from 'claude-code/shader'

/**
 * What the mod says of the work: its colour, and how hot the fire burns. Under 0.4 it is idle
 * and shows its own colours, 1 is work, rising past 1.5 sends a wave out, and past 2.5 the
 * poles light up too. `beat` flips at each finished step, `mass` is how big the hole has
 * grown, `fever` how long the run without an error is, and `room` the gutter's width, or -1
 * on a phone: it draws no bubbles, so there the scene is held back for the words that lie on it.
 */
const work = values({
  r: [0, 1], g: [0, 1], b: [0, 1], heat: [0, 3], beat: [0, 1], mass: [0, 1], fever: [0, 1], room: [-1, 1],
})

const TAU = 2 * PI
const RIM = 2.5980762 // the impact parameter of the last ray that gets away
const INNER = 2.35 // where the disk starts
const OUTER = 13 // ...and ends
const TURNOVER = 26 // the disk's grain is worn by the shear, and laid anew, over this long
const COMETS = 8
const FLY = 1.7 // seconds a star takes from the text to the disk
const FALL = 5.2 // ...and then down the disk into the hole
const LIFE = FLY + FALL
const ARRIVE = 5.8 // where on the disk it lands
const ROLL = 0.24 // how far the disk leans, its bright side up and away from the text
const ROOM = 2400 // points of gutter that `room` holds as 1
const JETS = 4.4 // seconds the poles stay lit
const REST = 0.5 // a press this soon after the last throws no star: many at once would flicker
const DRIFT = 0.00042 // sky turns a second; a whole one brings the same sky back
const SPAN = 1.7105 // log(OUTER / INNER): the disk's skin is laid out by the log of the distance

type Rgb = { r: number; g: number; b: number }

function rgb(r: number, g: number, b: number): Rgb {
  return { r, g, b }
}

function blend(a: Rgb, b: Rgb, t: number): Rgb {
  return rgb(mix(a.r, b.r, t), mix(a.g, b.g, t), mix(a.b, b.b, t))
}

// ---------------------------------------------------------------------------------------
// light paths
// ---------------------------------------------------------------------------------------

/**
 * How near the hole a ray is after `angle` about it. `u` is one over its distance
 * and `v` how fast that grows: u'' = 1.5 u^2 - u. The straight part of the path is a turn,
 * taken whole, so only the hole's own pull is stepped, and few steps do. Below 0 the ray has
 * got away and above 1.3 it has fallen in; both are left there.
 */
function heightAt(b: number, angle: number): number {
  const h = angle / 320
  const c = cos(h)
  const s = sin(h)
  let u = 0
  let v = 1 / b

  for (let lap = 0; lap < 5; lap++) {
    for (let i = 0; i < 64; i++) {
      if (u < 0) {
        u = max(u + v * h * 0.5, -0.4)
      } else if (u <= 1.3) {
        const half = v + 0.75 * u * u * h
        const on = c * u + s * half
        v = c * half - s * u + 0.75 * on * on * h
        u = on
      }
    }
  }

  return clamp(u, -0.4, 1.3)
}

// The table's columns crowd at the rim, where a hair's breadth sends light another way.
const HAIR = 0.01
const LEFT = -5.5444 // -log(1 + (RIM - 0.05) / HAIR)
const WIDE = 13.7716 // log(1 + (40 - RIM) / HAIR) - LEFT

function columnOf(b: number): number {
  const off = b - RIM
  const far = log(1 + (off < 0 ? -off : off) / HAIR)

  return ((off < 0 ? -far : far) - LEFT) / WIDE
}

/**
 * Across: the ray. Up: the angle swept since the eye, 0 to half a turn. Holds how near the
 * hole the ray is there, and how near half a turn later. No bigger than a GPU keeps at hand:
 * this and every texture the scene looks up at will is 256 KB at most, where it can be.
 */
const orbits = buffer({ size: [256, 128], float: 16, once: true }, p => {
  const q = LEFT + p.uv.x * WIDE
  const b = max(RIM + (q < 0 ? -HAIR : HAIR) * (exp(q < 0 ? -q : q) - 1), 0.05)

  return vec4(heightAt(b, p.uv.y * PI), heightAt(b, (p.uv.y + 1) * PI), 0, 1)
})

/** How far a ray that gets away is turned from straight: exact at the rim and far off. */
function turnOf(b: number): number {
  const q = min(RIM / b, 0.99999)

  return q * (-0.2302 + q * (0.11394 + q * (-1.02255 + q * (1.69542 - q * 0.95373)))) - log(1 - q)
}

// ---------------------------------------------------------------------------------------
// grain and night, worked out once
// ---------------------------------------------------------------------------------------

/** A whole-number product that wraps at 32 bits. */
function times(a: int, b: int): int {
  return int(a * b)
}

/** A random number for a lattice point, the same every `per` points. */
function dice(x: number, y: number, per: number, salt: number): number {
  const a = int(int(mod(x, per)) + times(int(salt), int(7919)))
  const b = int(int(mod(y, per)) + times(int(salt), int(104729)))
  let h = int(times(a, int(1597334677)) ^ times(b, int(-482951495)))
  h = int(h ^ (h >>> 15))
  h = times(h, int(-2048144777))
  h = int(h ^ (h >>> 13))
  h = times(h, int(-1028477379))
  h = int(h ^ (h >>> 16))

  return unsigned(h) / 4294967295
}

function swell(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function noise(x: number, y: number, per: number, salt: number): number {
  const i = floor(x)
  const j = floor(y)
  const s = swell(x - i)
  const low = mix(dice(i, j, per, salt), dice(i + 1, j, per, salt), s)
  const high = mix(dice(i, j + 1, per, salt), dice(i + 1, j + 1, per, salt), s)

  return mix(low, high, swell(y - j))
}

/** Noise on noise, each layer finer and fainter. It tiles: 0 and 1 meet. */
function cloud(x: number, y: number, per: number, layers: number, salt: number): number {
  let sum = 0
  let all = 0
  let share = 0.5
  let fine = per

  for (let i = 0; i < layers; i++) {
    sum += share * noise(x * fine, y * fine, fine, salt + i)
    all += share
    share *= 0.55
    fine *= 2
  }

  return sum / all
}

/** Where a row of the disk laid flat lies: across is the angle, up the log of the distance. */
function distanceAt(y: number): number {
  return INNER * exp(y * SPAN)
}

/** The disk's weave as it is laid, straight: long strands along the orbits. */
const weave = buffer({ size: [1024, 512], float: 16, filter: 'mipmap', wrap: 'repeat', once: true }, p => {
  const { x } = p.uv
  const r = distanceAt(p.uv.y)
  const broad = cloud(x, log(r) * 0.55 + 0.13, 8, 6, 1)
  const fine = cloud(x * 2 + broad * 0.05, r * 0.23, 16, 5, 20)
  const thread = cloud(x + 0.3, r * 0.62, 32, 3, 60)
  // far out the strands are finer than this texture's rows, and would turn to noise
  const far = smoothstep(3.5, 9, r)

  return vec4(broad * 0.62 + mix(fine, 0.5, far * 0.6) * 0.3 + mix(thread, 0.5, far) * 0.16, 0, 0, 1)
})

const WRAP = 1.2 // sky units until the night comes round again, both ways

/** How much of the galaxy's own light there is `s` off its plane. */
function plane(s: number, wide: number): number {
  return exp(-min((s * s) / (wide * wide), 40))
}

/** Noise folded at its middle, which draws threads and not lumps. It tiles too. */
function threads(x: number, y: number, per: number, layers: number, salt: number): number {
  let sum = 0
  let all = 0
  let share = 0.5
  let fine = per

  for (let i = 0; i < layers; i++) {
    const n = 2 * noise(x * fine, y * fine, fine, salt + i) - 1
    const crease = 1 - (n < 0 ? -n : n)
    sum += share * crease * crease
    all += share
    share *= 0.55
    fine *= 2
  }

  return sum / all
}

/**
 * The Milky Way, laid flat: across runs along its plane, up is off it. Clouds of stars too many
 * to tell apart, glowing gas, and the dust before them that reddens and hides both. Made once.
 * Held as its square root, which eight bits carry without visible steps. The last number is how
 * far the grain below is pushed aside, so that its own repeats never show.
 */
const night = buffer({ size: [1024, 1024], filter: 'mipmap', wrap: 'repeat', once: true }, p => {
  const { x, y } = p.uv
  const wx = cloud(x, y, 4, 5, 3) - 0.5
  const wy = cloud(x + 0.37, y + 0.37, 4, 5, 9) - 0.5
  const s = (y - 0.5) * WRAP + (cloud(x, 0.3, 3, 3, 71) - 0.5) * 0.13
  const core = plane(s, 0.07 + 0.09 * cloud(x, 0.7, 4, 3, 77))
  const halo = plane(s, 0.22)
  const lump = cloud(x + wx * 0.16, y + wy * 0.16, 9, 7, 15)
  const swarm = smoothstep(0.32, 0.72, lump)
  const stars = core * (0.24 + 1.4 * swarm * swarm)
  const fringe = halo * lump
  // dust: the great rift along the plane, and veins of it all through the star clouds
  const veins = threads(x + wx * 0.16, y * 2 + wy * 0.34, 6, 8, 53)
  const smoke = cloud(x + wx * 0.24, y * 2 + wy * 0.44, 5, 8, 41)
  const rift = smoothstep(0.44, 0.6, smoke + 0.15 * plane(s - 0.012, 0.026) - 0.04)
  const dust = rift * (0.35 + 1.5 * veins) * (0.25 + 0.75 * halo) * 1.7 + smoothstep(0.5, 0.85, veins) * 1.3 * core
  // gas: rose where it burns of itself, teal where it only throws back the light of stars
  const wisps = threads(x - wx * 0.3, y - wy * 0.3, 9, 7, 83)
  const burning = max(cloud(x - wx * 0.4 + 0.2, y - wy * 0.4 + 0.2, 5, 7, 31) - 0.53, 0) * 3.4
  const pale = max(cloud(x + wx * 0.4 + 0.6, y + wy * 0.4 + 0.6, 3, 7, 97) - 0.47, 0) * 2.6
  const rose = burning * burning * (0.12 + 2.2 * wisps * wisps * wisps) * (0.12 + halo)
  const teal = pale * pale * (0.2 + 1.7 * wisps * wisps) * (0.3 + 0.7 * halo)

  return vec4(
    sqrt((stars * 0.36 + fringe * 0.02 + rose * 1.2 + teal * 0.02) * exp(-1.1 * dust) + 0.0016),
    sqrt((stars * 0.272 + fringe * 0.026 + rose * 0.15 + teal * 0.3) * exp(-1.65 * dust) + 0.0021),
    sqrt((stars * 0.2 + fringe * 0.055 + rose * 0.42 + teal * 0.66) * exp(-2.1 * dust) + 0.0068),
    wx + 0.5,
  )
})

const GRAIN = 4 // how many times the grain goes round the sky: together they are as fine as 4096 points across

/** The fine grain of the gas: bright threads, billows, and dark veins. Laid over the night, it
 * holds a detail for every point of the screen, which the night alone is too coarse for. */
const grain = buffer({ size: [1024, 1024], filter: 'mipmap', wrap: 'repeat', once: true }, p => {
  const { x, y } = p.uv
  const wx = cloud(x, y, 5, 4, 131) - 0.5
  const wy = cloud(x + 0.41, y + 0.41, 5, 4, 137) - 0.5

  return vec4(
    smoothstep(0.2, 0.85, threads(x + wx * 0.24, y + wy * 0.24, 9, 7, 149)),
    smoothstep(0.25, 0.75, cloud(x - wx * 0.3, y - wy * 0.3, 14, 6, 163)),
    smoothstep(0.35, 0.9, threads(x + wy * 0.34, y + wx * 0.34, 7, 7, 173)),
    1,
  )
})

/** The gas at a place in the sky, `spread` sky units to a pixel. */
function gasAt(along: number, over: number, spread: number): Rgb {
  const texels = (spread * 1024) / WRAP
  const haze = night.sample(vec2(along, over), log(max(texels, 1)) * 1.442695)
  const aside = (haze.w - 0.5) * 0.25
  const fine = grain.sample(vec2(along * GRAIN + aside, over * GRAIN - aside), log(max(texels * GRAIN, 1)) * 1.442695)
  // what is thin lets more light through, and dust takes the blue first
  const thick = (fine.x - 0.39) * 1.1 + (fine.y - 0.54) * 0.75 - (fine.z - 0.22) * 0.75

  const light = exp(thick)

  return rgb(
    haze.x * haze.x * haze.x * light,
    haze.y * haze.y * haze.y * light * (1 + thick * 0.12),
    haze.z * haze.z * haze.z * light * (1 + thick * 0.25),
  )
}

// ---------------------------------------------------------------------------------------
// what moves: one small buffer, stepped with the clock
// ---------------------------------------------------------------------------------------

// Bottom row: 0 the disk's flow, then the ages of the last wave, the last jets and the last star
// thrown in; 1 the next star's slot, then `beat` and `heat` as they were, `heat` plus 1 so that 0
// means a fresh start. Top row: a star a texel, as its angle, its age (0 for none), its colour
// and, until it lands, how far out it set off. Where a pixel looks must not hang on a texture,
// or every look after it is slow: the pointers are not kept here.
const state: Buffer = buffer({ size: [COMETS, 2], float: 32, filter: 'nearest' }, p => {
  const tick = min(dt, 0.05)
  const flow = still > 0.5 ? 0 : tick
  const kept = state.at(p.cell)
  const ages = state.at(vec2(0, 0))
  const was = state.at(vec2(1, 0))
  // the app may empty every buffer at any time: start calmly, with nothing in flight
  const isNew = was.z < 0.5
  const hasBeat = !isNew && still < 0.5 && (work.beat - 0.5) * (was.y - 0.5) < 0
  let isPressed = false
  let px = 0
  let py = 0

  for (const q of pointers) {
    if (q.down > 0.5 && q.over < 0.5 && q.age <= 0) {
      isPressed = true
      px = q.at.x
      py = q.at.y
    }
  }
  const hasPress = !isNew && still < 0.5 && isPressed && ages.w > REST
  const column = p.cell.x

  if (p.cell.y > 0.5) {
    const isThrown = hasPress && column === was.x
    const isStep = hasBeat && column === (hasPress ? mod(was.x + 1, COMETS) : was.x)

    if (isThrown || isStep) {
      const from = isThrown ? polar(px, py) : polar(columnEnd() + 26, rowsTop() + 60 + 150 * fract(was.x * 0.618))

      return vec4(from.angle, 0.0001, isThrown ? packed(1, 0.8, 0.45) : packed(work.r, work.g, work.b), max(from.far, 1))
    }

    return onward(kept.x, kept.y, kept.z, kept.w, flow)
  }
  if (column < 0.5) {
    const rate = ((0.55 + 0.75 * burn() + 0.5 * work.fever) * 1.6) / TURNOVER

    return vec4(
      isNew ? 0.54 : fract(kept.x + flow * rate),
      isNew ? 9 : work.heat > 1.5 && was.z <= 2.5 ? 0 : min(kept.y + tick, 9),
      isNew ? 9 : work.heat > 2.5 && was.z <= 3.5 ? 0 : min(kept.z + tick, 9),
      isNew ? 9 : hasPress ? 0 : min(kept.w + tick, 9),
    )
  }
  if (column < 1.5) {
    return vec4(mod(kept.x + (hasBeat ? 1 : 0) + (hasPress ? 1 : 0), COMETS), work.beat, work.heat + 1, 0)
  }

  return vec4(0)
})

/** How hot the fire burns, 0 to 1. */
function burn(): number {
  return min(work.heat, 1)
}

/** Three numbers from 0 to 1 in one, 8 bits each. */
function packed(r: number, g: number, b: number): number {
  return floor(r * 255 + 0.5) + 256 * floor(g * 255 + 0.5) + 65536 * floor(b * 255 + 0.5)
}

/** How far out on the disk a star is, `age` seconds after it landed. */
function radiusOf(age: number): number {
  return 2.2 + (ARRIVE - 2.2) * pow(max(1 - age / FALL, 0), 0.62)
}

/** A star a moment later: in flight only its age moves, and it lands at angle 0. */
function onward(angle: number, age: number, hue: number, from: number, flow: number) {
  if (age <= 0 || age >= LIFE) {
    return vec4(0)
  }
  const next = age + flow

  if (next < FLY) {
    return vec4(angle, next, hue, from)
  }
  if (age < FLY) {
    return vec4(0, next, hue, 0)
  }
  const speed = 2.85 * pow(radiusOf(age - FLY), -1.5) + 0.1

  return vec4(mod(angle - flow * speed, TAU), next, hue, 0)
}

// ---------------------------------------------------------------------------------------
// the sky
// ---------------------------------------------------------------------------------------

const POINT = 0.00039 // sky units to a point of the window, far from the hole
const LANE_X = 0.85 // which way the Milky Way runs, as the sky has it: down to the right, across the disk
const LANE_Y = 0.527

/** The colour of a star by its heat: ember, gold, white, blue. */
function glowing(k: number): Rgb {
  const warm = blend(rgb(1, 0.42, 0.2), rgb(1, 0.74, 0.42), smoothstep(0, 0.3, k))
  const white = blend(warm, rgb(1, 0.95, 0.88), smoothstep(0.25, 0.55, k))

  return blend(white, rgb(0.5, 0.7, 1), smoothstep(0.55, 0.95, k))
}

/** Four rolls of the dice for a cell of the sky, in one whole number: 10, 7, 7 and 8 bits. */
function rolled(i: number, j: number, salt: number): int {
  let h = int(times(int(i + salt), int(1597334677)) ^ times(int(j), int(-482951495)))
  h = int(h ^ (h >>> 15))
  h = times(h, int(-2048144777))
  h = int(h ^ (h >>> 13))
  h = times(h, int(-1028477379))

  return int(h ^ (h >>> 16))
}

/**
 * One sheet of stars, at most one to a cell of the sky and well inside it, so that no pixel looks
 * further than its own. Few are bright and most are faint, as in any true sky. `pixel` is how
 * much sky a pixel holds: a star never shrinks under that, and pales instead, which keeps the
 * drift calm.
 */
function scatter(along: number, over: number, cells: number, salt: number, pixel: number, gain: number, onto: Rgb) {
  const gx = along * cells
  const gy = over * cells
  const i = floor(gx)
  const j = floor(gy)
  const h = rolled(i, j, salt)
  const rank = unsigned(int(h & 1023)) / 1023
  const broad = max((0.6 + 0.35 * rank * rank) * POINT, 0.62 * pixel)
  const dx = ((gx - i - 0.2 - (0.6 * unsigned(int((h >>> 10) & 127))) / 127) * WRAP) / cells
  const dy = ((gy - j - 0.2 - (0.6 * unsigned(int((h >>> 17) & 127))) / 127) * WRAP) / cells
  const paled = min((0.7 * POINT) / broad, 1)
  const fourth = rank * rank * rank * rank
  const k = exp(-min((dx * dx + dy * dy) / (2 * broad * broad), 40)) * paled * paled * gain *
    fourth * (0.05 + 0.95 * fourth * fourth * fourth)
  const colour = glowing(unsigned(int(h >>> 24)) / 255)
  onto.r += k * colour.r
  onto.g += k * colour.g
  onto.b += k * colour.b
}

/**
 * The few bright ones: a hard core, a halo in the star's own colour, and the four rays a
 * telescope gives it. Some cells hold a far galaxy instead, seen aslant.
 */
function beacons(along: number, over: number, pixel: number, onto: Rgb) {
  const cells = 15
  const gx = along * cells
  const gy = over * cells
  const i = floor(gx)
  const j = floor(gy)
  const h = rolled(i, j, 977)
  const luck = unsigned(int(h & 1023)) / 1023

  if (luck < 0.62) {
    const colour = glowing(unsigned(int(h >>> 24)) / 255)
    const x = ((gx - i - 0.3 - (0.4 * unsigned(int((h >>> 10) & 127))) / 127) * WRAP) / (cells * POINT)
    const y = ((gy - j - 0.3 - (0.4 * unsigned(int((h >>> 17) & 127))) / 127) * WRAP) / (cells * POINT)
    let k = 0

    if (luck < 0.1) {
      const turn = luck * 63
      const long = cos(turn) * x + sin(turn) * y
      const thin = (cos(turn) * y - sin(turn) * x) * (2 + 14 * luck)
      const far = long * long + thin * thin
      k = 0.32 * exp(-min(sqrt(far) / 3.6, 40)) + 1.1 * exp(-min(far / 2.4, 40))
    } else {
      const rank = (luck - 0.1) / 0.52
      const power = 0.3 + 2.6 * rank * rank * rank
      const beat = still > 0.5 ? 1 : 1 + 0.14 * sin(TAU * fract(time * 0.17 + luck * 9))
      const broad = max(0.95 + 0.45 * rank, (0.62 * pixel) / POINT)
      const paled = 0.95 / broad
      const near = (x * x + y * y) / (broad * broad)
      const ax = (x < 0 ? -x : x) / broad
      const ay = (y < 0 ? -y : y) / broad
      const reach = 2 + 9 * rank * rank
      const rays = exp(-min(ax / reach + ay * ay * 1.2, 40)) + exp(-min(ay / reach + ax * ax * 1.2, 40))
      const halo = 1 / (1 + near / 14)
      k = power * paled * paled * beat * (2.6 * exp(-min(near / 2, 40)) + 0.26 * halo * halo + 0.5 * rank * rays)
    }
    onto.r += k * colour.r
    onto.g += k * colour.g
    onto.b += k * colour.b
  }
}

// ---------------------------------------------------------------------------------------
// the disk
// ---------------------------------------------------------------------------------------

/** Embers at rest: indigo, plum, ember, gold. */
function ember(x: number): Rgb {
  const dusk = blend(rgb(0.035, 0.012, 0.12), rgb(0.34, 0.035, 0.24), smoothstep(0.12, 0.36, x))
  const red = blend(dusk, rgb(1.05, 0.16, 0.1), smoothstep(0.32, 0.58, x))
  const amber = blend(red, rgb(1.5, 0.58, 0.16), smoothstep(0.55, 0.82, x))
  const gold = blend(amber, rgb(1.75, 1.05, 0.48), smoothstep(0.8, 1.12, x))

  return blend(gold, rgb(1.9, 1.5, 1.05), smoothstep(1.1, 1.6, x))
}

/** The same fire in the colour of the work: indigo, the colour, its paler heart. */
function dyed(x: number, k: Rgb): Rgb {
  const rich = rgb(k.r * (k.r * 1.15 + 0.12), k.g * (k.g * 1.15 + 0.12), k.b * (k.b * 1.15 + 0.12))
  const deep = blend(rgb(0.05, 0.03, 0.2), rgb(rich.r * 0.3, rich.g * 0.3, rich.b * 0.3), 0.45)
  const low = blend(rgb(0.025, 0.014, 0.1), deep, smoothstep(0.12, 0.34, x))
  const full = blend(low, rgb(rich.r * 1.05, rich.g * 1.05, rich.b * 1.05), smoothstep(0.32, 0.62, x))
  const bright = rgb(rich.r * 1.35 + k.r * 0.35, rich.g * 1.35 + k.g * 0.35, rich.b * 1.35 + k.b * 0.35)
  const heart = rgb(mix(1.5, k.r * 1.9, 0.62), mix(1.5, k.g * 1.9, 0.62), mix(1.5, k.b * 1.9, 0.62))

  return blend(blend(full, bright, smoothstep(0.6, 0.9, x)), heart, smoothstep(0.95, 1.6, x))
}

/** The weave `worn` seconds after it was laid: what orbits nearer runs ahead. */
function sheared(x: number, y: number, r: number, worn: number): number {
  return weave.sample(vec2(x + (1.9 * pow(r, -1.5) * worn) / TAU, y), 0).x
}

/**
 * The disk as it is now, laid flat: the light of the comets on it and, last, the weave. Every
 * image of the disk is a look at this one skin.
 */
const skin = buffer({ size: [1024, 512], float: 16, filter: 'mipmap', wrap: 'repeat' }, p => {
  const angle = p.uv.x * TAU
  const r = distanceAt(p.uv.y)
  const early = state.at(vec2(0, 0)).x
  const late = fract(early + 0.5)
  const share = 1 - 2 * (early > 0.5 ? early - 0.5 : 0.5 - early)
  const rest = 1 - share
  const mixed = sheared(p.uv.x, p.uv.y, r, (early - 0.5) * TURNOVER) * share +
    sheared(p.uv.x + 0.334, p.uv.y, r, (late - 0.5) * TURNOVER) * rest
  const thread = (mixed - 0.54) / sqrt(share * share + rest * rest)
  const strand = smoothstep(0.02, 0.24, thread)
  const light = rgb(0, 0, 0)

  for (let i = 0; i < COMETS; i++) {
    const c = state.at(vec2(i, 1))

    if (c.y > FLY - 0.3) {
      const down = max(c.y - FLY, 0)
      const behind = mod(angle - (c.w > 0 ? 0 : c.x) + 1.2, TAU) - 1.2
      const tail = max(behind, 0)
      const path = radiusOf(down) + behind * 0.3
      const off = (r - path) / ((0.045 + 0.026 * path) * mix(1, 0.45, clamp(behind / 3.5, 0, 1)))
      const ahead = (min(behind, 0) * path) / 0.34
      const shape = exp(-min(off * off + ahead * ahead, 40)) *
        (exp(-tail * 0.95) * (0.35 + 0.9 * strand) + 1.7 * exp(-min(tail * tail * path * path * 3, 40)))
      const k = shape * smoothstep(FLY - 0.3, FLY + 0.5, c.y) * clamp((LIFE - c.y) / 0.8, 0, 1) * 1.25
      light.r += k * ((mod(c.z, 256) / 255) * 1.3 + 0.1)
      light.g += k * ((mod(floor(c.z / 256), 256) / 255) * 1.3 + 0.1)
      light.b += k * ((floor(c.z / 65536) / 255) * 1.3 + 0.1)
    }
  }

  return vec4(light.r, light.g, light.b, thread)
})

type Mood = { since: number; heat: number; tint: number; hue: Rgb }

/**
 * The disk's light at distance `r` and `angle`, as the eye gets it: what comes at us is
 * bluer and brighter, what climbs out from near the hole is redder and dimmer.
 */
function fire(r: number, angle: number, toward: number, blur: number, mood: Mood) {
  const worn = skin.sample(vec2(angle / TAU, log(r / INNER) / SPAN), blur)
  const body = smoothstep(-0.17, 0.2, worn.w)
  const strand = smoothstep(0.02, 0.24, worn.w)
  const edge = smoothstep(INNER, INNER + 0.5, r) * smoothstep(OUTER, OUTER * 0.42, r)
  const shift = sqrt(max(1 - 1.5 / r, 0.05)) / max(1 + sqrt(0.5 / (r * r * r)) * toward, 0.05)
  const heat = pow(INNER / r, 0.72) * mix(0.84, 1.04, mood.heat)
  const x = heat * mix(1, shift, 0.85) * 1.22 + strand * 0.14 - 0.06
  const colour = blend(ember(x), dyed(x, mood.hue), mood.tint * 0.9)
  const glow = (0.12 + 1.05 * body + 0.9 * strand * strand) * pow(shift, 1.7) *
    mix(0.5, 0.86, mood.heat) * (1 + 0.3 * work.fever) * edge * pow(INNER / r, 0.35) * 1.25
  const held = glow / (1 + 0.42 * glow * max(colour.r, max(colour.g, colour.b)))
  const boost = edge * pow(shift, 1.3) * 2.1
  const cover = max(
    clamp(edge * (0.45 + 0.6 * body), 0, 0.985),
    min(max(worn.x, max(worn.y, worn.z)) * 0.4, 0.98),
  )
  // a turn that ends sends one mint wave out through the fire
  const crest = (r - INNER - mood.since * 8) / 0.9
  const wave = exp(-min(crest * crest, 40)) * edge * max(1 - mood.since / 1.7, 0) * 1.6 * (0.4 + body)

  return {
    r: colour.r * held + worn.x * boost + wave * 0.55,
    g: colour.g * held + worn.y * boost + wave,
    b: colour.b * held + worn.z * boost + wave * 0.8,
    cover,
  }
}

// ---------------------------------------------------------------------------------------
// the view
// ---------------------------------------------------------------------------------------

/** Where the column of text ends, in points from the left. */
function columnEnd(): number {
  return composer.z - composer.x > 0.05 ? composer.z * size.x : size.x / 2 + 384
}

/** Where it starts. */
function columnStart(): number {
  return composer.z - composer.x > 0.05 ? composer.x * size.x : size.x / 2 - 384
}

/** Where the newest rows of the conversation stand: right above the message box. */
function rowsTop(): number {
  return composer.w > 0.01 ? composer.w * size.y : 90
}

/** The hole hangs in the middle of the gutter to the right of the text, and grows there. */
function stage() {
  const end = columnEnd()
  const rest = max(size.x - end, 0)
  const room = work.room > 0.004 ? min(work.room * ROOM, rest) : rest
  const shadow = max(min(room * mix(0.108, 0.225, work.mass), size.y * 0.17), 34)

  // in a low window it hangs higher, clear of the display at the foot
  return { x: end + room / 2, y: max(size.y * 0.6, min(size.y * 0.72, 330 + shadow)), unit: shadow / RIM }
}

/** A place on the screen as the disk has it: its angle and distance about the hole. */
function polar(x: number, y: number) {
  const at = stage()
  const dx = (x - at.x) / at.unit
  const dy = (y - at.y) / at.unit
  const across = -(cos(ROLL) * dx + sin(ROLL) * dy)
  const up = cos(ROLL) * dy - sin(ROLL) * dx

  return { angle: atan(up, across), far: sqrt(across * across + up * up) }
}

/**
 * The stars on their way in. Each follows a spiral from where it set off to the disk's near
 * end, faster and faster, and the hole's tide draws it out into threads as it comes.
 */
function flights(across: number, up: number, point: number, onto: Rgb) {
  const far = sqrt(across * across + up * up)
  const angle = atan(up, across)

  for (let i = 0; i < COMETS; i++) {
    const c = state.at(vec2(i, 1))

    if (c.w > 0 && c.y > 0) {
      const s = c.y / FLY
      const turn = mod(-c.x, TAU)
      const sweep = turn < 0.6 ? turn + TAU : turn
      const gone = pow(s, 1.8)
      const behind = mod(c.x + sweep * gone - angle + 0.5, TAU) - 0.5
      const trail = gone - behind / sweep
      const f = clamp(trail, 0.0001, 1)
      const path = mix(c.w, ARRIVE, pow(f, 0.6))
      const slope = ((ARRIVE - c.w) * 0.6 * pow(f, -0.4)) / sweep
      const pace = sqrt(path * path + slope * slope)
      const off = (((far - path) * path) / pace) / point
      const along = (behind * pace) / point
      const isBehind = smoothstep(0, 0.3 * gone + 0.002, trail) * smoothstep(-3, 3, along)
      const torn = smoothstep(0.3, 1, s)
      const tail = max(along, 0) / mix(45, 330, s)
      const wide = mix(5, 9, torn) * (1 + tail * 1.5 * torn)
      const threads = mix(1, 0.35 + 1.1 * pow(0.5 + 0.5 * cos((off / wide) * 5.2 + tail * 3), 2), torn)
      const out = mix(c.w, ARRIVE, pow(max(gone, 0.0001), 0.6))
      const dx = (across - cos(c.x + sweep * gone) * out) / point
      const dy = (up - sin(c.x + sweep * gone) * out) / point
      const near = dx * dx + dy * dy
      const core = exp(-min(near / 22, 40)) * 5
      const glow = 1.6 / ((1 + near / 240) * (1 + near / 240))
      const stream = isBehind * exp(-min(tail, 40)) * exp(-min((off * off) / (wide * wide), 40)) * threads * 1.7
      const k = smoothstep(0, 0.1, s) * smoothstep(1, 0.84, s)
      const r = mod(c.z, 256) / 255
      const g = mod(floor(c.z / 256), 256) / 255
      const b = floor(c.z / 65536) / 255
      onto.r += k * ((stream + glow) * (r * 1.3 + 0.12) + core)
      onto.g += k * ((stream + glow) * (g * 1.3 + 0.12) + core)
      onto.b += k * ((stream + glow) * (b * 1.3 + 0.12) + core)
    }
  }
}

/** The poles lit: two beams along the disk's axis, with knots running out along them. */
function beams(across: number, up: number, since: number, hue: Rgb, onto: Rgb) {
  if (since < JETS) {
    const high = up < 0 ? -up : up
    const power = smoothstep(0, 0.4, since) * smoothstep(JETS, JETS * 0.5, since)
    const reach = since * 40
    const sway = sin(high * 0.3 - since * 3) * 0.007 * high
    const wide = 0.24 + 0.05 * high
    const q = (across - sway) / wide
    const heart = (across - sway) / (wide * 0.3)
    const knots = 0.72 + 0.28 * sin(high * 1.05 - since * 11)
    const k = power * smoothstep(1.5, 3.4, high) * smoothstep(reach + 3, reach - 3, high) * exp(-high / 11) * knots
    const body = exp(-min(q * q, 40)) * 1.1 * k
    const line = exp(-min(heart * heart, 40)) * 3.4 * k
    onto.r += body * (0.2 + hue.r) + line * 0.85
    onto.g += body * (0.32 + hue.g) + line * 0.95
    onto.b += body * (0.75 + hue.b) + line * 1.1
  }
}

/** How far the disk leans now. It rocks a little. */
function rocked(): number {
  return still > 0.5 ? ROLL : ROLL + 0.012 * sin(TAU * fract(time * 0.01114))
}

/** The ray through a place beside the hole, once the pointer has had its say. */
type Aim = { x: number; y: number; roll: number; nod: number }

/** The pointer is a small weight of its own, and a press a swell: both bend, neither lights. */
function pulled(px: number, py: number): Aim {
  const at = stage()
  const moves = still > 0.5 ? 0 : 1
  const x0 = (px - at.x) / at.unit
  const y0 = (py - at.y) / at.unit
  let x = x0
  let y = y0
  let lean = 0
  let nod = 0
  let pushX = 0
  let pushY = 0

  for (const q of pointers) {
    if (q.down < 0.5) {
      const here = moves * smoothstep(0, 0.7, q.age) * smoothstep(0.6, 0, q.gone)
      const mx = x0 - (q.at.x - at.x) / at.unit
      const my = y0 - (q.at.y - at.y) / at.unit
      const apart = mx * mx + my * my
      const weight = ((0.085 * here) / (apart + 0.1)) * exp(-min(apart * 0.35, 40))
      x -= mx * weight
      y -= my * weight
      lean += here * (q.where.x - 0.5)
      nod += here * (q.where.y - 0.5)
    } else {
      const offX = px - q.at.x
      const offY = py - q.at.y
      const far = sqrt(offX * offX + offY * offY) + 1
      const crest = (far - q.age * 760) / 130
      const swellBy = (0.16 * moves * exp(-min(crest * crest, 40)) * smoothstep(0, 0.12, q.age) *
        exp(-min(q.age * 1.7, 40)) * smoothstep(1, 0.6, q.age)) / far
      // the newest press takes over from the last, so that pressing fast never flickers
      const takes = smoothstep(0, 0.25, q.age)
      pushX = mix(pushX, offX * swellBy, takes)
      pushY = mix(pushY, offY * swellBy, takes)
    }
  }

  return { x: x + pushX, y: y + pushY, roll: rocked() + clamp(lean, -0.5, 0.5) * 0.05, nod: clamp(nod, -0.5, 0.5) }
}

/** How far a point is from the front of the wave that a finished turn sends across the window. */
function rippleAt(x: number, y: number, since: number): number {
  const at = stage()

  return sqrt(x * x + y * y) * at.unit - since * 900 - 40
}

/**
 * Where a ray comes from in the end: how far off the hole it aims, `b`, on which side of it,
 * and its place in the sky. The wave of a finished turn bends it first.
 */
function sight(aim: Aim, ripple: number, since: number) {
  const at = stage()
  const away = sqrt(aim.x * aim.x + aim.y * aim.y) + 0.001
  const swept = ((still > 0.5 ? 0 : 1) * exp(-min((ripple * ripple) / 4900, 40)) * smoothstep(2.6, 0.2, since) * 26) / (at.unit * away)
  const x = aim.x * (1 - swept)
  const y = aim.y * (1 - swept)
  // mirrored, so that the side that comes at us, the bright one, is the one away from the text
  const rx = -(cos(aim.roll) * x + sin(aim.roll) * y)
  const ry = cos(aim.roll) * y - sin(aim.roll) * x
  const wide = max(sqrt(rx * rx + ry * ry), 0.0001)
  const b = min(wide, 40)
  const sx = rx / wide
  const sy = ry / wide
  // the sky keeps its own scale however big the hole is
  const out = ((wide * 0.062 - turnOf(max(b, RIM)) * 0.34) * at.unit) / 159

  return { b, sx, sy, qx: sx * out, qy: sy * out }
}

/**
 * How open the window is at a point: 1 beside the text to its right, less to its left and at
 * the foot, where the display stands, and 0 under the text.
 */
function openness(x: number, y: number): number {
  const right = smoothstep(columnEnd() - 200, columnEnd() + 240, x)
  const left = smoothstep(columnStart() + 160, columnStart() - 280, x)

  return max(right * mix(0.42, 1, smoothstep(170, 430, y)), left * 0.55)
}

/** A place in the sky along the Milky Way and across it, and how far the night has drifted. */
function skyward(qx: number, qy: number) {
  return {
    t: (qx * LANE_X + qy * LANE_Y) / WRAP,
    over: fract((qy * LANE_X - qx * LANE_Y) / WRAP + 0.47),
    // the nearer a thing, the faster it goes by; all of them come round together
    drift: still > 0.5 ? 0 : fract(time * DRIFT),
  }
}

/** What flies in and what shoots out. All of it glows, so few points are plenty. */
const lights = buffer({ scale: 0.4, float: 16 }, p => {
  const at = stage()
  const roll = rocked()
  const x = (p.point.x - at.x) / at.unit
  const y = (p.point.y - at.y) / at.unit
  const across = -(cos(roll) * x + sin(roll) * y)
  const up = cos(roll) * y - sin(roll) * x
  const beam = rgb(0, 0, 0)
  const sum = rgb(0, 0, 0)
  beams(across, up, state.at(vec2(0, 0)).z, rgb(work.r, work.g, work.b), beam)
  flights(across, up, 1 / at.unit, sum)
  // the display stands at the foot of the gutter: the lower beam ends above it
  const clear = smoothstep(310, 500, p.point.y)

  return vec4(sum.r + beam.r * clear, sum.g + beam.g * clear, sum.b + beam.b * clear, 1)
})

/** The unshaded scene, in linear light. */
const hole = buffer({ float: 16 }, p => {
  const at = stage()
  const ages = state.at(vec2(0, 0))
  const mood = {
    since: ages.y, heat: burn(), tint: smoothstep(0.36, 0.5, work.heat), hue: rgb(work.r, work.g, work.b),
  }
  const moves = still > 0.5 ? 0 : 1
  const aim = pulled(p.point.x, p.point.y)
  const ripple = rippleAt((p.point.x - at.x) / at.unit, (p.point.y - at.y) / at.unit, ages.y)
  // the wave carries a thin light of its own
  const front = moves * exp(-min((ripple * ripple) / (ripple > 0 ? 60 : 1500), 40)) * smoothstep(2.4, 0, ages.y)
  const { b, sx, sy, qx, qy } = sight(aim, ripple, ages.y)
  const tilt = 1.395 - aim.nod * 0.16 + moves * 0.02 * sin(TAU * fract(time * 0.01751))
  const ci = cos(tilt)
  const si = sin(tilt)
  const first = atan(ci, -sy * si)
  const path = orbits.sample(vec2(columnOf(b), first / PI))
  const sum = rgb(0, 0, 0)
  let through = 1

  // a ray meets the disk's plane every half turn: first the disk itself, bent up over the top,
  // then its underside, seen below and squeezed, for which a small blur of the skin will do.
  // Later images are thinner than the rim's own ring.
  for (let k = 0; k < 2; k++) {
    const turned = first + k * PI
    const u = k === 0 ? path.x : path.y
    const r = 1 / clamp(u, 0.05, 1)
    const px = r * sin(turned) * sx
    const py = r * (cos(turned) * si - sin(turned) * sy * ci)
    // how many texels of the skin a pixel spans: 163 a unit of angle, 374 a unit of log distance
    const blur = log(max((max(fwidth(px), fwidth(py)) / r) * 220, 1)) * 1.442695

    if (u > 1 / OUTER && u < 1 / INNER && through > 0.004) {
      const f = fire(r, atan(py, px), sx * b * si, k === 0 ? blur : max(blur, 3), mood)
      const share = through * (k === 0 ? 1 : 0.9)
      sum.r += share * f.r
      sum.g += share * f.g
      sum.b += share * f.b
      through *= 1 - f.cover
    }
  }
  // the disk hides the night, but not what glows before it
  const glow = lights.sample(p.uv)

  if (b > RIM) {
    const sky = through * smoothstep(RIM, RIM + 0.5, b)
    const spread = max(fwidth(qx), fwidth(qy))
    const open = openness(p.point.x, p.point.y)
    const { t, over, drift } = skyward(qx, qy)
    const gas = gasAt(t + drift * 8, over, spread)
    // it glows round the hole and stays low where the text is, and the fire lights what is near it
    const lit = mix(0.5, 1.7, open)
    const near = exp(-min(b / 7, 40)) * mood.heat * 2
    // under the text only its brightest places are held back, so that loose words read everywhere
    const held = 1 / (1 + max(gas.r, max(gas.g, gas.b)) * 7 * max(1 - open * 2.2, 0))
    gas.r *= held * (lit + near * work.r)
    gas.g *= held * (lit + near * work.g)
    gas.b *= held * (lit + near * work.b)
    const seen = rgb(0, 0, 0)
    // the galaxy itself is made of stars: a fine dust of them, only where it shines
    scatter(fract(t + drift * 8), over, 420, 733, spread, min(9 * gas.g, 2.2), seen)
    scatter(fract(t + drift * 8), over, 200, 11, spread, 1.7, seen)
    scatter(fract(t + drift * 9), over, 76, 401, spread, 4.2, seen)
    const lamps = rgb(0, 0, 0)
    beacons(fract(t + drift * 11), over, spread, lamps)
    // stars crowd where the galaxy shines, and dust hides them as it hides the galaxy
    const sharp = sky * mix(0.55, 1.1, open) * min(0.34 + 5.5 * gas.r, 1.6)
    const bright = sky * mix(0.22, 1, open)
    sum.r += gas.r * sky + seen.r * sharp + lamps.r * bright
    sum.g += gas.g * sky + seen.g * sharp + lamps.g * bright
    sum.b += gas.b * sky + seen.b * sharp + lamps.b * bright
  }
  // the light that all but fell in: a hair-thin ring on the shadow's edge
  const off = (b - RIM * 1.004) / 0.017
  const ring = exp(-min(off * off, 40)) * (0.5 + 0.5 * smoothstep(1, -1, sx)) * mix(0.35, 1, mood.heat)
  const light = front * (b > RIM ? 0.2 : 0)
  sum.r += ring * mix(1.25, mood.hue.r * (mood.hue.r * 1.1 + 0.15), mood.tint)
  sum.g += ring * mix(0.6, mood.hue.g * (mood.hue.g * 1.1 + 0.15), mood.tint)
  sum.b += ring * mix(0.22, mood.hue.b * (mood.hue.b * 1.1 + 0.15), mood.tint)
  sum.r += light * (0.25 + mood.hue.r)
  sum.g += light * (0.25 + mood.hue.g)
  sum.b += light * (0.25 + mood.hue.b)
  sum.r += glow.x
  sum.g += glow.y
  sum.b += glow.z

  return vec4(max(sum.r, 0), max(sum.g, 0), max(sum.b, 0), 1)
})

/** What shines enough to spill over, small, with every blur of it down to nothing. */
const spill = buffer({ scale: 0.25, float: 16, filter: 'mipmap' }, p => {
  const ex = 0.3 / spillWidth()
  const ey = 0.3 / spillHeight()
  const a = hole.sample(vec2(p.uv.x - ex, p.uv.y - ey))
  const b = hole.sample(vec2(p.uv.x + ex, p.uv.y - ey))
  const c = hole.sample(vec2(p.uv.x - ex, p.uv.y + ey))
  const d = hole.sample(vec2(p.uv.x + ex, p.uv.y + ey))
  const r = (a.x + b.x + c.x + d.x) / 4
  const g = (a.y + b.y + c.y + d.y) / 4
  const l = (a.z + b.z + c.z + d.z) / 4
  const keep = smoothstep(0.15, 1.1, max(r, max(g, l)))

  return vec4(r * keep, g * keep, l * keep, 1)
})

function spillWidth(): number {
  return max(size.x * 0.25, 1)
}

function spillHeight(): number {
  return max(size.y * 0.25, 1)
}

/** One blur of the spill, smoothed so that its coarse texels never show. */
function soft(x: number, y: number, lod: number, gain: number, onto: Rgb) {
  const ex = pow(2, lod) / spillWidth()
  const ey = pow(2, lod) / spillHeight()

  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const share = ((i === 0 ? 2 : 1) * (j === 0 ? 2 : 1) * gain) / 16
      const c = spill.sample(vec2(x + i * ex, y + j * ey), lod)
      onto.r += c.x * share
      onto.g += c.y * share
      onto.b += c.z * share
    }
  }
}

/** All the blurs together. Nothing in them is sharp, so a quarter of the points is plenty. */
const bloom = buffer({ scale: 0.25, float: 16 }, p => {
  const sum = rgb(0, 0, 0)
  soft(p.uv.x, p.uv.y, 1, 0.15, sum)
  soft(p.uv.x, p.uv.y, 2.5, 0.16, sum)
  soft(p.uv.x, p.uv.y, 4, 0.14, sum)
  soft(p.uv.x, p.uv.y, 5.5, 0.1, sum)

  return vec4(sum.r, sum.g, sum.b, 1)
})

/** Light to screen: bright things roll off instead of clipping. */
function shown(light: number): number {
  return pow(max(1 - exp(-light * 0.8), 0), 1 / 2.2)
}

const view = picture(p => {
  const veil = work.room < 0 ? 0.74 : 0
  const { x, y } = p.uv
  const c = hole.at(p.cell)
  const more = bloom.sample(p.uv)
  const edge = 1 - 0.35 * ((x - 0.5) * (x - 0.5) + (y - 0.5) * (y - 0.5))
  // a grain under one step of brightness keeps the dark gradients from banding
  const speck = (fract(52.9829189 * fract(p.pixel.x * 0.06711056 + p.pixel.y * 0.00583715)) - 0.5) / 255

  return vec4(
    clamp(mix(shown(c.x + more.x) * edge, 0.047, veil) + speck, 0, 1),
    clamp(mix(shown(c.y + more.y) * edge, 0.059, veil) + speck, 0, 1),
    clamp(mix(shown(c.z + more.z) * edge, 0.11, veil) + speck, 0, 1),
    1,
  )
})

export default shader({ fps: 60, passes: [orbits, weave, night, grain, state, skin, lights, hole, spill, bloom, view] })
