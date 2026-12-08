/**
 * 重启标记（docs/specs/runtime/server-host.md）：说好的重启里，旧服务端把自己的 `runId` 交给新服务端，新服务端据此在浏览器
 * 引导里给出 `restartedFrom`，窗口认出“这是说好的重启”而自动重新加载（docs/specs/runtime/browser-host.md）。
 *
 * 文件是 `<状态根>/run/restart.json`，只是一次性的交接，不进状态迁移：`run/` 目录由写的一方建。写标记失败不阻止重启，
 * 只是新进程拿不到它，窗口退回手动刷新，所以写失败交回原因由调用方记诊断。读与删都在新服务端认领成功之后：认领不到的进程
 * 不碰它，免得删掉运行中实例还没读走的标记。读完即删，是不是说好的重启另由 `--restarted` 决定，不按时间判断，标记里的
 * `writtenAt` 只给诊断看。
 */

import {mkdir, readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import {describe as describeError, replaceLocked} from "@notnotype/nb-file-lock";
import {Type} from "typebox";
import {Value} from "typebox/value";

const MarkerSchema = Type.Object({runId: Type.String({minLength: 1}), writtenAt: Type.String({minLength: 1})});

export const RESTART_MARKER_DIRECTORY = "run";
export const RESTART_MARKER_FILE = "restart.json";

export function restartMarkerPath(stateRoot: string): string {
    return join(stateRoot, RESTART_MARKER_DIRECTORY, RESTART_MARKER_FILE);
}

export type MarkerWrite = {readonly ok: true} | {readonly ok: false; readonly detail: string};

/** 写标记（加锁替换，旧标记覆盖）。不抛错。`report` 收次要错误（锁的收尾）。 */
export async function writeRestartMarker(stateRoot: string, runId: string, now: Date, report: (event: string, error: unknown) => void): Promise<MarkerWrite> {
    const directory = join(stateRoot, RESTART_MARKER_DIRECTORY);
    try {
        await mkdir(directory, {recursive: true});
        const text = `${JSON.stringify({runId, writtenAt: now.toISOString()})}\n`;
        const replaced = await replaceLocked(restartMarkerPath(stateRoot), {lockPath: join(directory, "restart.lock"), decide: () => ({write: text}), report});
        return replaced.ok ? {ok: true} : {ok: false, detail: replaced.detail};
    } catch (error) {
        return {ok: false, detail: describeError(error)};
    }
}

export interface TakenMarker {
    /** 上一个服务端的 `runId`；没有标记、标记读不了或不合形状时为 null。 */
    readonly runId: string | null;
    /** 读或删时遇到的问题（标记不存在不算）；给诊断。 */
    readonly problem: string | null;
}

/** 读标记并删掉它。不抛错：读不了的标记也删，免得留下来误导下一次启动。 */
export async function takeRestartMarker(stateRoot: string): Promise<TakenMarker> {
    const file = restartMarkerPath(stateRoot);
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        return {runId: null, problem: isMissing(error) ? null : `读重启标记失败：${describeError(error)}`};
    }
    let problem: string | null = null;
    try {
        await rm(file, {force: true});
    } catch (error) {
        problem = `删除重启标记失败：${describeError(error)}`;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return {runId: null, problem: problem ?? "重启标记不是 JSON"};
    }
    if (!Value.Check(MarkerSchema, parsed)) return {runId: null, problem: problem ?? "重启标记不合形状"};
    return {runId: parsed.runId, problem};
}

/** 没有标记：文件不在，或 `run` 不是目录（写的一方建不出它，标记自然不存在）。 */
function isMissing(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR");
}
