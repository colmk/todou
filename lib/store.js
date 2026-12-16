/**
 * Workspace, session, and global TODO state: the pure data layer.
 *
 * Nothing here touches the filesystem or DSH: every function is a plain
 * transform over a `State` value, so the write rules can be exercised directly
 * and the route layer stays a thin validation shell.
 *
 * ## State shape (v3, three scopes)
 *
 * ```json
 * {
 *   "version": 3,
 *   "buckets": [
 *     {
 *       "scope": "workspace",
 *       "key": "/home/me/project",
 *       "todos": [
 *         { "id": "…", "text": "…", "done": false, "createdAt": 1763000000000, "updatedAt": 1763000000000 }
 *       ]
 *     },
 *     {
 *       "scope": "session",
 *       "key": "session-9b9100a3-…",
 *       "todos": []
 *     }
 *   ]
 * }
 * ```
 *
 * A **workspace** bucket is shared by every conversation in that workspace; a
 * **session** bucket belongs to one conversation; the **global** bucket is
 * shared across every workspace and conversation on the machine. The three
 * levels use the same TODO record and the same operations, so the UI only has
 * to choose a scope and a key.
 *
 * `buckets` is an array, not an object keyed by scope+key. A workspace path is
 * user-controlled text, and an object key would let a crafted `__proto__` or
 * `constructor` path touch the prototype instead of storing a TODO. An array
 * has no such key, and lookup stays a simple `find`.
 *
 * A bucket with no TODOs is dropped so the file cannot accumulate dead keys.
 *
 * ## Migration
 *
 * - v2 `workspaces[].todos` and v1 `workspaces[].notes` become `workspace`
 *   buckets. A legacy note has no `done` field, so it reads as an open TODO.
 * - An object map `{ path: [todos] }` from a hand edit is accepted too.
 * - The next write persists the v3 shape; the old file is left on disk.
 *
 * ## What this layer refuses to do
 *
 * - **It never invents an id for an update.** `addTodo` always creates;
 *   `toggleTodo` and `deleteTodo` address an existing id and treat an absent
 *   one as a no-op (two windows racing on the same row both end up consistent).
 * - **It never coerces a field.** Non-string text is ignored rather than
 *   stringified, so a malformed request cannot store `"[object Object]"`.
 * - **It never mutates its input.** Every function returns a new state.
 */

import nodePath from 'node:path'

/** Schema version written into every saved state. */
export const STATE_VERSION = 3

/** Shared-by-workspace scope. */
export const SCOPE_WORKSPACE = 'workspace'

/** One-conversation scope. */
export const SCOPE_SESSION = 'session'

/** One-machine scope shared by every workspace and Session. */
export const SCOPE_GLOBAL = 'global'

/** The single key of the global bucket. */
export const GLOBAL_KEY = 'global'

/** Upper bound on a stored TODO body. Generous: a TODO is human prose. */
export const MAX_TODO_TEXT = 10_000

/** Upper bound on the number of TODOs in one bucket. */
export const MAX_TODOS = 500

/**
 * Upper bound on an accepted workspace path.
 *
 * Real paths are far shorter; the cap exists so a hand-crafted request cannot
 * grow the state file without bound.
 */
export const MAX_WORKSPACE_PATH = 4_096

/**
 * Upper bound on an accepted Session key.
 *
 * Real Session ids are UUIDs; the cap exists so a hand-crafted request cannot
 * grow the state file without bound.
 */
export const MAX_SESSION_KEY = 256

/** The request carried no usable text. */
export class EmptyTodoError extends Error {
  constructor() {
    super('待办内容不能为空')
    this.name = 'EmptyTodoError'
  }
}

/** The bucket already holds {@link MAX_TODOS} entries. */
export class TooManyTodosError extends Error {
  constructor() {
    super(`该范围的待办数量已达上限（${MAX_TODOS} 条），请先删除一些`)
    this.name = 'TooManyTodosError'
  }
}

