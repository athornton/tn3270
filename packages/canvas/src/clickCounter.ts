/**
 * x3270's click count (x3270/select.c): a release within `CLICK_INTERVAL_MS` of the previous one
 * adds a click; a fourth wraps to one. Pure, so vitest can drive it with fake times.
 *
 * TWO LEGS, BOTH PORTED, BOTH NEEDED -- an earlier version of this module ported only the release
 * leg and argued the press leg was redundant for the count. That argument used the wrong baseline
 * (it compared the press to the PREVIOUS RELEASE); x3270 compares the press to the PREVIOUS
 * PRESS, a different clock, so the two legs do not collapse into one. See the counterexample test.
 *
 * - `SelectDown_xaction` (select.c:760-783), the press leg:
 *
 *     if (event_time(event) - down_time > CLICK_INTERVAL) num_clicks = 0;   // select.c:769-771
 *     down_time = event_time(event);                                       // select.c:772
 *     if (num_clicks == 0) { ... if (any_selected) { unselect(...); click_unselected = true; } }
 *                                                                           // select.c:773-781
 *
 *   `press()` below runs the reset-then-record half. The unselect/`click_unselected` half is a
 *   PRESS-TIME side effect gated on the same `num_clicks == 0` test, done once the count this
 *   press starts is known to be a fresh sequence rather than a continued double/triple click; it
 *   belongs to the renderer's mousedown handling (Task 6), not to this module, so `press()`
 *   returns the boolean that test needs (`count === 0` after the reset) instead of doing the
 *   unselect itself.
 *
 * - `SelectUp_xaction` (select.c:928-968), the release leg:
 *
 *     if (event_time(event) - up_time > CLICK_INTERVAL) num_clicks = 0;    // select.c:944-949
 *     up_time = event_time(event);                                        // select.c:950
 *     if (++num_clicks > 3) num_clicks = 1;                                // select.c:952-957
 *
 *   `release()` below ports this unchanged from the first version of this module.
 *
 * `CLICK_INTERVAL` is 300 (select.c:134), and both comparisons are strict `>`, so a press or
 * release exactly 300 ms after its own previous same-kind event is still within the interval;
 * 301 ms is not (see the tests).
 *
 * `dragged()` ports `SelectMotion_xaction`'s `num_clicks = 0` (select.c:881, 923): a drag zeroes
 * the shared count but does not touch `down_time`/`up_time` in the source, so `dragged()` here
 * only zeroes `count` and leaves `downAt`/`upAt` alone. (An earlier version also reset `upAt`;
 * that extra reset cannot be justified from `SelectMotion_xaction`, which touches only
 * `num_clicks`, so it is removed.)
 */
export const CLICK_INTERVAL_MS = 300;

export interface ClickCounter {
  /**
   * A press at `now` ms. Applies `SelectDown_xaction`'s reset and records the press time.
   * Returns `true` when the count is 0 right after that reset -- this press starts a fresh click
   * sequence (the one in which x3270 unselects any existing selection, select.c:773-781) rather
   * than continuing a double- or triple-click already in progress.
   */
  press(now: number): boolean;
  /** A release with no drag, at `now` ms; returns this click's number, 1-3. */
  release(now: number): 1 | 2 | 3;
  /** A press became a drag. */
  dragged(): void;
}

export function createClickCounter(): ClickCounter {
  let count = 0;
  let downAt = Number.NEGATIVE_INFINITY;
  let upAt = Number.NEGATIVE_INFINITY;
  return {
    press(now) {
      if (now - downAt > CLICK_INTERVAL_MS) count = 0;
      downAt = now;
      return count === 0;
    },
    release(now) {
      if (now - upAt > CLICK_INTERVAL_MS) count = 0;
      upAt = now;
      count = count >= 3 ? 1 : count + 1;
      return count as 1 | 2 | 3;
    },
    dragged() { count = 0; },
  };
}
