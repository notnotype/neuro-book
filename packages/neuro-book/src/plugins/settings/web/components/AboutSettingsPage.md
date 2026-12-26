---
标签: [state:local, state:inject, env:clipboard, env:timer]
别名: ["关于", "关于 NeuroBook", "About NeuroBook", "版本信息"]
---

# AboutSettingsPage

设置窗口的“关于”页（[`settings/settings-window.md`](../../../../../../../docs/specs/settings/settings-window.md)）：以书籍版权页（Colophon）的克制版式呈现 NeuroBook 当前运行版本与发布通道、首要显眼的 GitHub 开源仓库入口、桌面更新检查（网页与命令行模式下优雅展示发行页入口）、一键复制版本与环境诊断信息，以及更新日志、问题反馈、官方文档与开源许可协议外链。

## 布局

单列纵向排布在设置窗口的内容列上限（760px）内，分三组加一行页脚版权尾注，组间相隔 28px，卡片均走单层 `SettingsGroup` 面板面色（`--panel-surface`），不嵌套假卡片墙：

1. **品牌与版本核心区 + 首要 GitHub 入口**（首张 `SettingsGroup bare`）：
   - 上半部为版权印记：左侧是 [`NeuroBookLockup`](../../../../../ui/brand/NeuroBookLockup.md) 标志字标与一句话定位（稿面衬线体 `--font-display`，无斜体）；右侧是等宽数字（`tabular-nums`）的大号当前版本号 `v<version>` 与带状态圆点的发布阶段徽标（`canary` / `preview` / `stable`）。空间不足时版本号与徽标换到下一行左对齐。
   - 中间一条 1px `--divider` 细线分隔。
   - 下半部为首要开源入口：左侧是 GitHub 标志与 `notnotype/neuro-book` 仓库标识，右侧是全页唯一的主操作按钮（`Button` `as="a"` `variant="primary"`）“访问 GitHub 仓库”，一步直达仓库主页。
2. **版本与环境**（第二张 `SettingsGroup`）：
   - 第一行（[`SettingsActionRow`](../../../../../ui/settings/SettingsActionRow.md)）“版本更新”：桌面模式下右侧提供“检查更新”按钮（有新版本或下载失败时并列展示“下载更新”/“前往下载页”/“重试下载”），行下状态区展示实时检查与下载结果；网页 / 命令行模式下说明通过包管理器或发行页获取新版本，右侧给出“查看发行版”次操作链接按钮（`Button` `as="a"` `variant="secondary"` `size="sm"`）。
   - 第二行“运行环境”：顶部左侧标题、右侧“复制环境信息”按钮；下方为 4 项运行事实网格（版本与通道、运行形态、系统平台、界面语言），宽容器下 4 列等分，中宽（≤ 560px）收为 2 列，窄屏（`390×844` / 容器 ≤ 360px）收为 1 列，所有值可选中且数字等宽。剪贴板不可用或写入被拒时，在网格下方原地显示可全选复制的纯文本回退框。
3. **开源与文档**（第三张 `SettingsGroup bare`）：
   - 四行等高（48px）外链列表：更新日志（Releases）、问题反馈（Issues）、官方文档、开源许可协议（右侧标明 `AGPL-3.0-only`）。每行共用左侧图标列、中间名称列与右侧次要标签加外链箭头列，整行可点、悬停底色铺满整行。
4. **版权与品牌尾注**：单行淡色版权与开源许可说明，其中 `BRAND.md` 为可点击行内链接。

## 交互

- **打开外部链接**：所有外链均渲染为语义 `<a target="_blank" rel="noopener noreferrer">`。点击时先检查 `event.defaultPrevented`：在桌面壳里预加载脚本（`preload.ts`）已在捕获阶段拦截并交由系统默认浏览器打开，组件不再重复触发；普通左键点击且传入了 `openExternal` 时交由回调打开。
- **检查与执行更新**：桌面模式下点击“检查更新”期间（或正在后台下载时）按钮保持聚焦、`aria-busy="true"`、`aria-disabled="true"`（不设原生 `disabled`，避免键盘焦点丢失；同时在点击处理函数内守卫拦截重复点击与键盘重入），文字在同格内切换为“正在检查…”/“正在下载…”且按钮宽度不变；收到结果后在 `SettingsActionRow` 的 `role="status"` 状态行播报结果，并自动覆盖启动时残留的一次性升级结果通知（`updated` / `update-failed`）。出现可下载、只提示或下载失败提示时，可点击附加动作按钮向桌面更新器提交对应选择。
- **复制环境信息**：点击“复制环境信息”直接调用剪贴板写入 4 行键值摘要（`NeuroBook`、`Mode`、`OS`、`Locale`，不含任何本机路径）；成功后按钮同格切换为勾选图标与“已复制”（约 2 秒后复原，宽度不变），并经预先挂载的 `role="status"` 隐藏状态区播报，焦点留在原按钮上。若剪贴板写入失败，展开只读诊断文本框并经 `role="alert"` 播报失败提示。
- **键盘与文字选择**：所有链接与按钮均可经 `Tab` 顺序访问并带清晰焦点环；版本号、环境参数值、状态说明与回退诊断文本均声明 `user-select: text` 可直接划选复制，按钮与导航装饰声明 `user-select: none`。

