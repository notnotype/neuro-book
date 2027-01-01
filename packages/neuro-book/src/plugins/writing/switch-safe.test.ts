/**
 * 换一版不丢作者的字（docs/specs/writing/pipeline.md 输出 16、场景 17、19）：能确定是哪一段才换，改过先把要删的原话交出来问，别的一律不动。
 * 头六条是 2026-10 独立审查复现的丢字与“没换却报成功”。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {StartWritingInput} from "./shared/contracts";
import {onChapter, streamingHang, versionScene} from "./testing/versions";
import type {VersionSceneOptions} from "./testing/versions";

let tmpRoot = "";
let seq = 0;
const cleanups: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("nbook-writing", "switch-safe");
});
afterEach(async () => {
    for (const close of cleanups.splice(0).reverse()) await close();
});
afterAll(async () => {
    await rm(tmpRoot, {recursive: true, force: true});
});

const AUTHOR = "作者手写的开头，记着那年冬天的雪。\n\n第二段是作者自己的话，半个字都不能少。\n";
const V1 = "雨下了一整夜，檐角的水线一直没有断过。\n\n走廊尽头的灯闪了两下，没有人去管它。\n\n她把信封压在茶杯底下，等他回来拆。";
const V2 = "清早的巷子里全是湿气，卖豆浆的还没出摊。\n\n他在门口站了很久，始终没有敲门。";
const V3 = "钟敲过三下，楼梯上才有了脚步声。\n\n她没有起身，只把那盏灯又拨亮了一点。";

async function chapter(initial: string, options: VersionSceneOptions = {}) {
    const scene = await versionScene(join(tmpRoot, `scene-${String(++seq)}`), options);
    cleanups.push(scene.close);
    const on = onChapter(scene, "9", "manuscripts.binder/00009-旧信.md");
    await on.edit(initial);
    return {scene, ...on};
}

/** 收下第一版、另写好第二版的一章。 */
async function used(initial: string, v1 = V1, v2 = V2, extra: Partial<StartWritingInput> = {}) {
    const c = await chapter(initial);
    const first = await c.write(v1, extra);
    const second = await c.write(v2, {...extra, alternativeOf: {run: first}});
    expect((await c.commit(first)).ok).toBe(true);
    return {...c, first, second, landed: await c.text()};
}

describe("审查复现的六条", () => {
    it("开写时说的是换掉整章、这一版又从没用过：换版不拿它盖掉整章，一个字不动", async () => {
        const c = await chapter(AUTHOR);
        const run = await c.write(V1, {placement: undefined});
        expect(await c.commit(run, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        expect(await c.text()).toBe(AUTHOR);
    });

    it("换掉整章的一版用过以后，作者把整章重写了：换版不盖", async () => {
        const c = await used("", V1, V2, {placement: "replace"});
        const rewritten = `${AUTHOR}\n我把那一版整段重写成了完全不同的内容，窗外的鸽子扑棱棱飞走。\n\n还有一个结尾。\n`;
        await c.edit(rewritten);
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        expect(await c.text()).toBe(rewritten);
    });

    it("在用的那段被作者大改得认不出：换版不把新版接在后面，说找不到", async () => {
        const c = await used(AUTHOR);
        const rewritten = `${AUTHOR}\n整夜的雨到天亮才停，屋檐滴滴答答。\n\n信封被她收进了抽屉，不打算给他看了。\n`;
        await c.edit(rewritten);
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        expect(await c.text()).toBe(rewritten);
    });

    it("作者在稿段中间插了一整段：先问，要删的原话与他写的那段都交出来；照着确认才换", async () => {
        const c = await used(AUTHOR);
        const added = "【作者新插的一整段：母亲的电话在这时响了，他没有接。】";
        await c.edit(c.landed.replace("没有断过。\n", `没有断过。\n\n${added}\n`));
        const before = await c.text();
        const asked = await c.commit(c.second, {mode: "switch"});
        expect(asked).toMatchObject({ok: false, code: "draft-edited", span: {authored: [added], whole: false}});
        expect(await c.text()).toBe(before);
        if (asked.ok || asked.span === undefined) throw new Error("expected a span");
        expect(before.split(asked.span.removed)).toHaveLength(2);
        expect((await c.commit(c.second, {mode: "switch", confirmed: asked.span.fingerprint})).ok).toBe(true);
        expect(await c.text()).toBe(before.replace(asked.span.removed, V2));
        expect(await c.text()).toContain(AUTHOR.trim());
    });

    it("稿的末段没了，作者后文有一句和它很像：不从稿首一路圈到那一句", async () => {
        const c = await used("", "雨下了一整夜，檐角的水线一直没有断过。\n\n“你走吧，别再回来了。”他说。");
        const written = "雨下了一整夜，檐角的水线一直没有断过。\n\n作者写的第一大段，讲了整整一个下午的事。\n\n作者写的第二大段，母亲的账本被翻了出来。\n\n很多年后她又听见那句“你走吧，别再回来了。”他说。\n\n结尾。\n";
        await c.edit(written);
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        // 作者那一句正好是全章最后一句也一样。
        await c.edit(written.replace("\n\n结尾。", ""));
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        expect(await c.text()).toBe(written.replace("\n\n结尾。", ""));
    });

    it("撤回以后，作者自己的句子里含着和短稿一样的一句：不改在他句子中间", async () => {
        const c = await used(AUTHOR, "“好。”");
        const own = `${AUTHOR}\n她低声说：“好。”然后挂了电话。\n`;
        await c.edit(own);
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        expect(await c.text()).toBe(own);
    });

    it("要换成的那一版作者自己已经整份贴在别处：不写第二遍，也不说换成了", async () => {
        const c = await used(AUTHOR);
        expect((await c.commit(c.second, {mode: "switch"})).ok).toBe(true);
        expect((await c.commit(c.first, {mode: "switch"})).ok).toBe(true);
        const pasted = `${await c.text()}\n${V2}\n`;
        await c.edit(pasted);
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "already-there"});
        expect(await c.text()).toBe(pasted);
    });
});

