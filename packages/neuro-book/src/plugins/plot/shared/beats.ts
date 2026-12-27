/**
 * 剧情拍界面的画布摆放数据结构与远程合同（docs/specs/plot/beats.md 输出 22；causal-net.md 输出 2、23）：
 *
 * - 摆放存在剧情插件按作品的私有存储里，不进世界日志、不算故事数据、不进改动记录、不影响 canon 数据版本；
 * - 按世界线分别记录：
 *   - `crossOrder`：列内手摆纵向次序（每组是一列里节点 id 从上到下的次序，拍卡是拍 id，一场戏块是 `scene:<场 id>`）；
 *   - `freePositions`：没先后的拍“在哪一拍附近”（`nearBeatId` + 列距 `dCol` + 横轴偏移 `dy` + 参照基准 `rel`）；
 * - 纯函数 `normalizeCanvasPlacement`、`pruneCanvasPlacement`、`resetCanvasPlacement` 前后端共用，
 *   支持删拍清理、孤立项回收与顶栏“重新整理”。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";
import type {Static} from "typebox";

export const BeatCanvasPosSchema = Type.Object({
    nearBeatId: Type.String({minLength: 1}),
    dCol: Type.Number(),
    dy: Type.Number(),
    rel: Type.Optional(Type.Union([Type.Literal("edge"), Type.Literal("card")])),
}, {additionalProperties: false});
export type BeatCanvasPos = Static<typeof BeatCanvasPosSchema>;

export const LinePlacementSchema = Type.Object({
    crossOrder: Type.Array(Type.Array(Type.String({minLength: 1}))),
    freePositions: Type.Record(Type.String({minLength: 1}), BeatCanvasPosSchema),
}, {additionalProperties: false});
export type LinePlacement = Static<typeof LinePlacementSchema>;

export const CanvasPlacementDataSchema = Type.Object({
    shape: Type.Literal(1),
    lines: Type.Record(Type.String({minLength: 1}), LinePlacementSchema),
}, {additionalProperties: false});
export type CanvasPlacementData = Static<typeof CanvasPlacementDataSchema>;

export function emptyLinePlacement(): LinePlacement {
    return {crossOrder: [], freePositions: {}};
}

export function emptyCanvasPlacement(): CanvasPlacementData {
    return {shape: 1, lines: {}};
}

export function linePlacementOf(data: CanvasPlacementData, line: string): LinePlacement {
    return data.lines[line] ?? emptyLinePlacement();
}

function normalizeCrossOrder(groups: readonly (readonly string[])[]): string[][] {
    const out: string[][] = [];
    for (const group of groups) {
        const seen = new Set<string>();
        const clean: string[] = [];
        for (const nodeId of group) {
            if (nodeId === "" || seen.has(nodeId)) continue;
            seen.add(nodeId);
            clean.push(nodeId);
        }
        // 单节点不需要手摆次序（至少两块才形成上下次序）
        if (clean.length >= 2) out.push(clean);
    }
    return out;
}

function normalizeFreePositions(raw: Readonly<Record<string, BeatCanvasPos>>): Record<string, BeatCanvasPos> {
    const out: Record<string, BeatCanvasPos> = {};
    for (const [beatId, pos] of Object.entries(raw)) {
        if (beatId === "" || pos.nearBeatId === "" || pos.nearBeatId === beatId) continue;
        if (!Number.isFinite(pos.dCol) || !Number.isFinite(pos.dy)) continue;
        out[beatId] = {
            nearBeatId: pos.nearBeatId,
            dCol: pos.dCol,
            dy: pos.dy,
            ...(pos.rel === undefined ? {} : {rel: pos.rel}),
        };
    }
    return out;
}

export function normalizeLinePlacement(raw: Partial<LinePlacement> | undefined): LinePlacement {
    return {
        crossOrder: normalizeCrossOrder(raw?.crossOrder ?? []),
        freePositions: normalizeFreePositions(raw?.freePositions ?? {}),
    };
}

export function normalizeCanvasPlacement(raw: CanvasPlacementData | undefined): CanvasPlacementData {
    if (raw === undefined) return emptyCanvasPlacement();
    const lines: Record<string, LinePlacement> = {};
    for (const [lineId, entry] of Object.entries(raw.lines)) {
        if (lineId === "") continue;
        const clean = normalizeLinePlacement(entry);
        if (clean.crossOrder.length > 0 || Object.keys(clean.freePositions).length > 0) {
            lines[lineId] = clean;
        }
    }
    return {shape: 1, lines};
}

export interface PrunePlacementOptions {
    /** 明确删除的拍 id（删拍时传入）。 */
    readonly removeBeatIds?: readonly string[];
    /** 明确删除的一场戏 id（散场/合场/拆场清理那一列手摆时传入）。 */
    readonly removeSceneIds?: readonly string[];
    /** 全量存活的拍 id（用于清理孤立项，只保留仍存在的拍）。 */
    readonly keepBeatIds?: readonly string[];
    /** 全量存活的一场戏 id（用于清理孤立项，只保留仍存在的场）。 */
    readonly keepSceneIds?: readonly string[];
}

