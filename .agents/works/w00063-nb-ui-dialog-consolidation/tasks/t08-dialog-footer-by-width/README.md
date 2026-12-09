---
schema: nbook.task/v2
taskId: t08-dialog-footer-by-width
status: done
updated: 2026-12-09
---

# 对话框页脚按实际宽度排

## 目标与范围

`ModalDialog`、`FloatingWindow` 给了数字或 `Npx` 宽度时，默认页脚平分整行还是靠右、有没有左侧状态行，按宽度判断，不看档位；宽窗口不用再另传 `size`。

起因：w00039 t54 第 10 轮原型的编辑窗口给了 1080 宽，留着缺省档时两颗按钮各占半行，只好再传 `size="xl"`（记在 w00063 的后续）。开发者 2026-12-09 在评审板 `r11-lib` 选了这一条。

合同：`packages/nb-ui/src/components/feedback/ModalDialog.md` 的“默认页脚”；`FloatingWindow.md` 状态行一句随之改。

## 当前状态

已合入 master。分支 `feat/w00063-t08-dialog-footer-by-width` 三个提交：`dialog-frame.ts` 的 `footerFillsRow` 加宽度参数，给了宽度时不超过 420px（`default` 档的宽）算窄；`DialogSurface` 收 `widthPx`，两个对话框都按 `pxOf(width)` 传；文档两处。`ModalDialog.test.ts` 的状态行那条补两步（缺省档给 1080 有状态行、md 档给 400px 没有），把判断改回只看档位时它失败。nb-ui `feedback` 目录 131 条全过，`vue-tsc` 与 `docs:check` 退出码 0。

产品里给了宽度的六处（新建机器人、首次启动向导、路径选择、作品信息、设置窗口、主题编辑器）：前四处是 `md`、`lg` 档配 440 到 700 的宽度，档位与宽度判断一致，页脚不变；后两处没有页脚。
