/**
 * 项目实例里的作品统计（docs/specs/runtime/projects.md 输出第 16 条，验收 16）：统计接在真实的 Files 场地上（服务端、项目
 * 实例与窗口都是真实内核实例，文件在真实临时目录，变更来自真实的递归监视与文件服务），经项目实例里的本地远程调用订阅
 * `nbook.files/project`。外部修改的一批要推进场地的手动时钟才发出；统计自己的时间（今天、最近编辑的时刻）用另一个手动
 * 时钟，跨午夜由测试推进。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, rename, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {BATCH_DELAY_MS, MAX_BATCH_PATHS} from "nbook/plugins/files/backend/changes";
import {projectFilesContract, TEXT_BUDGET_BYTES} from "nbook/plugins/files/shared/contracts";
import type {WatchMessage} from "nbook/plugins/files/shared/contracts";
import {files, filesScene, remote} from "nbook/plugins/files/testing/scene";
import type {Layout, Scene} from "nbook/plugins/files/testing/scene";
import {dialectTable, type DialectTable} from "@notnotype/nb-markdown-core";
import {BUILTIN_DIALECTS} from "nbook/plugins/markdown/shared/dialects";
import {localDate} from "nbook/shared/local-date";
import {createStatsTracker, lastParagraphExcerpt, wordRulesFingerprint} from "./project/stats-tracker";
import type {ClosedDay, StatsTracker} from "./project/stats-tracker";
import {SHELF_EXCERPT_MAX_LENGTH} from "./shared/contracts";
import type {ProjectStatsSnapshot} from "./shared/contracts";

let tmp = "";
let counter = 0;
const closers: Array<() => Promise<void>> = [];
/** root 读得了任何文件：权限那一例只在普通用户下跑。 */
const privileged = process.getuid?.() === 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-projects", "stats-tracker");
});

afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function scene(project: Layout = {}): Promise<Scene> {
    counter += 1;
    const created = await filesScene(join(tmp, `case-${String(counter)}`), {project});
    closers.push(async () => {
        const results = await created.world.close();
        await rm(created.root, {recursive: true, force: true});
        for (const result of results) expect(result).toMatchObject({status: "closed"});
    });
    return created;
}

interface Tracked {
    readonly tracker: StatsTracker;
    readonly clock: ManualClock;
    readonly records: Array<Omit<DiagnosticInput, "source">>;
    /** 统计换日时交出的日子，按交出的先后。 */
    readonly closed: ClosedDay[];
    /** 统计报告快照变化的次数。 */
    changes(): number;
}

/** 本地时间的毫秒数（月份从 1 起）。 */
const at = (year: number, month: number, day: number, hour = 0, minute = 0): number => new Date(year, month - 1, day, hour, minute).getTime();

/** 生成简单的 `binder.xml` 清单。 */
const binderXml = (ids: ReadonlyArray<number | string>): string => {
    const nextId = ids.reduce<number>((max, id) => Math.max(max, Number(id) + 1), 1);
    return `<binder nextId="${String(nextId)}">${ids.map((id) => `<chapter id="${String(id)}"/>`).join("")}</binder>\n`;
};

/** 构造 `manuscripts.binder/` 下的正文章节路径（五位补零编号）。 */
const chapterPath = (id: number, title: string, folder?: string): string => {
    const name = `${String(id).padStart(5, "0")}-${title}.md`;
    return folder === undefined ? `manuscripts.binder/${name}` : `manuscripts.binder/${folder}/${name}`;
};

/** 在项目实例里起统计：订阅走测试插件 `x.project` 的远程门面，与产品入口同一条本地路径。 */
function track(created: Scene, options: {readonly initial?: ProjectStatsSnapshot | null; readonly now?: number; readonly dialects?: DialectTable; readonly onDayClosed?: (day: ClosedDay) => void} = {}): Tracked {
    const clock = new ManualClock();
    clock.advance(options.now ?? at(2026, 10, 10, 10));
    const records: Array<Omit<DiagnosticInput, "source">> = [];
    const closed: ClosedDay[] = [];
    let changes = 0;
    const client = remote(created.inProject).use(projectFilesContract);
    const tracker = createStatsTracker({
        root: created.project,
        clock,
        initial: options.initial ?? null,
        dialects: options.dialects ?? BUILTIN_TABLE,
        subscribe: (listener, subscribeOptions) => client.events.changes.subscribe({}, listener, subscribeOptions),
        record: (input) => records.push(input),
        changed: () => {
            changes += 1;
        },
        onDayClosed: (day) => {
            closed.push(day);
            options.onDayClosed?.(day);
        },
    });
    closers.push(async () => {
        await tracker.stop();
    });
    tracker.start();
    return {tracker, clock, records, closed, changes: () => changes};
}

