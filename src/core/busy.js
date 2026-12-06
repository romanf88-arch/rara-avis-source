// A lock for actions that must not run twice at once, such as saving an answer.
// A second tap or a second Enter while the first is still being saved is ignored.

export function createLock() {
  const lock = {
    busy: false,
    /** Run fn unless a run is already in progress. Resolves to fn's result, or undefined when ignored. */
    async run(fn) {
      if (lock.busy) return undefined;
      lock.busy = true;
      try {
        return await fn();
      } finally {
        lock.busy = false;
      }
    },
  };
  return lock;
}
