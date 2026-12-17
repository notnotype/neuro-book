/**
 * 世界服务的完整路径规模测量（docs/specs/canon/project.md 输出 14、场景 6）：在临时项目里用产品的世界宿主
 * （`holdLock` 的跨进程锁、`./node` 的分段日志、活页夹与章节文件）发布一部约 1000 章的模拟世界，关掉再打开，量：
 * 打开到可以读、随机读（实际与按计划模式）、读条目带各字段最近一次改动、一页来历、在最新一章发布一次记账、改常出场条目的初值。
 * 项目进程里直接调用，不经远程。
 *
 * 形状同 nb-canon 的 `scripts/scale.ts`（第二版剧情变更，project.md 输出 14）：开局 20 个条目（前 5 个常出场），每章 20 拍：
 * 15 拍已记账、有正文讲述（常出场条目之间转账、每三拍记一笔语义档），5 拍没记账、只有细纲讲述；每章 2 个核对点，每两章
 * 一个新条目；每章一次写入。拍的先后键由 `keysBetween` 一次生成（全书单调），本章之后补记与子线上的记录从相邻两键之间或最后一键之后取。核对点写的是记录算出来的
 * 存款，对得上。`--diverge`：从中间那章起正文写的数一直比记录多 1,700、没人处理（漏记了一笔），之后的核对点全都对不上，
 * 每个的嫌疑区间都回到最后一个对得上的核对点，待处理随章数按平方变大。
 *
 * 时间说法（canon.time 输出 11）：三成的已写变更带一到两条说法——每章算一天（从 2000 年 1 月 1 日起），按变更轮到的位置给日期（到日）、
 * “在本章上一件之后 0 到 1 天”、日期加“持续 1 到 5 小时”或常出场的第一个人的年龄（前史里有他 1980 年的出生）。另量打开后第一次
 * 时间查询（冷建网，预算 1 秒）、之后的查询（20 毫秒）与读待处理；“发布一次记账”含为新数据建网。
 *
 * 世界线（canon.worldlines 输出 15，`--fork`）：在中间那章开一条回溯分叉，子线上另有后半部分各章的记账（形状同主线、不带核对点与新条目），
 * 再量：建子线的视图并第一次读（预算 2 秒）、在已建好的线上随机读（同读取预算）、主线最新一章发布一次记账而子线已建（不在子线的依赖范围里，
 * 子线不更新）、改常出场条目的初值（所有线都受影响）；最后重新打开（子线没建）写一条落在继承区间里的记录，量预览与发布（当场建改前改后两份）。
 *
 * 日志分段（场景 6）：除了独占一段的超长行，段大小都不超过 256 KiB 加一行；不满足时脚本以非零码退出。
 *
 * 作者界面的条目页（author-ui.md 输出 6 到 15）：打开热门条目页的一组读取；来历的第三页（真实游标翻过去，来历不足三页时不量）；
 * 不带条目、只筛一章的 `changes`。另有两项在上面的指标都取完、重新打开以后量，多写的记录不进别的指标：在最新一章每发布一次以后，
 * 条目页的一个慢读取的第一次（跟着世界版本换的缓存要重建）与重读，每次发布只让一项当第一次读、轮着来；稀疏地址的来历（在均匀分布的
 * 20 章里给常出场条目的“性格”各写一次）。
 *
 * 确定度与决策（t56 第 3 片）：15 拍不写 `booked`（写入种类是 `edit`，不走缺省记账），已记账靠“有正文讲述”的自动记账产生，数目对不上就停；
 * 每 50 章一次决策拍板：甲组两拍、乙组一拍的设想拍与待定的决策，再由作者来源拍板选甲（缺授权、按需要的授权签发、带授权重发）。
 *
 * 读取位置的记录（t56 第 4 片，project 输出 14 第 4 行）：每 10 章在刚写完的那章写一条（经世界服务的 `recordDelta`，真实的就地记一笔入口），
 * 奇数次在章开头、偶数次在章末尾，记在第一个常出场条目的存款上。它们的讲述带 `edge`，与别的拍一起进主序。
 *
 * 插件记录（t56 第 5 片，project 输出 14 第 5 行）：每章（主线）一条测试种类的记录，与那章的拍同一次写入新建，被那章第 2 拍的正文讲述的标注引用
 * （走记录的校验、临时 id 换成正式 id、引用与依赖）。
 *
 * 用法（应用包目录）：bun scripts/perf/canon-scale.ts [章数=1000] [--diverge] [--fork]
 * 测量前看 `uptime`：负载高时多跑几次按较低的一端判断，不与 omp 审查同时跑。
 */

import {mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {keyBetween, keysBetween, type MarkDeclaration, type RecordDeclaration, type Entry, type ReadPosition, type StoryChangeDraft, type WriteRequest} from "@notnotype/nb-canon";
import {SEGMENT_LIMIT, type WorldService} from "@notnotype/nb-canon/node";

import {createWorldHost} from "nbook/plugins/canon/backend/world-host";
import {BINDER_DIR} from "nbook/plugins/canon/backend/binder";
import {BUILTIN_COMPONENTS} from "nbook/plugins/canon/shared/components";

const chapters = Number(process.argv.find((arg) => /^\d+$/u.test(arg)) ?? 1000);
const divergeFrom = process.argv.includes("--diverge") ? Math.floor(chapters / 2) : Number.POSITIVE_INFINITY;
const fork = process.argv.includes("--fork");
/**
 * `--first-told`：t56 第 2 片的形状（project 输出 14 的新形状）：整批不给 `at` 与 `order`，拍的先后由第一次讲到时排；三成拍带前因
 * （一半在前几章）；每 20 拍有一拍与上一条已记账拍同时（`gap: {min: 0, max: 0}`）；每章多一拍写 `{after: 本章已有的一拍}`；先建
 * 结局一拍 `{edge: "end"}`，此后各章都落在“上一拍之后、结局之前”这同一个空隙里。不与 `--fork` 同用（子线的切口与分叉点要显式键）。
 */
const firstTold = process.argv.includes("--first-told");
if (firstTold && fork) throw new Error("--first-told 不与 --fork 同用");
/** 每章的拍数与其中已记账的拍数（其余没记账、只有细纲讲述）。 */
const BEATS = 20;
const PERSON = "nbook.canon.person";
const PANEL = "nbook.canon.panel";

function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
    };
}
const rnd = seeded(7);
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const ms = (value: number): string => value.toFixed(value < 10 ? 2 : 0);

const root = await mkdtemp(join(tmpdir(), "nbook-canon-scale-"));
const chapterIds = Array.from({length: chapters}, (_, index) => String(index + 1));
await mkdir(join(root, BINDER_DIR), {recursive: true});
await writeFile(join(root, BINDER_DIR, "binder.xml"), `<binder nextId="${String(chapters + 1)}">\n${chapterIds.map((id) => `  <chapter id="${id}" title="第${id}章"/>`).join("\n")}\n</binder>\n`);
await Promise.all(chapterIds.map((id) => writeFile(join(root, BINDER_DIR, `${id.padStart(5, "0")}-第${id}章.md`), `第${id}章。原句。${"正文".repeat(1500)}\n`)));

