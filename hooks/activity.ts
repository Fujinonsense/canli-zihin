import type { End, Game, Kind, Mood } from '../types'
import { timesOf, wayOf } from './game'

export const COLORS: Record<Kind, string> = {
  think: '#b79bff',
  read: '#5fd4ff',
  write: '#62f0b4',
  run: '#ffc061',
  web: '#5b9bff',
  team: '#ff7fcf',
  ask: '#ffe066',
  done: '#d4ffe9',
}

export const LABELS: Record<Kind, string> = {
  think: 'Düşünüyor',
  read: 'Okuyor',
  write: 'Yazıyor',
  run: 'Komut çalıştırıyor',
  web: 'İnternette',
  team: 'Ajanlarla çalışıyor',
  ask: 'Seni bekliyor',
  done: 'Bitti',
}

/** The same in a word, for a narrow card. */
export const SHORT: Record<Kind, string> = {
  ...LABELS,
  run: 'Komut',
  web: 'Webde',
  team: 'Ajanlar',
  ask: 'Bekliyor',
}

export const ENDS: Record<End, { label: string; color: string }> = {
  answer: { label: LABELS.done, color: COLORS.done },
  aborted: { label: 'Durduruldu', color: '#c0c6e6' },
  error: { label: 'Hata oldu', color: '#ff6b7d' },
  refusal: { label: 'Yarıda kaldı', color: '#ff6b7d' },
}

/** The disk's fire, in the light the scene is mixed in. */
const FIRE: Record<Kind, readonly [number, number, number]> = {
  think: [0.48, 0.3, 1],
  read: [0.08, 0.54, 0.92],
  write: [0.05, 0.74, 0.36],
  run: [0.86, 0.42, 0.06],
  web: [0.12, 0.38, 1],
  team: [1, 0.18, 0.6],
  ask: [0.8, 0.56, 0.05],
  done: [0.4, 1, 0.75],
}
const HURT = [1, 0.09, 0.12] as const
/** Points of gutter that the scene takes as 1. */
const ROOM = 2400
/** The gutter of a phone, which has none: the scene holds itself back there. */
export const PHONE = -ROOM

/** What the scene is told. An idle hole burns low in colours of its own. */
export function sceneOf({ kind, last, beat, isHurt, isCheering }: Mood, { points, streak }: Game, room: number) {
  const [r, g, b] = isHurt ? HURT : FIRE[kind ?? last]

  return {
    r, g, b, beat,
    heat: isCheering ? 3 : kind === 'done' ? 2 : kind === null ? 0.35 : kind === 'ask' ? 0.55 : 1,
    mass: wayOf(points).way ** 0.6,
    fever: (timesOf(streak) - 1) / 2,
    // not measured yet: all there is, which the app eases down from. Small values are for a gutter that is gone
    room: room === 0 ? 1 : Math.min(room / ROOM, 1),
  }
}

const BUILT_IN: Record<string, Kind> = {
  Read: 'read',
  Grep: 'read',
  Glob: 'read',
  LSP: 'read',
  Skill: 'read',
  ToolSearch: 'read',
  Edit: 'write',
  Write: 'write',
  NotebookEdit: 'write',
  Bash: 'run',
  PowerShell: 'run',
  Monitor: 'run',
  WebSearch: 'web',
  WebFetch: 'web',
  Agent: 'team',
  Workflow: 'team',
  SendMessage: 'team',
  AskUserQuestion: 'ask',
  ExitPlanMode: 'ask',
}

/** The picture a tool call gets, or null for the app's own bookkeeping calls. */
export function kindOf(tool: string): Kind | null {
  const known = BUILT_IN[tool]

  if (known !== undefined) {
    return known
  }
  if (!tool.startsWith('mcp__')) {
    return null
  }
  if (tool.startsWith('mcp__ccd_')) {
    return tool.endsWith('start_session') ? 'team' : null
  }
  if (tool.startsWith('mcp__terminal__') || tool.startsWith('mcp__computer-use__')) {
    return 'run'
  }

  return tool.includes('mempalace') || tool.includes('canli-zihin') ? 'read' : 'web'
}
