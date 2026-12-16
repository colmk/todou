/**
 * The loopback HTTP surface the floating TODO panel talks to.
 *
 * Three exact routes, one uniform object envelope each:
 *
 * ```text
 * GET  /plugins/dsh-todo/state?scope=workspace&key=<path>  -> { todos, corrupt? }
 * POST /plugins/dsh-todo/todos                             -> { todos }   (scope + key in body)
 * POST /plugins/dsh-todo/reload?scope=workspace&key=<path> -> { todos, corrupt? }
 * ```
 *
 * **Every route is bucket-scoped.** One panel serves every workspace and every
 * Session, so `scope` (`workspace` or `session`) plus `key` decides whose TODOs
 * are read or written; without it a read would have no bucket to answer from.
 * The pair arrives as query parameters on the two read-shaped routes and inside
 * the JSON body on the write route.
 *
 * Design constraints:
 *
 * - **Structural `req`/`res` only.** Nothing DSH-specific is imported, so the
 *   handlers run under plain objects in a test and under the real web server in
 *   production.
 * - **Loopback only.** This is a write surface for the user's own machine; a
 *   request arriving over the network is refused before any handler logic runs,
 *   including body reading. The route's declared auth policy still applies
 *   inside the web server; this is a second, local-only guard.
 * - **Wait for the first read.** The lifecycle snapshot starts empty; a route
 *   that answered before the file was read would report — or persist — an
 *   empty TODO list. `makeHandler` awaits `deps.ready` before handling.
 * - **Failures stay visible.** An unreadable file becomes a 500 with the reason,
 *   never a 200 with `[]`. A silent empty list would invite the page to "fix"
 *   it with a save.
 * - **A corrupt file refuses writes.** `GET /state` answers with `corrupt: true`
 *   so the page can warn, and every write answers 500 instead of overwriting
 *   bytes that may still be recoverable by hand.
 * - **Recovery is an explicit re-read.** `/reload` re-reads the file; a plain
 *   `/state` answers from the host snapshot and could never see a repaired file.
 * - **`corrupt` appears ONLY when true**, so no client has to tell `false` from
 *   absent.
 */

import {
  addTodo,
  clearCompleted,
  deleteTodo,
  editTodo,
  EmptyTodoError,
  presentState,
  requireBucket,
  toggleTodo,
  TooManyTodosError,
} from './store.js'

/** Route paths, exported so the client half and the tests agree on one source. */
export const ROUTE_PATHS = {
  state: '/plugins/dsh-todo/state',
  todos: '/plugins/dsh-todo/todos',
  reload: '/plugins/dsh-todo/reload',
  counts: '/plugins/dsh-todo/counts',
}

/** Hard cap on an accepted request body: one TODO plus its envelope. */
const MAX_BODY_BYTES = 1024 * 1024

/** @returns {boolean} true for a non-null, non-array object. */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An error carrying the HTTP status and a stable client-facing code. */
class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {string} [code] stable discriminator the page localizes
   */
  constructor(status, message, code) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

/** Strip a zone suffix and lower-case an address. @returns {string | null} */
function normalizeAddress(remoteAddress) {
  if (typeof remoteAddress !== 'string') return null
  const address = remoteAddress.trim().toLowerCase()
  if (address === '') return null
  const zone = address.indexOf('%')
  return zone === -1 ? address : address.slice(0, zone)
}

/** @returns {number[] | null} four octets, or null when not an IPv4 literal */
function parseIPv4(address) {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  const octets = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const value = Number(part)
    if (value > 255) return null
    octets.push(value)
  }
  return octets
}

/** @returns {number[] | null} the embedded IPv4 of an `::ffff:` address */
function parseMappedIPv4(address) {
  if (address.includes('.')) return parseIPv4(address)
  const groups = address.split(':')
  if (groups.length !== 2) return null
  if (!groups.every(group => /^[0-9a-f]{1,4}$/.test(group))) return null
  const high = Number.parseInt(groups[0], 16)
  const low = Number.parseInt(groups[1], 16)
  return [high >> 8, high & 0xff, low >> 8, low & 0xff]
}

/**
 * Is this peer on the loopback interface?
 *
 * Accepts `::1`, the whole `127.0.0.0/8` range, and the IPv4-mapped forms of
 * both. Everything else — including a missing address — is refused.
 *
 * @param {unknown} remoteAddress
 * @returns {boolean}
 */
