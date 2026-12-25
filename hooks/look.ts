import type { ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

export const { theme, problems } = makeColors({
  label: 'Canlı zihin',
  only: 'dark',
  roles: { accent: { seed: '#e9a25b', fillShade: 500 }, danger: '#ff6b7d', success: '#5fdca4', warning: '#ffc061', pro: '#b79bff' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#0f1220',
        'surface-1': '#141829',
        'surface-2': '#1a1f33',
        'surface-3': '#20263f',
        'text-primary': '#f1effa',
        'text-secondary': '#c9c8dc',
        'text-muted': '#aeadc6',
      },
    },
    git: { added: '#5fdca4', removed: '#ff6b7d', modified: '#ffc061', merged: '#b79bff' },
  },
})

/** The scene the `Backdrop` hook draws. */
export const SCENE = 'kara-delik'

const BASE: ThemeSetArgs = {
  colors: theme,
  overrideColorScheme: 'dark',
}

/** The look, most complete first: an older build may refuse `sound` or `style`. */
export const LOOKS: readonly ThemeSetArgs[] = [
  {
    ...BASE,
    // The app lays a veil as blurred and as dark as this behind the whole column of text. The
    // bubbles carry the words, so there is none; its sidebar and bars keep a frost of their own.
    backdrop: { scene: SCENE, glass: { blur: 0, tint: '#0c0f1c', opacity: 0 } },
    style: {
      Text: { fontSize: 16, lineHeight: 26 },
      UserMessage: {
        color: '#f3f4ff',
        backgroundColor: '#4a2748',
        radius: [18, 18, 5, 18],
        paddingX: 17,
        paddingY: 11,
      },
      AssistantMessage: { backgroundColor: '#161a2b', radius: 16, paddingX: 20, paddingY: 14 },
      ToolUse: { color: '#c9c8dc', backgroundColor: '#141829', radius: 9, paddingX: 10 },
    },
    // Plays only after the person turns the speaker on in the title bar.
    sound: {
      ambience: {
        layers: [
          { wave: 'sine', notes: ['A2', 'E3'], drone: true, gain: 0.16, tremolo: { hz: 0.07, depth: 0.5 } },
          { wave: 'pink', drone: true, gain: 0.1, filter: { type: 'lowpass', hz: 260, to: 700 } },
          { wave: 'bell', notes: ['A4', 'C5', 'E5', 'G5', 'A5'], scatter: 0.08, gain: 0.07, release: 3 },
        ],
        reverb: 0.7,
      },
      cues: {
        send: { layers: [{ wave: 'sine', notes: ['E4'], glide: 7, release: 0.35, gain: 0.3 }], reverb: 0.4 },
        tool: { layers: [{ wave: 'triangle', notes: ['A5'], release: 0.06, gain: 0.1 }] },
        done: { layers: [{ wave: 'bell', notes: ['A4', 'C5', 'E5', 'A5'], step: 0.09, release: 1.6, gain: 0.26 }, { wave: 'sine', notes: ['A2'], glide: 12, release: 1.4, gain: 0.3 }], reverb: 0.7 },
        ask: { layers: [{ wave: 'bell', notes: ['G5', 'D5'], step: 0.16, release: 0.9, gain: 0.3 }], reverb: 0.4 },
        error: { layers: [{ wave: 'triangle', notes: ['C4', 'A3'], step: 0.15, release: 0.5, gain: 0.3 }] },
        click: { layers: [{ wave: 'bell', notes: ['A4', 'C5', 'D5', 'E5', 'G5', 'A5'], release: 1.6, gain: 0.25 }], reverb: 0.6 },
      },
    },
  },
  BASE,
]