async function completed(tracker: StatsTracker): Promise<ProjectStatsSnapshot> {
    return waitUntil("首次统计完成", () => {
        const state = tracker.current();
        return state.status === "complete" ? state.snapshot : null;
    });
}

/** 推进场地的时钟（外部修改合并一批后才发出），直到统计的快照满足条件。 */
function settled(created: Scene, tracker: StatsTracker, description: string, check: (snapshot: ProjectStatsSnapshot) => boolean): Promise<ProjectStatsSnapshot> {
    return waitUntil(description, () => {
        created.world.clock.advance(BATCH_DELAY_MS);
        const snapshot = tracker.snapshot();
        return snapshot !== null && check(snapshot) ? snapshot : null;
    });
}

/** 经文件服务保存（窗口里的写作者）。 */
async function save(created: Scene, path: string, text: string): Promise<void> {
    const client = files(created.window);
    const read = await client.read(`project://${path}`);
    if (!read.ok) throw new Error(`读 ${path} 失败：${read.code}`);
    expect(await client.write(`project://${path}`, text, read.value.baseline)).toMatchObject({ok: true});
}

const hanzi = (count: number): string => "字".repeat(count);
/** 产品项目进程里的方言声明表：内置方言（插件描述的顶层贡献）。 */
const BUILTIN_TABLE = dialectTable(Object.values(BUILTIN_DIALECTS).map((declaration) => ({declaration})));
const BUILTIN_RULES = wordRulesFingerprint(BUILTIN_TABLE);

/** 记录里的一份快照；缺省按产品当前口径（`binder:<内置方言指纹>`）记的。 */
function recorded(fields: {readonly words: number; readonly date: string; readonly baseline: number; readonly last?: ProjectStatsSnapshot["last"]; readonly wordRules?: string | null}): ProjectStatsSnapshot {
    const wordRules = fields.wordRules === undefined ? BUILTIN_RULES : fields.wordRules;
    return {computedAt: "2026-10-09T08:30:00.000Z", words: fields.words, files: 2, unreadable: 0, today: {date: fields.date, baseline: fields.baseline}, last: fields.last ?? null, ...(wordRules === null ? {} : {wordRules})};
}

