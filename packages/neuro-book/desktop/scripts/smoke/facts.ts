/**
 * Windows 冒烟（`smoke-windows.ts`、`smoke-update.ts`）里不碰操作系统的判断：读壳的日志、比数据基线。单独成文件，
 * 在 Linux 上也能测（`facts.test.ts`）。
 */

/** `logs/desktop/shell.log` 的一行：`<ISO 时间> <事件> <细节>`（适配层 `desktop/src/bun/index.ts` 的 `log`）。 */
export type LogEntry = {readonly at: string; readonly event: string; readonly detail: string; readonly fields: Readonly<Record<string, string>>};

/** 读 shell.log 的全文，取第 `from` 行（从 0 数）之后的条目。记事实的诊断的细节是 `key=value` 用空格隔开，读进 `fields`。 */
export function logEntries(text: string, from = 0): LogEntry[] {
    const entries: LogEntry[] = [];
    for (const line of text.split(/\r?\n/u).slice(from)) {
        const match = /^(\d{4}-\d{2}-\d{2}T\S+) (\S+)(?: (.*))?$/u.exec(line);
        if (match === null) continue;
        const detail = match[3] ?? "";
        const fields: Record<string, string> = {};
        for (const pair of detail.split(" ")) {
            const index = pair.indexOf("=");
            if (index > 0) fields[pair.slice(0, index)] = pair.slice(index + 1);
        }
        entries.push({at: match[1]!, event: match[2]!, detail, fields});
    }
    return entries;
}

/** 行数，作下一段的起点（`logEntries(text, lineCount(before))` 取这之后新写的）。 */
export function lineCount(text: string): number {
    return text === "" ? 0 : text.split(/\r?\n/u).length - (text.endsWith("\n") ? 1 : 0);
}

/**
 * 一次启动之后服务端是不是有序以 0 停的（desktop-shell 的停止合同）：有 `desktop.server.ready`，之后有 `desktop.server.stopped`
 * 且 `forced=false exitCode=0`，中间没有 `desktop.server.exited`（意外退出不经停止路径、也不写异常标记）。就绪要带服务端的 PID；`pid` 给了时，
 * 就绪的必须是它（这次壳拉起的那个）。返回问题，空表示通过。
 */
export function orderlyStopProblems(entries: readonly LogEntry[], pid?: number): string[] {
    const ready = entries.filter((entry) => entry.event === "desktop.server.ready");
    const stopped = entries.filter((entry) => entry.event === "desktop.server.stopped");
    const problems: string[] = [];
    if (ready.length === 0) problems.push("这次启动之后没有 desktop.server.ready：服务端没有就绪过");
    else if (ready.some((entry) => !/^[1-9]\d*$/u.test(entry.fields.pid ?? ""))) problems.push(`desktop.server.ready 没有带服务端的 PID：${ready.map((entry) => entry.detail).join("；")}`);
    else if (pid !== undefined && !ready.some((entry) => entry.fields.pid === String(pid))) problems.push(`就绪的服务端是 ${ready.map((entry) => entry.fields.pid).join("、")}，不是这次壳拉起的 ${String(pid)}`);
    for (const entry of entries.filter((item) => item.event === "desktop.server.exited")) problems.push(`服务端意外退出过（${entry.detail}）`);
    const last = stopped.at(-1);
    if (last === undefined) problems.push("没有 desktop.server.stopped：服务端不是经停止路径停的");
    else if (last.fields.forced !== "false" || last.fields.exitCode !== "0") problems.push(`服务端停止不是有序以 0 退出：${last.detail}`);
    return problems;
}

/** 这段日志里的更新检查结论（`desktop.update.checked`）。 */
export function updateChecks(entries: readonly LogEntry[]): Array<{remote: string; local: string; result: string}> {
    return entries.filter((entry) => entry.event === "desktop.update.checked").map((entry) => ({remote: entry.fields.remote ?? "", local: entry.fields.local ?? "", result: entry.fields.result ?? ""}));
}

/** 页面显示过的更新通知（`desktop.update.notice-shown`，页面显示之后交回壳时写）：一次性的通知几秒后自己消失，以这条为准。 */
export function noticesShown(entries: readonly LogEntry[]): Array<{kind: string; version: string}> {
    return entries.filter((entry) => entry.event === "desktop.update.notice-shown").map((entry) => ({kind: entry.fields.kind ?? "", version: entry.fields.version ?? ""}));
}

/**
 * 这段日志里壳的每次启动（`start`，带 `telemetry=off|on`：壳的环境里 `NBOOK_TELEMETRY` 是不是关）遥测都是关的：冒烟起的发行构建不能
 * 出网。`version` 是要核对的那一版（本次构建的壳都记这一项），它至少启动过一次；别的版本（更早的壳不记这一项）缺这一项时不算问题，
 * 记了就要是关。返回问题，空表示通过。
 */
