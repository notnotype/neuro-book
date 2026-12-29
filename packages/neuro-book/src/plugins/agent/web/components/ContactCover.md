---
标签: [state:inject]
别名: ["联系人盖层", "Contact Cover"]
---

# ContactCover

盖在聊天区上的一层（[`agent/conversation.md`](../../../../../../../docs/specs/agent/conversation.md) 输出 53、79，[`bots/view.md`](../../../../../../../docs/specs/bots/view.md) 输出 3、7）：点联系人到聊天出现之间（没有模型、正在打开、打不开），联系人不能用，消息视图里还没选 bot，或找不到 bot（书房面板里没有会话；按会话 id 进的主对话的 bot 已删除）。消息视图（`MessagesHost`）、编辑区整页对话（`PageConversationHost`）、写作搭子浮窗（`WritingCompanion`）与书房的看板娘面板（`DeskCompanion`）四处共用。

## 布局

- 铺满聊天区（绝对定位，`inset: 0`），不给面（背景透明，透出工作台工具岛、下角场景图或搭子与侧面板的毛玻璃），内容在中间竖排：
  - 传入 `windowDrag`（自绘头的浮动窗）时，顶端留一条高 `--acv-head-height`（缺省 40px）的透明拖动区（`data-window-drag`），其余内容在其下方居中铺满：没有配置模型或正在打开时，浮窗顶端仍可拖动与右键“移动到”，且接上模型面板不会与拖动区重叠；
  - 没有模型：渲染 [`ModelDoor`](ModelDoor.md) 第一屏（星璃插图或当前非星璃 Bot 的圆形头像、标题“现在就能写”、一句说明与“接上模型”按钮），打开面板后原地切换为 `connectPanel`；
  - 正在打开：转圈与“正在打开对话…”；
  - 打不开：“打不开和 {名字} 的对话（{码}）。”与“重试”；
  - 联系人不能用：归属插件写好的原因（例如“找不到岗位 Profile user.writer”，`data-messages-unavailable`，`role="alert"`）与“重试”；原因原样显示，不加别的说明；
  - 还没选 bot：“选一个 bot 开始聊天”与“全部 bot”（`data-messages-pick-bot-open`，发 `show-bots`，宿主展开视图段的 bot 页）；
  - 找不到 bot：“找不到这个 bot。”（`data-messages-missing`）。不带“关闭”时（消息视图）另有主按钮“全部 bot”（同“还没选 bot”那一个，`data-messages-pick-bot-open`，发 `show-bots`）；带“关闭”时（书房面板）只留右上角的“关闭”。两种来源（`{kind: "missing"}` 与在途联系人的 `missing` 一步）画法相同。
- 宿主负责让下面的聊天区不可用（`inert`）并淡出隐藏：盖层里的按钮是这时唯一能聚焦的，下面的对话内容不透上来。
- 两种失败的“重试”都是 `data-messages-open-retry`，发 `retry`。

## 数据

```ts
type ContactCoverState =
    | {kind: "pick-bot"}
    | {kind: "no-model"; name: string; avatar?: string | null} // 还没有模型、也没有在途的联系人：第一屏（ModelDoor）
    | {kind: "missing"}
    | {kind: "pending"; pending: PendingContact}; // contact-opener.ts；step 为 "missing" 时画“找不到 bot”

type ContactCoverProps = {
    cover: ContactCoverState;
    /** 右上角画“关闭”（`data-messages-cover-close`），点了发 `close`：书房的面板里盖层盖住了对话的头。带它时“找不到 bot”不画“全部 bot”。 */
    closable?: boolean;
    /** 接上模型面板的组件（`model-gate.ts` 的 `panelAt`）：给了就在没有模型的那一步里画它，盖住第一屏。 */
    connectPanel?: Component | null;
    /** 处于自绘头的浮动窗时为 true：在盖层顶端留一条 `data-window-drag` 拖动带，使无模型等盖层态仍可拖动浮窗。 */
    windowDrag?: boolean;
};

type ContactCoverEmits = {
    /** 第一屏的“接上模型”。 */
    connect: [];
    /** 面板在选一家上返回：回到第一屏。 */
    "leave-connect": [];
    /** 点“重试”，带联系人的键。 */
    retry: [key: string];
    close: [];
    /** 还没选 bot、找不到 bot 时点“全部 bot”。 */
    "show-bots": [];
};
```

## 状态

- 盖层整块的出现与消失：宿主把它包在 `<Transition name="contact-cover-fade">` 里（类写在本组件，落在根上）。只变透明度：出现 `--motion-base` 配 `--ease-layout`，消失 `--motion-fast` 配 `--ease-dialog-leave`；首次挂载不播（不写 `appear`）。
- 盖层还在、换了内容（正在打开 → 打不开或不能用，不能用 → 正在打开）：内容淡出再淡入，用基座的 `nb-ui-switch` 配方（`mode="out-in"`，各 `--motion-fast`）；键是种类加步骤，同一步里换字（不能用的原因变了）不重播，两种“找不到 bot”同一个键。
- 减弱动效下 `nb-ui-switch` 去掉位移、只淡入淡出。

## 隐藏通道理由

`state:inject`：文字经 `useAgentPageText()` 取 agent 插件的翻译。
