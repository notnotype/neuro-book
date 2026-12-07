---
标签: [state:local]
---

# NovelsImportWizardR2

w00059 t05 第 2 轮静态稿：`.txt` / `.md` 两步导入向导与分叉 B 容器形态对照。

- `step1-upload`：步骤 1 单一智能拖拽区（免选单本/多文件模式），常驻规格约束（≤ 15 MB · ≤ 500 文件 · ≤ 2,000 章）。
- `step1-parsing`：步骤 1 解析进行中态（`Progress` 确定进度条 + 可取消按钮）。
- `b1-page`（候选 B1 推荐）：独立主从双栏子页——顶部条件编码告警 `Banner`（GB18030 `U+FFFD`）、左栏待导入清单（含 `前言`/`空章`/`含批注`/`乱码` 徽标、勾选剔除留位划线、原地改名、并入上一章与一步撤销、仅看异常筛选）、右栏按需宋体全文预览（文内 `U+FFFD` 高亮）、底部 64px 固定落盘条（目标分卷 `Select` + 初始状态 `SegmentedControl` + 零位移状态槽）。
- `b2-dialog`（候选 B2 备选）：宽屏 `Dialog size="xl"` 承接同份导入样本，与 B1 并排对照视口纵深与底栏密度。
- `over-200-limit`：已选 248 章超过单次直接发布上限 200 章时自动禁用「直接发布」并原位说明原因。
- `toc-conflict`：落盘遇 `409 toc_conflict` 时保留所有改名/合并/剔除结果并原位提示刷新目录重试。

## 状态与动效

- 清单行选中与悬停采用 `--motion-fast` + `--ease-layout`；解析进度沿用 `Progress` 内置 `--motion-move` 过渡。
- 取消勾选剔除时留位降透明加删除线，不从列表移除导致跳动；底栏状态槽固定占位零位移。

```ts
type Props = {
    /** 当前步骤或容器候选："step1-upload" | "step1-parsing" | "b1-page" | "b2-dialog"。默认 "b1-page"。 */
    stage?: "step1-upload" | "step1-parsing" | "b1-page" | "b2-dialog";
    /** 是否展示 GB18030 U+FFFD 编码告警 Banner。默认 true。 */
    encodingWarning?: boolean;
    /** 是否演示超过 200 章禁止直接发布（248 章样本）。默认 false。 */
    over200Limit?: boolean;
    /** 是否演示 409 toc_conflict 落盘冲突横幅。默认 false。 */
    tocConflict?: boolean;
};
```