describe("Spec projects 输出 16、验收 16：口径", () => {
    it("只计入 manuscripts.binder/binder.xml 列出的正文章节；reference/、references/、参考资料/、lorebook.content/、大纲、未列入清单的草稿与符号链接一律排除；读不出的章节计入 unreadable", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": `<binder nextId="10"><group title="第一卷"><chapter id="1" title="第一章"/><chapter id="2" title="第二章"/><chapter id="3" title="空章"/></group><chapter id="4"/><chapter id="5"/><chapter id="6"/><chapter id="7"/><chapter id="8"/></binder>`,
            [chapterPath(1, "第一章")]: "---\ntitle: 不计\n---\n天地玄黄",
            [chapterPath(2, "第二章", "卷一")]: "rain falls",
            // 章节 3 在清单里但暂无文件：不计字数，也不算 unreadable。
            [chapterPath(4, "坏")]: new Uint8Array([0xe5, 0xad]),
            [chapterPath(5, "零")]: new Uint8Array([0x41, 0x00, 0x42]),
            [chapterPath(6, "大")]: "a".repeat(TEXT_BUDGET_BYTES + 1),
            // 原字节在上限内，按 JSON 编码后超过：Files 读它报 too-large，统计也不计。
            [chapterPath(7, "换行")]: "\n".repeat(Math.ceil(TEXT_BUDGET_BYTES * 0.6)),
            // 未列入 binder.xml 的活页夹内文件（含活页夹内 reference/、废稿、未编排编号、隐藏目录）：一律不计。
            "manuscripts.binder/reference/参考资料.md": hanzi(50_000),
            "manuscripts.binder/废稿.md": hanzi(20_000),
            [chapterPath(99, "未编排")]: hanzi(10_000),
            "manuscripts.binder/.trash/00001-旧.md": hanzi(10_000),
            // 项目根下的各类参考资料、设定库、大纲与普通笔记：一律不计。
            "reference/拆书全集.md": hanzi(100_000),
            "reference/子目录/考据.md": hanzi(80_000),
            "references/资料.md": hanzi(30_000),
            "参考资料/历史文献.md": hanzi(40_000),
            "lorebook.content/content.xml": "<content><item name=\"人物\"/></content>",
            "lorebook.content/index.md": hanzi(5_000),
            "lorebook.content/人物/index.md": hanzi(5_000),
            "大纲.md": hanzi(8_000),
            "notes/灵感.md": hanzi(3_000),
            ".nbook/记录.md": hanzi(1_000),
        });
        // 第 8 章是符号链接：不计入。
        await symlink(join(created.project, chapterPath(1, "第一章")), join(created.project, chapterPath(8, "链接")));
        const {tracker} = track(created);
        expect(tracker.current()).toEqual({status: "counting", snapshot: null});

        const snapshot = await completed(tracker);
        expect(snapshot).toEqual({
            computedAt: new Date(at(2026, 10, 10, 10)).toISOString(),
            words: 6,
            files: 2,
            unreadable: 4,
            // 从没统计过：第一次扫完的总字数就是基线。
            today: {date: "2026-10-10", baseline: 6},
            last: null,
            wordRules: BUILTIN_RULES,
        });
    });

    it("尚无 manuscripts.binder/ 或 binder.xml 时统计为 0 字 0 篇，不把 reference/ 与设定库算成正文；符号链接 binder.xml 同样不跟随", async () => {
        const created = await scene({
            "reference/长篇参考.md": hanzi(50_000),
            "lorebook.content/人物/index.md": hanzi(5_000),
            "大纲.md": hanzi(2_000),
        });
        const {tracker} = track(created);
        expect(await completed(tracker)).toMatchObject({words: 0, files: 0, unreadable: 0, today: {date: "2026-10-10", baseline: 0}, last: null});

        const linked = await scene({
            "external-binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: hanzi(100),
        });
        await symlink(join(linked.project, "external-binder.xml"), join(linked.project, "manuscripts.binder", "binder.xml"));
        const linkedTracked = track(linked);
        expect(await completed(linkedTracked.tracker)).toMatchObject({words: 0, files: 0, unreadable: 0});
    });

    it("活页夹内名字本身匹配章节格式的目录不递归进入（与 canon/export/search 一致）", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "第一章")]: hanzi(10),
            "manuscripts.binder/00009-目录.md/00002-第二章.md": hanzi(50),
        });
        const {tracker} = track(created);
        expect(await completed(tracker)).toMatchObject({words: 10, files: 1, unreadable: 0});
    });

    it("binder.xml 损坏时记诊断并保留上一次有效统计，不产生巨额负净增；修好后自动恢复", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: hanzi(100),
        });
        const {tracker, records} = track(created);
        expect(await completed(tracker)).toMatchObject({words: 100, files: 1, today: {date: "2026-10-10", baseline: 100}});

        await writeFile(join(created.project, "manuscripts.binder", "binder.xml"), "<binder><chapter");
        await waitUntil("记录清单损坏诊断", () => {
            created.world.clock.advance(BATCH_DELAY_MS);
            return records.some((record) => record.event === "projects.stats.binder-invalid");
        });
        expect(tracker.snapshot()).toMatchObject({words: 100, files: 1, today: {date: "2026-10-10", baseline: 100}});

        // 修好清单并加入第二章：自动重扫恢复。
        await writeFile(join(created.project, chapterPath(2, "第二章")), hanzi(50));
        await writeFile(join(created.project, "manuscripts.binder", "binder.xml"), binderXml([1, 2]));
        expect(await settled(created, tracker, "修好清单后恢复", (current) => current.words === 150)).toMatchObject({words: 150, files: 2, today: {date: "2026-10-10", baseline: 100}});
    });

    it.skipIf(privileged)("没有读权限的正文章节计入 unreadable，不按 0 字计", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "甲")]: "天地",
            [chapterPath(2, "锁")]: hanzi(10),
        });
        await chmod(join(created.project, chapterPath(2, "锁")), 0o000);
        const {tracker} = track(created);
        expect(await completed(tracker)).toMatchObject({words: 2, files: 1, unreadable: 1});
        await chmod(join(created.project, chapterPath(2, "锁")), 0o644);
    });

    it("最近编辑的片段：最后一个非空段落去掉行首标记，frontmatter 不算段落，至多 120 个字符", () => {
        expect(lastParagraphExcerpt("---\ntitle: x\n---\n# 第一章\n\n风停了。\n\n> - 雨还在下，\n> 夜很长。\n\n")).toBe("雨还在下， 夜很长。");
        expect(lastParagraphExcerpt("正文\n\n## 第二节\n")).toBe("第二节");
        expect(lastParagraphExcerpt("1. 第一\n2) 第二\n\n***\n")).toBe("第一 第二");
        expect(lastParagraphExcerpt("-不是列表\n#话题")).toBe("-不是列表 #话题");
        expect(lastParagraphExcerpt("---\ntitle: 只有 frontmatter\n---\n")).toBe("");
        expect(lastParagraphExcerpt(`${hanzi(200)}😀`)).toBe(hanzi(SHELF_EXCERPT_MAX_LENGTH));
    });
});

