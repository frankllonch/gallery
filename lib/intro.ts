/**
 * Tiny signal so the page can hold back expensive work until the intro loader
 * is out of the way: the cursor (components/face.tsx) fetches and compiles its
 * 3D head only then. From the personal page.
 *
 * Module-level flag plus an event, so a listener that subscribes late (or after
 * the intro already finished) still gets the answer.
 */

const EVENT = "intro:done";

let done = false;

export function isIntroDone() {
  return done;
}

export function markIntroDone() {
  if (done) return;
  done = true;
  window.dispatchEvent(new Event(EVENT));
}

export function onIntroDone(cb: () => void) {
  if (done) {
    cb();
    return () => {};
  }
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