const report = (input: {readonly level: string; readonly event: string; readonly message: string}) => {
    if (input.level !== "info") process.stderr.write(`[${input.level}] ${input.event} ${input.message}\n`);
};

/** 第 5 片的形状：每章一条记录，被一拍的标注引用。 */
const SCALE_RECORD: RecordDeclaration = {id: "test.scale.note", version: 1, label: "笔记", schema: {type: "object", properties: {chapter: {type: "string"}, text: {type: "string"}}, required: ["chapter", "text"], additionalProperties: false}};
const SCALE_CITE: MarkDeclaration = {id: "test.scale.cite", version: 1, label: "引用笔记", attachTo: ["telling"], schema: {type: "object", properties: {note: {type: "string"}}, required: ["note"], additionalProperties: false}, refs: [{path: "note", kind: "record", recordKinds: [SCALE_RECORD.id]}]};

async function open(): Promise<{service: WorldService; stop: () => Promise<void>; sign: NonNullable<ReturnType<typeof createWorldHost>["signBrowserConfirm"]>}> {
    // 带项目标识，宿主才有进程内的作者来源签发：决策拍板要作者来源（见 `decide`）。
    const host = createWorldHost(root, report, "scale-project");
    // 产品里由贡献点接收者在打开前交出内置类型。
    host.setComponents(BUILTIN_COMPONENTS);
    host.setRecords([{plugin: "test.scale", declaration: SCALE_RECORD}]);
    host.setMarks([{plugin: "test.scale", declaration: SCALE_CITE}]);
    const service = await host.ready();
    if ("code" in service) throw new Error(`打开失败：${service.code}`);
    return {service, stop: () => host.stop(), sign: host.signBrowserConfirm!};
}

/** 第 j 拍（0 起）已记账：每四拍里第一拍没记账。 */
const isBooked = (j: number): boolean => j % 4 !== 0;
const allKeys = keysBetween(null, null, chapters * BEATS);
if (allKeys === "order-exhausted") throw new Error("order-exhausted");
/** 已用过的最大键：本章之后补记的记录排在它之后。 */
let tailKey = allKeys.at(-1)!;
/** 往全书最后追加 `count` 个键。 */
function appendKeys(count: number): string[] {
    const keys = keysBetween(tailKey, null, count);
    if (keys === "order-exhausted") throw new Error("order-exhausted");
    tailKey = keys.at(-1)!;
    return keys;
}
/**
 * 第 `chapterIndex`（0 起）章的拍与下一章的拍之间的 `count` 个键。`slot` 把同一道缝分给不同用途（子线、分叉与补写、稀疏地址），
 * 免得两处取到同一个键而撞上 order-taken。
 */
function gapKeys(chapterIndex: number, count: number, slot: number): string[] {
    const left = allKeys[(chapterIndex + 1) * BEATS - 1]!;
    const right = allKeys[(chapterIndex + 1) * BEATS] ?? null;
    if (right === null) return appendKeys(count);
    const keys = keysBetween(left, right, 4 * BEATS);
    if (keys === "order-exhausted") throw new Error("order-exhausted");
    return keys.slice(slot * BEATS, slot * BEATS + count);
}
const chapterKeysOf = (n: number): string[] => allKeys.slice((n - 1) * BEATS, n * BEATS);

function person(temp: string, index: number, appears?: string): Entry {
    return {
        id: temp, type: PERSON, parent: null, folder: "人物", order: index,
        ...(appears === undefined ? {} : {appears: {kind: "before" as const, change: appears}}),
        // Agent 写的数要有依据（canon.revisions 的写入校验）。
        initBasis: {"panel.存款": {kind: "estimate", note: "规模测量"}, "panel.魔力": {kind: "estimate", note: "规模测量"}},
        init: {
            name: `人物${String(index)}`, aliases: ["别名"], summary: "一句话描述",
            text: [{id: "b1", source: "平时戴着滤镜，存款还剩 <V of=\"panel.存款\" />。"}],
            data: {
                panel: {type: PANEL, version: 1, enabled: true, fields: {存款: 1_000_000, 魔力: 3200}, declared: [{id: "存款", label: "存款", kind: "number", min: 0}, {id: "魔力", label: "魔力", kind: "number"}]},
                character: {type: PERSON, version: 1, enabled: true, fields: {性格: null, 身份: null, 现在的状态: "冷淡"}},
            },
        },
    };
}

let sequence = 0;
/** 带说法的变更的临时 id（发布后换成正式 id，查询时挑着用）。 */
let dated: string[] = [];
const datedIds: string[] = [];
const author = {kind: "author"} as const;
/** 第 n 章那一天（从 2000 年 1 月 1 日起每章一天）的公历年月日。 */
function dayOf(n: number): {year: number; month: string; day: number} {
    const date = new Date(Date.UTC(2000, 0, 1) + (n - 1) * 86_400_000);
    return {year: date.getUTCFullYear(), month: `m${String(date.getUTCMonth() + 1)}`, day: date.getUTCDate()};
}
/** 第 n 章第 i 拍（已记账的）的说法：三成带，形状见文件头；`previous` 是本章上一条已记账拍的临时 id。 */
function timeOf(n: number, i: number, previous: string | undefined, person: string): {when?: StoryChangeDraft["when"]} {
    const r = (n * 15 + i) % 10;
    if (r > 2) return {};
    const date = {kind: "date" as const, ...dayOf(n), basis: author};
    if (r === 0) return {when: [date]};
    if (r === 1) return previous === undefined ? {when: [date]} : {when: [{kind: "after", of: previous, gap: {min: 0, max: 1, unit: "day"}, basis: author}]};
    const year = dayOf(n).year;
    return {when: [date, (n + i) % 2 === 0 ? {kind: "lasts", lasts: {min: 1, max: 5, unit: "hour"}, basis: author} : {kind: "age", who: person, years: {min: year - 1981, max: year - 1980}, basis: author}]};
}
/** 第一个常出场条目的存款：每次写入按本次的转账推进，核对点照它写。 */
let balance = 1_000_000;
/** 补记与子线上的记录在本章讲述里的次序起点：每次往后挪 100，不与正文里已有的重复。 */
let orderBaseSeq = 0;
const nextOrderBase = (): number => (orderBaseSeq += 100);
/**
 * 一章的记账：20 拍（`isBooked` 的已记账、有正文讲述，其余没记账、只有细纲讲述）、2 个核对点，偶数章另建一个条目。
 * `keys` 是这 20 拍的先后键，`orderBase` 是它们在本章讲述里的次序起点：在最新一章反复补记时每次往后挪，新记录与核对点
 * 都在本章已有的之后（讲述的次序在一章里不能重复）。
 */