function isLoopback(remoteAddress) {
  const address = normalizeAddress(remoteAddress)
  if (address === null) return false
  if (address === '::1') return true
  const octets = address.startsWith('::ffff:')
    ? parseMappedIPv4(address.slice('::ffff:'.length))
    : parseIPv4(address)
  return octets !== null && octets[0] === 127
}

/** Consume a body we will not parse, so it cannot stay queued on the socket. */
function drain(req) {
  if (typeof req?.resume === 'function') req.resume()
}

/** @param {any} res @param {number} status @param {unknown} payload */
function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

/**
 * @param {any} res
 * @param {number} status
 * @param {string} message
 * @param {string} [code] stable discriminator, present only when the page can act on it
 */
function sendError(res, status, message, code) {
  sendJson(res, status, typeof code === 'string' && code !== '' ? { error: message, code } : { error: message })
}

/**
 * Read the request body as text, enforcing {@link MAX_BODY_BYTES} while
 * accumulating (a `Content-Length` header is attacker-controlled and may be
 * absent entirely).
 *
 * @param {any} req
 * @returns {Promise<string>}
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false

    const fail = message => {
      if (settled) return
      settled = true
      reject(new HttpError(400, message))
    }

    req.on('data', chunk => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > MAX_BODY_BYTES) {
        fail('请求体超过上限')
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', () => fail('请求体读取失败'))
  })
}

/**
 * Parse a JSON request body. An empty body is an error here on purpose: both
 * POST routes require a payload, and `JSON.parse('')` would only produce a
 * confusing syntax message.
 *
 * @param {any} req
 * @returns {Promise<unknown>}
 */
async function readJsonBody(req) {
  const text = await readBody(req)
  if (text.trim() === '') throw new HttpError(400, '请求体不能为空')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, '请求体不是合法的 JSON')
  }
}

/** @returns {string} a short readable reason from anything thrown */
function describeFailure(error) {
  if (error instanceof Error) {
    const message = typeof error.message === 'string' && error.message !== '' ? error.message : '未知错误'
    return message
  }
  if (typeof error === 'string' && error !== '') return error
  return '未知错误'
}

/**
 * Validate one `(scope, key)` pair arriving from the network.
 *
 * @param {unknown} scope
 * @param {unknown} key
 * @returns {{ scope: 'workspace' | 'session', key: string }}
 */
function requireBucketFromRequest(scope, key) {
  try {
    return requireBucket(scope, key)
  } catch (error) {
    if (error instanceof TypeError) throw new HttpError(400, error.message)
    throw error
  }
}

/**
 * Read the bucket identity from a request URL's query string.
 *
 * @param {any} req
 * @returns {{ scope: 'workspace' | 'session', key: string }}
 */
function bucketFromUrl(req) {
  const raw = typeof req?.url === 'string' ? req.url : ''
  const start = raw.indexOf('?')
  if (start === -1) throw new HttpError(400, '缺少 scope 和 key，无法定位待办')
  const params = new URLSearchParams(raw.slice(start + 1))
  const scope = params.get('scope')
  const key = params.get('key')
  if (scope === null || scope.trim() === '' || key === null || key.trim() === '') {
    throw new HttpError(400, '缺少 scope 和 key，无法定位待办')
  }
  return requireBucketFromRequest(scope, key)
}

/**
 * Validate a `/todos` payload.
 *
 * `scope` and `key` are required here because this route already carries a body
 * and the write must land in exactly one bucket.
 *
 * @param {unknown} body
 * @returns {{ op: 'add', scope: string, key: string, text: string }
 *   | { op: 'toggle', scope: string, key: string, id: string, done: boolean }
 *   | { op: 'delete', scope: string, key: string, id: string }
 *   | { op: 'clearCompleted', scope: string, key: string }}
 */
