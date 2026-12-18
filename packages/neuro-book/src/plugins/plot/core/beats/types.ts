/**
 * 拍、一场戏、视角与标签写入组合的共用类型与 `preview` 适配（docs/specs/plot/beats.md）。
 *
 * 组合函数不做任何 I/O：同步命令直接返回 `BeatComposeResult`；需要向内核试算的命令（输出 6 接前因并调整、
 * 输出 9 加进一场遇倒置、输出 13 第一次讲到排先后、输出 23 建分叉读切口后未讲拍）收一个 `BeatPreviewer` 回调，
 * 同时兼容进程内 `World.preview` 与浏览器远程 `canonClient.call("preview", ...)` 两种返回形状。
 */

import type {Actor, CanonReadView, Revision, StoryChange, WriteRequest} from "@notnotype/nb-canon/schema";

import type {PaletteColor} from "../../shared/declarations";

/** 拍上的时间说法与间隔类型（来自内核 `StoryChange["when"]`）。 */
export type BeatStatement = NonNullable<StoryChange["when"]>[number];
export type BeatGap = Extract<BeatStatement, {readonly kind: "lasts"}>["lasts"];

/** 地点（拍的 `where` 或一场戏的 `place`）。 */
export type BeatPlace = {readonly entry: string} | {readonly label: string};

/** 一场戏记录的载荷（`nbook.plot.beatScene`）。 */
export interface BeatSceneData {
    readonly title: string;
    readonly place?: BeatPlace;
}

/** 视角的关联对象。 */
export type PerspectiveLink =
    | {readonly kind: "person" | "place"; readonly entry: string}
    | {readonly kind: "theme"; readonly text: string};

/** 视角记录的载荷（`nbook.plot.perspective`）。 */
export interface PerspectiveData {
    readonly name: string;
    readonly color: string;
    readonly order: number;
    readonly link?: PerspectiveLink;
    readonly start?: string;
    readonly retired?: string;
}

/** 标签记录的载荷（`nbook.plot.label`）。 */
export interface LabelData {
    readonly name: string;
    readonly color: string;
    readonly hidden: boolean;
}

/** 剧情插件自己判的拒收码（docs/specs/plot/beats.md 失败与恢复表；删章/删卷两码随 t60 活页夹操作）。 */
export type BeatComposeErrorCode =
    | "order-blocked"
    | "fork-cut"
    | "fork-beat"
    | "beat-written"
    | "decision-beat"
    | "simultaneous-linked"
    | "scene-line"
    | "scene-join"
    | "telling-written"
    | "perspective-in-use"
    | "perspective-chapters"
    | "name-taken"
    | "label-unknown"
    | "invalid-input"
    | "not-found";

/** 剧情插件拒收，或内核预览拒收原样转交。 */
export interface BeatComposeFailure {
    readonly ok: false;
    readonly code: BeatComposeErrorCode | string;
    readonly params?: Readonly<Record<string, unknown>>;
    /** 内核预览失败时的原始失败对象（原样转给界面，不当成未知错误）。 */
    readonly kernelFailure?: unknown;
}

/** 同时组改指与清理的回执条目（输出 8）。 */
export interface SimultaneousChangeNote {
    readonly change: string;
    readonly action: "retargeted" | "removed";
    readonly to?: string;
}

/** 写入组合产出的回执信息（供界面提示、撤销栈标签、确认框预览使用）。 */
export interface BeatReceipt {
    /** 空提交（例如空一句话新建拍）：无需发送写入。 */
    readonly noop?: true;
    /** 避开了一场戏跨度、挪到整串外时的说明。 */
    readonly avoidedScene?: {readonly anchor: string; readonly scene: string; readonly direction: "after" | "before"};
    /** 父线拍挪过某条子线切口（输出 7）。 */
    readonly crossedForkCuts?: readonly {readonly line: string; readonly direction: "entered" | "left"}[];
    /** 离场的拍 id（输出 6、7、9）。 */
    readonly leftScenes?: readonly {readonly change: string; readonly scene: string}[];
    /** 成员少于两拍而散掉的场 id（输出 5、6、7、9）。 */
    readonly dissolvedScenes?: readonly string[];
    /** 拿出一场时的处理方式（输出 9）。 */
    readonly sceneRemoval?: {readonly mode: "stay" | "after" | "before" | "split"; readonly newSceneId?: string; readonly newSceneTitle?: string};
    /** 同时组改指与去掉的条目（输出 5、7、8）。 */
    readonly simultaneous?: readonly SimultaneousChangeNote[];
    /** 输出 6 接前因并调整的最终挪动列表（含 `follow` 挪的）。 */
    readonly moved?: readonly {readonly change: string; readonly from?: string; readonly to: string}[];
    /** 内核未排上先后时的说明（输出 13）。 */
    readonly unplaced?: readonly {readonly change: string; readonly reason: string}[];
    /** 建分叉时复制的拍（源拍 id -> 临时 id）。 */
    readonly copiedBeats?: Readonly<Record<string, string>>;
}

