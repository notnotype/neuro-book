---
标签: ["state:local"]
---

# AnswerForm

产物页侧栏的答复表单（t10 起，t15 阶段 4 第 1 批改成分段）。分组用 `host/answers.ts` 的 `groupQuestions`（与 `QuestionPanel` 同一份）：

- **标注**（t27）：列在表单顶部（`AnnotationList`），包含用户在画布框选的标注与对 Agent 标注的回复；点击定位到页面、支持行内编辑与删除；元素不在页面里时仍保留并写明“原来的位置没了”。0 题产物隐藏“待答 0”，只有标注没有答案也能直接提交。
- **待答**：这一版里能答、还没答的题，每题一个控件（零件 `QuestionControl`），必答在前；标题写“待答 N”，有必答题时另数“必答 M”（题缺省选答，只有标了必答的才带徽标；能只答一部分就提交）；这一版新加的题标“新”；旧答复作废要重答的，题下写明原因；
- **已答**：这一版里能答、已经答了的题，只读显示答案、针对哪一版、什么时候答的与说明；点“改答”才变成控件，“取消改答”回到已答的那份、这道题不再交；
- **之前几版的题**（页面上已没有）不进表单：服务端不再收它们的答复（`question_earlier`），宿主经 `readonly` 插槽放只读的 `QuestionPanel`。

旁边的评审板页面里有答题控件时（t23，宿主传 `revealable`），页面上有元素的题（页面标记登记、属于这一版页面的）标题后有“在页面里看”的小按钮，点了发 `reveal`，宿主让页面滚到那道题；页面里填的取值由宿主写进同一份草稿，这道题标“页面里填的”，在侧栏里再改就去掉标记。

每题可以加说明，整份答复可以写备注；每道题与备注都能附图（事项 #86，见下面“图片”）；单选与多选默认提供「其他」自由输入（直接写入该题说明）。填写都在受控的 `draft` 里：零件自己不留状态，宿主（产物页）把它存在这台浏览器里，离开页面、刷新、面板重启后回来还在（t21）。只交改过或新填的题与写了说明的题；清空了的题回到“没答”、不交（任意待答题已填或写了说明时提供“清除 / 跳过”一键清空，未填的非必答题提示“选答，留空即跳过”）。非必答题完全可以不答直接提交：只留备注、只写说明、只答部分题，或在全为选答题时一键“跳过全部并提交”都放行（t26）。取值按核心的 `validateAnswerValue` 与控制字符规则当场校验（同一份规则，不复制）。零件不发请求，按“提交”只发 `submit`。

## 图片

每道题（待答的，与点了“改答”的已答题）整块是一个 `ImageDropArea`：焦点在这道题的任何控件上时粘贴截图、把图片拖到这道题上、或点这道题的“附图片”，图就附在这道题上，并立刻在输入框光标处插入 `[图 N]` 占位符且给缩略图叠上 `图 N` 徽标；备注那一块同样，附在备注上的图属于整份答复。零件发 `attach`（题号或 null、文件与预分配序号），上传由宿主做（`host/answer-uploads.ts`）：还在传与传失败的经 `uploads` 传回来，传好的在草稿的 `attachments` 里。每块下面一条 `AttachmentStrip`：按序号升序排列，去掉草稿里的图同步移除对应的 `[图 N]`，去掉在传或失败的发 `dismissUpload`。

- 只附了图的待答题也算这次会交的题（`chosenQuestions`），图要挂在一道交了的题上；附在不交的题上的图（题撤回了、取消了改答、“清除 / 跳过”）不带，清除与取消改答时一起从草稿里去掉。
- 有图还在传时提交按钮停用，按钮旁写“图片还在上传”；只有附在备注上的图时按钮写“仅提交图片”；状态行数着这次会带的图（“N 张图”）。
- 已答的题下面画答案那份答复里附在这道题上的图（只读，地址拼在 `attachmentBase` 后面）。没在改答的已答题不整块停用（产物关了也点得开图），“改答”按钮在提交中单独停用。

## 布局

纵向一列：待答、已答、`readonly` 插槽、备注，最后是**贴底的提交栏**（`position: sticky; bottom: 0`，面层底色，上边一条分隔线）：`result` 插槽（提交的结果与这份答复的通知；限高 40vh、自己滚）、提交按钮与“已改 N 题 · 还有 M 道必答没答”。题多时人在下面填，按钮与结果都看得到。提交栏用负外边距抵掉父级左右 1rem 的内边距，铺满侧栏的宽；父级的内边距不是 1rem 时要跟着改。父级（滚动容器）不要留下内边距：sticky 按滚动容器的内边距框停，留了下内边距，提交栏会离底边一截，后面的内容从缝里露出来。

## 数据

