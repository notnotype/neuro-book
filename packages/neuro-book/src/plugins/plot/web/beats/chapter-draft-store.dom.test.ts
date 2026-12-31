/**
 * 窗口里的草稿（docs/specs/plot/author-ui.md 输出 36），写到真实存储：停笔就存、不停笔也存、换章不串、存不上能再存、两处改
 * 同一章不互相盖、没存完就关掉的窗口留下的字补得回来。
 */

import {rm} from "node:fs/promises";

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import type {DelegatedRemoteAccess} from "@notnotype/nb-runtime/plugins";
import type {WindowClose} from "nbook/shared/host";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";

import {plotProjectPlugin} from "../../backend/plugin";
import {descriptor} from "../../plugin";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import {createChapterDrafts, DRAFT_SAVE_MAX_MS} from "./chapter-draft-store";
import type {ChapterDrafts} from "./chapter-draft-store";
import {guardDrafts, localDraftKeep} from "./draft-keep";
import type {DraftKeep} from "./draft-keep";

let tmp: string;
let world: CanonNodeWorld | null = null;

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "chapter-draft-store");
});
afterEach(async () => {
    vi.useRealTimers();
    localStorage.clear();
    await world?.close();
    world = null;
    await rm(tmp, {recursive: true, force: true});
});

async function open(name: string): Promise<PlotAuthorClient> {
    world ??= await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    let remote: DelegatedRemoteAccess | null = null;
    const window = await world.window(name, [{id: "test.draft-store-user", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        remote = context.remote;
        return {};
    }}]}]);
    await waitUntil("世界打开", async () => (await window.canon.call("status", {})).ok, {timeoutMs: 10_000});
    return createPlotAuthorClient(() => remote!);
}

/** 真实客户端，外面加一道能扣住、能断开的门。 */
function gated(client: PlotAuthorClient) {
    const gate = {down: false, held: null as Promise<void> | null};
    const draft: NonNullable<PlotAuthorClient["draft"]> = async (method, input) => {
        const held = gate.held;
        if (held !== null) await held;
        if (gate.down) throw new Error("连不上");
        return client.draft!(method, input);
    };
    return {gate, client: {...client, draft} satisfies PlotAuthorClient};
}
function hold(gate: {held: Promise<void> | null}): () => void {
    let release!: () => void;
    gate.held = new Promise((resolve) => (release = resolve));
    return () => {
        gate.held = null;
        release();
    };
}
async function storedText(client: PlotAuthorClient, chapter: string): Promise<string> {
    const read = await client.draft!("read", {chapter});
    if (!read.ok) throw new Error(JSON.stringify(read));
    return read.value.draft.text;
}
/** 浏览器的锁，`LockManager.request` 用到的那一半：名字被占着就排队，占着的做完再轮到下一个。 */
function pageLocks(): Pick<LockManager, "request"> {
    const tails = new Map<string, Promise<unknown>>();
    const request = (name: string, ...rest: unknown[]): Promise<unknown> => {
        const run = rest.at(-1) as () => unknown;
        const mine = (tails.get(name) ?? Promise.resolve()).then(run);
        tails.set(name, mine.catch(() => undefined));
        return mine;
    };
    return {request: request as LockManager["request"]};
}
/** 一个窗口的草稿与它在本机留的那一份；`close` 等于页面没了：不再存，锁放开。 */
function page(client: PlotAuthorClient, locks: Pick<LockManager, "request">): {readonly drafts: ChapterDrafts; readonly keep: DraftKeep; close(): void} {
    const keep = localDraftKeep("book", localStorage, locks);
    const drafts = createChapterDrafts(client, keep);
    return {drafts, keep, close: () => {
        drafts.reset();
        keep.close();
    }};
}
const saved = (drafts: ChapterDrafts, chapter: string) => waitUntil("存好", () => drafts.slot(chapter)?.saved === true && drafts.slot(chapter)?.saving === "idle", {timeoutMs: 5_000});

