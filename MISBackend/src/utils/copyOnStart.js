/**
 * Fills the new database from inside the trial server, so the two database
 * addresses never leave Render.
 *
 *   OLD_MONGO_URI   the old database (only read)
 *   COPY_ON_START   plan | copy:NAME | recopy:NAME | recopy-mis:NAME | check
 *                   | fresh:NAME (keep only the logins; no old database needed)
 *                   | remove-sample-cards (the built-in Wedding Card item)
 *
 * NAME is any word. A copy with the same NAME is never made twice, so a restart
 * cannot erase anything. Runs only with TEST_MODE=true: a live MIS never copies.
 */
const path = require('path');
const { spawn } = require('child_process');
const { isTestMode } = require('./testMode');

const SCRIPT = path.join(__dirname, '../../scripts/copy-database.js');

/** What to run, or the reason not to. Null when nothing was asked for. */
function readRequest(env = process.env) {
  const asked = String(env.COPY_ON_START || '').trim();
  if (!asked) return null;
  const [, mode, runName = ''] = asked.match(/^(plan|check|copy|recopy|recopy-mis|fresh|remove-sample-cards)(?::([\w-]{1,40}))?$/) || [];
  if (!mode) return { refused: 'COPY_ON_START is not one of the known choices.' };
  if (!isTestMode()) return { refused: 'TEST_MODE is not on.' };
  if (!['fresh', 'remove-sample-cards'].includes(mode) && !env.OLD_MONGO_URI) return { refused: 'OLD_MONGO_URI is not set.' };
  if ((mode === 'fresh' || mode.includes('copy')) && !runName) return { refused: `Give it a name, such as ${mode}:trial1.` };
  return { mode: `--${mode}`, runName };
}

/** Finishes before the MIS opens the database. Never stops the server. */
async function copyOnStart(env = process.env, log = console.log) {
  const request = readRequest(env);
  if (!request) return null;
  if (request.refused) {
    log(`[copy] Not started: ${request.refused}`);
    return null;
  }
  log(`[copy] Starting ${request.mode} ${request.runName}`);
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, request.mode], {
      env: { ...env, NEW_MONGO_URI: env.MONGO_URI, COPY_RUN_NAME: request.runName },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [child.stdout, child.stderr]) {
      require('readline').createInterface({ input: stream }).on('line', (line) => log(`[copy] ${line}`));
    }
    child.on('error', () => resolve(1));
    child.on('close', resolve);
  });
  log(`[copy] Finished: ${code === 0 ? 'OK' : 'NOT OK'}`);
  return code;
}

module.exports = { copyOnStart, readRequest };
