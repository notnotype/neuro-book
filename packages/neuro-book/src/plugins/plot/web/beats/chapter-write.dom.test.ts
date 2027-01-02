/**
 * 细纲页的“写正文”（docs/specs/plot/author-ui.md 输出 40）：真实的世界服务与面板，写作插件那一侧用一份手动拨的状态代替（它的行为在
 * `writing/web/session.test.ts`，两边接在一起由 `e2e/chapter-write.e2e.ts` 走）。
 */

import {describe, expect, it} from "vitest";
import {computed, ref, shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {BeatInProse, ChapterDraft, ChapterDraftApplied, ChapterDraftState, ChapterDraftVersion, ChapterMatched, ChapterMatching, ChapterProse} from "nbook/plugins/inline-ai/shared/contracts";

import {publish} from "nbook/plugins/canon/testing/world-fixtures";

import {MARK_IDS} from "../../shared/declarations";
import {chapterFile, chapterPlotVenue, pickMenu, seed, setupWorld, show, WAIT, writeProse} from "../testing/chapter-plot";
import {parseBinderChapterId} from "./chapter-address";
import type {ChapterWriting} from "./chapter-write";

chapterPlotVenue();

const STATE: ChapterDraftState = {id: "run-1", phase: "writing", text: "", cut: false, unchecked: false, covers: null, joinsAfter: null, request: "", version: 1, busy: false, requestWithheld: false, failure: null};

function desk() {
    const state = shallowRef<ChapterDraftState | null>(null);
    const prose = shallowRef<ChapterProse | null>({empty: true});
    /** 写作插件说要不要先对上正文；`asked` 是交给它看的节拍。 */
    const matching = shallowRef<ChapterMatching | null>(null);
    const asked = shallowRef<readonly BeatInProse[]>([]);
    const result = shallowRef<ChapterMatched | null>(null);
    const matched: string[] = [];
    const versions = shallowRef<readonly ChapterDraftVersion[] | null>([]);
    const undecided = shallowRef(false);
    const applied = shallowRef<ChapterDraftApplied | null>(null);
    const enabled = ref(true);
    const started: unknown[] = [];
    const opened: string[] = [];
    /** 打开这一章的结果，与点了“写正文”以后是不是真的写起来，由用例给。 */
    const opening = {file: true, writes: false, show: async (_chapter: string): Promise<boolean> => true};
    const writing: ChapterWriting = {
        enabled,
        open: (address) => shallowRef<ChapterDraft>({
            state,
            prose: computed(() => (address.value === null ? null : prose.value)),
            matching: (beats) => {
                asked.value = beats;
                return matching.value;
            },
            matched: result,
            match: async () => void matched.push(parseBinderChapterId(address.value) ?? ""),
            start: async (request) => {
                started.push([parseBinderChapterId(address.value), request]);
                if (opening.writes) state.value = STATE;
            },
            stop: async () => undefined, again: async () => undefined, versions, touched: () => undefined, read: async () => null, viewing: shallowRef(null), view: () => undefined, undecided,
            use: async () => ({status: "busy"}), using: shallowRef(null), applied, asking: shallowRef(null), answer: async () => null, reject: async () => undefined, dismiss: async () => undefined, details: () => undefined,
        }),
        addressOf: async (chapter) => (opening.file ? chapterFile(chapter) : null),
        show: async (chapter) => {
            opened.push(chapter);
            return opening.show(chapter);
        },
        openSettings: () => undefined,
    };
    return {writing, versions, undecided, applied, state, prose, matching, asked, result, matched, enabled, started, opened, opening};
}

async function onBeats(venue: ReturnType<typeof desk>) {
    const world = await setupWorld();
    const ids = await seed(world.other);
    await writeProse("正文里的一句。\n");
    const shown = show(world, "2", undefined, null, venue.writing);
    await waitUntil("节拍读到了", () => shown.items().length === 3, WAIT);
    /** 这几条写进了正文（程序对上的），或又从正文里没了。 */
    const settle = async (beats: readonly string[], source: "chapter" | "outline", more: object = {}): Promise<void> => {
        // 世界还没读到那一句时会拒收，读到了再写。
        await waitUntil("写进去了", () => publish(world.other.canon, beats.map((id) => {
            const change = shown.store.snapshot.value!.changes.find((item) => item.id === id)!;
            const {id: telling, quote: _quote, ...old} = change.told[0]!;
            const mark = {kind: MARK_IDS.matched, version: 1, ...(source === "chapter" ? {} : {off: {chapter: "2", quote: "正文里的一句。", at: 1}}), ...more};
            return {ref: {kind: "change" as const, id}, after: {...change, told: [{...old, source, marks: [mark], ...(source === "chapter" ? {id: telling, quote: "正文里的一句。"} : {})}]}};
        })).then(() => true, () => false), WAIT);
    };
    const button = () => shown.wrapper.find<HTMLButtonElement>("[data-cheat-next='prose']");
    const line = (): string | undefined => (shown.wrapper.find("[data-cheat-write]").exists() ? shown.wrapper.get("[data-cheat-write]").attributes("data-cheat-write") : undefined);
    await waitUntil("能写了", () => button().exists(), WAIT);
    return {...shown, ids, settle, button, line};
}

describe("节拍页写正文", () => {
    it("点了就写，字数用作者定过的；写着、写好时按钮收起、左边说到了哪一步；写过一部分叫“继续写正文”，都写进去了就不再给", async () => {
        const venue = desk();
        const {wrapper, ids, settle, button, line} = await onBeats(venue);
        const beats = [ids["tmp:b2"]!, ids["tmp:b3"]!, ids["tmp:b4"]!];
        expect(button().text()).toBe("写正文");
        venue.opening.writes = true;
        await button().trigger("click");
        expect(venue.started).toEqual([["2", {targetWords: null, review: false, instruction: ""}]]);
        expect(venue.opened).toEqual([]);

        venue.state.value = STATE;
        await waitUntil("翻到稿子页", () => wrapper.find("[data-prose-stop]").exists());
        await wrapper.get("[data-tab-value='beats']").trigger("click");
        await waitUntil("正在写", () => line() === "writing" && !button().exists());
        venue.state.value = {...STATE, phase: "reviewing", text: "雨停了。"};
        await waitUntil("在审", () => line() === "reviewing");
        venue.undecided.value = true;
        venue.state.value = {...STATE, phase: "ready", text: "雨停了。"};
        // 在节拍页上说写好了，给一条去“稿子”页的路。
        await waitUntil("写好了", () => line() === "ready" && !button().exists());
        expect(wrapper.get("[data-cheat-next='prose-page']").text()).toBe("看稿子");
        venue.undecided.value = false;
        venue.state.value = {...STATE, phase: "ready", failure: {text: {kind: "text", ns: "nbook.plot", key: "cheat.write.noFile"}, settings: null, copy: false}};
        await waitUntil("没写成", () => line() === "failed");

        venue.state.value = null;
        venue.prose.value = {empty: false};
        await settle(beats.slice(0, 1), "chapter");
        await waitUntil("接着写", () => button().exists() && button().text() === "继续写正文");
        await settle(beats.slice(1), "chapter");
        await waitUntil("都写了", () => line() === "done" && !button().exists(), WAIT);
        // 那几句又从正文里没了：回到能写。
        venue.prose.value = {empty: true};
        await settle(beats, "outline");
        await waitUntil("又能写了", () => button().exists() && button().text() === "写正文", WAIT);
        expect(venue.asked.value).toEqual(beats.map((id) => ({id, written: false, retired: true, stuck: false})));
        expect(wrapper.find("[data-cheat-write]").exists()).toBe(false);
    });

    it("正文里有没对过的字：主按钮是“对上正文”，“继续写正文”放进旁边；正在对时没有按钮；没对成的说原因", async () => {
        const venue = desk();
        venue.prose.value = {empty: false};
        const {wrapper, button, line} = await onBeats(venue);
        const main = () => wrapper.find<HTMLButtonElement>("[data-cheat-next='match']");
        venue.matching.value = {phase: "needed", failure: null};
        await waitUntil("要对", () => main().exists() && main().text() === "对上正文" && line() === "unmatched");
        await main().trigger("click");
        expect([venue.matched, venue.started]).toEqual([["2"], []]);

        venue.matching.value = {phase: "running", failure: null};
        await waitUntil("正在对", () => line() === "matching" && !main().exists() && !button().exists());
        venue.matching.value = {phase: "needed", failure: {text: {kind: "text", ns: "nbook.plot", key: "cheat.write.noFile"}, settings: null, copy: false}};
        await waitUntil("没对成", () => line() === "match-failed" && main().exists());
        expect(wrapper.get("[data-cheat-write]").text()).toBe("上次没对成：这一章还没有正文文件，先在目录里新建");
        await pickMenu(wrapper.get("[data-cheat-write-ways]").element, "继续写正文");
        expect(venue.started).toEqual([["2", {targetWords: null, review: false, instruction: ""}]]);

        // 对过了还有没认出来的：照常接着写，要再对一次的放在旁边。
        venue.matching.value = null;
        await waitUntil("接着写", () => button().exists() && button().text() === "继续写正文");
        await pickMenu(wrapper.get("[data-cheat-write-ways]").element, "对上正文");
        expect(venue.matched).toEqual(["2", "2"]);
    });

    it("对完了：底栏写着对上几条，旁边能撤回；有设定变化没生效的，都写到了也留着再试一次", async () => {
        const venue = desk();
        venue.prose.value = {empty: false};
        const {wrapper, ids, settle, line} = await onBeats(venue);
        const undone: string[] = [];
        const say = (key: string) => ({kind: "text" as const, ns: "nbook.plot", key});
        venue.result.value = {run: "m", text: say("cheat.write.done"), stuck: false, undoing: false, undo: async () => void undone.push("m")};
        await waitUntil("说了", () => line() === "matched");
        expect(wrapper.get("[data-cheat-write]").text()).toBe("节拍都写进正文了");
        const undo = wrapper.get<HTMLButtonElement>("[data-cheat-undo-match]");
        expect(undo.text()).toBe("撤回对上");
        await undo.trigger("click");
        expect(undone).toEqual(["m"]);
        venue.result.value = null;
        await waitUntil("照旧写条数", () => line() === undefined && wrapper.find("[data-cheat-count]").exists());

        await settle([ids["tmp:b2"]!, ids["tmp:b3"]!, ids["tmp:b4"]!], "chapter");
        await waitUntil("都写了", () => line() === "done", WAIT);
        await settle([ids["tmp:b2"]!], "chapter", {dropped: [{at: 0, patch: {}}]});
        await waitUntil("有没生效的", () => line() === "stuck", WAIT);
        expect(wrapper.get("[data-cheat-write]").text()).toBe("1 条节拍的设定变化没生效");
        const retry = wrapper.get("[data-cheat-next='match']");
        expect([retry.text(), wrapper.find("[data-cheat-write-ways]").exists()]).toEqual(["再试一次", false]);
        await retry.trigger("click");
        expect(venue.matched).toEqual(["2"]);
    });

    it("作者选了纯手搓就没有入口", async () => {
        const venue = desk();
        const {wrapper, button} = await onBeats(venue);
        expect(wrapper.find("[data-cheat-prewrite]").exists()).toBe(true);
        venue.enabled.value = false;
        await waitUntil("收起了", () => !button().exists() && !wrapper.find("[data-cheat-prewrite]").exists());
    });

    it("稿纸开着别的文件时先打开这一章，正文读到了才开始；打不开就说没有正文文件，之后自己打开它也不会突然写起来", async () => {
        const venue = desk();
        const {activeDocument, button, line} = await onBeats(venue);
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
        venue.undecided.value = true;
        await waitUntil("等作者定", () => line() === "ready" && !button().exists());
        venue.undecided.value = false;
        await waitUntil("又能写了", () => button().exists());
        venue.prose.value = null;
        venue.opening.show = async () => {
            activeDocument.value = chapterFile("2");
            return true;
        };
        await button().trigger("click");
        await waitUntil("开了这一章", () => activeDocument.value === chapterFile("2"));
        expect(venue.started).toEqual([]);
        venue.prose.value = {empty: true};
        await waitUntil("开始写", () => venue.started.length === 1);
        expect(venue.started).toEqual([["2", {targetWords: null, review: false, instruction: ""}]]);
    });
});
