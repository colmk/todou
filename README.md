# dsh-todo

## English

Adds a floating TODO list on the right edge of the DeepSeek Harness window with **three levels**:

- **Workspace** — one list shared by every conversation in the workspace.
- **Session** — one list that belongs only to the current conversation.
- **Global** — one list shared across every workspace and conversation on this machine.

Use the **Workspace / Session / Global** tabs in the panel header to switch levels. The workspace level follows the workspace of the conversation in the main view; its selector can show another workspace's list.

- **Add**: type in the composer and press **Add** or `Enter`; `Shift+Enter` inserts a newline.
- **Complete**: tick an item's checkbox. Open items stay above completed ones; the floating button shows the current level's open count.
- **Edit**: the pencil button turns the row into an inline editor. `Enter` saves, `Esc` cancels, `Shift+Enter` inserts a newline.
- **Delete**: the `×` button removes one item.
- **Clear completed**: one action removes every checked item in the current level.
- **Counts at a glance**: each left-sidebar Session row shows its open session count, the **Workspace / Session / Global** tabs show the current level's open count, and the workspace selector options carry their open counts.

TODOs are stored on this machine under the Harness home (default `~/.dsh`) at `plugin-data/dsh-todo.json` and survive restarts. The plugin registers no tools or prompts and makes no outbound requests.

Upgrading from an earlier release imports existing data on first run: the previous `plugin-data/dsh-workspace-todos.json` keeps its workspace/session buckets, and the older notes `plugin-data/dsh-workspace-notes.json` becomes open **workspace** TODOs. The old files are left untouched as backups.

See the Chinese section below for storage details, HTTP routes, and error behavior.

## 中文

在 Harness 窗口右侧加一个悬浮 TODO 列表，分**三个层级**：

- **工作区** — 该工作区的所有对话共享一份列表。
- **会话** — 只属于当前对话的一份列表。
- **全局** — 本机所有工作区和对话共享一份列表。

用面板顶部的「工作区 / 会话 / 全局」标签切换层级。工作区层级默认跟随主视图对话所在的工作区，也可以用选择器查看其他工作区的列表。

- **添加**：在底部输入框写内容，按「添加」或 `Enter`；`Shift+Enter` 换行。
- **完成**：勾选条目。未完成项始终排在已完成项上面，悬浮按钮上显示当前层级的未完成数量。
- **编辑**：点铅笔按钮，条目变成行内编辑器；`Enter` 保存，`Esc` 取消，`Shift+Enter` 换行。
- **删除**：点条目右侧的 `×` 移除单条。
- **清除已完成**：一次移除当前层级所有勾选条目。
- **数量角标**：左侧会话列表的每一行显示该会话的未完成待办数，「工作区 / 会话 / 全局」标签上显示当前层级的未完成数，工作区选择器的选项也带未完成数。

待办保存在本机 Harness 主目录（`$DSH_HOME`，默认 `~/.dsh`）下的 `plugin-data/dsh-todo.json`，重启后仍在。插件没有工具、没有提示词注入，也不向网络发送请求。

从旧版本升级时，首次运行会读取已有数据：上一版的 `plugin-data/dsh-workspace-todos.json` 保留工作区/会话桶，更早的便签文件 `plugin-data/dsh-workspace-notes.json` 会作为未完成的**工作区**待办导入。旧文件都保留不动，作为备份。

## 数据存哪

```text
$DSH_HOME/plugin-data/dsh-todo.json
```

`$DSH_HOME` 默认 `~/.dsh`。一个文件，`buckets` 是按 `scope + key` 分桶的数组：

```json
{
  "version": 3,
  "buckets": [
    {
      "scope": "workspace",
      "key": "/home/me/project",
      "todos": [
        {
          "id": "9f0c…",
          "text": "记得把发布脚本挪到 scripts/ 下",
          "done": false,
          "createdAt": 1763000000000,
          "updatedAt": 1763000000000
        }
      ]
    },
    {
      "scope": "session",
      "key": "session-9b9100a3-…",
      "todos": []
    },
    {
      "scope": "global",
      "key": "global",
      "todos": []
    }
  ]
}
```

- `scope: "workspace"` 的 `key` 是规范化后的工作区绝对路径。
- `scope: "session"` 的 `key` 是 Session id。
- 没有待办的桶不写条目；删空的桶会被移除。