describe("Spec projects 输出 16、验收 16：顺序与事件", () => {
    it("扫描期间的正文修改、活页夹子目录移入与删除都在扫完后按顺序结算；变更先于扫描订阅，不漏", async () => {
        const ids: number[] = [];
        const layout: Record<string, string> = {};
        // 足够多的章节让首扫跨过下面的几步，“扫描期间”由每步之后的断言确认。
        for (let index = 1; index <= 800; index += 1) {
            ids.push(index);
            layout[chapterPath(index, `第${String(index)}章`, "卷一")] = hanzi(500);
        }
        ids.push(801, 802, 803);
        layout[chapterPath(801, "甲", "卷二")] = "甲甲";
        layout[chapterPath(802, "乙", "卷二")] = "乙乙";
        layout["manuscripts.binder/binder.xml"] = binderXml(ids);
        const created = await scene(layout);
        await mkdir(join(created.root, "外", "深"), {recursive: true});
        await writeFile(join(created.root, "外", "深", "00803-丙.md"), "丙丁");
        const seen: WatchMessage[] = [];
        const probe = await remote(created.inProject).use(projectFilesContract).events.changes.subscribe({}, (message) => seen.push(message));
        if (!probe.ok) throw new Error(probe.code);
        closers.push(async () => probe.value.release());
        const events = (): string[] => seen.flatMap((message) => (message.kind === "batch" ? message.events.map((event) => `${event.type} ${event.path}`) : []));

        const {tracker} = track(created);
        await save(created, chapterPath(1, "第1章", "卷一"), "改过了");
        expect(events()).toContain(`changed ${chapterPath(1, "第1章", "卷一")}`);
        expect(tracker.current().status).toBe("counting");
        await rename(join(created.root, "外"), join(created.project, "manuscripts.binder", "外来"));
        await rm(join(created.project, "manuscripts.binder", "卷二"), {recursive: true});
        await waitUntil("目录移入与删除的外部事件", () => {
            created.world.clock.advance(BATCH_DELAY_MS);
            return events().includes("changed manuscripts.binder/外来") && events().includes("deleted manuscripts.binder/卷二");
        });
        expect(tracker.current().status).toBe("counting");

        const snapshot = await settled(created, tracker, "结算完扫描期间的变化", (current) => current.files === 801);
        expect(snapshot).toMatchObject({words: 799 * 500 + 3 + 2, files: 801, unreadable: 0});
        expect(snapshot.last).toMatchObject({address: `project://${chapterPath(1, "第1章", "卷一")}`, label: "00001-第1章", excerpt: "改过了"});
    });

    it("resync（一批变化太多）标记重扫：重扫后的数字含这批正文章节", async () => {
        const extra = MAX_BATCH_PATHS + 1;
        const ids = Array.from({length: extra + 1}, (_, index) => index + 1);
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml(ids),
            [chapterPath(1, "序")]: "天地",
        });
        const {tracker} = track(created);
        await completed(tracker);
        await mkdir(join(created.project, "manuscripts.binder", "批"));
        for (let index = 2; index <= extra + 1; index += 1) {
            await writeFile(join(created.project, chapterPath(index, "章", "批")), "字");
        }
        const snapshot = await settled(created, tracker, "重扫完成", (current) => current.files === extra + 1);
        expect(snapshot.words).toBe(2 + extra);
    });

    it("参考资料目录、设定库、隐藏路径与活页夹内未列入文件的增删改既不计入字数，也不更新最近编辑", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "第一章")]: "天地",
            "reference/资料.md": hanzi(5_000),
        });
        const {tracker} = track(created);
        expect(await completed(tracker)).toMatchObject({words: 2, files: 1, last: null});

        await writeFile(join(created.project, "reference", "资料.md"), hanzi(9_000));
        await writeFile(join(created.project, "reference", "新资料.md"), hanzi(4_000));
        await mkdir(join(created.project, "manuscripts.binder", "reference"), {recursive: true});
        await writeFile(join(created.project, "manuscripts.binder", "reference", "内嵌资料.md"), hanzi(6_000));
        await writeFile(join(created.project, "manuscripts.binder", "00099-未列入.md"), hanzi(3_000));
        await writeFile(join(created.project, "manuscripts.binder", ".草稿.md"), hanzi(1_000));
        // 屏障：写清单里的第 2 章；它结算时前面非正文路径上的事件也已全部经过。
        await writeFile(join(created.project, chapterPath(2, "第二章")), "玄黄");
        expect(await settled(created, tracker, "屏障章节计入", (current) => current.files === 2)).toMatchObject({
            words: 4,
            files: 2,
            last: {address: `project://${chapterPath(2, "第二章")}`},
        });
    });

    it("binder.xml 增删章节时动态更新正文字数与篇数，并清空被移出清单的最近编辑", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "天地玄黄",
            [chapterPath(2, "第二章")]: "宇宙洪荒",
        });
        const {tracker} = track(created);
        expect(await completed(tracker)).toMatchObject({words: 4, files: 1});

        // 把第 2 章加入清单：字数立即增加。
        await writeFile(join(created.project, "manuscripts.binder", "binder.xml"), binderXml([1, 2]));
        expect(await settled(created, tracker, "清单纳入第 2 章", (current) => current.files === 2)).toMatchObject({words: 8, files: 2});

        // 编辑第 2 章使其成为最近编辑，再从清单移除第 2 章：字数回落且最近编辑清空。
        await save(created, chapterPath(2, "第二章"), "宇宙洪荒日月");
        expect(await settled(created, tracker, "编辑第 2 章", (current) => current.words === 10)).toMatchObject({last: {address: `project://${chapterPath(2, "第二章")}`}});
        await writeFile(join(created.project, "manuscripts.binder", "binder.xml"), binderXml([1]));
        expect(await settled(created, tracker, "清单移除第 2 章", (current) => current.files === 1)).toMatchObject({words: 4, files: 1, last: null});
    });

    it("新建空章节只计数、不算最近编辑；复制进活页夹的子目录触发重扫", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2, 3, 4]),
            [chapterPath(1, "第一章")]: "天地",
        });
        const {tracker} = track(created);
        await completed(tracker);
        const client = files(created.window);
        expect(await client.create(`project://${chapterPath(2, "新章")}`, "file")).toMatchObject({ok: true});
        expect(await settled(created, tracker, "新章节计入", (current) => current.files === 2)).toMatchObject({words: 2, last: null});

        expect(await client.create("project://manuscripts.binder/卷", "directory")).toMatchObject({ok: true});
        await writeFile(join(created.project, chapterPath(3, "丙", "卷")), "辰");
        const copied = await client.copy([{source: "project://manuscripts.binder/卷", target: "project://manuscripts.binder/卷副本"}]).result;
        expect(copied).toMatchObject({ok: true});
        // 卷与卷副本里都是 00003，同一章只计一次；再在卷副本放入 00004 验证重扫。
        await writeFile(join(created.project, chapterPath(4, "丁", "卷副本")), "宿");
        expect(await settled(created, tracker, "目录与章节计入", (current) => current.files === 4)).toMatchObject({words: 4});
    });
});

