/**
 * 列出改动与撤回（docs/specs/workspace/history.md 输出 4–11、13）。
 *
 * 撤回分两段：预检读出每个文件现在的内容、算出撤回后的样子，有一个撤不了就一个字都不写；通过后自成一组，逐个文件经写入
 * 接口提交（带还原标记，期望是预检读到的基线）。提交时遇到冲突（预检之后又被改了）这个文件重读重算，至多 3 次。
 *
 * 撤回从不持有账本的写队列去等写入接口：写入接口在提交的锁里调记账者，记账者要用这个队列。
 */

import type {ChangeEntry as LedgerEntry, OperationLogEntry, RevertStep, WorkspaceHistory} from "@notnotype/nb-history";
import {operationPath} from "@notnotype/nb-history";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import type {ChangeEntry, ChangeGroup, ChangeSelector, ChangeSource, Changes, FileRevertResult, RevertResult} from "../shared/contracts";

const COMMIT_ATTEMPTS = 3;
/** 找最近一次 AI 改动时往回看多少条：再早的不是作者此刻想撤的那一次。 */
const TIMELINE_LIMIT = 200;
/** Files 合同里分组标题的上限（`GroupSchema` 的 `title`）。 */
const GROUP_TITLE_MAX = 200;

const address = (path: string): string => `project://${path}`;

/** 账本的操作者 → 合同里的来源。 */
function sourceOf(entry: OperationLogEntry): ChangeSource {
    const actor = entry.actor;
    switch (actor.kind) {
        case "user":
            return actor.restore === true ? {kind: "user", restore: true} : {kind: "user"};
        case "agent":
            return actor.entryId === undefined ? {kind: "agent", session: actor.sessionId} : {kind: "agent", session: actor.sessionId, entry: actor.entryId};
        case "system":
            return {kind: "system", plugin: actor.source};
        case "external":
            return {kind: "external"};
    }
}

function opOf(entry: OperationLogEntry): ChangeEntry["op"] {
    switch (entry.operation.type) {
        case "file.create":
            return "created";
        case "file.edit":
            return "edited";
        case "file.delete":
            return "deleted";
        default:
            return "other";
    }
}

/** 条目按组归拢（组内按先后），组按第一条的先后排；不在组里的条目各成一组。 */
export function groupChanges(entries: ReadonlyArray<LedgerEntry>): ChangeGroup[] {
    const groups: ChangeGroup[] = [];
    const byId = new Map<string, ChangeGroup & {entries: ChangeEntry[]}>();
    for (const entry of entries) {
        const item: ChangeEntry = {id: entry.id, path: operationPath(entry.operation), op: opOf(entry), reverted: entry.reverted};
        const id = entry.group?.id ?? null;
        const known = id === null ? undefined : byId.get(id);
        if (known !== undefined) {
            known.entries.push(item);
            continue;
        }
        const group = {id, title: entry.group?.title ?? "", source: sourceOf(entry), at: entry.occurredAt, reverted: false, entries: [item]};
        if (id !== null) byId.set(id, group);
        groups.push(group);
    }
    return groups.map((group) => ({...group, reverted: group.entries.every((entry) => entry.reverted)}));
}

export type RevertFailure = {readonly ok: false; readonly code: "not-found"; readonly ids: number[]};

/** 一个项目实例里的撤回：逐个执行（输出 13）。 */
export class Reverter {
    readonly #history: WorkspaceHistory;
    readonly #files: WorkspaceFiles;
    #queue: Promise<unknown> = Promise.resolve();

    constructor(history: WorkspaceHistory, files: WorkspaceFiles) {
        this.#history = history;
        this.#files = files;
    }

    async changes(selector: ChangeSelector): Promise<Changes> {
        const entries = await this.#history.changes("groups" in selector ? {groupIds: selector.groups} : {sessionId: selector.session, ...(selector.entries === undefined ? {} : {entryIds: selector.entries})});
        return {available: true, groups: groupChanges(entries)};
    }

