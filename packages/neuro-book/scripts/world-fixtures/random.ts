/**
 * 随机旧世界的转换比对（docs/specs/canon/conversion.md）：旧代码按种子写出一批随机作品并给出旧版的答案，逐部转换、用这一版的世界宿主
 * 打开，查四件事。有任何一处不对就以 1 退出。怎么跑见同目录的 README.md；它不是测试，默认不跑。
 *
 * 1. 能转换，打开后可写，版本号相同，讲述编号不重复。
 * 2. 主线最后一章末尾的实际读数与旧版相同；不同的只能是因为前因在后而挪了先后的拍。少算一拍在这里一定看得见。
 * 3. 别的章、按计划的读数不同时，改过这个条目的拍至少有一条列在报告“要你核对的”里。这一条较松：只证明作者看得到线索。
 * 4. 旧版收下的“只改一句话”，转换后照样收。
 */

import {cp, readdir, readFile} from "node:fs/promises";
import {join} from "node:path";
import {parseArgs} from "node:util";

import {convertWorld} from "nbook/cli/convert-world/index";
import {withWorld} from "nbook/cli/convert-world/testing/worlds";

import {REF, withOldCode} from "./old-code";

interface Reading {
    readonly appeared: boolean;
    readonly summary: string;
    readonly money: number | null;
}

/** `random-driver.<版本>.txt` 写下的旧版答案。 */
interface OldAnswer {
    readonly version: number;
    readonly chapters: readonly string[];
    /** 键是 `<章>/<模式>`，值按人物条目；读不出来的是一句原因。 */
    readonly readings: Readonly<Record<string, Readonly<Record<string, Reading | string>>>>;
    /** 条目 → 补丁里改过它的剧情变更。 */
    readonly touches: Readonly<Record<string, readonly string[]>>;
    readonly rewrites: Readonly<Record<string, "accepted" | "refused" | "undone-fork">>;
}

const whole = (name: string, text: string | undefined, fallback: number, least: number): number => {
    const value = text === undefined ? fallback : Number(text);
    if (!Number.isSafeInteger(value) || value < least) {
        console.error(`--${name} 要是不小于 ${String(least)} 的整数，收到 ${String(text)}`);
        process.exit(2);
    }
    return value;
};

/** 转换一部作品并比对，返回不对的地方；`totals` 累计看得出这一批碰没碰到要查的情形。 */
async function compare(root: string, old: OldAnswer, totals: Record<"differences" | "split" | "undoneForks", number>): Promise<string[]> {
    const problems: string[] = [];
    const result = await convertWorld(root);
    if (result.state !== "converted") return [`没有转换：${result.state}`];
    const idsOf = (sections: typeof result.report.sections): Set<string> => new Set(sections.flatMap((section) => section.items.flatMap((item) => item.ids)));
    const reported = idsOf(result.report.sections.filter((section) => section.review));
    const moved = idsOf(result.report.sections.filter((section) => section.id === "cause-moved"));
    totals.split += result.report.sections.find((section) => section.id === "time-split")?.items.length ?? 0;

    await withWorld(root, async (service, world) => {
        if (service.status().state !== "writable") problems.push(`打开后是 ${service.status().state}`);
        if (service.status().version !== old.version) problems.push(`版本是 ${String(service.status().version)}，旧版是 ${String(old.version)}`);
        const tellings = [...world().data.changes.values()].flatMap((change) => change.told.map((telling) => telling.id));
        if (new Set(tellings).size !== tellings.length) problems.push("讲述编号有重复");

        for (const [key, views] of Object.entries(old.readings)) for (const [id, was] of Object.entries(views)) {
            const [chapter, mode] = key.split("/") as [string, "actual" | "planned"];
            const now = world().line()!.engine.entry(id, {kind: "chapter", chapter, edge: "end"}, mode);
            if (now === null || typeof now === "string" || typeof was === "string") {
                problems.push(`${key} ${id} 读不出来：旧版 ${JSON.stringify(was)}，现在 ${JSON.stringify(now)}`);
                continue;
            }
            const money = now.namespaces.panel?.fields.存款?.value ?? null;
            if (was.appeared !== now.appeared) {
                totals.differences += 1;
                if (!reported.has(id)) problems.push(`${key} ${id} 的出场从 ${String(was.appeared)} 变成 ${String(now.appeared)}，报告没有列`);
            }
            if (was.summary === now.summary && was.money === money) continue;
            totals.differences += 1;
            const touching = old.touches[id] ?? [];
            const where = `${key} ${id} 从 ${was.summary}/${String(was.money)} 变成 ${now.summary}/${String(money)}`;
            if (mode === "actual" && chapter === old.chapters.at(-1) && !touching.some((change) => moved.has(change))) problems.push(`${where}：最后一章末尾不该变`);
            else if (!touching.some((change) => reported.has(change))) problems.push(`${where}，报告没有列`);
        }

        for (const change of [...world().data.changes.values()]) {
            const reply = await service.publish({requestId: `w${change.id}`, by: {kind: "author"}, what: "edit", title: "改一句话", baseVersion: service.status().version, puts: [{ref: {kind: "change", id: change.id}, after: {...structuredClone(change), text: "改"}}]});
            if (reply.ok || old.rewrites[change.id] === "refused") continue;
            // 已撤销的分叉，切口挪过以后落在它后面：内核不收对它的改动，它也不定义任何线。已知，不算错。
            if (old.rewrites[change.id] === "undone-fork") totals.undoneForks += 1;
            else problems.push(`${change.id} 旧版改得了，现在被拒收：${JSON.stringify(reply.failure).slice(0, 200)}`);
        }
    });
    return problems;
}

const {values} = parseArgs({options: {from: {type: "string"}, count: {type: "string"}}});
const from = whole("from", values.from, 0, 0);
const count = whole("count", values.count, 20, 1);

await withOldCode("world-random", async ({temporary, drive}) => {
    const out = join(temporary, "worlds");
    await drive(`random-driver.${REF}.txt`, [out, String(from), String(count)]);
    const totals = {differences: 0, split: 0, undoneForks: 0};
    let failed = 0;
    for (const seed of (await readdir(out)).sort((a, b) => Number(a) - Number(b))) {
        const root = join(temporary, "converted", seed);
        await cp(join(out, seed, "project"), root, {recursive: true});
        const old = JSON.parse(await readFile(join(out, seed, "old.json"), "utf8")) as OldAnswer;
        const problems = await compare(root, old, totals).catch((error: unknown) => [error instanceof Error ? error.message : String(error)]);
        if (problems.length > 0) failed += 1;
        for (const problem of problems) console.error(`种子 ${seed}：${problem}`);
    }
    console.log(`种子 ${String(from)} 到 ${String(from + count - 1)}：${String(count)} 部里 ${String(failed)} 部有不对的地方；读数不同且已说明的 ${String(totals.differences)} 处，换了写法的“同时” ${String(totals.split)} 处，已撤销的分叉改不动的 ${String(totals.undoneForks)} 处`);
    if (failed > 0) process.exitCode = 1;
});