describe("Spec projects 输出 16、验收 16：最近编辑", () => {
    it("只由观察到的正文修改设置；改名跟到新地址，活页夹子目录改名也跟随；移出活页夹或删除清空", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "第一章", "卷一")]: "# 第一章\n\n风停了。",
            [chapterPath(2, "第二章")]: "乙",
            "reference/资料.md": "参考内容",
        });
        const tracked = track(created);
        const {tracker, clock} = tracked;
        expect((await completed(tracker)).last).toBeNull();

        clock.advance(60_000);
        await save(created, chapterPath(1, "第一章", "卷一"), "# 第一章\n\n风停了。\n\n> - 雨还在下，\n> 夜很长。\n");
        const edited = {address: `project://${chapterPath(1, "第一章", "卷一")}`, label: "00001-第一章", at: new Date(clock.now()).toISOString(), excerpt: "雨还在下， 夜很长。"};
        expect((await settled(created, tracker, "保存后", (current) => current.last !== null)).last).toEqual(edited);

        const client = files(created.window);
        expect(await client.rename(`project://${chapterPath(1, "第一章", "卷一")}`, "00001-序章.md")).toMatchObject({ok: true});
        expect((await settled(created, tracker, "改名后", (current) => current.last?.label === "00001-序章")).last).toEqual({...edited, address: `project://${chapterPath(1, "序章", "卷一")}`, label: "00001-序章"});

        expect(await client.rename("project://manuscripts.binder/卷一", "第一卷")).toMatchObject({ok: true});
        expect((await settled(created, tracker, "目录改名后", (current) => current.last?.address === `project://${chapterPath(1, "序章", "第一卷")}`)).last).toEqual({...edited, address: `project://${chapterPath(1, "序章", "第一卷")}`, label: "00001-序章"});

        // 把章节移到 reference/ 下：退出正文计数并清空最近编辑。
        expect(await client.move([{source: `project://${chapterPath(1, "序章", "第一卷")}`, target: "project://reference/00001-序章.md"}]).result).toMatchObject({ok: true});
        expect(await settled(created, tracker, "移出活页夹后", (current) => current.files === 1)).toMatchObject({words: 1, last: null});

        clock.advance(60_000);
        await writeFile(join(created.project, chapterPath(2, "第二章")), "外面改的\n\n第二段");
        const external = await settled(created, tracker, "外部修改后", (current) => current.last !== null);
        expect(external).toMatchObject({words: 7, last: {address: `project://${chapterPath(2, "第二章")}`, label: "00002-第二章", at: new Date(clock.now()).toISOString(), excerpt: "第二段"}});

        expect(await client.delete([{address: `project://${chapterPath(2, "第二章")}`}]).result).toMatchObject({ok: true});
        expect(await settled(created, tracker, "删除后", (current) => current.files === 0)).toMatchObject({words: 0, last: null});
    });

    it("重开后沿用记录里的最近编辑；首扫时它指的文件不在或已不属于正文（如旧快照里的 reference）就清空", async () => {
        const kept = {address: `project://${chapterPath(2, "第二章")}`, label: "00002-第二章", at: "2026-10-09T08:29:00.000Z", excerpt: "乙"};
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "第一章")]: "甲",
            [chapterPath(2, "第二章")]: "乙",
            "reference/资料.md": "参考",
        });
        const first = track(created, {initial: recorded({words: 2, date: "2026-10-10", baseline: 2, last: kept})});
        expect(first.tracker.current()).toMatchObject({status: "counting", snapshot: {last: kept}});
        expect((await completed(first.tracker)).last).toEqual(kept);

        const pollutedLast = {address: "project://reference/资料.md", label: "资料", at: "2026-10-09T08:29:00.000Z", excerpt: "参考"};
        const fromOldScope = track(created, {initial: recorded({words: 1_620_000, date: "2026-10-10", baseline: 1_620_000, last: pollutedLast, wordRules: BUILTIN_TABLE.fingerprint})});
        expect(await completed(fromOldScope.tracker)).toMatchObject({
            words: 2,
            files: 2,
            today: {date: "2026-10-10", baseline: 2},
            last: null,
            wordRules: BUILTIN_RULES,
        });
    });
});