export function pruneCanvasPlacement(data: CanvasPlacementData, options: PrunePlacementOptions): CanvasPlacementData {
    const removeBeats = new Set(options.removeBeatIds ?? []);
    const removeScenes = new Set(options.removeSceneIds ?? []);
    const keepBeats = options.keepBeatIds === undefined ? null : new Set(options.keepBeatIds);
    const keepScenes = options.keepSceneIds === undefined ? null : new Set(options.keepSceneIds);

    const beatRemoved = (id: string): boolean => removeBeats.has(id) || (keepBeats !== null && !keepBeats.has(id));
    const sceneRemoved = (id: string): boolean => removeScenes.has(id) || (keepScenes !== null && !keepScenes.has(id));
    const nodeRemoved = (nodeId: string): boolean => (nodeId.startsWith("scene:") ? sceneRemoved(nodeId.slice("scene:".length)) : beatRemoved(nodeId));

    const lines: Record<string, LinePlacement> = {};
    for (const [lineId, line] of Object.entries(data.lines)) {
        const crossOrder = normalizeCrossOrder(line.crossOrder.map((group) => group.filter((nodeId) => !nodeRemoved(nodeId))));
        const freePositions: Record<string, BeatCanvasPos> = {};
        for (const [beatId, pos] of Object.entries(line.freePositions)) {
            if (beatRemoved(beatId) || beatRemoved(pos.nearBeatId)) continue;
            freePositions[beatId] = pos;
        }
        if (crossOrder.length > 0 || Object.keys(freePositions).length > 0) {
            lines[lineId] = {crossOrder, freePositions};
        }
    }
    return {shape: 1, lines};
}

export function resetCanvasPlacement(data: CanvasPlacementData, options: {readonly line?: string; readonly includeFree?: boolean} = {}): CanvasPlacementData {
    const includeFree = options.includeFree === true;
    const lines: Record<string, LinePlacement> = {};
    for (const [lineId, line] of Object.entries(data.lines)) {
        if (options.line !== undefined && lineId !== options.line) {
            lines[lineId] = line;
            continue;
        }
        const next: LinePlacement = {
            crossOrder: [],
            freePositions: includeFree ? {} : line.freePositions,
        };
        if (Object.keys(next.freePositions).length > 0) lines[lineId] = next;
    }
    return {shape: 1, lines};
}

export const BinderFileUndoSchema = Type.Union([
    Type.Object({kind: Type.Literal("create-empty"), filename: Type.String({minLength: 1})}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("delete-empty"), filename: Type.String({minLength: 1})}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("rename"), from: Type.String({minLength: 1}), to: Type.String({minLength: 1})}, {additionalProperties: false}),
]);
export type BinderFileUndo = Static<typeof BinderFileUndoSchema>;

export const BinderMutationResultSchema = Type.Object({
    chapterId: Type.Optional(Type.String()),
    chapterIds: Type.Optional(Type.Array(Type.String({minLength: 1}))),
    volumeId: Type.Optional(Type.String()),
    beforeXml: Type.Union([Type.String(), Type.Null()]),
    afterXml: Type.String(),
    noop: Type.Optional(Type.Boolean()),
    fileUndo: Type.Optional(BinderFileUndoSchema),
    fileRedo: Type.Optional(BinderFileUndoSchema),
}, {additionalProperties: false});
export type BinderMutationResult = Static<typeof BinderMutationResultSchema>;

const errors = {plot: Type.Object({code: Type.String(), detail: Type.Optional(Type.String())})};

