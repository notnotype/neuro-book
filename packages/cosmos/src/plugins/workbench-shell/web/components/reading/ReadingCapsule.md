---
标签: [state:inject]
---

# ReadingCapsule

精读弹层底部悬浮的磨砂胶囊条：多看、少看、推 QQ、摘录、研究 Bot 追问。目录收起的窄屏（960px 以下）进度也显示在这里。

## 数据

```ts
interface Props {
    progress: number;
    canRate: boolean;
    /** 词卡页没有可推送、可摘录的内容。 */
    canShare: boolean;
    researchOpen: boolean;
    /** 推送请求还没回来。 */
    pushing: boolean;
    /** 有多个推送目标、等用户选时给出；null 时目标菜单不开。 */
    pushTargets: ReadonlyArray<PushTargetChoice> | null;
}
type Emits = {
    more: [];
    less: [];
    push: [];
    pushTo: [ruleId: string];
    pushCancel: [];
    excerpt: [];
    research: [];
};
```

「推 QQ」按钮同时是目标菜单（`DropdownMenu`，受控）的触发器：点它发 `push`；上层发现要选目标时给 `pushTargets`，菜单在按钮上方打开，选中一项发 `pushTo`，收起发 `pushCancel`。向下键不发 `push`。推送中按钮换成转圈图标、带 `aria-busy`，不禁用。

根元素带 `data-cosmos-capsule`。摘录按钮按下时不清掉正文里的选区。

## 隐藏通道理由

`state:inject`：读翻译端口。
