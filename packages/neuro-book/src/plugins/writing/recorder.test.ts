/** 收下一稿以后把节拍对上正文（docs/specs/writing/record.md）：流程、撤回、跟随、断了与重来，在真实的内核与工作流宿主上。 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {ModelRequest} from "@notnotype/nb-harness/kernel/contracts";
import {setSub} from "nbook/plugins/plot/testing/world";
import {failed, hanging, streamed} from "nbook/plugins/workflow/testing/model";

import {sentenceKeys} from "./shared/match";
import {Book, openApp, PROJECT} from "./testing/book";
import type {App} from "./testing/book";

const SMASH = "“够了！”她把盒子摔在地上，碎了一地。";
const LEAVE = "天没亮，星瑾一个人出了门。";
const LETTER = "桌上只留下一封没封口的信。";

let root: string;
let book: Book;
let app: App;
const apps: App[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("nbook-writing", "recorder");
    book = new Book(["1", "2"]);
    app = await open();
});
afterEach(async () => {
    for (const one of apps.splice(0)) await one.close();
    await rm(root, {recursive: true, force: true});
});
async function open(): Promise<App> {
    const one = await openApp(book, root);
    apps.push(one);
    return one;
}
async function restart(): Promise<App> {
    await apps.pop()!.close();
    return open();
}
/** 回话：第几条节拍、哪一句。 */
const reply = (...rows: readonly (readonly [beat: number, quote: string])[]) => streamed([rows.map(([beat, quote]) => JSON.stringify({beat: `B${String(beat)}`, at: 1, quote})).join("\n")]);
const asked = (request: ModelRequest): string => JSON.stringify(request);
const state = (box: string, value: string) => ({op: "set" as const, at: {entry: box, path: "character.状态"}, value});