/** @returns {boolean} true for a non-null, non-array object. */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * @returns {boolean} true for a finite non-negative number.
 *
 * Deliberately not integer-strict: real stamps come from `Date.now()`, and a
 * fractional value can only arrive from a hand-edited file, where preserving it
 * is more useful than rejecting the whole record.
 */
function isStamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Clamp a string field to its limit, or return the fallback for a non-string.
 *
 * @param {unknown} value
 * @param {number} limit
 * @param {string} fallback
 * @returns {string}
 */
function clampText(value, limit, fallback) {
  if (typeof value !== 'string') return fallback
  return value.length > limit ? value.slice(0, limit) : value
}

/**
 * @param {unknown} value
 * @returns {value is 'workspace' | 'session' | 'global'}
 */
export function isScope(value) {
  return value === SCOPE_WORKSPACE || value === SCOPE_SESSION || value === SCOPE_GLOBAL
}

/**
 * Validate one workspace path and canonicalize its spelling.
 *
 * Refused rather than coerced: a blank or absurdly long path would either
 * address no bucket at all or let a crafted request grow the state file.
 * `resolve` collapses `..` and trailing separators so `/work/a` and `/work/a/`
 * are one bucket; it is platform-specific, which is correct because the Host
 * and the workspace live on the same machine.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function requireWorkspacePath(value) {
  if (typeof value !== 'string') throw new TypeError('workspacePath must be a string')
  const text = value.trim()
  if (text === '') throw new TypeError('workspacePath must not be blank')
  if (text.length > MAX_WORKSPACE_PATH) throw new TypeError('workspacePath is too long')
  if (text.includes('\u0000')) throw new TypeError('workspacePath contains a NUL character')
  const path = nodePath.resolve(text)
  if (path.length > MAX_WORKSPACE_PATH) throw new TypeError('workspacePath is too long')
  return path
}

/**
 * Validate one bucket identity.
 *
 * Workspace keys are canonicalized filesystem paths; Session keys are opaque
 * ids whose stability belongs to the Session Controller; the global bucket has
 * exactly one fixed key so it cannot fragment into several global lists.
 *
 * @param {unknown} scope
 * @param {unknown} key
 * @returns {{ scope: 'workspace' | 'session' | 'global', key: string }}
 */
export function requireBucket(scope, key) {
  if (!isScope(scope)) throw new TypeError('scope must be "workspace", "session" or "global"')
  if (typeof key !== 'string') throw new TypeError('key must be a string')
  const text = key.trim()
  if (text === '') throw new TypeError('key must not be blank')
  if (text.includes('\u0000')) throw new TypeError('key contains a NUL character')

  if (scope === SCOPE_WORKSPACE) {
    return { scope, key: requireWorkspacePath(text) }
  }
  if (scope === SCOPE_GLOBAL) {
    if (text !== GLOBAL_KEY) throw new TypeError('global key must be "global"')
    return { scope, key: GLOBAL_KEY }
  }
  if (text.length > MAX_SESSION_KEY) throw new TypeError('session key is too long')
  return { scope, key: text }
}

/**
 * A fresh, empty state.
 *
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }}
 */
export function emptyState() {
  return { version: STATE_VERSION, buckets: [] }
}

/**
 * Normalize one bucket's raw TODO list into records this layer can trust.
 *
 * TODOs without a usable id are dropped: an id is the handle every later
 * toggle/delete needs, so a TODO without one could never be changed. Duplicate
 * ids within one bucket keep the first occurrence. A legacy note entry has no
 * `done` field, so it reads as an open TODO.
 *
 * @param {unknown} list
 * @returns {Array<{ id: string, text: string, done: boolean, createdAt: number, updatedAt: number }>}
 */
function sanitizeTodos(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const todos = []
  for (const entry of list) {
    if (!isRecord(entry)) continue
    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    if (id === '' || seen.has(id)) continue
    const text = clampText(entry.text, MAX_TODO_TEXT, '').trim()
    if (text === '') continue
    seen.add(id)
    const createdAt = isStamp(entry.createdAt) ? entry.createdAt : 0
    const updatedAt = isStamp(entry.updatedAt) ? entry.updatedAt : createdAt
    todos.push({ id, text, done: entry.done === true, createdAt, updatedAt })
  }
  return todos
}

