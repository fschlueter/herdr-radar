#!/usr/bin/env node
'use strict';

require('../lib/node-version');

// Open or close the fold of the focused workspace (lib/fold.js): the idle
// sessions older than `hide_after_minutes` come back into the Agents panel, or
// go again. Herdr passes the focused workspace as HERDR_WORKSPACE_ID; a
// workspace id given as the first argument wins. `--all` toggles every
// workspace at once.
//
// A thin client like bin/agent-view.js. The opened set lives in the resident
// daemon, so without a daemon there is nothing to toggle.

const control = require('../lib/control');
const config = require('../lib/config');

async function main() {
  if (!(config.hideAfterMs > 0)) {
    console.log('fold: off (set hide_after_minutes in the plugin config)');
    return;
  }
  const all = process.argv.includes('--all');
  const workspace = all ? null : (process.argv[2] ?? process.env.HERDR_WORKSPACE_ID);
  if (!all && !workspace) {
    console.log('fold: no focused workspace');
    process.exitCode = 1;
    return;
  }
  const reply = await control.request(all ? { cmd: 'fold', all: true } : { cmd: 'fold', workspace }, 3000);
  if (reply?.error === 'unknown_command') {
    console.log('fold: the running daemon predates folding (run the "Agent state: restart animator" action)');
    process.exitCode = 1;
    return;
  }
  if (!reply?.ok || !reply.applied) {
    console.log('fold: no daemon answered (run the "Agent state: start animator" action)');
    process.exitCode = 1;
    return;
  }
  console.log(`fold: ${all ? 'all' : workspace} ${reply.open ? 'open' : 'closed'}`);
}

main();
