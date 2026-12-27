/**
 * 列出改动与撤回（docs/specs/workspace/history.md 输出 4–11、13）。
 *
 * 撤回分两段：预检读出每个文件现在的内容、算出撤回后的样子，有一个撤不了就一个字都不写；通过后自成一组，逐个文件经写入
 * 接口提交（带还原标记，期望是预检读到的基线）。提交时遇到冲突（预检之后又被改了）这个文件重读重算，至多 3 次。
 *
 * 撤回从不持有账本的写队列去等写入接口：写入接口在提交的锁里调记账者，记账者要用这个队列。
 */

import type {ChangeEntry as LedgerEntry, OperationLogEntry, RevertStep, WorkspaceHistory} from "@notnotype/nb-history";
import {afterStateHash, beforeStateHash, operationPath} from "@notnotype/nb-history";
import {countWords} from "@notnotype/nb-markdown-core";
import type {DialectTable} from "@notnotype/nb-markdown-core";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {MAX_VERSIONS} from "../shared/contracts";
import type {ChangeEntry, ChangeGroup, ChangeSelector, ChangeSource, Changes, FileRevertResult, FileVersion, FileVersions, RevertInput, RevertResult, VersionRef} from "../shared/contracts";

const COMMIT_ATTEMPTS = 3;
/** 找最近一次 AI 改动时往回看多少条：再早的不是作者此刻想撤的那一次。 */
const TIMELINE_LIMIT = 200;
/** 列版本时往回看多少条改动：连着的保存合并后才是列出来的版本。 */
const VERSION_ENTRIES = 2000;
/** 作者连着保存、间隔不超过这么久的合成一个版本（留最后那次）：自动保存几秒一次，逐次列出来找不到东西。 */
const SAVE_RUN_MS = 10 * 60_000;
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

type VersionText = {readonly ok: true; readonly text: string} | {readonly ok: false; readonly code: "not-found" | "content-missing"};
type RestoreResult = {readonly ok: true; readonly status: "restored" | "unchanged"} | {readonly ok: false; readonly code: "not-found" | "content-missing"} | {readonly ok: false; readonly code: "conflict"} | {readonly ok: false; readonly code: "failed"; readonly reason: string};

const plainSave = (source: ChangeSource): boolean => source.kind === "user" && source.restore !== true;
const isRevertibleAiActor = (actor: OperationLogEntry["actor"]): boolean =>
    actor.kind === "agent" || (actor.kind === "system" && actor.source === "nbook.writing");

/** 版本按文本列出与对照：不是 UTF-8 的（图片）当没有。BOM 留着，恢复要逐字节相同。 */
function textOf(bytes: Uint8Array | null): string | null {
    if (bytes === null) return null;
    try {
        return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes);
    } catch {
        return null;
    }
}

export type RevertFailure =
    | {readonly ok: false; readonly code: "not-found"; readonly ids: number[]}
    | {readonly ok: false; readonly code: "bad-selector"; readonly detail: string};