    /** 这份文件最近一次还没撤回的 AI 改动（不含新建的那一次）；工具的写入都在组里，不在组里的不算。 */
    async latest(path: string): Promise<Changes> {
        const timeline = await this.#history.timeline(path, {followRenames: true, limit: TIMELINE_LIMIT});
        const own = new Set<number>();
        const candidates: string[] = [];
        for (const {entry} of timeline.toReversed()) {
            if (entry.actor.kind !== "agent" || entry.operation.type !== "file.edit" || entry.group === undefined || entry.group === null) continue;
            own.add(entry.id);
            if (!candidates.includes(entry.group.id)) candidates.push(entry.group.id);
        }
        if (candidates.length === 0) return {available: true, groups: []};
        const groups = groupChanges(await this.#history.changes({groupIds: candidates}));
        for (const id of candidates) {
            const group = groups.find((item) => item.id === id);
            if (group?.entries.some((entry) => own.has(entry.id) && !entry.reverted) === true) return {available: true, groups: [group]};
        }
        return {available: true, groups: []};
    }

    /** 撤回这些条目；排在前一个撤回之后。交回的 Promise 在这次撤回（含提交）结束时完成，宿主停止时等它。 */
    revert(ids: ReadonlyArray<number>): Promise<{readonly ok: true; readonly value: RevertResult} | RevertFailure> {
        const run = this.#queue.then(() => this.#revert(ids));
        this.#queue = run.catch(() => undefined);
        return run;
    }

    /** 等排着的撤回都结束（停止时用）。 */
    async drain(): Promise<void> {
        await this.#queue;
    }

    async #revert(ids: ReadonlyArray<number>): Promise<{readonly ok: true; readonly value: RevertResult} | RevertFailure> {
        const unique = [...new Set(ids)];
        const found = await this.#history.entriesById(unique);
        if (found.length !== unique.length) {
            const known = new Set(found.map((entry) => entry.id));
            return {ok: false, code: "not-found", ids: unique.filter((id) => !known.has(id))};
        }
        const live = found.filter((entry) => !entry.reverted);
        if (live.length === 0) return {ok: true, value: {status: "nothing", files: []}};

        // 预检：读出每个文件现在的内容，算撤回后的样子；有一个撤不了就一个都不写。
        const paths = [...new Set(live.map((entry) => operationPath(entry.operation)))];
        const blocked: FileRevertResult[] = [];
        const current = new Map<string, Uint8Array | null>();
        for (const path of paths) {
            const read = await this.#read(path);
            if (read.ok) current.set(path, read.bytes);
            else blocked.push({path, result: "failed", code: read.code});
        }
        if (blocked.length > 0) return {ok: true, value: {status: "blocked", files: blocked}};
        const steps = await this.#history.planRevert(live, current);
        for (const step of steps) {
            if (step.kind === "conflict" || step.kind === "missing" || step.kind === "unavailable") blocked.push({path: step.path, result: step.kind});
        }
        if (blocked.length > 0) return {ok: true, value: {status: "blocked", files: blocked}};

        const titles = [...new Set(live.map((entry) => entry.group?.title).filter((title): title is string => title !== undefined && title !== ""))];
        const joined = titles.length === 0 ? "撤回" : `撤回：${titles.join("、")}`;
        // 分组标题有上限（Files 合同 200 字）：超了整批变更事件过不了出站校验，开着的文档收不到这次撤回。
        const title = joined.length <= GROUP_TITLE_MAX ? joined : `${joined.slice(0, GROUP_TITLE_MAX - 1)}…`;
        return this.#files.group({title}, async (files, group) => {
            const results: FileRevertResult[] = [];
            const reverted: number[] = [];
            for (const first of steps) {
                const onPath = live.filter((entry) => operationPath(entry.operation) === first.path);
                const result = await this.#commit(files, first, onPath);
                results.push(result);
                if (result.result === "reverted" || result.result === "deleted" || result.result === "unchanged") reverted.push(...onPath.map((entry) => entry.id));
            }
            // 只登记真撤掉了的文件上的条目：没写成的仍算没撤回，下次还能撤。
            await this.#history.linkRevert(group.id, reverted);
            const done = results.every((item) => item.result === "reverted" || item.result === "deleted" || item.result === "unchanged");
            return {ok: true as const, value: {status: done ? "reverted" : "partial", group: group.id, files: results}};
        });
    }

    /** 提交一个文件；预检之后又被改了就重读重算，至多 3 次。 */
    async #commit(files: WorkspaceFiles, first: RevertStep, onPath: ReadonlyArray<OperationLogEntry>): Promise<FileRevertResult> {
        const {path} = first;
        let step = first;
        for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt += 1) {
            if (attempt > 0) {
                const read = await this.#read(path);
                if (!read.ok) return {path, result: "failed", code: read.code};
                step = (await this.#history.planRevert(onPath, new Map([[path, read.bytes]])))[0]!;
            }
            switch (step.kind) {
                case "unchanged":
                    return {path, result: "unchanged"};
                case "conflict":
                case "missing":
                case "unavailable":
                    return {path, result: step.kind};
                case "restore": {
                    const written = await files.write(address(path), step.bytes, {expect: step.current === null ? "absent" : {hash: step.current}, createParents: true, as: {restore: true}});
                    if (written.ok) return {path, result: "reverted"};
                    if (written.code !== "conflict") return {path, result: "failed", code: written.code};
                    continue;
                }
                case "delete": {
                    const deleted = await this.#delete(files, path, step.current);
                    if (deleted === "changed") continue;
                    return deleted === "deleted" ? {path, result: "deleted"} : {path, result: "failed", code: deleted.code};
                }
            }
        }
        return {path, result: "conflict"};
    }

    /**
     * 撤回一次新建：先取目录项身份，再核对内容仍是算计划时的那一版，带着身份删除。经写入接口的写入都换目录项，核对之后再
     * 被它改了删除会失败；外部工具就地改写不换目录项，这个窗口挡不住（Spec 的已知限制）。
     */
    async #delete(files: WorkspaceFiles, path: string, expected: string): Promise<"deleted" | "changed" | {readonly code: string}> {
        const identified = await files.identify([address(path)]);
        if (!identified.ok) return {code: identified.code};
        const item = identified.value.items[0];
        if (item === undefined || !("token" in item)) return "changed";
        const read = await files.read(address(path));
        if (!read.ok) return read.code === "not-found" ? "changed" : {code: read.code};
        if (read.value.baseline.hash !== expected) return "changed";
        const deleted = await files.delete([{address: address(path), expected: item.token}], {as: {restore: true}});
        if (!deleted.ok) return {code: deleted.code};
        const outcome = deleted.value.items[0];
        if (outcome?.status === "done") return "deleted";
        if (outcome?.status === "failed" && outcome.code === "source-changed") return "changed";
        return {code: outcome?.status === "failed" ? outcome.code : "failed"};
    }

    async #read(path: string): Promise<{readonly ok: true; readonly bytes: Uint8Array | null} | {readonly ok: false; readonly code: string}> {
        const read = await this.#files.read(address(path));
        if (read.ok) return {ok: true, bytes: read.value.bytes};
        return read.code === "not-found" ? {ok: true, bytes: null} : {ok: false, code: read.code};
    }
}
