import type {AnswerAnnotation, AnnotationTarget, PercentBox} from "../../core/annotations.js";

/**
 * 产物页的外壳与评审板页面之间的消息与 SDK 合同（t23、t25、t27）。
 * 合同见 docs/panel.md 的“页面里作答”与“评审板画布与标注”。
 *
 * 页面是会话写的，它的脚本能伪造任何一条“页面发来的”消息，所以页面只能改草稿：外壳校验来源与取值后写进草稿，
 * 提交仍在外壳自己的侧栏里按。
 */

/** 页面里一道题要画成什么样。只给页面上有元素的题用；`ask` 登记的题页面上没有，外壳照样发，脚本找不到元素就不画。 */
export type BridgeQuestion = {
    id: string;
    type: "single" | "multi" | "text" | "confirm";
    label: string;
    options: Array<{value: string; label: string}>;
    required: boolean;
    recommend: string[];
    /** `pending` 待答（可以在页面里填）；`answered` 已答（页面里只读，改答在侧栏）。之前几版的、已关闭的题不发。 */
    state: "pending" | "answered";
    /** 草稿里的取值（没填或清空了是 `null`）：侧栏与页面里填的是同一份。 */
    value: unknown;
    /** 草稿里改过（侧栏或页面里），还没提交。 */
    changed: boolean;
    /** 已答的题给人看的答案文字。 */
    answerText: string | null;
    /** 草稿里这道题的批注/说明文字；没填时为空串或省略。 */
    comment?: string;
    /** 草稿里附在这道题上、已经传好的图有几张（事项 #86）；旧外壳不发。 */
    attachments?: number;
};

/** 宿主推给页面的只读上下文（t25）：明暗主题、当前产物元信息与在跑的开发服务地址。 */
export type BridgeContext = {
    theme: "light" | "dark";
    workId: string;
    taskId: string | null;
    artifactId: string;
    version: number | null;
    devUrls: string[];
};

/** `window.nbdev.draft.getState()` 返回的草稿快照。 */
export type DraftStateSnapshot = {
    questions: BridgeQuestion[];
    values: Record<string, unknown>;
    comments: Record<string, string>;
    note: string;
    disabledReason: string | null;
    /** 草稿里附在各题上的图的张数（只列有图的题）与附在备注上的张数。 */
    attachments: Record<string, number>;
    noteAttachments: number;
    /** 草稿里的全部标注（t27）。 */
    annotations: AnswerAnnotation[];
};

/** `window.nbdev.embed(targetEl, relativePath, options?)` 的可选项。 */
export type EmbedOptions = {
    height?: number | string;
    title?: string;
    className?: string;
};

/** PanelDevPool 按需唤醒 Lab 开发服务的状态。 */
export type LabEnsureStatus = "ready" | "starting" | "missing_checkout" | "mem_low" | "failed";

/** `window.nbdev.embedLab(targetEl, options)` 的配置。 */
export type LabEmbedOptions = {
    component: string;
    scene?: string;
    checkout?: string | null;
    vp?: string;
    theme?: string;
    cw?: string;
    backdrop?: string;
    width?: number | string;
    height?: number | string;
    minHeight?: number;
    controls?: "auto" | "none";
    poster?: string | null;
};

/** `window.nbdev.embedLab` 返回的控制器。 */
export type LabEmbedHandle = {
    reload(): void;
    destroy(): void;
};

/** 宿主推送给页面的 Lab 服务解析/唤醒状态。 */
export type LabStatusMessage = {
    type: "nbdev:lab-status";
    requestId: string;
    checkout: string | null;
    checkoutKey: string;
    status: LabEnsureStatus;
    baseUrl: string | null;
    availableMiB?: number;
    message?: string;
};

/** 新增一条标注时的入参（`id` 可由宿主分配）。 */
export type BridgeAnnotationInput = {
    id?: string;
    target: Partial<AnnotationTarget> & {excerpt?: string};
    note: string;
};

