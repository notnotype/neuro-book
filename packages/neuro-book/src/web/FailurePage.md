---
标签: [state:inject]
---

# FailurePage

宿主页：窗口还没有可挂载的工作台、或已不能继续使用时，由宿主显示的整页说明。它在任何插件激活之前就可能出现，所以只用系统颜色与宿主自己的样式（`src/web/styles.css` 的 `.nb-host-page`），不依赖主题。行为合同见 [`runtime.browser-host`](../../../../docs/specs/runtime/browser-host.md) 的“失败呈现”。

## 数据

```ts
type Props = {
    /** 窗口当前不是 ready 的状态（window.ts 的 WindowState），受控。 */
    state: Exclude<WindowState, {status: "ready"}>;
};

type Emits = {
    /** 连接失败时点“重试”：宿主原地重新启动窗口。 */
    retry: [];
    /** 点“刷新页面”：宿主重新加载整个文档。 */
    reload: [];
};
```

无 slots、无 expose；attrs 透传到根元素 `<main>`。

## 状态

| `state.status` | 标题 | 动作 |
|---|---|---|
| `idle`、`starting` | 正在连接服务端… | 无；根元素 `role="status"` |
| `connection-failed` | 无法连接服务端 | 重试 |
| `project-unavailable` | 无法打开项目 | 重试；“不打开项目”链接到 `/` |
| `incompatible` | 页面与服务端版本不一致 | 刷新页面 |
| `startup-failed` | 工作台启动失败 | 刷新页面 |
| `server-restarted` | 服务端已重启 | 刷新页面 |
| `project-gone` | 项目已关闭 | 刷新页面；“不打开项目”链接到 `/` |
| `closed` | 窗口已关闭 | 刷新页面 |

失败状态的根元素 `role="alert"`，标题与提示按状态取自宿主目录。`state.detail` 是开发诊断原文（英文、已脱敏），不进主文案：不为空时收在“详情”（`[data-host-detail]`，浏览器原生的 `<details>`）里，等宽、可断行、可选中。不用 nb-ui 的 `DetailDialog`：它靠主题变量画，宿主页在主题之前就会显示。根元素带 `data-browser-host-status="<status>"`，e2e 与挂载测试据此判断当前是哪一页。

状态带 `rescued`（转入终态时插件经 `windowRescueKey` 交出的未保存正文）时，页面下方列出“未保存的修改”：每项是文件地址、“复制正文”按钮（写系统剪贴板，成功后按钮文字变“已复制”；剪贴板不可用时不报错，正文仍可在文本框里手动选中）、提供者给出的说明（有说明时才有，例如编辑器写不出的视图：有一块只留下了文字；说明是文字值，经翻译端口按当前语言显示）与只读文本框。

## 不支持

- 不自动刷新：服务端重启、项目关闭后由用户点刷新，页面上列出的未保存内容不会被刷掉；刷新之后它们不保留。
- “不打开项目”是普通链接（整页加载 `/`），不经事件：回到 `/` 就是一个不绑定项目的新窗口。
- 不自己重试：重试与刷新都是事件，由宿主执行。

## 隐藏通道理由

- `state:inject`：经 `useText()` 取宿主注入的翻译端口，标题、提示、按钮与读屏名都在宿主目录 `nbook.host`（`locales/`）；语言随端口切换，不重新挂载。没有宿主注入时得到 nb-ui 的缺省端口，那里没有宿主目录，只显示键名，所以测试要注入 `createHostTextEngine(...).port`。