describe("换、问、不动各在什么时候", () => {
    it("在稿的前后接着写：不问就换，前后的字一个不动，别的换行也照旧", async () => {
        const c = await used(AUTHOR);
        await c.edit(`楔子。\n\n${c.landed}\n作者接着写的一段。\n`);
        expect((await c.commit(c.second, {mode: "switch"})).ok).toBe(true);
        expect(await c.text()).toBe(`楔子。\n\n${AUTHOR}\n${V2}\n\n作者接着写的一段。\n`);
    });

    it("问过以后那一段又变了：原来的点头不算，重新问；没点头的一个字不动", async () => {
        const c = await used(AUTHOR);
        await c.edit(c.landed.replace("闪了两下", "闪了三下"));
        const asked = await c.commit(c.second, {mode: "switch"});
        if (asked.ok || asked.span === undefined) throw new Error("expected to be asked");
        expect(asked.span.authored).toEqual(["走廊尽头的灯闪了三下，没有人去管它。"]);
        const later = c.landed.replace("闪了两下", "闪了四下，灭了");
        await c.edit(later);
        expect(await c.commit(c.second, {mode: "switch", confirmed: asked.span.fingerprint})).toMatchObject({ok: false, code: "draft-edited", span: {authored: ["走廊尽头的灯闪了四下，灭了，没有人去管它。"]}});
        expect(await c.text()).toBe(later);
    });

    it.each([
        ["删了首段", "雨下了一整夜，檐角的水线一直没有断过。\n\n", ""],
        ["删了末段", "\n\n她把信封压在茶杯底下，等他回来拆。", ""],
        ["首段重写了", "雨下了一整夜，檐角的水线一直没有断过。", "那天没有下雨。"],
        ["末段重写了", "她把信封压在茶杯底下，等他回来拆。", "信她烧了。"],
    ])("%s：从哪到哪仍说得准，问过才换", async (_what, from, to) => {
        const c = await used(AUTHOR);
        const edited = c.landed.replace(from, to);
        await c.edit(edited);
        const asked = await c.commit(c.second, {mode: "switch"});
        if (asked.ok || asked.span === undefined) throw new Error("expected to be asked");
        expect(asked.span.authored).toEqual(to === "" ? [] : [to]);
        expect((await c.commit(c.second, {mode: "switch", confirmed: asked.span.fingerprint})).ok).toBe(true);
        expect(await c.text()).toBe(`${AUTHOR}\n${V2}\n`);
    });

    it("撤回以后作者自己写出同样的首句、末句：看见过撤回，就不再当成那一稿", async () => {
        const c = await used(AUTHOR);
        await c.edit(AUTHOR);
        expect((await c.versions()).filter((item) => item.active)).toEqual([]);
        const own = `${AUTHOR}\n雨下了一整夜，檐角的水线一直没有断过。\n\n这一段完全是作者自己想的。\n\n她把信封压在茶杯底下，等他回来拆。\n`;
        await c.edit(own);
        expect(await c.commit(c.second, {mode: "switch"})).toMatchObject({ok: false, code: "draft-missing"});
        // 重做回来的又算在用。
        await c.edit(c.landed);
        expect((await c.versions()).find((item) => item.active)?.runId).toBe(c.first);
        expect((await c.commit(c.second, {mode: "switch"})).ok).toBe(true);
    });

    it("找不到原来那段以后，作者选接到后面：接在最后，前面一个字不动，只接一遍", async () => {
        const c = await used(AUTHOR);
        const rewritten = `${AUTHOR}\n整段都不要了，换了个写法。\n`;
        await c.edit(rewritten);
        for (let click = 0; click < 2; click++) expect((await c.commit(c.second, {mode: "append", expectedBaselineHash: undefined})).ok).toBe(true);
        expect(await c.text()).toBe(`${rewritten}\n${V2}\n`);
    });

    it("平常的收下也不悄悄盖：换掉整章的稿，开写以后正文变过就先把整章摆给作者看", async () => {
        const c = await chapter(AUTHOR);
        const run = await c.write(V1, {placement: "replace"});
        const typed = `${AUTHOR}\n写稿的时候作者又打的一段。\n`;
        await c.edit(typed);
        const asked = await c.commit(run);
        expect(asked).toMatchObject({ok: false, code: "draft-edited", span: {removed: typed, whole: true}});
        expect(await c.text()).toBe(typed);
        if (asked.ok || asked.span === undefined) throw new Error("expected to be asked");
        expect((await c.commit(run, {confirmed: asked.span.fingerprint})).ok).toBe(true);
        expect(await c.text()).toBe(`${V1}\n`);
    });

    it("编辑器里没存的字也算改过；看没存的字不当成撤回", async () => {
        const c = await used(AUTHOR);
        const listed = await c.scene.pipeline.listVersions("P", "9", undefined, c.landed.replace("闪了两下", "闪了三下"));
        expect(listed.ok && listed.value[0]).toMatchObject({active: true, editedInChapter: true, inProse: {text: expect.stringContaining("闪了三下")}});
        const blank = await c.scene.pipeline.listVersions("P", "9", undefined, "");
        expect(blank.ok && blank.value.some((item) => item.active)).toBe(false);
        expect((await c.versions())[0]).toMatchObject({active: true, editedInChapter: false});
    });

    it("接到后面以后照它再写一版：看过清单也一样，新的一版换的是接在后面的那一段", async () => {
        const c = await used(AUTHOR);
        const first = (await c.versions())[0]!.runId;
        const second = await c.write(V2, {alternativeOf: {run: first}});
        expect((await c.commit(second, {mode: "append"})).ok).toBe(true);
        await c.versions();
        const third = await c.write(V3, {alternativeOf: {run: second}});
        expect((await c.commit(third, {mode: "switch"})).ok).toBe(true);
        expect(await c.text()).toBe(`${c.landed.trimEnd()}\n\n${V3}\n`);
    });
});

