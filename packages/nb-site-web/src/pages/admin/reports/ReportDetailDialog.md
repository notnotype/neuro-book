---
标签: [state:local, state:inject, env:clipboard, env:timer, env:portal]
---

# ReportDetailDialog

`ReportDetailDialog` 是官方站管理面板 `/admin/reports` 的单条 Agent 报告只读详情对话框（`site.feedback` 输出 24），建在 `nb-ui` 的 `ModalDialog` 之上。它同时兼容 `format: 1` 与 `format: 2` 报告，完整展示报告元信息、`issue` 原文以及可选结构化诊断字段（`steps`、`expected`、`recentErrors`；全程纯文本插值、保留换行与长路径折行、不做 HTML/Markdown 渲染），并提供复制 Markdown 摘要、复制原始 JSON 与触发删除操作。

## 布局

- 宽度取 `640`（由 `ModalDialog` 按 `min(640px, calc(100cqw - 32px))` 自适应，`390px` 窄屏自动收窄并保留左右 `16px` 留白）。
- 正文上方以 `<dl>` 列出元信息：服务端日（UTC，等宽数字）、格式版本（存在时）、问题类别（存在时，本地化标签）、工具（等宽字体）、错误码（存在时，等宽危险色）、Profile、完整环境五项与报告编号（等宽字体）。
- 下方以细横线（`--divider`）依次分隔展示：
  - **简述原文（`issue`）**：纯文本 `white-space: pre-wrap`，可自由选中复制。
  - **复现步骤（`steps`）** 与 **预期行为（`expected`）**：存在时各自按纯文本区块展示。
  - **近期失败工具（`recentErrors`）**：非空时以纯文本清单逐条展示 `{ tool, code, ageSec }`（等宽工具名、等宽错误码与相对时间）。
- 老 `format: 1` 记录缺省上述可选字段时，对应元信息项与正文区块自动隐藏，不留空白占位。
- 页脚按 `DialogSurface` 双槽排布：`#footer-leading` 放左缘危险操作“删除”，`#footer` 放右侧“复制摘要”“复制 JSON”与主操作“关闭”（中间常驻状态槽承接复制失败提示，桌面端不挤压按钮行；390px 窄屏 `fillsRow` 模式下右侧动作组自动折至下一行并留足上间距）。打开时经 `initial-focus` 将初始焦点落在主操作“关闭”按钮上，避免键盘误触删除。

## 交互与状态

- **复制**：点击“复制摘要”或“复制 JSON”写入系统剪贴板；成功后按钮图标原地切换为勾选标记（2 秒后自动恢复），正文小节标题行右端显示轻提示，同时经对话框内常驻的 `sr-only` `role="status"` 播报；失败时在 `ModalDialog` 原生错误状态行（`status`）显示提示。
- **删除**：点击“删除”只发出 `delete` 事件，由父页面沿用既有 `AdminConfirmDialog` 完成二次确认与刷新。
- **切换或关闭**：`open` 或 `report.reportId` 变化以及组件卸载时清理复制反馈与计时器。

## 数据

```ts
interface ReportDetailDialogProps {
    open: boolean;
    report: AdminReportItem | undefined;
}

interface ReportDetailDialogEmits {
    (event: "update:open", value: boolean): void;
    (event: "delete"): void;
}
```

## 隐藏通道理由

- `state:local`：维护复制成功反馈类型（`copiedKind`）与复制失败文案（`copyError`）。
- `state:inject`：经 `useSite()` 读取宿主时钟（`clock`），经 `useAdminText()` 读取管理面板翻译端口。
- `env:clipboard`：经 `navigator.clipboard.writeText` 写入剪贴板，不可用或被拒时降级为状态行错误提示。
- `env:timer`：经宿主 `clock.every` 在 2 秒后自动收起复制成功反馈，关闭或卸载时清理。
- `env:portal`：底层 `ModalDialog` 将遮罩与面板传送至顶层容器。
