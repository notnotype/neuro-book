---
标签: [state:local, state:inject, env:portal]
标题: “Bot”设置页
别名: ["Bot 页", "Bot settings"]
---

# BotSettingsPage

设置窗口里的“Bot”页（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 14–18、26）：顶上一排 bot，下面一张卡片是选中的那个：头像与名字、岗位、想改稿子时，绑定作品的窗口里再加人设与记忆，末尾是删掉它；新建与删除 bot。数据与提交都在页面模型（`settings-page.ts`）里，这里按模型的状态摆零件、把零件的事件交回模型。

## 布局

读取中、读失败、还没有 bot 三种都是居中的一列。有 bot 时上面是 [`BotStrip`](BotStrip.md)，下面是一张没有标题的 `SettingsGroup` 卡片，自上而下 [`BotIdentity`](BotIdentity.md)、[`BotMainGroup`](BotMainGroup.md)，传了 `memory` 时再接 [`BotMemoryGroup`](BotMemoryGroup.md)，几行设置之间一条细线，最后右下角是“删掉星璃…”。几行设置包在一层里（`data-bot-groups`），删除进行中整层 `inert`、淡到一半。窄处的排法由卡片这个尺寸容器定，在各行自己手里。

## 交互

- 在那一排里选中一个 bot：详情换成它（模型清掉失败原因一行、重新取主对话）。
- 读失败时“重试”交给模型重新订阅与读取。
- 身份与主对话两块的事件交给模型（换岗位也是，输出 33）；“看这个岗位”发 `open-profile`，带岗位 Profile 的 key。
- 换头像（输出 16）：身份一组发 `upload` 时点开隐藏的选文件框（只收 PNG、JPEG、WebP）。选中时记下这时选中的 bot，之后的解码、对话框与上传都给它（解码期间换了选中，头像也不写到后选的那个上）。选中的文件先查大小与类型，再经 `loadImage` 解码、查像素（`avatar-crop.ts` 的 `prepareAvatarSource`；像素是解完才查的）；不合时交给模型写失败原因一行，不开对话框。每次选完都清掉文件框的选择，再选同一个文件也会触发。合格就开 `AvatarCropDialog`。“使用”先按取景框画好 256×256，再关对话框，编码后交给模型上传（编不出时写失败原因）。对话框关掉完成后放掉源图，焦点回到头像按钮（取消、Esc、使用都一样）。
- 嵌进来的审批模式控件报的写入失败，经 `reportWriteFailure` 交给设置窗口，项名写“主对话的审批模式”。
- 新建（输出 26）：那一排末尾的“添一位”与空态的“新建 bot”打开 `NewBotDialog`，同时让模型取一次预设；“重试”再取。按“新建”交给模型：失败时原因（`failure-text.ts` 的 `reasonText`）写在窗口的状态行、窗口不关、等回执期间按钮转圈；改名字或换预设清掉状态行；名字改过没提交就关窗，先问“放弃没保存的修改？”。建成后关窗口，窗口关完之后等模型说新 bot 到了列表里（`settled`），把焦点放到那一排里它那一格。
- 删除（输出 26）：卡片右下角的“删掉星璃…”打开 `AlertDialog`，要删的 bot 在打开时定下。确认后交给模型删；确认框关完之后等模型交回焦点该去的 bot，放到它那一格。取消或没删成时焦点回到删除按钮。失败原因写在身份那一行；等回执时用户换选了别的 bot 时由宿主发通知（页面模型的 `notifyFailure`）。只剩一个 bot 或删除进行中时按钮用 `aria-disabled="true"`（不是原生 `disabled`），焦点能停在上面、点了不动；只剩一个时悬停与读屏说明“至少保留一个 bot”，进行中 `aria-busy="true"`、前面转圈。
- 人设与记忆一行（输出 18）：“改人设”“在目录里看”交给 `memory` 对着当前选中的 bot 执行（`memory-actions.ts`：`nbook.editor.open` 以正式标签打开 `bots://<id>/persona.md`，`nbook.files.reveal` 定位并展开 `bots://<id>`）；做成后关上设置窗口（页面上下文的 `leave`），打开的东西不被它盖着；命令失败时窗口留着，由它发工作台通知，页面上不写原因。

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

没有 slots、expose；不声明的属性落到根节点。可观察的属性：根 `data-bot-settings`，带 `data-state="loading|failed|empty|ready"`；读失败的“重试” `data-bot-settings-retry`；详情卡 `data-bot-detail`；选文件框 `data-bot-avatar-file`（`type="file"`，e2e 用 `setInputFiles`）；两处新建 `data-bot-create="strip|empty"`；几行设置的外层 `data-bot-groups`（删除中 `inert`）；删除按钮 `data-bot-remove`；删除确认框按 `role="alertdialog"` 找（nb-ui 的 `AlertDialog` 不把属性落到 DOM 上，所以没有专门的 `data-*`；同一时刻只有一个）。

## 状态

- **读取中**：转圈与“正在读取 bot…”，`role="status"`、`aria-busy`。
- **读失败**：警示图标、原因与“重试”，`role="alert"`。连不上写“读不到 bot：连不上服务”，别的码写“读不到 bot（码）”。
- **还没有 bot**：一行“还没有 bot”，下面主按钮“新建 bot”。
- **有 bot**：见上。四种状态之间不过渡：只在第一次打开或重试时出现一次，换的时候整页换内容。

## 不支持

- 不判断窗口绑没绑作品：宿主按窗口给不给 `memory` 决定。

## 隐藏通道理由

- `state:local`：根、身份一组与选文件框的引用（裁切对话框关掉之后把焦点放回头像按钮，建完删完把焦点放到那一排）、正在调整的源图与几个对话框开没开、新建的状态行与等回执、要删的 bot。
- `state:inject`：经 `useBotsPageText()` 取状态文字与失败原因。
- `env:portal`：“调整头像”与新建对话框由 `ModalDialog`、删除确认框由 `AlertDialog`、删除按钮的提示由 `Tooltip` 传送到宿主提供的目标（缺省 `body`）。
