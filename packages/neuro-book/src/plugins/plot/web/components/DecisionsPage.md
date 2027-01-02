---
标签: [state:local, state:inject, env:clipboard, env:timer, env:portal]
别名: ["待定与约束", "Decisions & Constraints"]
---

# DecisionsPage

「待定与约束」完整可写页（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 14 到 15）：按状态筛选与即时搜索全书待定问题、已定约束与已结束项，支持复制编号、新建待定及行内拍板处理。

## 布局与交互

- 页头：单独成页（IDE 模式）画 `reads.PageHead`（标题、世界线与读取位置），正文顶部工具条左侧为单行无底槽筛选栏（`FilterBar`：待定、已定、已结束、全部，每项带线条图标与计数；数量为 0 的分段平时自动隐藏，窄宽放不下时收进末端“更多”且前排不挪位），右侧为即时搜索框与“+ 新建待定”按钮；内嵌在因果景枢纽（`hub: true`）时不画独立页头，改用 `HubBar` 承载即时搜索与“+ 新建待定”主按钮，正文顶部一行放筛选栏与裸“在看”位置选择，下方独立滚动。工具条窄于 580 像素时自动上下分行，`390×844` 下无横向溢出。
- 列表：每项左侧是定宽等宽数字编号列（点击写入剪贴板并短暂切换为对勾），中间为问题标题、到期章（已到期标警告色）、结论/理由/风险/约束与关联条目按钮，右侧为当前状态允许的主次操作按钮（点开锚定 `DecisionPopover`）。
- 新建待定：不挡页面的 `FloatingWindow`，填写待定问题、到期章与候选方案。

## 数据

```ts
type DecisionsPageProps = {
    /** canon 读取服务（页头、位置与外部列表托管）。 */
    reads: CanonReads;
    /** `nbook.plot/author` 读写接口。 */
    client: PlotAuthorClient;
    /** 页面持久状态（位置、当前筛选分段、搜索词），由宿主传入并就地更新。 */
    state: DecisionsPageState;
    /** 打开关联条目的条目页。 */
    open: (id: string) => void;
    /** 内嵌在因果景第六页签里：用 HubBar 承载工具条、不画独立页头，离场按枢纽页签生命周期管理浮窗与读取。 */
    hub?: boolean;
};
```

没有事件、插槽与 expose，根元素支持常规布局类透传。

## 状态

- 列表一次读完全部分段的所有页；切换筛选分段与搜索都在已读到的项里过滤，不重读。
- 有搜索词时工具条显示“命中数 / 本分段总数”；本分段无命中时显示筛选空态与“清除筛选”（其它分段有命中时另给“查看全部”）；在搜索框按 Esc 清空搜索词。
- 未打开作品、首次读取中、读取失败（`ReadFailure` 附重试）与只读阻塞原因各自独立呈现。

## 隐藏通道理由

- `state:local`：新建待定窗口草稿、锚定处理浮层开关与快照、刚复制编号的反馈状态。
- `state:inject`：经 `usePlotText()` 与 `useText()` 取宿主注入的翻译端口。
- `env:clipboard`：点击编号写入系统剪贴板。
- `env:timer`：复制成功的对勾在 1.5 秒后自动复位。
- `env:portal`：“+ 新建待定”经 `FloatingWindow`、行内操作经 `DecisionPopover`（`Popover`）传送至 `document.body`。
