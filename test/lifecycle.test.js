import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { createStateLifecycle } from '../lib/lifecycle.js'
import {
  addTodo,
  GLOBAL_KEY,
  presentState,
  SCOPE_GLOBAL,
  SCOPE_SESSION,
  SCOPE_WORKSPACE,
} from '../lib/store.js'

async function withTempFile(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-workspace-todos-'))
  try {
    await run(path.join(directory, 'todos.json'), directory)
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
}

test('mutate writes an atomic file that a fresh lifecycle reads back', async () => {
  await withTempFile(async file => {
    const first = createStateLifecycle({ file })
    await first.ready
    await first.mutate(state =>
      addTodo(state, SCOPE_WORKSPACE, '/work/a', 'durable', { now: 42, id: () => 'n1' }),
    )

    const second = createStateLifecycle({ file })
    await second.ready
    assert.equal(
      presentState(second.state(), SCOPE_WORKSPACE, '/work/a').todos[0].text,
      'durable',
    )
  })
})

test('workspace, session, and global buckets all persist', async () => {
  await withTempFile(async file => {
    const first = createStateLifecycle({ file })
    await first.ready
    await first.mutate(state =>
      addTodo(state, SCOPE_WORKSPACE, '/work/a', 'workspace', { now: 1, id: () => 'w1' }),
    )
    await first.mutate(state =>
      addTodo(state, SCOPE_SESSION, 'session-1', 'session', { now: 2, id: () => 's1' }),
    )
    await first.mutate(state =>
      addTodo(state, SCOPE_GLOBAL, GLOBAL_KEY, 'global', { now: 3, id: () => 'g1' }),
    )

    const second = createStateLifecycle({ file })
    await second.ready
    assert.equal(presentState(second.state(), SCOPE_WORKSPACE, '/work/a').todos[0].text, 'workspace')
    assert.equal(presentState(second.state(), SCOPE_SESSION, 'session-1').todos[0].text, 'session')
    assert.equal(presentState(second.state(), SCOPE_GLOBAL, GLOBAL_KEY).todos[0].text, 'global')
  })
})

test('a write started before the first read settles keeps the existing TODOs', async () => {
  await withTempFile(async file => {
    await fs.writeFile(
      file,
      JSON.stringify({
        version: 3,
        buckets: [{
          scope: SCOPE_WORKSPACE,
          key: '/work/a',
          todos: [{ id: 'old', text: 'existing', done: false, createdAt: 1, updatedAt: 1 }],
        }],
      }),
      'utf8',
    )

    // Deliberately do not await `ready`: this is the activation window a route
    // request can land in. `mutate` must wait for the read before persisting.
    const lifecycle = createStateLifecycle({ file })
    await lifecycle.mutate(state =>
      addTodo(state, SCOPE_WORKSPACE, '/work/a', 'new', { now: 2, id: () => 'new' }),
    )

    const texts = presentState(lifecycle.state(), SCOPE_WORKSPACE, '/work/a').todos.map(
      todo => todo.text,
    )
    assert.deepEqual(texts, ['new', 'existing'])
  })
})

test('an unparsable file is corrupt and refuses writes until reload', async () => {
  await withTempFile(async file => {
    await fs.writeFile(file, '{ not json', 'utf8')
    const lifecycle = createStateLifecycle({ file })
    await lifecycle.ready
    assert.equal(lifecycle.state().corrupt, true)
    await assert.rejects(
      lifecycle.mutate(state =>
        addTodo(state, SCOPE_WORKSPACE, '/work/a', 'nope', { id: () => 'n1' }),
      ),
      /无法解析/,
    )

    await fs.writeFile(file, JSON.stringify({ version: 3, buckets: [] }), 'utf8')
    await lifecycle.reload()
    assert.equal(lifecycle.state().corrupt, false)
    await lifecycle.mutate(state =>
      addTodo(state, SCOPE_WORKSPACE, '/work/a', 'after repair', { now: 1, id: () => 'n2' }),
    )
    assert.equal(
      presentState(lifecycle.state(), SCOPE_WORKSPACE, '/work/a').todos[0].text,
      'after repair',
    )
  })
})

test('a missing file is an empty state, not an error', async () => {
  await withTempFile(async file => {
    const lifecycle = createStateLifecycle({ file })
    await lifecycle.ready
    assert.equal(lifecycle.state().corrupt, false)
    assert.deepEqual(lifecycle.state().buckets, [])
  })
})

test('a legacy notes file is read as workspace TODOs and the new file is written on mutation', async () => {
  await withTempFile(async (file, directory) => {
    const legacy = path.join(directory, 'notes.json')
    await fs.writeFile(
      legacy,
      JSON.stringify({
        version: 1,
        workspaces: [{
          path: '/work/a',
          notes: [{ id: 'old', text: 'legacy note', createdAt: 1, updatedAt: 1 }],
        }],
      }),
      'utf8',
    )

    const lifecycle = createStateLifecycle({ file, legacyFiles: [legacy] })
    await lifecycle.ready
    const imported = presentState(lifecycle.state(), SCOPE_WORKSPACE, '/work/a').todos
    assert.equal(imported.length, 1)
    assert.equal(imported[0].text, 'legacy note')
    assert.equal(imported[0].done, false)

    await lifecycle.mutate(state =>
      addTodo(state, SCOPE_WORKSPACE, '/work/a', 'new TODO', { now: 2, id: () => 'new' }),
    )
    const written = JSON.parse(await fs.readFile(file, 'utf8'))
    assert.equal(written.version, 3)
    assert.equal(written.buckets[0].todos.length, 2)
    // The old file stays as a backup.
    assert.equal(JSON.parse(await fs.readFile(legacy, 'utf8')).version, 1)
  })
})
