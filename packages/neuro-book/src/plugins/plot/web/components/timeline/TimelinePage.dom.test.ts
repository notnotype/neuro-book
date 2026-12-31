/**
 * 时间轴标签（同名 .md，docs/specs/plot/timeline-worldlines-ui.md）接着真实的世界服务：按作品自己的历法落格、写时间、对账、分叉与换线，
 * 每一步都从界面点过去，再看世界里写成了什么。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {Calendar} from "@notnotype/nb-time";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick, reactive, ref, shallowRef} from "vue";
import type {Component} from "vue";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import type {CalendarDraftSlot, CalendarEditorProps, CanonReads} from "nbook/plugins/canon/shared/reads";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import type {SettingsService} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../../../backend/plugin";
import {descriptor} from "../../../plugin";
import {drafts} from "../../../testing/world";
import {createPlotAuthorClient} from "../../author";
import type {PlotAuthorClient} from "../../author";
import {createPlotBeatsSharedStore} from "../../beats/shared-store";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {newTimelineState} from "../../pages";
import {plotCatalogs} from "../../text";
import {newCalendarDraftSlot} from "../../timeline/calendar-keep";
import type {TimelineAsk, TimelineJumps} from "../../timeline/jumps";
import TimelinePage from "./TimelinePage.vue";

const ROYAL: Calendar = {
    version: 1, unit: "hour", hoursPerDay: 24, minutesPerHour: 60,
    months: [{id: "frost", name: "霜月", days: 30}, {id: "snow", name: "雪月", days: 30}],
    eras: [{id: "royal", name: "王历", start: 1}],
    periods: [{id: "dawn", name: "清晨", from: 5, to: 8}, {id: "night", name: "夜里", from: 20, to: 24 - 19}],
};
const values: Record<string, unknown> = {"nbook.canon/calendar": ROYAL, "nbook.canon/dayOne": {era: "royal", year: 612, month: "frost", day: 1}, "nbook.canon/fuzzyWords": null};
const settingsPlugin: PluginDefinition = {
    id: "nbook.settings",
    entries: [defineEntry({id: "project", location: "project", activationEvents: ["onStartup"], provides: [settingsKey], activate: () => ({
        services: [provideService(settingsKey, {get: (setting: {readonly key: string}) => values[setting.key] ?? null, onDidChange: () => () => undefined} as unknown as SettingsService)],
    })})],
};
const basis = {kind: "author"} as const;
const day = (n: number, extra: object = {}) => ({kind: "date" as const, era: "royal", year: 612, month: "frost", day: n, basis, ...extra});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: (() => void)[] = [];
const BEATS = ["feast", "knock", "letter", "duel", "rumour", "farewell"] as const;
type Beat = (typeof BEATS)[number];

beforeEach(async () => {
    // happy-dom 不排版，量出来都是 0；给一块够大的画布
    for (const [name, size] of [["clientWidth", 1200], ["clientHeight", 2000]] as const) {
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
        Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get: () => size});
        cleanups.push(() => (original === undefined ? Reflect.deleteProperty(HTMLElement.prototype, name) : Object.defineProperty(HTMLElement.prototype, name, original)));
    }
    tmp = await createTestTmpRoot("neuro-book-plot", "timeline-page");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="2"><chapter id="1" title="第一章"/></binder>');
});
afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    document.body.innerHTML = "";
    await rm(tmp, {recursive: true, force: true});
});

/** 六拍：晚宴第 1 天夜里、敲门第 3 天夜里、送信只有原话、决斗与敲门对不上、传闻没写时间、告别在敲门之后两天。 */
async function open(jumps: TimelineJumps = {}, editor?: Component<CalendarEditorProps>) {
    venue = await canonNodeWorld(tmp, {project: [settingsPlugin, definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    let reads: CanonReads | null = null;
    let client: PlotAuthorClient | null = null;
    await venue.window("mine", [{id: "test.timeline", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: canonReadsKey}], activate: (context) => {
        reads = context.services.require(canonReadsKey);
        client = createPlotAuthorClient(() => context.remote);
        return {};
    }}]}]);
    const other = await venue.window("other");
    const beat = (id: Beat, key: number, text: string, when: readonly object[]) => ({ref: {kind: "change" as const, id: `tmp:${id}`}, after: drafts.change(`tmp:${id}`, {kind: "chapter", chapter: "1", key}, {text, booked: false, ...(when.length === 0 ? {} : {when: when as never})})});
    const made = await publish(other.canon, [
        beat("feast", 1, "晚宴", [day(1, {period: "night"})]),
        beat("knock", 2, "敲门", [day(3, {period: "night", quote: "第三天夜里"})]),
        beat("letter", 3, "送信", [{kind: "quote", quote: "雪化的时候", basis}]),
        beat("duel", 4, "决斗", [day(20), {kind: "after", of: "tmp:knock", gap: {min: 50, max: 50, unit: "day"}, quote: "过了五十天", basis}]),
        beat("rumour", 5, "传闻", []),
        beat("farewell", 6, "告别", [day(25)]),
    ]);
    const ids = Object.fromEntries(BEATS.map((id) => [id, made[`tmp:${id}`]!])) as Record<Beat, string>;
    const store: PlotBeatsSharedStore = createPlotBeatsSharedStore(reads!, client!);
    cleanups.push(() => store.dispose());
    const state = reactive(newTimelineState());
    const ask = shallowRef<TimelineAsk | null>(null);
    const activeDocument = ref("");
    // 经一层宿主传：test-utils 会把直接给的属性包成响应式对象，里面的 ref 就被拆开了，产品里不会
    const given: CanonReads = editor === undefined ? reads! : {...reads!, CalendarEditor: editor};
    const calendar: CalendarDraftSlot = newCalendarDraftSlot();
    /** 编辑区只画活动标签：切走就是卸载，切回来是重新挂一个。 */
    const show = (): (() => void) => {
        const wrapper = mount(defineComponent({setup: () => () => h(TimelinePage, {reads: given, client: client!, beatsStore: store, state, jumps, ask, activeDocument, calendar})}), {
            global: {provide: provideText(testTextPort("zh-CN", {"nbook.plot": plotCatalogs}))},
            attachTo: document.body,
        });
        let shown = true;
        const hide = (): void => {
            if (shown) wrapper.unmount();
            shown = false;
        };
        cleanups.push(hide);
        return hide;
    };
    const hide = show();
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
    const until = <T>(check: () => T): Promise<T> => vi.waitFor(check, {timeout: 10_000, interval: 20});
    const shown = (selector: string): Promise<HTMLElement> => until(() => {
        const found = one(selector);
        expect(found, selector).not.toBeNull();
        return found!;
    });
    const click = async (selector: string): Promise<void> => {
        await until(() => expect(one<HTMLButtonElement>(selector)?.disabled ?? false, selector).toBe(false));
        (await shown(selector)).click();
    };
    const type = async (selector: string, text: string): Promise<void> => {
        const holder = await shown(selector);
        const input = holder instanceof HTMLInputElement ? holder : holder.querySelector("input")!;
        input.value = text;
        input.dispatchEvent(new Event("input", {bubbles: true}));
    };
    const whenOf = (id: Beat) => store.snapshot.value?.changes.find((change) => change.id === ids[id])?.when ?? [];
    await shown("[data-tl-canvas]");
    /** 别的窗口写一次，等这个窗口换上那一版。`when` 不给是加一条不相干的拍，给了是把这一拍的说法换成它。 */
    const elsewhere = async (id?: Beat, when: readonly object[] = []): Promise<void> => {
        const before = store.snapshot.value!.version;
        const {key: _key, ...current} = id === undefined ? {key: null} : {key: null, ...structuredClone(JSON.parse(JSON.stringify(store.snapshot.value!.changes.find((change) => change.id === ids[id])!)))};
        await publish(other.canon, [id === undefined ? beat("rumour", 9, "不相干的事", []) : {ref: {kind: "change", id: ids[id]}, after: {...current, when} as never}]);
        await until(() => expect(store.snapshot.value!.version).toBeGreaterThan(before));
        // 时间那一份读到同一版，画面才换
        await until(() => expect(one(".tlp-main")?.getAttribute("aria-busy")).toBe("false"));
    };
    const pick = async (text: string, role = "menuitem"): Promise<void> => {
        const found = await until(() => {
            const item = [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((option) => option.textContent!.trim() === text);
            expect(item, text).toBeDefined();
            return item!;
        });
        found.click();
    };
    return {ids, store, state, ask, activeDocument, one, until, shown, click, type, whenOf, reads: reads!, other: other.canon, elsewhere, pick, calendar, show, hide};
}

