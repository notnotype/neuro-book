---
标签: [state:inject]
别名: ["故障眉区", "提示卡", "Notice Card"]
---

# AgentNoticeCard

模型用不了（`availability` 为 `profile-unavailable`）或发话后遇到模型故障（`composer.fault`：密钥被拒、额度用完、登录过期）时，内嵌在输入框顶部的故障提示与快速换模型眉区（[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的“输入框与待处理区”）。与下方编辑器融为同一个输入框外框，不弹浮层卡、不挡消息历史、不锁输入框，直白写明哪里用不了，给出一步去处理的动作按钮，并列出宿主推荐的 1 到 2 个当前可用模型供点一下立刻切换后继续发话。

它是 `AgentConversationComposer` 的零件，不从包入口单独导出。别的状态（归档、打开失败、模型能力提示）仍是一行字，不用它。

## 布局

- **内嵌态**（`embedded` 为真）：贴在输入框外框上沿，左右与顶边同输入框同心贴合，底边一条与语调同色系的细分隔线，底色取纸面叠上低浓度状态色（`warning` 橙色、`danger` 红色），不加浮层外阴影与磨砂模糊，不用左边框竖色条。
- **独立态**（`embedded` 为假，如单独展示场景）：四边带细描边与面板圆角（`--radius-panel`），内部版式相同。
- **两行层次**：
  - 第一行：状态色图标、加粗标题（`title`）与淡色简短说明（`message`），文字放不下时自然换行，不截断。
  - 第二行（有动作或推荐可用模型时出现）：左侧是一步去处理的按钮（第一个为主按钮，其余为次要按钮），右侧紧跟“或换用”与至多 2 枚浮纸选片（`.nb-ui-plate`，带服务商或角色图标与模型名）。`390×844` 及 320px 窄栏下自动折行排开，无横向溢出。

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