describe("收下一稿以后", () => {
    test("写到的标成已写，没写到的留着；说得出对上几条、还差几条", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.model.boundRoles.add("plot");
        app.model.queue(reply([1, SMASH]));
        const run = await app.accept("1", SMASH);
        expect(run).toMatchObject({state: "completed", flow: "nbook.writing.record", note: "第 1 章"});
        expect(app.model.resolvedRoles).toEqual(["plot"]);
        expect(app.model.requests[0]?.model).toBe("fake/plot");
        expect(book.written()).toEqual([a]);
        expect(app.recorder.result(run.run)).toMatchObject({matched: 1, missing: 1, stuck: [], cut: false, undone: false});

        // plot 绑定了不可用模型时，手动对上正文当场返回 unknown-model 并带出 role: "plot"。
        app.model.brokenRoles.set("plot", "unknown-model");
        expect(await app.recorder.match({project: PROJECT, requestId: "broken-plot", chapterId: "1", chapterPath: "manuscripts.binder/00001-.md"})).toMatchObject({ok: false, code: "unknown-model", role: "plot"});
        app.model.brokenRoles.delete("plot");
        expect(app.recorder.latest(PROJECT, "1")).toMatchObject({beats: [a], seen: sentenceKeys(SMASH), undone: false});
        expect(app.matches.map((match) => match.run)).toEqual([run.run]);
        expect(book.change(b).told[0]!.source).toBe("outline");
    });

    test("半截的先对写到的；接着写再收下，只问没写到的，写过的不重写", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.model.queue(reply([1, SMASH]), reply([1, LEAVE]));
        expect(app.recorder.result((await app.accept("1", SMASH, true)).run)).toMatchObject({matched: 1, cut: true});
        const first = structuredClone(book.change(a));
        await app.accept("1", LEAVE);
        expect(asked(app.model.requests[1]!)).toContain("B1 星瑾离家");
        expect(book.written()).toEqual([a, b].sort());
        expect(book.change(a)).toEqual(first);
    });

    test("前一次还在对就又收下一稿：旧的那次不要了，按现在的正文重对，每条只写一遍", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.model.queue(hanging, reply([1, SMASH], [2, LEAVE]));
        await app.recorder.acceptedDraft(book.land("1", SMASH, true));
        await app.until(() => app.model.requests.length === 1);
        await app.accept("1", LEAVE);
        expect((await app.runs("1")).map((run) => run.state)).toEqual(["abandoned", "completed"]);
        expect(book.written()).toEqual([a, b].sort());
        expect([a, b].map((id) => book.change(id).told.length)).toEqual([1, 1]);
    });

    test("一条节拍都没有剩的，不问模型；没有章号的文件不管", async () => {
        await app.accept("1", SMASH);
        expect(app.model.requests).toHaveLength(0);
        await app.recorder.acceptedDraft({...book.land("1", LEAVE), chapterId: "notes/a.md"});
        expect(await app.runs("notes/a.md")).toEqual([]);
    });

    test("等模型的时候作者改了正文、动了别的节拍：照写的那一刻算，对不上的不写", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.model.queue(async (...input) => {
            book.write("1", `${LEAVE}\n`);
            return reply([1, SMASH], [2, LEAVE])(...input);
        });
        book.beforePublish = () => book.edit(a, {description: "刚补的一句"});
        const run = await app.accept("1", `${SMASH}\n${LEAVE}`);
        expect(run.state).toBe("completed");
        expect(book.written()).toEqual([b]);
        expect(book.change(a)).toMatchObject({description: "刚补的一句", told: [{source: "outline"}]});
    });

    test("正要写进去的那一下正文又变了：等读到新的再算，不写错账，也不当成设定变化套不上", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.model.queue(reply([1, SMASH], [2, LEAVE]));
        book.beforePublish = () => {
            book.write("1", `${LEAVE}\n`);
            book.clock.advance(100);
        };
        const run = await app.accept("1", `${SMASH}\n${LEAVE}`);
        expect([run.state, book.written(), book.change(a).status, app.recorder.result(run.run)!.stuck]).toEqual(["completed", [b], "active", []]);
    });

    test("有一处设定变化套不上：照样是已写，那一处先不生效，说得出是哪条", async () => {
        const [person, secret, box] = [book.plot.person("星瑾"), book.plot.point("盒子里有信", null), book.plot.thing("盒子")];
        const a = book.beat("1", "星瑾读信", 1, {patches: [setSub(person, secret, "程度", "knows"), state(box, "空了")]});
        app.model.queue(reply([1, LETTER]));
        const run = await app.accept("1", LETTER);
        expect(app.recorder.result(run.run)).toMatchObject({matched: 1, stuck: ["星瑾读信"]});
        expect([book.written(), book.fieldAt("1", box)]).toEqual([[a], "空了"]);
    });

    test("世界说不出是这次写的哪一条不行：这次写的都先待定，照样是已写", async () => {
        const box = book.plot.thing("盒子");
        const a = book.beat("1", "星瑾摔碎盒子", 1, {patches: [state(box, "碎了")]});
        app.model.queue(reply([1, SMASH]));
        book.refuseOnce = {code: "validation-failed", problems: [{code: "causal-inverted", message: "somewhere else"}]};
        const run = await app.accept("1", SMASH);
        expect(app.recorder.result(run.run)).toMatchObject({matched: 1, stuck: ["星瑾摔碎盒子"]});
        expect([book.written(), book.change(a).status, book.fieldAt("1", box)]).toEqual([[a], "held", "原样"]);

        // 节拍都写到了也能再试：不问模型，还不行照旧说是哪条，行了就生效。
        book.refuseOnce = {code: "validation-failed", problems: [{code: "causal-inverted", message: "somewhere else"}]};
        expect(app.recorder.result((await app.match("1")).run)).toMatchObject({matched: 0, stuck: ["星瑾摔碎盒子"]});
        expect(book.change(a).status).toBe("held");
        expect(app.recorder.result((await app.match("1")).run)).toMatchObject({matched: 0, stuck: []});
        expect([app.model.requests.length, book.written(), book.change(a).status, book.fieldAt("1", box)]).toEqual([1, [a], "active", "碎了"]);
    });
});

