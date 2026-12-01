/**
 * 反查读取 `referrers` 的规模测量（docs/specs/canon/project.md 的 `referrers`；w00039 t49 计划“量法留在仓库里”）。
 *
 * 经真实的世界服务（分段日志在系统临时目录里）量一次读取：读取是同步的，在单写者队列上占的就是这段时间。形状：一个地点，
 * 若干人物，每个人物一个 10 个字段的模块（身份、现在在哪、8 个各 20 字的文字字段），每 10 个人物有 1 个“现在在哪”是那个地点；
 * 按 `character.现在在哪` 反查那个地点、带 `character.身份`。每个规模各读 21 次取中位数，同时量读一个条目作对照。
 *
 * 用法（本包目录）：bun scripts/referrers-scale.ts [人物数=520,1000]
 * 测量前看 `cat /proc/loadavg`：负载高时绝对值偏大，多跑几次按较低的一端判断。
 */

import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {buildRegistry, type ComponentDeclaration, type Entry, type WriteRequest} from "../src/index";
import {openTestService} from "../tests/fixtures/service";

const sizes = (process.argv[2] ?? "520,1000").split(",").map(Number);
const CHAPTERS = ["ch1", "ch2", "ch3"];
const PERSON: ComponentDeclaration = {
    id: "scale.person", label: "人物", namespace: "character", version: 1, fields: [
        {id: "身份", label: "身份", kind: "text"},
        {id: "现在在哪", label: "现在在哪", kind: "ref", targets: ["地点"]},
        ...Array.from({length: 8}, (_, index) => ({id: `f${String(index)}`, label: `f${String(index)}`, kind: "text" as const})),
    ],
};

const entry = (id: string, name: string, type: string, data: Entry["init"]["data"], order: number): Entry => ({id, type, parent: null, folder: "", order, init: {name, aliases: [], summary: "", text: [], data}});
const put = (value: Entry): NonNullable<WriteRequest["puts"]>[number] => ({ref: {kind: "entry", id: value.id}, after: value});
const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
function timed(run: () => unknown): number[] {
    return Array.from({length: 21}, () => {
        const start = performance.now();
        run();
        return performance.now() - start;
    });
}

const root = await mkdtemp(join(tmpdir(), "nb-canon-referrers-scale-"));
const world = await openTestService(root, {texts: new Map(CHAPTERS.map((chapter) => [chapter, ""])), chapters: CHAPTERS, registry: buildRegistry([PERSON])});
let request = 0;
const publish = async (puts: WriteRequest["puts"]): Promise<Readonly<Record<string, string>>> => {
    const result = await world.publish({requestId: `r${String(++request)}`, by: {kind: "author"}, what: "edit", title: "规模", baseVersion: world.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
};
try {
    const home = (await publish([put(entry("tmp:home", "星家", "地点", {}, 0))]))["tmp:home"]!;
    const fields = (index: number) => Object.fromEntries([["身份", "学生"], ["现在在哪", index % 10 === 0 ? {ref: home} : null], ...Array.from({length: 8}, (_, k) => [`f${String(k)}`, "字".repeat(20)])]);
    const position = {kind: "chapter" as const, chapter: "ch3", edge: "end" as const};
    let made = 0;
    for (const size of sizes) {
        await publish(Array.from({length: size - made}, (_, offset) => {
            const index = made + offset;
            return put(entry(`tmp:${String(index)}`, `人${String(index)}`, "人物", {character: {type: PERSON.id, version: 1, enabled: true, fields: fields(index)}}, index + 1));
        }));
        made = size;
        const referrers = timed(() => world.referrers({entry: home, via: "character.现在在哪", detail: "character.身份", position}));
        const one = timed(() => world.entry(home, position, "actual"));
        console.log(`人物 ${String(size)}：referrers 中位 ${median(referrers).toFixed(1)} 毫秒（${Math.min(...referrers).toFixed(1)} 到 ${Math.max(...referrers).toFixed(1)}）；读一个条目中位 ${median(one).toFixed(2)} 毫秒`);
    }
    console.log(`负载 ${(await Bun.file("/proc/loadavg").text()).trim()}`);
} finally {
    await world.stop();
    await rm(root, {recursive: true, force: true});
}
