/**
 * 因果网画布摆放的项目级私有存储（docs/specs/plot/beats.md 输出 22）。
 *
 * 摆放只存剧情插件的项目私有存储，不进世界日志、不进 `PlotStore.dataVersion`、不触发 canon 诊断刷新；
 * 写入走串行队列，遇到并发版本冲突自动重读一次，损坏记录记 warn 并在下次写入时经 `reset` 恢复。
 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import {Value} from "typebox/value";

import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, Revision, StorageService} from "nbook/shared/storage";

import {
    CanvasPlacementDataSchema,
    emptyCanvasPlacement,
    linePlacementOf,
    normalizeCanvasPlacement,
    normalizeLinePlacement,
    plotBeatsContract,
    pruneCanvasPlacement,
    resetCanvasPlacement,
} from "../shared/beats";
import type {CanvasPlacementData, PrunePlacementOptions} from "../shared/beats";
import type {BinderManager, BinderResult} from "./binder";
import {fail} from "./results";

const PLACEMENT_RECORD = defineRecord({
    key: "plot-canvas-placement",
    scope: "project",
    locality: "shared",
    version: 1,
    maxBytes: 1024 * 1024,
    schema: CanvasPlacementDataSchema,
});

export class PlacementStore {
    #handle: RecordHandle<CanvasPlacementData> | null = null;
    #revision: Revision | null = null;
    #broken = false;
    #data: CanvasPlacementData = emptyCanvasPlacement();
    #loaded = false;
    #usable = true;
    #tail: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly storage: StorageService,
        private readonly warn: (event: string, detail: string) => void,
    ) {}

    get usable(): boolean {
        return this.#usable;
    }

    get current(): CanvasPlacementData {
        return this.#data;
    }

    async load(): Promise<boolean> {
        const opened = await this.storage.open(PLACEMENT_RECORD);
        if (!opened.ok) {
            this.#usable = false;
            this.warn("plot.placement.unavailable", `${opened.code}: ${opened.detail}`);
            return false;
        }
        this.#handle = opened.handle;
        const ok = await this.#refreshFromDisk();
        this.#loaded = true;
        return ok;
    }

    async #refreshFromDisk(): Promise<boolean> {
        if (this.#handle === null) return false;
        const snapshot = await this.#handle.read();
        if (snapshot.status === "error") {
            this.#usable = false;
            this.warn("plot.placement.read-failed", `${snapshot.code}: ${snapshot.detail}`);
            return false;
        }
        this.#usable = true;
        this.#revision = snapshot.revision;
        if (snapshot.status === "missing") {
            this.#broken = false;
            this.#data = emptyCanvasPlacement();
            return true;
        }
        if (snapshot.status !== "ok") {
            this.#broken = true;
            this.#data = emptyCanvasPlacement();
            this.warn("plot.placement.broken", snapshot.detail);
            return true;
        }
        if (!Value.Check(CanvasPlacementDataSchema, snapshot.value)) {
            this.#broken = true;
            this.#data = emptyCanvasPlacement();
            this.warn("plot.placement.invalid-shape", "placement record shape mismatch");
            return true;
        }
        this.#broken = false;
        this.#data = normalizeCanvasPlacement(snapshot.value);
        return true;
    }

    #queued<R>(work: () => Promise<R>): Promise<R> {
        const run = this.#tail.then(work, work);
        this.#tail = run.catch(() => undefined);
        return run;
    }

    async read(): Promise<{readonly ok: true; readonly placement: CanvasPlacementData} | {readonly ok: false; readonly code: string}> {
        return this.#queued(async () => {
            if (!this.#loaded) await this.load();
            if (!this.#usable) return {ok: false, code: "storage-unavailable"};
            return {ok: true, placement: this.#data};
        });
    }

    async mutate(
        transform: (current: CanvasPlacementData) => CanvasPlacementData,
    ): Promise<{readonly ok: true; readonly placement: CanvasPlacementData} | {readonly ok: false; readonly code: string}> {
        return this.#queued(async () => {
            if (!this.#loaded) await this.load();
            if (!this.#usable || this.#handle === null) return {ok: false, code: "storage-unavailable"};
            for (let attempt = 0; attempt < 2; attempt += 1) {
                const next = normalizeCanvasPlacement(transform(this.#data));
                const expect = {expect: this.#revision};
                const written = this.#broken ? await this.#handle.reset(next, expect) : await this.#handle.save(next, expect);
                if (written.ok) {
                    this.#revision = written.revision;
                    this.#broken = false;
                    this.#data = next;
                    return {ok: true, placement: this.#data};
                }
                if (written.code === "conflict" && attempt === 0) {
                    const refreshed = await this.#refreshFromDisk();
                    if (!refreshed) return {ok: false, code: "storage-unavailable"};
                    continue;
                }
                return {ok: false, code: written.code};
            }
            return {ok: false, code: "conflict"};
        });
    }

    save(placement: CanvasPlacementData) {
        return this.mutate(() => placement);
    }

    updateLine(line: string, patch: {readonly crossOrder?: readonly (readonly string[])[]; readonly freePositions?: Readonly<Record<string, {readonly nearBeatId: string; readonly dCol: number; readonly dy: number; readonly rel?: "edge" | "card"}>>}) {
        return this.mutate((current) => {
            const prev = linePlacementOf(current, line);
            const nextLine = normalizeLinePlacement({
                crossOrder: (patch.crossOrder ?? prev.crossOrder).map((group) => [...group]),
                freePositions: patch.freePositions ?? prev.freePositions,
            });
            return {
                shape: 1,
                lines: {
                    ...current.lines,
                    [line]: nextLine,
                },
            };
        });
    }

    prune(options: PrunePlacementOptions) {
        return this.mutate((current) => pruneCanvasPlacement(current, options));
    }

    reset(options: {readonly line?: string; readonly includeFree?: boolean} = {}) {
        return this.mutate((current) => resetCanvasPlacement(current, options));
    }
}

function fromBinder<T>(res: BinderResult<T>): {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: "plot"; readonly detail: {readonly code: string; readonly detail?: string}} {
    if (res.ok) return {ok: true as const, value: res.value};
    return {
        ok: false as const,
        code: "plot" as const,
        detail: {code: res.code, ...(res.detail === undefined ? {} : {detail: res.detail})},
    };
}

export function remoteBeatsPlacement(store: PlacementStore, binder?: BinderManager): RemoteImplementation<typeof plotBeatsContract> {
    const requireBinder = (): BinderManager | null => binder ?? null;
    const missingBinder = () => ({ok: false as const, code: "plot" as const, detail: {code: "binder-unavailable", detail: "活页夹服务未就绪"}});
    return {
        methods: {
            getPlacement: async () => {
                const res = await store.read();
                return res.ok ? {ok: true as const, value: {placement: res.placement}} : fail(res.code);
            },
            savePlacement: async (input) => {
                const res = await store.save(input.placement);
                return res.ok ? {ok: true as const, value: {placement: res.placement}} : fail(res.code);
            },
            updateLinePlacement: async (input) => {
                const res = await store.updateLine(input.line, {
                    ...(input.crossOrder === undefined ? {} : {crossOrder: input.crossOrder}),
                    ...(input.freePositions === undefined ? {} : {freePositions: input.freePositions}),
                });
                return res.ok ? {ok: true as const, value: {placement: res.placement}} : fail(res.code);
            },
            prunePlacement: async (input) => {
                const res = await store.prune(input);
                return res.ok ? {ok: true as const, value: {placement: res.placement}} : fail(res.code);
            },
            resetPlacement: async (input) => {
                const res = await store.reset(input);
                return res.ok ? {ok: true as const, value: {placement: res.placement}} : fail(res.code);
            },
            checkChapterDeletable: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.checkChapterDeletable(input.chapterId));
            },
            createChapter: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.createChapter(input));
            },
            setChapterLine: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.setChapterLine(input.chapterId, input.line));
            },
            renameChapter: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.renameChapter(input.chapterId, input.title));
            },
            moveChapter: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.moveChapter(input));
            },
            moveChapters: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.moveChapters(input));
            },
            deleteChapter: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.deleteChapter(input.chapterId));
            },
            createVolume: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.createVolume(input));
            },
            renameVolume: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.renameVolume(input.volumeIndex, input.title));
            },
            moveVolume: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.moveVolume(input.volumeIndex, input.beforeVolumeIndex, input.afterVolumeIndex ?? null));
            },
            deleteVolume: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.deleteVolume(input.volumeIndex));
            },
            restoreBinder: async (input) => {
                const mgr = requireBinder();
                return mgr === null ? missingBinder() : fromBinder(await mgr.restoreBinder(input.xml, input.fileOp));
            },
        },
        events: {},
    };
}
