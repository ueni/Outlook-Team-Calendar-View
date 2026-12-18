// "Support the project" prompt: asked once, only after the extension has proven useful.
// Kept in its own storage key so "Clear teams", reset and backups never touch it.
export const SUPPORT_KEY = 'teamviewSupport';
export const WHATS_NEW_KEY = 'teamviewWhatsNew';

const DAY = 86400000;
export const ASK_AFTER_DAYS = 28; // since first use
export const ASK_AFTER_USE_DAYS = 8; // distinct days the team view was opened
export const ASK_MAX_TIMES = 3; // days the prompt is shown when it is ignored

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

/** Records that the team view was used today; returns the new state. */
export function recordUse(s, now = Date.now()) {
  const st = { firstUse: now, useDays: 0, lastDay: '', asked: 0, askedDay: '', done: '', ...(s || {}) };
  const today = dayOf(now);
  if (st.lastDay !== today) { st.useDays += 1; st.lastDay = today; }
  return st;
}

/** Whether to show the prompt now (at most once per day, ASK_MAX_TIMES days, never after an answer). */
export function shouldAsk(s, now = Date.now()) {
  if (!s || s.done) return false;
  if (now - s.firstUse < ASK_AFTER_DAYS * DAY || s.useDays < ASK_AFTER_USE_DAYS) return false;
  return s.askedDay === dayOf(now) || s.asked < ASK_MAX_TIMES;
}

/** Marks the prompt as shown today. */
export function markAsked(s, now = Date.now()) {
  const today = dayOf(now);
  return s.askedDay === today ? s : { ...s, asked: s.asked + 1, askedDay: today };
}

/** The user answered ('sponsor' or 'no'): never ask again. */
export const markDone = (s, how) => ({ ...s, done: how });
