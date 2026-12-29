---
标签: [state:inject]
别名: ["故障眉区", "提示卡", "Notice Card"]
---

# AgentNoticeCard

模型用不了（`availability` 为 `profile-unavailable`）或发话后遇到模型故障（`composer.fault`：密钥被拒、额度用完、登录过期）时，内嵌在输入框顶部的故障提示与快速换模型眉区（[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的“输入框与待处理区”）。与下方编辑器融为同一个输入框外框，不弹浮层卡、不挡消息历史、不锁输入框，直白写明哪里用不了，给出一步去处理的动作按钮，并列出宿主推荐的 1 到 2 个当前可用模型供点一下立刻切换后继续发话。

它是 `AgentConversationComposer` 的零件，不从包入口单独导出。别的状态（归档、打开失败、模型能力提示）仍是一行字，不用它。

## 布局

- **内嵌态**（`embedded` 为真）：贴在输入框外框上沿，左右与顶边同输入框同心贴合（`calc(var(--radius-panel) - var(--border-w))`），底边一条与语调同色系的极细分隔线，底色取纸面微染低浓度状态色（`warning` 橙色、`danger` 红色），不加浮层外阴影与磨砂模糊，不用左边框竖色条。
- **独立态**（`embedded` 为假，如单独展示场景）：四边带细描边与面板圆角（`--radius-panel`），内部版式相同。
- **按容器宽度的紧凑响应式层次**（根元素声明 `container-type: inline-size`）：
  - **宽屏**（`≥ 700px`，如 780px 标准对话列）：单条紧凑横条，左侧是 14px 状态图标（中线对齐首行标题）与主副两行精炼说明（`title`、`message`），右侧垂直居中排开一步修复动作与推荐换用模型组，右侧不留大片空白。
  - **中等宽度**（`480px–699px`）：首行左文案、右对齐一步修复动作；有推荐换用模型时次行缩进排开“或换用”与模型选片。
  - **窄屏**（`< 480px`，含 `390×844` 与 `320px` 侧栏）：文案在上，修复动作组与“或换用 + 模型选片”成组自然折行在下，换用前缀与模型选片成组同折不悬空，零横向溢出。
- **统一克制的纸墨控件层次**：眉区内全部动作按钮与推荐模型换用片统一 `26px` 紧凑高度与小按钮圆角（`--radius-button-sm`），不使用胶囊圆角或刺眼深色实心块：主修复动作采用微染描边强调面（`is-primary`），次要解除动作采用无描边极轻底幽灵钮（`is-secondary`），推荐模型换用片采用 `1px` 细边暖纸片并带服务商或角色图标与模型名。

## 交互

- 点动作按钮发出 `act`，携带动作 id；输入框转成 `availability.act`。
- 点推荐模型选片发出 `select-model`，携带 `modelKey`；输入框转成 `model.set`，宿主切换模型后眉区收起、发送立即可用。
- 出现与更新时不抢焦点；根元素标 `role="alert"`，读屏即时播报且允许选中复制错误文字。

## 数据

```ts
import type {ComposerModelFaultView} from "@notnotype/nb-agent-ui";

type AgentNoticeCardProps = {
    /** 故障眉区数据（兼容 `AvailabilityView`）：`tone` 缺省 `"warning"`，`icon` 缺省提示图标。 */
    notice: ComposerModelFaultView;
    /** 内嵌在输入框外框顶部时为 true；默认 false。 */
    embedded?: boolean;
};

type AgentNoticeCardEmits = {
    (e: "act", action: string): void;
    (e: "select-model", modelKey: string): void;
};
```

没有插槽、没有 expose；attrs 落在根元素上。根元素带 `data-composer-availability`、`data-notice-card`、`data-fault-tone`，动作按钮带 `data-availability-action`，推荐模型选片带 `data-fault-alternative`。

## 状态

- **警告与出错两档语调**：`tone` 为 `"warning"`（缺省，如角色未选模型、未填密钥、模型已停用、额度用完）用 `--status-warning`；`"danger"`（如密钥被拒、登录过期、服务商被删）用 `--status-danger`。
- **动效过渡**：在输入框内随外层 `nb-ui-expand` 展开与收起（`grid-template-rows` 消费 `--motion-move`、`opacity` 消费 `--motion-fast`、缓动消费 `--ease-layout`）；推荐模型选片的悬停描边、文字色与按压缩放消费 `--motion-fast` 与 `--ease-layout`，`prefers-reduced-motion: reduce` 下关闭缩放与位移动效。

## 不支持

不自行判断故障类型与推荐哪些模型：标题、说明、语调、动作与可用备选模型均由宿主算好传入。不提供手动关闭按钮：问题解决或换用可用模型后自然收起。

## 隐藏通道理由

- `state:inject`：经 `useAgentText` 读取界面文案目录，经 `AgentIcon` 读取宿主注入的服务商图标解析端口。