/** 上一章（`--first-told`）发布后的拍的正式 id，下一章三成拍的前因取自这里。 */
let previousChapterBeats: string[] = [];
/** 最近一次 `bookkeeping` 的拍的临时 id，发布后用 `ids` 换成正式 id。 */
let lastBeatTemps: string[] = [];
function bookkeeping(service: WorldService, chapter: string, hot: readonly string[], n: number, keys: readonly string[] | undefined, orderBase = 0, line?: string): WriteRequest {
    const puts: WriteRequest["puts"] = [];
    const beatIds = Array.from({length: BEATS}, () => `tmp:b${String(++sequence)}`);
    lastBeatTemps = beatIds;
    let previousBooked: string | undefined;
    const noteId = line === undefined ? `tmp:n${String(++sequence)}` : undefined;
    if (noteId !== undefined) puts.push({ref: {kind: "record", id: noteId}, after: {id: noteId, kind: SCALE_RECORD.id, version: 1, data: {chapter, text: `第 ${String(n)} 章的笔记`}}});
    for (let j = 0; j < BEATS; j += 1) {
        const id = beatIds[j]!;
        const from = hot[j % 5]!;
        const to = hot[(j + 1) % 5]!;
        const booked = isBooked(j);
        const basis = {kind: "estimate" as const, note: booked ? "规模测量" : "计划"};
        const change: StoryChangeDraft = {
            id, text: booked ? "情节" : "计划", ...(keys === undefined ? {} : {at: keys[j]!}), ...(line === undefined ? {} : {line}),
            told: [booked ? {source: "chapter", chapter, ...(keys === undefined ? {} : {order: orderBase + j + 1}), quote: "原句", ...(j === 1 && noteId !== undefined ? {marks: [{kind: SCALE_CITE.id, version: 1, note: noteId}]} : {})} : {source: "outline", chapter, ...(keys === undefined ? {} : {order: orderBase + j + 1}), anchor: "细纲"}],
            involves: [from, to],
            patches: booked ? [
                {op: "add", at: {entry: from, path: "panel.存款"}, value: -(100 + j), basis},
                {op: "add", at: {entry: to, path: "panel.存款"}, value: 100 + j, basis},
                ...(j % 3 === 0 ? [{op: "note" as const, at: {entry: from, path: "character.现在的状态"}, value: `第 ${String(n)} 章：软了一点`}] : []),
            ] : [{op: "add", at: {entry: from, path: "panel.魔力"}, value: -10, basis}],
            status: "active", by: {kind: "agent", session: "记账"},
            ...(booked ? timeOf(n, j, previousBooked, hot[0]!) : {}),
        };
        let put: StoryChangeDraft = change;
        if (keys === undefined) {
            // 三成带前因：一半取本章靠前的拍，一半取上一章的拍（本章靠前的拍不够时也取上一章的）。
            const cause = (n * BEATS + j) % 10 < 3 ? (j % 2 === 0 && j >= 3 ? beatIds[j - 3] : previousChapterBeats[j % Math.max(previousChapterBeats.length, 1)]) : undefined;
            if (cause !== undefined) put = {...put, causedBy: [{change: cause}]};
            // 每章有一拍（5%）与本章上一条已记账拍同时。
            if (booked && j === 5 && previousBooked !== undefined) put = {...put, when: [{kind: "after", of: previousBooked, gap: {min: 0, max: 0, unit: "day"}, basis: author}]};
        }
        puts.push({ref: {kind: "change", id}, after: put});
        if (booked) {
            if (timeOf(n, j, undefined, "").when !== undefined) dated.push(id);
            previousBooked = id;
        }
    }
    // 第一个常出场条目在第 j 拍里转出（j % 5 == 0）或转入（j % 5 == 4）100 + j；没记账的拍不动存款。
    const delta = (j: number) => (!isBooked(j) ? 0 : j % 5 === 0 ? -(100 + j) : j % 5 === 4 ? 100 + j : 0);
    const written = (throughBeat: number) => balance + Array.from({length: BEATS}, (_, j) => j).filter((j) => j <= throughBeat).reduce((sum, j) => sum + delta(j), 0) + (n >= divergeFrom ? 1_700 : 0);
    for (const beat of line === undefined ? [5, 15] : []) {
        const id = `tmp:k${String(++sequence)}`;
        puts.push({ref: {kind: "check", id}, after: {id, at: {entry: hot[0]!, path: "panel.存款"}, value: written(beat), told: {source: "chapter", chapter, quote: "原句"}, place: {kind: "after", change: beatIds[beat]!}}});
    }
    if (line === undefined) balance = written(BEATS - 1) - (n >= divergeFrom ? 1_700 : 0);
    if (line === undefined && n % 2 === 0) {
        const id = `tmp:e${String(++sequence)}`;
        puts.push({ref: {kind: "entry", id}, after: person(id, 100 + n, beatIds[0]!)});
    }
    return {requestId: `scale-${String(++sequence)}`, by: {kind: "agent", session: "记账"}, what: "edit", title: `第 ${chapter} 章记账`, chapter, baseVersion: service.status().version, puts};
}

/** `--first-told` 下每次发布的 `impact.rekeyed` 条数（只记触发重键的那几次）。 */
const rekeyedCounts: number[] = [];
async function publish(service: WorldService, request: WriteRequest): Promise<Readonly<Record<string, string>>> {
    const result = await service.publish(request);
    if (!result.ok) throw new Error(`${request.title} 发布失败：${JSON.stringify(result.failure).slice(0, 500)}`);
    const rekeyed = result.revision.impact.rekeyed?.length ?? 0;
    if (rekeyed > 0) rekeyedCounts.push(rekeyed);
    return result.ids;
}

/**
 * 每隔几章在刚写完的那章记一条读取位置的记录（`recordDelta`，开头与末尾轮着来）。只在 `--first-told` 下做：落点由写入在两键之间现取，
 * 默认形状的各章键是 `keysBetween` 预先全书生成的，章末现取的键会撞上下一章预生成的键（`order-taken`）。
 */
const READING_EVERY = 10;
async function recordReading(opened: Awaited<ReturnType<typeof open>>, chapter: string, n: number): Promise<void> {
    const position: ReadPosition = {kind: "chapter", chapter, edge: (n / READING_EVERY) % 2 === 1 ? "start" : "end"};
    const view = opened.service.world.line().engine.entry(hot[0]!, position, "actual");
    if (view === null || typeof view === "string") throw new Error(`读取位置读不到：${String(view)}`);
    const result = await opened.service.recordDelta({requestId: `scale-reading-${String(++sequence)}`, by: author, position, at: {entry: hot[0]!, path: "panel.存款"}, delta: 1, reason: "规模测量", read: {value: view.namespaces.panel!.fields.存款!.value, version: opened.service.status().version}});
    if (!result.ok) throw new Error(`第 ${String(n)} 章的读取位置记录失败：${JSON.stringify(result.failure).slice(0, 400)}`);
    const rekeyed = result.revision.impact.rekeyed?.length ?? 0;
    if (rekeyed > 0) rekeyedCounts.push(rekeyed);
}

/** 每 50 章一次决策拍板（t56 第 3 片）：每次新增的拍数与其中没记账的拍数（三拍设想：甲组两拍、乙组一拍，细纲讲述）。 */
const DECISION_EVERY = 50;
const DECISION_BEATS = 3;
/**
 * 一次决策拍板：先建两组设想与待定的决策，再由作者来源拍板选甲组（走“缺授权、按需要的授权签发、带授权重发”的真实顺序），
 * 同一次修订里甲组两拍变成定了。拍都只有细纲讲述，不记账。
 */