/**
 * Coerce arbitrary parsed JSON into a usable two-scope state.
 *
 * Accepts the v3 `buckets` array, the v2/v1 `workspaces` array, and an object
 * map `{ path: [todos] }` from a hand edit. Anything else is an empty state.
 *
 * @param {unknown} raw
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }}
 */
export function sanitizeState(raw) {
  if (!isRecord(raw)) return emptyState()

  /** @type {Array<{ scope: string, key: string, todos: any[] }>} */
  const buckets = []
  const seen = new Set()

  const push = (scope, key, list) => {
    let bucket
    try {
      bucket = requireBucket(scope, key)
    } catch {
      return
    }
    const identity = bucket.scope + '\u0000' + bucket.key
    if (seen.has(identity)) return
    const normalized = sanitizeTodos(list)
    if (normalized.length === 0) return
    seen.add(identity)
    buckets.push({ scope: bucket.scope, key: bucket.key, todos: normalized })
  }

  if (Array.isArray(raw.buckets)) {
    for (const bucket of raw.buckets) {
      if (!isRecord(bucket)) continue
      push(bucket.scope, bucket.key, bucket.todos)
    }
    return { version: STATE_VERSION, buckets }
  }

  if (Array.isArray(raw.workspaces)) {
    for (const bucket of raw.workspaces) {
      if (!isRecord(bucket)) continue
      push(SCOPE_WORKSPACE, bucket.path, bucket.todos ?? bucket.notes)
    }
    return { version: STATE_VERSION, buckets }
  }

  if (isRecord(raw.workspaces)) {
    for (const [path, value] of Object.entries(raw.workspaces)) {
      if (Array.isArray(value)) push(SCOPE_WORKSPACE, path, value)
      else if (isRecord(value)) push(SCOPE_WORKSPACE, path, value.todos ?? value.notes)
    }
    return { version: STATE_VERSION, buckets }
  }

  return emptyState()
}

/**
 * The TODOs of one bucket, unsorted. A bucket that never wrote a TODO answers
 * `[]` rather than `undefined`, so callers never branch on absence.
 *
 * @param {{ buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @returns {any[]}
 */
export function bucketTodos(state, scope, key) {
  let bucket
  try {
    bucket = requireBucket(scope, key)
  } catch {
    return []
  }
  const found = state.buckets.find(
    entry => entry.scope === bucket.scope && entry.key === bucket.key,
  )
  return found === undefined ? [] : found.todos
}

/**
 * Open TODOs first, then completed; newest touch first within each group, then
 * by id so equal stamps keep a stable order.
 *
 * A TODO that is checked off moves below the open ones, and unchecking it moves
 * it back up — the order a user expects from a list they are working through.
 *
 * @param {Array<{ id: string, done: boolean, updatedAt: number }>} todos
 * @returns {typeof todos} a sorted copy
 */
export function sortTodos(todos) {
  return todos.slice().sort((left, right) => {
    if (left.done !== right.done) return left.done ? 1 : -1
    if (right.updatedAt !== left.updatedAt) return right.updatedAt - left.updatedAt
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  })
}

/**
 * One bucket's TODOs, sorted for presentation.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @returns {{ version: number, todos: any[] }}
 */
export function presentState(state, scope, key) {
  return { version: state.version, todos: sortTodos(bucketTodos(state, scope, key)) }
}

/**
 * Replace one bucket's list, dropping the bucket when it becomes empty.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @param {any[]} todos
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }}
 */
function withBucket(state, scope, key, todos) {
  const buckets = state.buckets
    .filter(entry => !(entry.scope === scope && entry.key === key))
    .concat(todos.length === 0 ? [] : [{ scope, key, todos }])
  return { version: STATE_VERSION, buckets }
}

