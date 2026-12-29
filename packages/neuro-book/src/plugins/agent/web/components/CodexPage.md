---
标签: [state:local, state:inject, env:portal]
别名: ["Codex 设置", "Antigravity 设置", "本机外部程序管理", "Codex Settings", "Antigravity Settings"]
---

# CodexPage

设置窗口“外部 Agent”页下“本机程序 · Codex / Antigravity”子页（[`agent/external-sessions.md`](../../../../../../../docs/specs/agent/external-sessions.md) 输出 22、23）：两家复用同一组件（由 `runtime` 区分），呈现品牌状态头部与启用总开关、本机安装与官方登录引导、安静单行可展开的程序位置校验，以及与“服务商与模型”一致的无横线模型清单卡（支持搜索、带图标单行筛选、标星常用、单模型默认思考档位与单模型启用开关）。外部写入审批不在本页重复设置（全站统一归在“读写作品”子页）。

## 布局

三段：

1. **头部（`data-codex-header`）**：品牌图标（24px）、程序名、状态圆点与清晰状态文案（正常可用 / 未安装 / 未登录 / 登录已过期 / 自定义路径无效 / 清单未取到 / 正在检查 / 额度已用完 / 已停用）；右侧依次为“查看用量”快捷跳转、启用/停用总开关（`Switch`）与“重新检查”按钮。
2. **账号、安装引导与程序位置卡（`data-codex-program`）**：
   - 未安装时：给出提示、官方安装命令框（带定宽防跳宽复制按钮）、“重新检测”主按钮、“手动填路径”按钮与官方安装说明入口；
   - 未登录时：提供“登录账号”主按钮（受控拉起本机官方 `codex login` / `agy login`，不反代、不读写凭据，退出后自动重检）以及终端登录命令参考与复制按钮；
   - 已登录时：展示当前账号邮箱（实时查询可见）与套餐种类；
   - 程序位置行（`data-codex-location`）：常态安静单行展示“自动找到 / 已手动指定（版本号）”与当前可执行文件路径；点“修改路径”（或路径无效时自动展开）在下方展开输入框，框内嵌“恢复自动”按钮，右侧为“保存”按钮，严格校验路径并在保存后触发重检。
3. **模型清单卡（`data-codex-catalog`）**：
   - 标题行：“模型清单”、等宽数字 `在用数/总数`、上次获取时间与刷新图标按钮；
   - 筛选与搜索栏：无底槽单行带图标 `FilterBar`（全部 / 推理 / 看图 / 在用 / 更多：已标星常用、不支持看图，切换 0px 挪位）与紧凑搜索框；
   - 模型列表：与“服务商与模型”模型行同款 38px 零行间横线列表；每行包含常用标星按钮、显示名与简短代号、真实能力图标（官方协议未报上下文窗口时留空，绝不编造）、单模型默认思考档下拉（不支持思考档的模型标“无思考档”）与单模型启用开关；完整覆盖加载中、获取失败、未安装/未登录与筛选为空四态。

## 交互

- 引擎启用时页面挂载（或页内总开关从停用拨回启用）按需拉取一次 `codex.load()`（已有本机脱敏缓存时首屏即时展示清单与套餐，后台静默刷新）；已停用时挂载不自动拉起外部进程。
- “重新检查”带 `reconnect: true` 重启空闲外部进程并刷新版本、登录态与模型清单。
- 点击“登录账号”调用 `codex.login()` 受控拉起官方命令行完成系统浏览器登录，返回后自动重检。
- 标星常用写入窗口共享的 `ModelPicks`（键为 `external:<runtime>/<modelId>`）；单模型开关与默认思考档位持久化进 `codexModels` / `antigravityModels` 用户设置。

## 数据

```ts
type Props = {
    context: SettingsPageContext;
    settings: SettingsService;
    codex: CodexStatus;
    formatTime: (at: number) => string;
    runtime?: ExternalRuntime;
    picks?: Pick<ModelPicks, "current" | "star"> | null;
    copy?: (text: string) => Promise<boolean> | void;
};

type Emits = {
    /** 打开官方的安装与登录说明。 */
    guide: [];
    /** 切往“用量”子页（在设置窗口外独立挂载时供宿主监听）。 */
    openUsage: [];
};
```

无插槽与 expose；根元素带 `data-codex-page="<runtime>"`。

## 状态

- 控件悬停、标星高亮与行底色消费 `--motion-fast` / `--ease-layout`；路径编辑区展开与收起经 `Collapsible` 消费 `--motion-move` / `--ease-layout`；计数与时间全部开启 `tabular-nums`。

## 隐藏通道理由

- `state:local`：路径编辑展开态与输入草稿、模型筛选与搜索词、复制回执及未注入 `picks` 时的本地标星回退集合。
- `state:inject`：`useAgentPageText()`、`useText()`、`usePageChrome()` 子视图通道与 `ProviderLogo` 品牌图标表。
- `env:portal`：`FilterBar` 更多菜单、思考档 `Select` 与能力图标 `Tooltip` 浮层。
