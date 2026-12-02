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
// the rule and the set of opened workspaces.
//
// Opened workspaces live in the daemon's memory only. Workspace ids start over
// with each Herdr server, so a persisted set would open some other workspace
// after a restart.

const config = require('./config');

const HIDDEN_TOKEN = 'fold_hidden';

const opened = new Set();
// Set by `fold-all`: every workspace counts as opened.
let allOpen = false;

function isOpen(workspace) {
  return allOpen || opened.has(workspace);
}

function enabled() {
  return config.hideAfterMs > 0;
}

// Open or close every fold at once; returns whether they are now open. Closing
// also closes the workspaces opened one by one, so the key always lands on
// "all hidden" or "all shown".
function toggleAll() {
  allOpen = !allOpen;
  if (!allOpen) opened.clear();
  return allOpen;
}

// Toggle one workspace's fold; returns whether it is now open.
function toggle(workspace) {
  if (opened.has(workspace)) opened.delete(workspace);
  else opened.add(workspace);
  return opened.has(workspace);
}

// Which panes to leave out this frame. A pane folds when it is idle (any of
// the idle tiers) and its last turn is at least `hideAfterMs` ago; a pane with
// no activity stamp has no known age and stays. Every workspace keeps its most
// recent pane, so its header (pinned to its first visible pane) and the count
// on it stay on screen. `counts` holds the number of folded-away panes per
// workspace, also for opened workspaces (their header says it can close).
// Pushes the moments at which a pane crosses the threshold onto `deadlines`.
function plan(entries, displays, lastWorkingAt, now, deadlines = []) {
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
      const at = lastWorkingAt.get(entry.pane);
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
  return { hidden, counts, isOpen };
}

// The suffix on a workspace header: closed fold with its count, or an open one.
function headerMark(workspace, counts, open = isOpen) {
  const n = counts.get(workspace);
  if (!n) return '';
  return open(workspace) ? ' ▾' : ` ▸ +${n}`;
}

module.exports = { HIDDEN_TOKEN, enabled, toggle, toggleAll, isOpen, plan, headerMark, opened };