/** 组合成功：可交给世界服务发布的 `puts`、可选 `adjust` 与回执。 */
export interface BeatComposeOk {
    readonly ok: true;
    readonly puts: WriteRequest["puts"];
    readonly adjust?: WriteRequest["adjust"];
    readonly receipt: BeatReceipt;
    /** 本次新建对象的临时 id（如新建拍、新建一场戏、新建视角、新建标签）。 */
    readonly createdId?: string;
}

export type BeatComposeResult = BeatComposeOk | BeatComposeFailure;

/** 写入组合的公共上下文。 */
export interface BeatWriteContext {
    /** 当前正在操作的世界线视图（`view.line` 为当前线）。 */
    readonly view: CanonReadView;
    /** 章表顺序；缺省取 `view.chapters`。 */
    readonly chapters?: readonly string[];
    /** 写入者；缺省 `{kind: "author"}`。 */
    readonly by?: Actor;
    /** 基线世界版本；缺省 `view.version`。 */
    readonly baseVersion?: number;
}

/** 归一化后的预览结果：抹平内核 `World.preview` 与远程 `canonClient.call("preview")` 的形态差异。 */
export interface PreviewBlast {
    readonly untold?: readonly {readonly line: string; readonly changes: readonly string[]}[];
}

export type NormalizedPreview =
    | {
        readonly ok: true;
        readonly revision: Revision;
        readonly ids: Readonly<Record<string, string>>;
        readonly blast?: PreviewBlast;
    }
    | {
        readonly ok: false;
        readonly failure: {readonly code: string; readonly [key: string]: unknown};
    };

/**
 * 预览回调：允许直接返回内核 `World.preview(...)` 结果、远程 `CanonResult<CanonOutputs["preview"]>` 结果或归一化结果。
 */
export type PreviewRawResult =
    | NormalizedPreview
    | {readonly ok: true; readonly value: {readonly revision: Revision; readonly ids: Readonly<Record<string, string>>; readonly blast?: PreviewBlast}}
    | {readonly ok: false; readonly failure: {readonly code: string; readonly [key: string]: unknown}};

export type BeatPreviewer = (request: WriteRequest) => Promise<PreviewRawResult> | PreviewRawResult;

/** 把内核 `World.preview` 或远程 `canonClient.call("preview", ...)` 的返回值统一成 `NormalizedPreview`。 */
export function normalizePreview(raw: PreviewRawResult): NormalizedPreview {
    if (!raw.ok) return {ok: false, failure: raw.failure};
    if ("value" in raw) {
        return {
            ok: true,
            revision: raw.value.revision,
            ids: raw.value.ids,
            ...(raw.value.blast === undefined ? {} : {blast: raw.value.blast}),
        };
    }
    return {
        ok: true,
        revision: raw.revision,
        ids: raw.ids,
        ...(raw.blast === undefined ? {} : {blast: raw.blast}),
    };
}

/** 构造用于试算的 `WriteRequest`。 */
export function buildPreviewRequest(ctx: BeatWriteContext, puts: WriteRequest["puts"], adjust?: WriteRequest["adjust"], title = "预览"): WriteRequest {
    return {
        requestId: "preview",
        by: ctx.by ?? {kind: "author"},
        what: "edit",
        title,
        baseVersion: ctx.baseVersion ?? ctx.view.version,
        puts,
        ...(adjust === undefined ? {} : {adjust}),
    };
}

/** 调色板格名合法性检查。 */
export function asPaletteColor(color: string, palette: readonly PaletteColor[]): PaletteColor | null {
    return (palette as readonly string[]).includes(color) ? (color as PaletteColor) : null;
}
