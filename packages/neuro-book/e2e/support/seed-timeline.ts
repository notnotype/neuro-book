/**
 * 生成时间轴 e2e 的作品（`plot-timeline.e2e.ts`、截图）：星瑕故事的一段，自定义历法、各种时间说法、一处打架、一处先后对不上、一条回溯线、
 * 一条到此为止的 IF 线。由 Bun 跑：
 *
 *   bun e2e/support/seed-timeline.ts [--main-only] [--long <拍数>] <作品目录>
 *
 * 目录必须还不存在。`--main-only` 不建分叉；`--long` 在主线末尾另加这么多拍，每拍隔一天，看上千拍的画布。历法照 docs/specs/plot/timeline-worldlines-ui.md
 * “验收与 Smoke”的例子，夜月是 37 天，改成 36 天会弄坏“彗录下证词”那一句。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {parseArgs} from "node:util";

import type {WriteRequest} from "@notnotype/nb-canon";
import {compileCalendar, dateOfDayNumber} from "@notnotype/nb-time";
import type {Calendar, DayOne} from "@notnotype/nb-time";

import {BINDER_DIR, BINDER_MANIFEST} from "../../src/plugins/canon/backend/binder";
import {createWorldHost} from "../../src/plugins/canon/backend/world-host";
import {BUILTIN_COMPONENTS} from "../../src/plugins/canon/shared/components";
import {PLOT_COMPONENTS, PLOT_DIAGNOSTICS, PLOT_MARKS, PLOT_RECORDS} from "../../src/plugins/plot/shared/declarations";

const PLOT = "nbook.plot";
const MONTHS = [["shuang", "霜月"], ["xue", "雪月"], ["rong", "融月"], ["hua", "花月"], ["yu", "雨月"], ["yan", "炎月"], ["jin", "金月"], ["sui", "穗月"], ["ku", "枯月"], ["ye", "夜月"]] as const;
const CALENDAR: Calendar = {
    version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60,
    months: MONTHS.map(([id, name], index) => ({id, name, days: index === 9 ? 37 : 36})),
    eras: [{id: "wang", name: "王历", start: 1}, {id: "xing", name: "星纪", start: 601}],
    periods: [["dawn", "清晨", 5, 8], ["morning", "上午", 8, 12], ["noon", "中午", 12, 14], ["afternoon", "下午", 14, 18], ["dusk", "傍晚", 18, 20], ["night", "夜里", 20, 5], ["deep", "深夜", 23, 3]].map(([id, name, from, to]) => ({id: String(id), name: String(name), from: Number(from), to: Number(to)})),
};
const DAY_ONE: DayOne = {era: "xing", year: 21, month: "jin", day: 26};
const compiled = compileCalendar(CALENDAR);

type Json = Readonly<Record<string, unknown>>;
interface Beat {
    readonly key: string;
    readonly text: string;
    readonly cast: readonly string[];
    readonly when?: readonly Json[];
    readonly causes?: readonly string[];
    readonly chapter?: string;
    readonly quote?: string;
    /** 定了、还没讲。 */
    readonly planned?: true;
}
const author = {kind: "author"} as const;
const told = {kind: "telling", told: 0} as const;
const xing = (year: number, month?: string, day?: number, period?: string): Json => ({kind: "date", era: "xing", year, ...(month === undefined ? {} : {month}), ...(day === undefined ? {} : {day}), ...(period === undefined ? {} : {period}), basis: author});
const nth = (n: number, period?: string, quote?: string): Json => ({kind: "date", ...dateOfDayNumber(compiled, DAY_ONE, n)!, ...(period === undefined ? {} : {period}), ...(quote === undefined ? {} : {quote}), basis: told});
const gap = (min: number, max: number, unit: string): Json => ({min, max, unit});
const after = (of: string, between: Json, quote?: string, basis: Json = told): Json => ({kind: "after", of, gap: between, ...(quote === undefined ? {} : {quote}), basis});
const before = (of: string, between: Json, quote: string, basis: Json = told): Json => ({kind: "before", of, gap: between, quote, basis});

