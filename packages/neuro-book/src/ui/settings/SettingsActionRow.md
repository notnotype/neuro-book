---
标签: []
别名: ["设置动作行", "Settings Action Row"]
---

# SettingsActionRow

设置页里一个“动作”的一行：左边标题与说明，右边一个按钮（“测试代理”“现在更新”），行下是这个动作的状态（进行中、结果、失败的原因）。它不管配置项的规则，没有已修改、恢复默认与层：插槽里放什么、写到哪里都由调用方定。除了按钮，插槽也可以放一个显示某个设置的值的控件，用在值不适合 `SettingsRow` 的规则的地方：反馈页的“把 Agent 遇到的问题发给开发者”放一个两选一的分段控件，值有三态（没问过、自动发送、不发送），没问过时两项都不选，选了以后也不能“恢复”成没问过，所以不用带恢复默认的 `SettingsRow`；写入与失败提示由调用方负责。版式与 [`SettingsRow`](SettingsRow.md) 一致，和配置项的行排在同一组里时控件右缘对齐。网络页（`plugins/network/web/components/NetworkPage.vue`）的两个动作与反馈页（`plugins/feedback/web/components/SurveySettingsPage.vue`）的发送设置行用它。

## 布局

同 `SettingsRow` 的缺省排法：可换行的弹性布局，标题与说明在左（最小宽 200px），动作靠右；放不下时动作换到标题下面，仍靠右。动作右边留 24px 一格（`SettingsRow` 放“恢复默认”的那一格），各行右缘对齐。标题 20px、说明 18px 的整数行高同 `SettingsRow`；说明给空串时也留着这一行的高度（说明要等异步取到时先给空串，取到后行不变高）。

窄排法（`stackNarrow`）：最近的 inline-size 容器（设置窗口的内容区，或自己声明了容器的页面）窄于 600px 时，动作另起一行、从标题的左缘排起、占满这一行，不留最右一格；动作自己的宽度由调用方定（下拉这类要整行宽的给 `width: 100%`，按钮保持自己的宽）。同 Profile 页窄宽下的行，用在和这种页面并排、需要同样画法的地方（“Bot”页的主对话一组）；只有动作行、没有配置项行的一组才用，和 `SettingsRow` 排在一组里时不用（那时各行要对齐最右一格）。

状态在整行下面另起一行，小字号、任意处折行；有状态时这一行按高度展开（`--motion-move`、`--ease-layout`），没有时收起，换内容时淡入淡出（`--motion-fast`）；色调由 `tone` 定：`info` 信息色、`success` 成功色、`danger` 危险色、`muted` 淡色，各带一个图标（`info` 与 `muted` 是圆圈 i，`success` 是勾，`danger` 是感叹号）。没有状态时这一行不占高度。

## 交互

- 动作由调用方放进插槽（通常是 nb-ui 的 `Button`），点击、停用、进行中的文字都由调用方管。
- 状态区常驻（`role="status"`，`aria-live="polite"`）：内容变了读屏会播；没有状态时它是空的，不显示。不要把动作按钮放进状态区。

文字选择：标题、说明与状态可选（可复制去搜，同 `SettingsRow`）。

## 数据

```ts
type Props = {
    /** 标题（已翻好的文字）。必填。 */
    title: string;
    /** 说明；缺省没有。 */
    description?: string | null;
    /** 行下状态的文字；空串或 null 时没有状态。缺省 null。 */
    status?: string | null;
    /** 状态的色调；缺省 "info"。 */
    tone?: "info" | "success" | "danger" | "muted";
    /** 窄排法，见“布局”；缺省 false。 */
    stackNarrow?: boolean;
};

type Slots = {
    /**
     * 动作。`describedby` 是标题、说明与状态区的 id，接进按钮的 `aria-describedby`：按钮的名字仍是它自己的文字（“测试”“取消”），
     * 不用 `<label for>`（它会盖掉按钮的文字，进行中换成“取消”时读屏仍念标题）。
     */
    default(props: {describedby: string}): unknown;
};
```

没有 emits 与 expose；attrs 落在根上。根带 `data-settings-action-row`；状态区带 `data-settings-action-status`，有状态时另带 `data-tone`。

## 状态

- 空闲：没有状态。
- 有状态：行下一行，见“布局”。
- 加载、空数据、停用：没有，由调用方的按钮表达。

## 不支持

- 配置项的规则（已修改、恢复默认、本作品沿用）：那是 `SettingsRow`。（`SettingsRow` 目前没有关闭“恢复默认”的开关，需要的页面先用本组件；补上开关是另一件事。）
- 多个动作：一行一个；要并排两个按钮时放进同一个插槽。

## 隐藏通道理由

无。