describe("Spec projects 输出 16、验收 16：今天", () => {
    it("23:59 写的字算当天；跨过午夜先把基线换成当时的总数，00:05 写的字算次日的首笔", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "一二三",
        });
        const {tracker, clock} = track(created, {now: at(2026, 10, 10, 23, 50)});
        expect((await completed(tracker)).today).toEqual({date: "2026-10-10", baseline: 3});

        clock.advance(at(2026, 10, 10, 23, 59) - clock.now());
        await save(created, chapterPath(1, "第一章"), "一二三四五");
        expect(await settled(created, tracker, "23:59 的修改", (current) => current.words === 5)).toMatchObject({today: {date: "2026-10-10", baseline: 3}});

        // 没有任何修改也在午夜换基线。
        clock.advance(at(2026, 10, 11, 0, 5) - clock.now());
        expect(tracker.snapshot()).toMatchObject({words: 5, today: {date: "2026-10-11", baseline: 5}});
        await save(created, chapterPath(1, "第一章"), "一二三四五六");
        expect(await settled(created, tracker, "00:05 的修改", (current) => current.words === 6)).toMatchObject({today: {date: "2026-10-11", baseline: 5}});
    });

    it("当天重开沿用记录的基线；离线跨日后以记录的总字数作基线（离线期间的外部修改算进打开当天）", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "第一章")]: hanzi(80),
            [chapterPath(2, "第二章")]: hanzi(80),
        });
        const sameDay = track(created, {initial: recorded({words: 150, date: "2026-10-10", baseline: 100})});
        expect(await completed(sameDay.tracker)).toMatchObject({words: 160, today: {date: "2026-10-10", baseline: 100}});

        const nextDay = track(created, {initial: recorded({words: 150, date: "2026-10-09", baseline: 100})});
        expect(nextDay.tracker.current()).toEqual({status: "counting", snapshot: recorded({words: 150, date: "2026-10-09", baseline: 100})});
        expect(await completed(nextDay.tracker)).toMatchObject({words: 160, today: {date: localDate(nextDay.clock.now()), baseline: 150}});
    });

    it("口径换了（记录来自旧版全目录统计、方言声明表指纹不同，或旧记录没有指纹）：今天的基线按新口径的总字数重定，口径带来的差额不算今天写的字", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: `${hanzi(10)}<kbd>${hanzi(5)}</kbd>`,
            "reference/参考资料.md": hanzi(50_000),
        });
        const withKbd = dialectTable([...Object.values(BUILTIN_DIALECTS).map((declaration) => ({declaration})), {declaration: {order: 80, inlineTags: ["kbd"]}}]);
        const changed = track(created, {initial: recorded({words: 10, date: "2026-10-10", baseline: 10}), dialects: withKbd});
        expect(await completed(changed.tracker)).toMatchObject({words: 15, today: {date: "2026-10-10", baseline: 15}, wordRules: wordRulesFingerprint(withKbd)});
        // 旧版全目录统计（只有方言指纹或没有指纹，含 5 万字 reference）：升到活页夹口径后重定基线，绝不报 -50,000 字。
        const fromAllFiles = track(created, {initial: recorded({words: 50_010, date: "2026-10-10", baseline: 50_004, wordRules: BUILTIN_TABLE.fingerprint})});
        expect(await completed(fromAllFiles.tracker)).toMatchObject({words: 10, today: {date: "2026-10-10", baseline: 10}, wordRules: BUILTIN_RULES});
        const legacy = track(created, {initial: recorded({words: 50_010, date: "2026-10-10", baseline: 50_004, wordRules: null})});
        expect(await completed(legacy.tracker)).toMatchObject({words: 10, today: {date: "2026-10-10", baseline: 10}, wordRules: BUILTIN_RULES});
    });
});