async function decide(opened: Awaited<ReturnType<typeof open>>, chapter: string, n: number): Promise<void> {
    // 显式键从本章与下一章之间的缝里取（槽 3，别的用途不占），免得第一次讲到时排的键撞上后面各章预生成的键；`--first-told` 下照常由写入排。
    const keys = firstTold ? undefined : gapKeys(n - 1, DECISION_BEATS, 3);
    const idea = (id: string, index: number): StoryChangeDraft => ({id, text: "设想", certainty: "idea", ...(keys === undefined ? {} : {at: keys[index]!}), told: [{source: "outline", chapter, anchor: "细纲"}], involves: [hot[0]!], patches: [], status: "active", by: author});
    const beats = [`tmp:i${String(++sequence)}`, `tmp:i${String(++sequence)}`, `tmp:i${String(++sequence)}`];
    const decision = {id: "tmp:decision", text: `第 ${String(n)} 章之后哥哥回不回来`, status: "pending" as const, about: [], hints: [], groups: [{id: "甲", label: "回来", changes: [beats[0]!, beats[1]!]}, {id: "乙", label: "不回来", changes: [beats[2]!]}]};
    const ids = await publish(opened.service, {requestId: `scale-decision-${String(++sequence)}`, by: author, what: "plan", title: `第 ${String(n)} 章决策`, baseVersion: opened.service.status().version, puts: [...beats.map((id, index) => ({ref: {kind: "change" as const, id}, after: idea(id, index)})), {ref: {kind: "decision" as const, id: "tmp:decision"}, after: decision}]});
    const stored = opened.service.world.data.decisions.get(ids["tmp:decision"]!)!;
    const adopt: WriteRequest = {requestId: `scale-adopt-${String(++sequence)}`, by: author, what: "edit", title: `第 ${String(n)} 章拍板`, baseVersion: opened.service.status().version, puts: [{ref: {kind: "decision", id: stored.id}, after: {...stored, status: "decided", conclusion: "回来", chosen: "甲"}}]};
    const refused = await opened.service.publish(adopt);
    if (refused.ok || refused.failure.code !== "author-source-required") throw new Error(`拍板应先要作者来源：${JSON.stringify(refused).slice(0, 300)}`);
    const authorizations = opened.sign({request: adopt, needed: refused.failure.needed, now: new Date().toISOString(), confirm: {previewVersion: opened.service.status().version}});
    await publish(opened.service, {...adopt, authorizations: [...authorizations]});
}

// ---------- 生成 ----------
let started = performance.now();
const first = await open();
const opening: WriteRequest["puts"] = Array.from({length: 20}, (_, index) => ({ref: {kind: "entry" as const, id: `tmp:o${String(index)}`}, after: person(`tmp:o${String(index)}`, index)}));
const openingIds = await publish(first.service, {requestId: "scale-opening", by: {kind: "agent", session: "开局"}, what: "opening", title: "开局", baseVersion: first.service.status().version, puts: opening});
const hot = Array.from({length: 5}, (_, index) => openingIds[`tmp:o${String(index)}`]!);
// 常出场的第一个人 1980 年出生（前史），年龄说法连到它。
await publish(first.service, {requestId: "scale-birth", by: author, what: "edit", title: "出生", baseVersion: first.service.status().version, puts: [{ref: {kind: "change", id: "tmp:birth"}, after: {id: "tmp:birth", booked: true, text: "出生", at: firstTold ? {edge: "start"} : keyBetween(null, allKeys[0]!) as string, told: [], involves: [hot[0]!], patches: [], status: "active", by: author, when: [{kind: "birth", who: hot[0]!, basis: author}, {kind: "date", year: 1980, month: "m1", day: 1, basis: author}]}}, ...(firstTold ? [{ref: {kind: "change" as const, id: "tmp:end"}, after: {id: "tmp:end", booked: true as const, text: "结局", at: {edge: "end" as const}, told: [], involves: [hot[0]!], patches: [], status: "active" as const, by: author}}] : [])]});
for (let n = 1; n <= chapters; n += 1) {
    dated = [];
    const ids = await publish(first.service, bookkeeping(first.service, chapterIds[n - 1]!, hot, n, firstTold ? undefined : chapterKeysOf(n)));
    for (const temp of dated) datedIds.push(ids[temp]!);
    if (firstTold) {
        previousChapterBeats = lastBeatTemps.map((temp) => ids[temp]!);
        // 每章一拍写 `{after: 本章已有的一拍}`：它已有先后键，走相对位置的预解析。
        const extra = `tmp:x${String(++sequence)}`;
        await publish(first.service, {requestId: `scale-after-${String(sequence)}`, by: author, what: "edit", title: `第 ${String(n)} 章补一拍`, baseVersion: first.service.status().version, puts: [{ref: {kind: "change", id: extra}, after: {id: extra, booked: true, text: "补一笔", at: {after: previousChapterBeats[10]!}, told: [], involves: [hot[0]!], patches: [], status: "active", by: author}}]});
    }
    if (firstTold && n % READING_EVERY === 0) await recordReading(first, chapterIds[n - 1]!, n);
    if (n % DECISION_EVERY === 0) await decide(first, chapterIds[n - 1]!, n);
}
// 世界线：中间那章第 1 条已写变更为切口、第 5 条为触发处的回溯分叉，子线上记后半部分各章。
let forkLine = "";
let forkCut = "";
if (fork) {
    const mid = Math.floor(chapters / 2);
    const inChapter = first.service.changes({chapter: chapterIds[mid - 1]!}, undefined, 40);
    if (typeof inChapter === "string") throw new Error(inChapter);
    const bookedInChapter = inChapter.items.filter((item) => item.change.booked === true);
    const [cut, trigger] = [bookedInChapter[0]!.change.id, bookedInChapter[4]!.change.id];
    forkCut = cut;
    const forkChange: StoryChangeDraft = {id: "tmp:fork", booked: true, text: "回溯", at: gapKeys(mid - 1, 1, 1)[0]!, told: [], involves: [hot[0]!], patches: [], status: "active", by: author, nature: "fork", fork: {line: "tmp:line", name: "回溯", parent: "main", cut, trigger, type: "rollback", who: hot[0]!}};
    const forkIds = await publish(first.service, {requestId: "scale-fork", by: author, what: "edit", title: "回溯分叉", baseVersion: first.service.status().version, puts: [{ref: {kind: "change", id: "tmp:fork"}, after: forkChange}]});
    forkLine = forkIds["tmp:line"]!;
    for (let n = mid + 1; n <= chapters; n += 1) await publish(first.service, bookkeeping(first.service, chapterIds[n - 1]!, hot, n, gapKeys(n - 1, BEATS, 0), nextOrderBase(), forkLine));
}
const generated = performance.now() - started;
const version = first.service.status().version;
// 造的数据先对数：每类的数量对不上就停（规模数字只在形状对的时候有意义）。子线上的记账另算，不计在主线的数里。
{
    const all = [...first.service.world.data.changes.values()].filter((change) => change.line === undefined);
    const main = all.filter((change) => change.told.length > 0);
    const shape = {
        拍: main.length,
        已记账: main.filter((change) => change.booked === true).length,
        没记账: main.filter((change) => change.booked !== true).length,
        正文讲述: main.flatMap((change) => change.told).filter((telling) => telling.source === "chapter").length,
        细纲讲述: main.flatMap((change) => change.told).filter((telling) => telling.source === "outline").length,
        核对点: first.service.world.data.checks.size,
        插件记录: first.service.world.data.records.size,
        决策: first.service.world.data.decisions.size,
        带前因: main.filter((change) => (change.causedBy?.length ?? 0) > 0).length,
        读取位置的讲述: main.flatMap((change) => change.told).filter((telling) => telling.edge !== undefined).length,
        同时的拍: main.filter((change) => change.when?.some((statement) => statement.kind === "after" && statement.gap !== undefined && "max" in statement.gap && statement.gap.max === 0) === true).length,
        全书最长的键: Math.max(...all.map((change) => change.at?.length ?? 0)),
    };
    if (firstTold) {
        const sorted = [...rekeyedCounts].sort((a, b) => a - b);
        console.log(`重键：${String(sorted.length)} 次，每次 impact.rekeyed 条数 最大 ${String(sorted.at(-1) ?? 0)}，中位 ${String(sorted[Math.floor(sorted.length / 2)] ?? 0)}`);
        if (shape.全书最长的键 > 24) throw new Error(`键长超过 24：${String(shape.全书最长的键)}`);
        if (shape.带前因 < chapters * 4) throw new Error(`带前因的拍太少：${String(shape.带前因)}`);
    }
    console.log(`形状：${Object.entries(shape).map(([name, count]) => `${name} ${String(count)}`).join("，")}`);
    const decisions = Math.floor(chapters / DECISION_EVERY);
    const readings = firstTold ? Math.floor(chapters / READING_EVERY) : 0;
    const expected = {拍: chapters * BEATS + decisions * DECISION_BEATS + readings, 读取位置的讲述: readings, 已记账: chapters * 15 + readings, 没记账: chapters * 5 + decisions * DECISION_BEATS, 正文讲述: chapters * 15, 细纲讲述: chapters * 5 + decisions * DECISION_BEATS, 核对点: chapters * 2, 插件记录: chapters, 决策: decisions};
    if (!fork) for (const [name, count] of Object.entries(expected)) if (shape[name as keyof typeof shape] !== count) throw new Error(`造的数据对不上：${name} 应为 ${String(count)}，实际 ${String(shape[name as keyof typeof shape])}`);
}
await first.stop();