const methods = {
    /** 读取整份作品的画布摆放（按世界线）。 */
    getPlacement: {
        input: Type.Object({}, {additionalProperties: false}),
        output: Type.Object({placement: CanvasPlacementDataSchema}, {additionalProperties: false}),
        effect: "read",
        errors,
    },
    /** 整份覆写画布摆放（用于撤销/重做与批量同步）。 */
    savePlacement: {
        input: Type.Object({placement: CanvasPlacementDataSchema}, {additionalProperties: false}),
        output: Type.Object({placement: CanvasPlacementDataSchema}, {additionalProperties: false}),
        effect: "write",
        errors,
    },
    /** 更新指定世界线的列内手摆或无先后拍位置。 */
    updateLinePlacement: {
        input: Type.Object({
            line: Type.String({minLength: 1}),
            crossOrder: Type.Optional(Type.Array(Type.Array(Type.String({minLength: 1})))),
            freePositions: Type.Optional(Type.Record(Type.String({minLength: 1}), BeatCanvasPosSchema)),
        }, {additionalProperties: false}),
        output: Type.Object({placement: CanvasPlacementDataSchema}, {additionalProperties: false}),
        effect: "write",
        errors,
    },
    /** 清理已删拍/场或孤立项的摆放（删拍、合场/散场时调用）。 */
    prunePlacement: {
        input: Type.Object({
            removeBeatIds: Type.Optional(Type.Array(Type.String({minLength: 1}))),
            removeSceneIds: Type.Optional(Type.Array(Type.String({minLength: 1}))),
            keepBeatIds: Type.Optional(Type.Array(Type.String({minLength: 1}))),
            keepSceneIds: Type.Optional(Type.Array(Type.String({minLength: 1}))),
        }, {additionalProperties: false}),
        output: Type.Object({placement: CanvasPlacementDataSchema}, {additionalProperties: false}),
        effect: "write",
        errors,
    },
    /** “重新整理”：清掉指定线或全部线的手摆次序。 */
    resetPlacement: {
        input: Type.Object({
            line: Type.Optional(Type.String({minLength: 1})),
            includeFree: Type.Optional(Type.Boolean()),
        }, {additionalProperties: false}),
        output: Type.Object({placement: CanvasPlacementDataSchema}, {additionalProperties: false}),
        effect: "write",
        errors,
    },
    /** 删章前预检：检查这一章在活页夹里存在、无正文且世界里没有生效的正文讲述（输出 17）。 */
    checkChapterDeletable: {
        input: Type.Object({chapterId: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: Type.Object({deletable: Type.Literal(true)}, {additionalProperties: false}),
        effect: "read",
        errors,
    },
    /** 在活页夹中新建一章（排在选中章后或指定卷末）并创建空白章节文件同步标题。 */
    createChapter: {
        input: Type.Object({
            title: Type.Optional(Type.String()),
            volumeIndex: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
            afterChapterId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
            beforeChapterId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
            /** 讲哪条世界线（输出 26）；不给是主线，线不存在时拒绝 `line-not-found`。 */
            line: Type.Optional(Type.String({minLength: 1})),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 改一章讲哪条世界线（输出 26）；`main` 是主线，线不存在时拒绝 `line-not-found`。 */
    setChapterLine: {
        input: Type.Object({chapterId: Type.String({minLength: 1}), line: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 在活页夹中重命名一章并同步章节文件名。 */
    renameChapter: {
        input: Type.Object({
            chapterId: Type.String({minLength: 1}),
            title: Type.String(),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 调整章序或将章挪入另一卷（只改活页夹清单，不动正文文件与拍的先后）。 */
    moveChapter: {
        input: Type.Object({
            chapterId: Type.String({minLength: 1}),
            volumeIndex: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
            beforeChapterId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
            afterChapterId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 单次原子批量挪章：按当前阅读相对序保序插入目标位置，只改活页夹清单与派生章序，树未变时 `noop: true` 不落盘。 */
    moveChapters: {
        input: Type.Object({
            chapterIds: Type.Array(Type.String({minLength: 1}), {minItems: 1}),
            volumeIndex: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
            beforeChapterId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
            afterChapterId: Type.Optional(Type.Union([Type.String({minLength: 1}), Type.Null()])),
            appendRoot: Type.Optional(Type.Boolean()),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 从活页夹安全删章：存在正文或生效正文讲述时拒收 `chapter-not-empty`。 */
    deleteChapter: {
        input: Type.Object({chapterId: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 在活页夹中新建一卷（`<group>`）。 */
    createVolume: {
        input: Type.Object({
            title: Type.Optional(Type.String()),
            beforeVolumeIndex: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
            afterVolumeIndex: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 重命名活页夹中的一卷。 */
    renameVolume: {
        input: Type.Object({
            volumeIndex: Type.Integer({minimum: 0}),
            title: Type.String(),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 调整卷次序。 */
    moveVolume: {
        input: Type.Object({
            volumeIndex: Type.Integer({minimum: 0}),
            beforeVolumeIndex: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
            afterVolumeIndex: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
        }, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 删除活页夹中的空卷；卷内还有章时拒收 `volume-not-empty`。 */
    deleteVolume: {
        input: Type.Object({volumeIndex: Type.Integer({minimum: 0})}, {additionalProperties: false}),
        output: BinderMutationResultSchema,
        effect: "write",
        errors,
    },
    /** 活页夹撤销/重做补偿：恢复清单字节并按安全规则补偿空白章节文件或改名。 */
    restoreBinder: {
        input: Type.Object({
            xml: Type.Union([Type.String(), Type.Null()]),
            fileOp: Type.Optional(BinderFileUndoSchema),
        }, {additionalProperties: false}),
        output: Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
        effect: "write",
        errors,
    },
} as const;

export const plotBeatsContract = defineRemoteService({
    id: "nbook.plot/beats",
    version: 2,
    provider: "project",
    callers: ["browser", "server"],
    methods,
    events: {},
});

export type PlotBeatsMethod = keyof typeof methods;
export type PlotBeatsInput<M extends PlotBeatsMethod> = Static<(typeof methods)[M]["input"]>;
export type PlotBeatsOutput<M extends PlotBeatsMethod> = Static<(typeof methods)[M]["output"]>;