写入走「临时文件 + rename」，写一半崩溃时留下的是上一个完整文件。文件不存在是正常的首次运行；文件存在但解析不了时会明确报出来，并**拒绝一切写入**——那些字节可能还能手工救回来。修好或移走文件后点「重试」即可重新读取。

### 为什么分三个层级

工作区待办是“这个项目还要做什么”，应该跨对话存在；会话待办是“这次对话还要做什么”，只跟随当前对话；全局待办是“不管在哪个项目、哪个对话，都要记住的事”，跨所有工作区共享。三者用同一套记录和操作，但存储桶不同，所以切换层级不会串。

### 从旧版本升级

更早的版本把自由文本存在 `plugin-data/dsh-workspace-notes.json` 的 `notes` 里，两级版本则写在 `plugin-data/dsh-workspace-todos.json` 的 `workspaces`/`buckets` 里。新版本在当前文件 `plugin-data/dsh-todo.json` 不存在时会依次读取这两个旧文件，把便签读成 `scope: "workspace"`、`done: false` 的待办；下一次写入落成新文件。旧文件不会被删除，方便回退或手工检查。

## HTTP 接口（仅限本机回环）

四条路由，都在插件自己的前缀下：

| 用途 | 路由 |
|---|---|
| 读一个桶的待办 | `GET /plugins/dsh-todo/state?scope=<workspace\|session\|global>&key=<key>` |
| 添加 / 勾选 / 编辑 / 删除 / 清除已完成 | `POST /plugins/dsh-todo/todos` |
| 从磁盘重读文件 | `POST /plugins/dsh-todo/reload?scope=<scope>&key=<key>` |
| 所有桶的未完成数量 | `GET /plugins/dsh-todo/counts` |

`POST /todos` 的请求体：

```json
{ "op": "add", "scope": "workspace", "key": "/work/a", "text": "…" }
{ "op": "toggle", "scope": "session", "key": "session-…", "id": "…", "done": true }
{ "op": "add", "scope": "global", "key": "global", "text": "…" }
{ "op": "edit", "scope": "workspace", "key": "/work/a", "id": "…", "text": "新的正文" }
{ "op": "delete", "scope": "workspace", "key": "/work/a", "id": "…" }
{ "op": "clearCompleted", "scope": "workspace", "key": "/work/a" }
```

所有路由**只接受本机回环请求**：来自网络的请求在任何处理逻辑（包括读取请求体）之前就被拒绝。每个响应都是 JSON 对象——成功是 `{ todos, corrupt? }`，失败是 `{ error, code? }` 配 400 / 403 / 405 / 500。`corrupt` 只在为真时出现；`code` 是稳定判别符（`empty`、`too-many`、`corrupt`、`save-failed`），页面据此本地化，不直接显示宿主的中文消息。

删除一条已经不存在的待办是幂等的（200，列表不变）：两个窗口同时删同一行时，第二个窗口不该再报错。请求格式错、正文为空、或该桶已达 500 条上限时答 400。待办正文超过 10,000 字符会被截断；工作区路径超过 4,096 字符会被拒绝。

## 出错时的表现

| 情况 | 用户看到什么 |
|---|---|
| 首次运行，没有文件 | 空状态和输入框 |
| 文件存在但解析不了 | 拒绝写入并在页面明说；添加、勾选、删除全部停用 |
| 读取失败（I/O、权限） | 报错并附「重试」按钮，让宿主重读文件；绝不假装一个空列表 |
| 删除时待办刚被别的窗口删掉 | 幂等成功，列表不变（200） |
| 插件卸载 | 面板、样式、文案字典随宿主一起清掉，文件保留 |

## 技术说明

- 无依赖、无构建步骤：纯 JavaScript 加 Node 内置模块。宿主入口 `index.js` 打开状态文件并注册回环路由；`lib/` 放纯 store、文件生命周期和路由。
- `client.js` 是浏览器产物，经 `window.__ModuleLoader__.load` 注册，单文件自包含；它渲染的一切（包括样式）都在这一个文件里。
- 面板注册在 `shell.overlay` 这个全局悬浮层；该层本身是点击穿透的，面板和按钮显式打开指针事件。
- 样式只用 `--dsw-alias-*` 主题 token，因此浅色/深色主题都正确。
- 路由在第一次读盘完成前不会应答或写入，避免用空快照覆盖已有待办。
- `icon.svg` 是本插件自绘图标。

## 许可

MIT。
