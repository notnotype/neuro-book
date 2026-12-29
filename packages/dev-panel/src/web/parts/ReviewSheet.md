---
标签: [state:local]
---

# ReviewSheet

产物页右下角浮动核对单（基于定稿 `sheet` 左栏 `all-open`）：不压暗画布、不推挤画布，一张可直接填写和改答的题目清单，右上角通过“交过 N 次”进入历史记录，提交后原地切换为回执与采纳进度。无页面产物（如纯提问集）以 `mode="inline"` 平铺渲染。

## 布局

- `mode="floating"`：
  - 桌面（≥ 640px）：定位于画布容器右下角（`right: 16px; bottom: 16px`），宽 `min(436px, calc(100% - 32px))`，高上限 `min(760px, calc(100% - 32px))`，不透明面板底色、无遮罩层。
  - 手机（< 640px，含 `390×844`）：附半透明遮罩层（点遮罩关闭），卡片从底部上拉（宽 100%，高 `82vh`，顶部抓手条与上圆角），零横向溢出。
- `mode="inline"`：单列居中阅读宽度平铺，无关闭按钮，随页面主体滚动。
- 内部三段：固定头部（标题、“交过 N 次”切换、关闭按钮，滚动后底部出现渐隐边）、中部可滚动列表（平铺题目、标注区、之前几版/已关闭题）、固定底栏（整份备注与贴图、提交失败提示、状态与“去答”、主提交按钮）。

## 交互

- 每道活动题按自然顺序平铺（标题开头已有编号如 `1. ` 时不重复再加一遍序号）；单选按静态选项数与字长自动选分段浅槽（≤3 项且计入推荐标签宽后 ≤9 字，支持左右方向键切换）或软底选项条，选中后不切换布局；多选用软底复选条，确认用二选浅槽，文字用自适应高度输入框（并保留补充说明框）。
- 每道单选与多选题末尾均带“按我说的来”（无障碍名称“其他，按我说的来”）；选中后立即展开并聚焦自由输入框，写入该题说明。
- 已答题直接显示当前选中项；点击任意选项、写一句或附图片自动进入改答态，点工具栏“取消改答”复原；改答中清空原值时报错禁止提交，绝不静默回交旧答案；未动过的已答题不重新提交。
- 每题与整份备注支持粘贴/拖入/选择图片（复用 `ImageDropArea` 与 `AttachmentStrip`）：添加有效图片时按单调递增序号分配 `图 N` 徽标，并立即在当前输入框光标处（或记忆光标/末尾）插入 `[图 N]` 占位符且保持焦点；从附件栏去掉某张图时同步清理对应的 `[图 N]`；页面上有的题支持点击定位图标回到画面。
- 整份备注采用单行高自适应 `<textarea>`：平时只占一行高（32px），支持回车换行并保留已有换行符。
- 提交校验与载荷打包完全复用 `host/answers.ts` 的 `evaluateAnswerDraft` 与 `buildAnswerSubmission`。
- 底部状态栏按优先级显示校验报错（“有 N 处需要修改”+“去改”）、未答必答题或未答题（“去答”），点击滚动到该题或备注并聚焦。
- 历史视图复用 `NotifyStatus`、`AnnotationList`、`AttachmentStrip`（空跳过答复标明“没有改答案”）；提交回执视图展示提交摘要、提交 SHA、服务端警告附注与 `NotifyStatus`，提供“回首页”、“再改改”、“收起”。

## 数据

```ts
type SheetView = "form" | "history" | "submitted";

type SubmitReceipt = {
    answerId: string | null;
    title: string;
    commitText?: string;
    warnings?: string[];
    items: Array<{label: string; value: string; comment?: string | null}>;
    annotations: AnswerAnnotation[];
    note: string | null;
    attachmentCount: number;
    attachments?: AnswerAttachment[];
};

type Props = {
    open: boolean;
    view: SheetView;
    mode?: "floating" | "inline";
    questions: QuestionState[];
    answers: AnswerRecord[];
    acks: AckRecord[];
    version?: number | null;
    latestVersion: number;
    pending: boolean;
    slowText: string;
    disabledReason: string | null;
    errors: Record<string, string>;
    revealable?: boolean;
    missingAnnotationIds?: ReadonlySet<string>;
    annotatable?: boolean;
    uploads?: UploadJob[];
    attachmentBase?: string | null;
    notice?: Notice | null;
    receipt?: SubmitReceipt | null;
    notifyJobs?: NotifyJob[];
    notifyAttempts?: NotifyAttempt[];
    notifyPending?: boolean;
    notifyDismissed?: string[];
    notifyNotice?: Notice | null;
};

type Models = {
    draft: AnswerDraft;
};

type Emits = {
    close: [];
    "update:view": [view: SheetView];
    submit: [answer: AnswerSubmission];
    retry: [];
    dismissNotice: [];
    reveal: [id: string];
    revealAnnotation: [annotation: AnswerAnnotation];
    startAnnotate: [];
    attach: [questionId: string | null, files: File[], plannedSeqs?: Array<number | null>];
    dismissUpload: [key: string];
    notifySend: [job: NotifyJob, target: {paneId: string; sessionKey: string}];
    notifySkip: [job: NotifyJob];
    notifyReplaced: [job: NotifyJob];
    notifyDismiss: [attemptId: string];
    dismissNotifyNotice: [];
    goHome: [];
};
```

- slots：无。
- expose：`focusQuestion(id: string): void`（供宿主从底条定位页外题时滚动并聚焦该题）。
- attrs：不透传额外属性。

## 状态

- 展开与收起：桌面使用 `opacity`、`transform`（`--motion-base`、`--motion-move`、`--ease-layout`）；手机抽屉沿 Y 轴上拉；减弱动效时关闭位移。
- 禁用/只读：所有选项、输入与贴图禁用，隐藏提交栏，仅保留浏览、看大图、定位画面与查看历史。
- 提交中：主按钮显示加载态并禁用重复提交，状态位显示 `slowText`。
- 提交失败：底栏内联展示 `WriteResult`（含“重试”）与逐题错误 `role="alert"`。

## 不支持

- 不自行发网络请求或读写浏览器存储（草稿与提交均由宿主通过明面通道管理）。
- 不提供“核对提交／全部题目／记录”三标签切换（按定稿采用单一核对清单加右上角历史入口）。