describe("撤回", () => {
    test("一步全退，和没对过一样；正文再动、重开应用都不会自己又记上，作者点了才重对", async () => {
        const box = book.plot.thing("盒子");
        const a = book.beat("1", "星瑾摔碎盒子", 1, {patches: [state(box, "碎了")]});
        const before = structuredClone(book.change(a));
        app.recorder.open(PROJECT);
        app.model.queue(reply([1, SMASH]));
        const {run} = await app.accept("1", SMASH);
        expect(book.fieldAt("1", box)).toBe("碎了");
        // 之后自动跟着正文换过原句，也一起退。
        book.write("1", `${SMASH.replace("一地", "满地")}\n`);
        await app.quiet();
        expect(await app.recorder.undo(run)).toEqual({ok: true});
        expect([book.change(a), book.fieldAt("1", box)]).toEqual([before, "原样"]);
        expect(app.recorder.latest(PROJECT, "1")).toMatchObject({undone: true});
        expect(await app.recorder.undo(run)).toEqual({ok: true});

        book.write("1", `${SMASH}\n夜里很静。\n`);
        await app.quiet();
        app = await restart();
        app.recorder.open(PROJECT);
        await app.quiet();
        expect([book.written(), app.model.requests.length]).toEqual([[], 0]);

        app.model.queue(reply([1, SMASH]));
        await app.match("1");
        expect(book.written()).toEqual([a]);
    });

    test("撤回以后又收下一段新的：旧正文里那一句不自动再记，新写的照记", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.model.queue(reply([1, SMASH]), reply([1, SMASH], [2, LEAVE]));
        await app.recorder.undo((await app.accept("1", SMASH)).run);
        await app.accept("1", LEAVE);
        expect(book.written()).toEqual([b]);
        expect(book.change(a).told[0]!.source).toBe("outline");
    });

    test("撤回前后改了字、换了标点，再收一稿无关的，模型又指着它：不记", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("2", "星瑾摔碎盒子", 1)];
        app.recorder.open(PROJECT);
        for (const [chapter, before, after] of [["1", SMASH.replace("一地", "满地"), null], ["2", null, SMASH.replace("碎了一地。", "碎了一地！")]] as const) {
            app.model.queue(reply([1, SMASH]));
            const {run} = await app.accept(chapter, SMASH);
            if (before !== null) book.write(chapter, `${before}\n`);
            await app.quiet();
            await app.recorder.undo(run);
            if (after !== null) book.write(chapter, `${after}\n`);
            app.model.queue(reply([1, before ?? after]));
            await app.accept(chapter, "第二天，她什么也没有提。");
            await app.quiet();
            expect([chapter, book.written()]).toEqual([chapter, []]);
        }
        app.model.queue(reply([1, SMASH.replace("一地", "满地")]));
        await app.match("1");
        expect([book.written(), b]).toEqual([[a], b]);
    });

    test("早先对上过、那句没了，隔很久又写了差不多的一句收下，再撤回：两种写法都不自己记回来", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        const again = SMASH.replace("一地", "满地");
        app.recorder.open(PROJECT);
        app.model.queue(reply([1, SMASH]), reply([1, again]), reply([1, again]));
        await app.accept("1", SMASH);
        book.write("1", "");
        await app.quiet();
        book.clock.advance(10 * 60_000);
        const second = await app.accept("1", again);
        expect(book.change(a).told[0]!.quote).toBe(again);
        expect(await app.recorder.undo(second.run)).toEqual({ok: true});
        await app.accept("1", "第二天，她什么也没有提。");
        expect(book.written()).toEqual([]);
        book.write("1", `${SMASH}\n`);
        await app.quiet();
        expect(book.written()).toEqual([]);
    });

    test("一次跟了两章，撤一章：另一章也照此刻的正文重跟", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("2", "星瑾离家", 1)];
        const close = app.recorder.open(PROJECT);
        app.model.queue(reply([1, SMASH]), reply([1, LEAVE]));
        const first = await app.accept("1", SMASH);
        await app.accept("2", LEAVE);
        await app.quiet();
        close();
        for (const chapter of ["1", "2"]) book.write(chapter, "");
        await app.quiet();
        expect(book.written()).toEqual([a, b].sort());
        app.recorder.open(PROJECT);
        await app.quiet();
        expect(book.written()).toEqual([]);
        await app.recorder.undo(first.run);
        await app.quiet();
        expect(book.written()).toEqual([]);
    });

    test("撤回以后又收下另写的一稿：同一条记在新写的那句上；再撤回，正文里差不多的一句不会自己被认回去", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        const again = SMASH.replace("一地", "满地");
        app.recorder.open(PROJECT);
        app.model.queue(reply([1, SMASH]), reply([1, SMASH], [1, "她把盒子砸向墙角，木屑飞了满屋。"]));
        await app.recorder.undo((await app.accept("1", SMASH)).run);
        const second = await app.accept("1", "她把盒子砸向墙角，木屑飞了满屋。");
        expect(book.change(a).told[0]!.quote).toBe("她把盒子砸向墙角，木屑飞了满屋。");

        book.write("1", "");
        await app.quiet();
        app.model.queue(reply([1, again]));
        const third = await app.accept("1", again);
        expect(book.written()).toEqual([a]);
        await app.recorder.undo(third.run);
        await app.quiet();
        expect([book.written(), second.state]).toEqual([[], "completed"]);
    });

    test("收下、清掉、再收下同一稿：那句回来了就照旧标上；撤回当初那一次，全退，也不自己又标上", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        app.recorder.open(PROJECT);
        app.model.fallback = reply([1, SMASH]);
        const first = await app.accept("1", SMASH);
        book.write("1", "");
        await app.quiet();
        expect(book.written()).toEqual([]);
        await app.accept("1", SMASH);
        expect([book.written(), book.change(a).told.length]).toEqual([[a], 1]);
        expect(await app.recorder.undo(first.run)).toEqual({ok: true});
        for (const body of [`${SMASH}\n\n夜里很静。\n`, `夜里很静。\n\n${SMASH}\n`]) {
            book.write("1", body);
            await app.quiet();
            expect(book.written()).toEqual([]);
        }
    });

    test("撤回时把后来自动退回的几条也牵回来了：照此刻的正文再跟一遍", async () => {
        const [a, b] = [book.beat("1", "星瑾摔碎盒子", 1), book.beat("1", "星瑾离家", 2)];
        app.recorder.open(PROJECT);
        app.model.queue(reply([1, SMASH]), reply([1, LEAVE]));
        await app.accept("1", SMASH);
        const {run} = await app.accept("1", LEAVE);
        book.write("1", "");
        await app.quiet();
        await app.recorder.undo(run);
        await app.quiet();
        expect(book.written()).toEqual([]);
        expect([a, b].map((id) => book.change(id).told.length)).toEqual([1, 1]);
    });

    test("作者在这之后改过这条的话：撤掉记账，改的话留着；改的就是写在哪一句，不替他撤，交回是哪次修订", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        app.model.queue(reply([1, SMASH]), reply([1, SMASH]));
        const first = await app.accept("1", SMASH);
        book.edit(a, {text: "星瑾把盒子摔得粉碎"});
        expect(await app.recorder.undo(first.run)).toEqual({ok: true});
        expect([book.written(), book.change(a).text]).toEqual([[], "星瑾把盒子摔得粉碎"]);

        const {run} = await app.match("1");
        book.edit(a, {told: [{...book.change(a).told[0]!, quote: "碎了一地。"}]});
        expect(await app.recorder.undo(run)).toEqual({ok: false, code: "has-dependents", revision: app.recorder.result(run)!.revision!});
        expect(book.written()).toEqual([a]);
    });
});

