export type Difficulty = 'easy' | 'normal' | 'hard';

/** What separates the difficulty levels. None of them can run or kick beyond what a human can. */
export interface Skill {
  /** Seconds between something happening and the bot noticing. */
  reaction: number;
  /** Seconds between decisions. */
  thinkTime: number;
  /** Largest aiming mistake, in radians. */
  aimError: number;
  /** Fraction of full running speed they bother to use. */
  pace: number;
  /** Willingness to sprint, and to dive in, per decision. */
  sprint: number;
  tackle: number;
  /** From how far out they shoot. */
  shootRange: number;
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { reaction: 0.4, thinkTime: 0.5, aimError: 0.24, pace: 0.8, sprint: 0.25, tackle: 0.12, shootRange: 9 },
  normal: { reaction: 0.22, thinkTime: 0.28, aimError: 0.11, pace: 0.95, sprint: 0.75, tackle: 0.3, shootRange: 13 },
  hard: { reaction: 0.08, thinkTime: 0.15, aimError: 0.035, pace: 1, sprint: 1, tackle: 0.42, shootRange: 16 },
};
