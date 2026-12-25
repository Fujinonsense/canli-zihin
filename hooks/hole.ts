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
  mix, mod, picture, pointers, pow, px, shader, shapes, sin, size, smoothstep, sqrt, still,
  table, time, unsigned, values, vec2, vec4,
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
const HELD = 3 // how firmly its fire is held back behind the text
const TURNOVER = 26 // the disk's grain is worn by the shear, and laid anew, over this long
const COMETS = 8
const FLY = 1.7 // seconds a star takes from the text to the disk
const FALL = 5.2 // ...and then down the disk into the hole
const LIFE = FLY + FALL
const ARRIVE = 5.8 // where on the disk it lands
const ROLL = 0.24 // how far the disk leans, its bright side up and away from the text
const ROOM = 2400 // points of gutter that `room` holds as 1
const FULL = 740 // points: a message box narrower than this fills its chat, and has no gutter
const SLIT = 24 // points of gutter there are then
const GLIDE = 300 // points a second the hole moves at most...
const DIMMED = 12 // ...and how firmly its fire is held back then
const JETS = 4.4 // seconds the poles stay lit
const REST = 0.5 // a press this soon after the last throws no star: many at once would flicker
const DRIFT = 0.00042 // a night a second; after a whole one the same sky is back
const SPAN = 1.7105 // log(OUTER / INNER): the disk is laid flat by the log of the distance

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

/** Noise as `cloud` has it, but with its own count of cells along and up: it tiles both ways. */
function fibre(x: number, y: number, along: number, up: number, layers: number, salt: number): number {
  let sum = 0
  let all = 0
  let share = 0.5
  let fine = 1

  for (let n = 0; n < layers; n++) {
    const i = floor(x * along * fine)
    const j = floor(y * up * fine)
    const i0 = mod(i, along * fine)
    const j0 = mod(j, up * fine)
    const i1 = mod(i + 1, along * fine)
    const j1 = mod(j + 1, up * fine)
    const s = swell(x * along * fine - i)
    const low = mix(dice(i0, j0, 65536, salt + n), dice(i1, j0, 65536, salt + n), s)
    const high = mix(dice(i0, j1, 65536, salt + n), dice(i1, j1, 65536, salt + n), s)
    sum += share * mix(low, high, swell(y * up * fine - j))
    all += share
    share *= 0.55
    fine *= 2
  }

  return sum / all
}

const BOLT = 2.4 // hole radii until the fine strands of the weave come round again, going out

/**
 * The disk's weave as it is laid, straight: long strands along the orbits. Each orbit then runs
 * at its own pace when the disk looks it up. First the broad bands of the whole disk, then the
 * fine strands and the threads, a bolt of them that is laid again and again, four to a turn:
 * so few texels hold a strand for every point of the screen. The bands hide that it repeats.
 */
const weave = buffer({ size: [320, 320], filter: 'mipmap', wrap: 'repeat', once: true }, p => {
  const { x, y } = p.uv

  return vec4(
    cloud(x, log(distanceAt(y)) * 0.55 + 0.13, 8, 6, 1),
    fibre(x, y, 8, 9, 5, 20),
    fibre(x + 0.3, y, 8, 48, 2, 60),
    1,
  )
})

const POINT = 0.00039 // sky units to a point of the window, far from the hole
const TILE = 2048 // points until the night comes round again, both ways
const WRAP = TILE * POINT // ...and in sky units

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
 * One sheet of stars, at most one to a cell of the sky and well inside it, so that no texel looks
 * further than its own. Few are bright and most are faint, as in any true sky. Its light, and hue.
 */
function scatter(x: number, y: number, cells: number, salt: number) {
  const i = floor(x * cells)
  const j = floor(y * cells)
  const h = rolled(i, j, salt)
  const rank = unsigned(int(h & 1023)) / 1023
  const broad = 0.6 + 0.35 * rank * rank
  const dx = ((x * cells - i - 0.2 - (0.6 * unsigned(int((h >>> 10) & 127))) / 127) * TILE) / (GRAIN * cells)
  const dy = ((y * cells - j - 0.2 - (0.6 * unsigned(int((h >>> 17) & 127))) / 127) * TILE) / (GRAIN * cells)
  const fourth = rank * rank * rank * rank

  return {
    light: exp(-min((dx * dx + dy * dy) / (2 * broad * broad), 40)) * fourth * (0.05 + 0.95 * fourth * fourth * fourth),
    hue: unsigned(int(h >>> 24)) / 255,
  }
}

/**
 * The Milky Way, laid flat: across runs along its plane, up is off it. Clouds of stars too many
 * to tell apart, glowing gas, and the dust before them that reddens and hides both. Made once.
 * Held as its square root, which eight bits carry without visible steps. The odd seeds are the
 * ones, of many thousands, that hang its clouds well about the hole and the text.
 */