export function telemetryStartProblems(entries: readonly LogEntry[], version: string): string[] {
    const starts = entries.filter((entry) => entry.event === "start");
    const problems: string[] = [];
    if (!starts.some((entry) => entry.fields.version === version)) problems.push(`这段日志里没有 ${version} 的启动`);
    for (const entry of starts) {
        const telemetry = entry.fields.telemetry;
        if (telemetry === "off" || (telemetry === undefined && entry.fields.version !== version)) continue;
        problems.push(`${entry.at} 启动的 ${entry.fields.version ?? "（没有版本）"} 遥测${telemetry === undefined ? "没有记关没关" : "没关"}：NBOOK_TELEMETRY 没传到这次启动`);
    }
    return problems;
}

/** 用户看得到的数据：作品登记（id 与路径）、冒烟写进去的模型设置、那一章的内容。 */
export type DataBaseline = {readonly projects: readonly string[]; readonly models: string; readonly chapter: string};

/** 从 `projects.json`、`settings.json` 的文本与章节内容取基线。设置只取模型的两项：别的设置项可能被应用合法地改写。 */
export function dataBaseline(projectsJson: string, settingsJson: string, chapter: string): DataBaseline {
    const projects = (JSON.parse(projectsJson) as {projects?: Array<{id?: unknown; path?: unknown}>}).projects ?? [];
    const settings = JSON.parse(settingsJson) as Record<string, unknown>;
    return {
        projects: projects.map((entry) => `${String(entry.id)} ${String(entry.path)}`).sort(),
        models: JSON.stringify([settings["nbook.models/providers"], settings["nbook.models/roles"]]),
        chapter,
    };
}

/** 之后读到的与基线比；返回问题，空表示不变。 */
export function baselineProblems(before: DataBaseline, after: DataBaseline): string[] {
    const problems: string[] = [];
    const missing = before.projects.filter((entry) => !after.projects.includes(entry));
    if (missing.length > 0) problems.push(`作品登记少了：${missing.join("、")}`);
    if (after.models !== before.models) problems.push("settings.json 里的模型设置变了");
    if (after.chapter !== before.chapter) problems.push("那一章的内容变了");
    return problems;
}

/**
 * 上一版装好、启动并关闭之后，缺省状态根里 bot 目录的布局（`user/bots` 是 0001 之前的位置，`bots` 是之后的）。
 * `legacy`：上一版还在旧位置，换上本次版本之后才会跨过 0001，可以拿它当证据；`migrated`：上一版已含 0001
 * （`PREVIOUS` 是流水线动态选的，`release.yml`），这次只验数据保留，不算跨过 0001 的证据；`none`：两处都没有，
 * 前提不成立（上一版第一次启动就该建出缺省 bot）。
 */
export function botsLayout(present: {readonly legacy: boolean; readonly current: boolean}): "legacy" | "migrated" | "none" {
    if (present.legacy) return "legacy";
    return present.current ? "migrated" : "none";
}

/** 换上本次版本、第一次启动之后读到的 bot 数据（`marker` 是写在缺省 bot `memory/` 里的文件，`actual` 为 null 是读不到）。 */
export type BotsAfterUpdate = {
    readonly ledger: string | null;
    readonly expectedMigrations: readonly string[];
    readonly legacyPresent: boolean;
    readonly personaPresent: boolean;
    readonly marker: {readonly expected: string; readonly actual: string | null};
};

/**
 * 换上之后 bot 数据的核对（docs/specs/runtime/state-migrations.md 的 Smoke）：`crossed` 为真时（上一版在旧位置）要求账本里有本版本
 * 清单的全部迁移且都是 `applied`、`user/bots` 不在；不论是否跨过 0001，缺省 bot 的 `persona.md` 在、标记文件在新位置且字节相同。
 * 返回问题，空表示通过。
 */
export function botsUpdateProblems(after: BotsAfterUpdate, crossed: boolean): string[] {
    const problems: string[] = [];
    if (crossed) {
        if (after.ledger === null) problems.push("没有迁移账本 state-migrations.json");
        else {
            let entries: Array<{id?: unknown; state?: unknown}> = [];
            try {
                const parsed = (JSON.parse(after.ledger) as {migrations?: unknown}).migrations;
                if (Array.isArray(parsed)) entries = parsed as typeof entries;
                else problems.push("迁移账本里没有 migrations 数组");
            } catch {
                problems.push("迁移账本不是 JSON");
            }
            for (const id of after.expectedMigrations) {
                const entry = entries.find((item) => item.id === id);
                if (entry === undefined) problems.push(`迁移账本里没有 ${id}`);
                else if (entry.state !== "applied") problems.push(`迁移账本里 ${id} 是 ${String(entry.state)}，不是 applied`);
            }
        }
        if (after.legacyPresent) problems.push("user/bots 还在");
    }
    if (!after.personaPresent) problems.push("缺省 bot 的 persona.md 不在 bots/ 下");
    if (after.marker.actual === null) problems.push("上一版写下的标记文件不在 bots/ 下的新位置");
    else if (after.marker.actual !== after.marker.expected) problems.push("上一版写下的标记文件在新位置，但内容变了");
    return problems;
}
