/**
 * 细纲页的“写正文”（docs/specs/plot/author-ui.md 输出 40）：真实的世界服务与面板，写作插件那一侧用一份手动拨的状态代替（它的行为在
 * `writing/web/session.test.ts`，两边接在一起由 `e2e/chapter-write.e2e.ts` 走）。
 */

import {describe, expect, it} from "vitest";
import {computed, ref, shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {ChapterDraft, ChapterDraftState, ChapterProse} from "nbook/plugins/inline-ai/shared/contracts";

import {chapterFile, chapterPlotVenue, pickMenu, seed, setupWorld, show, WAIT} from "../testing/chapter-plot";
import {parseBinderChapterId} from "./chapter-address";
import type {ChapterWriting} from "./chapter-write";

chapterPlotVenue();

const STATE: ChapterDraftState = {id: "run-1", phase: "writing", text: "", cut: false, unchecked: false, replaces: false, joined: false, request: "", version: 1, versions: 1, busy: false, confirming: false, failure: null};

function desk() {
    const state = shallowRef<ChapterDraftState | null>(null);
    const prose = shallowRef<ChapterProse | null>({empty: true, beats: new Set()});
    const enabled = ref(true);
    const started: unknown[] = [];
    const opened: string[] = [];
    /** 打开这一章的结果，由用例给。 */
    const opening = {file: true, show: async (_chapter: string): Promise<boolean> => true};
    const writing: ChapterWriting = {
        enabled,
        open: (address) => shallowRef<ChapterDraft>({
            state,
            prose: computed(() => (address.value === null ? null : prose.value)),
            start: async (request) => void started.push([parseBinderChapterId(address.value), request]),
            stop: async () => undefined, step: () => undefined, again: async () => undefined, accept: async () => true, cancelConfirm: () => undefined, reject: async () => undefined, details: () => undefined,
        }),
        addressOf: async (chapter) => (opening.file ? chapterFile(chapter) : null),
        show: async (chapter) => {
            opened.push(chapter);
            return opening.show(chapter);
        },
    };
    return {writing, state, prose, enabled, started, opened, opening};
}

async function outline(venue: ReturnType<typeof desk>) {
    const world = await setupWorld();
    const ids = await seed(world.other);
    const shown = show(world, "2", undefined, null, venue.writing);
    await waitUntil("节拍读到了", () => shown.items().length === 3, WAIT);
    await shown.go("outline");
    const button = () => shown.wrapper.find<HTMLButtonElement>("[data-cheat-next='prose']");
    const line = (): string | undefined => (shown.wrapper.find("[data-cheat-write]").exists() ? shown.wrapper.get("[data-cheat-write]").attributes("data-cheat-write") : undefined);
    await waitUntil("能写了", () => button().exists(), WAIT);
    return {...shown, ids, button, line};
}

describe("细纲页写正文", () => {
    it("点了就写，字数用作者定过的；写着、写好时按钮收起、左边说到了哪一步；写过一部分叫“继续写正文”，都写进去了就不再给", async () => {
        const venue = desk();
        const {wrapper, ids, button, line} = await outline(venue);
        expect(button().text()).toBe("写正文");
        await button().trigger("click");
        expect(venue.started).toEqual([["2", {targetWords: null, review: false}]]);
        expect(venue.opened).toEqual([]);

        venue.state.value = STATE;
        await waitUntil("正在写", () => line() === "writing" && !button().exists());
        venue.state.value = {...STATE, phase: "reviewing", text: "雨停了。"};
        await waitUntil("在审", () => line() === "reviewing");
        venue.state.value = {...STATE, phase: "ready", text: "雨停了。"};
        await waitUntil("写好了", () => line() === "ready" && !button().exists());
        venue.state.value = {...STATE, phase: "ready", failure: {text: {kind: "text", ns: "nbook.plot", key: "cheat.write.failed"}, settings: null, copy: false}};
        await waitUntil("没写成", () => line() === "failed");

        venue.state.value = null;
        venue.prose.value = {empty: false, beats: new Set([ids["tmp:b2"]!])};
        await waitUntil("接着写", () => button().exists() && button().text() === "继续写正文");
        venue.prose.value = {empty: false, beats: new Set([ids["tmp:b2"]!, ids["tmp:b3"]!, ids["tmp:b4"]!])};
        await waitUntil("都写了", () => line() === "done" && !button().exists());
        // 收下的那一稿又从正文里撤掉了：回到能写。
        venue.prose.value = {empty: true, beats: new Set()};
        await waitUntil("又能写了", () => button().exists() && button().text() === "写正文");
        expect(wrapper.find("[data-cheat-write]").exists()).toBe(false);
    });

    it("“写完再审修”在旁边的小箭头里；作者选了纯手搓就没有入口", async () => {
        const venue = desk();
        const {wrapper, button} = await outline(venue);
        await pickMenu(wrapper.get("[data-cheat-write-ways]").element, "写完再审修");
        expect(venue.started).toEqual([["2", {targetWords: null, review: true}]]);
        venue.enabled.value = false;
        await waitUntil("收起了", () => !button().exists() && !wrapper.find("[data-cheat-write-ways]").exists());
    });

    it("稿纸开着别的文件时先打开这一章，正文读到了才开始；打不开就说没有正文文件，之后自己打开它也不会突然写起来", async () => {
        const venue = desk();
        const {activeDocument, button, line} = await outline(venue);
        activeDocument.value = "project://notes/随笔.md";
        venue.opening.show = async () => false;
        await waitUntil("还能写", () => button().exists());
        await button().trigger("click");
        await waitUntil("说没有文件", () => line() === "no-file");
        activeDocument.value = chapterFile("2");
        await waitUntil("还能点", () => button().exists());
        expect(venue.opened).toEqual(["2"]);
        expect(venue.started).toEqual([]);

        activeDocument.value = "project://notes/随笔.md";
        // 停在别处也认得出这一章有稿在等：不给按钮，免得多开一次。
        venue.state.value = {...STATE, phase: "ready", text: "雨停了。"};
        await waitUntil("等收下", () => line() === "ready" && !button().exists());
        venue.state.value = null;
        await waitUntil("又能写了", () => button().exists());
        venue.prose.value = null;
        venue.opening.show = async () => {
            activeDocument.value = chapterFile("2");
            return true;
        };
        await button().trigger("click");
        await waitUntil("开了这一章", () => activeDocument.value === chapterFile("2"));
        expect(venue.started).toEqual([]);
        venue.prose.value = {empty: true, beats: new Set()};
        await waitUntil("开始写", () => venue.started.length === 1);
        expect(venue.started).toEqual([["2", {targetWords: null, review: false}]]);
    });
});
