/** What Claude is doing, as the band, the panel and the cards show it. */
export type Kind = 'think' | 'read' | 'write' | 'run' | 'web' | 'team' | 'ask' | 'done'

/**
 * What the running turn is at, `kind` null between turns, as the hole shows it. `last` is the
 * kind before, for its colour to burn out in, and `beat` flips as a star is let go.
 */
export type Mood = { kind: Kind | null; last: Kind; beat: 0 | 1; isHurt: boolean; isCheering: boolean }

/** What the hole has eaten, over every session. `found` counts the times each thing in the sky was seen. */
export type Game = { points: number; streak: number; best: number; steps: number; found: Record<string, number> }

/** What a step added; `kind` is null for one that failed. */
export type Gain = { id: number; kind: Kind | null; text: string; points: number }

/** What a finished turn turned up, a sight's id. */
export type Found = { id: string; isNew: boolean; points: number }

/** How taking a change back went: `late` when the file had changed again. */
export type Undone = 'done' | 'late' | 'failed'

/** A stretch of a timeline, in equal slots; null is time nothing is known of. */
export type Run = { kind: Kind | null; slots: number }

export type End = 'answer' | 'aborted' | 'error' | 'refusal'

/** The turn the band shows: `end` is null while it runs, and `seconds` moves once a second. */
export type Turn = { end: End | null; seconds: number; calls: number; runs: Run[] }

/** An open chat: `kind` is null when it is idle, and `runs` is its turn, or its last one. */
export type Card = { id: string; name: string; isHere: boolean; kind: Kind | null; time: string; short: string; runs: Run[] }

/** Tokens by kind: read anew, written by the model, read from the cache, put into the cache. */
export type Use = [input: number, output: number, cached: number, stored: number]

/** The stretches of time tokens are shown over. */
export type Span = 'saat5' | 'gun' | 'hafta' | 'ay'

/** A stretch of a span. `label` stands under it where there is room, and `when` names it whole. */
export type Bar = { label: string; when: string; use: Use }

/** One of the plan's limits: how full it is, and when it empties. */
export type Limit = { name: string; percent: number; left: string }

/** What was spent, ready to be drawn. `isWhole` is false while a span's past is still being counted. */
export type Spent = {
  spans: Record<Span, { bars: Bar[]; models: { name: string; use: Use }[]; isWhole: boolean }>
  today: Use
  limits: Limit[]
}

declare module 'claude-code' {
  interface PluginState {
    'canli-zihin': { mood: Shaped<Mood>; work: Turn | null; cards: Card[]; isOff: boolean; isBare: boolean; opened: string[]; undone: Record<string, Undone>; whole: string[]; game: Game; gains: Gain[]; found: Found | null; room: number; spent: Spent | null; span: Span; isFresh: boolean }
  }
}
