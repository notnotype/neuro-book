/**
 * 活页夹章卷成对写与撤销补偿单测（docs/specs/plot/beats.md 输出 17、验收 6、验收 9）：
 * 使用真实磁盘 `manuscripts.binder/`、跨进程锁与真实 `WorldService` 核对章卷的新建/改名/重排/删章/删卷、
 * 非空拒收（`chapter-not-empty`/`volume-not-empty`）、世界线 `<segment>` 保留及撤销恢复。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {createHash} from "node:crypto";
import {mkdir, readdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {buildDiagnosticRegistry, buildMarkRegistry, buildRecordRegistry, buildRegistry} from "@notnotype/nb-canon";
import {nodeFiles, WorldService} from "@notnotype/nb-canon/node";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {BINDER_DIR, BINDER_MANIFEST, chapterText, chapterTitles, parseBinder, readBinder} from "nbook/plugins/canon/backend/binder";
import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {composeClearChapterTellings} from "../core/beats/tellings";
import {PLOT_MARKS, PLOT_RECORDS} from "../shared/declarations";
import {BinderManager} from "./binder";

let tmpRoot = "";
const closers: (() => Promise<void> | void)[] = [];

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("neuro-book-plot-binder", "unit");
});

afterEach(async () => {
    for (const close of closers.splice(0)) await close();
});

afterAll(async () => {
    if (tmpRoot !== "") await rm(tmpRoot, {recursive: true, force: true});
});

async function openBinderFixture(name: string, initialXml?: string, files: Readonly<Record<string, string>> = {}) {
    const projectRoot = join(tmpRoot, name);
    const binderDir = join(projectRoot, BINDER_DIR);
    await mkdir(join(projectRoot, ".nbook", "world", "log"), {recursive: true});
    await mkdir(join(projectRoot, ".nbook", "locks"), {recursive: true});
    if (initialXml !== undefined || Object.keys(files).length > 0) {
        await mkdir(binderDir, {recursive: true});
    }
    if (initialXml !== undefined) {
        await writeFile(join(binderDir, BINDER_MANIFEST), initialXml, "utf8");
    }
    for (const [filename, content] of Object.entries(files)) {
        await writeFile(join(binderDir, filename), content, "utf8");
    }

    const initial = await readBinder(projectRoot);
    const opened = await WorldService.open(
        {
            files: nodeFiles,
            lock: {acquire: async () => ({release: async () => undefined})},
            logDir: join(projectRoot, ".nbook", "world", "log"),
            sideDir: join(projectRoot, ".nbook", "world"),
            cachePath: join(projectRoot, ".nbook", "cache", "reductions.jsonl"),
            chapterText: (chapter) => chapterText(projectRoot, chapter),
            digest: (text) => createHash("sha256").update(text).digest("hex"),
            clock: () => Date.now(),
            now: () => new Date().toISOString(),
        },
        {
            chapters: initial.ok ? initial.chapters : [],
            ...(initial.ok ? {chapterLines: initial.lines, groups: initial.groups} : {}),
            chapterTitles: chapterTitles(projectRoot),
            registry: buildRegistry([]),
            marks: buildMarkRegistry(PLOT_MARKS.map(({id, ...declaration}) => ({plugin: "nbook.plot", declaration: {...declaration, id}}))),
            records: buildRecordRegistry(PLOT_RECORDS.map(({id, ...declaration}) => ({plugin: "nbook.plot", declaration: {...declaration, id}}))),
            diagnostics: buildDiagnosticRegistry([]),
        },
    );
    if ("code" in opened) throw new Error(`WorldService open failed: ${opened.code}`);
    closers.push(() => opened.stop());

    const canon: Pick<CanonProject, "snapshot" | "reloadBinder"> = {
        snapshot: async () => opened.snapshot(),
        reloadBinder: async () => {
            const read = await readBinder(projectRoot);
            await opened.setChapters(
                read.ok ? read.chapters : "invalid",
                read.ok ? read.lines : undefined,
                chapterTitles(projectRoot),
                read.ok ? read.groups : undefined,
            );
        },
    };
    const warnings: string[] = [];
    const manager = new BinderManager(projectRoot, canon, (event, detail) => warnings.push(`${event}:${detail}`));
    return {projectRoot, binderDir, service: opened, manager, warnings};
}

describe("活页夹章卷读写与安全删除（plot.beats 输出 17）", () => {
    test("空书新建章、改名同步章节文件名、调序与撤销补偿", async () => {
        const fx = await openBinderFixture("empty-book");

        // 1. 空书新建第 1 章与第 2 章
        const c1 = await fx.manager.createChapter({title: "初入星城"});
        expect(c1.ok).toBe(true);
        if (!c1.ok) return;
        expect(c1.value.chapterId).toBe("1");
        expect(fx.service.chapters().items.map((c) => ({id: c.id, title: c.title}))).toEqual([{id: "1", title: "初入星城"}]);

        const c2 = await fx.manager.createChapter({title: "夜雨敲门", afterChapterId: "1"});
        expect(c2.ok).toBe(true);
        if (!c2.ok) return;
        expect(c2.value.chapterId).toBe("2");
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "2"]);

        // 2. 改名同步 binder.xml 与文件名
        const renamed = await fx.manager.renameChapter("2", "骤雨惊雷");
        expect(renamed.ok).toBe(true);
        if (!renamed.ok) return;
        expect(fx.service.chapters().items.find((c) => c.id === "2")?.title).toBe("骤雨惊雷");
        const diskNames = await readdir(fx.binderDir);
        expect(diskNames).toContain("00002-骤雨惊雷.md");
        expect(diskNames).not.toContain("00002-夜雨敲门.md");

        // 3. 调序把第 2 章挪到第 1 章之前
        const moved = await fx.manager.moveChapter({chapterId: "2", beforeChapterId: "1"});
        expect(moved.ok).toBe(true);
        if (!moved.ok) return;
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["2", "1"]);

        // 4. 依次撤销调序、改名、建第 2 章
        expect((await fx.manager.restoreBinder(moved.value.beforeXml, moved.value.fileUndo)).ok).toBe(true);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "2"]);

        expect((await fx.manager.restoreBinder(renamed.value.beforeXml, renamed.value.fileUndo)).ok).toBe(true);
        expect(fx.service.chapters().items.find((c) => c.id === "2")?.title).toBe("夜雨敲门");

        expect((await fx.manager.restoreBinder(c2.value.beforeXml, c2.value.fileUndo)).ok).toBe(true);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1"]);
        expect(await readdir(fx.binderDir)).not.toContain("00002-夜雨敲门.md");
    });

    test("卷的新建/改名/调序/跨卷移章与非空拒收 volume-not-empty，保留章节 worldline 与 segment", async () => {
        const xml = `<binder nextId="4">
  <chapter id="1" title="序幕" line="r1">
    <segment from="5" line="main"/>
  </chapter>
  <chapter id="2" title="出发"/>
</binder>\n`;
        const fx = await openBinderFixture("volumes", xml, {
            "00001-序幕.md": "",
            "00002-出发.md": "",
        });

        // 在扁平书里建第二卷：原有根级章归入首卷「正文」，新建空卷「卷二」
        const v2 = await fx.manager.createVolume({title: "卷二 远行"});
        expect(v2.ok).toBe(true);
        if (!v2.ok) return;
        expect(fx.service.chapters().groups).toEqual([
            {kind: "group", title: "正文", children: [{kind: "chapter", id: "1"}, {kind: "chapter", id: "2"}]},
            {kind: "group", title: "卷二 远行", children: []},
        ]);

        // 删非空卷被拒 volume-not-empty
        const delNonEmpty = await fx.manager.deleteVolume(0);
        expect(delNonEmpty.ok).toBe(false);
        if (!delNonEmpty.ok) expect(delNonEmpty.code).toBe("volume-not-empty");

        // 把第 2 章挪进卷二，重命名卷一，确认第 1 章的 line 和 segment 完好保留
        const moveToV2 = await fx.manager.moveChapter({chapterId: "2", volumeIndex: 1, beforeChapterId: null});
        expect(moveToV2.ok).toBe(true);
        const renameV1 = await fx.manager.renameVolume(0, "卷一 启程");
        expect(renameV1.ok).toBe(true);

        const parsed = parseBinder(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8"));
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
            expect(parsed.lines.get("1")).toEqual([{from: 1, line: "r1"}, {from: 5, line: "main"}]);
            expect(parsed.groups).toEqual([
                {kind: "group", title: "卷一 启程", children: [{kind: "chapter", id: "1"}]},
                {kind: "group", title: "卷二 远行", children: [{kind: "chapter", id: "2"}]},
            ]);
        }

        // 把第 2 章挪回卷一后再删空卷二成功
        await fx.manager.moveChapter({chapterId: "2", volumeIndex: 0, beforeChapterId: null});
        const delEmpty = await fx.manager.deleteVolume(1);
        expect(delEmpty.ok).toBe(true);
        expect(fx.service.chapters().groups).toHaveLength(1);
    });

    test("放在某一章、某一卷后面：下一个是卷、后面还有散章、嵌套的卷里都落在说的位置；说的那一项不在时拒绝，清单不变", async () => {
        const xml = '<binder nextId="5"><chapter id="1"/><group title="上部"><group title="甲"><chapter id="2"/></group><group title="乙"/></group><group title="下部"><chapter id="3"/></group><chapter id="4"/></binder>';
        const fx = await openBinderFixture("after", xml, {"00001-序.md": "", "00002-一.md": "", "00003-二.md": "", "00004-后记.md": ""});
        const shape = () => {
            type Node = ReturnType<typeof fx.service.chapters>["groups"][number];
            const walk = (nodes: readonly Node[]): unknown[] => nodes.map((node) => (node.kind === "chapter" ? node.id : [node.title, ...walk(node.children)]));
            return walk(fx.service.chapters().groups);
        };

        expect((await fx.manager.moveChapter({chapterId: "3", afterChapterId: "1"})).ok).toBe(true);
        expect(shape()).toEqual(["1", "3", ["上部", ["甲", "2"], ["乙"]], ["下部"], "4"]);
        // 上部放到最后一卷后面：不越过后面的散章。
        expect((await fx.manager.moveVolume(0, null, 3)).ok).toBe(true);
        expect(shape()).toEqual(["1", "3", ["下部"], ["上部", ["甲", "2"], ["乙"]], "4"]);
        expect((await fx.manager.moveVolume(2, null, 3)).ok).toBe(true);
        expect(shape()).toEqual(["1", "3", ["下部"], ["上部", ["乙"], ["甲", "2"]], "4"]);
        const made = await fx.manager.createVolume({title: "中部", afterVolumeIndex: 0});
        expect(made.ok ? made.value.volumeId : null).toBe("vol-2");
        expect(shape()).toEqual(["1", "3", ["下部"], ["中部"], ["上部", ["乙"], ["甲", "2"]], "4"]);

        const before = await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8");
        for (const refused of [await fx.manager.moveChapter({chapterId: "3", afterChapterId: "99"}), await fx.manager.moveVolume(0, null, 99), await fx.manager.createVolume({afterVolumeIndex: 99})]) {
            expect(refused.ok ? null : refused.code).toBe("not-found");
        }
        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(before);
    });

    test("验收 6 & 验收 9：有正文或生效正文讲述拒收 chapter-not-empty；仅细纲或失联正文讲述可成对删章并按相反顺序撤销回来", async () => {
        const xml = `<binder nextId="4">
  <chapter id="1" title="有正文"/>
  <chapter id="2" title="只有细纲"/>
  <chapter id="3" title="正文已清空"/>
</binder>\n`;
        const fx = await openBinderFixture("delete-paired", xml, {
            "00001-有正文.md": "第一段正文：风信子推门走进雨夜。\n",
            "00002-只有细纲.md": "",
            "00003-正文已清空.md": "早已从第 3 章正文删掉的句子。\n",
        });

        // 写入三条拍：p1 在第 1 章有生效正文讲述；p2 在第 2 章有细纲讲述；p3 先在第 3 章有正文讲述，随后清空第 3 章正文使其失联
        const pub = await fx.service.publish({
            requestId: "seed-beats",
            by: {kind: "author"},
            what: "edit",
            title: "建初始拍与讲述",
            baseVersion: fx.service.status().version,
            puts: [
                {
                    ref: {kind: "change", id: "tmp:p1"},
                    after: {
                        id: "tmp:p1",
                        text: "风信子进门",
                        status: "active",
                        involves: [],
                        by: {kind: "author"},
                        patches: [],
                        told: [{source: "chapter", chapter: "1", order: 1, quote: "风信子推门走进雨夜"}],
                    },
                },
                {
                    ref: {kind: "change", id: "tmp:p2"},
                    after: {
                        id: "tmp:p2",
                        text: "整理线索",
                        status: "active",
                        involves: [],
                        by: {kind: "author"},
                        patches: [],
                        told: [{source: "outline", chapter: "2", order: 1, anchor: "整理线索"}],
                    },
                },
                {
                    ref: {kind: "change", id: "tmp:p3"},
                    after: {
                        id: "tmp:p3",
                        text: "旧句已删",
                        status: "active",
                        involves: [],
                        by: {kind: "author"},
                        patches: [],
                        told: [{source: "chapter", chapter: "3", order: 1, quote: "早已从第 3 章正文删掉的句子"}],
                    },
                },
            ],
        });
        if (!pub.ok) throw new Error(`publish failed: ${JSON.stringify(pub)}`);
        expect(pub.ok).toBe(true);

        // 清空第 3 章正文并通知世界重读，使 p3 的正文讲述变为失联（验收 9）
        await writeFile(join(fx.binderDir, "00003-正文已清空.md"), "   \n", "utf8");
        fx.service.textChanged("3");

        // 1. 删有正文的第 1 章：被拒 chapter-not-empty
        const checkCh1 = await fx.manager.checkChapterDeletable("1");
        expect(checkCh1.ok).toBe(false);
        if (!checkCh1.ok) expect(checkCh1.code).toBe("chapter-not-empty");

        const worldCheckCh1 = composeClearChapterTellings({view: fx.service.snapshot().view, chapters: ["1", "2", "3"]}, "1");
        expect(worldCheckCh1.ok).toBe(false);
        if (!worldCheckCh1.ok) expect(worldCheckCh1.code).toBe("chapter-not-empty");

        // 2. 删只有细纲的第 2 章（先世界去讲述 -> 再活页夹删章）
        expect((await fx.manager.checkChapterDeletable("2")).ok).toBe(true);
        const clearCh2 = composeClearChapterTellings({view: fx.service.snapshot().view, chapters: ["1", "2", "3"]}, "2");
        expect(clearCh2.ok).toBe(true);
        if (!clearCh2.ok) return;
        expect(clearCh2.puts.length).toBe(1);
        const worldPub2 = await fx.service.publish({
            requestId: "del-ch2-world",
            by: {kind: "author"},
            what: "edit",
            title: "删章（清空讲述）",
            baseVersion: fx.service.status().version,
            puts: clearCh2.puts,
        });
        expect(worldPub2.ok).toBe(true);
        if (!worldPub2.ok) return;
        const binderDel2 = await fx.manager.deleteChapter("2");
        expect(binderDel2.ok).toBe(true);
        if (!binderDel2.ok) return;
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "3"]);
        const p2AfterDel = fx.service.snapshot().view.object({kind: "change", id: pub.ids["tmp:p2"]!});
        expect(p2AfterDel && typeof p2AfterDel === "object" && "told" in p2AfterDel ? (p2AfterDel as {told: unknown[]}).told : []).toHaveLength(0);

        // 相反顺序撤销：先恢活页夹 -> 再还原世界修订，章与细纲讲述都回来
        const restoreCh2 = await fx.manager.restoreBinder(binderDel2.value.beforeXml, binderDel2.value.fileUndo);
        expect(restoreCh2.ok).toBe(true);
        const revertWorld2 = await fx.service.revert(
            worldPub2.revision.id,
            false,
            {
                requestId: "undo-del-ch2-world",
                by: {kind: "author"},
                title: "撤销删章",
            },
        );
        if (!revertWorld2.ok) throw new Error(`revertWorld2 failed: ${JSON.stringify(revertWorld2)}`);
        expect(revertWorld2.ok).toBe(true);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "2", "3"]);
        const p2Restored = fx.service.snapshot().view.object({kind: "change", id: pub.ids["tmp:p2"]!});
        expect(p2Restored && typeof p2Restored === "object" && "told" in p2Restored ? (p2Restored as {told: unknown[]}).told : []).toHaveLength(1);

        // 3. 验收 9：第 3 章正文已清空、只剩失联正文讲述时，可成对删章并去掉失联讲述
        expect((await fx.manager.checkChapterDeletable("3")).ok).toBe(true);
        const clearCh3 = composeClearChapterTellings({view: fx.service.snapshot().view, chapters: ["1", "2", "3"]}, "3");
        expect(clearCh3.ok).toBe(true);
        if (!clearCh3.ok) return;
        expect(clearCh3.puts.length).toBe(1);
        const worldPub3 = await fx.service.publish({
            requestId: "del-ch3-world",
            by: {kind: "author"},
            what: "edit",
            title: "删章（清空失联讲述）",
            baseVersion: fx.service.status().version,
            puts: clearCh3.puts,
        });
        expect(worldPub3.ok).toBe(true);
        const binderDel3 = await fx.manager.deleteChapter("3");
        expect(binderDel3.ok).toBe(true);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "2"]);
        const p3AfterDel = fx.service.snapshot().view.object({kind: "change", id: pub.ids["tmp:p3"]!});
        expect(p3AfterDel && typeof p3AfterDel === "object" && "told" in p3AfterDel ? (p3AfterDel as {told: unknown[]}).told : []).toHaveLength(0);
    });
});

/** 清单里每一卷有哪些章；散章记在空名字下。 */
async function volumes(projectRoot: string): Promise<Record<string, readonly string[]>> {
    const read = await readBinder(projectRoot);
    if (!read.ok) throw new Error("清单读不出来");
    const found: Record<string, string[]> = {};
    for (const node of read.groups) {
        if (node.kind === "chapter") (found[""] ??= []).push(node.id);
        else found[node.title] = node.children.flatMap((child) => child.kind === "chapter" ? [child.id] : []);
    }
    return found;
}
const TWO_VOLUMES = `<binder nextId="4"><group title="第一卷"><chapter id="1"/><chapter id="2"/></group><group title="第二卷"><chapter id="3"/></group></binder>`;
const TWO_VOLUME_FILES = {"00001-一.md": "甲", "00002-二.md": "乙", "00003-三.md": "丙"};
const inBinder = (path: string): string => `${BINDER_DIR}/${path}`;

