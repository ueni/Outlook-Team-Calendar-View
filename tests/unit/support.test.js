import test from 'node:test';
import assert from 'node:assert/strict';
import { recordUse, shouldAsk, markAsked, markDone, ASK_AFTER_DAYS, ASK_AFTER_USE_DAYS, ASK_MAX_TIMES } from '../../src/lib/support.js';

const DAY = 86400000;
const T0 = Date.UTC(2026, 0, 5, 9);
const useOn = (days) => days.reduce((s, d) => recordUse(s, T0 + d * DAY), undefined);

test('recordUse counts distinct days, keeps the first use', () => {
  let s = recordUse(undefined, T0);
  s = recordUse(s, T0 + 3600000);
  s = recordUse(s, T0 + DAY);
  assert.equal(s.firstUse, T0);
  assert.equal(s.useDays, 2);
});

test('no prompt before enough weeks and enough days of use', () => {
  const few = useOn([0, 40]);
  assert.equal(shouldAsk(few, T0 + 40 * DAY), false, 'too few days of use');
  const busyWeek = useOn([...Array(ASK_AFTER_USE_DAYS + 2).keys()]);
  assert.equal(shouldAsk(busyWeek, T0 + 12 * DAY), false, 'too soon after first use');
  const s = useOn([...Array(ASK_AFTER_USE_DAYS).keys(), ASK_AFTER_DAYS]);
  assert.equal(shouldAsk(s, T0 + ASK_AFTER_DAYS * DAY), true);
});

test('ignored prompt shows on at most ASK_MAX_TIMES days, all day long on each', () => {
  let s = useOn([...Array(ASK_AFTER_USE_DAYS).keys()]);
  let shown = 0;
  for (let d = ASK_AFTER_DAYS; d < ASK_AFTER_DAYS + 10; d++) {
    const now = T0 + d * DAY;
    s = recordUse(s, now);
    if (shouldAsk(s, now)) { s = markAsked(s, now); shown++; assert.equal(shouldAsk(s, now + 3600000), true, 'same day stays'); }
  }
  assert.equal(shown, ASK_MAX_TIMES);
});

test('an answer ends the prompt for good', () => {
  const now = T0 + ASK_AFTER_DAYS * DAY;
  const s = useOn([...Array(ASK_AFTER_USE_DAYS).keys(), ASK_AFTER_DAYS]);
  assert.equal(shouldAsk(markDone(s, 'no'), now), false);
  assert.equal(shouldAsk(markDone(s, 'sponsor'), now + 90 * DAY), false);
});