```ts
interface AnswerFormProps {
    /** 最新一版的题与状态（`/api/artifact` 的 `questions`）；必填 */
    questions: QuestionState[];
    /** 最新一版的版本号：标“新”用；必填 */
    latestVersion: number;
    /** 提交中：控件与按钮禁用；必填 */
    pending: boolean;
    /** 提交超过 2 秒还没回来时显示的话（“正在保存…”或“在等别的写入完成…”），否则是空串；必填 */
    slowText: string;
    /** 不能答的原因（主工作区不能写、来自分支、产物已关闭、看的不是最新一版）；有值时表单只读、不给“改答”并显示原因；必填，可为 null */
    disabledReason: string | null;
    /** 服务端按题号退回的错误；必填 */
    errors: Record<string, string>;
    /** 还没交的填写（`v-model:draft`，受控）；必填。宿主给空的就是没填过，提交成功后由宿主换回空的 */
    draft: AnswerDraft;
    /** 旁边的评审板页面里有答题控件（t23）：页面上有元素的题给“在页面里看”；可选，默认 false */
    revealable?: boolean;
    /** 页面上已找不到目标元素的标注 id 集合（t27）；可选 */
    missingAnnotationIds?: ReadonlySet<string>;
    /** 当前产物支持在页面上加标注并随答复提交（含 0 题评审板）；可选，默认 false */
    annotatable?: boolean;
    /** 还在上传与上传失败的图（`host/answer-uploads.ts` 的 `UploadJob`：key、questionId、name、state、preview、error）；可选，默认空 */
    uploads?: UploadJob[];
    /** 取已提交图片的地址前缀（`ArtifactPageData.attachmentBase`）：已答的题下面画答复里的图；可选，没有时不画 */
    attachmentBase?: string | null;
}
/** `host/answers.ts`：取值、哪些题改过、各题的说明与说明框是否展开、哪些已答的题点了“改答”、整份的备注 */
interface AnswerDraft {
    values: Record<string, unknown>;
    touched: Record<string, boolean>;
    comments: Record<string, string>;
    commenting: Record<string, boolean>;
    editing: Record<string, boolean>;
    note: string;
    /** 取值是在评审板页面里填的题（t23）：标“页面里填的”；侧栏里改了就去掉 */
    fromPage: Record<string, boolean>;
    /** 传好的图（`DraftAttachment`：uploadId、questionId、name、mime、size、width、height、格子的 key），按贴的先后 */
    attachments: DraftAttachment[];
    /** 页内结构化标注草稿（t27） */
    annotations: AnswerAnnotation[];
}
interface AnswerFormEmits {
    /** 按下提交；`values` 只含改过或新填的题；`attachments` 是这次带的图；`annotations` 是当前草稿里的标注列表 */
    (event: "submit", answer: {values: Record<string, unknown>; comments: Record<string, string>; note: string | null; attachments: Array<{uploadId: string; questionId: string | null}>; annotations: AnswerAnnotation[]}): void;
    /** 在一道题（题号）或备注（null）里粘贴、拖入或选了图片，附带预分配的草稿序号 */
    (event: "attach", questionId: string | null, files: File[], plannedSeqs?: Array<number | null>): void;
    /** 去掉一张还在上传或上传失败的图 */
    (event: "dismissUpload", key: string): void;
    /** 每改一处（选、打字、加说明、改答、取消改答、清除选择、备注、标注）发一份新的整份草稿 */
    (event: "update:draft", draft: AnswerDraft): void;
    /** 点了一道题的“在页面里看”（t23） */
    (event: "reveal", id: string): void;
    /** 点了一条标注，滚到画布对应位置（t27） */
    (event: "revealAnnotation", annotation: AnswerAnnotation): void;
    /** 0 题产物侧栏空态点“开始标注”（t27） */
    (event: "startAnnotate"): void;
}
interface AnswerFormSlots {
    /** 已答之后、备注之前的只读内容（产物页放 QuestionPanel 的“之前几版的题”“已取代与撤回”）；可选 */
    readonly?: () => unknown;
    /** 提交栏里、按钮上面的内容（产物页放提交结果 WriteResult 与这份答复的“通知”）；可选。只在有内容时传，传了提交栏就会出现 */
    result?: () => unknown;
}
```

没有 expose。有校验错误、正在提交或只读时提交按钮禁用；没有填任何题、备注且存在必答未答题时禁用；待答与“改答”都没有时不画提交栏（除非传了 `result`）。

## 注意事项

- 草稿按题号存，不按版本：会话改了页面重新发布，同一题号的填写照样带过来。选项改了、原来选的那项没了，题下当场报校验错，改选或“清除选择”就好；已经不在“待答”“已答”里的题（撤回了、别处答了）留在草稿里也不会交，提交成功后一起清掉。

- 点“改答”时控件里是现在的答案（`host/answers.ts` 的 `editingValue`），不在加载时预填：提交成功后表单先按提交前的题表清空、新数据随后才到，代录或另一个标签页答的题也是推送来的，加载时预填会漏掉它们（多选题点“改答”加一项，原来的选项就丢了）。
- 只写了说明、没改取值的已答题，交的时候带上现在的答案（`submittedValue`）：答复文件里每道题都有取值，说明不会挂在一道没有取值的题上。
- 之前几版的题以前也在表单里、预填旧值、能改，看起来与本轮的题一样（开发者 10-14 问“v2 为什么还显示第一组题还能改”，Agent 报第二轮答复带了第一轮的旧题）。现在它们不进表单，服务端也拒收。