describe("跟上资源管理器里的改动", () => {
    test("新建的章节文件收进最后一卷：编号空着就用它的，没有编号、没补零或被占着的给下一个编号并改文件名", async () => {
        const fx = await openBinderFixture("follow-create", TWO_VOLUMES, {...TWO_VOLUME_FILES, "00004-直建.md": "", "随手.md": "", "00002-撞号.md": "", "2024-日记.md": ""});
        const followed = await fx.manager.followFiles(["00004-直建.md", "随手.md", "00002-撞号.md", "2024-日记.md"].map((name) => ({path: inBinder(name), from: null})));
        expect(followed).toEqual({ok: true, value: {changed: true}});
        const names = (await readdir(fx.binderDir)).sort();
        expect(names).toEqual(["00001-一.md", "00002-二.md", "00003-三.md", "00004-直建.md", "00005-随手.md", "00006-撞号.md", "00007-2024-日记.md", BINDER_MANIFEST]);
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["1", "2"], "第二卷": ["3", "4", "5", "6", "7"]});
        expect(fx.service.chapters().items.map((item) => item.title)).toEqual(["一", "二", "三", "直建", "随手", "撞号", "2024-日记"]);
    });

    test("隐藏文件、别的后缀、活页夹外面的文件不动清单；没有变化时不重写清单", async () => {
        const fx = await openBinderFixture("follow-ignore", TWO_VOLUMES, {...TWO_VOLUME_FILES, ".草稿.md": "", "笔记.txt": ""});
        for (const path of [inBinder(".草稿.md"), inBinder("笔记.txt"), "大纲.md", inBinder("00001-一.md")]) {
            expect(await fx.manager.followFiles([{path, from: null}])).toEqual({ok: true, value: {changed: false}});
        }
        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(TWO_VOLUMES);
    });

    test("挪进子文件夹换到同名的卷，没有这一卷就建；挪回活页夹根下留在原来的卷", async () => {
        const fx = await openBinderFixture("follow-move", TWO_VOLUMES, TWO_VOLUME_FILES);
        const move = async (from: string, to: string): Promise<void> => {
            await mkdir(join(fx.binderDir, dirname(to)), {recursive: true});
            await rename(join(fx.binderDir, from), join(fx.binderDir, to));
            expect((await fx.manager.followFiles([{path: inBinder(to), from: inBinder(from)}])).ok).toBe(true);
        };
        await move("00001-一.md", "第二卷/00001-一.md");
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["2"], "第二卷": ["3", "1"]});
        await move("00002-二.md", "番外/00002-二.md");
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": [], "第二卷": ["3", "1"], "番外": ["2"]});
        expect(await chapterText(fx.projectRoot, "2")).toBe("乙");
        await move("番外/00002-二.md", "00002-二.md");
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": [], "第二卷": ["3", "1"], "番外": ["2"]});
    });

    test("改文件名就是改章名；把编号改掉或去掉时补回去，章还是那一章", async () => {
        const fx = await openBinderFixture("follow-rename", TWO_VOLUMES, TWO_VOLUME_FILES);
        for (const [from, to, left] of [["00001-一.md", "00001-雨夜.md", "00001-雨夜.md"], ["00001-雨夜.md", "晴天.md", "00001-晴天.md"], ["00001-晴天.md", "00009-雪.md", "00001-雪.md"]] as const) {
            await rename(join(fx.binderDir, from), join(fx.binderDir, to));
            await fx.manager.followFiles([{path: inBinder(to), from: inBinder(from)}]);
            expect(await readdir(fx.binderDir)).toContain(left);
            expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["1", "2"], "第二卷": ["3"]});
        }
        expect(fx.service.chapters().items[0]?.title).toBe("雪");
    });

    test("子文件夹改名：同名的卷跟着改，里面的章都还在", async () => {
        const fx = await openBinderFixture("follow-folder", TWO_VOLUMES, {"00001-一.md": "甲", "00002-二.md": "乙"});
        await mkdir(join(fx.binderDir, "远行"));
        await writeFile(join(fx.binderDir, "远行", "00003-三.md"), "丙");
        await fx.manager.followFiles([{path: inBinder("远行"), from: inBinder("第二卷")}]);
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["1", "2"], "远行": ["3"]});
    });

    test("撤销更早的改动时，这以后收进来的章留在目录里", async () => {
        const fx = await openBinderFixture("follow-undo", TWO_VOLUMES, TWO_VOLUME_FILES);
        const renamed = await fx.manager.renameVolume(0, "启程");
        if (!renamed.ok) throw new Error(renamed.code);
        await writeFile(join(fx.binderDir, "00004-四.md"), "丁");
        await fx.manager.followFiles([{path: inBinder("00004-四.md"), from: null}]);
        expect((await fx.manager.restoreBinder(renamed.value.beforeXml)).ok).toBe(true);
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["1", "2"], "第二卷": ["3", "4"]});
    });
});

