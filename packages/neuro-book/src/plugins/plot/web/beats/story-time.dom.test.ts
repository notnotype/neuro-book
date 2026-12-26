/**
 * 因果网、章节编排与时间轴共用的拍工作区按作品自己的历法算时间（docs/specs/canon/time.md 输出 8、19、20）：历法、第 1 天与词表
 * 从真实的世界服务读到，改了以后重读。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {Calendar} from "@notnotype/nb-time";
import {afterEach, beforeEach, describe, expect, it} from "vitest";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import type {SettingsService} from "nbook/shared/settings";

import {joinSceneHints} from "../../core/beats/read";
import {plotProjectPlugin} from "../../backend/plugin";
import {descriptor} from "../../plugin";
import {drafts} from "../../testing/world";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import {createPlotBeatsSharedStore} from "./shared-store";
import {buildBeatIndex, buildWorldView, solveBeatTimes, type BeatState} from "./story-beat-model";
import {parseTimeInput} from "./story-beat-time-input";

/** 一天 48 小时、一年两个月的历法：按公历算的话，每一处都会算出别的结果。 */
const ROYAL: Calendar = {
    version: 1,
    unit: "hour",
    hoursPerDay: 48,
    minutesPerHour: 60,
    months: [{id: "frost", name: "霜月", days: 30}, {id: "snow", name: "雪月", days: 30}],
    eras: [{id: "royal", name: "王历", start: 1}],
    periods: [{id: "late", name: "长夜", from: 40, to: 4}],
};
const FIRST = {era: "royal", year: 612, month: "frost", day: 29};
const basis = {kind: "author"} as const;

let tmp = "";
let venue: CanonNodeWorld | null = null;
let values: Record<string, unknown> = {};
let listeners: ((keys: ReadonlySet<string>) => void)[] = [];
const cleanups: (() => void)[] = [];

/** 作品设置：只有读与变化这两样，值由用例改。 */
const settingsPlugin: PluginDefinition = {
    id: "nbook.settings",
    entries: [defineEntry({id: "project", location: "project", activationEvents: ["onStartup"], provides: [settingsKey], activate: () => ({
        services: [provideService(settingsKey, {
            get: (setting: {readonly key: string}) => values[setting.key] ?? null,
            onDidChange: (listener: (keys: ReadonlySet<string>) => void) => {
                listeners.push(listener);
                return () => void (listeners = listeners.filter((item) => item !== listener));
            },
        } as unknown as SettingsService)],
    })})],
};
function configure(next: Record<string, unknown>): void {
    values = {...values, ...next};
    for (const listener of listeners) listener(new Set(Object.keys(next)));
}

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "story-time");
    values = {"nbook.canon/calendar": ROYAL, "nbook.canon/dayOne": FIRST, "nbook.canon/fuzzyWords": {words: {一阵子: {min: 9, max: 9, unit: "day"}}}};
    listeners = [];
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="2"><chapter id="1" title="第一章"/></binder>');
});
afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
});

async function open(): Promise<{readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly other: Awaited<ReturnType<CanonNodeWorld["window"]>>}> {
    venue = await canonNodeWorld(tmp, {project: [settingsPlugin, definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    let reads: CanonReads | null = null;
    let client: PlotAuthorClient | null = null;
    await venue.window("mine", [{id: "test.time-probe", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: canonReadsKey}], activate: (context) => {
        reads = context.services.require(canonReadsKey);
        client = createPlotAuthorClient(() => context.remote);
        return {};
    }}]}]);
    const other = await venue.window("other");
    if (reads === null || client === null) throw new Error("没拿到读取层");
    return {reads, client, other};
}