const PEOPLE = [["xia", "星瑕"], ["jin", "星瑾"], ["hui", "彗"], ["lin", "林鸢"], ["ge", "葛川"]] as const;
const MAIN: readonly Beat[] = [
    {key: "xia-born", text: "星瑕出生", cast: ["xia"], when: [{kind: "birth", who: "xia", basis: author}, xing(1, "hua", 12)]},
    {key: "jin-born", text: "星瑾出生", cast: ["jin"], when: [{kind: "birth", who: "jin", basis: author}, xing(6, "sui", 7)]},
    {key: "disaster", text: "冬至夜，南城半城塌陷", cast: ["xia", "jin"], when: [{...xing(18, "ye", 18, "deep"), quote: "三年前冬至夜"}]},
    {key: "aunt", text: "星瑾被送去姨妈家寄住", cast: ["jin"], when: [after("disaster", gap(3, 10, "day"), "头七刚过", author), {kind: "lasts", lasts: gap(2, 3, "year"), quote: "一住就是快三年", basis: author}], causes: ["disaster"]},
    {key: "record", text: "彗录下证词", cast: ["hui"], when: [{...xing(18, "ye", 37), quote: "旧历书上的最后一天"}]},
    {key: "front", text: "星瑕在前线当王牌", cast: ["xia"], when: [{kind: "quote", quote: "打仗的那两年", basis: author}]},
    {key: "jail", text: "星瑕被软禁进静默所", cast: ["xia", "ge"], when: [{...xing(20, "jin"), approx: true, quote: "大概去年秋天"}]},
    {key: "home", text: "星瑕把星瑾接回家", cast: ["xia", "jin"], when: [before("egg", gap(7, 7, "day"), "开学前一周", author)]},
    {key: "egg", text: "早餐，星瑾不吃煎蛋", cast: ["xia", "jin"], chapter: "1", quote: "“我说过不吃煎蛋。”", when: [nth(1, "dawn")], causes: ["home"]},
    {key: "mirror", text: "镜子里露出银白长发", cast: ["xia"], chapter: "1", quote: "镜子里那个少年像水面一样晃了晃。"},
    {key: "card", text: "星瑕办了张卡，存进两万", cast: ["xia"], chapter: "2", quote: "他把两万块存进新办的卡里。", when: [nth(3, "afternoon", "第三天下午")], causes: ["egg"]},
    {key: "refuse", text: "星瑾没碰那张卡", cast: ["xia", "jin"], chapter: "2", quote: "当天夜里，星瑾没有碰那张卡。", when: [after("card", gap(4, 9, "hour"), "当天夜里")], causes: ["card"]},
    {key: "teach", text: "彗教星瑕换灯芯", cast: ["xia", "hui"], chapter: "3", quote: "彗把镊子塞给他。"},
    {key: "lamp", text: "星瑕自己换好了第一根灯芯", cast: ["xia"], chapter: "3", quote: "一星期以后，他自己换好了第一根。", when: [after("teach", gap(7, 7, "day"), "一星期以后")], causes: ["teach"]},
    {key: "cake", text: "星瑾生日，蛋糕换来一声“哥”", cast: ["xia", "jin"], chapter: "3", quote: "蛋糕塌了一半。", when: [nth(18, "dusk")], causes: ["refuse"]},
    {key: "search", text: "彗被带走", cast: ["hui"], chapter: "4", quote: "第二十二天的雨夜，封条贴上了地下车库。", when: [nth(22, "night", "第二十二天的雨夜")]},
    {key: "signal", text: "林鸢认出“瑕”还活着", cast: ["lin"], chapter: "4", quote: "几天以后，林鸢把监控停在一缕银发上。", when: [after("cake", {word: "几天"}, "几天以后")]},
    {key: "visit", text: "葛川深夜上门", cast: ["ge", "xia"], chapter: "5", quote: "第四十三天深夜，有人敲门。", when: [nth(43, "deep", "第四十三天深夜")]},
    {key: "missing", text: "陈屿两天没回家", cast: ["jin"], chapter: "5", quote: "“是第四十天的事，”小满说。", when: [nth(40, undefined, "第四十天")]},
    {key: "code", text: "门缝下的暗号", cast: ["xia", "hui"], chapter: "5", quote: "彗被带走整整五十天，门缝下塞进一张纸条。", when: [after("search", gap(50, 50, "day"), "彗被带走整整五十天"), before("knock", gap(0, 12, "hour"), "当天夜里，林鸢敲了门")], causes: ["search"]},
    {key: "knock", text: "林鸢深夜敲门", cast: ["lin", "jin", "xia"], chapter: "5", quote: "第五十一天深夜，林鸢说：“我知道你是谁。”", when: [nth(51, "deep", "第五十一天深夜")]},
    {key: "open", text: "咖啡馆开张", cast: ["jin", "xia"], chapter: "6", quote: "第六十六天清晨，她冲他笑了一下。", when: [nth(66, "dawn", "第六十六天清晨")]},
    {key: "alarm", text: "警报响起", cast: ["jin"], chapter: "6", quote: "中午，广播里响起警报。", when: [nth(66, "noon", "中午")], causes: ["open"]},
    {key: "transform", text: "星瑕当众变身", cast: ["xia", "ge", "lin"], chapter: "6", quote: "下午，全校的镜头都对着钟楼。", when: [nth(66, "afternoon", "下午")], causes: ["alarm"]},
    {key: "fall", text: "星瑾从钟楼坠落", cast: ["xia", "jin"], chapter: "6", quote: "他没抓住。", when: [after("transform", gap(10, 40, "minute"), undefined, {kind: "inferred", note: "一路打上钟楼的长度"})], causes: ["transform"]},
    {key: "leave", text: "星瑾办休学", cast: ["jin", "xia", "lin"], planned: true, when: [{...nth(70), basis: author}], causes: ["fall"]},
    {key: "ninth", text: "潜入静默所第九层", cast: ["xia", "hui"], planned: true, when: [after("leave", gap(10, 10, "day"), undefined, author)], causes: ["leave"]},
];
const REWIND: readonly Beat[] = [
    {key: "again", text: "星瑕敲开隔壁的门", cast: ["xia", "lin"], chapter: "7", quote: "天刚亮，他敲开隔壁的门。", when: [after("open", gap(0, 1, "hour"), "天刚亮")]},
    {key: "nofall", text: "警报照旧，没有人坠落", cast: ["xia", "jin"], chapter: "7", quote: "中午，警报照旧响起。", when: [nth(66, "noon", "中午")], causes: ["again"]},
];
const SILENT: readonly Beat[] = [
    {key: "cold", text: "星瑾搬回姨妈家", cast: ["jin"], chapter: "8", quote: "第二天清晨，她回了姨妈家。", when: [after("refuse", gap(6, 12, "hour"), "第二天清晨")]},
    {key: "van", text: "星瑾上了白车", cast: ["jin", "ge"], chapter: "8", quote: "第十天，她上了那辆白车。", when: [nth(10, undefined, "第十天")], causes: ["cold"]},
];
const CHAPTERS = {1: "好哥哥真难当", 2: "用钱说话", 3: "草莓蛋糕", 4: "旧址雨夜", 5: "门禁卡", 6: "文化祭", 7: "第二次的清晨", 8: "那条线上的南城"} as const;

