---
标签: [state:external, state:inject, env:portal]
别名: ["版本历史", "历史版本", "Version history"]
---

# VersionWindow

一份作品文件的版本历史（[`workspace.history`](../../../../../../../docs/specs/workspace/history.md) 输出 17–21）：挑一版，与现在的正文对照或通读，需要时恢复到它。状态与读写在 [`versions.ts`](../versions.ts) 的会话里，窗口只显示与发动作；宿主是工作台页的浮层 `nbook.history.versions`。

## 布局

nb-ui `FloatingWindow`（宽 880，高 680，`flush`），不挡页面。左栏 248px 按天列版本：时刻、来源、字数，现在的那一版在来源后写“现在”，至多一版；右栏顶上是所选版本与“与现在对照 / 只看这一版”，下面是 [`VersionText`](VersionText.md)。页脚左边是图例或状态，右边是“恢复到这一版”。

正文区窄于 620px 时一次只显示一边：点一版进正文，左上角返回。

## 交互

- 打开时停在上一版：现在的那一版对照出来是空的。
- 列表是一个 Tab 停靠点，上下键换一版并带走焦点；换一版后正文从头看起。
- 选中的就是现在的内容时，“恢复到这一版”不可用，悬停写原因。
- 恢复不弹确认：恢复前的样子会留在列表最上面，随时能恢复回来。
- 失败写在页脚的状态行，列表与所选版本不变，可以再按一次。

```ts
interface Props {
    /** `createVersionsSession(api)` 的返回值。 */
    session: VersionsSession;
}
```

## 状态来源

- `state:external`：全部业务状态来自 `session`；组件里只有看法（对照或通读）与窄窗口里显示哪一边。
- `env:portal`：窗口挂在 `body` 上。