/** 放大看图（t27 阶段 4）时随图传给宿主的单条 Agent 标注。 */
export type LightboxMark = {
    markId: string;
    key: string;
    categoryId: string;
    color: string;
    box: PercentBox;
    label: string;
    reason: string | null;
    suggestion: string | null;
};

/** 放大看图画廊里的一张图（含定位选择器、Agent 标注、`data-nbdev-compare` 同伴关联与所属题号）。 */
export type LightboxImageItem = {
    src: string;
    alt: string;
    caption: string | null;
    selector: string;
    page: string | null;
    naturalWidth: number;
    naturalHeight: number;
    agentMarks: LightboxMark[];
    hiddenCategories: string[];
    comparePartnerIndex: number | null;
    compareRole: "left" | "right" | null;
    /** 该图所属的 `[data-nbdev-question]` 题号（t29 第 2 批，供放大态底栏就地快捷作答）。 */
    questionId?: string | null;
    /** 从直配局部大图卡点开原图时，初始聚焦的 Agent 标注 markId（t29 第 2 批）。 */
    initialMarkId?: string | null;
};

/** 外壳发给页面的消息。 */
export type ShellMessage =
    | {
          type: "nbdev:state";
          questions: BridgeQuestion[];
          /** 不能答的原因（看的是旧版本、产物已关闭、主工作区不能写）；有值时页面里的答题控件只读 */
          disabledReason: string | null;
          /** 整份答复的草稿备注。 */
          note?: string;
          /** 草稿里附在整份答复备注上的图有几张。 */
          noteAttachments?: number;
          /** 当前产物的草稿标注列表（t27）。 */
          annotations?: AnswerAnnotation[];
          /** 已提交历史答复里的标注（只读展示/定位用）。 */
          submittedAnnotations?: AnswerAnnotation[];
          /** 是否允许新增/修改标注（缺省 true；产物已关闭、旧版本或提交中可置 false）。 */
          canAnnotate?: boolean;
      }
    /** 侧栏里点了题目：把这道题滚进视口并闪一下。 */
    | {type: "nbdev:reveal"; id: string}
    /** 宿主上下文更新（载入与切换明暗时发送）。 */
    | {type: "nbdev:context"; context: BridgeContext}
    /** 告诉内嵌子页或全屏子页自己的相对路径标识，以便标注记住所属页面。 */
    | {type: "nbdev:subpage"; page: string | null}
    /** 开关页内标注模式（`focus: true` 时把键盘焦点交给页内标注层；`silent: true` 给内嵌子页，不抢父页键盘焦点）。 */
    | {type: "nbdev:annotate-mode"; active: boolean; focus?: boolean; silent?: boolean}
    /** 侧栏里点了一条标注：把对应元素或区域滚进视口并高亮闪烁。 */
    | {type: "nbdev:reveal-annotation"; id: string}
    /** 用户按了返回键：关掉页面里最上面那一层，之后回一条 `nbdev:layers`。 */
    | {type: "nbdev:close-layer"}
    /** 宿主关闭放大看图后通知页面归还焦点给触发放大的图片。 */
    | {type: "nbdev:lightbox-closed"}
    /** 宿主收下页面贴图并插入 `[图 N]` 占位符后，把最新文本与光标落点同步回页面输入框（Item 206）。 */
    | {type: "nbdev:attach-inserted"; id: string | null; field: "value" | "comment" | "note"; value: string; caret: number}
    /** 宿主（如 TaskPage 速览并排阅读 Markdown 时）请求产物页对匹配的组件引用执行聚光高亮或清除。 */
    | {type: "nbdev:ref-highlight"; ref: string | null; label?: string; tab?: string | null; pinned?: boolean; scrollIntoView?: boolean}
    /** 宿主回推 Lab 开发服务状态（`nbdev:lab-ensure` 响应与轮询更新，t30）。 */
    | LabStatusMessage;

