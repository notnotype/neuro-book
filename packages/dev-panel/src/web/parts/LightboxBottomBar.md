---
标签: [state:local]
---

# LightboxBottomBar

放大看图（`ArtifactLightbox`）底部的悬浮操作区（t29 第 2 批）：在同一视口下完成整屏看图后的快捷作答与 Agent 标注逐条定位，无需先关闭大图再找原题。所有改动直接经宿主写入同一份答复草稿，实时同步回评审板页面与右下核对单。

## 布局

- 绝对定位于放大画布底边居中（`bottom: 14px`，左右安全距 `12px`），采用半透明光学毛玻璃胶囊底色与柔和投影，不压暗画面。
- 包含两块按需出现的并排胶囊（宽度不足时折行居中）：
  1. **关联题目快捷作答条**（`question !== null` 时显示）：左侧显示无重复编号的题目标题（单行截断，桌面封顶 `176px`），右侧平铺当前题目的快捷选项（单选/多选自动附带“按我说的来”，确认题提供“同意 / 不同意”，文字题提供 1–4 行自动长高输入框）。选中“按我说的来”在主行正上方展开自由输入卡（宽至 `min(640px, 100%)`）：输入框打开即给 4 行（`72px`），随内容按 `18px` 整行高自动长高至可用高度约四成后框内滚动，支持右下角竖向拖高并按题记住手动高度不被自动长高覆盖；长高与拖高均经 `height-change` 通知宿主让出图片可用高度，绝不移动选项按钮位置。多选题浮卡右上角附可见的“不选这项”小按钮。
  2. **Agent 标注步进条**（`marks.length > 0` 且为单图模式时显示）：`<` 上一处、定宽标注摘要按钮（色标编号 + 短标签 + `当前/总数`）、`>` 下一处；固定摘要槽宽确保切换不同长短标题时外框不左右抖动。
- `390×844` 窄屏下：胶囊宽度限制在视口内，选项行支持水平滚动而不产生页面横向溢出，题目标题隐藏或缩短以优先保证选项可点。

## 交互

- 点单选/确认按钮立即发出 `pick-option`；点多选按钮在数组中切换该值后发出 `pick-option`。
- 点单选/多选题末尾的“按我说的来”（无障碍名“其他，按我说的来”）选中该值并在主行正上方展开并聚焦自由输入 `<textarea>`；多选题里按 `Enter` 收起输入框后再次点击“按我说的来”会重新展开输入框继续写，要取消勾选可直接点输入框顶栏的“不选这项”（或在输入框已展开时再点选项钮）——取消时会同步清空该题说明文字不留隐形残留，若清空前写过字则短暂展示轻量“已取消‘按我说的来’并清空文字”+“撤回”条（沿用本条现有还原条交互），点“撤回”可恢复勾选与原文字。输入文字、粘贴多行、换行（`Shift+Enter`）与中文输入法组字（`compositionstart`/`compositionupdate`/`compositionend`）均实时同步高度，右下角手动拖高后记住高度；非组字态按 `Enter` 收起并失焦，不关闭放大图；多行草稿里的 `\n` 原样保留。
- 在文字题与“按我说的来”输入框中直接按 `Ctrl+V` 粘贴截图时，立即在光标处插入 `[图 N]` 占位符、发出 `attach` 并在输入框下方呈现带 `图 N` 徽标的 `AttachmentStrip`（可点 `×` 同步移除）。
- 若已答题在放大底栏改答清空触发校验错误（`problem` 非空），条上方浮出轻量提示与“还原”按钮（发出 `cancel-edit`），无需关图即可恢复原答案。
- 通过 `expose` 提供的 `isEditorActive()` / `dismissEditor()` 与 `ArtifactLightbox` 协作：正在底栏打字或展开自由输入框时，点图或按 `Esc` 先收起并失焦输入，再点或再按一次才关闭放大预览。
- 点步进条 `<` / `>` 发出 `step-mark` 在当前图上的 Agent 标注间切换聚焦；点中间标注摘要发出 `open-mark` 弹出该处标注的回复框。
- 点底栏内部任何区域都阻止冒泡到放大舞台，避免误触发“点一下关图”。

## 数据

```ts
type Props = {
    /** 当前图关联的活动题目（无关联题或不在活动题表时为 null）；必填 */
    question: QuestionState | null;
    /** 关联题在活动题表中的 1 基序号（用于无编号标题前缀）；必填 */
    questionIndex: number;
    /** 当前答复草稿（受控只读，用于展示当前选中值与说明）；必填 */
    draft: AnswerDraft | null;
    /** 表单只读原因，非空时禁用快捷作答控件；必填 */
    disabledReason: string | null;
    /** 当前题目的草稿校验错误（如改答清空多选/文字题）；可选 */
    problem?: string | null;
    /** 当前题是否处于已答题改答中（决定错误条是否显示“还原”按钮）；可选 */
    canCancelEdit?: boolean;
    /** 正在上传或上传失败的图片任务列表；可选 */
    uploads?: readonly UploadJob[];
    /** 当前单图可见的 Agent 标注列表（非单图模式或隐藏标注时传空数组）；必填 */
    marks: readonly LightboxMark[];
    /** 当前聚焦的 Agent 标注索引（受控）；必填 */
    activeMarkIndex: number;
};

type Emits = {
    "pick-option": [questionId: string, value: unknown];
    "update-comment": [questionId: string, text: string];
    "cancel-edit": [questionId: string];
    attach: [questionId: string, files: File[], plannedSeqs?: Array<number | null>];
    "remove-attachment": [key: string];
    "dismiss-upload": [key: string];
    "step-mark": [delta: -1 | 1];
    "open-mark": [mark: LightboxMark];
    /** 底部悬浮区实际占用的画布底边预留高度（px，含距底边与与图间距），随多行输入长高/回缩实时上报 */
    "height-change": [reservedPx: number];
};
```

- slots：无。
- expose：`isEditorActive(): boolean`、`dismissEditor(): boolean`（供 `ArtifactLightbox` 在点图或按 `Esc` 时先收起输入再关图）。
- attrs：不透传额外属性。

## 状态

- **默认**：每个选项按钮定高 `28px`、统一 `1px` 描边与 `500` 字重；选中态仅切换背景与描边色，不插入增宽符号，确保点击前后宽高与位置 0px 变化（过渡使用 `background-color`、`color`、`border-color` 与 `--motion-fast`、`--ease-layout`）。
- **已答题**：直接展示已有答案；点击任意选项后由宿主切入改答草稿，保持原回答不丢。
- **只读/禁用**：选项按钮与输入框均置 `disabled`，可继续查看已选结果与使用标注步进条浏览。
- **空数据**：`question === null` 且 `marks.length === 0` 时不渲染任何 DOM。
- 减弱透明与高对比度下自动关闭毛玻璃模糊改用实底面板色。

## 不支持

- 不负责提交答复、不负责图上拖拽框选标注与标注回复输入（回复输入框由 `ArtifactLightbox` 承载）。
- 不注册独立的浏览器返回栈层：自由输入框随“按我说的来”选中态呈现，按返回键或点图一次退出放大预览。
