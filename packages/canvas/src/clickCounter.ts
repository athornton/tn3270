/**
 * x3270's click count (x3270/select.c, `SelectUp_xaction`): a release within `CLICK_INTERVAL_MS`
 * of the previous one adds a click; a fourth wraps to one. Pure, so vitest can drive it with fake
 * times. A drag is not a click, and ends any count in progress.
 *
 * PORTED FROM `SelectUp_xaction` ALONE, measured against `~/src/suite3270-4.5/x3270/select.c`:
 *
 *   if (event_time(event) - up_time > CLICK_INTERVAL) num_clicks = 0;
 *   up_time = event_time(event);
 *   if (++num_clicks > 3) num_clicks = 1;
 *
 * `CLICK_INTERVAL` there is 300 (select.c:134), and the comparison is strict `>`, so a release
 * exactly 300 ms after the last one is still within the interval and counts as the next click;
 * 301 ms is not (see the test).
 *
 * `SelectDown_xaction` (select.c ~465-474) resets `num_clicks` on PRESS too, when `down_time -
 * up_time > CLICK_INTERVAL`, before the matching release is even seen. This module only counts on
 * release, so it was checked against that for a slow press-hold-release (press arrives promptly,
 * but the button is held past the interval before releasing): it still matches x3270.
 *
 * Reasoning: time only moves forward, and a release can only happen at or after its own press.
 * So if `down_time - up_time_old > CLICK_INTERVAL` (the press-side reset fires), then
 * `up_time_new - up_time_old >= down_time - up_time_old > CLICK_INTERVAL` too, since
 * `up_time_new >= down_time`. The release-side reset in `SelectUp_xaction` -- the only one this
 * module runs -- therefore always fires whenever the press-side one would have, using the SAME
 * `up_time_old` baseline (no other release lands between them). The count x3270 reports at
 * `SelectUp` is thus identical whether or not the press-side reset ran: it is redundant for the
 * number this module produces. (`SelectDown_xaction`'s reset instead gates a PRESS-time side
 * effect -- whether to unselect before the click's own count is known -- which this module does
 * not model and which is out of scope for a click count.)
 */
export const CLICK_INTERVAL_MS = 300;

export interface ClickCounter {
  /** A release with no drag, at `now` ms; returns this click's number, 1-3. */
  release(now: number): 1 | 2 | 3;
  /** A press became a drag. */
  dragged(): void;
}

export function createClickCounter(): ClickCounter {
  let count = 0;
  let upAt = Number.NEGATIVE_INFINITY;
  return {
    release(now) {
      if (now - upAt > CLICK_INTERVAL_MS) count = 0;
      upAt = now;
      count = count >= 3 ? 1 : count + 1;
      return count as 1 | 2 | 3;
    },
    dragged() { count = 0; upAt = Number.NEGATIVE_INFINITY; },
  };
}