/** 页面发给外壳的消息。 */
export type PageMessage =
    /** 脚本载入了（每次页面载入、刷新都发一次），外壳回一份 `context` 与 `state`。 */
    | {type: "nbdev:ready"}
    /** 页面里改了一道题的取值；`null` 是清空。 */
    | {type: "nbdev:draft"; id: string; value: unknown}
    /** 页面里写入一道题的批注/说明进草稿。 */
    | {type: "nbdev:comment"; id: string; text: string}
    /** 页面请求宿主弹出全屏交互原型预览层（相对当前页面的同产物路径）。 */
    | {type: "nbdev:stage-fullscreen"; path: string; title?: string}
    /**
     * 页面里贴了一张图（事项 #86、Item 206）：附在题 `id` 上，`null` 是附在整份答复的备注上。`data` 是图片的字节（随消息转移），
     * 外壳校验种类、大小与题号后上传到面板暂存，传好的才进草稿；提交仍在侧栏。
     * 可选携带粘贴时的目标输入框与选区，供外壳在原光标处插入 `[图 N]` 占位符。
     */
    | {
          type: "nbdev:attach";
          id: string | null;
          name: string;
          mime: string;
          data: ArrayBuffer;
          field?: "value" | "comment";
          selectionStart?: number;
          selectionEnd?: number;
          followLast?: boolean;
      }
    /** 页面里盖在内容上的层（弹层 `<dialog>`、标注输入框、回复浮层）现在有几层（t27）：外壳据此让返回键先关它们。 */
    | {type: "nbdev:layers"; count: number}
    /** 页内新增一条结构化标注（t27，用户框选元素/区域或回复 Agent 标注）。 */
    | {type: "nbdev:annotation-add"; annotation: BridgeAnnotationInput}
    /** 页内修改已有草稿标注的文字。 */
    | {type: "nbdev:annotation-update"; id: string; note: string}
    /** 页内删除一条草稿标注。 */
    | {type: "nbdev:annotation-remove"; id: string}
    /** 页内汇报找不到目标元素的标注 id（侧栏标明“原来的位置没了”）。 */
    | {type: "nbdev:annotation-status"; page: string | null; missingIds: string[]}
    /** 用户在页内按 Esc 退出标注模式。 */
    | {type: "nbdev:annotate-exit"}
    /** 点评审板里的图片或按回车触发宿主全窗放大看图（t27 阶段 4、t29 第 2 批）。 */
    | {type: "nbdev:lightbox-open"; gallery: LightboxImageItem[]; activeIndex: number}
    /** 页面自绘脚本抛错或未捕获 Promise 拒绝（t29 第 2 批），由宿主亮轻提示引导去右下核对单填答。 */
    | {type: "nbdev:page-error"; message: string}
    /** 页面请求宿主按 checkout 解析或按需唤醒 Lab 开发服务（t30）。 */
    | {type: "nbdev:lab-ensure"; requestId: string; checkout?: string | null; forceLowMem?: boolean; retry?: boolean}
    /** 页面请求宿主弹出 Lab 真机全屏舞台（t30）。 */
    | {type: "nbdev:lab-fullscreen"; url: string; title?: string; openExternalUrl?: string; followTheme?: boolean};

/** 评审板页面内可用的 `window.nbdev` SDK 形状。 */
export type NbdevSdk = {
    readonly context: Readonly<BridgeContext>;
    onContextChange(fn: (context: Readonly<BridgeContext>) => void): () => void;
    draft: {
        set(questionId: string, value: unknown): void;
        comment(questionId: string, text: string): void;
        /** 把一张图附进草稿（题号或 null 表示附在备注上）；不是 PNG、JPEG、WebP、GIF 或超过 10 MB 时 reject。不在面板里时什么也不做。 */
        attach(questionId: string | null, file: Blob, name?: string): Promise<void>;
        getState(): DraftStateSnapshot;
        onChange(fn: (state: DraftStateSnapshot) => void): () => void;
    };
    stage: {
        openFullscreen(relativePath: string, title?: string): void;
    };
    embed(targetEl: HTMLElement, relativePath: string, options?: EmbedOptions): Promise<HTMLIFrameElement>;
    embedLab(targetEl: HTMLElement, options: LabEmbedOptions): LabEmbedHandle;
};
