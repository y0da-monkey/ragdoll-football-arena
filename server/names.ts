import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from 'obscenity';
import { MAX_NAME } from '../shared/net/messages.ts';

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

/** Strangers will see this name, so: visible characters only, short, and nothing foul. Null means "pick another". */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw
    .slice(0, 200)
    .replace(/[\p{C}\p{Z}]+/gu, ' ') // control, invisible and direction-changing characters
    .trim()
    .slice(0, MAX_NAME)
    .trim();
  return name && !matcher.hasMatch(name) ? name : null;
}
