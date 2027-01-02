---
标签: [state:local, state:inject]
标题: 多 Bot 快切与 QQ 式双栏独立浮窗展示台
别名: ["高频 Bot 快切展示台", "QQ 双栏浮窗展示台"]
---

# BotMultibotShowcase

完整 IDE 工作台与画布语境下的多 Bot 沟通验收视图：复用真实产品组件（`BotQuickSwitch`、`BotFloatShell`、`AgentMessagesList`、`AgentConversationView`、`BotFaceSwitch`、`WorkbenchPanelHead`、`WorkbenchAuxiliaryHeader`），在同一份共享的多 Bot 会话与草稿状态之上演示：

1. **右栏高频 Bot 小头像快切（`quick-switch`）**：完整稿纸正文旁的 420px 右栏岛，第二层对话头内展示当前 Bot 名牌 + 其余高频搭子 24×24px（6px 圆角）小头像与克制暖橙提示点；支持点小头像一键直切 Bot 并完整保留原聊天草稿，点当前名牌展开完整三层名单浮层，支持切换“单视图 / 双视图两层头”核验第一层工具栏不被 Bot 头像污染，并支持一键弹成独立浮窗实时同步状态。
2. **窄右栏自动收起（`quick-switch-320`）**：同一右栏收窄至 320px（窄于 380px），自动收起其余快切小头像仅留当前名牌与未读点，`+` / `⋯` 零挤压、零换行。
3. **QQ 式双栏独立沟通浮窗 · 宽窗（`qq-float-wide`）**：完整工作台画布上打开的 840×620px 暖纸双栏浮窗，左栏 236px 常驻 `AgentMessagesList`（紧凑搜索框 + 4 位搭子两层信息 + 主副聊天展开与新建副聊天），右主区为完整 `AgentConversationView`，支持一键“停靠回右栏”无缝归位。
4. **QQ 式双栏独立沟通浮窗 · 窄窗（`qq-float-narrow`）**：拉窄至 560×600px（< 640px）自动退回单栏，左上角给出带等待提示点的名单抽屉开关，点开滑出完整三层名单抽屉，支持一键“停靠回右栏”。

5. **长短混排（`rich`、`rich-360`、`rich-wide`、`fault`）**：420、360、920px 三种宽度下同一段对话（表格、代码、出错行）配长模型名，`fault` 再加模型故障纸签：看顶头挤不挤、模型名完不完整、气泡与输入框的层次。“⋯”里的“最大化”在这里把右栏拉到 920px。

## 布局

采用 `fill` 画布模式（默认嵌入高度 `780px`）。停靠场景为左稿纸正文 + 右栏对话岛；浮窗场景为全屏工作台稿纸画布之上居中的暖纸浮窗（`--radius-window: 14px`、`--elevation-dialog`）。

## 数据

```ts
type BotMultibotScene = "quick-switch" | "quick-switch-320" | "rich" | "rich-360" | "rich-wide" | "fault" | "qq-float-wide" | "qq-float-narrow" | "quick-switch-english";

type Props = {
    scene?: BotMultibotScene;
    renderers?: AgentViewRenderers;
    workbench?: BotMultibotWorkbenchParts;
};
```

没有 emits、slots、expose；attrs 落在根节点。

## 隐藏通道理由

- `state:local`：演示用多 Bot 会话、草稿、浮窗开关与展开态，仅用于整屏交互验收。
- `state:inject`：翻译端口（`useAgentPageText`），由 Lab 夹具注入。