describe("名字与缺省名", () => {
    test("写进文件名放不下的名字拒绝，返回 name-too-long，什么都不留下", async () => {
        const fx = await openBinderFixture("long-name", TWO_VOLUMES, TWO_VOLUME_FILES);
        expect(await fx.manager.createChapter({title: "长".repeat(100)})).toMatchObject({ok: false, code: "name-too-long"});
        expect(await fx.manager.renameChapter("1", "长".repeat(81))).toMatchObject({ok: false, code: "name-too-long"});
        expect((await readdir(fx.binderDir)).sort()).toEqual([...Object.keys(TWO_VOLUME_FILES), BINDER_MANIFEST]);
        expect((await fx.manager.renameChapter("1", "长".repeat(80))).ok).toBe(true);
    });

    test("在子文件夹里的章改名后还在那个文件夹里", async () => {
        const fx = await openBinderFixture("rename-in-folder", TWO_VOLUMES, {"00001-一.md": "甲", "00002-二.md": "乙"});
        await mkdir(join(fx.binderDir, "第二卷"));
        await writeFile(join(fx.binderDir, "第二卷", "00003-三.md"), "丙");
        expect((await fx.manager.renameChapter("3", "远行")).ok).toBe(true);
        expect(await readdir(join(fx.binderDir, "第二卷"))).toEqual(["00003-远行.md"]);
    });
});

