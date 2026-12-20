/**
 * 新日志换上以前的核对（docs/specs/canon/conversion.md 输出 12）：用这一版的内核把写到磁盘的那份读回来，逐项查转换结果。
 * 任何一项不过都说明转换器有错，旧日志不动。
 */

import {isValidKey, OBJECT_SCHEMAS, sameJson, schemaProblems, timeGroups, World} from "@notnotype/nb-canon";
import type {Revision} from "@notnotype/nb-canon";
import {openLog} from "@notnotype/nb-canon/node";
import type {LogFiles} from "@notnotype/nb-canon/node";

import {createHash} from "node:crypto";

import {REGISTRIES} from "./convert";
import type {Converted} from "./convert";
import {NEW_KINDS} from "./project";

const digest = (text: string): string => createHash("sha256").update(text).digest("hex");

/** 打开转换好的日志；有任何诊断都算不过。`dir` 下的日志由调用方持锁，或是没人会碰的暂存目录，这里不再取锁。 */
export async function openConverted(files: LogFiles, dir: string, sideDir: string): Promise<readonly Revision[] | string> {
    const opened = await openLog(files, dir, {lock: {acquire: () => Promise.resolve({release: () => Promise.resolve()})}, sideDir, now: () => "verify"});
    if ("code" in opened) return "读不到新日志";
    if (opened.outdated !== null) return `新日志里还有格式 ${String(opened.outdated.format)} 的行（${opened.outdated.segment} 第 ${String(opened.outdated.line)} 行）`;
    if (opened.readOnly !== null) return `新日志 ${opened.readOnly.segment} 第 ${String(opened.readOnly.line)} 行不合格：${opened.readOnly.message}`;
    const bad = opened.diagnostics.filter((item) => item.code !== "foreign-file");
    if (bad.length > 0) return `新日志打开时有诊断：${JSON.stringify(bad[0])}`;
    return opened.revisions;
}

/** 核对读回来的修订；全部通过返回空列表，否则是前几处不对的地方。 */
export function verifyConverted(converted: Converted, revisions: readonly Revision[], chapterText: (chapter: string) => string | undefined): string[] {
    const problems: string[] = [];
    const expected = converted.segments.flatMap((segment) => segment.revisions);
    if (revisions.length !== expected.length) problems.push(`修订有 ${String(revisions.length)} 条，应当是 ${String(expected.length)} 条`);
    const world = World.replay(revisions, {order: converted.order, ...REGISTRIES, reductions: () => undefined, chapterText, digest});
    const {data} = world;
    const tables = {entry: data.entries, record: data.records, change: data.changes, check: data.checks, decision: data.decisions, suggestion: data.suggestions} as const;
    for (const kind of NEW_KINDS) {
        const [got, want] = [tables[kind] as ReadonlyMap<string, unknown>, converted.state[kind] as ReadonlyMap<string, unknown>];
        if (got.size !== want.size) problems.push(`${kind} 有 ${String(got.size)} 个，应当是 ${String(want.size)} 个`);
        for (const [id, value] of want) {
            if (!sameJson(got.get(id), value)) problems.push(`${kind} ${id} 读回来不一样`);
            const shape = schemaProblems(OBJECT_SCHEMAS[kind], value);
            if (shape !== null) problems.push(`${kind} ${id} 的形状不对：${shape[0]!.path} ${shape[0]!.message}`);
        }
    }

    const tellings = new Set<string>();
    // 只查读取位置的讲述：它们都是这次补的，旧日志里没有。
    for (const change of data.changes.values()) for (const telling of change.told) if (telling.edge !== undefined) {
        if (tellings.has(telling.id)) problems.push(`讲述 ${telling.id} 补了两遍`);
        tellings.add(telling.id);
    }

    const keys = new Map<string, string>();
    const exists = (id: string | undefined, where: string) => {
        if (id !== undefined && !data.changes.has(id)) problems.push(`${where} 指着不存在的剧情变更 ${id}`);
    };
    // 旧日志里本来就指着不存在的拍（旧版不查已撤销的变更的引用）照原样留着，报告列出；只有转换弄丢的才算错。
    const kept = (id: string | undefined, where: string) => {
        if (id !== undefined && converted.layout.final.change.has(id)) exists(id, where);
    };
    for (const change of data.changes.values()) {
        if (change.at !== undefined) {
            if (!isValidKey(change.at)) problems.push(`${change.id} 的先后键不合法`);
            if (keys.has(change.at)) problems.push(`${change.id} 与 ${keys.get(change.at)!} 的先后键相同`);
            keys.set(change.at, change.id);
        }
        const orders = change.told.filter((telling) => telling.edge !== undefined || telling.source === "chapter" || telling.source === "outline");
        if (orders.some((telling) => telling.chapter !== undefined && telling.order === undefined)) problems.push(`${change.id} 有讲述没有章里第几`);
        for (const cause of change.causedBy ?? []) kept(cause.change, `${change.id} 的前因`);
        for (const statement of change.when ?? []) if (statement.kind === "after" || statement.kind === "before") kept(statement.of, `${change.id} 的时间说法`);
        if (change.fork !== undefined) for (const id of [change.fork.cut, change.fork.trigger, change.fork.endAt]) kept(id, `分叉 ${change.id}`);
    }
    for (const check of data.checks.values()) {
        if (check.place.kind !== "initial") exists(check.place.change, `核对点 ${check.id}`);
        kept(check.anchor?.change, `核对点 ${check.id} 的挂靠`);
    }
    for (const entry of data.entries.values()) if (entry.appears !== undefined && entry.appears.kind !== "initial") exists(entry.appears.change, `条目 ${entry.id} 的出场`);
    if (hasCycle(world)) problems.push("因果网里有环");
    return problems.slice(0, 20);
}

/** 同时组缩成一点以后有没有环（Kahn 去点）：有环的世界之后一条剧情变更都写不进去。 */
function hasCycle(world: World): boolean {
    const {changes} = world.data;
    const groups = timeGroups(changes);
    const nodeOf = (id: string): string => groups.groupOf(id) ?? id;
    const waiting = new Map<string, number>();
    const effects = new Map<string, string[]>();
    for (const id of changes.keys()) waiting.set(nodeOf(id), 0);
    for (const change of changes.values()) for (const {change: cause} of change.causedBy ?? []) {
        if (!changes.has(cause)) continue;
        waiting.set(nodeOf(change.id), waiting.get(nodeOf(change.id))! + 1);
        effects.set(nodeOf(cause), [...(effects.get(nodeOf(cause)) ?? []), nodeOf(change.id)]);
    }
    const ready = [...waiting].flatMap(([node, count]) => (count === 0 ? [node] : []));
    let left = waiting.size;
    while (ready.length > 0) {
        left -= 1;
        for (const effect of effects.get(ready.pop()!) ?? []) {
            const count = waiting.get(effect)! - 1;
            waiting.set(effect, count);
            if (count === 0) ready.push(effect);
        }
    }
    return left > 0;
}
