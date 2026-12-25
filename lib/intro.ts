/**
 * What the intro (components/loader.tsx) and the page tell each other.
 *
 * The page reports how many works have their picture ready, which is what the
 * intro waits for; the intro says when it is out of the way, so the cursor
 * (components/face.tsx) fetches and compiles its 3D head only then.
 *
 * Module-level state plus events, so a listener that subscribes late still
 * gets the answer.
 */

const DONE = "intro:done";
const WORKS = "intro:works";

let done = false;
let works = { ready: 0, total: Infinity };

export function markIntroDone() {
  if (done) return;
  done = true;
  window.dispatchEvent(new Event(DONE));
}

export function onIntroDone(cb: () => void) {
  if (done) {
    cb();
    return () => {};
  }
  window.addEventListener(DONE, cb);
  return () => window.removeEventListener(DONE, cb);
}

export function reportWorks(ready: number, total: number) {
  works = { ready, total };
  window.dispatchEvent(new Event(WORKS));
}

/** Calls back once: when every work is ready, or when none has arrived for `stall` ms. */
export function onWorksLoaded(stall: number, cb: () => void) {
  let timer = 0;
  const stop = () => {
    window.clearTimeout(timer);
    window.removeEventListener(WORKS, check);
  };
  const finish = () => { stop(); cb(); };
  const check = () => {
    window.clearTimeout(timer);
    if (works.ready >= works.total) finish();
    else timer = window.setTimeout(finish, stall);
  };
  window.addEventListener(WORKS, check);
  check();
  return stop;
}