const {values: flags, positionals: [root]} = parseArgs({args: process.argv.slice(2), options: {"main-only": {type: "boolean", default: false}, long: {type: "string", default: "0"}}, allowPositionals: true});
const mainOnly = flags["main-only"];
const long = Number(flags.long);
if (root === undefined || !Number.isSafeInteger(long)) {
    console.error("用法：bun e2e/support/seed-timeline.ts [--main-only] [--long <拍数>] <作品目录>");
    process.exit(2);
}

const projectId = crypto.randomUUID();
const binder = join(root, BINDER_DIR);
await mkdir(join(root, ".nbook"), {recursive: true});
await mkdir(binder, {recursive: true});
await writeFile(join(root, ".nbook", "project.json"), JSON.stringify({schema: 1, id: projectId, title: "星瑕"}));
await writeFile(join(root, ".nbook", "settings.json"), `${JSON.stringify({"nbook.canon/calendar": CALENDAR, "nbook.canon/dayOne": DAY_ONE}, null, 2)}\n`);
const chapters = Object.entries(CHAPTERS).filter(([id]) => !mainOnly || Number(id) <= 6);
const proseOf = (id: string): string => [...MAIN, ...REWIND, ...SILENT].filter((beat) => beat.chapter === id).map((beat) => beat.quote).join("\n\n");
for (const [id, title] of chapters) await writeFile(join(binder, `${id.padStart(5, "0")}-${title}.md`), `${proseOf(id)}\n`);
const manifest = (lines: Readonly<Record<string, string>>): string => `<binder nextId="9">${chapters.map(([id]) => `<chapter id="${id}"${lines[id] === undefined ? "" : ` line="${lines[id]}"`}/>`).join("")}</binder>\n`;
await writeFile(join(binder, BINDER_MANIFEST), manifest({}));

