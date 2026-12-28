/**
 * Lab 裸舞台嵌入协议（`/lab?embed=1`）：父页（nbdev 评审板 `answer-bridge.js`）与子帧（`LabEmbedStage.vue`）之间的双向消息。
 */

/** 父页 → Lab 子帧。 */
export type LabEmbedCommand =
    | {
        readonly type: "nb-lab:set-state";
        readonly embedId: string;
        readonly scene?: string;
        readonly theme?: string;
        readonly cw?: string;
        readonly vp?: string;
        readonly backdrop?: string;
    }
    | {
        readonly type: "nb-lab:reload";
        readonly embedId: string;
    };

export type LabEmbedErrorKind = "not-found" | "blocked" | "no-fixture" | "load-failed" | "runtime-error";

/** Lab 子帧 → 父页。 */
export type LabEmbedEvent =
    | {
        readonly type: "nb-lab:ready";
        readonly embedId: string;
        readonly component: string;
        readonly scene: string;
        readonly scenes: ReadonlyArray<{readonly id: string; readonly label: string}>;
        readonly displayMode: "tight" | "fill";
        readonly height: number;
    }
    | {
        readonly type: "nb-lab:resize";
        readonly embedId: string;
        /** 组件主体自然高度（不含临时展开的浮层）。 */
        readonly contentHeight: number;
        /** 当前是否有打开的模态/抽屉/下拉/弹窗浮层。 */
        readonly hasOpenOverlay: boolean;
        /** 包含当前打开浮层底边（加 16px 余量）所需的最小不裁切视口高度。 */
        readonly requiredHeight: number;
    }
    | {
        readonly type: "nb-lab:error";
        readonly embedId: string;
        readonly kind: LabEmbedErrorKind;
        readonly message: string;
    }
    | {
        /** 焦点在 Lab iframe 内按 Escape 且无打开的内部浮层时上抛给宿主。 */
        readonly type: "nb-lab:escape";
        readonly embedId: string;
    };
