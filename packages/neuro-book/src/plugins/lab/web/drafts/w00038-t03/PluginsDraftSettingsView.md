---
标签: [state:local, state:inject, env:portal, env:timer]
标题: 插件页原型（r1）
别名: ["插件页", "插件市场", "w00038"]
---

# PluginsDraftSettingsView

w00038 t03 切片 7 + t04 切片 5 第 1 轮可交互原型：在现有 `PluginsPage` 的行、徽标、说明行、确认框与失败说明区基础上，加入“已安装 / 市场”两页签、顶部待处理汇总条、统一来源安装输入（可取消获取）、扩展确认框（发布者/来源/代码仓库/贡献/警告行/信任说明）、检查更新与一键更新（逐个执行、遇弹框停下）、固定版本、市场源管理与搜索浏览，以及封禁模拟与通知。数据全部由 `model.ts` 纯函数驱动，不访问真实后端。

## 数据

```ts
type Props = {
    /** 初始激活页签；默认 "installed"。 */
    initialTab?: "installed" | "market";
    /** 初始样本预设；"clean" 用于状态并排对照无待处理项时的顶部汇总条。默认 "default"。 */
    preset?: "default" | "clean";
    /** 挂载时直接打开的安装确认框；默认 "none"。 */
    initialConfirm?: "none" | "github" | "warnings";
    /** 挂载时直接打开“添加市场”对话框并展示索引获取失败态；默认 false。 */
    initialAddMarketError?: boolean;
    /** 市场页签初始搜索词；默认 ""。 */
    initialSearchQuery?: string;
    /** 安装输入框初始文字；默认 ""。 */
    initialSourceInput?: string;
    /** 是否把内容列收窄到 390px 居中预览；默认 false。 */
    narrowFrame?: boolean;
    /** 模拟网络操作延迟（毫秒）；默认 650。 */
    networkDelayMs?: number;
    /** 远程来源“获取”阶段的模拟延迟（毫秒），默认 1200 以便点击取消。 */
    stageDelayMs?: number;
};
```

emits：`tab-change(tab)`、`action(name, detail)`，供 Lab 事件面板记录交互。expose：`fillSource(value)`、`triggerBan()`、`resetWorld()`、`openConfirm(kind)`，供夹具上的原型模拟条驱动。

## 状态

- **页签切换（已安装 ↔ 市场）**：复用 `nb-ui-switch`（`out-in`，`opacity` + 6px 短横移，`--motion-fast` `--ease-layout`）。
- **重启提示行（常态 ↔ 待生效 ↔ 正在重启）**：文字与图标颜色过渡（`--motion-fast` `--ease-layout`）；行高锁定 `min-height: var(--control-h-sm)`，按钮出现不撑高行。
- **更新汇总条（有待处理 ↔ 无待处理 ↔ 正在检查）**：行高锁定 `min-height: var(--control-h-sm)`；“检查更新”锚在右端并用 `min-width` 稳住宽度，“全部更新”在其左侧显隐；无待处理时仅留上次检查时刻与“检查更新”，不留空洞。
- **安装副行（拖放提示 ↔ 获取中+取消）**：行高锁定 `min-height: var(--control-h-sm)`；主按钮宽度锁定 `min-width: 112px`，原地切 `loading` 写“正在获取…”。
- **失败说明区（空 ↔ 单行失败 ↔ 多行失败）**：复用表单与下方列表之间的预留间距带，单行失败经 `opacity`（`--motion-fast` `--ease-layout`）淡入，不推动下方列表；超过一行的详细字段会顺势增高。
- **列表行重排（封禁升级置顶 / 更新完成后回落）**：`<TransitionGroup>` 对 `transform`（`--motion-move` `--ease-layout`）与 `opacity`（`--motion-fast` `--ease-layout`）过渡；首次挂载不播入场；`prefers-reduced-motion: reduce` 下取消位移。
- **确认框 / 添加市场 / 移除市场 / 卸载确认**：复用 `ModalDialog` 原生从触发点展开与收回动效；`busy` 期间锁关闭并保持外框尺寸不动；关闭淡出时保留上一次预览内容。
- **市场搜索空态（结果 ↔ 空态）**：结果容器 `min-height: 280px`，经 `nb-ui-switch`（`out-in`）原地切换。
- **封禁通知浮层**：以 `sticky` + `height: 0` 叠加在容器右上角，经 `transform` + `opacity`（`--motion-enter` `--ease-layout`）入场，不推动页面文档流。

## 隐藏通道理由

- `state:local`：纯内存世界状态、表单输入、暂存定时器与对话框开合。
- `state:inject`：内部消费 nb-ui 控件（`Tabs`、`Input`、`Select`、`ModalDialog`、`DropdownMenu`、`EmptyState`、`InfoTip`、`Notification`）的翻译端口与浮层传送目标。
- `env:portal`：来自 `ModalDialog`、`DropdownMenu`、`Select`、`InfoTip`。
- `env:timer`：用 `window.setTimeout` 模拟 GitHub/git 获取、检查更新、逐个更新与市场刷新延迟，支持取消并在卸载时清理全部定时器。