describe("Spec stats.local 输出 8：换日时交出刚结束的那一天", () => {
    it("跨过一个午夜：交出前一天的净增与当时的总字数；删得比写得多的那天净增为负", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "一二三",
        });
        const {tracker, clock, closed} = track(created, {now: at(2026, 10, 10, 23, 50)});
        await completed(tracker);
        await save(created, chapterPath(1, "第一章"), "一二三四五");
        await settled(created, tracker, "当天的修改", (current) => current.words === 5);
        expect(closed).toEqual([]);

        clock.advance(at(2026, 10, 11, 0, 5) - clock.now());
        expect(closed).toEqual([{date: "2026-10-10", added: 2, total: 5}]);

        await save(created, chapterPath(1, "第一章"), "一二三");
        await settled(created, tracker, "次日删字", (current) => current.words === 3);
        clock.advance(at(2026, 10, 12, 0, 1) - clock.now());
        expect(closed).toEqual([{date: "2026-10-10", added: 2, total: 5}, {date: "2026-10-11", added: -2, total: 3}]);
    });

    it("跨过两个午夜（休眠）：先交前一天，再交中间那天，中间那天净增为零、总字数是换日时的", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "一二三",
        });
        const {tracker, clock, closed} = track(created, {now: at(2026, 10, 10, 22)});
        await completed(tracker);
        await save(created, chapterPath(1, "第一章"), "一二三四五");
        await settled(created, tracker, "当天的修改", (current) => current.words === 5);

        clock.advance(at(2026, 10, 12, 8) - clock.now());
        expect(closed).toEqual([{date: "2026-10-10", added: 2, total: 5}, {date: "2026-10-11", added: 0, total: 5}]);
        expect(tracker.snapshot()).toMatchObject({words: 5, today: {date: "2026-10-12", baseline: 5}});
    });

    it("首扫完成前换日：交出的前一天按记录里的总字数算，不用还没算出来的数", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1, 2]),
            [chapterPath(1, "第一章")]: hanzi(80),
            [chapterPath(2, "第二章")]: hanzi(80),
        });
        const {tracker, clock, closed} = track(created, {initial: recorded({words: 150, date: "2026-10-10", baseline: 100}), now: at(2026, 10, 10, 23, 59)});
        // 订阅还没建立、首扫还没开始，午夜就到了。
        clock.advance(at(2026, 10, 11, 0, 1) - clock.now());
        expect(tracker.current().status).toBe("counting");
        expect(closed).toEqual([{date: "2026-10-10", added: 50, total: 150}]);
        // 首扫完成时今天已是新的一天，不再交。
        expect(await completed(tracker)).toMatchObject({words: 160, today: {date: "2026-10-11", baseline: 150}});
        expect(closed).toHaveLength(1);
    });

    it("交出的回调抛错：只记诊断，换日与之后的统计照常", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "一二三",
        });
        const {tracker, clock, records, closed} = track(created, {
            now: at(2026, 10, 10, 23),
            onDayClosed: () => {
                throw new Error("统计插件出错");
            },
        });
        await completed(tracker);
        clock.advance(at(2026, 10, 12, 1) - clock.now());
        expect(closed.map((day) => day.date)).toEqual(["2026-10-10", "2026-10-11"]);
        expect(records.filter((record) => record.event === "projects.stats.day-closed-failed")).toHaveLength(2);
        expect(tracker.snapshot()).toMatchObject({today: {date: "2026-10-12", baseline: 3}});
        await save(created, chapterPath(1, "第一章"), "一二三四");
        expect(await settled(created, tracker, "换日后的修改", (current) => current.words === 4)).toMatchObject({today: {date: "2026-10-12", baseline: 3}});
    });
});