const logDir = join(root, ".nbook", "world", "log");
const segments = (await readdir(logDir)).filter((name) => name.endsWith(".jsonl"));
const logBytes = (await Promise.all(segments.map(async (name) => (await stat(join(logDir, name))).size))).reduce((sum, size) => sum + size, 0);
// 场景 6：除了独占一段的超长行，段大小都不超过 256 KiB 加一行（project.md 输出 3）。不满足时脚本以非零码退出。
const oversizedSegments: string[] = [];
for (const name of segments) {
    const lines = (await readFile(join(logDir, name))).toString("utf8").split("\n").filter((line) => line !== "");
    if (lines.length <= 1) continue;
    const size = (await stat(join(logDir, name))).size;
    const longest = Math.max(...lines.map((line) => Buffer.byteLength(line) + 1));
    if (size > SEGMENT_LIMIT + longest) oversizedSegments.push(`${name}：${String(size)} 字节，最长一行 ${String(longest)} 字节`);
}

// ---------- 打开到可以读 ----------
started = performance.now();
const {service, stop} = await open();
const entryIds = [...service.world.data.entries.keys()];
service.entry(hot[0]!, {kind: "chapter", chapter: chapterIds.at(-1)!, edge: "end"}, "actual");
const openMs = performance.now() - started;

const randomPosition = (): ReadPosition => {
    const chapter = chapterIds[Math.floor(rnd() * chapterIds.length)]!;
    return {kind: "chapter", chapter, edge: rnd() < 0.5 ? "start" : "end"};
};
const timedReads = (mode: "actual" | "planned", positions: () => ReadPosition): number[] =>
    Array.from({length: 50}, () => {
        const id = rnd() < 0.5 ? hot[Math.floor(rnd() * hot.length)]! : entryIds[Math.floor(rnd() * entryIds.length)]!;
        const position = positions();
        const begin = performance.now();
        service.entry(id, position, mode);
        return performance.now() - begin;
    });

const actualReads = timedReads("actual", randomPosition);
// 按计划模式：每个读取位置计入的计划集合不同，第一次读要建这一组的覆盖层（输出 14 的“第一次读取”）；之后同一位置上
// 的读取复用它。先在 5 个随机位置各读一次，再在这 5 个位置上随机读 50 次。
const plannedPositions = Array.from({length: 5}, randomPosition);
const plannedFirsts = plannedPositions.map((position) => {
    const begin = performance.now();
    service.entry(hot[0]!, position, "planned");
    return performance.now() - begin;
});
const plannedFirst = Math.max(...plannedFirsts);
const plannedReads = timedReads("planned", () => plannedPositions[Math.floor(rnd() * plannedPositions.length)]!);

// ---------- 作者界面的两项读取（project.md 输出 32、33） ----------
// 读条目时连同每个字段最近一次改动（同读取预算）；点开常出场条目的存款看来历的第一页（每翻一页都重算整条来历，所以一页的耗时就是翻页的耗时）。
const touchedReads = Array.from({length: 50}, () => {
    const id = rnd() < 0.5 ? hot[Math.floor(rnd() * hot.length)]! : entryIds[Math.floor(rnd() * entryIds.length)]!;
    const position = randomPosition();
    const begin = performance.now();
    service.entry(id, position, "actual", false, true);
    return performance.now() - begin;
});
const originPages: number[] = [];
let originSteps = 0;
for (let i = 0; i < 10; i += 1) {
    const address = {entry: hot[i % hot.length]!, path: "panel.存款"};
    const end: ReadPosition = {kind: "chapter", chapter: chapterIds.at(-1)!, edge: "end"};
    const begin = performance.now();
    const page = service.origins(address, end, "actual");
    originPages.push(performance.now() - begin);
    if (typeof page === "string") throw new Error(page);
    originSteps = Math.max(originSteps, page.total);
}

