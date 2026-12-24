/**
 * 随机旧世界的转换比对（docs/specs/canon/conversion.md）：旧代码按种子写出一批随机作品并给出旧版的答案，逐部转换、用这一版的世界宿主
 * 打开，查五件事。有任何一处不对就以 1 退出。怎么跑见同目录的 README.md；它不是测试，默认不跑。
 *
 * 1. 能转换，打开后可写，版本号相同，讲述编号不重复。
 * 2. 主线最后一章末尾的实际存款与旧版一分不差：存款只有加减，先后怎么挪都不影响总数，少算、多算一拍一定看得见。简介是写入，不同时
 *    要有挪过先后的、改过这个简介的拍。
 * 3. 别的读数（每条线、每一章末尾、实际与按计划）不同时要对得上报告：存款差的数额恰好能由“要你核对的”里列出的、改过这笔存款的几拍
 *    加减凑出来；简介不同时，列出的拍里要有改过这个简介的。凑得出不等于就是这几拍造成的，但差一笔没列出来的会被发现。
 * 4. 旧版收下的“只改一句话”，转换后照样收。
 * 5. 逐条撤销一拍，与旧版撤销同一拍以后的存款比。主线最后一章末尾的实际存款照样一分不差；中间各章只许把排在更后面的拍提前算进来
 *    （它或别的拍提前讲过，撤销以后上了主序），不许少算，报告列过的除外；撤销一次兑现时，旧版不再算它拆出的计划，新版没有这层连接。
 *    支线可能随切口一起没了，那时两版都读不出来。
 * 回溯线带过来的存款，新版要等切口以前的拍都讲完才算进来：第 3、5 项里这样的章不比。
 */

import {cp, readdir, readFile} from "node:fs/promises";
import {join} from "node:path";
import {parseArgs} from "node:util";

import {compareRanks} from "@notnotype/nb-canon";
import type {Rank} from "@notnotype/nb-canon";

import {convertWorld} from "nbook/server/project-migrations/convert-world/index";
import {withWorld} from "nbook/server/project-migrations/convert-world/testing/worlds";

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
    /** 键是 `<线>/<章>/<模式>`，值按人物条目；读不出来的是一句原因。 */
    readonly readings: Readonly<Record<string, Readonly<Record<string, Reading | string>>>>;
    /** 剧情变更 → 它的补丁。 */
    readonly patches: Readonly<Record<string, readonly {readonly entry: string; readonly path: string; readonly value: unknown}[]>>;
    /** 有先后的拍排在第几章，前史是 -1。 */
    readonly placed: Readonly<Record<string, number>>;
    /** 哪次兑现拆出了哪条计划。 */
    readonly splits: readonly {readonly by: string; readonly plan: string}[];
    readonly rewrites: Readonly<Record<string, "accepted" | "refused" | "undone-fork">>;
    /** 撤销了哪一条 → 之后各章末尾的存款，键同 `readings`。 */
    readonly undone: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, number | null | string>>>>>>;
}

const whole = (name: string, text: string | undefined, fallback: number, least: number): number => {
    const value = text === undefined ? fallback : Number(text);
    if (!Number.isSafeInteger(value) || value < least) {
        console.error(`--${name} 要是不小于 ${String(least)} 的整数，收到 ${String(text)}`);
        process.exit(2);
    }
    return value;
};

/** 差额能不能由 `values` 里几笔加上或减去，再加上 `more` 里几笔凑出来。 */
function reachable(values: readonly number[], delta: number, more: readonly number[] = []): boolean {
    let sums = new Set([0]);
    for (const value of values) sums = new Set([...sums].flatMap((sum) => [sum, sum + value, sum - value]));
    for (const value of more) sums = new Set([...sums].flatMap((sum) => [sum, sum + value]));
    return sums.has(delta);
}

