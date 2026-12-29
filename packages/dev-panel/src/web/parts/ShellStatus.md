---
标签: [state:local]
---

# ShellStatus

面板顶栏右侧的状态槽：推送、herdr、数据新旧这几项状态，以及要开发者做点什么、或显示的东西可能不对的提示（代码已更新、前端构建失败、审计、后台重算失败）。

## 布局与交互

- 默认（`compact: false`）：槽的宽度固定（宽于 `xl` 时 18rem，否则 3rem），提示出现与消失时顶栏不换行、页面不移动。全都正常时只是一个绿点；有提示时点的颜色取最要紧的一条（危险、警告、提示），宽屏旁边写它的全文（放不下时省略），还有别的时写“+N”；没有提示但某项状态不正常时点变黄、写那一项。
- 紧凑图标档（`compact: true`，用于产物页单条顶栏）：收成单个带悬停提示的通知/状态图标按钮，不单占文字宽度；有待处理通知（`attention > 0`）、“代码已更新”等提示或状态异常时图标右上角显示对应状态点。
- 告警档（`alert: true`，岛头）：一切正常时什么都不画；有危险、警告的提示，或某项状态不正常时才出现一颗胶囊，写最要紧那条的 `short`，后面带条数。
- 同屏挂两份时（左轨与岛头）只让左轨那份播报，岛头传 `announce: false`。
- 点开是气泡：若 `attention > 0` 最上面给出“去会话页处理通知”入口，接着是全部提示（按要紧程度，含“代码已更新”，每条可带动作按钮与“知道了”），再往上是当前 `PanelDevPool` 真机画布受管服务与宿主机内存余量（有活跃受管服务时提供一键「立即休眠」按钮），下半是各项状态。
- 危险的提示写进一直挂着的 `role="alert"` 区，其余写进 `role="status"` 区。

## 数据

```ts
type StatusLine = {label: string; text: string; ok: boolean; short?: string};
type ShellNotice = {key: string; tone: "info" | "warning" | "danger"; icon: string; text: string; short?: string; dismiss?: () => void; action?: {label: string; run: () => void}};
defineProps<{
    lines: readonly StatusLine[];
    notices: readonly ShellNotice[];
    /** 收成图标按钮（产物页单条顶栏）；缺省 false */
    compact?: boolean;
    /** 只在有异常时出现的胶囊（岛头）；缺省 false */
    alert?: boolean;
    /** 气泡朝哪边开；左轨贴着屏幕左缘，传 "right"；缺省 "bottom" */
    side?: "bottom" | "right";
    /** 是否由这一份播报提示；缺省 true */
    announce?: boolean;
    /** 要处理的通知数（合并进紧凑模式的通知图标与气泡）；缺省 0 */
    attention?: number;
    /** 面板内置 Lab 开发服务受管进程池状态（活跃服务与内存余量）；可选 */
    labPool?: LabPoolMeta | null;
    /** 正在执行立即休眠；缺省 false */
    labSleeping?: boolean;
}>();
defineEmits<{
    /** 点击气泡里的“处理通知”入口时发出目标路径 */
    navigate: [href: string];
    /** 点击「立即休眠」按钮时发出 */
    "sleep-lab": [];
}>();
```

没有插槽与 expose；提示条目里的动作与“知道了”直接调用数据里带的函数。
