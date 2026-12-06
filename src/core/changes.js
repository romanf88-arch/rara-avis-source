// Changes to one stored value, one at a time. No DOM.
// Each change reads the newest stored copy, applies its function, and writes the result before the next
// change starts, so two changes made close together (a purchase and a word's new thing) never overwrite
// each other.

/** read() and write(next) reach the store. change(fn) resolves to what fn returned, once it is written. */
export function serialChanges({ read, write }) {
  let queue = Promise.resolve();
  return {
    change(fn) {
      const run = queue.then(async () => {
        const next = fn(await read());
        await write(next);
        return next;
      });
      queue = run.then(() => {}, () => {});
      return run;
    },
  };
}