/** 转换一部作品并比对，返回不对的地方；`totals` 累计看得出这一批碰没碰到要查的情形。 */
async function compare(root: string, old: OldAnswer, totals: Record<"differences" | "split" | "undoneForks" | "undone" | "changes" | "added", number>): Promise<string[]> {
    const problems: string[] = [];
    const result = await convertWorld(root);
    if (result.state !== "converted") return [`没有转换：${result.state}`];
    const idsOf = (sections: typeof result.report.sections): Set<string> => new Set(sections.flatMap((section) => section.items.flatMap((item) => item.ids)));
    const reported = idsOf(result.report.sections.filter((section) => section.review));
    const moved = idsOf(result.report.sections.filter((section) => section.id === "cause-moved"));
    const unbuildable = idsOf(result.report.sections.filter((section) => section.id === "line-unbuildable"));
    totals.split += result.report.sections.find((section) => section.id === "time-split")?.items.length ?? 0;

    await withWorld(root, async (service, world) => {
        if (service.status().state !== "writable") problems.push(`打开后是 ${service.status().state}`);
        if (service.status().version !== old.version) problems.push(`版本是 ${String(service.status().version)}，旧版是 ${String(old.version)}`);
        const tellings = [...world().data.changes.values()].flatMap((change) => change.told.map((telling) => telling.id));
        totals.changes += world().data.changes.size;
        totals.added += result.report.sections.filter((section) => section.id === "told-edge").reduce((sum, section) => sum + section.items.length, 0);
        if (new Set(tellings).size !== tellings.length) problems.push("讲述编号有重复");

        /**
         * 这条线或它的祖先线带过来的这笔存款，在这一章末尾还没算进来。旧版从切口起就算；新版要等切口以前的拍都讲完，从下一章起算，或从这条
         * 线自己的拍起。差多少由触发处的数定，拍凑不出来，所以单独认。
         */
        const carriedLater = (line: string, entry: string, chapter: string): boolean => {
            const changes = world().data.changes;
            const end = world().line(line)?.engine.resolve({kind: "chapter", chapter, edge: "end", line});
            for (let at = line; Array.isArray(end) && at !== "main";) {
                const fork = [...changes.values()].find((change) => change.fork?.line === at && change.status === "active" && change.certainty !== "idea")?.fork;
                if (fork === undefined) return false;
                const cut = changes.get(fork.cut)!;
                if (fork.carry?.some((address) => address.entry === entry && address.path === "panel.存款") === true && compareRanks([cut.at!, cut.id, 2, ""], end as Rank) >= 0) return true;
                at = fork.parent;
            }
            return false;
        };
        const readingReport = (result.report.sections.find((section) => section.id === "reading")?.items ?? []).filter((item) => item.text.includes("从原来的线上带过来的值"));
        /** 这几拍里改过这个地址的补丁的值。 */
        const valuesOf = (changes: ReadonlySet<string>, entry: string, path: string): unknown[] => [...changes].flatMap((change) => (old.patches[change] ?? []).filter((patch) => patch.entry === entry && patch.path === path).map((patch) => patch.value));
        for (const [key, views] of Object.entries(old.readings)) for (const [id, was] of Object.entries(views)) {
            const [line, chapter, mode] = key.split("/") as [string, string, "actual" | "planned"];
            const now = world().line(line)?.engine.entry(id, {kind: "chapter", chapter, edge: "end", line}, mode) ?? null;
            // 旧版自己也读不出来的线没有可比的；读得出来而现在没有了的，报告要列在“建不出来的世界线”里。
            if (typeof was === "string" ? line !== "main" : now === null && unbuildable.has(line)) continue;
            if (now === null || typeof now === "string" || typeof was === "string") {
                problems.push(`${key} ${id} 读不出来：旧版 ${JSON.stringify(was)}，现在 ${JSON.stringify(now)}`);
                continue;
            }
            const money = (now.namespaces.panel?.fields.存款?.value ?? null) as number | null;
            if (was.appeared !== now.appeared) {
                totals.differences += 1;
                if (!reported.has(id)) problems.push(`${key} ${id} 的出场从 ${String(was.appeared)} 变成 ${String(now.appeared)}，报告没有列`);
            }
            const last = line === "main" && mode === "actual" && chapter === old.chapters.at(-1);
            if (was.money !== money) {
                totals.differences += 1;
                const where = `${key} ${id} 的存款从 ${String(was.money)} 变成 ${String(money)}`;
                if (last) problems.push(`${where}：最后一章末尾不该变`);
                else if (readingReport.length > 0 && carriedLater(line, id, chapter)) continue;
                else if (was.money === null || money === null || !reachable(valuesOf(reported, id, "panel.存款") as number[], money - was.money)) problems.push(`${where}，报告列出的拍凑不出这个差额`);
            }
            if (was.summary !== now.summary) {
                totals.differences += 1;
                if (valuesOf(last ? moved : reported, id, "entry.summary").length === 0) problems.push(`${key} ${id} 的简介从 ${was.summary} 变成 ${now.summary}，报告没有列`);
            }
        }

        for (const [undone, readings] of Object.entries(old.undone)) {
            const stored = structuredClone(world().data.changes.get(undone));
            // 并掉的、被取代的计划不再是对象，没有东西可以撤销。
            if (stored === undefined) continue;
            totals.undone += 1;
            const later = (chapter: string): string[] => Object.entries(old.placed).flatMap(([item, at]) => (item !== undone && at > old.chapters.indexOf(chapter) ? [item] : []));
            const split = old.splits.flatMap(({by, plan}) => (by === undone ? [plan] : []));
            const reply = await service.publish({requestId: `u${undone}`, by: {kind: "author"}, what: "edit", title: "撤销", baseVersion: service.status().version, puts: [{ref: {kind: "change", id: undone}, after: {...stored, status: "undone", undoneReason: "x"}}]});
            if (!reply.ok) {
                problems.push(`${undone} 旧版撤销得了，现在被拒收：${JSON.stringify(reply.failure).slice(0, 200)}`);
                continue;
            }
            for (const [key, views] of Object.entries(readings)) for (const [id, was] of Object.entries(views)) {
                const [line, chapter, mode] = key.split("/") as [string, string, "actual" | "planned"];
                const now = world().line(line)?.engine.entry(id, {kind: "chapter", chapter, edge: "end", line}, mode) ?? null;
                if (typeof was === "string" || ((now === null || typeof now === "string") && line !== "main")) continue;
                const money = now === null || typeof now === "string" ? now : (now.namespaces.panel?.fields.存款?.value ?? null) as number | null;
                // 转换时与旧版一样、撤销了这条线上的拍才晚起算的也在内（已知限制）。
                if (was === money || carriedLater(line, id, chapter)) continue;
                const last = line === "main" && mode === "actual" && chapter === old.chapters.at(-1);
                const explained = !last && typeof money === "number" && was !== null && reachable(valuesOf(reported, id, "panel.存款") as number[], money - was, valuesOf(new Set([...later(chapter), ...split].filter((item) => !reported.has(item))), id, "panel.存款") as number[]);
                // 支线上分叉前的几章可能提前读到分叉那一刻的设定，报告只总说一句，不逐条列。
                // 只靠“提前算进来”或“拆出的计划照样算”才说得通的，报告要写到这一章。
                const at = old.chapters.indexOf(chapter) + 1;
                if (explained && line === "main" && !reachable(valuesOf(reported, id, "panel.存款") as number[], money - was) && !undoCovers(result.report.sections, at)) problems.push(`撤销 ${undone} 以后，${key} ${id} 的存款旧版是 ${String(was)}，现在是 ${String(money)}：报告没有写会影响第 ${String(at)} 章`);
                if (!explained) problems.push(`撤销 ${undone} 以后，${last ? "最后一章 " : ""}${key} ${id} 的存款旧版是 ${String(was)}，现在是 ${String(money)}`);
            }
            const back = await service.revert(reply.revision.id, false, {requestId: `b${undone}`, by: {kind: "author"}, title: "恢复"});
            if (!back.ok) {
                problems.push(`${undone} 撤销以后恢复不了：${JSON.stringify(back.failure).slice(0, 200)}`);
                break;
            }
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

/** 报告“以后撤销拍时”两处里，有没有哪一条说到第几章：提前算进来的写着起止两章，照样算的计划从写着的那一章起一直算。 */
function undoCovers(sections: readonly {readonly id: string; readonly items: readonly {readonly text: string}[]}[], at: number): boolean {
    const chapters = (text: string): number[] => [...text.matchAll(/第 (\d+) 章/gu)].map((match) => Number(match[1]));
    const items = (id: string) => sections.find((section) => section.id === id)?.items ?? [];
    return items("undo-early").some(({text}) => Math.min(...chapters(text)) <= at && at <= Math.max(...chapters(text)))
        || items("undo-split").some(({text}) => Math.min(...chapters(text)) <= at);
}

const {values} = parseArgs({options: {from: {type: "string"}, count: {type: "string"}}});
const from = whole("from", values.from, 0, 0);
const count = whole("count", values.count, 20, 1);

await withOldCode("world-random", async ({temporary, drive}) => {
    const out = join(temporary, "worlds");
    await drive(`random-driver.${REF}.txt`, [out, String(from), String(count)]);
    const totals = {differences: 0, split: 0, undoneForks: 0, undone: 0, changes: 0, added: 0};
    let failed = 0;
    for (const seed of (await readdir(out)).sort((a, b) => Number(a) - Number(b))) {
        const root = join(temporary, "converted", seed);
        await cp(join(out, seed, "project"), root, {recursive: true});
        const old = JSON.parse(await readFile(join(out, seed, "old.json"), "utf8")) as OldAnswer;
        const problems = await compare(root, old, totals).catch((error: unknown) => [error instanceof Error ? error.message : String(error)]);
        if (problems.length > 0) failed += 1;
        for (const problem of problems) console.error(`种子 ${seed}：${problem}`);
    }
    console.log(`种子 ${String(from)} 到 ${String(from + count - 1)}：${String(count)} 部里 ${String(failed)} 部有不对的地方；读数不同且已说明的 ${String(totals.differences)} 处，换了写法的“同时” ${String(totals.split)} 处，已撤销的分叉改不动的 ${String(totals.undoneForks)} 处，逐条撤销比过 ${String(totals.undone)} 拍，${String(totals.changes)} 拍里补了 ${String(totals.added)} 条章里的讲述`);
    if (failed > 0) process.exitCode = 1;
});
