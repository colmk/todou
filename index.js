/**
 * Workspace TODOs — Host entry.
 *
 * Two jobs, both delegated:
 *
 * - `lib/lifecycle.js` owns the state file: one in-memory snapshot, atomic
 *   temp-file-plus-rename writes, the corruption guard, a serialized write
 *   chain, and one-time migration from the notes release.
 * - `lib/routes.js` owns the loopback HTTP surface the floating panel talks to:
 *   request validation, the loopback guard, and the JSON envelopes.
 *
 * `webServer` is optional. The routes are the only browser-facing surface, so
 * the plugin stays active in a profile without a web server and simply
 * registers nothing there instead of failing activation.
 *
 * TODOs belong to a workspace directory, not to a Session. They must survive
 * across conversations and process restarts, so this state deliberately does
 * not live in a session log: the file is per machine, and the workspace path is
 * the bucket key inside it.
 */

import path from 'node:path'
import { homedir } from 'node:os'

import { createStateLifecycle } from './lib/lifecycle.js'
import { createRoutes } from './lib/routes.js'

/** Directory for plugin-owned files under the Harness home. */
const PLUGIN_DATA_DIR = 'plugin-data'

/** Current file name inside {@link PLUGIN_DATA_DIR}. */
const STATE_FILE_NAME = 'dsh-todo.json'

/**
 * Files written by the notes release, read once when the current file does not
 * exist yet. The old file stays on disk as a backup.
 */
const LEGACY_STATE_FILE_NAMES = ['dsh-workspace-todos.json', 'dsh-workspace-notes.json']

/**
 * Directory for plugin-owned files under the Harness home.
 *
 * `$DSH_HOME` wins when set (the desktop build always sets it); otherwise the
 * documented default `~/.dsh` applies. Resolved per call rather than at module
 * scope so a swapped environment is not masked by the first value.
 *
 * @returns {string}
 */
function pluginDataDirectory() {
  const configured = process.env.DSH_HOME
  const home =
    typeof configured === 'string' && configured.trim() !== ''
      ? configured
      : path.join(homedir(), '.dsh')
  return path.join(home, PLUGIN_DATA_DIR)
}

/**
 * @param {string} [name] file name inside the plugin data directory
 * @returns {string}
 */
function stateFilePath(name = STATE_FILE_NAME) {
  return path.join(pluginDataDirectory(), name)
}

/**
 * @param {any} ctx the plugin context
 */
export function apply(ctx) {
  const lifecycle = createStateLifecycle({
    file: stateFilePath(),
    legacyFiles: LEGACY_STATE_FILE_NAMES.map(name => stateFilePath(name)),
    logger: ctx.logger,
  })

  // Nothing awaits `ready` here, and a rejection there would be an unhandled
  // rejection reported as a process warning. `lifecycle` logs the failure and
  // keeps it for `state()` to rethrow; routes await `ready` before answering.
  lifecycle.ready.catch(() => {})

  const deps = {
    // Routes await the first read before answering or mutating: the snapshot
    // starts empty, and a write that ran before the file was read would
    // persist that empty snapshot over the user's TODOs.
    ready: lifecycle.ready,
    state: () => lifecycle.state(),
    mutate: fn => lifecycle.mutate(fn),
    reload: () => lifecycle.reload(),
  }

  // Routes exist only where a web server does. `ctx.inject` keeps the plugin
  // active when there is none.
  ctx.inject(['webServer'], webCtx => {
    webCtx.effect(() => {
      const disposers = createRoutes(deps).map(route => webCtx.webServer.register(route))
      return () => {
        for (const dispose of disposers) dispose()
      }
    }, 'dsh-todo: routes')
  })
}
