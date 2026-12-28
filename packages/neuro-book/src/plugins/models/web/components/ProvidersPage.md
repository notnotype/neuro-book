---
标签: [state:local, state:inject, env:portal]
别名: ["服务商与模型", "模型服务设置", "Providers and Models"]
---

# ProvidersPage

设置窗口“服务商与模型”页的第一个分段“服务商”（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 1 到 12、15 到 23）：接一家、换密钥、挑模型、测模型、删服务商。它是页面，不是宿主：数据与写入全在数据模块（`web/models-store.ts`，与“谁来做”共用一份），组件只读它的快照、调它的方法，写失败交给窗口通知（`reportWriteFailure`）。改了就写，没有“未保存”状态。

## 布局

- 占满父容器高度（由设置窗口启用 `fill` 布局），各自内部独立滚动；经 `chrome.subView` 与设置窗口协调“谁来做”“保护与压缩”的进入方式：
  - **方案 A（`mode: "rail"`，缺省）**：左栏名单常驻，“谁来做”“保护与压缩”与“全部模型”并列在左栏顶部，点选时仅在右侧工作区（`data-models-subview-host`）呈现对应子视图，左栏不动；冷跳子视图时仅挂左栏外壳，不拉模板表和模型行。
  - **方案 B（`mode: "drill"`，`?variant=b`）**：顶部并排两张带实时现状摘要的入口卡（`data-models-entries`：“谁来做”展示主力模型与已配档位及红点，“保护与压缩”展示花费上限与失败重试），点击钻入下一层，标题左端返回原位。
- **0 家空态与有服务商共用同一个工作区内的 [`ConnectPanel`](connect/ConnectPanel.md)**：0 家时隐藏内侧栏居中展示（`leavable` 为假，保留直连推荐、成本感受、代理提醒与“模型是什么？”）；首次接通（0→1）或回滚（1→0）不重建面板，焦点与表单折叠态保持不动。
- **有服务商时**：左边是第二层服务商名单 [`ProviderRail`](ProviderRail.md)（180px 透明底、零竖线零横线、36px 行高配暖白纸片选中态，顶项“全部模型”，底部唯一“接一家”按钮；父容器不宽于 740px 时自动收成顶部下拉切换条），右边按服务商 id 独立挂载当前选中服务商的 [`ProviderDetail`](ProviderDetail.md)（窗口浅底上的身份头、连接区与工具条，配 `SettingsGroup` 同款暖白分组卡模型列表与展开连接卡）、[`AllModelsView`](AllModelsView.md) 或内嵌 [`ConnectPanel`](connect/ConnectPanel.md)。

## 交互

- 第一次挂载时让数据模块订阅快照（`start()`）并读模板表；拿到第一份快照前写“读取中”。
- 第一次拿到快照时选中第一家；当前选中的那家被删（含别处删的）时落到第一家。
- 侧栏支持右键菜单（重命名、更换图标、复制一份、认证/代理与请求头、删除这家服务商…）与上下键/Home/End/`Delete` 导航；头部 `⋯` 菜单提供同一组动作，头部不常驻删除按钮。
- 接一家：第 1 批沿用 [`ConnectPanel`](connect/ConnectPanel.md) 流程；接通后主力已有模型时自动收起并选中新服务商、聚焦侧栏对应项；主力未绑时停在选模型页，点“开始用”才收起。
- 用 ChatGPT 登录（输出 23）：从“别的接法”点“ChatGPT 账号”直接添加并选中、展开登录区并聚焦登录按钮。
- “编辑模型”“手动加”打开 [`ModelEditDialog`](ModelEditDialog.md)（补完上下文窗口后焦点回到本行 `Switch`）；“挑模型”打开 [`ManageModelsDialog`](ManageModelsDialog.md)。两个都是不挡页面的浮动窗口，各只有一个实例。
- “测全部”超过 20 个模型时先在按钮旁弹出确认 `Popover`；协议检测等在途连接写入完成后再测。
- 删除服务商先经 `AlertDialog` 确认（写明影响的角色与本地密钥）：删掉当前正在看的那家后焦点落到下一家/上一家或 0 家空态首项；在侧栏删掉非当前家时右侧保持当前选中不动，焦点落到被删项的相邻侧栏项；取消则回到触发的头部 `⋯` 或侧栏项。
- 向设置窗口标题区通道同步“谁来做”分段的红点提醒（`hasRoleAttention`），并把浮动编辑模型/挑模型窗口的 `dirty` 状态经 `setDirty` 报给设置窗口，防止离开本页或关闭设置窗口时悄悄丢改动。
- 定向聚焦（输出 18）：`focus === "add"` 打开“接一家”；服务商 id 选中这家、展开连接区并聚焦密钥框或登录按钮。

## 数据

```ts
defineProps<{
    store: ModelsStore;
    connect: ConnectPanelState;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    setDirty?: (value: boolean) => void;
    focus?: string | null;
    takeFocus?: () => string | null;
    openExternal?: (href: string) => "opened" | "blocked";
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。钩子：`data-models-providers-page`，其余钩子在各子组件里。

## 状态

- 读取中：第一份快照之前写“读取中”。
- 只读：远程合同不可用时顶上写说明，写控件全部停用；层不能写（`writable` 为假）时同样停用，切入只读态时统一收起已打开的写窗口、确认条与编辑面板并拦住一切写入（有未保存改动的浮窗在切层前先经设置窗口放弃确认）。
- 空：没有服务商时居中展开“先接上一家模型”。
- 出错：写失败走窗口通知；读模型行失败的原因写在模型列表头上。

## 隐藏通道理由

- `state:local`：选中的服务商、“接一家”开关、各对话框与确认浮层状态、在途登录提示。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：窗口、对话框、右键/下拉菜单、筛选浮层与提示传送到 `body`。
