---
标签: [state:local, state:inject, env:clipboard, env:timer]
别名: ["写前简报", "Pre-draft Brief"]
---

# ChapterBrief

发给写手的内容（写前简报）：就是写手拿到的整份文字，按它的标题、列表排好，能整份复制。什么时候拼由 [`ChapterBriefCard`](ChapterBriefCard.md) 定，内容怎么来的见 [`plot/brief.md`](../../../../../../../../docs/specs/plot/brief.md)。

## 布局与交互

- **收起态（`mode="bar"` 或 `mode="card"` 收起时）**：彻底移除常驻 Markdown 预览，收作一行极简触发条（标题、字数与扣下/过期/失败轻提示 + 快捷复制图标钮 + 展开箭头），0px 干扰细纲清读。
- **展开态（`mode="drawer"` 面板内抽屉或 `mode="card"` 展开时）**：顶栏含标题、字数/目标字数说明、「复制全文」按钮与关闭钮；正文展示过期/失败提示条与「重新生成 / 再试一次」、要留意的警告列表、完整格式化简报正文与可折叠的「调整细纲与字数」（细纲覆写 `Textarea` 与目标字数 `NumberInput`）；抽屉态底部附同步提示与「重新生成」按钮。

## 数据

```ts
type Props = {
    view: BriefView | null;
    /** 写到了不能给写手的设定、原话没给的那几拍，写的是它们的原话。 */
    withheldBeats?: readonly string[];
    outline: string;
    targetWords: number;
    outdated: boolean;
    busy: boolean;
    failure: CanonFailure | null;
    open: boolean;
    /** "card" 独立使用（默认），"bar" 仅一行触发条，"drawer" 面板内完整抽屉。 */
    mode?: "card" | "bar" | "drawer";
};
type Emits = {
    (event: "update:open", open: boolean): void;
    (event: "update:outline", outline: string): void;
    /** 只在是 1 到 100000 的整数时发。 */
    (event: "update:targetWords", words: number): void;
    (event: "generate"): void;
};
```

## 状态

- 第一次拼的时候画几行空的，拼好了换上；再拼时留着上一份。
- 复制成了或没成，按钮图标与提示换 1.8 秒，外框高度不变。

## 隐藏通道理由

- `state:local`：调整有没有展开、正在打的字数、复制的结果。
- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:clipboard`：写剪贴板要在点击里直接调，绕一圈宿主会丢掉用户手势。
- `env:timer`：复制的结果过一会儿换回来，卸载时清掉。
