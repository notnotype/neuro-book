/**
 * 初始化段 `nbook.canon.entries`（docs/specs/runtime/projects.md 输出 36）：把调用方给的一组条目写进刚建好的作品，例如“一起开书”里
 * 作者留下的规矩、地点与人物。与 `nbook.canon.world` 同一套做法：建书期间作品还没登记，直接用 `createWorldHost` 打开世界，用完停掉。
 *
 * 段的选项只收文字与开关，所以条目整份写成 JSON 放在 `entries` 里，在这里按 schema 校验；写错就抛错，整个作品目录由新建流程删掉。
 * `replaces` 是给题材底稿留的：底稿里那条占位的“主角”改成真正的人物，作者不会在新书里看到两个主角。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {EntryEdits} from "@notnotype/nb-canon";

import type {SectionContext} from "nbook/plugins/projects/shared/contracts";

import {BUILTIN_COMPONENTS, REL_COMPONENT} from "../shared/components";
import {createWorldHost} from "./world-host";

export const ENTRIES_SECTION_ID = "nbook.canon.entries";

/** 一次开书写的条目：比人手能攒出来的多得多，又不至于让一次建书变成批量导入。 */
const MAX_ENTRIES = 40;

const Line = Type.String({minLength: 1, maxLength: 120, pattern: "\\S"});
const Long = Type.String({maxLength: 4000});

const EntriesSchema = Type.Object({
    /** 这次修订的标题，出现在作品的改动记录里。 */
    title: Line,
    entries: Type.Array(Type.Object({
        name: Line,
        kind: Line,
        summary: Type.Optional(Long),
        components: Type.Optional(Type.Array(Type.Object({type: Line, fields: Type.Record(Type.String(), Type.String({maxLength: 4000}))}, {additionalProperties: false}), {maxItems: 8})),
        text: Type.Optional(Type.Array(Long, {maxItems: 12})),
        /** 题材底稿里同种类、叫这个名字的占位条目：有就改它，没有就新建。 */
        replaces: Type.Optional(Line),
    }, {additionalProperties: false}), {minItems: 1, maxItems: MAX_ENTRIES}),
    /** 人物之间的关系：`from`、`to` 是 `entries` 里的序号。 */
    relations: Type.Optional(Type.Array(Type.Object({from: Type.Integer({minimum: 0}), to: Type.Integer({minimum: 0}), label: Line}, {additionalProperties: false}), {maxItems: 40})),
}, {additionalProperties: false});

export type SectionEntries = Static<typeof EntriesSchema>;

function parse(value: string | boolean | undefined): SectionEntries {
    if (typeof value !== "string") throw new Error("条目段缺少选项 entries");
    let input: unknown;
    try {
        input = JSON.parse(value);
    } catch (error) {
        throw new Error("条目段的 entries 不是合法的 JSON", {cause: error});
    }
    if (!Value.Check(EntriesSchema, input)) {
        const first = Value.Errors(EntriesSchema, input)[0];
        throw new Error(`条目段的 entries 不合规：${first === undefined ? "" : `${first.instancePath} ${first.message}`}`);
    }
    const outside = (input.relations ?? []).find((relation) => relation.from >= input.entries.length || relation.to >= input.entries.length || relation.from === relation.to);
    if (outside !== undefined) throw new Error("条目段的 relations 指向不存在的条目");
    return input;
}

type Op = EntryEdits["ops"][number];

export async function writeEntries(context: SectionContext): Promise<void> {
    const input = parse(context.options.entries);
    context.signal?.throwIfAborted();
    const problems: string[] = [];
    const host = createWorldHost(context.root, (record) => {
        if (record.level === "error") problems.push(`${record.event}: ${record.message}`);
    });
    try {
        host.setComponents(BUILTIN_COMPONENTS);
        const service = await host.ready();
        if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
        const page = service.tree(null, undefined, 500);
        if (page === "cursor-stale") throw new Error("条目树的游标过期");
        const ids: string[] = [];
        const ops = input.entries.flatMap((entry, index): Op[] => {
            const {replaces, ...created} = entry;
            const placeholder = replaces === undefined ? undefined : page.items.find((item) => item.name === replaces && item.type === entry.kind && !ids.includes(item.id));
            if (placeholder === undefined) {
                const id = `tmp:${String(index + 1)}`;
                ids.push(id);
                return [{op: "create", id, entry: created}];
            }
            ids.push(placeholder.id);
            return [
                {op: "set", at: {entry: placeholder.id, path: "entry.name"}, value: entry.name},
                ...(entry.summary === undefined ? [] : [{op: "set" as const, at: {entry: placeholder.id, path: "entry.summary"}, value: entry.summary}]),
                ...(entry.components ?? []).map(({type, fields}) => ({op: "component" as const, entry: placeholder.id, type, action: "add" as const, fields})),
                ...(entry.text ?? []).map((source) => ({op: "addBlock" as const, entry: placeholder.id, source})),
            ];
        });
        const written = await service.editEntries({baseVersion: page.version, requestId: "opening-entries", by: {kind: "system"}, what: "creative", title: input.title, ops});
        if (!written.ok) throw new Error(`条目写入失败：${JSON.stringify(written.failure)}`);

        // 关系按对象条目的 id 记，新条目写完才有 id，所以分第二次写；同一个人的关系并成一次加模块。
        const actual = (index: number): string => written.ids[ids[index]!] ?? ids[index]!;
        const related = new Map<number, Array<{id: string; 关系: string}>>();
        for (const {from, to, label} of input.relations ?? []) {
            const rows = related.get(from) ?? [];
            if (!rows.some((row) => row.id === actual(to))) rows.push({id: actual(to), 关系: label});
            related.set(from, rows);
        }
        if (related.size > 0) {
            const linked = await service.editEntries({
                baseVersion: written.revision.version, requestId: "opening-relations", by: {kind: "system"}, what: "creative", title: input.title,
                ops: [...related].map(([from, rows]) => ({op: "component", entry: actual(from), type: REL_COMPONENT, action: "add", fields: {关系: rows}})),
            });
            if (!linked.ok) throw new Error(`关系写入失败：${JSON.stringify(linked.failure)}`);
        }
        await service.idle();
        if (problems.length > 0) throw new Error(`世界报了错：${problems.join("；")}`);
    } finally {
        await host.stop();
    }
}
