'use strict';

const test = require('node:test');
const assert = require('node:assert');

const config = require('../lib/config');
const fold = require('../lib/fold');

const H = 3600000;
const now = 100 * H;

function run(entries, displays, stamps) {
  const deadlines = [];
  const result = fold.plan(entries, new Map(Object.entries(displays)), new Map(Object.entries(stamps)), now, deadlines);
  return { ...result, deadlines };
}

test('off by default: nothing folds', () => {
  config.hideAfterMs = 0;
  const { hidden, counts } = run([{ pane: 'p1', workspace: 'w1' }], { p1: 'idle_stale' }, { p1: 0 });
  assert.strictEqual(hidden.size, 0);
  assert.strictEqual(counts.size, 0);
});

test('old idle panes fold; recent, working and unstamped ones stay', () => {
  config.hideAfterMs = 12 * H;
  fold.opened.clear();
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
  config.hideAfterMs = 12 * H;
  fold.opened.clear();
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
  config.hideAfterMs = 12 * H;
  fold.opened.clear();
  assert.strictEqual(fold.toggle('w1'), true);
  const entries = [
    { pane: 'p1', workspace: 'w1' },
    { pane: 'p2', workspace: 'w1' },
    { pane: 'p3', workspace: 'w2' },
    { pane: 'p4', workspace: 'w2' },
  ];
  const old = now - 20 * H;
  const { hidden, counts } = run(
    entries,
    { p1: 'idle_stale', p2: 'working', p3: 'idle_stale', p4: 'working' },
    { p1: old, p2: now, p3: old, p4: now },
  );
  assert.deepStrictEqual([...hidden], ['p3']);
  assert.strictEqual(fold.headerMark('w1', counts), ' ▾');
  assert.strictEqual(fold.headerMark('w2', counts), ' ▸ +1');
  assert.strictEqual(fold.toggle('w1'), false);
  config.hideAfterMs = 0;
});

test('fold-all opens every workspace; closing it closes single ones too', () => {
  config.hideAfterMs = 12 * H;
  fold.opened.clear();
  fold.toggle('w1');
  const entries = [
    { pane: 'p1', workspace: 'w1' },
    { pane: 'p2', workspace: 'w1' },
    { pane: 'p3', workspace: 'w2' },
    { pane: 'p4', workspace: 'w2' },
  ];
  const displays = { p1: 'idle_stale', p2: 'working', p3: 'idle_stale', p4: 'working' };
  const old = now - 20 * H;
  const stamps = { p1: old, p2: now, p3: old, p4: now };
  assert.strictEqual(fold.toggleAll(), true);
  assert.strictEqual(run(entries, displays, stamps).hidden.size, 0);
  assert.strictEqual(fold.headerMark('w2', run(entries, displays, stamps).counts), ' ▾');
  assert.strictEqual(fold.toggleAll(), false);
  assert.deepStrictEqual([...run(entries, displays, stamps).hidden].sort(), ['p1', 'p3']);
  config.hideAfterMs = 0;
});
