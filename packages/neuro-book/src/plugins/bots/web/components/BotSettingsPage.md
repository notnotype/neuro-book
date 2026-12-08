---
标签: [state:local, state:inject, env:portal]
标题: “Bot”设置页
别名: ["Bot 页", "Bot settings"]
---

# BotSettingsPage

设置窗口里的“Bot”页（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 14–18、26）：左边一列 bot，右边是选中的那个的身份（头像、名字）、主对话（岗位、审批模式），绑定作品的窗口里再加人设与记忆（打开人设、在资源管理器中显示）；新建与删除 bot。数据与提交都在页面模型（`settings-page.ts`）里，这里按模型的状态摆零件、把零件的事件交回模型。版式同 Profile 页：页面撑满设置窗口给的区域，右边自己滚动。

## 布局

四种状态各占满整页：读取中、读失败、还没有 bot 三种都是居中的一列；有 bot 时左右两栏：左边 `BotRail`（164px），右边自己竖向滚动的详情，详情一列封顶 720px，自上而下 `BotIdentity`、`BotMainGroup`，传了 `memory` 时再接 `BotMemoryGroup`，组与组之间 `--space-7`。页面是容器查询的容器（`container-type: inline-size`）：窄于 600px 时左列藏起来，详情顶上出现下拉（同一份 bot 列表）与它右边的“新建”按钮（短文案，可访问名称“新建 bot”），名字框与控件列占满宽。主对话与人设两组包在一层里（`data-bot-groups`），删除进行中整层 `inert`、淡到一半。

## 交互

- 左列与下拉选中一个 bot：详情换成它（模型清掉失败原因一行、重新取主对话）。
- 读失败时“重试”交给模型重新订阅与读取。
- 身份一组与主对话一组的事件交给模型；“在 Profile 中打开”发 `open-profile`，带岗位 Profile 的 key。
- 换头像（输出 16）：身份一组发 `upload` 时点开隐藏的选文件框（只收 PNG、JPEG、WebP）。选中时记下这时选中的 bot，之后的解码、对话框与上传都给它（解码期间换了选中，头像也不写到后选的那个上）。选中的文件先查大小与类型，再经 `loadImage` 解码、查像素（`avatar-crop.ts` 的 `prepareAvatarSource`；像素是解完才查的）；不合时交给模型写失败原因一行，不开对话框。每次选完都清掉文件框的选择，再选同一个文件也会触发。合格就开 `AvatarCropDialog`。“使用”先按取景框画好 256×256，再关对话框，编码后交给模型上传（编不出时写失败原因）。对话框关掉完成后放掉源图，焦点回到头像按钮（取消、Esc、使用都一样）。
- 嵌进来的审批模式控件报的写入失败，经 `reportWriteFailure` 交给设置窗口，项名写“主对话的审批模式”。
- 新建（输出 26）：左列底部、窄版下拉旁与空态的“新建 bot”打开 `NewBotDialog`，同时让模型取一次预设；“重试”再取。按“新建”交给模型：失败时原因（`failure-text.ts` 的 `reasonText`）写在窗口的状态行、窗口不关、等回执期间按钮转圈；改名字或换预设清掉状态行；名字改过没提交就关窗，先问“放弃没保存的修改？”。建成后关窗口，窗口关完之后等模型说新 bot 到了列表里（`settled`），把焦点放到左列它那一行（窄版放到下拉上）。
- 删除（输出 26）：身份一组的删除按钮与左列右键菜单的“删除 bot…”打开 `AlertDialog`，要删的 bot 与打开它的地方在打开时定下。确认后交给模型删；确认框关完之后等模型交回焦点该去的 bot，放到左列它那一行（窄版放到下拉上）。取消或没删成时焦点回到打开它的地方（右键的那一行，或删除按钮）。删的是选中的 bot 时失败原因写在身份一组的失败行，删的是别的行时由宿主发通知（页面模型的 `notifyFailure`）。
- 人设与记忆一组（输出 18）：“打开”“在资源管理器中显示”交给 `memory` 对着当前选中的 bot 执行（`memory-actions.ts`：`nbook.editor.open` 以正式标签打开 `bots://<id>/persona.md`，`nbook.files.reveal` 定位并展开 `bots://<id>`），设置窗口不关；命令失败时由它发工作台通知，页面上不写原因。

## 数据

```ts
type Props = {
    /** 页面模型（settings-page.ts 的 createBotSettingsModel）；由宿主或 Lab 夹具建好、卸载时 dispose。必填。 */
    model: BotSettingsModel;
    /** 一个 bot 的头像地址（带头像版本）；没有图时为 null。必填。 */
    avatarSource: (bot: BotItem) => string | null;
    /** 设置窗口的写入失败通知（SettingsPageContext.reportWriteFailure）。必填。 */
    reportWriteFailure: (subject: string, failure: {reason: string; uncertain?: boolean}) => void;
    /** 解码选中的图片（avatar-image.ts 的 loadAvatarSource）；解不出时 null。必填。 */
    loadImage: (file: Blob) => Promise<AvatarSource | null>;
    /** 人设与记忆一组的两个动作（memory-actions.ts 的 createBotMemoryActions）；没有绑定作品的窗口里不传，这一组不画。 */
    memory?: BotMemoryActions;
    /** 一个预设的头像地址（新建对话框用，`shared/contracts.ts` 的 `presetAvatarUrl`）。必填。 */
    presetAvatar: (presetId: string) => string | null;
};

type Emits = {
    /** “岗位”一行的按钮：要打开的 Profile 的 key。 */
    (event: "open-profile", key: string): void;
};
```

没有 slots、expose；不声明的属性落到根节点。可观察的属性：根 `data-bot-settings`，带 `data-state="loading|failed|empty|ready"`；读失败的“重试” `data-bot-settings-retry`；窄布局的下拉 `data-bot-picker`；选文件框 `data-bot-avatar-file`（`type="file"`，e2e 用 `setInputFiles`）；三处“新建 bot” `data-bot-create="rail|picker|empty"`；主对话与人设两组的外层 `data-bot-groups`（删除中 `inert`）；删除确认框按 `role="alertdialog"` 找（nb-ui 的 `AlertDialog` 不把属性落到 DOM 上，所以没有专门的 `data-*`；同一时刻只有一个）。

## 状态

- **读取中**：转圈与“正在读取 bot…”，`role="status"`、`aria-busy`。
- **读失败**：警示图标、原因与“重试”，`role="alert"`。连不上写“读不到 bot：连不上服务”，别的码写“读不到 bot（码）”。
- **还没有 bot**：一行“还没有 bot”，下面主按钮“新建 bot”。
- **有 bot**：见上。四种状态之间不过渡：只在第一次打开或重试时出现一次，换的时候整页换内容。

## 不支持

- 不判断窗口绑没绑作品：宿主按窗口给不给 `memory` 决定。

## 隐藏通道理由

- `state:local`：根、身份一组与选文件框的引用（裁切对话框关掉之后把焦点放回头像按钮，建完删完把焦点放到左列）、正在调整的源图与几个对话框开没开、新建的状态行与等回执、要删的 bot 与打开确认框的地方。
- `state:inject`：经 `useBotsPageText()` 取状态文字与失败原因。
- `env:portal`：“调整头像”与新建对话框由 `ModalDialog`、删除确认框由 `AlertDialog` 传送到宿主提供的目标（缺省 `body`）。