// ---------- 打开热门条目页（author-ui.md 输出 6 到 15） ----------
// 条目页打开时的一组读取，在最新一章末尾：条目（带各字段最近一次改动）、章表、登记的类型、文字分页的渲染、情节分页的第一页
// （数分页名后的总条数），再点开存款看来历的第一页。各记耗时与结果的 JSON 字节数（远程调用编码后的大小），预算按单次读取。
const pageReads: Record<string, {ms: number[]; bytes: number}> = {};
const pageRead = (name: string, read: () => unknown): void => {
    const begin = performance.now();
    const result = read();
    const spent = performance.now() - begin;
    if (typeof result === "string") throw new Error(`${name}: ${result}`);
    const entry = (pageReads[name] ??= {ms: [], bytes: 0});
    entry.ms.push(spent);
    entry.bytes = Math.max(entry.bytes, Buffer.byteLength(JSON.stringify(result)));
};
for (let i = 0; i < 10; i += 1) {
    const id = hot[i % hot.length]!;
    const end: ReadPosition = {kind: "chapter", chapter: chapterIds.at(-1)!, edge: "end"};
    pageRead("entry", () => service.entry(id, end, "actual", false, true));
    pageRead("chapters", () => service.chapters());
    pageRead("components", () => service.components());
    pageRead("render", () => service.render(id, end, "actual", "author"));
    pageRead("changes", () => service.changes({entry: id, before: {position: end, mode: "actual"}, order: "desc"}, undefined, 50));
    pageRead("origins", () => service.origins({entry: id, path: "panel.存款"}, end, "actual"));
}
const pageReadSummary = Object.entries(pageReads).map(([name, {ms: spent, bytes}]) => `${name} 中位 ${ms(median(spent))} 毫秒、最大 ${ms(Math.max(...spent))}、${(bytes / 1024).toFixed(1)} KB`).join("；");
const pageReadTotal = median(Array.from({length: 10}, (_, i) => Object.values(pageReads).reduce((sum, {ms: spent}) => sum + spent[i]!, 0)));
const latestEnd: ReadPosition = {kind: "chapter", chapter: chapterIds.at(-1)!, edge: "end"};
// 来历的中间页：用真实游标从第一页翻到第三页，量第三页（引擎只为一页取值，翻到哪一页都不该更慢）。章数少、来历不足三页时这一项不量。
const middlePages = Array.from({length: 10}, (_, i): number | null => {
    const address = {entry: hot[i % hot.length]!, path: "panel.存款"};
    let cursor: string | undefined;
    for (let page = 0; page < 2; page += 1) {
        const read = service.origins(address, latestEnd, "actual", cursor);
        if (typeof read === "string") throw new Error(`来历读不到：${read}`);
        if (read.cursor === undefined) return null;
        cursor = read.cursor;
    }
    const begin = performance.now();
    if (typeof service.origins(address, latestEnd, "actual", cursor) === "string") throw new Error("来历的第三页读不到");
    return performance.now() - begin;
}).filter((spent) => spent !== null);
// 不带条目、只筛一章的剧情变更（剧情诊断用的这类查询）：照旧先筛后排，不为它排全书。
const narrowChanges = (): number => {
    const begin = performance.now();
    if (typeof service.changes({chapter: chapterIds[Math.floor(rnd() * chapterIds.length)]!}, undefined, 50) === "string") throw new Error("changes");
    return performance.now() - begin;
};
const narrowReads = Array.from({length: 10}, narrowChanges);

// ---------- 讲述（canon.model 输出 24 到 27） ----------
// 不带筛选的第一页要定位全部讲述（每章 17 条）再排序；第一次读要把每章正文切成段，之后按章缓存。
const tellingsPage = (filter: Parameters<WorldService["tellings"]>[0] = {}): number => {
    const begin = performance.now();
    if (service.tellings(filter) === "cursor-stale") throw new Error("cursor-stale");
    return performance.now() - begin;
};
const tellingsFirst = tellingsPage();
const tellingsAll = Array.from({length: 10}, () => tellingsPage());
const tellingsOneChapter = Array.from({length: 10}, () => {
    const chapter = chapterIds[Math.floor(rnd() * chapterIds.length)]!;
    return tellingsPage({from: chapter, to: chapter});
});
// 宿主通知一章正文变了：重读这一章、重算正文快照的摘要；下一次读取只重新切这一章。
const edited = chapterIds[0]!;
await writeFile(join(root, BINDER_DIR, `${edited.padStart(5, "0")}-第${edited}章.md`), `第${edited}章。改过了。原句。${"正文".repeat(1500)}\n`);
const editBegin = performance.now();
service.textChanged(edited);
const textChangedMs = performance.now() - editBegin;
const tellingsAfterEdit = tellingsPage();

// ---------- 时间（canon.time 输出 11） ----------
started = performance.now();
const firstTime = service.time({kind: "event", change: datedIds[Math.floor(datedIds.length / 2)]!});
const timeColdMs = performance.now() - started;
if (firstTime === "cursor-stale") throw new Error("cursor-stale");
const timeReads = Array.from({length: 20}, () => {
    const begin = performance.now();
    service.time({kind: "event", change: datedIds[Math.floor(rnd() * datedIds.length)]!});
    return performance.now() - begin;
});
const ageBegin = performance.now();
const age = service.time({kind: "age", who: hot[0]!, at: datedIds.at(-1)!});
const ageMs = performance.now() - ageBegin;
const pendingBegin = performance.now();
const timePending = service.pending({}, undefined, 50);
const pendingMs = performance.now() - pendingBegin;
const timeItemCount = typeof timePending === "string" ? -1 : timePending.items.filter((item) => item.kind === "canon" && item.item.kind.startsWith("time-")).length;

// ---------- 世界线：建子线的视图并第一次读，之后在已建的线上随机读（`--fork`） ----------
let lineBuildMs = 0;
let lineReads: number[] = [];
// 每条线算一遍各自的视图（输出 14 要按线分开量时间）：先看子线有几条、各线上有多少拍，数字对不上时时间不可比。
// 子线的视图 = 主线上先后不晚于切口的拍 + 子线自己的拍（输出 2），按这两部分分别数。
let lineShape = "";
if (fork) {
    const total = (filter: Parameters<typeof service.changes>[0]): number => {
        const page = service.changes(filter, undefined, 1);
        if (typeof page === "string") throw new Error(page);
        return page.total;
    };
    lineShape = `子线 ${String(service.lines().lines.length)} 条；主线上的拍 ${String(total({placedOn: "main"}))}（其中不晚于切口的 ${String(total({placedOn: "main", range: {through: forkCut}}))}，子线继承这部分），子线自己的拍 ${String(total({placedOn: forkLine}))}`;
}
if (fork) {
    const lastChapter = chapterIds.at(-1)!;
    const begin = performance.now();
    service.entry(hot[0]!, {kind: "chapter", chapter: lastChapter, edge: "end", line: forkLine}, "actual");
    lineBuildMs = performance.now() - begin;
    const half = Math.floor(chapters / 2);
    lineReads = Array.from({length: 50}, () => {
        const chapter = chapterIds[half + Math.floor(rnd() * (chapters - half))]!;
        const at = performance.now();
        service.entry(hot[Math.floor(rnd() * hot.length)]!, {kind: "chapter", chapter, edge: "end", line: forkLine}, "actual");
        return performance.now() - at;
    });
}

// ---------- 在最新一章发布一次记账（含校验、计算、写入落盘） ----------
const last = chapterIds.at(-1)!;
const publishes: number[] = [];
// `CANON_SCALE_PROFILE=publish`：只对这一段发布取调用栈采样，打印按文件与函数的自身耗时前几名（找发布慢在哪）。
const profiling = process.env.CANON_SCALE_PROFILE === "publish" ? await import("bun:jsc") : null;
profiling?.startSamplingProfiler();
for (let round = 0; round < 10; round += 1) {
    const request = bookkeeping(service, last, hot, chapters + 1 + round * 2, firstTold ? undefined : appendKeys(BEATS), nextOrderBase());
    const begin = performance.now();
    await publish(service, request);
    publishes.push(performance.now() - begin);
    // 子线已建时：主线最新一章的记账不在子线的依赖范围里，子线不更新（输出 8、17）。
    if (fork && service.status().lines.updated.length > 0) throw new Error(`子线被更新了：${JSON.stringify(service.status().lines.updated)}`);
}