describe("跟着正文走", () => {
    async function matched(): Promise<string> {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        app.recorder.open(PROJECT);
        app.model.queue(reply([1, SMASH]));
        await app.accept("1", `夜里很静。\n${SMASH}`);
        await app.quiet();
        return a;
    }

    test("正文撤掉以后退回没写到，恢复了又标上；改了几个字一直是已写", async () => {
        const a = await matched();
        const full = book.body("1");
        book.write("1", "");
        await app.quiet();
        expect(book.written()).toEqual([]);
        book.write("1", full);
        await app.quiet();
        expect(book.written()).toEqual([a]);
        book.write("1", full.replace("摔在地上", "狠狠摔在地上"));
        await app.quiet();
        expect([book.written(), book.change(a).told[0]!.quote]).toEqual([[a], SMASH.replace("摔在地上", "狠狠摔在地上")]);
        expect(app.model.requests).toHaveLength(1);
    });

    test("对的时候正文多了一段，刚对完那句又改了字：还是已写", async () => {
        const a = book.beat("1", "星瑾离家", 1);
        app.recorder.open(PROJECT);
        app.model.queue(async (...input) => {
            book.write("1", `${SMASH}\n\n${LEAVE}\n`);
            return reply([1, LEAVE])(...input);
        });
        await app.accept("1", SMASH);
        expect(book.written()).toEqual([a]);
        book.write("1", `${SMASH}\n\n${LEAVE.replace("一个人", "独自一人")}\n`);
        await app.quiet();
        expect([book.written(), book.change(a).told[0]!.quote]).toEqual([[a], LEAVE.replace("一个人", "独自一人")]);
    });

    test("还在打字、整章剪切又贴回来：停下以前一次都不写", async () => {
        const a = await matched();
        const full = book.body("1");
        const version = book.revisions;
        for (let typed = 1; typed <= 12; typed += 1) {
            book.write("1", typed === 6 ? "" : `${full}${"字".repeat(typed)}\n`);
            await app.until(() => book.plot.texts.get("1")!.endsWith(book.body("1")));
            for (let step = 0; step < 3; step += 1) {
                book.clock.advance(1_000);
                await app.until(() => true);
            }
            expect([book.written(), book.revisions]).toEqual([[a], version]);
        }
        await app.quiet();
        expect([book.written(), book.revisions]).toEqual([[a], version]);
    });

    test("两个窗口开着只跟一遍；都关了就不跟，下次打开补上", async () => {
        const close = app.recorder.open(PROJECT);
        const a = await matched();
        const full = book.body("1");
        const version = book.revisions;
        book.write("1", full.replace("一地", "满地"));
        await app.quiet();
        expect(book.revisions).toBe(version + 1);
        close();
        app = await restart();
        book.write("1", "夜里很静。\n");
        await app.quiet();
        expect(book.revisions).toBe(version + 1);
        app.recorder.open(PROJECT);
        await app.quiet();
        expect(book.written()).toEqual([]);
        expect(book.change(a).told).toHaveLength(1);
    });

    test("跟的时候世界正被占着：等一会儿再跟", async () => {
        await matched();
        book.refuse = "exclusive";
        book.write("1", "夜里很静。\n");
        await app.quiet();
        expect(book.written()).not.toEqual([]);
        book.refuse = null;
        await app.quiet();
        await app.quiet();
        expect(book.written()).toEqual([]);
    });
});