function validateTodosPayload(body) {
  if (!isRecord(body)) throw new HttpError(400, '请求体必须是 JSON 对象')
  const bucket = requireBucketFromRequest(body.scope, body.key)

  if (body.op === 'add') {
    if (typeof body.text !== 'string') throw new HttpError(400, 'add 需要非空字符串 text')
    return { op: 'add', ...bucket, text: body.text }
  }
  if (body.op === 'toggle') {
    if (typeof body.id !== 'string' || body.id.trim() === '') {
      throw new HttpError(400, 'toggle 需要非空字符串 id')
    }
    if (typeof body.done !== 'boolean') throw new HttpError(400, 'toggle 需要布尔值 done')
    return { op: 'toggle', ...bucket, id: body.id, done: body.done }
  }
  if (body.op === 'edit') {
    if (typeof body.id !== 'string' || body.id.trim() === '') {
      throw new HttpError(400, 'edit 需要非空字符串 id')
    }
    if (typeof body.text !== 'string') throw new HttpError(400, 'edit 需要非空字符串 text')
    return { op: 'edit', ...bucket, id: body.id, text: body.text }
  }
  if (body.op === 'delete') {
    if (typeof body.id !== 'string' || body.id.trim() === '') {
      throw new HttpError(400, 'delete 需要非空字符串 id')
    }
    return { op: 'delete', ...bucket, id: body.id }
  }
  if (body.op === 'clearCompleted') {
    return { op: 'clearCompleted', ...bucket }
  }
  throw new HttpError(
    400,
    `op 必须是 "add"、"toggle"、"edit"、"delete" 或 "clearCompleted"，收到 ${String(body.op)}`,
  )
}

/**
 * Read the current state, converting infrastructure failures into a 500.
 *
 * @param {{ state: () => any }} deps
 * @returns {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }>, corrupt: boolean }}
 */
function readState(deps) {
  let state
  try {
    state = deps.state()
  } catch (error) {
    throw new HttpError(500, `读取待办状态失败：${describeFailure(error)}`, 'load-failed')
  }
  if (!isRecord(state) || !Array.isArray(state.buckets)) {
    throw new HttpError(500, '待办状态不是预期的结构')
  }
  return state
}

/**
 * The `{ todos, corrupt? }` envelope both read-shaped routes answer.
 *
 * One helper so the two cannot drift: `corrupt` is added only when true.
 *
 * @param {{ version: number, buckets: Array<{ scope: string, key: string, todos: any[] }>, corrupt: boolean }} state
 * @param {string} scope
 * @param {string} key
 */
function stateBody(state, scope, key) {
  const body = { todos: presentState(state, scope, key).todos }
  if (state.corrupt === true) body.corrupt = true
  return body
}

/**
 * Open counts for every bucket.
 *
 * The sidebar decorates each Session row without loading its TODO list, and the
 * panel labels both scopes before either is opened. Returning the complete
 * small map once is cheaper than one request per row and keeps both surfaces on
 * the same numbers.
 *
 * @param {{ buckets: Array<{ scope: string, key: string, todos: any[] }> }} state
 * @returns {{ workspace: Record<string, number>, session: Record<string, number>, global: number }}
 */
function countsBody(state) {
  /** @type {Record<string, number>} */
  const workspace = {}
  /** @type {Record<string, number>} */
  const session = {}
  let global = 0
  for (const bucket of state.buckets) {
    const open = bucket.todos.reduce((count, todo) => count + (todo.done === true ? 0 : 1), 0)
    if (open <= 0) continue
    if (bucket.scope === 'workspace') workspace[bucket.key] = open
    else if (bucket.scope === 'session') session[bucket.key] = open
    else if (bucket.scope === 'global') global += open
  }
  return { workspace, session, global }
}

/**
 * Apply one mutation and read the committed result back.
 *
 * Reading back through `deps.state()` (rather than trusting the transform's
 * return value) keeps this layer honest: whatever the persistence layer
 * normalized is what the browser is told about.
 *
 * @param {{ state: () => any, mutate: (fn: (current: any) => any) => Promise<void> }} deps
 * @param {(current: any) => any} transform
 */
async function applyMutation(deps, transform) {
  readState(deps)
  try {
    await deps.mutate(transform)
  } catch (error) {
    if (error instanceof EmptyTodoError) throw new HttpError(400, error.message, 'empty')
    if (error instanceof TooManyTodosError) throw new HttpError(400, error.message, 'too-many')
    if (error?.code === 'corrupt') {
      throw new HttpError(500, '待办文件无法解析，已拒绝写入', 'corrupt')
    }
    if (error?.code === 'save-failed') {
      throw new HttpError(500, `写入工作区待办状态失败：${describeFailure(error)}`, 'save-failed')
    }
    throw new HttpError(500, `写入工作区待办状态失败：${describeFailure(error)}`, 'internal')
  }
  return readState(deps)
}

