import { describe, expect, test } from 'vitest';
import { StutterWatch } from '../client/src/render/StutterWatch.ts';

/** Play for a while. `picture(n)` says how long picture number n took, in seconds. How often did it ask for a simpler one? */
function complaints(picture: (n: number) => number, seconds = 30) {
  const watch = new StutterWatch();
  let count = 0;
  for (let n = 0, t = 0; t < seconds; n++) {
    const dt = picture(n);
    if (watch.notice(dt)) count++;
    t += dt;
  }
  return count;
}

describe('automatic graphics', () => {
  test('a screen that never misses a picture is left alone', () => {
    expect(complaints(() => 1 / 60)).toBe(0);
  });

  test('missing one picture in six is a stutter, even though the average looks fine', () => {
    expect(complaints((n) => (n % 6 ? 1 / 60 : 2 / 60))).toBeGreaterThan(0);
  });

  test('one long freeze is not a reason to make the picture simpler', () => {
    expect(complaints((n) => (n === 200 ? 0.6 : 1 / 60))).toBe(0);
  });

  test('a fast screen that only reaches 70 pictures a second is still smooth', () => {
    expect(complaints((n) => (n % 2 ? 1 / 144 : 3 / 144))).toBe(0);
  });
});