// 当前线是子线时（回溯以后的后半本）：在子线上发布一次记账（输出 15），子线要增量更新，不是整份重建。
const childPublishes: number[] = [];
if (fork) {
    for (let round = 0; round < 10; round += 1) {
        const request = bookkeeping(service, last, hot, chapters + 500 + round * 2, appendKeys(BEATS), nextOrderBase(), forkLine);
        const begin = performance.now();
        await publish(service, request);
        childPublishes.push(performance.now() - begin);
    }
}

if (profiling !== null) {
    const traces = (profiling as unknown as {samplingProfilerStackTraces: () => {traces?: unknown}}).samplingProfilerStackTraces();
    const counts = new Map<string, number>();
    const inclusive = new Map<string, number>();
    type Frame = {name?: string; sourceURL?: string; line?: number};
    const all = (traces.traces ?? []) as Array<{frames?: Frame[]}>;
    // 函数名加文件与行号（匿名函数靠行号认）；行号取不到时（还没编译到的帧）只写文件。
    const keyOf = (frame: Frame): string => `${frame.name === "" || frame.name === undefined ? "(匿名)" : frame.name} ${(frame.sourceURL ?? "?").split("/").slice(-3).join("/")}${frame.line === undefined || frame.line > 1e9 ? "" : `:${String(frame.line)}`}`;
    for (const trace of all) {
        const top = trace.frames?.[0];
        if (top !== undefined) counts.set(keyOf(top), (counts.get(keyOf(top)) ?? 0) + 1);
        // 含子调用：一条栈里同一个函数只算一次。
        for (const key of new Set((trace.frames ?? []).map(keyOf))) inclusive.set(key, (inclusive.get(key) ?? 0) + 1);
    }
    // 按文件含子调用（一条栈里同一个文件只算一次）：看主序（order/main-order.ts）、时间组（order/groups.ts）、键序（order/key-index.ts）等各占几成。
    const byFile = new Map<string, number>();
    for (const trace of all) for (const file of new Set((trace.frames ?? []).map((frame) => (frame.sourceURL ?? "?").split("/").slice(-3).join("/")))) byFile.set(file, (byFile.get(file) ?? 0) + 1);
    console.log("按文件含子调用：");
    console.log([...byFile].sort((x, y) => y[1] - x[1]).slice(0, 25).map(([key, n]) => `${String(n)} ${key}`).join("\n"));
    console.log(`采样共 ${String(all.length)} 条栈；自身耗时前几名：`);
    console.log([...counts].sort((x, y) => y[1] - x[1]).slice(0, 25).map(([key, n]) => `${String(n)} ${key}`).join("\n"));
    console.log("含子调用的前几名（一条栈里同一个函数只算一次）：");
    console.log([...inclusive].sort((x, y) => y[1] - x[1]).slice(0, 40).map(([key, n]) => `${String(n)} ${key}`).join("\n"));
}

// ---------- 改常出场条目的初值（影响从第 1 章起） ----------
const initial: number[] = [];
for (let round = 0; round < 5; round += 1) {
    const entry = service.world.data.entries.get(hot[1]!)!;
    const panel = entry.init.data.panel!;
    const after = {...entry, init: {...entry.init, data: {...entry.init.data, panel: {...panel, fields: {...panel.fields, 魔力: 3200 + round + 1}}}}};
    const begin = performance.now();
    await publish(service, {requestId: `scale-init-${String(round)}`, by: {kind: "author"}, what: "edit", title: "改初值", baseVersion: service.status().version, puts: [{ref: {kind: "entry", id: hot[1]!}, after}]});
    initial.push(performance.now() - begin);
}

const pending = service.pending({}, undefined, Number.MAX_SAFE_INTEGER);
const pendingCount = typeof pending === "string" ? 0 : pending.counts.pending;
const suspectCount = typeof pending === "string" ? 0 : pending.items.reduce((sum, item) => sum + (item.kind === "canon" && item.item.kind === "check-mismatch" ? item.item.suspects.length : 0), 0);
Bun.gc(true);
const heap = process.memoryUsage().heapUsed / 1024 / 1024;
await stop();
// ---------- 世界线：改初值已量过（子线已建，要更新）；重新打开（子线没建）写一条落在继承区间里的记录，量预览与发布 ----------
let rangePreviewMs = 0;
let rangePublishMs = 0;
if (fork) {
    const reopened = await open();
    const rangeKey = gapKeys(Math.floor(chapters / 2) - 5, 1, 1)[0]!;
    const request = (id: string): WriteRequest => ({requestId: `scale-range-${id}`, by: author, what: "edit", title: "写在继承区间里", baseVersion: reopened.service.status().version, puts: [{ref: {kind: "change", id: `tmp:${id}`}, after: {id: `tmp:${id}`, booked: true, text: "补一笔", at: rangeKey, told: [], involves: [hot[1]!], patches: [{op: "add", at: {entry: hot[1]!, path: "panel.存款"}, value: -1, basis: author as never}], status: "active", by: author}}]});
    let began = performance.now();
    const preview = reopened.service.preview(request("a"));
    rangePreviewMs = performance.now() - began;
    if (!preview.ok) throw new Error(JSON.stringify(preview.failure));
    began = performance.now();
    await publish(reopened.service, request("b"));
    rangePublishMs = performance.now() - began;
    await reopened.stop();
}

// ---------- 作者界面条目页的几项，在旧指标都取完以后重新打开量（多写的记录不进上面的指标） ----------
const author2 = await open();
const svc = author2.service;
const lastAgain = chapterIds.at(-1)!;
// 每次在最新一章发布以后，条目页的一个慢读取先读一次（跟着世界版本换的缓存要重建）、再读一次。每次发布只让一个读取当“第一次”，
// 轮着来：前面的读取会预热读取戳与别的缓存，不让后读的那个沾光。
const afterPublishReads: ReadonlyArray<readonly [string, () => unknown]> = [
    ["entry 带 changedAt（最新一章末尾）", () => svc.entry(hot[0]!, latestEnd, "actual", false, true)],
    ["entry 带 changedAt（第 2 章开头）", () => svc.entry(hot[0]!, {kind: "chapter", chapter: chapterIds[1]!, edge: "start"}, "actual", false, true)],
    ["changes（条目、位置之前、倒序）", () => svc.changes({entry: hot[0]!, before: {position: latestEnd, mode: "actual"}, order: "desc"}, undefined, 50)],
    ["origins（存款第一页）", () => svc.origins({entry: hot[0]!, path: "panel.存款"}, latestEnd, "actual")],
    ["changes（只筛一章）", () => svc.changes({chapter: lastAgain}, undefined, 50)],
];
const afterPublish: Record<string, {first: number[]; again: number[]}> = {};
for (let round = 0; round < 6; round += 1) {
    for (const [index, [name, read]] of afterPublishReads.entries()) {
        await publish(svc, bookkeeping(svc, lastAgain, hot, chapters + 100 + (round * afterPublishReads.length + index) * 2, firstTold ? undefined : appendKeys(BEATS), nextOrderBase()));
        const slot = (afterPublish[name] ??= {first: [], again: []});
        for (const list of [slot.first, slot.again]) {
            const begin = performance.now();
            if (typeof read() === "string") throw new Error(name);
            list.push(performance.now() - begin);
        }
    }
}
const afterPublishSummary = Object.entries(afterPublish).map(([name, {first, again}]) => `${name} 第一次中位 ${ms(median(first))}、最大 ${ms(Math.max(...first))}，重读中位 ${ms(median(again))}`).join("；");

