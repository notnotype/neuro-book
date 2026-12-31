---
标签: [state:local, state:inject, env:global]
---

# MarkdownAiLost

没定的改稿盖着的那段原文在别处改过（分屏的另一栏、磁盘、撤销），稿子放不回去时，浮在稿纸底缘的一条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 10）：说明为什么没了，“复制改稿”把作者看着的那一版全文（去掉星号，一段一行）放进剪贴板；一个字都还没写出来时换成“复制要求”。复制好以后按钮写“已复制”，这一条留着，由作者按关闭（发 `close`）；没能复制时写明，能再按。

与撤回条（`MarkdownAiUndo`）同一个位置、同一种样子，两条不会同时在。不自己消失：这是那版稿最后一次能拿回来的机会。按下按钮不夺焦点。

`state:local`：复制好了没有。`state:inject`：翻译端口。`env:global`：剪贴板。
