---
标签: [state:local, state:inject, env:portal]
标题: 外部 Agent 常驻左栏目录
别名: ["外部 Agent 左栏", "External Agent Rail"]
验证入口: ExternalUsagePage
---

# ExternalAgentRail

设置窗口“外部 Agent”页的常驻二级内侧栏（与“服务商与模型”的 [`ProviderRail`](../../../../models/web/components/ProviderRail.md) 同源骨架）：宽容器下左栏 180px 透明底、36px 行高、暖白浮纸选中态；窄容器（`≤ 740px`）自动折成顶部 `Select` 切换下拉条，不钻第二层。

## 布局与交互

- 分成两组：**共用**（`用量`、`读写作品`、`接入配置`）与**本机程序**（`Codex`、`Antigravity`）。
- 行尾指示：
  - `用量`：按当前已启用外部程序的最紧额度状态亮圆点（正常绿、偏紧黄、用完红、未启用浅灰）；
  - `读写作品`：总开关开着时亮绿色状态点，关闭时标“已关”；
  - `Codex` / `Antigravity`：已停用时标“已停”，异常（未安装、未登录、路径无效、满额）时显示告警图标与悬停提示，就绪时以等宽数字显示当前在用模型数。
- 支持 `ArrowUp` / `ArrowDown` / `Home` / `End` 键盘漫游切换并移动焦点；选中切换使用 `.nb-ui-bold-stable` 预留粗体宽度，相邻项与行尾 0px 跳动。

## 数据

```ts
type ExternalSubTabId = "usage" | "access" | "mcp" | "codex" | "antigravity";

type ExternalRailProgramItem = {
    readonly id: "codex" | "antigravity";
    readonly iconId: "openai-codex" | "google-antigravity";
    readonly name: string;
    readonly enabled: boolean;
    readonly enabledModelCount: number | null;
    readonly statusTone: "ok" | "warning" | "danger" | "muted";
    readonly statusText: string;
    readonly troubled: boolean;
};

type Props = {
    selected: ExternalSubTabId;
    availableTabs: ReadonlySet<string>;
    usageTone: "ok" | "warning" | "danger" | "muted";
    accessEnabled: boolean;
    programs: readonly ExternalRailProgramItem[];
};

type Emits = {
    (event: "select", id: ExternalSubTabId): void;
};
```

不提供插槽；外露 `focusItem(id)` 方法；attrs 落在根元素上。

## 状态

悬停与选中纸片切换消费 `background-color`、`color`、`box-shadow`（`--motion-fast` / `--ease-layout`），无位移动效。

## 隐藏通道理由

- `state:local`：根节点模板引用（键盘焦点定位）。
- `state:inject`：`useAgentPageText()` 翻译端口与 `ProviderLogo` 品牌图标表。
- `env:portal`：窄容器 `Select` 弹出列表与故障行尾 `Tooltip` 传送到浮层层。
