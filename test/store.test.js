import test from 'node:test'
import assert from 'node:assert/strict'

import {
  addTodo,
  bucketTodos,
  clearCompleted,
  deleteTodo,
  editTodo,
  emptyState,
  MAX_TODOS,
  presentState,
  sanitizeState,
  toggleTodo,
  TooManyTodosError,
  EmptyTodoError,
  GLOBAL_KEY,
  SCOPE_GLOBAL,
  SCOPE_SESSION,
  SCOPE_WORKSPACE,
} from '../lib/store.js'

test('addTodo creates a workspace bucket and sorts open TODOs first', () => {
  let state = emptyState()
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'first', { now: 1, id: () => 'n1' })
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'second', { now: 2, id: () => 'n2' })
  assert.deepEqual(
    presentState(state, SCOPE_WORKSPACE, '/work/a').todos.map(todo => todo.text),
    ['second', 'first'],
  )
  assert.equal(state.buckets.length, 1)
})

test('workspace, session, and global buckets are independent', () => {
  let state = emptyState()
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'workspace item', { now: 1, id: () => 'w1' })
  state = addTodo(state, SCOPE_SESSION, 'session-1', 'session item', { now: 2, id: () => 's1' })
  state = addTodo(state, SCOPE_GLOBAL, GLOBAL_KEY, 'global item', { now: 3, id: () => 'g1' })

  assert.deepEqual(bucketTodos(state, SCOPE_WORKSPACE, '/work/a').map(todo => todo.text), ['workspace item'])
  assert.deepEqual(bucketTodos(state, SCOPE_SESSION, 'session-1').map(todo => todo.text), ['session item'])
  assert.deepEqual(bucketTodos(state, SCOPE_GLOBAL, GLOBAL_KEY).map(todo => todo.text), ['global item'])
  assert.deepEqual(bucketTodos(state, SCOPE_SESSION, 'session-2'), [])
})

test('addTodo rejects blank text and clamps long text', () => {
  assert.throws(
    () => addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', '   ', { id: () => 'x' }),
    EmptyTodoError,
  )
  const long = 'x'.repeat(10_500)
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', long, { id: () => 'x' })
  assert.equal(bucketTodos(state, SCOPE_WORKSPACE, '/work/a')[0].text.length, 10_000)
})

test('a bucket is capped at MAX_TODOS', () => {
  let state = emptyState()
  state.buckets = [{
    scope: SCOPE_WORKSPACE,
    key: '/work/a',
    todos: Array.from({ length: MAX_TODOS }, (_, i) => ({
      id: `n${i}`, text: 'x', done: false, createdAt: 1, updatedAt: 1,
    })),
  }]
  assert.throws(
    () => addTodo(state, SCOPE_WORKSPACE, '/work/a', 'one more', { id: () => 'new' }),
    TooManyTodosError,
  )
})

test('toggleTodo moves a completed TODO below the open ones', () => {
  let state = emptyState()
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'first', { now: 1, id: () => 'n1' })
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'second', { now: 2, id: () => 'n2' })
  state = toggleTodo(state, SCOPE_WORKSPACE, '/work/a', 'n1', true, { now: 3 })

  const todos = presentState(state, SCOPE_WORKSPACE, '/work/a').todos
  assert.deepEqual(todos.map(todo => [todo.id, todo.done]), [['n2', false], ['n1', true]])
})

test('toggleTodo on an absent id is a no-op', () => {
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', 'only', { now: 1, id: () => 'n1' })
  assert.equal(toggleTodo(state, SCOPE_WORKSPACE, '/work/a', 'nope', true), state)
})

test('editTodo rewrites text without changing done state or order', () => {
  let state = emptyState()
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'first', { now: 1, id: () => 'n1' })
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'second', { now: 2, id: () => 'n2' })
  state = toggleTodo(state, SCOPE_WORKSPACE, '/work/a', 'n1', true, { now: 3 })
  state = editTodo(state, SCOPE_WORKSPACE, '/work/a', 'n1', 'first, edited')

  const todos = presentState(state, SCOPE_WORKSPACE, '/work/a').todos
  assert.deepEqual(todos.map(todo => [todo.id, todo.text, todo.done]), [
    ['n2', 'second', false],
    ['n1', 'first, edited', true],
  ])
})

test('editTodo rejects blank text and clamps long text', () => {
  let state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', 'body', { now: 1, id: () => 'n1' })
  assert.throws(
    () => editTodo(state, SCOPE_WORKSPACE, '/work/a', 'n1', '   '),
    EmptyTodoError,
  )
  state = editTodo(state, SCOPE_WORKSPACE, '/work/a', 'n1', 'x'.repeat(10_500))
  assert.equal(bucketTodos(state, SCOPE_WORKSPACE, '/work/a')[0].text.length, 10_000)
})

test('editTodo on an absent id is a no-op', () => {
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', 'body', { now: 1, id: () => 'n1' })
  assert.equal(editTodo(state, SCOPE_WORKSPACE, '/work/a', 'nope', 'changed'), state)
})

