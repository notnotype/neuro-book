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
    }
    | {
        /** 标注模式下父页透传相对 iframe 视口的指针坐标，请求精确拾取内部子组件。 */
        readonly type: "nb-lab:probe";
        readonly embedId: string;
        readonly x: number;
        readonly y: number;
    }
    | {
        readonly type: "nb-lab:probe-clear";
        readonly embedId: string;
    };

export type LabEmbedErrorKind = "not-found" | "blocked" | "no-fixture" | "load-failed" | "runtime-error";

/** 标注模式下从 Lab 舞台内部拾取到的精确子元素描述（坐标相对 iframe 视口）。 */
export type LabEmbedProbeNode = {
    readonly componentName: string;
    readonly hostComponentName?: string;
    readonly selector: string;
    readonly tag: string;
    readonly text?: string;
    readonly rect: {readonly left: number; readonly top: number; readonly width: number; readonly height: number};
};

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
    }
    | {
        readonly type: "nb-lab:probe-result";
        readonly embedId: string;
        readonly node: LabEmbedProbeNode | null;
    };