function isEntryIdList(target: ReadonlyArray<number> | RevertInput): target is ReadonlyArray<number> {
    return Array.isArray(target);
}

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

    /** 这份文件最近一次还没撤回的 AI 改动（含 Agent 会话与写作管线分组落盘，不含新建的那一次）；工具的写入都在组里，不在组里的不算。 */
    async latest(path: string): Promise<Changes> {
        const timeline = await this.#history.timeline(path, {followRenames: true, limit: TIMELINE_LIMIT});
        const own = new Set<number>();
        const candidates: string[] = [];
        for (const {entry} of timeline.toReversed()) {
            if (!isRevertibleAiActor(entry.actor) || entry.operation.type !== "file.edit" || entry.group === undefined || entry.group === null) continue;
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

    /**
     * 这份文件的版本，新的在前。改名之前的也在（时间线跟着改名走）。内容没存的、删除之后的、与上一版内容相同的不列。
     * 磁盘上现在的正文与几版都相同时（恢复回早先的一版），只有最新的那一版算“现在”。
     */
    async versions(path: string, dialects: DialectTable): Promise<FileVersions> {
        const timeline = await this.#history.timeline(path, {followRenames: true, limit: VERSION_ENTRIES});
        const read = await this.#files.read(address(path));
        const now = read.ok ? read.value.baseline.hash : null;
        const kept: Array<{ref: VersionRef; hash: string; at: string; source: ChangeSource}> = [];
        const first = timeline[0];
        const original = first === undefined ? null : beforeStateHash(first.entry.operation);
        if (first !== undefined && original !== null && first.bodyAvailable.before) {
            kept.push({ref: {entry: first.entry.id, side: "before"}, hash: original, at: first.entry.occurredAt, source: {kind: "external"}});
        }
        for (const {entry, bodyAvailable} of timeline) {
            const hash = afterStateHash(entry.operation);
            const previous = kept.at(-1);
            if (hash === null || !bodyAvailable.after || previous?.hash === hash) continue;
            const source = sourceOf(entry);
            const version = {ref: {entry: entry.id, side: "after" as const}, hash, at: entry.occurredAt, source};
            if (previous !== undefined && previous.ref.side === "after" && plainSave(previous.source) && plainSave(source) && Date.parse(entry.occurredAt) - Date.parse(previous.at) <= SAVE_RUN_MS) kept[kept.length - 1] = version;
            else kept.push(version);
        }
        const versions: FileVersion[] = [];
        for (const item of kept.toReversed()) {
            if (versions.length === MAX_VERSIONS) break;
            const text = textOf(await this.#history.snapshotBody(item.hash));
            if (text !== null) versions.push({ref: item.ref, at: item.at, source: item.source, words: countWords(text, dialects), current: item.hash === now && !versions.some((version) => version.current)});
        }
        return {available: true, versions};
    }

    /** 一个版本的全文。条目不是这份文件（含改名之前）的时为 `not-found`：路径与条目都来自窗口，不能拿一份文件的条目读另一份。 */
    async version(path: string, ref: VersionRef): Promise<VersionText> {
        const timeline = await this.#history.timeline(path, {followRenames: true});
        const found = timeline.find((item) => item.entry.id === ref.entry);
        if (found === undefined) return {ok: false, code: "not-found"};
        const hash = ref.side === "after" ? afterStateHash(found.entry.operation) : beforeStateHash(found.entry.operation);
        const text = hash === null ? null : textOf(await this.#history.snapshotBody(hash));
        return text === null ? {ok: false, code: "content-missing"} : {ok: true, text};
    }

    /** 磁盘上现在的正文，对照时的另一侧。 */
    async current(path: string): Promise<VersionText> {
        const read = await this.#files.read(address(path));
        if (!read.ok) return {ok: false, code: read.code === "not-found" ? "not-found" : "content-missing"};
        const text = textOf(read.value.bytes);
        return text === null ? {ok: false, code: "content-missing"} : {ok: true, text};
    }

    /** 把文件改回一个版本；与撤回排在同一条队里（输出 13）。 */
    restore(path: string, ref: VersionRef): Promise<RestoreResult> {
        const run = this.#queue.then(() => this.#restore(path, ref));
        this.#queue = run.catch(() => undefined);
        return run;
    }

    async #restore(path: string, ref: VersionRef): Promise<RestoreResult> {
        const wanted = await this.version(path, ref);
        if (!wanted.ok) return wanted;
        // 恢复是作者看过对照后明确要的整份替换，不做合并；提交时撞上别处的写入就重读一遍再写，被替下的那一版已经记在账上。
        for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt += 1) {
            const read = await this.#files.read(address(path));
            if (!read.ok && read.code !== "not-found") return {ok: false, code: "failed", reason: read.code};
            if (read.ok && textOf(read.value.bytes) === wanted.text) return {ok: true, status: "unchanged"};
            const written = await this.#files.write(address(path), wanted.text, {expect: read.ok ? read.value.baseline : "absent", createParents: true, as: {restore: true}});
            if (written.ok) return {ok: true, status: "restored"};
            if (written.code !== "conflict") return {ok: false, code: "failed", reason: written.code};
        }
        return {ok: false, code: "conflict"};
    }

    /** 撤回这些条目或分组；排在前一个撤回之后。交回的 Promise 在这次撤回（含提交）结束时完成，宿主停止时等它。 */
    revert(target: ReadonlyArray<number> | RevertInput): Promise<{readonly ok: true; readonly value: RevertResult} | RevertFailure> {
        const run = this.#queue.then(() => this.#revert(target));
        this.#queue = run.catch(() => undefined);
        return run;
    }

    /** 等排着的撤回都结束（停止时用）。 */
    async drain(): Promise<void> {
        await this.#queue;
    }

    async #revert(target: ReadonlyArray<number> | RevertInput): Promise<{readonly ok: true; readonly value: RevertResult} | RevertFailure> {
        let found: ReadonlyArray<LedgerEntry>;
        let skipConflicts = false;
        if (isEntryIdList(target)) {
            const unique = [...new Set(target)];
            found = await this.#history.entriesById(unique);
            if (found.length !== unique.length) {
                const known = new Set(found.map((entry) => entry.id));
                return {ok: false, code: "not-found", ids: unique.filter((id) => !known.has(id))};
            }
        } else if ((target.entries !== undefined) === (target.groups !== undefined)) {
            return {ok: false, code: "bad-selector", detail: "revert expects exactly one of entries or groups"};
        } else if (target.groups !== undefined) {
            skipConflicts = target.skipConflicts === true;
            found = await this.#history.changes({groupIds: [...new Set(target.groups)]});
        } else {
            skipConflicts = target.skipConflicts === true;
            const unique = [...new Set(target.entries!)];
            found = await this.#history.entriesById(unique);
            if (found.length !== unique.length) {
                const known = new Set(found.map((entry) => entry.id));
                return {ok: false, code: "not-found", ids: unique.filter((id) => !known.has(id))};
            }
        }
        const live = found.filter((entry) => !entry.reverted);
        if (live.length === 0) return {ok: true, value: {status: "nothing", files: []}};

        // 预检：读出每个文件现在的内容，算撤回后的样子；缺省有一个撤不了就一个都不写，开启 skipConflicts 时跳过受阻文件只撤其余项（输出 23）。
        const paths = [...new Set(live.map((entry) => operationPath(entry.operation)))];
        const failedReads = new Map<string, FileRevertResult>();
        const current = new Map<string, Uint8Array | null>();
        for (const path of paths) {
            const read = await this.#read(path);
            if (read.ok) current.set(path, read.bytes);
            else failedReads.set(path, {path, result: "failed", code: read.code});
        }
        if (!skipConflicts && failedReads.size > 0) return {ok: true, value: {status: "blocked", files: [...failedReads.values()]}};
        const readableLive = failedReads.size === 0 ? live : live.filter((entry) => !failedReads.has(operationPath(entry.operation)));
        const plannedSteps = readableLive.length === 0 ? [] : await this.#history.planRevert(readableLive, current);
        const blockedByPath = new Map<string, FileRevertResult>(failedReads);
        const executableSteps: RevertStep[] = [];
        for (const step of plannedSteps) {
            if (step.kind === "conflict" || step.kind === "missing" || step.kind === "unavailable") {
                blockedByPath.set(step.path, {path: step.path, result: step.kind});
            } else {
                executableSteps.push(step);
            }
        }
        if (!skipConflicts && blockedByPath.size > 0) return {ok: true, value: {status: "blocked", files: [...blockedByPath.values()]}};
        if (executableSteps.length === 0) {
            return {ok: true, value: {status: "blocked", files: paths.flatMap((path) => (blockedByPath.has(path) ? [blockedByPath.get(path)!] : []))}};
        }

        const executablePaths = new Set(executableSteps.map((step) => step.path));
        const titles = [...new Set(live.filter((entry) => executablePaths.has(operationPath(entry.operation))).map((entry) => entry.group?.title).filter((title): title is string => title !== undefined && title !== ""))];
        const joined = titles.length === 0 ? "撤回" : `撤回：${titles.join("、")}`;
        // 分组标题有上限（Files 合同 200 字）：超了整批变更事件过不了出站校验，开着的文档收不到这次撤回。
        const title = joined.length <= GROUP_TITLE_MAX ? joined : `${joined.slice(0, GROUP_TITLE_MAX - 1)}…`;
        return this.#files.group({title}, async (files, group) => {
            const committedByPath = new Map<string, FileRevertResult>();
            const reverted: number[] = [];
            for (const first of executableSteps) {
                const onPath = live.filter((entry) => operationPath(entry.operation) === first.path);
                const result = await this.#commit(files, first, onPath);
                committedByPath.set(first.path, result);
                if (result.result === "reverted" || result.result === "deleted" || result.result === "unchanged") reverted.push(...onPath.map((entry) => entry.id));
            }
            // 只登记真撤掉了的文件上的条目：没写成的仍算没撤回，下次还能撤。
            await this.#history.linkRevert(group.id, reverted);
            const results = paths.flatMap((path) => {
                const committed = committedByPath.get(path);
                if (committed !== undefined) return [committed];
                const skipped = blockedByPath.get(path);
                return skipped === undefined ? [] : [skipped];
            });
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
