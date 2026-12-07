---
schema: nbook.task/v2
taskId: t29-code-block-copy
status: done
updated: 2026-12-07
---

# 展示器的代码块加复制按钮

## 目标与范围

开发者 2026-12-07 提出“markdown 的代码块加上复制按钮”。Markdown 展示器（Agent 回复等只读显示）里每个代码块右上角有复制按钮，复制整块原文。编辑器里不加（可编辑，选中即可复制）。

合同：[`ui/markdown-display`](../../../../../docs/specs/ui/markdown-display.md) 输出 10（新增）；“不承诺”里的“复制按钮”改为“整条回复的复制按钮”；输出 2 的结构对照不计展示器自带的按钮与外框。

执行位置：`.worktree/w00025-t29-code-block-copy`，分支 `feat/w00025-t29-code-block-copy`。

## 当前状态

实现提交 `5e1f34b3c`：

- `display/static-views.ts` 加 `codeBlock` 静态视图：`pre`、`code` 照 schema 的 `renderHTML` 生成，外面包一层 `.nb-markdown-display__code`，里面放 nb-ui 的 `CopyButton`（只有图标），复制 `node.textContent`。按钮不放进 `pre`，免得随横向滚动走掉。
- `display/markdown.css`：按钮压在右上角、带底色；能悬停的设备上指针离开、没有焦点、没有回执时透明，用 `--motion-reveal-*`；不能悬停时一直显示。
- `MarkdownDisplay.md` 补布局、交互与 `env:clipboard` 标签；Lab 场景 `MarkdownDisplay` 加 `code-blocks`。

验证：

- `nb-markdown` 的 `display/MarkdownDisplay.dom.test.ts` 新增一例（两个代码块含列表里的、按钮不在 `pre` 里、复制全文、流式改内容后复制新全文）；变异检查：复制改成只复制第一行，用例失败，恢复后通过。
- 定向运行：`nb-markdown` 的 `src/display`、`src/host/text.dom.test.ts`（16 例），`neuro-book` 的 `MarkdownDisplay.dom.test.ts`、`MarkdownHosted.dom.test.ts`（12 例），全过；`nb-markdown` typecheck 通过；`governance:check --since master` 无失败、无新警告；`docs:check` 对本 Spec 无报告。
- `test:affected --since master` 因改了 Lab 场景登记文件选中了整个 `neuro-book` 包，负载 38 下跑满 20 分钟被截停，截停前失败的 `files/workspace-files`、`models/models` 是超时，与本改动无关，没有重跑。
- Lab 截图（本机 Chrome，phone 与 free × 亮暗，点了第一块的按钮）：第一块显示“已复制”的对勾，第二块按钮隐藏；测量报告没有越界、裁切与小目标。截图在本地 `.local/agent/works/w00025-editor/tasks/t29-code-block-copy/shots/`。
- 没跑 `lab-scenes` e2e（要构建三份产物）：新场景的版面测量由上面的截图报告代替。

## 收尾

已合入 master（`42719e5b2`），worktree 与分支已删。