/**
 * Create one TODO inside one bucket.
 *
 * Ids come from the host (`crypto.randomUUID`), never from the request, so a
 * client cannot choose one.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @param {unknown} text
 * @param {{ now?: number, id?: () => string }} [runtime]
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} the new state
 */
export function addTodo(state, scope, key, text, runtime = {}) {
  const bucket = requireBucket(scope, key)
  const now = typeof runtime.now === 'number' ? runtime.now : Date.now()
  const nextId =
    typeof runtime.id === 'function'
      ? runtime.id
      : () => globalThis.crypto.randomUUID()

  const body = clampText(text, MAX_TODO_TEXT, '').trim()
  if (body === '') throw new EmptyTodoError()

  const todos = bucketTodos(state, bucket.scope, bucket.key)
  if (todos.length >= MAX_TODOS) throw new TooManyTodosError()

  const id = nextId()
  const todo = { id, text: body, done: false, createdAt: now, updatedAt: now }
  return withBucket(state, bucket.scope, bucket.key, [todo, ...todos])
}

/**
 * Set one TODO's completed state.
 *
 * A missing id is a no-op rather than an error: another window may have
 * deleted the row, and the caller's next read reflects the truth. Returning the
 * same state keeps that read cheap.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @param {string} id
 * @param {unknown} done
 * @param {{ now?: number }} [runtime]
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }}
 */
export function toggleTodo(state, scope, key, id, done, runtime = {}) {
  const bucket = requireBucket(scope, key)
  const now = typeof runtime.now === 'number' ? runtime.now : Date.now()
  const todos = bucketTodos(state, bucket.scope, bucket.key)
  const index = todos.findIndex(entry => entry.id === id)
  if (index < 0) return state

  const next = todos.slice()
  next[index] = { ...todos[index], done: done === true, updatedAt: now }
  return withBucket(state, bucket.scope, bucket.key, next)
}

/**
 * Rewrite one TODO's text.
 *
 * Edited text is trimmed and clamped exactly like an added TODO. `done` and
 * `createdAt` are preserved, and `updatedAt` is deliberately left alone: the
 * list is sorted by `updatedAt`, so changing only the wording must not make the
 * row jump to the top while the user is looking at it.
 *
 * A missing id is a no-op for the same reason as toggle/delete: another window
 * may have removed the row, and the caller's next read reflects the truth.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @param {string} id
 * @param {unknown} text
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }}
 */
export function editTodo(state, scope, key, id, text) {
  const bucket = requireBucket(scope, key)
  const body = clampText(text, MAX_TODO_TEXT, '').trim()
  if (body === '') throw new EmptyTodoError()

  const todos = bucketTodos(state, bucket.scope, bucket.key)
  const index = todos.findIndex(entry => entry.id === id)
  if (index < 0) return state

  const next = todos.slice()
  next[index] = { ...todos[index], text: body }
  return withBucket(state, bucket.scope, bucket.key, next)
}

/**
 * Remove one TODO by id from one bucket.
 *
 * Deleting an absent id is a no-op rather than an error: two windows racing on
 * the same row should both end up with it gone.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @param {string} id
 * @returns {{ state: { version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }, removed: boolean }}
 */
export function deleteTodo(state, scope, key, id) {
  const bucket = requireBucket(scope, key)
  const todos = bucketTodos(state, bucket.scope, bucket.key)
  const next = todos.filter(entry => entry.id !== id)
  return {
    state: withBucket(state, bucket.scope, bucket.key, next),
    removed: next.length !== todos.length,
  }
}

/**
 * Remove every completed TODO from one bucket.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @param {string} scope
 * @param {string} key
 * @returns {{ state: { version: number, buckets: Array<{ scope: string, key: string, todos: any[] }> }, removed: number }}
 */
export function clearCompleted(state, scope, key) {
  const bucket = requireBucket(scope, key)
  const todos = bucketTodos(state, bucket.scope, bucket.key)
  const next = todos.filter(entry => entry.done !== true)
  return {
    state: withBucket(state, bucket.scope, bucket.key, next),
    removed: todos.length - next.length,
  }
}
