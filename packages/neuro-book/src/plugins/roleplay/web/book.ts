/**
 * 把确认过的整理写进当前作品（docs/specs/roleplay/trial.md 输出 14、15）：由窗口以作者身份写。先建章、再写正文；设定是一次修订。
 * 两件互不牵连：一件失败另一件照做，各自说明结果。
 */

import type {PluginRemoteAccess} from "@notnotype/nb-runtime/plugins";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {FilesService} from "nbook/plugins/files/shared/contracts";
import {plotBeatsContract} from "nbook/plugins/plot/shared/contracts";

import {entryBlocks, safeText} from "./draft";
import type {HarvestPlan} from "./draft";

export type ChapterOutcome = {readonly ok: true} | {readonly ok: false; readonly code: string} | {readonly ok: false; readonly code: string; readonly file: string};
export interface BookOutcome {
    readonly chapter: ChapterOutcome | null;
    readonly lore: {readonly ok: boolean; readonly code: string} | null;
}
export interface Book {
    readonly project: string;
    readonly title: string;
    write(plan: HarvestPlan, requestId: string): Promise<BookOutcome>;
}

export interface BookPorts {
    readonly remote: PluginRemoteAccess;
    readonly files: FilesService;
    readonly canon: CanonReads;
}

/** 剧情的失败码包在 `plot` 里，取里面那一个。 */
const codeOf = (failure: {readonly code: string; readonly detail?: unknown}): string => {
    const inner = (failure.detail as {readonly code?: unknown} | undefined)?.code;
    return failure.code === "plot" && typeof inner === "string" ? inner : failure.code;
};

export function createBook(project: {readonly id: string; readonly title: string}, ports: BookPorts): Book {
    const chapter = async (title: string, text: string): Promise<ChapterOutcome> => {
        const created = await ports.remote.use(plotBeatsContract).createChapter({title});
        if (!created.ok) return {ok: false, code: codeOf(created)};
        const redo = created.value.fileRedo;
        const file = redo === undefined ? null : "filename" in redo ? redo.filename : redo.to;
        if (file === null) return {ok: false, code: "unknown", file: title};
        const address = `project://manuscripts.binder/${file}`;
        const blank = await ports.files.read(address);
        if (!blank.ok) return {ok: false, code: blank.code, file};
        const saved = await ports.files.write(address, `${safeText(text).trimEnd()}\n`, blank.value.baseline);
        return saved.ok ? {ok: true} : {ok: false, code: saved.code, file};
    };
    return {
        project: project.id,
        title: project.title,
        write: async (plan, requestId) => {
            const outcome: {chapter: ChapterOutcome | null; lore: BookOutcome["lore"]} = {chapter: null, lore: null};
            if (plan.chapter !== null) outcome.chapter = await chapter(plan.chapter.title, plan.chapter.text);
            if (plan.entries.length > 0) {
                const result = await ports.canon.write("editEntries", {input: {
                    requestId,
                    by: {kind: "author"},
                    what: "edit",
                    title: plan.entries.map((entry) => entry.name).join("、").slice(0, 200),
                    ops: plan.entries.map((entry, index) => ({op: "create" as const, id: `tmp:${index + 1}`, entry: {name: entry.name.trim(), kind: entry.kind, text: entryBlocks(entry.text)}})),
                }});
                outcome.lore = result.ok ? {ok: true, code: ""} : {ok: false, code: result.failure.code};
            }
            return outcome;
        },
    };
}
