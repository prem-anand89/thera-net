import { expect, it } from 'vitest';
import { isAppleTouch, isHandheld } from './device';

it.each([
  ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5, true, true],
  ['iPad, whose Safari says Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, true, true],
  ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, false, false],
  ['Android', 'Mozilla/5.0 (Linux; Android 15)', 5, false, true],
  ['a Windows laptop with a touch screen', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, false, false],
])('%s', (_, userAgent, maxTouchPoints, apple, handheld) => {
  expect([isAppleTouch({ userAgent, maxTouchPoints }), isHandheld({ userAgent, maxTouchPoints })]).toEqual([apple, handheld]);
});
