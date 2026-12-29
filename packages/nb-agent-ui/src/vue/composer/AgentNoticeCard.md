---
标签: []
别名: ["故障轻浮纸签", "故障提示卡", "Notice Card"]
---

# AgentNoticeCard

模型用不了（`availability` 为 `profile-unavailable`）或发话后遇到模型故障（`composer.fault`：密钥被拒、额度用完、登录过期）时，独立悬停在输入框外框正上方的极简单层轻浮暖纸签（[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的“输入框与待处理区”）。不焊进输入框内部切开边框、不遮挡消息历史、不锁死输入框，直白写明原因并给出一步去处理或解除的动作按钮；切换可用模型由下方 `10px` 处点亮原位语义状态点的模型选择器直接承接，纸签内不再堆叠冗余模型芯片行。

外观来自 [`AgentSlipCard`](AgentSlipCard.md)，与换模型的浮签共用。它是 `AgentConversationComposer` 的零件，不从包入口单独导出。别的状态（归档、打开失败、模型能力提示）仍是一行字，不用它。

## 布局

- **独立呼吸轻浮暖纸签**：位于输入框外框上方（宽屏留 `10px`、窄屏留 `8px` 干净呼吸间隙），采用 `12px` 面板圆角（`--radius-panel`）、微暖抬起纸底（`--surface-elevated`）、`1px` 柔和细边框与轻盈贴面柔影，不用左边框竖色条。
- **极简单层响应式结构**（外壳声明 `container-type: inline-size`）：
  - **宽屏**（`> 520px`）：单行紧凑卡片，左侧是 `32×32`（`8px` 圆角 `--radius-control`）淡色语义图标底徽章、加粗标题（`title`，中文前引号做 `-0.4em` 光学悬垂对齐）与一句简明提示（`message`）；右侧水平排开主动作按钮（`is-primary`）与描边次动作按钮（`is-secondary`，如“已恢复，继续”），按钮统一 `28px` 高与 `6px` 小按钮圆角（`--radius-button-sm`）。
  - **窄屏**（`<= 520px`，含 `380px` / `320px` 侧栏）：自然折成紧凑两行（上行图标徽章 + 文案，下行缩进 `42px` 与标题左缘对齐的操作按钮），零横向溢出。

## 交互

- 点动作按钮发出 `act`，携带动作 id；输入框转成 `availability.act`。
- 出现与更新时不抢焦点；根元素标 `role="alert"`，读屏即时播报且允许选中复制错误文字。

## 数据

```ts
import type {ComposerModelFaultView} from "@notnotype/nb-agent-ui";

type AgentNoticeCardProps = {
    /** 故障纸签数据（兼容 `AvailabilityView`）：`tone` 缺省 `"warning"`，`icon` 缺省提示图标。 */
    notice: ComposerModelFaultView;
};

type AgentNoticeCardEmits = {
    (e: "act", action: string): void;
};
```

没有插槽、没有 expose；attrs 落在根元素上。根元素带 `data-composer-availability`、`data-notice-card`、`data-fault-tone`，动作按钮带 `data-availability-action`。

## 状态

- **警告与出错两档语调**：`tone` 为 `"warning"`（缺省，如角色未选模型、未填密钥、模型已停用、额度用完）图标徽章用 `--status-warning`；`"danger"`（如密钥被拒、登录过期、服务商被删）用 `--status-danger`。
- **动效过渡**：在输入框上方随外层 `nb-ui-expand` 展开与收起（`grid-template-rows` 消费 `--motion-move`、`opacity` 消费 `--motion-fast`、缓动消费 `--ease-layout`），恢复或解除时下方输入框外框自身 `0px` 跳动。

## 不支持

不自行判断故障类型：标题、说明、语调与动作均由宿主算好传入。不渲染备选模型芯片底行：切换可用模型由下方输入框工具栏的模型选择器原位承接。