describe("Spec projects 输出 16：结束与停止", () => {
    it("订阅结束（项目目录被移走）后状态为 ended，不再更新", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "天地",
        });
        const {tracker, records} = track(created);
        await completed(tracker);
        await rename(created.project, `${created.project}-moved`);
        await waitUntil("订阅结束", () => {
            created.world.clock.advance(BATCH_DELAY_MS);
            return tracker.current().status === "ended";
        });
        expect(tracker.current()).toMatchObject({status: "ended", snapshot: {words: 2}});
        expect(records.map((record) => record.event)).toContain("projects.stats.ended");
        await rename(`${created.project}-moved`, created.project);
    });

    it("首扫没完成就停止：不给快照（调用方不写）；首扫完成后停止：等在途的重读结算完再给快照", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "天地",
        });
        const early = track(created);
        expect(await early.tracker.stop()).toBeNull();

        const later = track(created);
        await completed(later.tracker);
        // 保存的事件在保存返回之前就已发出：停止时这次重读正在途中。
        await save(created, chapterPath(1, "第一章"), "天地玄黄");
        expect(await later.tracker.stop()).toMatchObject({words: 4, last: {address: `project://${chapterPath(1, "第一章")}`}});
        expect(later.tracker.current()).toMatchObject({status: "complete", snapshot: {words: 4}});
    });

    it("快照变化时通知写入方；停止开始后不再通知", async () => {
        const created = await scene({
            "manuscripts.binder/binder.xml": binderXml([1]),
            [chapterPath(1, "第一章")]: "天地",
        });
        const tracked = track(created);
        await completed(tracked.tracker);
        expect(tracked.changes()).toBe(1);
        await save(created, chapterPath(1, "第一章"), "天地玄");
        await settled(created, tracked.tracker, "保存后", (current) => current.words === 3);
        expect(tracked.changes()).toBe(2);
        await tracked.tracker.stop();
        tracked.clock.advance(24 * 60 * 60 * 1000);
        expect(tracked.changes()).toBe(2);
    });
});
