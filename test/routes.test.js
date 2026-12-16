import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'

import { createRoutes, ROUTE_PATHS } from '../lib/routes.js'
import { emptyState, GLOBAL_KEY, SCOPE_GLOBAL, SCOPE_SESSION, SCOPE_WORKSPACE } from '../lib/store.js'

function createDeps() {
  let state = emptyState()
  return {
    ready: Promise.resolve(),
    state: () => state,
    mutate: async transform => {
      state = transform({ version: state.version, buckets: state.buckets })
    },
    reload: async () => {},
  }
}

function request({ method, url, body, remoteAddress = '127.0.0.1' }) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method
  req.url = url
  req.socket = { remoteAddress }
  return req
}

function response() {
  return {
    status: 0,
    headers: undefined,
    body: '',
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(chunk) {
      this.body = chunk
    },
  }
}

function createCaller() {
  const routes = Object.fromEntries(createRoutes(createDeps()).map(route => [route.path, route.handler]))
  return async function call(path, options) {
    const res = response()
    await routes[path](request(options), res)
    return { status: res.status, json: JSON.parse(res.body) }
  }
}

function stateUrl(scope, key) {
  return ROUTE_PATHS.state + '?scope=' + encodeURIComponent(scope) + '&key=' + encodeURIComponent(key)
}

test('a route waits for the first read before answering', async () => {
  let release
  const ready = new Promise(resolve => { release = resolve })
  let reads = 0
  const deps = {
    ready,
    state: () => {
      reads += 1
      return emptyState()
    },
    mutate: async () => {},
    reload: async () => {},
  }
  const handler = createRoutes(deps).find(route => route.path === ROUTE_PATHS.state).handler
  const res = response()
  const pending = handler(
    request({ method: 'GET', url: stateUrl(SCOPE_WORKSPACE, '/work/a') }),
    res,
  )

  await Promise.resolve()
  assert.equal(reads, 0)

  release()
  await pending
  assert.ok(reads > 0)
  assert.equal(res.status, 200)
})

test('GET state returns an empty list for a fresh workspace', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.state, {
    method: 'GET',
    url: stateUrl(SCOPE_WORKSPACE, '/work/a'),
  })
  assert.equal(reply.status, 200)
  assert.deepEqual(reply.json, { todos: [] })
})

test('workspace and session TODOs are isolated', async () => {
  const call = createCaller()
  await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_WORKSPACE, key: '/work/a', text: 'workspace' },
  })
  const session = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_SESSION, key: 'session-1', text: 'session' },
  })
  assert.equal(session.json.todos.length, 1)

  const workspace = await call(ROUTE_PATHS.state, {
    method: 'GET',
    url: stateUrl(SCOPE_WORKSPACE, '/work/a'),
  })
  assert.deepEqual(workspace.json.todos.map(todo => todo.text), ['workspace'])
})

test('GET counts returns open counts for workspace and session buckets', async () => {
  const call = createCaller()
  await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_WORKSPACE, key: '/work/a', text: 'workspace open' },
  })
  const session = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_SESSION, key: 'session-1', text: 'session open' },
  })
  const id = session.json.todos[0].id
  await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'toggle', scope: SCOPE_SESSION, key: 'session-1', id, done: true },
  })
  await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_GLOBAL, key: GLOBAL_KEY, text: 'global open' },
  })

  const reply = await call(ROUTE_PATHS.counts, {
    method: 'GET',
    url: ROUTE_PATHS.counts,
  })
  assert.equal(reply.status, 200)
  assert.deepEqual(reply.json.workspace, { '/work/a': 1 })
  assert.deepEqual(reply.json.session, {})
  assert.equal(reply.json.global, 1)
})

test('POST toggle marks the TODO done and POST delete removes it', async () => {
  const call = createCaller()
  const added = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_WORKSPACE, key: '/work/a', text: 'toggle me' },
  })
  const id = added.json.todos[0].id

  const toggled = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'toggle', scope: SCOPE_WORKSPACE, key: '/work/a', id, done: true },
  })
  assert.equal(toggled.status, 200)
  assert.equal(toggled.json.todos[0].done, true)

  const deleted = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'delete', scope: SCOPE_WORKSPACE, key: '/work/a', id },
  })
  assert.equal(deleted.status, 200)
  assert.deepEqual(deleted.json.todos, [])
})

test('POST edit rewrites the TODO text', async () => {
  const call = createCaller()
  const added = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_WORKSPACE, key: '/work/a', text: 'before' },
  })
  const id = added.json.todos[0].id

  const edited = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'edit', scope: SCOPE_WORKSPACE, key: '/work/a', id, text: 'after' },
  })
  assert.equal(edited.status, 200)
  assert.equal(edited.json.todos[0].text, 'after')
})

test('POST edit with blank text is a 400', async () => {
  const call = createCaller()
  const added = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_WORKSPACE, key: '/work/a', text: 'before' },
  })
  const id = added.json.todos[0].id
  const reply = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'edit', scope: SCOPE_WORKSPACE, key: '/work/a', id, text: '   ' },
  })
  assert.equal(reply.status, 400)
  assert.equal(reply.json.code, 'empty')
})

test('POST clearCompleted removes checked TODOs', async () => {
  const call = createCaller()
  const added = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_SESSION, key: 'session-1', text: 'done' },
  })
  const id = added.json.todos[0].id
  await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'toggle', scope: SCOPE_SESSION, key: 'session-1', id, done: true },
  })
  const cleared = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'clearCompleted', scope: SCOPE_SESSION, key: 'session-1' },
  })
  assert.equal(cleared.status, 200)
  assert.deepEqual(cleared.json.todos, [])
})

test('a non-loopback request is refused before the body is read', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.state, {
    method: 'GET',
    url: stateUrl(SCOPE_WORKSPACE, '/work/a'),
    remoteAddress: '203.0.113.7',
  })
  assert.equal(reply.status, 403)
})

test('the wrong method is refused', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.todos, { method: 'GET', url: ROUTE_PATHS.todos })
  assert.equal(reply.status, 405)
})

test('a missing scope or key is a 400', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.state, { method: 'GET', url: ROUTE_PATHS.state })
  assert.equal(reply.status, 400)
})

test('an invalid scope is a 400', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.state, {
    method: 'GET',
    url: ROUTE_PATHS.state + '?scope=everything&key=x',
  })
  assert.equal(reply.status, 400)
})

test('blank TODO text is a 400 with a stable code', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'add', scope: SCOPE_WORKSPACE, key: '/work/a', text: '   ' },
  })
  assert.equal(reply.status, 400)
  assert.equal(reply.json.code, 'empty')
})

test('toggle requires a boolean done', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'toggle', scope: SCOPE_WORKSPACE, key: '/work/a', id: 'x', done: 'yes' },
  })
  assert.equal(reply.status, 400)
})

test('deleting an absent TODO is idempotent', async () => {
  const call = createCaller()
  const reply = await call(ROUTE_PATHS.todos, {
    method: 'POST',
    url: ROUTE_PATHS.todos,
    body: { op: 'delete', scope: SCOPE_WORKSPACE, key: '/work/a', id: 'missing' },
  })
  assert.equal(reply.status, 200)
  assert.deepEqual(reply.json.todos, [])
})
