# NovelsImportDialogR3

`w00059 t05` 第 3 轮静态稿：`.txt` / `.md` 两步导入核对宽屏 `ModalDialog`（定案 B2），彻底移除条件插拔文档流的 `<Banner>`，改为双常驻固定高状态轨，确保无告警态、编码告警态、超 200 章直发上限态与 `409 toc_conflict` 冲突态之间 **0px 布局位移**。

## 零位移结构

- **顶部常驻 `36px` 编码与解析状态轨**（`role="status"` / `role="alert"`）：
  - 正常态：`UTF-8 · 共识别 N 章（X 字）· 编码正常` + `重新上传`；
  - 编码告警态：原位切 `--status-warning-bg` + `--status-warning` 左侧 3px 内嵌线，显示 `检测到 3 处无法识别的字符（GB18030）` + `仅看乱码` / `重新上传`。
- **固定高度主从双栏**（`min(492px, 56cqh)`）：左栏待导入章节清单（带 `sr-only` Checkbox、重命名与并入上一章按钮、异常筛选），右栏暖纸宋体单章预览（高亮 `U+FFFD` 乱码字符，空章显示说明）。
- **底部常驻 footer 动作与冲突轨**（固定高 `36px` 内容行）：
  - 正常态：目标分卷 `Select` + 初始状态 `SegmentedControl` + 单行截断 `status` + `放弃导入` / `导入 N 章`；
  - 超 200 章直发上限态：禁用「直接发布」，同槽文字切 `--status-warning`；
  - `409 toc_conflict` 态：footer 原位切 `--status-danger-bg` 与左侧 3px 内嵌线，主按钮原地切为 `刷新目录并重试`，保留全部核对改动。

## Props

```ts
interface NovelsImportDialogR3Props {
    encodingWarning?: boolean;
    over200Limit?: boolean;
    tocConflict?: boolean;
    initialSelectedId?: string;
    initialVolume?: string;
}
```