/**
 * Build the routes.
 *
 * @param {{
 *   ready: Promise<void>,
 *   state: () => any,
 *   mutate: (fn: (current: any) => any) => Promise<void>,
 *   reload: () => Promise<void>,
 * }} deps
 * @returns {{ kind: 'exact', path: string, handler: (req: any, res: any) => Promise<void> }[]}
 */
export function createRoutes(deps) {
  if (typeof deps?.state !== 'function' || typeof deps?.mutate !== 'function') {
    throw new TypeError('createRoutes 需要 { state, mutate } 两个函数')
  }
  // Required, not optional: without it `/reload` could only re-read memory and
  // would advertise a recovery it cannot deliver.
  if (typeof deps?.reload !== 'function') throw new TypeError('createRoutes 需要 reload 函数')
  // Required: the snapshot is empty until the first read settles, and a route
  // that answered from it would report (or persist) an empty TODO list.
  if (deps.ready === null || typeof deps.ready?.then !== 'function') {
    throw new TypeError('createRoutes 需要 ready Promise')
  }

  /**
   * Wrap one route body with the guards every route shares. Order matters:
   * loopback, then method, then the first-read wait, then body — a remote
   * caller learns nothing about a route's payload contract.
   *
   * @param {'GET' | 'POST'} method
   * @param {(body: unknown, req: any) => Promise<{ status: number, body: unknown }>} handle
   */
  function makeHandler(method, handle) {
    return async function handler(req, res) {
      if (!isLoopback(req?.socket?.remoteAddress)) {
        drain(req)
        sendError(res, 403, '只接受来自本机回环地址的请求')
        return
      }
      if (req.method !== method) {
        drain(req)
        sendError(res, 405, `该路径只支持 ${method}`)
        return
      }
      try {
        // The read is started at activation; no request may answer from the
        // empty initial snapshot or write over the file before it settles.
        await deps.ready
        const body = method === 'POST' ? await readJsonBody(req) : undefined
        const result = await handle(body, req)
        sendJson(res, result.status, result.body)
      } catch (error) {
        if (error instanceof HttpError) {
          sendError(res, error.status, error.message, error.code)
          return
        }
        sendError(res, 500, `处理请求失败：${describeFailure(error)}`, 'internal')
      }
    }
  }

  return [
    {
      kind: 'exact',
      path: ROUTE_PATHS.state,
      handler: makeHandler('GET', async (_body, req) => {
        const bucket = bucketFromUrl(req)
        return { status: 200, body: stateBody(readState(deps), bucket.scope, bucket.key) }
      }),
    },
    {
      kind: 'exact',
      path: ROUTE_PATHS.reload,
      handler: makeHandler('POST', async (_body, req) => {
        const bucket = bucketFromUrl(req)
        // The only thing here that touches disk. A still-unparsable file is not
        // a reload failure: the read succeeded and the flag rides along, while
        // writes stay refused.
        try {
          await deps.reload()
        } catch (error) {
          throw new HttpError(500, `重新读取待办状态失败：${describeFailure(error)}`)
        }
        return { status: 200, body: stateBody(readState(deps), bucket.scope, bucket.key) }
      }),
    },
    {
      kind: 'exact',
      path: ROUTE_PATHS.counts,
      handler: makeHandler('GET', async () => ({
        status: 200,
        body: countsBody(readState(deps)),
      })),
    },
    {
      kind: 'exact',
      path: ROUTE_PATHS.todos,
      handler: makeHandler('POST', async body => {
        const action = validateTodosPayload(body)
        const state = await applyMutation(deps, current => {
          if (action.op === 'add') return addTodo(current, action.scope, action.key, action.text)
          if (action.op === 'toggle') {
            return toggleTodo(current, action.scope, action.key, action.id, action.done)
          }
          if (action.op === 'edit') {
            return editTodo(current, action.scope, action.key, action.id, action.text)
          }
          if (action.op === 'delete') {
            return deleteTodo(current, action.scope, action.key, action.id).state
          }
          return clearCompleted(current, action.scope, action.key).state
        })
        return { status: 200, body: stateBody(state, action.scope, action.key) }
      }),
    },
  ]
}
