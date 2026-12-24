'use strict';

const test = require('node:test');
const assert = require('node:assert');

const config = require('../lib/config');
const fold = require('../lib/fold');

const H = 3600000;
const now = 100 * H;

test.beforeEach(() => {
  config.hideAfterMs = 12 * H;
  fold.reset();
});
test.afterEach(() => {
  config.hideAfterMs = 0;
  fold.reset();
});

function run(entries, displays, stamps) {
  const deadlines = [];
  const stampOf = (pane) => stamps[pane];
  const result = fold.plan(entries, new Map(Object.entries(displays)), stampOf, now, deadlines);
  return { ...result, deadlines };
}

// Two workspaces, each with one old idle pane and one working pane.
const pair = {
  entries: [
    { pane: 'p1', workspace: 'w1' },
    { pane: 'p2', workspace: 'w1' },
    { pane: 'p3', workspace: 'w2' },
    { pane: 'p4', workspace: 'w2' },
  ],
  displays: { p1: 'idle_stale', p2: 'working', p3: 'idle_stale', p4: 'working' },
  stamps: { p1: now - 20 * H, p2: now, p3: now - 20 * H, p4: now },
};
const runPair = () => run(pair.entries, pair.displays, pair.stamps);
const hiddenOf = () => [...runPair().hidden].sort();

test('off: nothing folds', () => {
  config.hideAfterMs = 0;
  const { hidden, counts } = run([{ pane: 'p1', workspace: 'w1' }], { p1: 'idle_stale' }, { p1: 0 });
  assert.strictEqual(hidden.size, 0);
  assert.strictEqual(counts.size, 0);
});

const workers = [
  { pane: 'lead', workspace: 'w1' },
  { pane: 'busy', workspace: 'w1', workerOf: 'lead' },
  { pane: 'asks', workspace: 'w1', workerOf: 'lead' },
  { pane: 'orphan', workspace: 'w1', workerOf: 'closed' },
];

test('workers fold while their lead is listed, unless they are blocked', () => {
  config.hideAfterMs = 0;
  const displays = { lead: 'idle_fresh', busy: 'working', asks: 'blocked', orphan: 'working' };
  const { hidden, counts } = run(workers, displays, {});
  assert.deepStrictEqual([...hidden], ['busy']);
  assert.strictEqual(counts.get('w1'), 1);
  fold.toggle('w1');
  assert.strictEqual(run(workers, displays, {}).hidden.size, 0);
});

test('a workspace keeps an old session rather than a newer worker, and a lone worker', () => {
  const entries = [
    { pane: 'lead', workspace: 'w1' },
    { pane: 'busy', workspace: 'w1', workerOf: 'lead' },
    { pane: 'away', workspace: 'w2', workerOf: 'lead' },
  ];
  const { hidden } = run(entries, { lead: 'idle_stale', busy: 'working', away: 'working' }, { lead: now - 20 * H, busy: now });
  assert.deepStrictEqual([...hidden], ['busy']);
});

test('old idle panes fold; recent, working and unstamped ones stay', () => {
  const entries = ['p1', 'p2', 'p3', 'p4', 'p5'].map((pane) => ({ pane, workspace: 'w1' }));
  const { hidden, counts, deadlines } = run(
    entries,
    { p1: 'idle_stale', p2: 'idle_stale', p3: 'idle', p4: 'blocked', p5: 'idle_stale' },
    { p1: now - 13 * H, p2: now - 20 * H, p3: now - 1 * H, p4: now - 30 * H },
  );
  assert.deepStrictEqual([...hidden].sort(), ['p1', 'p2']);
  assert.strictEqual(counts.get('w1'), 2);
  assert.ok(deadlines.includes(now + 11 * H), 'the recent idle pane wakes the daemon when it crosses');
});

test('a workspace keeps its newest pane when all are old', () => {
  const entries = ['p1', 'p2', 'p3'].map((pane) => ({ pane, workspace: 'w1' }));
  const { hidden, counts } = run(
    entries,
    { p1: 'idle_stale', p2: 'idle_stale', p3: 'idle_stale' },
    { p1: now - 30 * H, p2: now - 13 * H, p3: now - 40 * H },
  );
  assert.deepStrictEqual([...hidden].sort(), ['p1', 'p3']);
  assert.strictEqual(counts.get('w1'), 2);
  assert.strictEqual(fold.headerMark('w1', counts), ' ▸ +2');
});

test('an opened workspace shows its old panes and an open mark', () => {
  assert.strictEqual(fold.toggle('w1'), true);
  const { hidden, counts } = runPair();
  assert.deepStrictEqual([...hidden], ['p3']);
  assert.strictEqual(fold.headerMark('w1', counts), ' ▾');
  assert.strictEqual(fold.headerMark('w2', counts), ' ▸ +1');
  assert.strictEqual(fold.toggle('w1'), false);
  assert.deepStrictEqual(hiddenOf(), ['p1', 'p3']);
});

test('fold-all opens every workspace; closing it closes single ones too', () => {
  fold.toggle('w1');
  runPair();
  assert.strictEqual(fold.toggleAll(), true);
  assert.deepStrictEqual(hiddenOf(), []);
  assert.strictEqual(fold.headerMark('w2', runPair().counts), ' ▾');
  assert.strictEqual(fold.toggleAll(), false);
  assert.deepStrictEqual(hiddenOf(), ['p1', 'p3']);
});

test('under fold-all, a single workspace can close and the rest stay open', () => {
  runPair();
  fold.toggleAll();
  runPair();
  assert.strictEqual(fold.toggle('w1'), false);
  assert.deepStrictEqual(hiddenOf(), ['p1']);
  assert.strictEqual(fold.toggle('w1'), true);
  assert.deepStrictEqual(hiddenOf(), []);
});

test('fold-all closes when every workspace was opened one by one', () => {
  fold.toggle('w1');
  fold.toggle('w2');
  assert.deepStrictEqual(hiddenOf(), []);
  assert.strictEqual(fold.toggleAll(), false);
  assert.deepStrictEqual(hiddenOf(), ['p1', 'p3']);
});
