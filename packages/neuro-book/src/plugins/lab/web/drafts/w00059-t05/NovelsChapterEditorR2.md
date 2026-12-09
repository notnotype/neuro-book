---
标签: [state:local]
---

# NovelsChapterEditorR2

w00059 t05 第 2 轮静态稿：作品卷章管理与章节在线编辑器（含分叉 A 骨架对照、草稿/发布双轨、异常恢复与版本历史只读预览）。

- `a1-workbench`（候选 A1）：一体化左目录树（280px）+ 右稿面编辑工作台，用于与候选 A2 并排评审。
- `a2-toc`（候选 A2 目录页）：沿用第 1 轮居中版心（960px）+ `Tabs` 呈现「目录与卷章」（未分卷 + 多卷折叠 + 跨卷/排序与 `409 toc_conflict` 刷新提示）。
- `a2-editor`（候选 A2 专注编辑页）：52px 吸顶工具栏（左按需目录抽屉入口、中双轨状态读数、右「版本历史 / 保存草稿 / 发布 / 更多」）+ 740px 居中宋体稿面（含私有 `<comment>` 批注）+ 折叠「作者的话」。
- 异常与弹层态：支持展示二次改稿发布确认 `ModalDialog`（改稿备注 + 默认不勾的「重置本章段落评论」）、`409 draft_conflict` 冲突保留条、`422 malformed_comment_tag` 阻断定位条、版本历史只读宽 `ModalDialog`（C2）与右侧停靠不透明 320px 历史栏（C1）。

## 状态与动效

- 分卷折叠与作者的话折叠沿用 `nb-ui` `Collapsible` 过渡；目录行悬停与工具栏按钮采用 `--motion-fast` + `--ease-layout`，无首次挂载入场动效。
- 顶部状态读数固定在工具栏中区，状态变化不引发工具栏高度抖动。

```ts
type Props = {
    /** 视图形态："a1-workbench" 一体化左树右编 | "a2-toc" 作品目录多页签 | "a2-editor" 独立专注编辑页。默认 "a2-editor"。 */
    mode?: "a1-workbench" | "a2-toc" | "a2-editor";
    /** 编辑器错误或冲突态："none" | "draft-conflict" | "malformed-comment"。默认 "none"。 */
    editorAlert?: "none" | "draft-conflict" | "malformed-comment";
    /** 目录页是否展示 409 toc_conflict 冲突条。默认 false。 */
    tocConflict?: boolean;
    /** 初始打开的弹层/历史面板："none" | "publish" | "history-dialog" | "history-sidepanel"。默认 "none"。 */
    overlay?: "none" | "publish" | "history-dialog" | "history-sidepanel";
};
```