/** 在主线第一章上建一条分支线，返回线 id。 */
async function secondLine(fx: Awaited<ReturnType<typeof openBinderFixture>>): Promise<string> {
    const first = await fx.manager.createChapter({title: "开头"});
    if (!first.ok) throw new Error(first.code);
    const change = (id: string, extra: object) => ({
        ref: {kind: "change" as const, id},
        after: {id, text: id, at: {edge: "end"}, told: [], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra},
    });
    const made = await fx.service.publish({
        requestId: "seed-line",
        by: {kind: "author"},
        what: "edit",
        title: "分出一条线",
        baseVersion: fx.service.status().version,
        puts: [change("tmp:cut", {}), change("tmp:fork", {nature: "fork", at: {after: "tmp:cut"}, fork: {line: "tmp:line", name: "第二遍", parent: "main", cut: "tmp:cut", type: "branch"}})],
    });
    if (!made.ok) throw new Error(JSON.stringify(made));
    return made.ids["tmp:line"]!;
}

describe("章讲哪条线（plot.beats 输出 26）", () => {
    test("新建章带线照写进清单、建好就讲这条线；不带是主线，排在讲别的线的章后面也一样；改讲别的线能撤销；没有的线拒绝且清单不变", async () => {
        const fx = await openBinderFixture("chapter-line");
        const line = await secondLine(fx);
        const lineOf = (chapter: string) => fx.service.chapters().items.find((item) => item.id === chapter)?.lines[0]?.line;

        const second = await fx.manager.createChapter({title: "第二遍", line});
        if (!second.ok) throw new Error(second.code);
        expect(second.value.afterXml).toContain(`line="${line}"`);
        expect(lineOf(second.value.chapterId!)).toBe(line);

        const after = await fx.manager.createChapter({title: "回到主线", afterChapterId: second.value.chapterId!});
        if (!after.ok) throw new Error(after.code);
        expect(lineOf(after.value.chapterId!)).toBe("main");

        const moved = await fx.manager.setChapterLine(after.value.chapterId!, line);
        if (!moved.ok) throw new Error(moved.code);
        expect(lineOf(after.value.chapterId!)).toBe(line);
        expect((await fx.manager.setChapterLine(after.value.chapterId!, "main")).ok).toBe(true);
        expect(lineOf(after.value.chapterId!)).toBe("main");
        expect((await fx.manager.restoreBinder(moved.value.afterXml)).ok).toBe(true);
        expect(lineOf(after.value.chapterId!)).toBe(line);

        const before = await readFile(join(fx.binderDir, "binder.xml"), "utf8");
        expect(await fx.manager.createChapter({title: "没有的线", line: "line_none"})).toMatchObject({ok: false, code: "line-not-found"});
        expect(await fx.manager.setChapterLine(second.value.chapterId!, "line_none")).toMatchObject({ok: false, code: "line-not-found"});
        expect(await fx.manager.setChapterLine("999", line)).toMatchObject({ok: false, code: "not-found"});
        expect(await readFile(join(fx.binderDir, "binder.xml"), "utf8")).toBe(before);

        // 一章分几段讲不同的线：没有“整章讲哪条线”可改
        const segmented = before.replace(/<chapter id="1"([^>]*?)\/>/u, `<chapter id="1"$1><segment from="开头" line="${line}"/></chapter>`);
        expect(segmented).not.toBe(before);
        expect((await fx.manager.restoreBinder(segmented)).ok).toBe(true);
        const kept = await readFile(join(fx.binderDir, "binder.xml"), "utf8");
        expect(await fx.manager.setChapterLine("1", line)).toMatchObject({ok: false, code: "invalid-input"});
        expect(await readFile(join(fx.binderDir, "binder.xml"), "utf8")).toBe(kept);
    });
});