it("正文停在半截时选了接到最后：另起一段，不粘进那半句里", async () => {
    const c = await chapter("他站在门外。\n");
    const pushed = Promise.withResolvers<void>();
    c.scene.host.model.queue(streamingHang("他伸手去", pushed.resolve));
    const started = await c.scene.pipeline.start({project: "P", requestId: "half", chapterId: "9", chapterPath: "manuscripts.binder/00009-旧信.md", outline: "细纲", targetWords: 1000, placement: "append"});
    if (!started.ok) throw new Error(started.detail);
    await pushed.promise;
    await c.scene.workflow.stop(started.value.run);
    const half = await c.scene.workflow.settled(started.value.run, new AbortController().signal);
    const cut = half.ok ? half.value.snapshots.at(-1)!.snapshotId : "";
    expect((await c.commit(started.value.run, {snapshotId: cut})).ok).toBe(true);
    const other = await c.write(V2, {alternativeOf: {run: started.value.run}});
    expect((await c.commit(other, {mode: "append"})).ok).toBe(true);
    expect(await c.text()).toBe(`他站在门外。\n\n他伸手去\n\n${V2}\n`);
});

describe("留得住", () => {
    it("换成第二版、撤回到第一版、再点一次第一版：写到超过上限，正文里的第一版还在清单里", async () => {
        const c = await chapter(AUTHOR, {maxKeptPerProject: 0});
        const first = await c.write(V1);
        expect((await c.commit(first)).ok).toBe(true);
        const landed = await c.text();
        const second = await c.write(V2, {alternativeOf: {run: first}});
        expect((await c.commit(second, {mode: "switch"})).ok).toBe(true);
        await c.edit(landed);
        expect((await c.commit(first, {mode: "switch"})).ok).toBe(true);
        for (let extra = 0; extra < 11; extra++) await c.write(`第${String(extra)}版另写的一段话，和别的都不同。`, {alternativeOf: {run: first}});
        expect((await c.versions()).find((item) => item.active)?.runId).toBe(first);
    });

    it("前半段和接着写的后半段都在用：两段都留着，也都标在用", async () => {
        const c = await chapter("", {maxKeptPerProject: 0});
        const half = await c.write(V1);
        expect((await c.commit(half)).ok).toBe(true);
        const rest = await c.write(V2);
        expect((await c.commit(rest)).ok).toBe(true);
        for (let extra = 0; extra < 10; extra++) await c.write(`第${String(extra)}版另写的一段话，和别的都不同。`, {alternativeOf: {run: rest}});
        expect((await c.versions()).filter((item) => item.active).map((item) => item.runId)).toEqual([half, rest]);
    });
});

describe("写前交代", () => {
    it("有剧情那边的口、却拼不出简报：交代的话先扣下，开始写时就知道，不发给写手", async () => {
        const c = await chapter("", {plotBrief: {fetchPipelineBrief: async () => null}});
        const run = await c.write(V1, {instruction: "别写破旅人就是勇者"});
        expect(JSON.stringify(c.scene.host.model.requests)).not.toContain("别写破旅人就是勇者");
        const started = await c.scene.workflow.get(run);
        expect(started.ok && started.value.input).toMatchObject({instruction: "别写破旅人就是勇者", instructionWithheld: true});
        expect((await c.versions())[0]).toMatchObject({instruction: "别写破旅人就是勇者", instructionWithheld: true});
    });
});
