window.__ModuleLoader__.load({
  id: 'dsh-todo',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;

    /**
     * Workspace TODOs — browser entry.
     *
     * One self-contained artifact. It must never `require` a relative path: the
     * client module loader wraps this file in `window.__ModuleLoader__.load` and
     * has no other file to resolve against, so a relative specifier fails
     * everywhere it appears. The only import is `react`, which the loader's
     * module table already holds. Harness client packages are deliberately not
     * imported: slots arrive through the registration context, locale through
     * `ctx.locale`, and the standard session/workspace hooks through the
     * renderer.
     *
     * The panel lives in `shell.overlay`, the frame-wide floating layer. That
     * layer is click-through, so the wrapper opts back into pointer events.
     * Styles take colour exclusively from `--dsw-alias-*` theme tokens and are
     * rendered as a component-local `<style>` element, which unmounting removes.
     *
     * Layout of this file:
     *   1. copy (zh/en), HTTP layer, formatting helpers
     *   2. the panel component
     *   3. styles
     *   4. `apply`: dictionaries, slot registration
     */

    const React = require('react');
    const h = React.createElement;
    const useState = React.useState;
    const useEffect = React.useEffect;
    const useMemo = React.useMemo;
    const useRef = React.useRef;
    const useSyncExternalStore = React.useSyncExternalStore;

    // =========================================================================
    // 1. Copy, HTTP layer, helpers
    // =========================================================================

    /** Dictionary namespace registered through `locale.register`. */
    const DICT_NS = 'dshTodo';

    /** Both languages inline, identical to `locale/zh.json` and `locale/en.json`. */
    const DICT = {
      zh: {
        'panel.title': '待办',
        'panel.open': '打开待办',
        'panel.close': '关闭待办',
        'scope.label': '待办范围',
        'scope.workspace': '工作区',
        'scope.session': '会话',
        'scope.global': '全局',
        'workspace.label': '工作区',
        'global.subtitle': '所有工作区',
        'global.none': '全局待办对所有工作区可见。',
        'workspace.none': '还没有工作区。先在侧边栏创建一个工作区，再回来添加待办。',
        'session.none': '打开一个对话后即可使用会话待办。',
        'session.untitled': '当前对话',
        'status.loading': '正在加载待办…',
        'empty.workspace.title': '这个工作区还没有待办',
        'empty.workspace.hint': '在下面添加一条；待办会跟随这个工作区，而不是某一次对话。',
        'empty.session.title': '这个对话还没有待办',
        'empty.session.hint': '在下面添加一条；待办只跟随当前对话。',
        'empty.global.title': '还没有全局待办',
        'empty.global.hint': '在下面添加一条；它会在所有工作区和对话之间共享。',
        'compose.placeholder': '添加一条待办…',
        'compose.add': '添加',
        'compose.saving': '添加中…',
        'compose.hint': 'Enter 添加 · Shift+Enter 换行',
        'summary.counts': '{open} 项未完成 · 共 {total} 项',
        'summary.clearCompleted': '清除已完成',
        'badge.session': '{count} 条未完成的会话待办',
        'summary.clearing': '清除中…',
        'todo.edit': '编辑待办',
        'todo.delete': '删除待办',
        'edit.label': '待办内容',
        'edit.save': '保存',
        'edit.cancel': '取消',
        'edit.hint': 'Enter 保存 · Esc 取消',
        retry: '重试',
        'error.load': '读取待办失败',
        'error.add': '添加待办失败',
        'error.toggle': '更新待办状态失败',
        'error.delete': '删除待办失败',
        'error.edit': '保存待办失败',
        'error.clear': '清除已完成待办失败',
        'error.empty': '请先写点内容再添加',
        'error.tooMany': '这个范围的待办已达 500 条上限，请先删除一些',
        'error.network': '无法连接到插件服务',
        'error.protocol': '插件返回了无法识别的响应',
        'error.corrupt':
          '待办文件无法解析，已暂停写入以免覆盖仍可恢复的内容。修好或移走该文件后点「重试」重新读取。',
      },
      en: {
        'panel.title': 'TODOs',
        'panel.open': 'Open TODOs',
        'panel.close': 'Close TODOs',
        'scope.label': 'TODO scope',
        'scope.workspace': 'Workspace',
        'scope.session': 'Session',
        'scope.global': 'Global',
        'workspace.label': 'Workspace',
        'global.subtitle': 'All workspaces',
        'global.none': 'Global TODOs are visible in every workspace.',
        'workspace.none': 'No workspaces yet. Create one in the sidebar, then come back and add a TODO.',
        'session.none': 'Open a conversation to use session TODOs.',
        'session.untitled': 'Current conversation',
        'status.loading': 'Loading TODOs…',
        'empty.workspace.title': 'No TODOs in this workspace',
        'empty.workspace.hint': 'Add one below — TODOs follow this workspace, not a single conversation.',
        'empty.session.title': 'No TODOs in this conversation',
        'empty.session.hint': 'Add one below — TODOs follow only the current conversation.',
        'empty.global.title': 'No global TODOs',
        'empty.global.hint': 'Add one below — it is shared across every workspace and conversation.',
        'compose.placeholder': 'Add a TODO…',
        'compose.add': 'Add',
        'compose.saving': 'Adding…',
        'compose.hint': 'Enter to add · Shift+Enter for a new line',
        'summary.counts': '{open} open · {total} total',
        'summary.clearCompleted': 'Clear completed',
        'badge.session': '{count} open session TODOs',
        'summary.clearing': 'Clearing…',
        'todo.edit': 'Edit TODO',
        'todo.delete': 'Delete TODO',
        'edit.label': 'TODO text',
        'edit.save': 'Save',
        'edit.cancel': 'Cancel',
        'edit.hint': 'Enter to save · Esc to cancel',
        retry: 'Retry',
        'error.load': 'Could not load TODOs',
        'error.add': 'Could not add the TODO',
        'error.toggle': 'Could not update the TODO',
        'error.delete': 'Could not delete the TODO',
        'error.edit': 'Could not save the TODO',
        'error.clear': 'Could not clear completed TODOs',
        'error.empty': 'Write something before adding the TODO',
        'error.tooMany': 'This list has reached the 500-TODO limit; delete some first',
        'error.network': 'Could not reach the plugin service',
        'error.protocol': 'The plugin returned an unreadable response',
        'error.corrupt':
          'The TODO file could not be parsed, so writing is paused to avoid overwriting recoverable content. Fix or move the file, then retry.',
      },
    };

    /** Route base; mirrors `lib/routes.js`. */
    const API_BASE = '/plugins/dsh-todo';

    /** Matches `lib/store.js`; the textarea refuses more than the store keeps. */
    const MAX_TODO_TEXT = 10_000;

    /** Fixed key of the one global bucket. */
    const GLOBAL_KEY = 'global';

    /** Browser preference for the panel's open state. */
    const OPEN_KEY = 'dsh.todo.open';

    /** Browser preference for the active TODO scope. */
    const SCOPE_KEY = 'dsh.todo.scope';

    /** Shared empty snapshot for the fallback hook path. */
    const EMPTY_WORKSPACES = Object.freeze([]);
    const EMPTY_SESSION_STATE = Object.freeze({ byId: {}, projectionsBySession: {} });

    /** Empty open-count snapshot used before the first counts fetch. */
    const EMPTY_COUNTS = Object.freeze({
      workspace: Object.freeze({}),
      session: Object.freeze({}),
      global: 0,
    });

    /** Stable no-op subscription for a panel rendered without a counts store. */
    function noopSubscribe() {
      return () => {};
    }

    /** Stable empty snapshot for a panel rendered without a counts store. */
    function getEmptyCounts() {
      return EMPTY_COUNTS;
    }

    /** Subscribe to the shared open-count store. */
    function useTodoCounts(counts) {
      return useSyncExternalStore(
        counts ? counts.subscribe : noopSubscribe,
        counts ? counts.getSnapshot : getEmptyCounts,
        counts ? counts.getSnapshot : getEmptyCounts,
      );
    }

    /** Compact, non-interactive count pill for a sidebar Session row. */
    const ROW_BADGE_STYLE = Object.freeze({
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 16,
      height: 16,
      padding: '0 4px',
      boxSizing: 'border-box',
      borderRadius: 999,
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: 10,
      lineHeight: '16px',
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
      flex: 'none',
      pointerEvents: 'none',
    });

    /** True when the panel had no preference yet. */
    function readOpenPreference() {
      try {
        return window.localStorage.getItem(OPEN_KEY) === '1';
      } catch {
        return false;
      }
    }

    /** Persist the open state; a denied storage API is not worth an error. */
    function writeOpenPreference(open) {
      try {
        window.localStorage.setItem(OPEN_KEY, open ? '1' : '0');
      } catch {
        /* private mode or a full quota: the panel still works this session */
      }
    }

    /** Active scope from the browser, defaulting to the shared workspace list. */
    function readScopePreference() {
      try {
        const stored = window.localStorage.getItem(SCOPE_KEY);
        return stored === 'session' || stored === 'global' ? stored : 'workspace';
      } catch {
        return 'workspace';
      }
    }

    /** Persist the active scope; a denied storage API is not worth an error. */
    function writeScopePreference(scope) {
      try {
        window.localStorage.setItem(
          SCOPE_KEY,
          scope === 'session' || scope === 'global' ? scope : 'workspace',
        );
      } catch {
        /* private mode or a full quota: the panel still works this session */
      }
    }

    /** Last path segment, for a workspace that has no title. */
    function basename(value) {
      if (typeof value !== 'string') return '';
      const trimmed = value.replace(/[\\/]+$/, '');
      const parts = trimmed.split(/[\\/]/);
      return parts[parts.length - 1] || value;
    }

    /**
     * Drop a trailing separator so `/work/a` and `/work/a/` are one option.
     *
     * The Host canonicalizes the bucket key; this only keeps the selector from
     * listing the same workspace twice. A filesystem root keeps its separator.
     */
    function normalizeWorkspaceKey(value) {
      if (typeof value !== 'string') return '';
      const text = value.trim();
      if (text === '' || text === '/' || text === '\\' || /^[A-Za-z]:[\\/]$/.test(text)) return text;
      return text.replace(/[\\/]+$/, '');
    }

    /** Read a string projection value from a values bag. */
    function projectedString(values, key) {
      if (values === null || typeof values !== 'object') return undefined;
      const value = values[key];
      return typeof value === 'string' ? value : undefined;
    }

    /**
     * The directory one Session works in, as the Client knows it.
     *
     * Mirrors `selectSessionDirectory` in the Session Controller: a live
     * projection first, then the list summary's retained values, then `cwd`.
     */
    function selectSessionDirectory(state, sessionId) {
      const summary = state && state.byId ? state.byId[sessionId] : undefined;
      if (summary === undefined) return undefined;
      const live = state.projectionsBySession
        ? projectedString(state.projectionsBySession[sessionId]?.values, 'workingDirectory')
        : undefined;
      return live
        ?? projectedString(summary.projectionValues, 'workingDirectory')
        ?? (typeof summary.cwd === 'string' ? summary.cwd : undefined);
    }

    /**
     * The Session the main view retains.
     *
     * `retainedBy.mainView` is the Client's own answer to "which conversation is
     * on screen"; the list snapshot carries no separate selection field.
     */
    function selectMainSessionId(state) {
      if (state === null || typeof state !== 'object' || state.byId === null || typeof state.byId !== 'object') {
        return undefined;
      }
      for (const id of Object.keys(state.byId)) {
        const summary = state.byId[id];
        const mainView = summary && summary.retainedBy ? summary.retainedBy.mainView : 0;
        if ((typeof mainView === 'number' ? mainView : 0) > 0) return id;
      }
      return undefined;
    }

    /** The directory of the Session the main view retains. */
    function selectMainCwd(state) {
      const id = selectMainSessionId(state);
      return id === undefined ? undefined : selectSessionDirectory(state, id);
    }

    /** The human-facing title of the Session the main view retains. */
    function selectMainSessionTitle(state) {
      const id = selectMainSessionId(state);
      if (id === undefined) return undefined;
      const summary = state.byId[id];
      return summary && typeof summary.displayTitle === 'string' ? summary.displayTitle : undefined;
    }

    /** Stable selector: the workspace list array itself. */
    function selectWorkspaceItems(state) {
      return state && Array.isArray(state.items) ? state.items : EMPTY_WORKSPACES;
    }

    /** Fallback selector for a composition without the standard hook. */
    function fallbackSessions(selector) {
      return selector(EMPTY_SESSION_STATE);
    }

    /** Fallback selector for a composition without the standard hook. */
    function fallbackWorkspaces(selector) {
      return selector({ items: EMPTY_WORKSPACES });
    }

    /** Query suffix carrying the bucket this view is bound to. */
    function bucketQuery(scope, key) {
      return '?scope=' + encodeURIComponent(scope) + '&key=' + encodeURIComponent(key);
    }

    /** Count of open (not completed) TODOs in one list. */
    function openTodoCount(todos) {
      let count = 0;
      for (const todo of todos) {
        if (todo.done !== true) count += 1;
      }
      return count;
    }

    /**
     * An HTTP failure with enough shape for the UI to explain itself.
     *
     * - `'network'`  — `fetch` itself rejected; the host was never reached.
     * - `'http'`     — a 4xx/5xx whose message is the host's own text.
     * - `'protocol'` — a 2xx whose body this page cannot read.
     */
    class RequestError extends Error {
      constructor(message, code, serverCode) {
        super(message);
        this.name = 'RequestError';
        this.code = code;
        this.serverCode = serverCode;
      }
    }

    /** One request. Resolves the parsed JSON object or throws {@link RequestError}. */
    async function requestJson(method, path, body) {
      // No-store: a TODO write is followed by a read on the next workspace
      // switch, and a cached list would hide the write.
      const init = { method, credentials: 'same-origin', cache: 'no-store' };
      if (body !== undefined) {
        init.headers = { 'content-type': 'application/json' };
        init.body = JSON.stringify(body);
      }

      let response;
      try {
        response = await fetch(path, init);
      } catch (cause) {
        throw new RequestError(
          cause instanceof Error && cause.message !== '' ? cause.message : String(cause),
          'network',
        );
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }

      if (!response.ok) {
        const reported =
          payload !== null && typeof payload === 'object' && typeof payload.error === 'string'
            ? payload.error.trim()
            : '';
        const serverCode =
          payload !== null && typeof payload === 'object' && typeof payload.code === 'string'
            ? payload.code
            : undefined;
        throw new RequestError(
          reported !== '' ? reported : 'HTTP ' + response.status,
          'http',
          serverCode,
        );
      }
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new RequestError('response is not a JSON object', 'protocol');
      }
      return payload;
    }

    /**
     * Normalize a read-shaped body into this page's data shape.
     *
     * Defensive only: the host always answers `todos`, and a page that crashes
     * on a missing key is worse than an empty list. `corrupt` is normalized to
     * a strict boolean so no consumer has to tell `false` from absent.
     */
    function normalizeState(payload) {
      const todos = Array.isArray(payload.todos) ? payload.todos : [];
      return {
        todos: todos
          .filter(
            todo =>
              todo !== null &&
              typeof todo === 'object' &&
              typeof todo.id === 'string' &&
              typeof todo.text === 'string',
          )
          .map(todo => ({ ...todo, done: todo.done === true })),
        corrupt: payload.corrupt === true,
      };
    }

    /**
     * The TODO API, bound to one bucket.
     *
     * A factory rather than a singleton: the panel serves whichever workspace
     * or Session is selected, and every call must address that bucket. An
     * unbound call would silently read or write the wrong list.
     *
     * @param {'workspace' | 'session'} scope
     * @param {string} key
     */
    function createApi(scope, key) {
      return {
        async readState() {
          return normalizeState(
            await requestJson('GET', API_BASE + '/state' + bucketQuery(scope, key)),
          );
        },
        /**
         * Ask the host to re-read its file from disk.
         *
         * The `{}` body is not decoration: the route refuses an empty POST body
         * outright, so omitting it would turn recovery into a 400.
         */
        async reloadState() {
          return normalizeState(
            await requestJson('POST', API_BASE + '/reload' + bucketQuery(scope, key), {}),
          );
        },
        async addTodo(text) {
          return normalizeState(
            await requestJson('POST', API_BASE + '/todos', {
              op: 'add',
              scope,
              key,
              text,
            }),
          );
        },
        async toggleTodo(id, done) {
          return normalizeState(
            await requestJson('POST', API_BASE + '/todos', {
              op: 'toggle',
              scope,
              key,
              id,
              done,
            }),
          );
        },
        async editTodo(id, text) {
          return normalizeState(
            await requestJson('POST', API_BASE + '/todos', {
              op: 'edit',
              scope,
              key,
              id,
              text,
            }),
          );
        },
        async deleteTodo(id) {
          return normalizeState(
            await requestJson('POST', API_BASE + '/todos', {
              op: 'delete',
              scope,
              key,
              id,
            }),
          );
        },
        async clearCompleted() {
          return normalizeState(
            await requestJson('POST', API_BASE + '/todos', {
              op: 'clearCompleted',
              scope,
              key,
            }),
          );
        },
      };
    }

    /**
     * Shared open-count store for the panel tabs and the sidebar Session rows.
     *
     * One fetch of the complete map covers every row; a mutation updates the
     * bucket it touched immediately and the next panel-open/focus refresh
     * reconciles other windows. Badges are optional decoration, so a failed
     * fetch keeps the last known numbers instead of showing an error.
     */
    function createCountsStore() {
      let snapshot = EMPTY_COUNTS;
      const listeners = new Set();
      let generation = 0;

      const notify = () => {
        for (const listener of [...listeners]) {
          try {
            listener();
          } catch {
            /* a badge must not take down the store */
          }
        }
      };

      const normalize = payload => {
        const workspace = {};
        const session = {};
        const take = (target, value) => {
          if (value === null || typeof value !== 'object') return;
          for (const [key, count] of Object.entries(value)) {
            if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
              target[key] = Math.floor(count);
            }
          }
        };
        take(workspace, payload.workspace);
        take(session, payload.session);
        const global =
          typeof payload.global === 'number' && Number.isFinite(payload.global) && payload.global > 0
            ? Math.floor(payload.global)
            : 0;
        return { workspace, session, global };
      };

      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        async refresh() {
          const gen = ++generation;
          try {
            const payload = await requestJson('GET', API_BASE + '/counts');
            if (gen !== generation) return;
            snapshot = normalize(payload);
            notify();
          } catch {
            // Badges are optional; keep the last known counts.
          }
        },
        setCount(scope, key, count) {
          if (scope !== 'workspace' && scope !== 'session' && scope !== 'global') return;
          if (scope !== 'global' && (typeof key !== 'string' || key === '')) return;
          const value =
            typeof count === 'number' && Number.isFinite(count) && count > 0
              ? Math.floor(count)
              : 0;
          const next = {
            workspace: { ...snapshot.workspace },
            session: { ...snapshot.session },
            global: snapshot.global ?? 0,
          };
          if (scope === 'global') {
            next.global = value;
          } else if (value > 0) {
            next[scope][key] = value;
          } else {
            delete next[scope][key];
          }
          snapshot = next;
          notify();
        },
      };
    }

    /** Localized text for a failure, chosen by operation and transport code. */
    function errorText(error, t) {
      if (error === null || typeof error !== 'object') return t('error.load');
      if (error.code === 'network') return t('error.network');
      if (error.code === 'protocol') return t('error.protocol');
      if (error.serverCode === 'empty') return t('error.empty');
      if (error.serverCode === 'too-many') return t('error.tooMany');
      if (error.serverCode === 'corrupt') return t('error.corrupt');
      if (error.operation === 'add') return t('error.add');
      if (error.operation === 'toggle') return t('error.toggle');
      if (error.operation === 'edit') return t('error.edit');
      if (error.operation === 'delete') return t('error.delete');
      if (error.operation === 'clear') return t('error.clear');
      return t('error.load');
    }

    // =========================================================================
    // 2. The panel
    // =========================================================================

    /** Checklist glyph for the toggle. */
    function TodoIcon() {
      return h(
        'svg',
        { width: 18, height: 18, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true, focusable: false },
        h('path', {
          d: 'M4.5 5.5l1.5 1.5 2.5-3',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M11 6h5M4.5 11.5 6 13l2.5-3M11 12h5M4.5 17.5 6 19l2.5-3M11 18h5',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    /** Close glyph for the panel header. */
    function CloseIcon() {
      return h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: false },
        h('path', {
          d: 'M4 4l8 8M12 4l-8 8',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
        }),
      );
    }

    /** Pencil glyph for the inline editor's trigger. */
    function EditIcon() {
      return h(
        'svg',
        { width: 12, height: 12, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true, focusable: false },
        h('path', {
          d: 'M4 16l1-4 8-8 3 3-8 8-4 1z',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinejoin: 'round',
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M11.5 5.5l3 3',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
        }),
      );
    }

    /** One inline banner; `tone` selects the tokenized treatment. */
    function Banner({ tone, message, actionLabel, onAction }) {
      return h(
        'div',
        {
          className: 'dsh-todo__banner dsh-todo__banner--' + tone,
          role: tone === 'error' ? 'alert' : 'status',
        },
        h('span', { className: 'dsh-todo__bannerText' }, message),
        typeof onAction === 'function'
          ? h(
              'button',
              { type: 'button', className: 'dsh-todo__bannerAction', onClick: onAction },
              actionLabel,
            )
          : null,
      );
    }

    /**
     * Open-count pill for one Session row in the left sidebar.
     *
     * The slot is non-interactive: it only decorates the row with the number of
     * open session TODOs. A zero count renders nothing so the row keeps its
     * normal spacing.
     */
    function SessionTodoBadge({ sessionId, counts, t }) {
      const snapshot = useTodoCounts(counts);
      const count = typeof sessionId === 'string' ? snapshot.session[sessionId] ?? 0 : 0;
      if (!(count > 0)) return null;
      const label = t('badge.session', { count });
      return h(
        'span',
        {
          className: 'dsh-todo__rowBadge',
          style: ROW_BADGE_STYLE,
          title: label,
          'aria-label': label,
        },
        count > 99 ? '99+' : String(count),
      );
    }

    /**
     * The floating TODO panel.
     *
     * The component is root-scoped: it serves every workspace, so the workspace
     * path or Session id is the bucket key and the TODOs belong to that bucket.
     */
    function WorkspaceTodosPanel(props) {
      const t = props.t;
      const useSessions = typeof props.useSessions === 'function' ? props.useSessions : fallbackSessions;
      const useWorkspaces =
        typeof props.useWorkspaces === 'function' ? props.useWorkspaces : fallbackWorkspaces;

      const [open, setOpen] = useState(readOpenPreference);
      const [scope, setScope] = useState(readScopePreference);
      const [todos, setTodos] = useState([]);
      const [loaded, setLoaded] = useState(false);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState(null);
      const [corrupt, setCorrupt] = useState(false);
      const [draft, setDraft] = useState('');
      const [saving, setSaving] = useState(false);
      const [pendingId, setPendingId] = useState(null);
      const [clearing, setClearing] = useState(false);
      const [editingId, setEditingId] = useState(null);
      const [editingDraft, setEditingDraft] = useState('');
      const [editSaving, setEditSaving] = useState(false);
      const [pickedKey, setPickedKey] = useState(null);
      const [retryTick, setRetryTick] = useState(0);

      const generation = useRef(0);
      const forceReload = useRef(false);
      const rootRef = useRef(null);
      const textareaRef = useRef(null);
      const editRef = useRef(null);
      const toggleRef = useRef(null);
      const wasOpen = useRef(open);

      const activeSessionId = useSessions(selectMainSessionId);
      const activeSessionTitle = useSessions(selectMainSessionTitle);
      const activeCwd = useSessions(selectMainCwd);
      const workspaceItems = useWorkspaces(selectWorkspaceItems);
      const counts = props.counts;
      const countsSnapshot = useTodoCounts(counts);

      /** Registered workspaces, plus the active Session's directory if unregistered. */
      const options = useMemo(() => {
        const list = [];
        const seen = new Set();
        for (const workspace of workspaceItems) {
          if (workspace === null || typeof workspace !== 'object') continue;
          const path = normalizeWorkspaceKey(workspace.path);
          if (path === '' || seen.has(path)) continue;
          seen.add(path);
          const title =
            typeof workspace.title === 'string' && workspace.title.trim() !== ''
              ? workspace.title.trim()
              : basename(path);
          list.push({ key: path, title });
        }
        const active = normalizeWorkspaceKey(activeCwd);
        if (active !== '' && !seen.has(active)) {
          list.unshift({ key: active, title: basename(active) });
        }
        return list;
      }, [workspaceItems, activeCwd]);

      /** Selected workspace: an explicit pick, else the main-view Session's, else the first. */
      const effectiveKey = useMemo(() => {
        if (pickedKey !== null && options.some(option => option.key === pickedKey)) return pickedKey;
        const active = normalizeWorkspaceKey(activeCwd);
        if (active !== '' && options.some(option => option.key === active)) return active;
        return options.length > 0 ? options[0].key : null;
      }, [pickedKey, options, activeCwd]);

      /** The bucket the panel reads and writes: workspace path, Session id, or global key. */
      const bucketKey =
        scope === 'workspace'
          ? effectiveKey
          : scope === 'global'
            ? GLOBAL_KEY
            : typeof activeSessionId === 'string' && activeSessionId !== ''
              ? activeSessionId
              : null;

      /** Human-facing bucket label; the workspace path, Session title, or global label. */
      const bucketLabel =
        scope === 'workspace'
          ? effectiveKey === null
            ? t('workspace.none')
            : effectiveKey
          : scope === 'global'
            ? t('global.subtitle')
            : typeof activeSessionTitle === 'string' && activeSessionTitle.trim() !== ''
              ? activeSessionTitle.trim()
              : bucketKey === null
                ? t('session.none')
                : t('session.untitled');

      const emptyTitle =
        scope === 'workspace'
          ? t('empty.workspace.title')
          : scope === 'session'
            ? t('empty.session.title')
            : t('empty.global.title');
      const emptyHint =
        scope === 'workspace'
          ? t('empty.workspace.hint')
          : scope === 'session'
            ? t('empty.session.hint')
            : t('empty.global.hint');
      const scopeEmpty =
        scope === 'workspace'
          ? t('workspace.none')
          : scope === 'session'
            ? t('session.none')
            : t('global.none');
      const workspaceCount = effectiveKey === null ? 0 : countsSnapshot.workspace[effectiveKey] ?? 0;
      const sessionCount =
        typeof activeSessionId === 'string' ? countsSnapshot.session[activeSessionId] ?? 0 : 0;
      const globalCount = countsSnapshot.global ?? 0;

      // Follow the conversation's workspace until the user explicitly picks one.
      useEffect(() => {
        setPickedKey(null);
      }, [activeCwd]);

      // Persist the panel's open state and active scope across reloads.
      useEffect(() => {
        writeOpenPreference(open);
      }, [open]);
      useEffect(() => {
        writeScopePreference(scope);
      }, [scope]);

      // Refresh the shared counts when the panel opens, so sidebar badges and
      // tab labels reflect changes made in another window.
      useEffect(() => {
        if (!open) return;
        void counts?.refresh();
      }, [open, counts]);

      // Load the selected bucket's TODOs; a stale generation never lands.
      useEffect(() => {
        if (bucketKey === null) {
          generation.current += 1;
          setTodos([]);
          setLoaded(false);
          setLoading(false);
          setError(null);
          setCorrupt(false);
          setDraft('');
          setPendingId(null);
          setEditingId(null);
          setEditingDraft('');
          setEditSaving(false);
          return undefined;
        }

        const gen = ++generation.current;
        const reload = forceReload.current === true;
        forceReload.current = false;
        const api = createApi(scope, bucketKey);

        setTodos([]);
        setLoaded(false);
        setLoading(true);
        setError(null);
        setCorrupt(false);
        setDraft('');
        setPendingId(null);
        setEditingId(null);
        setEditingDraft('');
        setEditSaving(false);

        const request = reload ? api.reloadState() : api.readState();
        request
          .then(state => {
            if (gen !== generation.current) return;
            setTodos(state.todos);
            setCorrupt(state.corrupt);
            counts?.setCount(scope, bucketKey, openTodoCount(state.todos));
            setLoaded(true);
          })
          .catch(cause => {
            if (gen !== generation.current) return;
            setError({
              code: cause instanceof RequestError ? cause.code : 'http',
              serverCode: cause instanceof RequestError ? cause.serverCode : undefined,
              operation: 'load',
            });
          })
          .finally(() => {
            if (gen === generation.current) setLoading(false);
          });

        return () => {
          // The generation check in each handler is the real guard; this only
          // documents that the request outlives one render.
        };
      }, [scope, bucketKey, retryTick]);

      // Focus the composer on open and return focus to the toggle on close.
      useEffect(() => {
        if (open) {
          const frame = window.requestAnimationFrame(() => textareaRef.current?.focus());
          wasOpen.current = true;
          return () => window.cancelAnimationFrame(frame);
        }
        if (wasOpen.current) toggleRef.current?.focus();
        wasOpen.current = false;
        return undefined;
      }, [open]);

      // Focus the inline editor as soon as it replaces the row text.
      useEffect(() => {
        if (editingId === null) return;
        const node = editRef.current;
        if (node === null) return;
        node.focus();
        const end = node.value.length;
        node.setSelectionRange(end, end);
      }, [editingId]);

      // Another window (or a completed clear) may remove the row while it is
      // being edited; leave edit mode rather than holding a stale draft.
      useEffect(() => {
        if (editingId === null) return;
        if (todos.some(todo => todo.id === editingId)) return;
        setEditingId(null);
        setEditingDraft('');
        setEditSaving(false);
      }, [todos, editingId]);

      // Escape cancels an inline edit first; otherwise it closes the panel while
      // focus is inside it, so a modal that owns Escape is not disturbed.
      useEffect(() => {
        if (!open) return undefined;
        const onKeyDown = event => {
          if (event.key !== 'Escape') return;
          const root = rootRef.current;
          if (root !== null && event.target instanceof Node && !root.contains(event.target)) return;
          if (editingId !== null) {
            if (!editSaving) {
              setEditingId(null);
              setEditingDraft('');
            }
            return;
          }
          setOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [open, editingId, editSaving]);

      /** Ask the host to re-read the file; used for both I/O errors and corruption. */
      function retry() {
        forceReload.current = true;
        setRetryTick(value => value + 1);
      }

      function beginEdit(todo) {
        if (saving || pendingId !== null || clearing || corrupt || editingId !== null) return;
        setEditingId(todo.id);
        setEditingDraft(todo.text);
        setError(null);
      }

      function cancelEdit() {
        if (editSaving) return;
        setEditingId(null);
        setEditingDraft('');
      }

      async function saveEdit() {
        const id = editingId;
        const text = editingDraft;
        if (
          id === null ||
          text.trim() === '' ||
          bucketKey === null ||
          editSaving ||
          saving ||
          pendingId !== null ||
          clearing ||
          corrupt
        ) {
          return;
        }
        const gen = generation.current;
        setEditSaving(true);
        setError(null);
        try {
          const state = await createApi(scope, bucketKey).editTodo(id, text);
          if (gen !== generation.current) return;
          setTodos(state.todos);
          setCorrupt(state.corrupt);
          counts?.setCount(scope, bucketKey, openTodoCount(state.todos));
          setEditingId(null);
          setEditingDraft('');
        } catch (cause) {
          if (gen !== generation.current) return;
          if (cause instanceof RequestError && cause.serverCode === 'corrupt') setCorrupt(true);
          setError({
            code: cause instanceof RequestError ? cause.code : 'http',
            serverCode: cause instanceof RequestError ? cause.serverCode : undefined,
            operation: 'edit',
          });
        } finally {
          setEditSaving(false);
        }
      }

      async function addTodo() {
        const text = draft;
        if (
          text.trim() === '' ||
          bucketKey === null ||
          saving ||
          pendingId !== null ||
          clearing ||
          editingId !== null ||
          corrupt ||
          !loaded
        ) {
          return;
        }
        const gen = generation.current;
        setSaving(true);
        setError(null);
        try {
          const state = await createApi(scope, bucketKey).addTodo(text);
          if (gen !== generation.current) return;
          setTodos(state.todos);
          setCorrupt(state.corrupt);
          counts?.setCount(scope, bucketKey, openTodoCount(state.todos));
          setDraft('');
        } catch (cause) {
          if (gen !== generation.current) return;
          if (cause instanceof RequestError && cause.serverCode === 'corrupt') setCorrupt(true);
          setError({
            code: cause instanceof RequestError ? cause.code : 'http',
            serverCode: cause instanceof RequestError ? cause.serverCode : undefined,
            operation: 'add',
          });
        } finally {
          setSaving(false);
        }
      }

      async function toggleTodo(id, done) {
        if (
          bucketKey === null ||
          saving ||
          pendingId !== null ||
          clearing ||
          editingId !== null ||
          corrupt
        ) {
          return;
        }
        const gen = generation.current;
        setPendingId(id);
        setError(null);
        try {
          const state = await createApi(scope, bucketKey).toggleTodo(id, done);
          if (gen !== generation.current) return;
          setTodos(state.todos);
          setCorrupt(state.corrupt);
          counts?.setCount(scope, bucketKey, openTodoCount(state.todos));
        } catch (cause) {
          if (gen !== generation.current) return;
          if (cause instanceof RequestError && cause.serverCode === 'corrupt') setCorrupt(true);
          setError({
            code: cause instanceof RequestError ? cause.code : 'http',
            serverCode: cause instanceof RequestError ? cause.serverCode : undefined,
            operation: 'toggle',
          });
        } finally {
          setPendingId(null);
        }
      }

      async function deleteTodo(id) {
        if (
          bucketKey === null ||
          saving ||
          pendingId !== null ||
          clearing ||
          editingId !== null ||
          corrupt
        ) {
          return;
        }
        const gen = generation.current;
        setPendingId(id);
        setError(null);
        try {
          const state = await createApi(scope, bucketKey).deleteTodo(id);
          if (gen !== generation.current) return;
          setTodos(state.todos);
          setCorrupt(state.corrupt);
          counts?.setCount(scope, bucketKey, openTodoCount(state.todos));
        } catch (cause) {
          if (gen !== generation.current) return;
          if (cause instanceof RequestError && cause.serverCode === 'corrupt') setCorrupt(true);
          setError({
            code: cause instanceof RequestError ? cause.code : 'http',
            serverCode: cause instanceof RequestError ? cause.serverCode : undefined,
            operation: 'delete',
          });
        } finally {
          setPendingId(null);
        }
      }

      async function clearCompleted() {
        if (
          bucketKey === null ||
          saving ||
          pendingId !== null ||
          clearing ||
          editingId !== null ||
          corrupt
        ) {
          return;
        }
        const gen = generation.current;
        setClearing(true);
        setError(null);
        try {
          const state = await createApi(scope, bucketKey).clearCompleted();
          if (gen !== generation.current) return;
          setTodos(state.todos);
          setCorrupt(state.corrupt);
          counts?.setCount(scope, bucketKey, openTodoCount(state.todos));
        } catch (cause) {
          if (gen !== generation.current) return;
          if (cause instanceof RequestError && cause.serverCode === 'corrupt') setCorrupt(true);
          setError({
            code: cause instanceof RequestError ? cause.code : 'http',
            serverCode: cause instanceof RequestError ? cause.serverCode : undefined,
            operation: 'clear',
          });
        } finally {
          setClearing(false);
        }
      }

      const busy = saving || pendingId !== null || clearing || editSaving;
      const actionsBlocked = busy || editingId !== null;
      const openCount = todos.reduce((count, todo) => count + (todo.done ? 0 : 1), 0);
      const completedCount = todos.length - openCount;

      const toggle = h(
        'button',
        {
          ref: toggleRef,
          type: 'button',
          className: 'dsh-todo__toggle',
          'aria-expanded': open,
          'aria-controls': open ? 'dsh-todo-panel' : undefined,
          'aria-label': open ? t('panel.close') : t('panel.open'),
          title: open ? t('panel.close') : t('panel.open'),
          onClick: () => setOpen(value => !value),
        },
        h(TodoIcon),
        loaded && !corrupt && openCount > 0
          ? h(
              'span',
              { className: 'dsh-todo__badge', 'aria-hidden': true },
              openCount > 99 ? '99+' : String(openCount),
            )
          : null,
      );

      if (!open) {
        return h(
          'div',
          { ref: rootRef, className: 'dsh-todo' },
          h('style', null, STYLES),
          toggle,
        );
      }

      const workspaceSelect = h(
        'label',
        { className: 'dsh-todo__selectRow' },
        h('span', { className: 'dsh-todo__srOnly' }, t('workspace.label')),
        h(
          'select',
          {
            className: 'dsh-todo__select',
            value: effectiveKey === null ? '' : effectiveKey,
            disabled: options.length === 0,
            onChange: event => setPickedKey(event.target.value),
          },
          options.length === 0
            ? h('option', { value: '' }, t('workspace.none'))
            : options.map(option => {
                const count = countsSnapshot.workspace[option.key] ?? 0;
                return h(
                  'option',
                  { key: option.key, value: option.key },
                  count > 0 ? `${option.title} (${count})` : option.title,
                );
              }),
        ),
      );

      const scopeTabs = h(
        'div',
        {
          className: 'dsh-todo__tabs',
          role: 'group',
          'aria-label': t('scope.label'),
        },
        h(
          'button',
          {
            type: 'button',
            className:
              'dsh-todo__tab' +
              (scope === 'workspace' ? ' dsh-todo__tab--active' : ''),
            'aria-pressed': scope === 'workspace',
            'aria-label':
              workspaceCount > 0 ? `${t('scope.workspace')} (${workspaceCount})` : undefined,
            onClick: () => setScope('workspace'),
          },
          t('scope.workspace'),
          workspaceCount > 0
            ? h(
                'span',
                { className: 'dsh-todo__tabBadge', 'aria-hidden': true },
                workspaceCount > 99 ? '99+' : String(workspaceCount),
              )
            : null,
        ),
        h(
          'button',
          {
            type: 'button',
            className:
              'dsh-todo__tab' +
              (scope === 'session' ? ' dsh-todo__tab--active' : ''),
            'aria-pressed': scope === 'session',
            'aria-label': sessionCount > 0 ? `${t('scope.session')} (${sessionCount})` : undefined,
            onClick: () => setScope('session'),
          },
          t('scope.session'),
          sessionCount > 0
            ? h(
                'span',
                { className: 'dsh-todo__tabBadge', 'aria-hidden': true },
                sessionCount > 99 ? '99+' : String(sessionCount),
              )
            : null,
        ),
        h(
          'button',
          {
            type: 'button',
            className:
              'dsh-todo__tab' +
              (scope === 'global' ? ' dsh-todo__tab--active' : ''),
            'aria-pressed': scope === 'global',
            'aria-label': globalCount > 0 ? `${t('scope.global')} (${globalCount})` : undefined,
            onClick: () => setScope('global'),
          },
          t('scope.global'),
          globalCount > 0
            ? h(
                'span',
                { className: 'dsh-todo__tabBadge', 'aria-hidden': true },
                globalCount > 99 ? '99+' : String(globalCount),
              )
            : null,
        ),
      );

      const header = h(
        'div',
        { className: 'dsh-todo__header' },
        h(
          'div',
          { className: 'dsh-todo__titleRow' },
          h(
            'div',
            { className: 'dsh-todo__heading' },
            h('h2', { id: 'dsh-todo-title', className: 'dsh-todo__title' }, t('panel.title')),
            h(
              'p',
              { className: 'dsh-todo__subtitle', title: bucketKey === null ? '' : bucketLabel },
              bucketLabel,
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-todo__iconButton',
              onClick: () => setOpen(false),
              'aria-label': t('panel.close'),
              title: t('panel.close'),
            },
            h(CloseIcon),
          ),
        ),
        scopeTabs,
        scope === 'workspace' ? workspaceSelect : null,
      );

      // Retry re-reads the file. It can recover a failed load or a corrupt
      // snapshot, but cannot re-run a failed add/toggle/delete; those show the
      // reason and leave the action to the user.
      const retryable = error !== null && (error.operation === 'load' || error.serverCode === 'corrupt');
      const banners = [];
      if (error !== null) {
        banners.push(
          h(Banner, {
            key: 'error',
            tone: 'error',
            message: errorText(error, t),
            actionLabel: retryable ? t('retry') : undefined,
            onAction: retryable ? retry : undefined,
          }),
        );
      }
      if (corrupt) {
        banners.push(
          h(Banner, {
            key: 'corrupt',
            tone: 'warn',
            message: t('error.corrupt'),
            actionLabel: t('retry'),
            onAction: retry,
          }),
        );
      }

      const summary =
        bucketKey === null || !loaded || corrupt || todos.length === 0
          ? null
          : h(
              'div',
              { className: 'dsh-todo__summary' },
              h(
                'span',
                { className: 'dsh-todo__counts' },
                t('summary.counts', { open: openCount, total: todos.length }),
              ),
              completedCount > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-todo__clear',
                      disabled: actionsBlocked,
                      onClick: () => void clearCompleted(),
                    },
                    clearing ? t('summary.clearing') : t('summary.clearCompleted'),
                  )
                : null,
            );

      let body;
      if (bucketKey === null) {
        body = h('div', { className: 'dsh-todo__empty' }, scopeEmpty);
      } else if (loading && !loaded) {
        body = h('div', { className: 'dsh-todo__empty' }, t('status.loading'));
      } else if ((error !== null || corrupt) && todos.length === 0) {
        // The banner above already explains the failure; an empty-state
        // message here would claim there are no TODOs while the read failed.
        body = null;
      } else if (todos.length === 0) {
        body = h(
          'div',
          { className: 'dsh-todo__empty' },
          h('div', { className: 'dsh-todo__emptyTitle' }, emptyTitle),
          h('div', { className: 'dsh-todo__emptyHint' }, emptyHint),
        );
      } else {
        body = h(
          'ul',
          { className: 'dsh-todo__list' },
          todos.map(todo => {
            const editing = editingId === todo.id;
            const itemProps = {
              key: todo.id,
              className:
                'dsh-todo__item' +
                (todo.done ? ' dsh-todo__item--done' : ''),
              'aria-busy': pendingId === todo.id || (editing && editSaving),
            };

            if (editing) {
              return h(
                'li',
                itemProps,
                h(
                  'div',
                  { className: 'dsh-todo__editArea' },
                  h('input', {
                    type: 'checkbox',
                    className: 'dsh-todo__checkbox',
                    checked: todo.done,
                    disabled: true,
                  }),
                  h(
                    'div',
                    { className: 'dsh-todo__editField' },
                    h('textarea', {
                      ref: editRef,
                      className: 'dsh-todo__editInput',
                      rows: 2,
                      value: editingDraft,
                      maxLength: MAX_TODO_TEXT,
                      disabled: editSaving || corrupt,
                      'aria-label': t('edit.label'),
                      onChange: event => setEditingDraft(event.target.value),
                      onKeyDown: event => {
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          event.stopPropagation();
                          cancelEdit();
                          return;
                        }
                        if (
                          event.key === 'Enter' &&
                          !event.shiftKey &&
                          !(event.nativeEvent && event.nativeEvent.isComposing)
                        ) {
                          event.preventDefault();
                          void saveEdit();
                        }
                      },
                    }),
                    h(
                      'div',
                      { className: 'dsh-todo__editActions' },
                      h('span', { className: 'dsh-todo__editHint' }, t('edit.hint')),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-todo__editSave',
                          disabled: editSaving || editingDraft.trim() === '' || corrupt,
                          'aria-label': t('edit.save'),
                          title: t('edit.save'),
                          onClick: () => void saveEdit(),
                        },
                        '✓',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-todo__editCancel',
                          disabled: editSaving,
                          'aria-label': t('edit.cancel'),
                          title: t('edit.cancel'),
                          onClick: cancelEdit,
                        },
                        '×',
                      ),
                    ),
                  ),
                ),
              );
            }

            return h(
              'li',
              itemProps,
              h(
                'label',
                { className: 'dsh-todo__row' },
                h('input', {
                  type: 'checkbox',
                  className: 'dsh-todo__checkbox',
                  checked: todo.done,
                  disabled: actionsBlocked || corrupt,
                  onChange: () => void toggleTodo(todo.id, !todo.done),
                }),
                h('span', { className: 'dsh-todo__text' }, todo.text),
              ),
              h(
                'div',
                { className: 'dsh-todo__itemActions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-todo__edit',
                    'aria-label': `${t('todo.edit')}: ${todo.text}`,
                    title: t('todo.edit'),
                    disabled: actionsBlocked || corrupt,
                    onClick: () => beginEdit(todo),
                  },
                  h(EditIcon),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-todo__delete',
                    'aria-label': `${t('todo.delete')}: ${todo.text}`,
                    title: t('todo.delete'),
                    disabled: actionsBlocked || corrupt,
                    onClick: () => void deleteTodo(todo.id),
                  },
                  '×',
                ),
              ),
            );
          }),
        );
      }

      const composer =
        bucketKey === null
          ? null
          : h(
              'div',
              { className: 'dsh-todo__composer' },
              h('textarea', {
                ref: textareaRef,
                className: 'dsh-todo__input',
                rows: 2,
                value: draft,
                maxLength: MAX_TODO_TEXT,
                placeholder: t('compose.placeholder'),
                disabled: corrupt || saving || !loaded || editingId !== null,
                'aria-label': t('compose.placeholder'),
                onChange: event => setDraft(event.target.value),
                onKeyDown: event => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !(event.nativeEvent && event.nativeEvent.isComposing)
                  ) {
                    event.preventDefault();
                    void addTodo();
                  }
                },
              }),
              h(
                'div',
                { className: 'dsh-todo__footer' },
                h('span', { className: 'dsh-todo__hint' }, t('compose.hint')),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-todo__primary',
                    disabled: draft.trim() === '' || actionsBlocked || corrupt || !loaded,
                    onClick: () => void addTodo(),
                  },
                  saving ? t('compose.saving') : t('compose.add'),
                ),
              ),
            );

      return h(
        'div',
        { ref: rootRef, className: 'dsh-todo' },
        h('style', null, STYLES),
        h(
          'section',
          {
            id: 'dsh-todo-panel',
            className: 'dsh-todo__panel',
            role: 'complementary',
            'aria-labelledby': 'dsh-todo-title',
          },
          header,
          h(
            'div',
            { className: 'dsh-todo__body', 'aria-live': 'polite' },
            banners,
            summary,
            body,
          ),
          composer,
        ),
        toggle,
      );
    }

    // =========================================================================
    // 3. Styles
    // =========================================================================

    const STYLES = `
.dsh-todo {
  position: fixed;
  right: 16px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 40;
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: none;
}
.dsh-todo > * { pointer-events: auto; }
.dsh-todo__panel {
  width: 350px;
  max-width: calc(100vw - 72px);
  max-height: min(640px, 78vh);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1));
  box-shadow: 0 18px 48px color-mix(in oklab, var(--dsw-alias-label-primary) 18%, transparent);
  overflow: hidden;
}
.dsh-todo__toggle {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  box-shadow: 0 4px 14px color-mix(in oklab, var(--dsw-alias-label-primary) 14%, transparent);
  transition: color .12s, border-color .12s;
}
.dsh-todo__toggle:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-brand-primary); }
.dsh-todo__toggle:focus-visible,
.dsh-todo__iconButton:focus-visible,
.dsh-todo__primary:focus-visible,
.dsh-todo__edit:focus-visible,
.dsh-todo__delete:focus-visible,
.dsh-todo__editSave:focus-visible,
.dsh-todo__editCancel:focus-visible,
.dsh-todo__clear:focus-visible,
.dsh-todo__bannerAction:focus-visible,
.dsh-todo__select:focus-visible,
.dsh-todo__checkbox:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsh-todo__badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
  font-size: 10px;
  line-height: 16px;
  font-weight: 600;
  text-align: center;
}
.dsh-todo__header {
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dsh-todo__titleRow { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dsh-todo__heading { min-width: 0; }
.dsh-todo__tabs {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
}
.dsh-todo__tab {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  padding: 3px 8px;
  cursor: pointer;
}
.dsh-todo__tab:hover { color: var(--dsw-alias-label-primary); }
.dsh-todo__tab--active {
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dsh-todo__tabBadge {
  min-width: 14px;
  height: 14px;
  padding: 0 4px;
  box-sizing: border-box;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-size: 9px;
  line-height: 14px;
  font-weight: 600;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.dsh-todo__tab--active .dsh-todo__tabBadge {
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
}
.dsh-todo__tab:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsh-todo__title { margin: 0; font-size: 14px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dsh-todo__subtitle {
  margin: 2px 0 0;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
  opacity: .8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 274px;
}
.dsh-todo__iconButton {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dsh-todo__iconButton:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.dsh-todo__selectRow { display: block; }
.dsh-todo__select {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 5px 8px;
}
.dsh-todo__body {
  padding: 12px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 84px;
  flex: 1 1 auto;
}
.dsh-todo__banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 18px;
}
.dsh-todo__banner--error {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in oklab, var(--dsw-alias-state-error-primary) 10%, transparent);
}
.dsh-todo__banner--warn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in oklab, var(--dsw-alias-state-warn-primary) 12%, transparent);
}
.dsh-todo__bannerText { min-width: 0; overflow-wrap: anywhere; }
.dsh-todo__bannerAction {
  flex: none;
  border: 1px solid currentColor;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11px;
  line-height: 16px;
  padding: 1px 8px;
  cursor: pointer;
}
.dsh-todo__summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 20px;
}
.dsh-todo__counts { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); opacity: .85; }
.dsh-todo__clear {
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 16px;
  padding: 1px 4px;
  cursor: pointer;
}
.dsh-todo__clear:hover { color: var(--dsw-alias-brand-primary); }
.dsh-todo__clear:disabled { opacity: .45; cursor: default; }
.dsh-todo__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.dsh-todo__item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  padding: 8px 8px 8px 10px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-todo__item[aria-busy="true"] { opacity: .6; }
.dsh-todo__row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  cursor: pointer;
}
.dsh-todo__checkbox {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 2px 0 0;
  accent-color: var(--dsw-alias-brand-primary);
  cursor: pointer;
}
.dsh-todo__checkbox:disabled { cursor: default; }
.dsh-todo__text {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dsh-todo__item--done .dsh-todo__text {
  color: var(--dsw-alias-label-secondary);
  text-decoration: line-through;
  opacity: .75;
}
.dsh-todo__itemActions { display: flex; align-items: flex-start; gap: 2px; flex: none; }
.dsh-todo__edit,
.dsh-todo__delete {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 16px;
  line-height: 16px;
  cursor: pointer;
}
.dsh-todo__edit:hover { color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
.dsh-todo__edit:disabled { opacity: .45; cursor: default; }
.dsh-todo__delete:hover { color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-bg-layer-2); }
.dsh-todo__delete:disabled { opacity: .45; cursor: default; }
.dsh-todo__editArea {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}
.dsh-todo__editField {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
}
.dsh-todo__editInput {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  min-height: 40px;
  max-height: 140px;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-brand-primary);
  border-radius: 8px;
  padding: 6px 8px;
}
.dsh-todo__editInput:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.dsh-todo__editInput:disabled { opacity: .6; }
.dsh-todo__editActions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.dsh-todo__editHint {
  margin-right: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
  opacity: .8;
}
.dsh-todo__editSave,
.dsh-todo__editCancel {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  font-size: 15px;
  line-height: 16px;
  cursor: pointer;
}
.dsh-todo__editSave { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.dsh-todo__editCancel { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dsh-todo__editSave:disabled,
.dsh-todo__editCancel:disabled { opacity: .45; cursor: default; }
.dsh-todo__empty { padding: 22px 8px; text-align: center; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-todo__emptyTitle { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dsh-todo__emptyHint { margin-top: 4px; opacity: .85; }
.dsh-todo__composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px 12px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dsh-todo__input {
  width: 100%;
  box-sizing: border-box;
  resize: none;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 8px 10px;
  min-height: 44px;
  max-height: 160px;
}
.dsh-todo__input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.dsh-todo__input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .7; }
.dsh-todo__footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-todo__hint { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); opacity: .8; }
.dsh-todo__primary {
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 3px 12px;
  font-size: 12px;
  line-height: 20px;
  font-weight: 600;
  color: var(--dsw-alias-bg-base);
  background: var(--dsw-alias-brand-primary);
  cursor: pointer;
}
.dsh-todo__primary:disabled { opacity: .45; cursor: default; }
.dsh-todo__srOnly {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 480px) {
  .dsh-todo { right: 8px; }
  .dsh-todo__panel { width: calc(100vw - 64px); max-width: none; }
  .dsh-todo__subtitle { max-width: 200px; }
}
`;

    // =========================================================================
    // 4. apply
    // =========================================================================

    /** `slots` and `locale` are the only hard dependencies. */
    exports.inject = ['slots', 'locale'];

    /**
     * @param {any} ctx client root context
     */
    exports.apply = function apply(ctx) {
      try {
        // Dictionaries first: the slot's `t` seat resolves through this
        // namespace. A reload can hit an already-registered namespace, so a
        // failure here must not cost the panel.
        try {
          ctx.effect(
            () => ctx.locale.register(DICT_NS, { zh: DICT.zh, en: DICT.en }),
            'dsh-todo: dictionaries',
          );
        } catch (error) {
          console.error('dsh-todo: 注册文案字典失败，改用现有字典', error);
        }

        const countsStore = createCountsStore();
        ctx.effect(() => {
          // Fetch once at activation; focus and panel-open refreshes reconcile
          // changes made in another window.
          void countsStore.refresh();
          const onFocus = () => {
            void countsStore.refresh();
          };
          window.addEventListener('focus', onFocus);
          return () => window.removeEventListener('focus', onFocus);
        }, 'dsh-todo: open counts');

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'todos',
              order: 30,
              locale: DICT_NS,
              inject: () => ({ counts: countsStore }),
            },
            WorkspaceTodosPanel,
          ),
        );

        // Decorate each left-sidebar Session row with its open session count.
        // Registered separately so a composition without the workspace browser
        // still keeps the floating panel.
        try {
          ctx.slots.inject('sidebar.session.row.trailing', () =>
            ctx.slots.register(
              {
                name: 'sidebar.session.row.trailing',
                id: 'todos.session-badge',
                order: 20,
                locale: DICT_NS,
                inject: () => ({ counts: countsStore }),
              },
              SessionTodoBadge,
            ),
          );
        } catch (error) {
          console.error('dsh-todo: 注册侧栏会话角标失败', error);
        }
      } catch (error) {
        // A broken panel must not take down the host half or the rest of the
        // client: surface it and stop.
        console.error('dsh-todo: 注册悬浮待办失败', error);
      }
    };

    return module.exports;
  },
});