describe("没对成", () => {
    test("断网、没接模型、回话认不出：什么都不写，正文还在；接着做就对上", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        const version = book.revisions;
        app.model.queue(failed("network"), streamed(["好的，我来看看。"]), reply([1, SMASH]));
        const offline = await app.accept("1", SMASH);
        expect(offline).toMatchObject({state: "failed", error: "model-network"});
        const unread = await app.match("1");
        expect(unread).toMatchObject({state: "failed", error: "record-unreadable"});
        expect([book.revisions, book.body("1"), app.recorder.latest(PROJECT, "1")]).toEqual([version, `${SMASH}\n`, null]);
        app.model.unresolved = "no-model";
        expect(await app.recorder.match({project: PROJECT, requestId: "m", chapterId: "1", chapterPath: "x.md"})).toMatchObject({ok: false, code: "no-model"});
        app.model.unresolved = null;
        await app.match("1");
        expect(book.written()).toEqual([a]);
    });

    test("没额度：只问一次、不重发，原因是没额度，一条都不记", async () => {
        book.beat("1", "星瑾摔碎盒子", 1);
        app.model.queue(failed("quota", {message: "Insufficient Balance"}));
        expect(await app.accept("1", SMASH)).toMatchObject({state: "failed", error: "model-quota", spend: {calls: 1}});
        expect(book.written()).toEqual([]);
    });

    test("停下：没写的不写，不会自己又跑起来；写到一半断电，重开接着做不写第二遍", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        app.model.queue(hanging);
        await app.recorder.acceptedDraft(book.land("1", SMASH));
        await app.until(() => app.model.requests.length === 1);
        await app.workflow.stop((await app.runs("1"))[0]!.run);
        app = await restart();
        app.recorder.open(PROJECT);
        await app.quiet();
        expect([(await app.runs("1"))[0]!.state, app.model.requests.length, book.written()]).toEqual(["paused", 0, []]);

        app.model.queue(reply([1, SMASH]));
        book.dieAfterPublish = true;
        const died = await app.match("1");
        book.dieAfterPublish = false;
        const version = book.revisions;
        expect([book.written(), app.recorder.result(died.run)]).toEqual([[a], null]);
        app = await restart();
        await app.workflow.resume(died.run);
        await app.until(() => app.recorder.result(died.run) !== null);
        expect([book.revisions, app.recorder.result(died.run)!.matched]).toEqual([version, 1]);
        expect(await app.recorder.undo(died.run)).toEqual({ok: true});
        expect(book.written()).toEqual([]);
    });

    test("写完正文正好断电，重开后同一次收下又报了一遍：正在对的不打断，对过的不再对；作者撤回了的也不再记", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        const receipt = book.land("1", SMASH);
        app.model.queue(hanging);
        await app.recorder.acceptedDraft(receipt);
        await app.until(() => app.model.requests.length === 1);
        await app.recorder.acceptedDraft(receipt);
        expect((await app.runs("1")).map((run) => run.state)).toEqual(["running"]);

        // 换一章走完整条路：对完、撤回、重开，每一步后面都再报一遍。
        const b = book.beat("2", "星瑾离家", 1);
        const other = book.land("2", LEAVE);
        app.model.queue(reply([1, LEAVE]));
        await app.recorder.acceptedDraft(other);
        await app.until(() => book.written().includes(b));
        const [done] = await app.runs("2");
        await app.recorder.acceptedDraft(other);
        expect(await app.recorder.undo(done!.run)).toEqual({ok: true});
        app = await restart();
        app.recorder.open(PROJECT);
        await app.recorder.acceptedDraft(other);
        await app.quiet();
        expect([(await app.runs("2")).map((run) => run.run), book.written(), app.model.requests.length]).toEqual([[done!.run], [], 0]);
        expect(book.written()).not.toContain(a);
    });

    test("收下以后没来得及开始就断了：重新打开作品时补上，只补一次", async () => {
        const a = book.beat("1", "星瑾摔碎盒子", 1);
        book.land("1", SMASH);
        app = await restart();
        app.model.fallback = reply([1, SMASH]);
        app.recorder.open(PROJECT);
        await app.until(() => book.written().length > 0);
        app = await restart();
        app.recorder.open(PROJECT);
        await app.quiet();
        expect([book.written(), (await app.runs("1")).length, app.model.requests.length]).toEqual([[a], 1, 0]);
    });
});
