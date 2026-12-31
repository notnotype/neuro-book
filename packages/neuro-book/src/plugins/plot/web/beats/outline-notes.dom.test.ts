/**
 * 细纲注释经窗口的共用商店写、撤、重做，与另一个窗口同时改（docs/specs/plot/outline.md 输出 9 到 11）：进程内的真实世界服务与剧情项目入口。
 * 注释跟着拍走的各种情形在 `core/outline/notes.test.ts`。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, expect, it} from "vitest";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";

import {plotProjectPlugin} from "../../backend/plugin";
import {composeCreateBeatInChapter} from "../../core/beats/tellings";
import {composeMoveItemToChapter} from "../../core/beats/chapter-items";
import type {BeatComposeResult, BeatWriteContext} from "../../core/beats/types";
import {composeAddOutlineNote, composeDeleteOutlineNote, composeEditOutlineNote} from "../../core/outline/note-writes";
import {descriptor} from "../../plugin";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import {createPlotBeatsSharedStore} from "./shared-store";
import type {PlotBeatsSharedStore, WorldWriteOutcome} from "./shared-store";

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "outline-notes");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="1" title="第一章"/><chapter id="2" title="第二章"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
});

interface Desk {
    readonly store: PlotBeatsSharedStore;
    readonly client: PlotAuthorClient;
}

async function desk(id: string): Promise<Desk> {
    let made: Desk | null = null;
    await venue!.window(id, [{id: `test.${id}`, entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: canonReadsKey}], activate: (ctx) => {
        const client = createPlotAuthorClient(() => ctx.remote);
        made = {client, store: createPlotBeatsSharedStore(ctx.services.require(canonReadsKey), client, {})};
        return {};
    }}]}]);
    const found = made as Desk | null;
    if (found === null) throw new Error("window did not activate");
    cleanups.push(() => found.store.dispose());
    return found;
}

const write = ({store}: Desk, compose: (ctx: BeatWriteContext) => BeatComposeResult | Promise<BeatComposeResult>): Promise<WorldWriteOutcome> => store.runWorldWrite({label: "改", origin: "chapter-cheat", line: MAIN_LINE, compose});

/** 服务端算出来的细纲里，一章的注释各在哪。 */
async function notesIn({client}: Desk, chapter: string): Promise<readonly string[]> {
    const read = await client.call("chapterOutline", {chapter});
    if (!read.ok) throw new Error(JSON.stringify(read.failure));
    return [
        ...read.value.notes.map((note) => `整章：${note.text}`),
        ...read.value.groups.flatMap((group) => group.beats.flatMap((beat) => beat.notes.map((note) => `${beat.text}：${note.text}`))),
        ...read.value.unplaced.map((note) => `没处挂 ${note.why}：${note.text}`),
    ];
}

it("写、改、挪、删都能撤回再重做；两个窗口同时改同一条，后到的不覆盖，自己打的字还在手里", async () => {
    venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    const [mine, theirs] = [await desk("mine"), await desk("theirs")];
    const made = await write(mine, (ctx) => composeCreateBeatInChapter(ctx, {text: "摔门", chapter: "1"}));
    if (!made.ok || made.noop === true) throw new Error(JSON.stringify(made));
    const beat = made.ids[made.createdId!]!;

    // 写下 → 撤回 → 重做。
    const added = await write(mine, (ctx) => composeAddOutlineNote(ctx, {chapter: "1", on: {kind: "beat", beat}, text: "先写声音"}));
    expect(added.ok).toBe(true);
    expect(await notesIn(mine, "1")).toEqual(["摔门：先写声音"]);
    expect(await mine.store.undo("chapter-cheat")).toBe(true);
    expect(await notesIn(mine, "1")).toEqual([]);
    expect(await mine.store.redo("chapter-cheat")).toBe(true);
    expect(await notesIn(mine, "1")).toEqual(["摔门：先写声音"]);

    // 挪章带着走，撤回一起回去，重做再跟过去。窗口的快照里没有注释时，挪动不会更新它记着的章，再收起就落回第 1 章。
    const id = mine.store.canonView()!.records("nbook.plot.outlineNote")[0]!.id;
    expect((await write(mine, (ctx) => composeMoveItemToChapter(ctx, {chapter: "1", beatId: beat, to: "2", at: "end"}))).ok).toBe(true);
    expect(mine.store.canonView()!.object({kind: "record", id})).toMatchObject({data: {chapter: "2"}});
    expect(await notesIn(mine, "2")).toEqual(["摔门：先写声音"]);
    expect(await mine.store.undo("chapter-cheat")).toBe(true);
    expect(await notesIn(mine, "1")).toEqual(["摔门：先写声音"]);
    expect(await mine.store.redo("chapter-cheat")).toBe(true);
    expect(await notesIn(mine, "2")).toEqual(["摔门：先写声音"]);

    // 另一个窗口先改了；这边照开始改时看到的字写，不覆盖，给出现在的字。
    expect((await write(theirs, (ctx) => composeEditOutlineNote(ctx, {id, seen: "先写声音", text: "先写声音，再写灯"}))).ok).toBe(true);
    expect(await mine.store.ensureLoaded(true)).toMatchObject({ok: true});
    const late = await write(mine, (ctx) => composeEditOutlineNote(ctx, {id, seen: "先写声音", text: "只写声音"}));
    expect(late).toMatchObject({ok: false, code: "note-changed", reason: "这条注释刚在别处改过", failure: {params: {text: "先写声音，再写灯"}}});
    expect(await write(mine, (ctx) => composeDeleteOutlineNote(ctx, {id, seen: "先写声音"}))).toMatchObject({ok: false, code: "note-changed"});
    expect(await notesIn(theirs, "2")).toEqual(["摔门：先写声音，再写灯"]);

    // 两边真的同时发：恰好一个写进去，另一个被拒，不会悄悄盖掉。
    const seen = "先写声音，再写灯";
    const both = await Promise.all([mine, theirs].map((side, index) => write(side, (ctx) => composeEditOutlineNote(ctx, {id, seen, text: `第 ${String(index)} 个窗口`}))));
    const won = both.findIndex((outcome) => outcome.ok);
    expect(both.filter((outcome) => outcome.ok)).toHaveLength(1);
    expect(await notesIn(mine, "2")).toEqual([`摔门：第 ${String(won)} 个窗口`]);

    // 删掉，撤回来。
    const last = `第 ${String(won)} 个窗口`;
    await mine.store.ensureLoaded(true);
    expect((await write(mine, (ctx) => composeDeleteOutlineNote(ctx, {id, seen: last}))).ok).toBe(true);
    expect(await notesIn(mine, "2")).toEqual([]);
    expect(await mine.store.undo("chapter-cheat")).toBe(true);
    expect(await notesIn(mine, "2")).toEqual([`摔门：${last}`]);
}, 30_000);
