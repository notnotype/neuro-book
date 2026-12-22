/**
 * 产物页的外壳与评审板页面之间的消息与 SDK 合同（t23、t25）。合同见 docs/panel.md 的“页面里作答”与“评审板交互 SDK”。
 *
 * 页面是会话写的，它的脚本能伪造任何一条“页面发来的”消息，所以页面只能改草稿：外壳校验来源与取值后写进草稿，
 * 提交仍在外壳自己的侧栏里按。本文件只放类型：桥接脚本由服务端单独转译、不打包，不能从别的文件导入运行时的值。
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

/** 画面上的图钉批注（t25）：百分比坐标与简短说明，宿主同步汇总进草稿备注（`note`）。 */
export type BridgePin = {
    id: string;
    xPct: number;
    yPct: number;
    label: string;
    note: string;
};

/** 页面或工具条新增图钉时的入参。 */
export type BridgePinInput = {
    xPct: number;
    yPct: number;
    label?: string;
    note: string;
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
};

/** `window.nbdev.embed(targetEl, relativePath, options?)` 的可选项。 */
export type EmbedOptions = {
    height?: number | string;
    title?: string;
    className?: string;
};

/** 外壳发给页面的消息。 */
export type ShellMessage =
    | {
          type: "nbdev:state";
          questions: BridgeQuestion[];
          /** 不能答的原因（看的是旧版本、产物已关闭、主工作区不能写）；有值时页面里的控件只读 */
          disabledReason: string | null;
          /** 整份答复的草稿备注。 */
          note?: string;
          /** 当前产物画布上的全部图钉批注。 */
          pins?: BridgePin[];
          /** 草稿里附在整份答复备注上的图有几张。 */
          noteAttachments?: number;
      }
    /** 侧栏里点了题目：把这道题滚进视口并闪一下。 */
    | {type: "nbdev:reveal"; id: string}
    /** 宿主上下文更新（载入与切换明暗时发送）。 */
    | {type: "nbdev:context"; context: BridgeContext};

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
    /** 页面里新增一条图钉批注，由宿主写入图钉列表并汇总进草稿备注。 */
    | {type: "nbdev:pin-add"; pin: {xPct: number; yPct: number; label: string; note: string}}
    /**
     * 页面里贴了一张图（事项 #86）：附在题 `id` 上，`null` 是附在整份答复的备注上。`data` 是图片的字节（随消息转移），
     * 外壳校验种类、大小与题号后上传到面板暂存，传好的才进草稿；提交仍在侧栏。
     */
    | {type: "nbdev:attach"; id: string | null; name: string; mime: string; data: ArrayBuffer};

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
    pins: {
        add(pin: BridgePinInput): void;
        list(): BridgePin[];
        onChange(fn: (pins: BridgePin[]) => void): () => void;
    };
    embed(targetEl: HTMLElement, relativePath: string, options?: EmbedOptions): Promise<HTMLIFrameElement>;
};