describe("窗口里的草稿", () => {
    it("停笔自己存；写着上一章时换章，字落在上一章，慢到的读取不盖掉正在写的字", async () => {
        const real = await open("w1");
        const {gate, client} = gated(real);
        const drafts = createChapterDrafts(client);
        await drafts.open("1");
        expect(drafts.slot("1")).toMatchObject({phase: "ready", saved: false, saving: "idle"});
        drafts.edit("1", {text: "先去买早饭"});
        await saved(drafts, "1");
        expect(await storedText(real, "1")).toBe("先去买早饭");

        const release = hold(gate);
        drafts.edit("1", {text: "先去买早饭，再上钟楼"});
        const leaving = drafts.flush("1");
        const arriving = drafts.open("2");
        // 换章以后写的字，要等新的一章读到才收。
        drafts.edit("2", {text: "不该进来"});
        release();
        await Promise.all([leaving, arriving]);
        drafts.edit("2", {text: "第二章"});
        const reread = drafts.open("2");
        drafts.edit("2", {text: "第二章的字"});
        await reread;
        expect(drafts.slot("2")!.draft.text).toBe("第二章的字");
        await drafts.flushAll();
        expect(await storedText(real, "1")).toBe("先去买早饭，再上钟楼");
        expect(await storedText(real, "2")).toBe("第二章的字");
    });

    it("存不上时字留着、写明原因，再存一次就存上；存的途中接着写的也存上", async () => {
        const real = await open("w1");
        const {gate, client} = gated(real);
        const drafts = createChapterDrafts(client);
        await drafts.open("1");
        gate.down = true;
        drafts.edit("1", {text: "雨夜"});
        await drafts.flush("1");
        expect(drafts.slot("1")).toMatchObject({saving: "failed", saved: false, failure: {code: "external-failed", detail: "连不上"}, draft: {text: "雨夜"}});
        gate.down = false;
        const release = hold(gate);
        const retry = drafts.flush("1");
        drafts.edit("1", {text: "雨夜，钟停在十一点五十九分"});
        release();
        await retry;
        expect(drafts.slot("1")).toMatchObject({saving: "idle", saved: true, failure: null});
        expect(await storedText(real, "1")).toBe("雨夜，钟停在十一点五十九分");
    });

    it("两处改的不是同一项时都留下；改的是同一项时停下来让作者选", async () => {
        const [one, two] = [await open("w1"), await open("w2")];
        const [mine, theirs] = [createChapterDrafts(one), createChapterDrafts(two)];
        await Promise.all([mine.open("1"), theirs.open("1")]);
        theirs.edit("1", {roles: ["climax"]});
        await theirs.flush("1");
        mine.edit("1", {text: "我写的"});
        await mine.flush("1");
        expect(mine.slot("1")).toMatchObject({saved: true, draft: {text: "我写的", roles: ["climax"]}});

        theirs.edit("1", {text: "那边写的"});
        await theirs.flush("1");
        expect(theirs.slot("1")).toMatchObject({saving: "conflict", saved: false, draft: {text: "那边写的"}});
        // 换章、关掉面板会催它存：没选之前不许盖掉，也不许说存好了。
        await theirs.flush("1");
        expect(theirs.slot("1")).toMatchObject({saving: "conflict", saved: false});
        expect(await storedText(one, "1")).toBe("我写的");
        await theirs.resolve("1", "theirs");
        expect(theirs.slot("1")).toMatchObject({saving: "idle", saved: true, draft: {text: "我写的"}});

        mine.edit("1", {text: "我又改了"});
        await mine.flush("1");
        theirs.edit("1", {text: "那边也改了"});
        await theirs.flush("1");
        await theirs.resolve("1", "mine");
        expect(await storedText(one, "1")).toBe("那边也改了");
    });

    it("一直不停笔也在两秒之内存一次，打字中途存不动屏幕上的字", async () => {
        const real = await open("w1");
        const drafts = createChapterDrafts(real);
        await drafts.open("1");
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        let typed = "";
        // 每 100 毫秒一个字，一次都没停够 600 毫秒。
        for (let at = 0; at < DRAFT_SAVE_MAX_MS / 100; at += 1) {
            typed += "字";
            drafts.edit("1", {text: typed});
            vi.advanceTimersByTime(100);
        }
        vi.useRealTimers();
        drafts.edit("1", {text: `${typed}，还在写`});
        expect(drafts.slot("1")!.draft.text).toBe(`${typed}，还在写`);
        await waitUntil("存过", async () => (await storedText(real, "1")).startsWith(typed), {timeoutMs: 5_000});
    });

    it("没存完就没了的页面：再打开时补存；还开着的窗口的字不抢，等它关了再补", async () => {
        const real = await open("w1");
        const {gate, client} = gated(real);
        const locks = pageLocks();
        const first = page(client, locks);
        await first.drafts.open("1");
        gate.down = true;
        first.drafts.edit("1", {text: "断线时写的"});
        await first.drafts.flush("1");
        expect(first.drafts.unsaved()).toEqual([{chapter: "1", kept: true}]);

        const second = page(real, locks);
        second.drafts.recover();
        await second.drafts.open("1");
        expect(second.drafts.slot("1")!.draft.text).toBe("");
        first.close();
        await saved(second.drafts, "1");
        expect(await storedText(real, "1")).toBe("断线时写的");
        expect(localStorage).toHaveLength(0);
        second.close();
    });

    it("补存时别处已经改过同一项：不盖掉，两份都给作者看；没选又关了，再打开还在", async () => {
        const real = await open("w1");
        const {gate, client} = gated(real);
        const locks = pageLocks();
        const first = page(client, locks);
        await first.drafts.open("1");
        gate.down = true;
        first.drafts.edit("1", {text: "这边写的"});
        first.close();
        const other = createChapterDrafts(real);
        await other.open("1");
        other.edit("1", {text: "那边写的", target: 3000});
        await other.flush("1");

        const second = page(real, locks);
        second.drafts.recover();
        const clashed = {saving: "conflict", draft: {text: "这边写的", target: 3000}, theirs: {text: "那边写的", target: 3000}};
        await waitUntil("等着选", () => second.drafts.slot("1")?.saving === "conflict", {timeoutMs: 5_000});
        expect(second.drafts.slot("1")).toMatchObject(clashed);
        second.close();

        const third = page(real, locks);
        third.drafts.recover();
        await waitUntil("又等着选", () => third.drafts.slot("1")?.saving === "conflict", {timeoutMs: 5_000});
        expect(third.drafts.slot("1")).toMatchObject(clashed);
        expect(await storedText(real, "1")).toBe("那边写的");
        await third.drafts.resolve("1", "mine");
        expect(third.drafts.slot("1")).toMatchObject({saving: "idle", theirs: null});
        expect(await storedText(real, "1")).toBe("这边写的");
        expect(localStorage).toHaveLength(0);
        third.close();
    });

    it("有没存的字时离开先问；桌面壳先存，存不上又没留住的不关", async () => {
        const real = await open("w1");
        const {gate, client} = gated(real);
        const full = {length: 0, key: () => null, getItem: () => null, removeItem: () => undefined, setItem: () => {
            throw new Error("配额满了");
        }};
        for (const {storage, answer} of [{storage: localStorage, answer: "allow"}, {storage: full, answer: "deny"}]) {
            gate.down = false;
            const keep = localDraftKeep("book", storage, null);
            const drafts = createChapterDrafts(client, keep);
            const target = new EventTarget();
            const leaves = (): boolean => target.dispatchEvent(new Event("beforeunload", {cancelable: true}));
            const participants: Parameters<WindowClose["participate"]>[0][] = [];
            const revealed: string[] = [];
            const stop = guardDrafts(drafts, target, {agreed: () => false, participate: (participant) => (participants.push(participant), () => undefined)}, (chapter) => revealed.push(chapter));
            const close = () => participants[0]!({reason: "window", signal: new AbortController().signal} as never);
            await drafts.open("1");
            expect(leaves()).toBe(true);
            drafts.edit("1", {text: `关窗前写的 ${answer}`});
            expect(leaves()).toBe(false);
            expect(await close()).toBe("allow");
            expect(await storedText(real, "1")).toBe(`关窗前写的 ${answer}`);
            expect(leaves()).toBe(true);
            gate.down = true;
            drafts.edit("1", {text: "存不上的"});
            expect(await close()).toBe(answer);
            expect(revealed).toEqual(answer === "deny" ? ["1"] : []);
            stop();
            drafts.reset();
            keep.close();
        }
    });

    it("换作品以后，没发出去的字不再写", async () => {
        const real = await open("w1");
        const drafts = createChapterDrafts(real);
        await drafts.open("1");
        drafts.edit("1", {text: "上一本书的字"});
        drafts.reset();
        await drafts.flushAll();
        expect(drafts.slot("1")).toBeNull();
        expect(await storedText(real, "1")).toBe("");
    });

    it("改读者惦记只动这一项，写作指示里别的项原样；清空以后不留空的一份", async () => {
        const real = await open("w1");
        const drafts = createChapterDrafts(real);
        const none = await real.instructions!.get("1");
        if (!none.ok) throw new Error(JSON.stringify(none));
        await real.instructions!.put("1", {chapter: "1", version: "v1", tone: "冷"}, none.value.dataVersion);
        await drafts.open("1");
        expect(await drafts.instruct("1", {readerChange: " 他认没认出来 ", avoid: ["他是谁"]})).toBeNull();
        expect(drafts.slot("1")).toMatchObject({wants: "他认没认出来", avoid: ["他是谁"]});
        expect(await real.instructions!.get("1")).toMatchObject({ok: true, value: {snapshot: {tone: "冷", readerChange: "他认没认出来", avoid: ["他是谁"]}}});
        await drafts.instruct("2", {readerChange: "暂时的"});
        await drafts.instruct("2", {readerChange: ""});
        expect(await real.instructions!.get("2")).toMatchObject({ok: true, value: {snapshot: null}});
    });
});