const night = buffer({ size: [896, 896], filter: 'mipmap', wrap: 'repeat', once: true }, p => {
  const { x, y } = p.uv
  const wx = cloud(x, y, 3, 5, 57344) - 0.5
  const wy = cloud(x + 0.37, y + 0.37, 3, 5, 57350) - 0.5
  const s = (y - 0.5) * WRAP + (cloud(x, 0.3, 2, 3, 47498) - 0.5) * 0.13
  const core = plane(s, 0.07 + 0.09 * cloud(x, 0.7, 3, 3, 39063))
  const halo = plane(s, 0.22)
  const lump = cloud(x + wx * 0.24, y + wy * 0.24, 6, 7, 39239)
  const swarm = smoothstep(0.32, 0.72, lump)
  const stars = core * (0.24 + 1.4 * swarm * swarm)
  const fringe = halo * lump
  // dust: the great rift along the plane, and veins of it all through the star clouds
  const veins = threads(x + wx * 0.24, y * 2 + wy * 0.5, 4, 8, 41225)
  const smoke = cloud(x + wx * 0.36, y * 2 + wy * 0.66, 3, 8, 42606)
  const rift = smoothstep(0.44, 0.6, smoke + 0.15 * plane(s - 0.012, 0.026) - 0.04)
  const dust = rift * (0.35 + 1.5 * veins) * (0.25 + 0.75 * halo) * 1.7 + smoothstep(0.5, 0.85, veins) * 1.3 * core
  // gas: rose where it burns of itself, teal where it only throws back the light of stars
  const wisps = threads(x - wx * 0.45, y - wy * 0.45, 6, 7, 55808)
  const burning = max(cloud(x - wx * 0.6 + 0.2, y - wy * 0.6 + 0.2, 3, 7, 22449) - 0.53, 0) * 3.4
  const pale = max(cloud(x + wx * 0.6 + 0.6, y + wy * 0.6 + 0.6, 2, 7, 11178) - 0.47, 0) * 2.6
  const rose = burning * burning * (0.12 + 2.2 * wisps * wisps * wisps) * (0.3 + 0.9 * halo)
  const teal = pale * pale * (0.2 + 1.7 * wisps * wisps) * (0.55 + 0.55 * halo)

  return vec4(
    sqrt((stars * 0.36 + fringe * 0.02 + rose * 1.2 + teal * 0.02) * exp(-1.1 * dust) + 0.0016),
    sqrt((stars * 0.272 + fringe * 0.026 + rose * 0.15 + teal * 0.3) * exp(-1.65 * dust) + 0.0021),
    sqrt((stars * 0.2 + fringe * 0.055 + rose * 0.42 + teal * 0.66) * exp(-2.1 * dust) + 0.0068),
    1,
  )
})

const GRAIN = 2 // how many times the grain goes round the sky: a texel of it to a point

/**
 * What the night alone is too coarse for: something for every point of the screen. First the
 * stars too faint to be drawn one by one, a fine dust of them and then a sparser sheet, both as
 * square roots, and their hue; last, how thin the gas is, in bright threads, billows and veins.
 */
const grain = buffer({ size: [1024, 1024], filter: 'mipmap', wrap: 'repeat', once: true }, p => {
  const { x, y } = p.uv
  const wx = cloud(x, y, 7, 4, 131) - 0.5
  const wy = cloud(x + 0.41, y + 0.41, 7, 4, 137) - 0.5
  const bright = smoothstep(0.2, 0.85, threads(x + wx * 0.18, y + wy * 0.18, 12, 7, 149))
  const billow = smoothstep(0.25, 0.75, cloud(x - wx * 0.22, y - wy * 0.22, 19, 6, 163))
  const dark = smoothstep(0.35, 0.9, threads(x + wy * 0.25, y + wx * 0.25, 9, 7, 173))
  const dust = scatter(x, y, 140, 733)
  const sheet = scatter(x, y, 67, 11)

  return vec4(
    sqrt(dust.light),
    sqrt(sheet.light),
    dust.light > sheet.light ? dust.hue : sheet.hue,
    // what is thin lets more light through
    ((bright - 0.39) * 1.1 + (billow - 0.54) * 0.75 - (dark - 0.22) * 0.75) * 0.4 + 0.5,
  )
})

// ---------------------------------------------------------------------------------------
// what moves: one small buffer, stepped with the clock
// ---------------------------------------------------------------------------------------

const LANE_X = 0.85 // which way the Milky Way runs, as the sky has it: down to the right, across the disk
const LANE_Y = 0.527
const PACE = 12 // nights the sky goes round in one whole drift
const HERE = 0.456 // how far across the Milky Way the hole hangs
const START = 0.295 // ...and how far along it, at first

// Bottom row: 0 the disk's flow, then the ages of the last wave, the last jets and the last star
// thrown in; 1 the next star's slot, then `beat` and `heat` as they were, `heat` plus 1 so that 0
// means a fresh start; 2 how the disk is held, how much of the hole the text has, and whether it is
// on its way; 3 where the hole hangs, and how far from it the last wave has come; 4 which way the
// Milky Way runs on the screen, in nights a point, how far it has drifted, and how brightly that wave
// shines. Top row: a star a texel, as its angle, its age (0 for none), its colour and, until it
// lands, how far out it set off.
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
  const pose = posed()

  if (column < 2.5) {
    const goal = stage()
    const at = hung()
    const offX = goal.x - at.x
    const offY = goal.y - at.y
    const flies = smoothstep(20, 160, sqrt(offX * offX + offY * offY))

    return isNew || still > 0.5 ? vec4(pose.roll, pose.tilt, goal.tucked, 0) :
      vec4(pose.roll, pose.tilt, mix(kept.z, goal.tucked, 1 - exp(-tick * 2)), mix(kept.w, flies, 1 - exp(-tick * 7)))
  }
  if (column < 3.5) {
    const goal = stage()
    const goX = goal.x - kept.x
    const goY = goal.y - kept.y
    // it glides to a new place, and is there at once when it starts or may not move
    const step = isNew || still > 0.5 ? 1 :
      min(1 - exp(-tick * 2.2), (GLIDE * tick) / (sqrt(goX * goX + goY * goY) + 0.001))

    return vec4(
      mix(kept.x, goal.x, step), mix(kept.y, goal.y, step), mix(kept.z, goal.unit, step), ages.y * 900 + 40,
    )
  }

  return vec4(
    -(cos(pose.roll) * LANE_X + sin(pose.roll) * LANE_Y) / TILE,
    (cos(pose.roll) * LANE_Y - sin(pose.roll) * LANE_X) / TILE,
    fract(drifted() * PACE + START),
    (still > 0.5 ? 0 : 0.2) * smoothstep(2.4, 0, ages.y),
  )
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

const BRIGHT = 1.7 // the heat past which the fire's colour no longer changes

/**
 * What the disk's pixels would all work out again: below, the colour of the fire by its heat, up
 * to BRIGHT; above, by the log of the distance, where the disk is, how hot it is there and how
 * bright, and the wave that a finished turn sends out through it.
 */
