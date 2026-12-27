/**
 * 章节目录写入适配器（`chapterEditSource`）的远程契约测试：
 * 用 `plotBeatsContract` 真实的 TypeBox schema（含 `additionalProperties: false`）校验每一次发出的 RPC 载荷，
 * 防止 `{root: true}` 的 `appendRoot` 泄漏到仅支持单章落点的 `createChapter` / `moveChapter`。
 */

import {describe, expect, it} from "bun:test";
import {shallowRef} from "vue";
import {Value} from "typebox/value";

import type {ChapterPlace} from "nbook/plugins/canon/shared/contracts";
import {plotBeatsContract} from "../../shared/beats";
import type {PlotBeatsMethod} from "../../shared/beats";
import {chapterEditSource} from "./chapter-edits";
import type {ChapterEditStorePort} from "./chapter-edits";
import type {BinderWriteRequest, HistoryEventListener, UndoStep} from "./shared-store";

type RecordedCall = {readonly method: PlotBeatsMethod; readonly input: unknown};
type BeatsClient = Parameters<BinderWriteRequest["run"]>[0];

function makeHarness() {
    const calls: RecordedCall[] = [];
    const historyListeners = new Set<HistoryEventListener>();
    let nextResult: {readonly ok: true; readonly value: Record<string, unknown>} = {
        ok: true,
        value: {beforeXml: "<binder/>", afterXml: "<binder/>"},
    };
    let nextUndoStep: UndoStep | null = null;
    const notice = shallowRef<{readonly id: number; readonly text: string; readonly tone: "info" | "warn"} | null>(null);

    const client = {
        beats: (method: PlotBeatsMethod, input: unknown) => {
            calls.push({method, input});
            // 与真实 RPC 边界一致：按 TypeBox schema 拒绝非法字段（包括 additionalProperties: false）。
            if (!Value.Check(plotBeatsContract.methods[method].input, input)) {
                return Promise.resolve({ok: false as const, failure: {code: "invalid-input", detail: `schema mismatch for ${method}`}});
            }
            return Promise.resolve(nextResult);
        },
    } as unknown as BeatsClient;

    const store: ChapterEditStorePort = {
        notice,
        runBinderWrite: async (req: BinderWriteRequest) => {
            const res = await req.run(client);
            if (!res.ok) {
                const detail = typeof res.failure.detail === "string" ? res.failure.detail : res.failure.code;
                return {ok: false, code: res.failure.code, reason: detail};
            }
            return {
                ok: true,
                ...(res.value.noop === true ? {noop: true} : {}),
                ...(res.value.chapterId === undefined ? {} : {chapterId: res.value.chapterId}),
                ...(res.value.chapterIds === undefined ? {} : {chapterIds: res.value.chapterIds}),
                ...(res.value.volumeId === undefined ? {} : {volumeId: res.value.volumeId}),
            };
        },
        deleteChapterPaired: async () => ({ok: true}),
        undo: async (callerOrigin) => {
            if (nextUndoStep === null) return false;
            for (const listener of historyListeners) listener("undo", nextUndoStep, callerOrigin);
            return true;
        },
        redo: async (callerOrigin) => {
            if (nextUndoStep === null) return false;
            for (const listener of historyListeners) listener("redo", nextUndoStep, callerOrigin);
            return true;
        },
        onHistory: (listener) => {
            historyListeners.add(listener);
            return () => historyListeners.delete(listener);
        },
    };

    return {
        calls,
        source: chapterEditSource(store),
        setResult: (value: Record<string, unknown>) => {
            nextResult = {ok: true, value};
        },
        setUndoStep: (step: UndoStep | null) => {
            nextUndoStep = step;
        },
    };
}

describe("chapterEditSource RPC 载荷契约", () => {
    const places: readonly ChapterPlace[] = [
        {before: "2"},
        {after: "3"},
        {volume: 1},
        {root: true},
    ];

    it("createChapter 对全部 ChapterPlace（含 {root: true}）与 null 均通过 TypeBox 严格校验，不透传 appendRoot", async () => {
        const {calls, source, setResult} = makeHarness();
        setResult({chapterId: "9", beforeXml: "<binder/>", afterXml: "<binder/>"});

        const nullRes = await source.createChapter(" 序章 ", null);
        expect(nullRes).toEqual({ok: true, chapter: "9"});
        expect(calls.at(-1)).toEqual({method: "createChapter", input: {title: "序章"}});

        for (const place of places) {
            const res = await source.createChapter("新章", place);
            expect(res.ok).toBe(true);
            const sent = calls.at(-1)!;
            expect(sent.method).toBe("createChapter");
            expect(Value.Check(plotBeatsContract.methods.createChapter.input, sent.input)).toBe(true);
            expect("appendRoot" in (sent.input as Record<string, unknown>)).toBe(false);
        }
        expect(calls.at(-1)?.input).toEqual({title: "新章"});
    });

    it("moveChapter 对全部 ChapterPlace（含 {root: true}）均通过 TypeBox 严格校验，不透传 appendRoot", async () => {
        const {calls, source, setResult} = makeHarness();
        setResult({chapterId: "4", beforeXml: "<binder/>", afterXml: "<binder/>"});

        for (const place of places) {
            const res = await source.moveChapter("4", place);
            expect(res).toEqual({ok: true, chapter: "4"});
            const sent = calls.at(-1)!;
            expect(sent.method).toBe("moveChapter");
            expect(Value.Check(plotBeatsContract.methods.moveChapter.input, sent.input)).toBe(true);
            expect("appendRoot" in (sent.input as Record<string, unknown>)).toBe(false);
        }
        // {root: true} 映射为不带锚点/卷号的纯 {chapterId}，由后端 moveChapter 追加至根末。
        expect(calls.at(-1)?.input).toEqual({chapterId: "4"});
    });

    it("moveChapters 对全部 ChapterPlace（含 {root: true} -> appendRoot: true）均通过 TypeBox 严格校验并透传 noop", async () => {
        const {calls, source, setResult} = makeHarness();
        setResult({chapterIds: ["1", "3"], noop: true, beforeXml: "<binder/>", afterXml: "<binder/>"});

        for (const place of places) {
            const res = await source.moveChapters(["1", "3"], place);
            expect(res).toEqual({ok: true, noop: true, chapters: ["1", "3"]});
            const sent = calls.at(-1)!;
            expect(sent.method).toBe("moveChapters");
            expect(Value.Check(plotBeatsContract.methods.moveChapters.input, sent.input)).toBe(true);
        }
        expect(calls.at(-1)?.input).toEqual({chapterIds: ["1", "3"], appendRoot: true});
    });

    it("undo / redo 空栈返回 noop，成功时从 step.detail 带回批量章节列表", async () => {
        const {source, setUndoStep} = makeHarness();
        expect(await source.undo()).toEqual({ok: true, noop: true});
        setUndoStep({
            kind: "binder",
            label: "调整章序",
            origin: "chapter-outline",
            binder: {beforeXml: "<binder/>", afterXml: "<binder/>"},
            detail: {chapters: ["2", "5"]},
        });
        expect(await source.undo()).toEqual({ok: true, chapters: ["2", "5"]});
        expect(await source.redo()).toEqual({ok: true, chapters: ["2", "5"]});
    });
});
