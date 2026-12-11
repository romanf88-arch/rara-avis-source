// The time a study session counts toward the day's minutes: only while the app is on screen, from the end of
// one answer to the next, so reading the feedback after an answer counts too. No DOM: the study screen calls
// hide() and show() when the page is hidden or shown, with times from performance.now().

/** A clock that runs from `startMs`. All times are in milliseconds. */
export function createStudyClock(startMs) {
  let banked = 0; // time on screen before the last hide
  let since = startMs; // when it last started running; null while hidden
  return {
    hide(nowMs) {
      if (since === null) return;
      banked += Math.max(0, nowMs - since);
      since = null;
    },
    show(nowMs) {
      if (since === null) since = nowMs;
    },
    /** Time on screen since the last answer. */
    elapsed(nowMs) {
      return banked + (since === null ? 0 : Math.max(0, nowMs - since));
    },
    /** Time on screen since the last answer, then start again from now. */
    take(nowMs) {
      const ms = this.elapsed(nowMs);
      banked = 0;
      if (since !== null) since = nowMs;
      return ms;
    },
  };
}