describe("时间轴", () => {
    it("有日子的落在画布上，别的按原因列在右栏；换成第 N 天只换写法", async () => {
        const page = await open();
        const feast = await page.shown(`[data-tl-beat="${page.ids.feast}"]`);
        expect(feast.textContent).toContain("晚宴");
        expect(feast.textContent).toContain("夜里");
        // 夜里跨过零点，仍只算在 1 日那一格
        const cells = [...document.querySelectorAll<HTMLElement>("[data-tl-cell]")].map((cell) => cell.textContent!.trim());
        expect(cells).toEqual(["1", "25"]);
        for (const id of ["knock", "letter", "duel", "rumour"] as const) expect(page.one(`[data-tl-beat="${page.ids[id]}"]`)).toBeNull();
        // 右栏首屏默认聚焦“这一拍”，点顶栏“没落格”入口钻入子层
        expect(page.one('[data-tl-side-enter="loose"]')).not.toBeNull();
        await page.click('[data-tl-side-enter="loose"]');
        await page.shown("[data-tl-side-back]");
        const group = (reason: string) => page.one(`[data-tl-loose="${reason}"]`)?.textContent ?? "";
        expect(group("quote")).toContain("雪化的时候");
        expect(group("conflict")).toContain("决斗");
        expect(group("conflict")).toContain("敲门");
        expect(group("none")).toContain("在「晚宴」和「告别」之间");

        feast.click();
        expect((await page.shown("[data-tl-beat-panel]")).textContent).toContain("王历 612 年霜月 1 日 夜里");
        await page.click('[data-tl-naming] [role="switch"], button[data-tl-naming]');
        await page.until(() => expect(page.one("[data-tl-beat-panel]")!.textContent).toContain("第 1 天 夜里"));
    });

    it("打一句中文就写上：先看落在哪，写上以后挪到画布，撤销回到没写", async () => {
        const page = await open();
        page.store.select(page.ids.rumour, "causal-net");
        page.state.side = "beat";
        await page.click("[data-tl-add-when]");
        await page.type("[data-tl-when-input]", "天晓得");
        await page.shown("[data-tl-unread]");
        await page.type("[data-tl-when-input]", "第十天清晨");
        await page.until(() => expect(page.one("[data-tl-landing]")!.textContent).toContain("霜月 10 日 清晨"));
        await page.click("[data-tl-save]");
        await page.shown(`[data-tl-beat="${page.ids.rumour}"]`);
        expect(page.whenOf("rumour")).toMatchObject([{kind: "date", month: "frost", day: 10, period: "dawn", quote: "第十天清晨"}]);

        await page.click("[data-tl-undo]");
        await page.until(() => expect(page.one(`[data-tl-beat="${page.ids.rumour}"]`)).toBeNull());
        expect(page.whenOf("rumour")).toEqual([]);
    });

    it("对账：写明差多少，照建议改一句就解开，原话留着；撤销以后又回来", async () => {
        const page = await open();
        await page.click("[data-tl-problems]");
        await page.click('[data-tl-problem="time-conflict"]');
        await page.shown("[data-tl-tear]");
        expect(page.one("[data-tl-ledger-title]")!.textContent).toMatch(/3 句话对不上，差 3[2-4] 天/u);
        const line = [...document.querySelectorAll<HTMLElement>(`[data-tl-line="${page.ids.duel}"]`)].find((item) => item.textContent!.includes("过了五十天"))!;
        const fix = line.querySelector<HTMLButtonElement>("[data-tl-fix]")!;
        expect(fix.textContent).toMatch(/改成 1[67] 天/u);
        fix.click();
        await page.shown(`[data-tl-beat="${page.ids.duel}"]`);
        expect(page.one("[data-tl-ledger]")).toBeNull();
        expect(page.whenOf("duel")).toMatchObject([{kind: "date", day: 20}, {kind: "after", quote: "过了五十天", gap: {unit: "day"}}]);

        await page.click("[data-tl-undo]");
        await page.until(() => expect(page.one("[data-tl-problems]")).not.toBeNull());
        expect(page.whenOf("duel")).toMatchObject([{}, {gap: {min: 50, max: 50}}]);
    });

    it("只有主线时没有世界线轨；倒回去以后换到新线，抹掉的那拍划掉留在原位，换回主线照旧", async () => {
        const page = await open();
        expect(page.one("[data-tl-rail]")).toBeNull();
        page.store.select(page.ids.farewell, "causal-net");
        page.state.side = "beat";
        await page.click("[data-tl-beat-fork]");
        await page.until(() => expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(1));
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].at(-1)!.click();
        await page.type("[data-tl-fork-name]", "第二次的清晨");
        await page.click("[data-tl-fork-cut] input, input[data-tl-fork-cut], [data-tl-fork-cut]");
        await page.until(() => expect(document.querySelectorAll('[role="option"]').length).toBeGreaterThan(1));
        [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent!.includes("敲门"))!.click();
        await page.click("[data-tl-fork-save]");
        await page.shown("[data-tl-rail]");
        await page.until(() => expect(page.reads.line.value).not.toBe(""));
        const line = page.store.snapshot.value!.lines[0]!;
        expect(line).toMatchObject({name: "第二次的清晨", type: "rollback", cut: page.ids.knock, trigger: page.ids.farewell});
        await page.until(() => expect(page.one(`[data-tl-beat="${page.ids.farewell}"]`)?.className).toContain("is-ghost"));

        await page.click('[data-tl-rail-line="main"]');
        await page.until(() => expect(page.one(`[data-tl-beat="${page.ids.farewell}"]`)?.className).not.toContain("is-ghost"));
    });

    it("开着的章讲的是别的线：说出来，能换过去；命令要看的拍不在时说找不到", async () => {
        const page = await open();
        page.activeDocument.value = "project://manuscripts.binder/1-第一章.md";
        expect(page.one("[data-tl-chapter-line]")).toBeNull();
        const made = await publish((await venue!.window("third")).canon, [{ref: {kind: "change", id: "tmp:fork"}, after: drafts.change("tmp:fork", {kind: "chapter", chapter: "1", key: 7}, {text: "如果没开门", nature: "fork", fork: {line: "tmp:line", name: "没开门", parent: "main", cut: page.ids.knock, type: "if"}} as never)}]);
        await page.shown(`[data-tl-rail-line="${made["tmp:line"]}"]`);
        await page.click(`[data-tl-rail-line="${made["tmp:line"]}"]`);
        await page.until(() => expect(page.one("[data-tl-chapter-line]")?.textContent ?? "").toContain("第 1 章讲的是主线"));
        await page.click("[data-tl-chapter-switch]");
        await page.until(() => expect(page.one("[data-tl-chapter-line]")).toBeNull());

        page.ask.value = {beat: "gone"};
        await page.until(() => expect(page.one("[data-tl-notice]")?.textContent ?? "").toContain("找不到这条节拍"));
    });

    it("正在改一句时别处写入：编辑框与打过的字都在；那一句被别处改掉时说出来，写上是另加一句", async () => {
        const page = await open();
        page.store.select(page.ids.knock, "causal-net");
        page.state.side = "beat";
        await page.click("[data-tl-statement-menu]");
        await page.pick("改");
        await page.type("[data-tl-when-input]", "第十天清晨");
        const input = page.one("[data-tl-when-input]")!;

        await page.elsewhere();
        expect(page.one("[data-tl-when-input]")).toBe(input);
        expect((input as HTMLInputElement).value).toBe("第十天清晨");
        expect(page.one("[data-tl-when-gone]")).toBeNull();

        // 别处在前面插了一句、又把正在改的这一句换掉
        await page.elsewhere("knock", [{kind: "quote", quote: "雨停以后", basis}, day(4, {quote: "第四天"})]);
        await page.shown("[data-tl-when-gone]");
        expect(page.one("[data-tl-when-input]")).toBe(input);
        expect((input as HTMLInputElement).value).toBe("第十天清晨");
        await page.until(() => expect(page.one("[data-tl-landing]")!.textContent).not.toBe(""));
        await page.click("[data-tl-save]");
        await page.until(() => expect(page.one("[data-tl-when-input]")).toBeNull());
        expect(page.whenOf("knock")).toMatchObject([{quote: "雨停以后"}, {day: 4}, {day: 10, period: "dawn", quote: "第十天清晨"}]);
    });

    it("在对账里改一句时别处写入：编辑框与字都在；这一处被别处解开也不收走，关上编辑才收起", async () => {
        const page = await open();
        await page.click("[data-tl-problems]");
        await page.click('[data-tl-problem="time-conflict"]');
        await page.shown("[data-tl-tear]");
        const line = [...document.querySelectorAll<HTMLElement>(`[data-tl-line="${page.ids.duel}"]`)].find((item) => item.textContent!.includes("过了五十天"))!;
        line.querySelector<HTMLButtonElement>("[data-tl-edit]")!.click();
        await page.type("[data-tl-when-input]", "敲门之后十七天");
        const input = page.one("[data-tl-when-input]")!;

        await page.elsewhere();
        expect(page.one("[data-tl-when-input]")).toBe(input);
        expect((input as HTMLInputElement).value).toBe("敲门之后十七天");
        await page.shown("[data-tl-tear]");

        await page.elsewhere("duel", [day(20)]);
        await page.until(() => expect(page.one("[data-tl-ledger-title]")!.textContent).toBe("这一处已经对上了"));
        await page.shown("[data-tl-when-gone]");
        expect(page.one("[data-tl-when-input]")).toBe(input);
        expect((input as HTMLInputElement).value).toBe("敲门之后十七天");
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await page.until(() => expect(page.one("[data-tl-ledger]")).toBeNull());
    });

    it("改分叉：没动过的一项都不写；带过去的值全去掉就存成空的，别的条目的留着；只改带过去的值关窗也会问", async () => {
        const page = await open();
        const panel = {type: "nbook.canon.panel", version: 1, enabled: true, fields: {裂纹: 3, 次数: 1}, declared: [{id: "裂纹", label: "星核裂纹", kind: "number", carry: true}, {id: "次数", label: "回溯次数", kind: "number", carry: true}]};
        const person = (id: string, name: string) => ({id: `tmp:${id}`, type: "nbook.canon.person", parent: null, folder: "人物", order: 1, init: {name, aliases: [], summary: "", text: [], data: {panel}}}) as never;
        const people = await publish(page.other, [person("xia", "星瑕"), person("jin", "星瑾")]);
        const [xia, jin] = [people["tmp:xia"]!, people["tmp:jin"]!];
        const stored = [{entry: xia, path: "panel.裂纹"}, {entry: jin, path: "panel.次数"}];
        const fork = (id: string, key: number, extra: object) => ({ref: {kind: "change" as const, id: `tmp:${id}`}, after: drafts.change(`tmp:${id}`, {kind: "chapter", chapter: "1", key}, {text: id, nature: "fork", fork: {line: `tmp:${id}-line`, parent: "main", cut: page.ids.knock, ...extra}} as never)});
        const made = await publish(page.other, [
            fork("back", 7, {name: "第二遍", type: "rollback", trigger: page.ids.farewell, who: xia, back: {min: 8, unit: "hour"}, carry: stored}),
            fork("dream", 8, {name: "梦里", type: "dream", who: xia, carry: [stored[1]]}),
        ]);
        const saved = (id: string) => page.store.snapshot.value!.lines.find((item) => item.id === made[`tmp:${id}-line`]);
        const edit = async (id: string): Promise<void> => {
            await page.click(`[data-tl-rail-line="${made[`tmp:${id}-line`]}"]`);
            await page.until(() => expect(page.reads.line.value).toBe(made[`tmp:${id}-line`]));
            await page.click("[data-tl-rail-edit]");
            await page.shown("[data-tl-fork-name]");
        };
        const save = async (): Promise<void> => {
            await page.click("[data-tl-fork-save]");
            await page.until(() => expect(page.one("[data-tl-fork-name]")).toBeNull());
        };

        await edit("dream");
        await page.type("[data-tl-fork-name]", "长梦");
        await save();
        expect(saved("dream")).toMatchObject({name: "长梦", type: "dream", who: xia, carry: [stored[1]]});

        await edit("back");
        await page.type("[data-tl-fork-name]", "第三遍");
        await save();
        expect(saved("back")).toMatchObject({name: "第三遍", who: xia, trigger: page.ids.farewell, back: {min: 8, unit: "hour"}, carry: stored});
        expect(saved("back")!.back).not.toHaveProperty("max");

        await edit("back");
        const box = await page.until(() => {
            const found = [...document.querySelectorAll<HTMLElement>("[data-tl-fork-carry] label")].find((label) => label.textContent!.includes("星核裂纹"));
            expect(found).toBeDefined();
            return found!;
        });
        (box.querySelector<HTMLElement>('input, [role="checkbox"]') ?? box).click();
        await nextTick();
        // 只动了这一项：关窗先问，选接着改
        [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent!.trim() === "取消")!.click();
        const asking = await page.shown('[role="alertdialog"]');
        [...asking.querySelectorAll("button")].find((button) => button.textContent!.trim() === "继续编辑")!.click();
        await page.until(() => expect(page.one('[role="alertdialog"]')).toBeNull());
        await save();
        expect(saved("back")).toMatchObject({who: xia, carry: [stored[1]]});
    });

    it("从对账打开改分叉：焦点就在倒回多久上", async () => {
        const page = await open();
        const made = await publish(page.other, [{ref: {kind: "change", id: "tmp:back"}, after: drafts.change("tmp:back", {kind: "chapter", chapter: "1", key: 7}, {text: "倒回", nature: "fork", fork: {line: "tmp:line", name: "第二遍", parent: "main", cut: page.ids.knock, type: "rollback", trigger: page.ids.farewell, back: {min: 90, max: 90, unit: "day"}}} as never)}]);
        await page.click(`[data-tl-rail-line="${made["tmp:line"]}"]`);
        await page.click("[data-tl-problems]");
        await page.click('[data-tl-problem="fork-time-mismatch"]');
        await page.click("[data-tl-ledger-fork]");
        await page.until(() => expect((document.activeElement as HTMLInputElement | null)?.value).toBe("90"));
        expect(document.activeElement!.closest("[data-tl-fork-back]")).not.toBeNull();
    });

    it("建分叉与改分叉：四态卡片键盘漫游、结构摘要联动、全选抄入未讲拍并编辑收束回母线", async () => {
        const page = await open();
        // 加一拍排在后面但还没讲进章节的拍，验证切口之后的未讲拍预览与全选抄入
        const extra = await publish(page.other, [{
            ref: {kind: "change", id: "tmp:untold"},
            after: drafts.change("tmp:untold", {kind: "chapter", chapter: "1", key: 7}, {text: "远行", booked: false, told: []}),
        }]);
        await page.until(() => expect(page.store.snapshot.value!.changes.some((c) => c.id === extra["tmp:untold"])).toBe(true));

        await page.click("button[data-tl-fork]");
        await page.shown("[data-tl-fork]");
        // 普通打开时初始焦点落在名字输入框上，不在左侧类型选卡上
        await page.until(() => expect(document.activeElement?.closest("[data-tl-fork-name]") ?? document.activeElement?.getAttribute("data-tl-fork-name")).not.toBeNull());

        // 四种分叉类型切换与 radiogroup 键盘方向键漫游
        const tile = (kind: "rollback" | "branch" | "dream" | "if") =>
            page.one<HTMLButtonElement>(`[data-testid="tl-fork-${kind}"]`)!;
        expect(tile("branch").getAttribute("aria-checked")).toBe("true");
        tile("branch").dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
        await page.until(() => expect(tile("dream").getAttribute("aria-checked")).toBe("true"));
        expect(page.one("[data-tl-fork-summary]")!.textContent).toContain("梦境线");

        tile("dream").dispatchEvent(new KeyboardEvent("keydown", {key: "End", bubbles: true}));
        await page.until(() => expect(tile("if").getAttribute("aria-checked")).toBe("true"));
        expect(page.one("[data-tl-fork-summary]")!.textContent).toContain("IF 线");

        tile("if").dispatchEvent(new KeyboardEvent("keydown", {key: "Home", bubbles: true}));
        await page.until(() => expect(tile("rollback").getAttribute("aria-checked")).toBe("true"));
        expect(page.one("[data-tl-fork-trigger]")).not.toBeNull();

        // 切回分支新建：选切口拍、全选未讲拍并建出新线
        await page.click('[data-testid="tl-fork-branch"]');
        expect(page.one("[data-tl-fork-trigger]")).toBeNull();
        await page.type("[data-tl-fork-name]", "雪夜另行");
        await page.click("[data-tl-fork-cut] input, input[data-tl-fork-cut], [data-tl-fork-cut]");
        await page.until(() => expect(document.querySelectorAll('[role="option"]').length).toBeGreaterThan(1));
        [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent!.includes("晚宴"))!.click();

        const untoldSet = await page.shown("[data-tl-fork-untold]");
        const selectAllBtn = [...untoldSet.querySelectorAll("button")].find((btn) => btn.textContent!.trim() === "全选")!;
        selectAllBtn.click();
        await page.until(() => expect(page.one("[data-tl-fork-summary]")!.textContent).toContain("未讲设想"));

        await page.click("[data-tl-fork-save]");
        await page.until(() => expect(page.one("[data-tl-fork]")).toBeNull());
        const created = page.store.snapshot.value!.lines.find((item) => item.name === "雪夜另行")!;
        expect(created).toMatchObject({name: "雪夜另行", type: "branch", cut: page.ids.feast});

        // 在这条分支线上记一拍已排先后的本线节拍，再打开“改分叉”将收尾方式设为“回到原来的线”
        const childMade = await publish(page.other, [{
            ref: {kind: "change", id: "tmp:rejoin"},
            after: drafts.change("tmp:rejoin", {kind: "chapter", chapter: "1", key: 8, line: created.id}, {text: "雪停归来", line: created.id}),
        }]);
        const childBeatId = childMade["tmp:rejoin"]!;
        await page.until(() => expect(page.store.snapshot.value!.changes.some((c) => c.id === childBeatId)).toBe(true));

        await page.shown("[data-tl-rail-edit]");
        await page.click("[data-tl-rail-edit]");
        await page.shown("[data-tl-fork-end]");
        expect(page.one("[data-tl-fork-cut]")).toBeNull();

        const returnRadio = [...document.querySelectorAll<HTMLElement>('[data-tl-fork-end] [role="radio"]')].find((el) =>
            el.textContent!.includes("回到原来的线"),
        )!;
        returnRadio.click();
        await page.shown("[data-tl-fork-end-at]");
        await page.click("[data-tl-fork-end-at] input, input[data-tl-fork-end-at], [data-tl-fork-end-at]");
        // 收束拍只列出本线自己的已排节拍，不混入母线切口之前的共同过去拍
        await page.until(() => expect(document.querySelectorAll('[role="option"]').length).toBe(1));
        expect(document.querySelector<HTMLElement>('[role="option"]')!.textContent).toContain("雪停归来");
        document.querySelector<HTMLElement>('[role="option"]')!.click();
        await page.until(() => expect(page.one("[data-tl-fork-summary]")!.textContent).toContain("回到原来的线"));

        await page.click("[data-tl-fork-save]");
        await page.until(() => expect(page.one("[data-tl-fork]")).toBeNull());
        const updated = page.store.snapshot.value!.lines.find((item) => item.id === created.id)!;
        expect(updated.end).toBe("return");
        expect(updated.endAt).toBe(childBeatId);
    });

    it("没存的历法草稿：切走标签再回来仍开着历法；要离开时翻出来；没有草稿就回时间轴", async () => {
        // 编辑器自己怎样留、怎样问在 CalendarEditor 的测试里；这里只看页面把同一份交给它、照它开关
        const Editor = defineComponent({name: "FakeCalendarEditor", props: ["keep"], setup: (props: {keep: CalendarDraftSlot}) => () => h("button", {"data-test-calendar": "", onClick: () => (props.keep.draft = {})}, props.keep.draft === null ? "没改" : "改了")}) as unknown as Component<CalendarEditorProps>;
        const page = await open({}, Editor);
        await page.click("[data-tl-calendar]");
        await page.click("[data-test-calendar]");
        expect(page.calendar.draft).not.toBeNull();
        page.hide();
        expect(page.one("[data-test-calendar]")).toBeNull();
        const hide = page.show();
        expect((await page.shown("[data-test-calendar]")).textContent).toBe("改了");
        hide();

        page.calendar.draft = null;
        page.show();
        await page.shown("[data-tl-canvas]");
        expect(page.one("[data-test-calendar]")).toBeNull();
        page.calendar.asking = true;
        await page.shown("[data-test-calendar]");
    });
});