const fuel = buffer({ size: [256, 2], float: 16 }, p => {
  const burning = burn()

  if (p.cell.y < 0.5) {
    const x = p.uv.x * BRIGHT
    const c = blend(ember(x), dyed(x, rgb(work.r, work.g, work.b)), smoothstep(0.36, 0.5, work.heat) * 0.9)

    return vec4(c.r, c.g, c.b, 1)
  }
  const r = distanceAt(p.uv.x)
  const since = state.at(vec2(0, 0)).y
  const edge = smoothstep(INNER, INNER + 0.5, r) * smoothstep(OUTER, OUTER * 0.42, r)
  const crest = (r - INNER - since * 8) / 0.9

  return vec4(
    edge,
    pow(INNER / r, 0.72) * mix(0.84, 1.04, burning),
    mix(0.5, 0.86, burning) * (1 + 0.3 * work.fever) * edge * pow(INNER / r, 0.35) * 1.25,
    exp(-min(crest * crest, 40)) * edge * max(1 - since / 1.7, 0) * 1.6,
  )
})

/** The weave as it is laid: the broad bands, and the strands in them, bent a little by the bands. */
function laid(turn: number, r: number, up: number, lod: number): number {
  const broad = weave.sample(vec2(turn, up), max(lod - 1.5, 0)).x
  const fine = weave.sample(vec2(turn * 4 + broad * 0.1, r / BOLT), lod)

  return broad * 0.62 + fine.y * 0.3 + fine.z * 0.16
}

/**
 * How far the weave stands out at a place on the disk. What orbits nearer runs ahead, so two lays
 * of it, each worn by that shear for TURNOVER seconds, take turns: one is at its best while the
 * other is laid anew. `early` is how far along the first of them is.
 */
function woven(turn: number, r: number, up: number, early: number, lod: number): number {
  const share = 1 - 2 * (early > 0.5 ? early - 0.5 : 0.5 - early)
  const rest = 1 - share
  const pace = (1.9 * TURNOVER) / (TAU * r * sqrt(r))
  const mixed = laid(turn + pace * (early - 0.5), r, up, lod) * share +
    laid(turn + 0.334 + pace * (fract(early + 0.5) - 0.5), r, up, lod) * rest

  return (mixed - 0.54) / sqrt(share * share + rest * rest)
}

/**
 * The light of the fallen stars on the disk laid flat, and last how much of it is their heads:
 * those outshine the weave, and the tails run along its strands.
 */
const wake = buffer({ size: [256, 128], float: 16, wrap: 'repeat' }, p => {
  const angle = p.uv.x * TAU
  const r = distanceAt(p.uv.y)
  const light = rgb(0, 0, 0)
  let heads = 0
  let all = 0.0001

  for (let i = 0; i < COMETS; i++) {
    const c = state.at(vec2(i, 1))

    if (c.y > FLY - 0.3) {
      const down = max(c.y - FLY, 0)
      const behind = mod(angle - (c.w > 0 ? 0 : c.x) + 1.2, TAU) - 1.2
      const tail = max(behind, 0)
      const path = radiusOf(down) + behind * 0.3
      const off = (r - path) / ((0.045 + 0.026 * path) * mix(1, 0.45, clamp(behind / 3.5, 0, 1)))
      const ahead = (min(behind, 0) * path) / 0.34
      const k = exp(-min(off * off + ahead * ahead, 40)) * smoothstep(FLY - 0.3, FLY + 0.5, c.y) *
        clamp((LIFE - c.y) / 0.8, 0, 1) * 1.25
      const long = k * exp(-tail * 0.95)
      const head = k * 1.7 * exp(-min(tail * tail * path * path * 3, 40))
      light.r += (long + head) * ((mod(c.z, 256) / 255) * 1.3 + 0.1)
      light.g += (long + head) * ((mod(floor(c.z / 256), 256) / 255) * 1.3 + 0.1)
      light.b += (long + head) * ((floor(c.z / 65536) / 255) * 1.3 + 0.1)
      heads += head
      all += long + head
    }
  }

  return vec4(light.r, light.g, light.b, heads / all)
})

/**
 * The disk's light at distance `r` and `turn` round it, as the eye gets it: what comes at us is
 * bluer and brighter, what climbs out from near the hole is redder and dimmer.
 */
