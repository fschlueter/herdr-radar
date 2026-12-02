'use strict';

// Folding: idle sessions whose last turn is older than `hide_after_minutes`
// drop out of the Agents panel, per workspace, behind a count on the
// workspace header (`▸ +3`). The `fold` action opens or closes the focused
// workspace's fold, `fold-all` every workspace's.
//
// Herdr's panel has no collapsible groups, and rows are panes, so there is no
// header row of our own to click. What it does have is a filter on the view
// override (lib/view.js apply): panes carrying the `fold_hidden` token are left
// out. The frame (lib/frame.js) decides which panes carry it; this module holds
// the rule and which workspaces are open. Only the grouped view folds: the flat
// one has no headers to carry the count, so hidden sessions would vanish
// without a trace.
//
// Open workspaces live in the daemon's memory only. Workspace ids start over
// with each Herdr server, so a persisted set would open some other workspace
// after a restart.

const config = require('./config');

const HIDDEN_TOKEN = 'fold_hidden';

const opened = new Set();
// Set by `fold-all`: every workspace counts as open.
let allOpen = false;
// Workspaces with folded-away panes as of the last plan, for the toggles to
// act on what is on screen.
let lastCounts = new Map();

function enabled() {
  return config.hideAfterMs > 0;
}

function isOpen(workspace) {
  return allOpen || opened.has(workspace);
}

// Open or close every fold at once; returns whether they are now open. Decided
// from what is shown: when every workspace with old sessions is open (all at
// once or one by one), this closes them all, otherwise it opens them all.
function toggleAll() {
  const allShown = allOpen || (lastCounts.size > 0 && [...lastCounts.keys()].every((ws) => opened.has(ws)));
  opened.clear();
  allOpen = !allShown;
  return allOpen;
}

// Toggle one workspace's fold; returns whether it is now open. Under
// `fold-all` the others stay open: they move into `opened` one by one.
function toggle(workspace) {
  if (allOpen) {
    allOpen = false;
    for (const ws of lastCounts.keys()) opened.add(ws);
    opened.delete(workspace);
  } else if (opened.has(workspace)) opened.delete(workspace);
  else opened.add(workspace);
  return isOpen(workspace);
}

// Which panes to leave out this frame. `stampOf(pane)` is the pane's last
// turn as the views sort on it (lib/frame.js sortKeys, render hook applied).
// A pane folds when it is idle (any of the idle tiers) and its last turn is at
// least `hideAfterMs` ago; a pane with no stamp has no known age and stays.
// Every workspace keeps its most recent pane, so its header (pinned to its
// first visible pane) and the count on it stay on screen. `counts` holds the
// number of folded-away panes per workspace, also for open workspaces (their
// header says it can close). Pushes the moments at which a pane crosses the
// threshold onto `deadlines`.
function plan(entries, displays, stampOf, now, deadlines = []) {
  const hidden = new Set();
  const counts = new Map();
  if (!enabled()) return { hidden, counts, isOpen };

  const byWorkspace = new Map();
  for (const entry of entries) {
    if (!entry.workspace) continue;
    if (!byWorkspace.has(entry.workspace)) byWorkspace.set(entry.workspace, []);
    byWorkspace.get(entry.workspace).push(entry);
  }
  for (const [ws, members] of byWorkspace) {
    const old = [];
    for (const entry of members) {
      const at = stampOf(entry.pane);
      if (typeof at !== 'number' || !String(displays.get(entry.pane) ?? '').startsWith('idle')) continue;
      const crossing = at + config.hideAfterMs;
      if (crossing > now) deadlines.push(crossing);
      else old.push({ pane: entry.pane, at });
    }
    if (old.length === members.length) {
      // Keep the newest; ties keep the first in list order.
      let keep = old[0];
      for (const candidate of old) if (candidate.at > keep.at) keep = candidate;
      old.splice(old.indexOf(keep), 1);
    }
    if (old.length === 0) continue;
    counts.set(ws, old.length);
    if (!isOpen(ws)) for (const { pane } of old) hidden.add(pane);
  }
  lastCounts = counts;
  return { hidden, counts, isOpen };
}

// The suffix on a workspace header: closed fold with its count, or an open one.
function headerMark(workspace, counts, open = isOpen) {
  const n = counts.get(workspace);
  if (!n) return '';
  return open(workspace) ? ' ▾' : ` ▸ +${n}`;
}

// Back to nothing open; for tests.
function reset() {
  opened.clear();
  allOpen = false;
  lastCounts = new Map();
}

module.exports = { HIDDEN_TOKEN, enabled, toggle, toggleAll, isOpen, plan, headerMark, reset };