describe("单次原子批量挪章与单步撤销（Issue #290 Phase 1，plot.beats 输出 17）", () => {
    test("倒序点选按阅读相对序保序：甲[1,2,3] 乙[4,5] 先选 4 后选 2 放到 5 后 -> 甲[1,3] 乙[5,2,4]，一次撤销恢复原树", async () => {
        const xml = `<binder nextId="6">
  <group title="甲">
    <chapter id="1" title="一"/>
    <chapter id="2" title="二" line="r1">
      <segment from="3" line="main"/>
    </chapter>
    <chapter id="3" title="三"/>
  </group>
  <group title="乙">
    <chapter id="4" title="四"/>
    <chapter id="5" title="五"/>
  </group>
</binder>\n`;
        const files = {
            "00001-一.md": "第一章正文",
            "00002-二.md": "第二章正文\n第二段\n第三段",
            "00003-三.md": "第三章正文",
            "乙/00004-四.md": "子文件夹里的第四章正文",
            "00005-五.md": "第五章正文",
        };
        const fx = await openBinderFixture("batch-reverse-order", xml, {});
        await mkdir(join(fx.binderDir, "乙"), {recursive: true});
        for (const [rel, body] of Object.entries(files)) {
            await writeFile(join(fx.binderDir, rel), body, "utf8");
        }
        await fx.service.setChapters(
            ["1", "2", "3", "4", "5"],
            new Map([["2", [{from: 1, line: "r1"}, {from: 3, line: "main"}]]]),
            chapterTitles(fx.projectRoot),
            (await readBinder(fx.projectRoot)).ok ? (await readBinder(fx.projectRoot) as {ok: true; groups: ReturnType<typeof fx.service.chapters>["groups"]}).groups : undefined,
        );

        const moved = await fx.manager.moveChapters({chapterIds: ["4", "2"], afterChapterId: "5"});
        expect(moved.ok).toBe(true);
        if (!moved.ok) return;
        expect(moved.value.noop).toBeUndefined();
        expect(moved.value.chapterIds).toEqual(["2", "4"]);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "3", "5", "2", "4"]);
        expect(await volumes(fx.projectRoot)).toEqual({"甲": ["1", "3"], "乙": ["5", "2", "4"]});

        // 正文文件字节与子文件夹路径不变，世界线与 segment 不变
        for (const [rel, body] of Object.entries(files)) {
            expect(await readFile(join(fx.binderDir, rel), "utf8")).toBe(body);
        }
        const reparsed = parseBinder(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8"));
        expect(reparsed.ok).toBe(true);
        if (reparsed.ok) {
            expect(reparsed.lines.get("2")).toEqual([{from: 1, line: "r1"}, {from: 3, line: "main"}]);
        }

        // 单步原子撤销完整还原原树
        expect((await fx.manager.restoreBinder(moved.value.beforeXml)).ok).toBe(true);
        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(xml);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "2", "3", "4", "5"]);
        expect(await volumes(fx.projectRoot)).toEqual({"甲": ["1", "2", "3"], "乙": ["4", "5"]});
    });

    test("15 个跨卷不连续章（含嵌套同名卷、空卷与根级散章）一次移入空卷并一步撤销恢复", async () => {
        const xml = `<binder nextId="21">
  <chapter id="1" title="楔子"/>
  <group title="第一卷">
    <chapter id="2"/><chapter id="3"/><chapter id="4"/><chapter id="5"/><chapter id="6"/>
    <group title="番外">
      <chapter id="7"/><chapter id="8"/>
    </group>
  </group>
  <group title="空卷"/>
  <group title="第二卷">
    <chapter id="9"/><chapter id="10"/><chapter id="11"/><chapter id="12"/><chapter id="13"/><chapter id="14"/>
    <group title="番外">
      <chapter id="15"/><chapter id="16"/><chapter id="17"/>
    </group>
  </group>
  <chapter id="18"/><chapter id="19"/><chapter id="20"/>
</binder>\n`;
        const files = Object.fromEntries(Array.from({length: 20}, (_, idx) => [`${String(idx + 1).padStart(5, "0")}-章.md`, `正文-${String(idx + 1)}`]));
        const fx = await openBinderFixture("batch-15-chapters", xml, files);
        const shape = () => {
            type Node = ReturnType<typeof fx.service.chapters>["groups"][number];
            const walk = (nodes: readonly Node[]): unknown[] => nodes.map((node) => (node.kind === "chapter" ? node.id : [node.title, ...walk(node.children)]));
            return walk(fx.service.chapters().groups);
        };

        // 打乱顺序传入 15 个分散在根级、主卷与两个同名子卷「番外」中的章，移入先序下标为 2 的「空卷」（0:第一卷, 1:第一卷/番外, 2:空卷）
        const pickedReversed = ["20", "18", "17", "15", "14", "12", "11", "9", "8", "7", "6", "5", "3", "2", "1"];
        expect(pickedReversed).toHaveLength(15);
        const expectedInOrder = ["1", "2", "3", "5", "6", "7", "8", "9", "11", "12", "14", "15", "17", "18", "20"];

        const moved = await fx.manager.moveChapters({chapterIds: pickedReversed, volumeIndex: 2});
        expect(moved.ok).toBe(true);
        if (!moved.ok) return;
        expect(moved.value.chapterIds).toEqual(expectedInOrder);
        expect(shape()).toEqual([
            ["第一卷", "4", ["番外"]],
            ["空卷", ...expectedInOrder],
            ["第二卷", "10", "13", ["番外", "16"]],
            "19",
        ]);

        // 一次 restoreBinder 恢复全部 20 章与嵌套结构
        expect((await fx.manager.restoreBinder(moved.value.beforeXml)).ok).toBe(true);
        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(xml);
    });

    test("父级卷改变但扁平阅读序不变时仍正常落盘；整树无变化时返回 noop:true 且不改写磁盘", async () => {
        const fx = await openBinderFixture("batch-parent-vs-noop", TWO_VOLUMES, TWO_VOLUME_FILES);
        const normalized = await fx.manager.moveChapters({chapterIds: ["1", "2"], volumeIndex: 0});
        expect(normalized.ok).toBe(true);
        if (normalized.ok) expect(normalized.value.noop).toBe(true);
        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(TWO_VOLUMES);

        // 把卷一末尾的第 2 章挪到卷二第 3 章之前：扁平章序仍是 [1, 2, 3]（世界 version 不变），但卷归属变了 -> 必须落盘且非 noop
        const verBefore = fx.service.status().version;
        const crossGroupSameFlat = await fx.manager.moveChapters({chapterIds: ["2"], beforeChapterId: "3"});
        expect(crossGroupSameFlat.ok).toBe(true);
        if (!crossGroupSameFlat.ok) return;
        expect(crossGroupSameFlat.value.noop).toBeUndefined();
        expect(fx.service.status().version).toBe(verBefore);
        expect(fx.service.chapters().items.map((c) => c.id)).toEqual(["1", "2", "3"]);
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["1"], "第二卷": ["2", "3"]});

        // 已经在第 3 章之前，再挪一次属于整树无变化 -> noop: true，不重写文件
        const xmlAfterCross = await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8");
        const repeatNoop = await fx.manager.moveChapters({chapterIds: ["2"], beforeChapterId: "3"});
        expect(repeatNoop.ok).toBe(true);
        if (repeatNoop.ok) expect(repeatNoop.value.noop).toBe(true);
        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(xmlAfterCross);
    });

    test("无效输入与失效落点严格拒绝，绝不静默退化到活页夹根末", async () => {
        const fx = await openBinderFixture("batch-reject", TWO_VOLUMES, TWO_VOLUME_FILES);
        const before = await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8");

        const invalidCases = [
            await fx.manager.moveChapters({chapterIds: [], volumeIndex: 0}),
            await fx.manager.moveChapters({chapterIds: ["1", "1"], volumeIndex: 1}),
            await fx.manager.moveChapters({chapterIds: ["1"]}),
            await fx.manager.moveChapters({chapterIds: ["1"], beforeChapterId: "3", volumeIndex: 1}),
            await fx.manager.moveChapters({chapterIds: ["1", "2"], beforeChapterId: "2"}),
            await fx.manager.moveChapters({chapterIds: ["1", "2"], afterChapterId: "1"}),
            await fx.manager.moveChapters({chapterIds: ["1"], volumeIndex: -1}),
        ];
        for (const res of invalidCases) {
            expect(res).toMatchObject({ok: false, code: "invalid-input"});
        }

        const missingCases = [
            await fx.manager.moveChapters({chapterIds: ["1", "99"], volumeIndex: 1}),
            await fx.manager.moveChapters({chapterIds: ["1"], beforeChapterId: "99"}),
            await fx.manager.moveChapters({chapterIds: ["1"], afterChapterId: "99"}),
            await fx.manager.moveChapters({chapterIds: ["1"], volumeIndex: 5}),
        ];
        for (const res of missingCases) {
            expect(res).toMatchObject({ok: false, code: "not-found"});
        }

        expect(await readFile(join(fx.binderDir, BINDER_MANIFEST), "utf8")).toBe(before);
        expect(await volumes(fx.projectRoot)).toEqual({"第一卷": ["1", "2"], "第二卷": ["3"]});
    });
});