test('deleteTodo removes the TODO and drops an empty bucket', () => {
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', 'only', { now: 1, id: () => 'n1' })
  const deleted = deleteTodo(state, SCOPE_WORKSPACE, '/work/a', 'n1')
  assert.equal(deleted.removed, true)
  assert.deepEqual(deleted.state.buckets, [])
})

test('deleteTodo treats an absent id as a no-op', () => {
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a', 'only', { now: 1, id: () => 'n1' })
  const deleted = deleteTodo(state, SCOPE_WORKSPACE, '/work/a', 'nope')
  assert.equal(deleted.removed, false)
  assert.equal(presentState(state, SCOPE_WORKSPACE, '/work/a').todos.length, 1)
})

test('clearCompleted removes only checked TODOs', () => {
  let state = emptyState()
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'keep', { now: 1, id: () => 'n1' })
  state = addTodo(state, SCOPE_WORKSPACE, '/work/a', 'drop', { now: 2, id: () => 'n2' })
  state = toggleTodo(state, SCOPE_WORKSPACE, '/work/a', 'n2', true, { now: 3 })

  const cleared = clearCompleted(state, SCOPE_WORKSPACE, '/work/a')
  assert.equal(cleared.removed, 1)
  assert.deepEqual(
    presentState(cleared.state, SCOPE_WORKSPACE, '/work/a').todos.map(todo => todo.text),
    ['keep'],
  )
})

test('sanitizeState accepts the v3 buckets form', () => {
  const state = sanitizeState({
    version: 3,
    buckets: [
      {
        scope: SCOPE_WORKSPACE,
        key: '/work/a',
        todos: [{ id: '1', text: 'a', done: false, createdAt: 1, updatedAt: 1 }],
      },
      {
        scope: SCOPE_SESSION,
        key: 'session-1',
        todos: [{ id: '2', text: 'b', done: true, createdAt: 2, updatedAt: 2 }],
      },
    ],
  })
  assert.equal(presentState(state, SCOPE_WORKSPACE, '/work/a').todos.length, 1)
  assert.equal(presentState(state, SCOPE_SESSION, 'session-1').todos[0].done, true)
})

test('sanitizeState migrates v2 workspaces and v1 notes as workspace TODOs', () => {
  const v2 = sanitizeState({
    version: 2,
    workspaces: [{
      path: '/work/a',
      todos: [{ id: '1', text: 'v2', done: false, createdAt: 1, updatedAt: 1 }],
    }],
  })
  assert.equal(presentState(v2, SCOPE_WORKSPACE, '/work/a').todos[0].text, 'v2')

  const v1 = sanitizeState({
    version: 1,
    workspaces: [{ path: '/work/b', notes: [{ id: '2', text: 'v1', createdAt: 1, updatedAt: 1 }] }],
  })
  assert.equal(presentState(v1, SCOPE_WORKSPACE, '/work/b').todos[0].text, 'v1')
  assert.equal(presentState(v1, SCOPE_WORKSPACE, '/work/b').todos[0].done, false)
})

test('sanitizeState accepts an object map and drops malformed records', () => {
  const state = sanitizeState({
    workspaces: {
      '/work/a': [
        null,
        { id: 'dup', text: 'one', done: false, createdAt: 1, updatedAt: 1 },
        { id: 'dup', text: 'two', done: true, createdAt: 2, updatedAt: 2 },
        { id: '', text: 'no id' },
        { id: 'blank', text: '   ' },
      ],
    },
  })
  const todos = presentState(state, SCOPE_WORKSPACE, '/work/a').todos
  assert.equal(todos.length, 1)
  assert.equal(todos[0].text, 'one')
})

test('workspace paths are canonicalized for one bucket', () => {
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '/work/a/', 'canonical', { now: 1, id: () => 'n1' })
  assert.equal(presentState(state, SCOPE_WORKSPACE, '/work/a').todos.length, 1)
  assert.equal(presentState(state, SCOPE_WORKSPACE, '/work/a/').todos.length, 1)
})

test('session and global keys are validated', () => {
  assert.throws(() => addTodo(emptyState(), SCOPE_SESSION, '', 'x', { id: () => 'n1' }), TypeError)
  assert.throws(
    () => addTodo(emptyState(), SCOPE_SESSION, 'x'.repeat(300), 'x', { id: () => 'n1' }),
    TypeError,
  )
  assert.throws(
    () => addTodo(emptyState(), SCOPE_GLOBAL, 'not-global', 'x', { id: () => 'n1' }),
    TypeError,
  )
  assert.equal(
    bucketTodos(addTodo(emptyState(), SCOPE_GLOBAL, GLOBAL_KEY, 'x', { id: () => 'n1' }), SCOPE_GLOBAL, GLOBAL_KEY).length,
    1,
  )
})

test('a prototype-shaped workspace path stays an ordinary bucket key', () => {
  const state = addTodo(emptyState(), SCOPE_WORKSPACE, '__proto__', 'safe', { now: 1, id: () => 'n1' })
  assert.equal(presentState(state, SCOPE_WORKSPACE, '__proto__').todos.length, 1)
  assert.equal({}.polluted, undefined)
})