const problems: string[] = [];
const host = createWorldHost(root, (input) => {
    if (input.level === "error") problems.push(`${input.event}: ${input.message}`);
});
const ids: Record<string, string> = {};
try {
    host.setComponents([...BUILTIN_COMPONENTS, ...PLOT_COMPONENTS]);
    host.setMarks(PLOT_MARKS.map((declaration) => ({plugin: PLOT, declaration})));
    host.setRecords(PLOT_RECORDS.map((declaration) => ({plugin: PLOT, declaration})));
    host.setDiagnostics(PLOT_DIAGNOSTICS.map((declaration) => ({plugin: PLOT, declaration})));
    const service = await host.ready();
    if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
    await service.setTime({calendar: CALENDAR, dayOne: DAY_ONE});

    let count = 0;
    const publish = async (title: string, puts: readonly unknown[]): Promise<void> => {
        count += 1;
        const result = await service.publish({requestId: `seed-${String(count)}`, by: author, what: "edit", title, baseVersion: service.status().version, puts} as unknown as WriteRequest);
        if (!result.ok) throw new Error(`发布“${title}”失败：${JSON.stringify(result.failure)}`);
        for (const [temp, real] of Object.entries(result.ids)) ids[temp.replace("tmp:", "")] = real;
    };
    const ref = (key: string): string => ids[key] ?? `tmp:${key}`;
    const change = (key: string, rest: Json): Json => ({ref: {kind: "change", id: `tmp:${key}`}, after: {id: `tmp:${key}`, told: [], involves: [], patches: [], status: "active", by: author, ...rest}});
    const draft = (beat: Beat, at: Json, line?: string): Json => change(beat.key, {
        text: beat.text, at,
        ...(beat.planned === true ? {} : {booked: true}),
        ...(line === undefined ? {} : {line}),
        told: beat.chapter === undefined ? [] : [{source: "chapter", chapter: beat.chapter, quote: beat.quote}],
        cast: beat.cast.map((who) => ({who: ref(who), role: "present"})),
        ...(beat.when === undefined ? {} : {when: beat.when.map((item) => ({...item, ...(typeof item.of === "string" ? {of: ref(item.of)} : {}), ...(typeof item.who === "string" ? {who: ref(item.who)} : {})}))}),
        ...(beat.causes === undefined ? {} : {causedBy: beat.causes.map((cause) => ({change: ref(cause)}))}),
    });
    const chain = (beats: readonly Beat[], first: Json, line?: string): readonly Json[] => beats.map((beat, index) => draft(beat, index === 0 ? first : {after: `tmp:${beats[index - 1]!.key}`}, line));

    await publish("人物", PEOPLE.map(([key, name], order) => ({ref: {kind: "entry", id: `tmp:${key}`}, after: {
        id: `tmp:${key}`, type: "人物", parent: null, folder: "人物", order,
        init: {name, aliases: [], summary: "", text: [], data: key !== "xia" ? {} : {panel: {type: "nbook.canon.panel", version: 1, enabled: true, fields: {裂纹: 3}, declared: [{id: "裂纹", label: "星核裂纹", kind: "number", max: 7, carry: true}]}}},
    }})));
    await publish("主线", chain(MAIN, {edge: "start"}));
    // 一次写入的对象有上限，长样本分批
    for (let from = 0; from < long; from += 200) {
        const beats = Array.from({length: Math.min(200, long - from)}, (_, index): Beat => ({key: `long-${String(from + index)}`, text: `巡夜第 ${String(from + index + 1)} 夜`, cast: ["lin"], when: [{...nth(100 + from + index, "night"), basis: author}]}));
        await publish(`巡夜 ${String(from)}`, chain(beats, {edge: "end"}));
    }
    if (!mainOnly) {
        const fork = (key: string, text: string, at: string, data: Json): Json => change(key, {text, at: {after: ids[at]}, nature: "fork", booked: true, cast: [], fork: {parent: "main", ...data}});
        await publish("回溯", [fork("rewind-fork", "星瑕把时间倒回清晨", "fall", {line: "tmp:rewind", name: "第二次的清晨", cut: ids.open, trigger: ids.fall, back: gap(8, 10, "hour"), type: "rollback", who: ids.xia})]);
        await publish("回溯线上", chain(REWIND, {edge: "end"}, ids.rewind));
        await publish("IF 线", [fork("silent-fork", "如果那晚他什么都没说", "refuse", {line: "tmp:silent", name: "如果那晚他没有开口", cut: ids.refuse, type: "if"})]);
        await publish("IF 线上", chain(SILENT, {edge: "end"}, ids.silent));
        const saved = service.object({kind: "change", id: ids["silent-fork"]!}) as {readonly object: Json & {readonly fork: Json}};
        await publish("IF 线收尾", [{ref: {kind: "change", id: ids["silent-fork"]}, after: {...saved.object, fork: {...saved.object.fork, end: "stop", endAt: ids.van}}}]);
        await writeFile(join(binder, BINDER_MANIFEST), manifest({7: ids.rewind!, 8: ids.silent!}));
        await host.reloadBinder();
    }
    await service.idle();
    if (problems.length > 0) throw new Error(`世界报了错：\n${problems.join("\n")}`);
} finally {
    await host.stop();
}
console.log(JSON.stringify({projectId, ids}));
