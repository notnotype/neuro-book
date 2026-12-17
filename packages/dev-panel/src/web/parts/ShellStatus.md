---
标签: []
---

# ShellStatus

面板顶栏右侧的状态槽：推送、herdr、数据新旧这几项状态，以及要开发者做点什么、或显示的东西可能不对的提示（代码已更新、前端构建失败、审计、后台重算失败）。

## 布局与交互

- 槽的宽度固定（宽于 `xl` 时 18rem，否则 3rem），提示出现与消失时顶栏不换行、页面不移动。
- 全都正常时只是一个绿点。有提示时点的颜色取最要紧的一条（危险、警告、提示），宽屏旁边写它的全文（放不下时省略），还有别的时写“+N”；没有提示但某项状态不正常时点变黄、写那一项。
- 点开是气泡：上半是全部提示（按要紧程度），每条可带一个动作按钮与“知道了”；下半是各项状态。
- 危险的提示写进一直挂着的 `role="alert"` 区，其余写进 `role="status"` 区。

## 数据

```ts
type StatusLine = {label: string; text: string; ok: boolean};
type ShellNotice = {key: string; tone: "info" | "warning" | "danger"; icon: string; text: string; dismiss?: () => void; action?: {label: string; run: () => void}};
defineProps<{lines: readonly StatusLine[]; notices: readonly ShellNotice[]}>();
```

没有事件、插槽与 expose；动作与“知道了”直接调用数据里带的函数。