function fire(r: number, turn: number, toward: number, early: number, lod: number) {
  const up = log(r / INNER) / SPAN
  const thread = woven(turn, r, up, early, lod)
  const body = smoothstep(-0.17, 0.2, thread)
  const strand = smoothstep(0.02, 0.24, thread)
  const there = fuel.sample(vec2(up, 0.75))
  const lit = wake.sample(vec2(turn, up))
  const shade = mix(0.35 + 0.9 * strand, 1, lit.w)
  const shift = sqrt(max(1 - 1.5 / r, 0.05)) / max(1 + sqrt(0.5 / (r * r * r)) * toward, 0.05)
  const heat = there.y * mix(1, shift, 0.85) * 1.22 + strand * 0.14 - 0.06
  const colour = fuel.sample(vec2(heat / BRIGHT, 0.25))
  const strong = pow(shift, 1.3)
  const glow = ((0.12 + 1.05 * body + 0.9 * strand * strand) * shift * shift * shift * there.z) / strong
  const held = glow / (1 + 0.42 * glow * max(colour.x, max(colour.y, colour.z)))
  const boost = there.x * strong * 2.1 * shade
  const cover = max(
    clamp(there.x * (0.45 + 0.6 * body), 0, 0.985),
    min(max(lit.x, max(lit.y, lit.z)) * shade * 0.4, 0.98),
  )
  const wave = there.w * (0.4 + body)

  return {
    r: colour.x * held + lit.x * boost + wave * 0.55,
    g: colour.y * held + lit.y * boost + wave,
    b: colour.z * held + lit.z * boost + wave * 0.8,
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

/**
 * Where the hole is bound for: the middle of the gutter to the right of the text, where it grows.
 * A panel opened beside the chat takes that gutter away. Then the hole comes in behind the text,
 * as far as it must to stay whole, and roams there: the words have bubbles of their own, and it
 * shows between them. `tucked` is how much of it the text has: 0 in a wide gutter, 1 without one.
 */
function stage() {
  const end = columnEnd()
  const wide = end - columnStart()
  const rest = max(size.x - end, 0)
  const room = wide < FULL ? min(SLIT, rest) : work.room > 0.004 ? min(work.room * ROOM, rest) : rest
  const shadow = max(min(room * mix(0.108, 0.225, work.mass), size.y * 0.17), mix(40, 72, work.mass))
  const half = 2.2 * shadow
  const tucked = clamp(1 - room / (2 * half), 0, 1)
  const roams = still > 0.5 ? 0 : tucked

  return {
    x: end + room - max(room / 2, half) - roams * wide * 0.15 * (1 - cos(TAU * fract(time * 0.0127))),
    tucked,
    // in a low window it hangs higher, clear of the display at the foot
    y: max(size.y * 0.6, min(size.y * 0.72, 330 + shadow)) + roams * size.y * 0.15 * sin(TAU * fract(time * 0.0171)),
    unit: shadow / RIM,
  }
}

/** A place on the screen as the disk has it: its angle and distance about the hole. */
function polar(x: number, y: number) {
  const at = hung()
  const dx = (x - at.x) / at.unit
  const dy = (y - at.y) / at.unit
  const across = -(cos(ROLL) * dx + sin(ROLL) * dy)
  const up = cos(ROLL) * dy - sin(ROLL) * dx

  return { angle: atan(up, across), far: sqrt(across * across + up * up) }
}

/** How far the night has drifted, in all of them. */
function drifted(): number {
  return still > 0.5 ? 0 : fract(time * DRIFT)
}

/** How far the disk leans now. It rocks a little. */
function rocked(): number {
  return still > 0.5 ? ROLL : ROLL + 0.012 * sin(TAU * fract(time * 0.01114))
}

/** How the disk is held: how far it leans on the screen, and how far it is tipped away from us. */
function posed() {
  let lean = 0
  let nod = 0

  for (const q of pointers) {
    if (q.down < 0.5) {
      const here = still > 0.5 ? 0 : smoothstep(0, 0.7, q.age) * smoothstep(0.6, 0, q.gone)
      lean += here * (q.where.x - 0.5)
      nod += here * (q.where.y - 0.5)
    }
  }

  return {
    roll: rocked() + clamp(lean, -0.5, 0.5) * 0.05,
    tilt: 1.395 - clamp(nod, -0.5, 0.5) * 0.16 + (still > 0.5 ? 0 : 0.02 * sin(TAU * fract(time * 0.01751))),
  }
}

/**
 * The stage as `state` keeps it, for all that is worked out for a pixel: where the hole hangs, how
 * many points its radius is, and how far off it the wave of a finished turn has come. Said within
 * its bounds: a look at the night costs a third when it is known that its place moves smoothly
 * across the screen.
 */
function hung() {
  const c = state.at(vec2(3, 0))

  return { x: clamp(c.x, 0, 8000), y: clamp(c.y, 0, 8000), unit: clamp(c.z, 10, 160), wave: c.w }
}

/**
 * How far, in hole radii, a point's ray is pushed aside before the hole has it. A pointer is a
 * small weight of its own, a press a swell, and a finished turn sends a wave across the window:
 * all of them bend, none of them lights. Nothing here is sharp, so few points are plenty.
 */
const pull = buffer({ scale: 0.2, float: 16 }, p => {
  const at = hung()
  const moves = still > 0.5 ? 0 : 1
  const x0 = (p.point.x - at.x) / at.unit
  const y0 = (p.point.y - at.y) / at.unit
  let x = 0
  let y = 0
  let pushX = 0
  let pushY = 0

  for (const q of pointers) {
    const offX = p.point.x - q.at.x
    const offY = p.point.y - q.at.y
    const apart = offX * offX + offY * offY

    if (q.down < 0.5) {
      const near = apart / (at.unit * at.unit)
      const weight = (0.085 * moves * smoothstep(0, 0.7, q.age) * smoothstep(0.6, 0, q.gone) *
        exp(-min(near * 0.35, 40))) / ((near + 0.1) * at.unit)
      x += offX * weight
      y += offY * weight
    } else {
      const far = sqrt(apart) + 1
      const crest = (far - q.age * 760) / 130
      const swellBy = (0.16 * moves * exp(-min(crest * crest, 40)) * smoothstep(0, 0.12, q.age) *
        exp(-min(q.age * 1.7, 40)) * smoothstep(1, 0.6, q.age)) / far
      // the newest press takes over from the last, so that pressing fast never flickers
      const takes = smoothstep(0, 0.25, q.age)
      pushX = mix(pushX, offX * swellBy, takes)
      pushY = mix(pushY, offY * swellBy, takes)
    }
  }
  const since = state.at(vec2(0, 0)).y
  const away = sqrt(x0 * x0 + y0 * y0) * at.unit
  const ripple = away - at.wave
  const swept = (26 * moves * exp(-min((ripple * ripple) / 4900, 40)) * smoothstep(2.6, 0.2, since)) / (away + 1)

  return vec4(x - pushX + x0 * swept, y - pushY + y0 * swept, 0, 1)
})

const BEND = 5.484 // how much more than its true turn a ray is bent, so that the sky shows it

/** The place in the sky, in hole radii from straight behind the hole, that a ray `b` off it sees. */
function seenAt(b: number): number {
  return b - turnOf(max(b, RIM)) * BEND
}

/** ...and the ray that sees a place there: the inverse, by three steps of Newton's. */
function aimedAt(place: number): number {
  let b = 0.5 * place + sqrt(0.25 * place * place + 2 * BEND)

  for (let i = 0; i < 3; i++) {
    const miss = seenAt(b) - place
    const slope = (seenAt(b + 0.02) - seenAt(b)) / 0.02
    b = max(b - miss / max(slope, 1), RIM + 0.02)
  }

  return b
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

/**
 * The hole's hold on the sky, as smooth as the above: how far a point is moved along the Milky Way
 * and across it, in nights; then how far off the hole its ray aims, and how open the window is.
 */
const lens = buffer({ scale: 0.2, float: 16 }, p => {
  const at = hung()
  const bent = pull.at(p.cell)
  const way = heading()
  const x0 = (p.point.x - at.x) / at.unit
  const y0 = (p.point.y - at.y) / at.unit
  const x = x0 - bent.x
  const y = y0 - bent.y
  const b = max(sqrt(x * x + y * y), 0.01)
  const k = seenAt(b) / b
  const dx = (x * k - x0) * at.unit
  const dy = (y * k - y0) * at.unit

  return vec4(
    clamp(dx * way.x + dy * way.y, -0.5, 0.5),
    clamp(dx * way.y - dy * way.x, -0.5, 0.5),
    b,
    openness(p.point.x, p.point.y),
  )
})

/** The thin light that the wave of a finished turn carries, `ripple` points past its crest. */
function frontOf(ripple: number): number {
  return state.at(vec2(4, 0)).w * exp(-min((ripple * ripple) / (ripple > 0 ? 60 : 1500), 40))
}

const REACH = 0.16 // of a night, how far the hole may move a point there
const CLOSE = 0.08 // ...and in the grain, which is finer

/** Which way the Milky Way runs on the screen, in nights a point, and how far it has drifted. */
function heading() {
  const c = state.at(vec2(4, 0))

  return { x: clamp(c.x, -1 / TILE, 1 / TILE), y: clamp(c.y, -1 / TILE, 1 / TILE), z: clamp(c.z, 0, 1) }
}

/** The night behind everything, bent round the hole. */
const hole = buffer({ float: 16 }, p => {
  const at = hung()
  const way = heading()
  const bent = lens.sample(p.uv)
  const b = bent.z
  const open = bent.w
  const x = p.point.x - at.x
  const y = p.point.y - at.y
  const along = x * way.x + y * way.y + way.z
  const over = x * way.y - y * way.x + HERE
  // leaning, the sky's texels cross a pixel aslant, which `fwidth` counts for more than they are
  const spread = max(fwidth(along + bent.x), fwidth(over + bent.y)) * 1692
  // a look that may land anywhere is a slow one. Where the hole moves the sky by more than this
  // it also squeezes it so much that the grain is gone, and of the clouds only a hue is left
  const haze = night.sample(
    vec2(along + clamp(bent.x, -REACH, REACH), over + clamp(bent.y, -REACH, REACH)),
    log(max(spread * 0.4375, 1)) * 1.442695,
  )
  const fine = grain.sample(
    vec2((along + clamp(bent.x, -CLOSE, CLOSE)) * GRAIN, (over + clamp(bent.y, -CLOSE, CLOSE)) * GRAIN),
    log(max(spread, 1)) * 1.442695,
  )
  const kept = smoothstep(CLOSE, CLOSE * 0.7, max(max(bent.x, -bent.x), max(bent.y, -bent.y)))
  // what is thin lets more light through, and dust takes the blue first
  const thick = (fine.w - 0.5) * 2.5 * kept
  const light = exp(thick)
  let r = haze.x * haze.x * haze.x * light
  let g = haze.y * haze.y * haze.y * light * (1 + thick * 0.12)
  let l = haze.z * haze.z * haze.z * light * (1 + thick * 0.25)
  // it glows round the hole and stays low where the text is, and the fire lights what is near it.
  // Under the text only its brightest places are held back, so that loose words read everywhere
  const held = 1 / (1 + max(r, max(g, l)) * 7 * max(1 - open * 2.2, 0))
  const near = exp(-min(b / 7, 40)) * burn() * 2
  const lit = mix(0.5, 1.7, open)
  r *= held * (lit + near * work.r)
  g *= held * (lit + near * work.g)
  l *= held * (lit + near * work.b)
  // the galaxy itself is made of stars: a fine dust of them, only where it shines
  const stars = (fine.x * fine.x * min(9 * g, 2.2) + fine.y * fine.y * 1.7) * kept * crowded(r) * mix(0.55, 1.1, open)
  const hue = fine.z
  const sky = smoothstep(RIM, RIM + 0.5, b)
  const front = b > RIM ? frontOf(sqrt(x * x + y * y) - at.wave) : 0

  return vec4(
    (r + stars * min(1.68 - hue * 1.25, 1)) * sky + front * (0.25 + work.r),
    (g + stars * min(0.42 + hue, 1.27 - hue * 0.6)) * sky + front * (0.25 + work.g),
    (l + stars * min(0.2 + hue * 1.24, 1)) * sky + front * (0.25 + work.b),
    1,
  )
})

/** Stars crowd where the galaxy shines, and dust hides them as it hides the galaxy. */
function crowded(gas: number): number {
  return min(0.34 + 5.5 * gas, 1.6)
}

const RAY_X = 0.951 // the way the Milky Way runs on the screen, right and down
const RAY_Y = -0.31
const LAMPS = 90 // the bright stars, at most; the rest of STARS are the middling ones
const STARS = 900

/**
 * The stars that stand out, each drawn by itself: whatever the window's sharpness, a star is as
 * round and as crisp as its pixels allow. They hang over the window and a rim about it, and what
 * drifts out at one end comes in at the other. The nearer, the brighter and the faster it goes by.
 * Some of the bright ones are far galaxies instead, seen aslant.
 */
const stars = shapes({ count: 4, instances: STARS, cover: 0.12, draw: 'strip', into: hole, blend: 'add' }, (v, i) => {
  const at = hung()
  const isLamp = i < LAMPS
  const n = isLamp ? i : i - LAMPS
  const wide = size.x + 160
  const high = size.y + 160
  const h = rolled(n, isLamp ? 1 : 2, 977)
  const where = rolled(n, isLamp ? 3 : 4, 353)
  const luck = unsigned(int(h & 1023)) / 1023
  const isFar = isLamp && luck < 0.16
  const rank = isLamp ? max((luck - 0.16) / 0.84, 0) : 0.72 + 0.28 * luck
  // whole laps in both directions, so that the night comes round for them too
  const laps = PACE * TILE * (isFar ? 1.05 : isLamp ? mix(1.2, 1.5, rank) : mix(1.05, 1.2, luck))
  const lapsX = floor((laps * RAY_X) / wide + 0.5)
  const lapsY = floor((laps * RAY_Y) / high + 0.5)
  const x0 = (fract(unsigned(int(where & 65535)) / 65536 + drifted() * lapsX) - 0.5) * wide + size.x / 2 - at.x
  const y0 = (fract(unsigned(int(where >>> 16)) / 65536 + drifted() * lapsY) - 0.5) * high + size.y / 2 - at.y
  // where it would hang if there were no hole, and then where the hole shows it
  const lean = state.at(vec2(2, 0)).x - ROLL
  const ex = cos(lean) * x0 - sin(lean) * y0
  const ey = sin(lean) * x0 + cos(lean) * y0
  const place = sqrt(ex * ex + ey * ey) / at.unit + 0.01
  const b = aimedAt(place)
  const x1 = at.x + (ex * b) / place
  const y1 = at.y + (ey * b) / place
  const once = pull.sample(vec2(x1 / size.x, y1 / size.y))
  const aside = pull.sample(vec2((x1 + once.x * at.unit) / size.x, (y1 + once.y * at.unit) / size.y))
  const x = x1 + aside.x * at.unit
  const y = y1 + aside.y * at.unit
  const isOut = x < -90 || y < -90 || x > size.x + 90 || y > size.y + 90

  if (n > wide * high * (isLamp ? 0.0000148 : 0.000171) || isOut) {
    return { hide: true }
  }
  const open = openness(x, y)
  const sky = smoothstep(RIM, RIM + 0.5, b)
  const hue = glowing(unsigned(int(h >>> 24)) / 255)
  let light = 0
  let kind = 0
  let broad = max(0.6 + 0.35 * rank * rank, 0.62 * px)
  let reach = 4
  let turned = 0
  let thin = 1
  let edge = 4

  if (isFar) {
    kind = 2
    broad = 1
    light = mix(0.22, 1, open)
    turned = luck * 39
    thin = 1 / (2 + 9 * luck)
    edge = 16
  } else if (isLamp) {
    // a little of its light comes and goes
    const beat = still > 0.5 ? 1 : 1 + 0.14 * sin(TAU * fract(time * 0.17 + luck * 9))
    const power = 0.3 + 2.6 * rank * rank * rank
    kind = 1
    broad = max(0.95 + 0.45 * rank, 0.62 * px)
    light = ((power * beat * 0.9025) / (broad * broad)) * mix(0.22, 1, open)
    reach = 2 + 9 * rank * rank
    edge = max(reach * log(max(power * rank * 125, 1.1)), 13)
  } else {
    const fourth = rank * rank * rank * rank
    const paled = min(0.7 / broad, 1)
    const way = heading()
    const haze = night.sample(vec2(ex * way.x + ey * way.y + way.z, ex * way.y - ey * way.x + HERE), 3).x
    light = 4.2 * fourth * (0.05 + 0.95 * fourth * fourth * fourth) * paled * paled * mix(0.55, 1.1, open) *
      crowded(haze * haze * haze * mix(0.5, 1.7, open))
    // no wider than it can be seen
    edge = sqrt(2 * log(max(light * 400, 2)))
  }
  if (light * sky < 0.01) {
    return { hide: true }
  }
  // the four rays lie along the Milky Way and across it, a far galaxy any way it likes
  const cx = isFar ? cos(turned) : RAY_X
  const cy = isFar ? sin(turned) : RAY_Y
  let u = (mod(v, 2) < 0.5 ? -1 : 1) * edge
  let w = (v < 1.5 ? -1 : 1) * edge

  if (kind > 0.5 && kind < 1.5) {
    // stood on its corner, a square reaches as far along the rays with half the ground
    u = v < 0.5 ? -edge : v > 2.5 ? edge : 0
    w = v < 0.5 || v > 2.5 ? 0 : v < 1.5 ? -edge : edge
  }

  return {
    at: vec2(
      ((x + (cx * u - cy * w * thin) * broad) / size.x) * 2 - 1,
      ((y + (cy * u + cx * w * thin) * broad) / size.y) * 2 - 1,
    ),
    a: vec4(u, w, kind, kind > 0.5 && kind < 1.5 ? reach : edge),
    b: vec4(hue.r * light * sky, hue.g * light * sky, hue.b * light * sky, kind > 0.5 && kind < 1.5 ? rank : edge),
  }
}, s => {
  const ax = s.a.x < 0 ? -s.a.x : s.a.x
  const ay = s.a.y < 0 ? -s.a.y : s.a.y
  const near = ax * ax + ay * ay
  let k = exp(-min(near / 2, 40))

  if (s.a.z > 1.5) {
    k = 0.32 * exp(-min(sqrt(near) / 3.6, 40)) + 1.1 * exp(-min(near / 2.4, 40))
  } else if (s.a.z > 0.5) {
    // a hard core, a halo in the star's own colour, and the four rays a telescope gives it
    const reach = s.a.w
    const rays = exp(-min(ax / reach + ay * ay * 1.2, 40)) + exp(-min(ay / reach + ax * ax * 1.2, 40))
    const halo = 1 / (1 + near / 14)
    k = 2.6 * k + 0.26 * halo * halo + 0.5 * s.b.w * rays
  }

  return vec4(s.b.x * k, s.b.y * k, s.b.z * k, 0)
})

const COLUMNS = 29 // of corners along the disk, one hole radius apart

/** How far the disk's images reach above and below the hole there, held as usual and tipped to us. */
const outline = table([
  [7, 5.5, 7.45, 5.3], [6.9, 5.4, 7.35, 5.2], [6.8, 5.2, 7.25, 5], [6.6, 4.7, 7.05, 4.5],
  [6.2, 3.8, 6.75, 3.6], [5.7, 2.7, 6.35, 3.3], [5.1, 2.7, 5.85, 3.2], [4.5, 2.5, 5.25, 3],
  [3.9, 2.4, 4.65, 2.9], [3.3, 2.2, 4.15, 2.6], [2.7, 2, 3.55, 2.4], [2.3, 1.8, 2.95, 2],
  [1.8, 1.5, 2.35, 1.6], [1.2, 0.9, 1.55, 0.9], [0.5, 0.5, 0.5, 0.5],
])

/**
 * The disk of fire. A ray meets its plane every half turn: first the disk itself, bent up over the
 * top, then its underside, seen below and squeezed. Later images are thinner than the rim's own
 * ring. Only the part of the window that these can reach is drawn.
 */
const disk = shapes({ count: 2 * COLUMNS, cover: 0.28, draw: 'strip', into: hole }, v => {
  const at = hung()
  const pose = state.at(vec2(2, 0))
  const rx = floor(v / 2) - (COLUMNS - 1) / 2
  const row = outline.at(rx < 0 ? -rx : rx)
  const tipped = clamp((1.395 - pose.y) / 0.1, 0, 1)
  const ry = mod(v, 2) < 0.5 ? -mix(row.y, row.w, tipped) : mix(row.x, row.z, tipped)
  const c = cos(pose.x)
  const s = sin(pose.x)
  const tint = smoothstep(0.36, 0.5, work.heat)
  const heat = mix(0.35, 1, burn())
  const x = at.x - at.unit * (c * rx + s * ry)
  // its brightest places are held back at the text's left, as the night's are, for loose words lie
  // there, and while it moves to a new place, or its strands would flash by
  const loose = smoothstep(mix(columnStart(), columnEnd(), 0.75), mix(columnStart(), columnEnd(), 0.35), x)
  const held = HELD * pose.z * loose + DIMMED * pose.w

  return {
    at: vec2(
      (x / size.x) * 2 - 1,
      ((at.y + at.unit * (c * ry - s * rx)) / size.y) * 2 - 1,
    ),
    a: vec4(c, s, cos(pose.y), held),
    b: vec4(
      heat * mix(1.25, work.r * (work.r * 1.1 + 0.15), tint),
      heat * mix(0.6, work.g * (work.g * 1.1 + 0.15), tint),
      heat * mix(0.22, work.b * (work.b * 1.1 + 0.15), tint),
      state.at(vec2(0, 0)).x,
    ),
  }
}, s => {
  const at = hung()
  const steep = sqrt(1 - s.a.z * s.a.z)
  const bent = pull.sample(s.uv)
  const x0 = (s.point.x - at.x) / at.unit
  const y0 = (s.point.y - at.y) / at.unit
  const x = x0 - bent.x
  const y = y0 - bent.y
  // mirrored, so that the side that comes at us, the bright one, is the one away from the text
  const rx = -(s.a.x * x + s.a.y * y)
  const ry = s.a.x * y - s.a.y * x
  const b = max(sqrt(rx * rx + ry * ry), 0.0001)
  const sx = rx / b
  const sy = ry / b
  const path = orbits.sample(vec2(columnOf(b), atan(s.a.z, -sy * steep) / PI))
  // where on the disk the ray lands, as an angle: half a turn later it is on the far side of it
  const wide = 1 / sqrt(s.a.z * s.a.z * sx * sx + sy * sy)
  const ax = s.a.z * sx * wide
  const ay = -sy * wide
  const turn = atan(ay, ax) / TAU
  const r1 = 1 / clamp(path.x, 0.05, 1)
  const r2 = 1 / clamp(path.y, 0.05, 1)
  // across the strands the weave must be smooth, and along them less will do
  const long = (fwidth(ax) + fwidth(ay)) * 50
  const lod1 = log(max(max((fwidth(r1) * 320) / BOLT, long), 1)) * 1.442695
  const lod2 = log(max(max((fwidth(r2) * 320) / BOLT, long), 1)) * 1.442695
  const sum = rgb(0, 0, 0)
  let through = 1

  if (path.x > 1 / OUTER && path.x < 1 / INNER) {
    const f = fire(r1, turn, sx * b * steep, s.b.w, lod1)
    sum.r = f.r
    sum.g = f.g
    sum.b = f.b
    through = 1 - f.cover
  }
  if (path.y > 1 / OUTER && path.y < 1 / INNER && through > 0.004) {
    const f = fire(r2, turn + 0.5, sx * b * steep, s.b.w, lod2)
    sum.r += through * 0.9 * f.r
    sum.g += through * 0.9 * f.g
    sum.b += through * 0.9 * f.b
    through *= 1 - f.cover
  }
  // the light that all but fell in: a hair-thin ring on the shadow's edge
  const off = (b - RIM * 1.004) / 0.017
  const ring = exp(-min(off * off, 40)) * (0.5 + 0.5 * smoothstep(1, -1, sx))
  // the wave of a finished turn passes before the disk as before the night
  const front = b > RIM ? frontOf(sqrt(x0 * x0 + y0 * y0) * at.unit - at.wave) * (1 - through) : 0
  sum.r += ring * s.b.x + front * (0.25 + work.r)
  sum.g += ring * s.b.y + front * (0.25 + work.g)
  sum.b += ring * s.b.z + front * (0.25 + work.b)
  const held = 1 / (1 + max(sum.r, max(sum.g, sum.b)) * s.a.w)

  return vec4(sum.r * held, sum.g * held, sum.b * held, 1 - through)
})

const PAIRS = 24 // of corners along the trail of a star on its way in
const GLOW = 56 // points from the head of a star to where its glow ends

/**
 * The stars on their way in. Each follows a spiral from where it set off to the disk's near end,
 * faster and faster, and the hole's tide draws it out into threads as it comes. The first half of
 * these are the trails, ribbons laid along the spiral, and the others the heads.
 */
const comets = shapes({ count: 2 * PAIRS, instances: 2 * COMETS, cover: 0.13, draw: 'strip', into: hole, blend: 'add' }, (v, i) => {
  const at = hung()
  const c = state.at(vec2(mod(i, COMETS), 1))

  if (c.w <= 0 || c.y <= 0 || (i >= COMETS && v > 3.5)) {
    return { hide: true }
  }
  const s = min(c.y / FLY, 1)
  const turn = mod(-c.x, TAU)
  const sweep = turn < 0.6 ? turn + TAU : turn
  const gone = max(pow(s, 1.8), 0.0001)
  const side = mod(v, 2) < 0.5 ? -1 : 1
  const long = mix(45, 330, s)
  // how far behind the head, as an angle: the trail starts a little before it
  const nose = spiral(c.w, sweep, gone)
  const last = min(sweep * gone, (4.6 * long) / (nose.pace * at.unit))
  const behind = i < COMETS ? mix(-4 / (nose.pace * at.unit), last, floor(v / 2) / (PAIRS - 1)) : 0
  const trail = gone - behind / sweep
  const here = spiral(c.w, sweep, max(trail, 0.0001))
  const angle = c.x + sweep * trail
  const along = behind * here.pace * at.unit
  const torn = smoothstep(0.3, 1, s)
  const half = 2.3 * mix(5, 9, torn) * (1 + (max(along, 0) / long) * 1.5 * torn) * side
  let across = cos(angle) * here.path + ((here.slope * sin(angle) + here.path * cos(angle)) / here.pace) * (half / at.unit)
  let up = sin(angle) * here.path - ((here.slope * cos(angle) - here.path * sin(angle)) / here.pace) * (half / at.unit)
  let a = vec4(along, half, s, max(trail, 0))

  if (i >= COMETS) {
    const tall = v < 1.5 ? -GLOW : GLOW
    across = cos(angle) * here.path + (side * GLOW) / at.unit
    up = sin(angle) * here.path + tall / at.unit
    a = vec4(side * GLOW, tall, -1, 0)
  }
  const k = smoothstep(0, 0.1, s) * smoothstep(1, 0.84, s)
  const x = at.x - at.unit * (cos(rocked()) * across + sin(rocked()) * up)
  const y = at.y + at.unit * (cos(rocked()) * up - sin(rocked()) * across)

  return {
    at: vec2((x / size.x) * 2 - 1, (y / size.y) * 2 - 1),
    a,
    b: vec4(mod(c.z, 256) / 255, mod(floor(c.z / 256), 256) / 255, floor(c.z / 65536) / 255, k),
  }
}, p => {
  const s = p.a.z
  let light = 0
  let core = 0

  if (s < 0) {
    const near = p.a.x * p.a.x + p.a.y * p.a.y
    core = exp(-min(near / 22, 40)) * 5
    light = (1.6 / ((1 + near / 240) * (1 + near / 240))) * smoothstep(GLOW * GLOW, GLOW * GLOW * 0.3, near)
  } else {
    const torn = smoothstep(0.3, 1, s)
    const tail = max(p.a.x, 0) / mix(45, 330, s)
    const off = p.a.y / (mix(5, 9, torn) * (1 + tail * 1.5 * torn))
    const strands = mix(1, 0.35 + 1.1 * pow(0.5 + 0.5 * cos(off * 5.2 + tail * 3), 2), torn)
    const isBehind = smoothstep(0, 0.3 * pow(max(s, 0.0001), 1.8) + 0.002, p.a.w) * smoothstep(-3, 3, p.a.x)
    light = isBehind * exp(-min(tail + off * off, 40)) * strands * 1.7
  }

  return vec4(
    p.b.w * (light * (p.b.x * 1.3 + 0.12) + core),
    p.b.w * (light * (p.b.y * 1.3 + 0.12) + core),
    p.b.w * (light * (p.b.z * 1.3 + 0.12) + core),
    0,
  )
})

/** The spiral a star comes in by, `gone` of the way along: how far out, how steep and how fast. */
function spiral(from: number, sweep: number, gone: number) {
  const path = mix(from, ARRIVE, pow(gone, 0.6))
  const slope = ((ARRIVE - from) * 0.6 * pow(max(gone, 0.01), -0.4)) / sweep

  return { path, slope, pace: sqrt(path * path + slope * slope) }
}

/** The poles lit: two beams along the disk's axis, with knots running out along them. */
const beams = shapes({ count: 4, instances: 2, cover: 0.1, draw: 'strip', into: hole, blend: 'add' }, (v, i) => {
  const at = hung()

  if (state.at(vec2(0, 0)).z >= JETS) {
    return { hide: true }
  }
  // the lower one goes out above the display, so it is drawn no further
  const high = v < 1.5 ? 1.4 : i < 0.5 ? 40 : clamp((at.y - 260) / at.unit, 1.5, 40)
  const across = (mod(v, 2) < 0.5 ? -1 : 1) * (0.62 + 0.15 * high)
  const up = i < 0.5 ? high : -high

  return {
    at: vec2(
      ((at.x - at.unit * (cos(rocked()) * across + sin(rocked()) * up)) / size.x) * 2 - 1,
      ((at.y + at.unit * (cos(rocked()) * up - sin(rocked()) * across)) / size.y) * 2 - 1,
    ),
    a: vec4(across, high, 0, 0),
  }
}, p => {
  const since = state.at(vec2(0, 0)).z
  const high = p.a.y
  const power = smoothstep(0, 0.4, since) * smoothstep(JETS, JETS * 0.5, since)
  const reach = since * 40
  const off = p.a.x - sin(high * 0.3 - since * 3) * 0.007 * high
  const q = off / (0.24 + 0.05 * high)
  const knots = 0.72 + 0.28 * sin(high * 1.05 - since * 11)
  // the display stands at the foot of the gutter: the lower beam ends above it
  const k = power * smoothstep(1.5, 3.4, high) * smoothstep(reach + 3, reach - 3, high) * exp(-high / 11) * knots *
    smoothstep(310, 500, p.point.y)
  const body = exp(-min(q * q, 40)) * 1.1 * k
  const line = exp(-min((q * q) / 0.09, 40)) * 3.4 * k

  return vec4(
    body * (0.2 + work.r) + line * 0.85,
    body * (0.32 + work.g) + line * 0.95,
    body * (0.75 + work.b) + line * 1.1,
    0,
  )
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

/** All the blurs together. Nothing in them is sharp, so a fifth of the points is plenty. */
const bloom = buffer({ scale: 0.2, float: 16 }, p => {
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

export default shader({
  fps: 60,
  passes: [
    orbits, weave, night, grain, state, fuel, wake, pull, lens, hole, stars, disk, comets, beams, spill, bloom, view,
  ],
})