describe("拍工作区按作品的历法算时间", () => {
    it("自定义历法、第 1 天与词表都用上：卡片上的第 N 天、时间栏的读法与合成一场的提示；改历法后重读并重排", async () => {
        const {reads, client, other} = await open();
        const date = (day: number, extra: object = {}) => ({kind: "date" as const, era: "royal", year: 612, month: day > 30 ? "snow" : "frost", day: day > 30 ? day - 30 : day, basis, ...extra});
        const ids = await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:a"}, after: drafts.change("tmp:a", {kind: "chapter", chapter: "1", key: 1}, {text: "晚宴", booked: false, when: [date(29)]})},
            {ref: {kind: "change", id: "tmp:b"}, after: drafts.change("tmp:b", {kind: "chapter", chapter: "1", key: 2}, {text: "敲 门", booked: false, causedBy: [{change: "tmp:a"}], when: [date(31, {period: "late"})]})},
            {ref: {kind: "change", id: "tmp:c"}, after: drafts.change("tmp:c", {kind: "chapter", chapter: "1", key: 3}, {text: "开门", booked: false, causedBy: [{change: "tmp:b"}], when: [{kind: "after", of: "tmp:b", gap: {min: 30, max: 30, unit: "hour"}, basis}]})},
        ]);
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const loaded = await store.ensureLoaded(true);
        if (!loaded.ok) throw new Error(JSON.stringify(loaded.failure));
        expect(loaded.value).toMatchObject({calendar: ROYAL, dayOne: FIRST});
        expect(loaded.value.fuzzy.words["一阵子"]).toEqual({min: 9, max: 9, unit: "day"});

        const labels = (state: BeatState) => {
            const idx = buildBeatIndex(state);
            const times = solveBeatTimes(idx, buildWorldView(idx, MAIN_LINE));
            return state.beats.map((beat) => times.byBeat.get(beat.id)?.label);
        };
        const state = store.beatState(MAIN_LINE)!;
        expect(labels(state).slice(0, 2)).toEqual(["第 1 天", "第 3 天长夜"]);

        const idx = buildBeatIndex(state);
        const parse = (text: string) => parseTimeInput(text, {idx, selfId: ids["tmp:c"]!, beats: state.beats, defaultRef: ids["tmp:b"]!, people: [], peopleNamed: () => []}).map((item) => item.statement);
        expect(parse("第 4 天长夜")).toMatchObject([{kind: "date", era: "royal", year: 612, month: "snow", day: 2, period: "late"}]);
        expect(parse("一阵子后")).toMatchObject([{kind: "after", of: ids["tmp:b"], gap: {word: "一阵子"}}]);
        expect(parse("「敲 门」之后两天")).toMatchObject([{kind: "after", of: ids["tmp:b"], gap: {min: 2, max: 2, unit: "day"}}]);

        // 30 小时在一天 48 小时的历法里不到一天，两拍仍可以是同一场；按一天 24 小时算就分开了
        const hints = () => joinSceneHints(store.canonView(MAIN_LINE)!).flatMap((hint) => hint.beats);
        expect(hints()).toEqual([ids["tmp:b"], ids["tmp:c"]]);

        const shape = store.shapeVersion.value;
        configure({"nbook.canon/calendar": {...ROYAL, hoursPerDay: 44, periods: []}, "nbook.canon/dayOne": {...FIRST, day: 28}});
        await waitUntil("快照换成新历法", () => store.snapshot.value?.calendar.hoursPerDay === 44, {timeoutMs: 10_000});
        expect(store.shapeVersion.value).toBeGreaterThan(shape);
        expect(labels(store.beatState(MAIN_LINE)!)[0]).toBe("第 2 天");
    });

    it("历法读不到时整个按读取失败交代，不拿公历顶上", async () => {
        const {reads, client} = await open();
        const failing: PlotAuthorClient = {...client, canonRead: async (method, input) => (method === "time" ? {ok: false, failure: {code: "world-unavailable"}} : client.canonRead(method, input))};
        const store = createPlotBeatsSharedStore(reads, failing);
        cleanups.push(() => store.dispose());
        expect(await store.ensureLoaded(true)).toMatchObject({ok: false, failure: {code: "world-unavailable"}});
        expect(store.beatState(MAIN_LINE)).toBeNull();
    });
});
