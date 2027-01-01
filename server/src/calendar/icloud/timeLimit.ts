/** Ends a calculation that runs too long, such as a series without any date. */

import vm from "node:vm";

const LIMIT_MS = 2_000;
const CALL = new vm.Script("work()");

/**
 * Runs `work` and throws when it takes longer than the limit. A rule such as
 * "each 30 February" never gives a date, so `ical.js` searches without an end,
 * and anyone can send the owner such an invitation. Only the time limit of `vm`
 * stops code that never waits. The context has no other purpose: `work` is code
 * of OrgMe.
 */
export function withinTimeLimit<T>(work: () => T, timeout = LIMIT_MS): T {
  return CALL.runInNewContext({ work }, { timeout }) as T;
}
