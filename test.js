"use strict";
// Tests for Postřehové slabiky. Run with: node test.js
// No dependencies. Two suites:
//   1. Static data invariants — CHAPTERS/ORDER in index.html vs postrehovaci_slabiky.md,
//      plus sw.js cache-version rules.
//   2. App flow — executes the app's own <script> blocks in a vm context with a
//      minimal DOM stub and a controllable clock, then drives the real event flow
//      (chapter tap -> practice -> advance -> done -> title-tap back).

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = __dirname;
const failures = [];
let checks = 0;

function ok(cond, name) {
  checks++;
  if (!cond) failures.push(name);
}
function eq(actual, expected, name) {
  ok(actual === expected, `${name} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

// ---------------------------------------------------------------------------
// 1. Static data invariants
// ---------------------------------------------------------------------------

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

const CHAPTERS = eval("(" + html.match(/const CHAPTERS = \{[\s\S]*?\n\};/)[0]
  .replace("const CHAPTERS = ", "").replace(/;$/, "") + ")");
const ORDER = eval(html.match(/const ORDER = (\[[^\]]+\])/)[1]);

eq(ORDER.length, 19, "19 chapters in ORDER");
// NOTE: compare as sets, not sequences — "3" is an integer-like key, which JS
// hoists to the front of Object.keys regardless of literal order.
eq([...ORDER].sort().join(","), [...new Set(Object.keys(CHAPTERS))].sort().join(","),
  "ORDER and CHAPTERS keys are the same set");

let total = 0;
for (const key of ORDER) {
  eq(CHAPTERS[key].words.length, 16, `${key}: 16 words`);
  total += CHAPTERS[key].words.length;
}
eq(total, 304, "304 words total");
for (const key of ORDER) {
  ok(CHAPTERS[key].label.includes(key), `${key}: label contains key`);
}

// Every chapter's words must appear consecutively in the md source, in ORDER sequence.
const md = fs.readFileSync(path.join(ROOT, "postrehovaci_slabiky.md"), "utf8");
const mdWords = md.split(/\s+/)
  .map((s) => s.replace(/^[-•*#]+|[,.;:]+$/g, "").trim())
  .filter((w) => /^[\wáčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]{2,8}$/.test(w));
let pos = 0;
for (const key of ORDER) {
  for (const w of CHAPTERS[key].words) {
    let i = pos;
    while (i < mdWords.length && mdWords[i] !== w) i++;
    ok(i < mdWords.length, `${key}: word "${w}" present in md after previous chapter`);
    pos = i + 1;
  }
}

// sw.js: version pin + stale-cache cleanup on activate.
const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const cacheVersion = sw.match(/const CACHE = "([^"]+)"/);
ok(cacheVersion && /^postrehove-slabiky-v\d+$/.test(cacheVersion[1]),
  "CACHE follows postrehove-slabiky-vN scheme");
ok(sw.includes("caches.keys()") && sw.includes("caches.delete") && sw.includes("k !== CACHE"),
  "activate deletes caches other than the current one");

// ---------------------------------------------------------------------------
// 2. App flow — run the app's scripts against a DOM stub with a fake clock
// ---------------------------------------------------------------------------

// Start at 0, like a freshly loaded page: performance.now() is near zero at load,
// which is exactly when the old `lastTap = 0` sentinel let the guard swallow taps.
let clock = 0; // ms; the test advances it explicitly (never real time)

function makeEl(id) {
  return {
    id,
    children: [],
    textContent: "",
    listeners: {},
    classList: {
      _set: new Set(),
      toggle(name, on) { on ? this._set.add(name) : this._set.delete(name); },
      contains(name) { return this._set.has(name); },
    },
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    dispatchEvent(evt) {
      for (const fn of this.listeners[evt.type] || []) fn(evt);
      return true;
    },
    closest(sel) { return sel === "#chapter-title" && this.id === "chapter-title" ? this : null; },
    appendChild(child) { this.children.push(child); return child; },
  };
}

const elements = {};
for (const id of ["grid-chapters", "grid-done", "screen-chapters", "screen-practice",
  "screen-done", "chapter-title", "word", "time", "done-name"]) {
  elements[id] = makeEl(id);
}
let elCounter = 0;

const timers = []; // setTimeout queue, drained explicitly by drainTimers()
const sandbox = {
  document: {
    getElementById: (id) => elements[id] || null,
    createElement: () => makeEl("dyn-" + ++elCounter),
  },
  window: { addEventListener() {} },
  navigator: {}, // no "serviceWorker" -> SW registration block is skipped
  location: { protocol: "http:", hostname: "localhost" },
  performance: { now: () => clock },
  innerWidth: 390, innerHeight: 844, // phone viewport; back-zone coords are relative to these
  setTimeout: (fn) => { timers.push(fn); return timers.length; },
  console,
};
vm.createContext(sandbox);

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
eq(scripts.length, 2, "index.html has 2 script blocks");
for (const src of scripts) vm.runInContext(src, sandbox, { filename: "app.js" });

// `let`/`const` bindings live in the context's lexical scope, not on the sandbox
// object — read them through a follow-up evaluation.
const getState = () => vm.runInContext("({ round, lastTap })", sandbox);
function drainTimers() { while (timers.length) timers.shift()(); }
// Default coords (200, 400) sit outside the back zone (x < 390/3, y > 844/2),
// so existing advance tests are unaffected.
function tap(target, x = 200, y = 400) {
  target.dispatchEvent({ type: "click", target, clientX: x, clientY: y });
}
// Real taps bubble from the touched element to #screen-practice's delegated
// listener; the stub has no DOM tree, so dispatch on the screen with the target set.
function tapBubbling(from, on) { on.dispatchEvent({ type: "click", target: from }); }
function activeScreen() {
  for (const id of ["screen-chapters", "screen-practice", "screen-done"]) {
    if (elements[id].classList.contains("active")) return id;
  }
  return null;
}

// Grid built with 19 buttons, labels matching ORDER.
const gridButtons = elements["grid-chapters"].children;
eq(gridButtons.length, 19, "chapter grid has 19 buttons");
eq(gridButtons.map((b) => b.textContent).join(","), ORDER.map((k) => CHAPTERS[k].label).join(","),
  "grid buttons are the ORDER labels");
eq(elements["grid-done"].children.length, 19, "done grid has 19 buttons");

// Start a round on the last chapter (5-4).
const lastKey = ORDER[ORDER.length - 1];
tap(gridButtons[18]);
drainTimers();
eq(activeScreen(), "screen-practice", "chapter tap shows practice screen");
eq(elements["chapter-title"].textContent, CHAPTERS[lastKey].label, "chapter title set");
const t0 = getState().round.t0;
eq(t0, clock, "round t0 taken from performance.now()");
const seen = [elements["word"].textContent];
ok(CHAPTERS[lastKey].words.includes(seen[0]), `first word "${seen[0]}" belongs to ${lastKey}`);

// The opening tap must NOT be swallowed by the rapid-tap guard: the very next
// tap advances even though no real time passed (regression: lastTap=0 vs
// performance.now()≈0 at load).
tap(elements["screen-practice"]);
eq(getState().round.i, 1, "first tap after round start advances (guard does not swallow it)");
clock += 300;
seen.push(elements["word"].textContent);

// Rapid double-tap within the 250ms guard window advances only once.
const iBefore = getState().round.i;
tap(elements["screen-practice"]);
tap(elements["screen-practice"]);
eq(getState().round.i - iBefore, 1, "rapid double-tap advances once");
clock += 300;
seen.push(elements["word"].textContent);

// Advance to the end of the round -> done screen with elapsed time.
let guard = 0;
while (activeScreen() === "screen-practice" && guard++ < 50) {
  clock += 300;
  tap(elements["screen-practice"]);
  if (activeScreen() === "screen-practice") seen.push(elements["word"].textContent);
}
eq(activeScreen(), "screen-done", "final advance shows done screen");
eq(seen.length, 16, "done screen reached after 16 words");
eq(new Set(seen).size, 16, "all 16 words distinct");
ok(seen.every((w) => CHAPTERS[lastKey].words.includes(w)), "every shown word belongs to the chapter");

// Elapsed time: independent re-derivation from the controlled clock.
function expectedTime(elapsed) {
  const s = Math.round(elapsed);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
eq(elements["time"].textContent, expectedTime((clock - t0) / 1000), "done screen shows elapsed M:SS");
eq(elements["done-name"].textContent, CHAPTERS[lastKey].label, "done screen shows chapter name");

// Tapping the chapter title mid-round abandons the round and returns to the grid.
tap(elements["grid-done"].children[0]);
drainTimers();
eq(activeScreen(), "screen-practice", "done-grid tap starts a new round");

// Back zone: a tap on the left third x bottom half goes back one word.
const words2 = getState().round.words;
// At i=0 a back tap is a no-op (no wrap-around).
tap(elements["screen-practice"], 10, 834); // zone: x < 390/3, y > 844/2
eq(getState().round.i, 0, "back tap at first word is a no-op");
eq(elements["word"].textContent, words2[0], "no-op back tap leaves word unchanged");
clock += 300;
// Normal tap (default coords = advance region) advances to i=1.
tap(elements["screen-practice"]);
eq(getState().round.i, 1, "normal tap advances to i=1");
eq(elements["word"].textContent, words2[1], "i=1 shows second shuffled word");
clock += 300;
// Back tap inside the zone goes back one word.
tap(elements["screen-practice"], 10, 834);
eq(getState().round.i, 0, "back-zone tap goes back one word");
eq(elements["word"].textContent, words2[0], "back shows previous word");
clock += 300;
// Back tap outside the zone (right of the left third) still advances.
tap(elements["screen-practice"], 300, 834);
eq(getState().round.i, 1, "tap outside the back zone still advances");
eq(elements["word"].textContent, words2[1], "outside-zone tap shows next word");
clock += 300;
// Rapid double back-tap moves back only once (the guard applies to back taps too).
tap(elements["screen-practice"], 10, 834);
tap(elements["screen-practice"], 10, 834);
eq(getState().round.i, 0, "rapid double back-tap moves back once");

tapBubbling(elements["chapter-title"], elements["screen-practice"]);
eq(activeScreen(), "screen-chapters", "chapter-title tap returns to grid");
eq(getState().round, null, "round abandoned on title tap");

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

if (failures.length) {
  console.error(`FAIL — ${failures.length}/${checks} checks failed:`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`PASS — ${checks} checks`);