// 稀疏地址的来历：一个字段只有 20 步，散在常出场条目约六千个事件之间。在均匀分布的 20 章里给第一个常出场条目的“性格”各写一次
// （一次发布），再读它的来历第一页：引擎只为这一页取值，相邻两步隔得远时从快照起，不重放整条时间线。
const sparseAnchors: string[] = [];
if (firstTold) {
    for (let k = 0; k < 20; k += 1) {
        const page = svc.changes({chapter: chapterIds[Math.floor((k * chapters) / 20)]!}, undefined, 40);
        if (typeof page === "string") throw new Error(page);
        sparseAnchors.push(page.items.find((item) => item.change.booked === true)!.change.id);
    }
}
const sparsePuts: WriteRequest["puts"] = Array.from({length: 20}, (_, k) => {
    const id = `tmp:look${String(k)}`;
    return {ref: {kind: "change" as const, id}, after: {id, booked: true as const, text: "换了样子", at: firstTold ? {after: sparseAnchors[k]!} : gapKeys(Math.floor((k * chapters) / 20), 1, 2)[0]!, told: [], involves: [hot[0]!], patches: [{op: "set" as const, at: {entry: hot[0]!, path: "character.性格"}, value: `第 ${String(k)} 种样子`}], status: "active" as const, by: author}};
});
await publish(svc, {requestId: "scale-sparse", by: author, what: "edit", title: "性格", baseVersion: svc.status().version, puts: sparsePuts});
let sparseSteps = 0;
const sparseReads = Array.from({length: 10}, () => {
    const begin = performance.now();
    const page = svc.origins({entry: hot[0]!, path: "character.性格"}, latestEnd, "actual");
    const spent = performance.now() - begin;
    if (typeof page === "string") throw new Error(page);
    sparseSteps = page.total;
    return spent;
});
await author2.stop();

// `CANON_SCALE_KEEP=1` 时留下临时项目（打印路径），用来看日志或交给 measure-project 量常驻内存。
if (process.env.CANON_SCALE_KEEP === "1") console.log(`留下临时项目：${root}`);
else await rm(root, {recursive: true, force: true});

const uptime = (await Bun.$`uptime`.text()).trim();
console.log(`canon 完整路径规模（${String(chapters)} 章${Number.isFinite(divergeFrom) ? `，第 ${String(divergeFrom)} 章起正文与记录差 1,700` : ""}，版本 ${String(version)}，${String(entryIds.length)} 个条目，日志 ${(logBytes / 1024 / 1024).toFixed(1)} MB / ${String(segments.length)} 段）`);
console.log(`负载：${uptime}`);
console.log(`生成（每章一次发布）：${ms(generated / 1000)} 秒`);
console.log(`打开到可以读：${ms(openMs)} 毫秒（预算 2000）`);
console.log(`随机读（实际）：中位 ${ms(median(actualReads))} 毫秒，最大 ${ms(Math.max(...actualReads))}（预算 20）`);
console.log(`按计划第一次读（5 个位置里最慢的）：${ms(plannedFirst)} 毫秒（预算 1000）；之后在这些位置上读，中位 ${ms(median(plannedReads))} 毫秒（预算 20）`);
console.log(`读条目并带各字段最近一次改动：中位 ${ms(median(touchedReads))} 毫秒，最大 ${ms(Math.max(...touchedReads))}（预算 20）；常出场条目存款的来历一页（最多 ${String(originSteps)} 步）10 次中位 ${ms(median(originPages))} 毫秒，最大 ${ms(Math.max(...originPages))}`);
console.log(`打开热门条目页的一组读取（10 次）：合计中位 ${ms(pageReadTotal)} 毫秒；${pageReadSummary}`);
console.log(`来历的第三页（真实游标翻过去）：${middlePages.length === 0 ? "来历不足三页，没有量" : `${String(middlePages.length)} 次中位 ${ms(median(middlePages))} 毫秒，最大 ${ms(Math.max(...middlePages))}`}`);
console.log(`不带条目、只筛一章的 changes：10 次中位 ${ms(median(narrowReads))} 毫秒，最大 ${ms(Math.max(...narrowReads))}`);
console.log(`以下在旧指标都取完、重新打开以后量（多写了 30 次记账与 20 条性格的变更）：`);
console.log(`最新一章每发布一次以后（每项 6 次，每次发布只让一项当第一次读）：${afterPublishSummary}`);
console.log(`稀疏地址（${String(sparseSteps)} 步散在整条时间线上）的来历第一页：10 次中位 ${ms(median(sparseReads))} 毫秒，最大 ${ms(Math.max(...sparseReads))}`);
console.log(`讲述（拍的 ${String(chapters * BEATS)} 条，另有核对点）：不带筛选的第一页，第一次 ${ms(tellingsFirst)} 毫秒，之后中位 ${ms(median(tellingsAll))}；只读一章，中位 ${ms(median(tellingsOneChapter))}；改一章正文后通知 ${ms(textChangedMs)} 毫秒，接着读第一页 ${ms(tellingsAfterEdit)} 毫秒`);
console.log(`最新一章发布一次记账：中位 ${ms(median(publishes))} 毫秒，最大 ${ms(Math.max(...publishes))}（预算 100）`);
console.log(`改常出场条目的初值：中位 ${ms(median(initial))} 毫秒（预算 1000）`);
console.log(`待处理：${String(pendingCount)} 条，嫌疑记录共 ${String(suspectCount)} 条`);
console.log(`时间（${String(datedIds.length)} 条带说法的变更）：打开后第一次查询（冷建网）${ms(timeColdMs)} 毫秒（预算 1000），之后中位 ${ms(median(timeReads))}、最大 ${ms(Math.max(...timeReads))}（预算 20）；年龄 ${ms(ageMs)} 毫秒（${JSON.stringify((age as {answer: {text?: string}}).answer.text)}）；读待处理 ${ms(pendingMs)} 毫秒，时间的项 ${String(timeItemCount)} 条（第一页里）`);
if (fork) {
    console.log(`世界线：${lineShape}`);
    console.log(`世界线（中间那章开回溯分叉，子线上另有 ${String(chapters - Math.floor(chapters / 2))} 章的记账）：建子线的视图并第一次读 ${ms(lineBuildMs)} 毫秒（预算 2000）；在已建的线上随机读，中位 ${ms(median(lineReads))}、最大 ${ms(Math.max(...lineReads))}（预算 20）`);
    console.log(`世界线：在子线上发布一次记账（子线已建、增量更新）：中位 ${ms(median(childPublishes))} 毫秒，最大 ${ms(Math.max(...childPublishes))}（预算 100）`);
    console.log(`世界线：主线最新一章发布记账、子线已建时子线不更新（见上面的断言）；写一条落在继承区间里的记录（子线没建，当场建改前改后各一份）：预览 ${ms(rangePreviewMs)} 毫秒，发布 ${ms(rangePublishMs)} 毫秒`);
}
console.log(`堆：${ms(heap)} MB`);
if (oversizedSegments.length > 0) {
    console.error(`日志分段超出上限（256 KiB 加一行）：${oversizedSegments.join("；")}`);
    process.exitCode = 1;
}