## 数据

```ts
import type {AboutEnvironment, AboutUpdater} from "../about-environment";
import type {PRODUCT_LINKS} from "nbook/shared/product";

type Props = {
    /** 当前窗口的版本与运行环境事实；必填，受控只读。 */
    environment: AboutEnvironment;
    /** 桌面更新端口；网页或命令行模式下传 null，页面自动切换为发行页指引且绝不报错。缺省 null。 */
    updater?: AboutUpdater | null;
    /** 产品外部链接表；缺省取 `PRODUCT_LINKS`。 */
    links?: typeof PRODUCT_LINKS;
    /** 宿主打开外部链接的回调；未传时走原生 `<a target="_blank" rel="noopener noreferrer">`。 */
    openExternal?: (url: string) => void;
    /** 可选的剪贴板写入替身（测试与受控环境注入）；未传时调用 `navigator.clipboard.writeText`。 */
    copyText?: (text: string) => Promise<void>;
    /** “已复制”状态的保持时长（毫秒）；缺省 2000。 */
    copiedResetMs?: number;
};
```

没有 emits、slots、expose；attrs 落在根元素 `[data-about-page]` 上。

## 状态

- **默认（桌面空闲 / 网页命令行）**：立即渲染传入的运行态版本与环境，无骨架或整页加载态。
- **检查更新进行中**：检查按钮同格切换文字并标 `aria-busy="true"`，外框尺寸不变。
- **检查与更新各分支**：最新（`up-to-date`，成功色调）、发现新版本可下载（`available`，信息色调 + 下载按钮）、便携版只提示（`notify-only`，信息色调 + 前往下载页按钮）、正在下载（`downloading`，信息色调）、已下载待重启（`downloaded`，含终端占用提示分支）、下载失败（`download-failed`，危险色调 + 重试按钮）、检查失败（`failed`，危险色调）、更新暂不可用（`unavailable`，淡色调）。
- **复制回执与失败回退**：复制成功时按钮图标与文案切换 2 秒；剪贴板不可用时原地直接显示纯文本诊断块（低频异常回退，不做展开动画）。

状态之间的过渡：

- 按钮（复用 nb-ui `Button`）与外链行的底色、文字色、边框色、阴影与按下缩放：时长 `var(--motion-fast)`，缓动 `var(--ease-layout)`。
- `SettingsActionRow` 行下更新状态的出现、消失与换字：由 `SettingsActionRow` 按 `var(--motion-move)` / `var(--motion-fast)` 与 `var(--ease-layout)` 过渡。
- 按钮文字切换（“检查更新 / 正在检查…”、“复制环境信息 / 已复制”）：采用 `inline-grid` 同格叠放 + `visibility` 切换，无尺寸跳动，不做位移动画。
- 首次挂载不播入场动画（换页过渡统一由外层 `SettingsWindow` 负责）。

## 不支持

- 不在页面内展示或复制 `stateRoot`、作品本地绝对路径或环境变量凭据（防止用户粘贴到公开 GitHub Issue 时泄露隐私）。
- 不在网页 / 命令行模式下发起桌面更新桥调用。

## 隐藏通道理由

- `state:local`：持有手动检查进行中标志、最近一次手动检查结果、“已复制”回执标志与剪贴板失败时的回退展开状态；离开页面即销毁，无需持久化。
- `state:inject`：经 `useSettingsText()`（及内部 `SettingsGroup`）读取宿主注入的翻译端口，所有文案随界面语言实时切换。
- `env:clipboard`：点击“复制环境信息”需要在用户点击手势的同步调用栈内直接写系统剪贴板，绕经多层宿主事件容易丢失浏览器用户手势授权；同时开放 `copyText` prop 供确定性测试替换。
- `env:timer`：复制成功后延时恢复按钮文案，组件卸载时自动清理定时器。
