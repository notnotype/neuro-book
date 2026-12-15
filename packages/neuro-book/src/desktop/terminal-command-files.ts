/**
 * `<状态根>\bin\` 下的两个启动脚本（docs/specs/runtime/desktop-shell.md 输出 41）：内容不同才写，先写同目录的临时名再改名换上，
 * 只删这两个名字。内容由 `terminal-command.ts` 的 `launcherScripts` 算，这里只管文件。
 *
 * 写失败（例如某个 `nbook.cmd` 正被 cmd 按行读着、换不掉）不算 `Path` 写失败：目录里已有脚本时只记诊断、下次启动再试。
 */

import {existsSync} from "node:fs";
import {mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {LauncherScripts, ScriptsResult} from "./terminal-command";

export const LAUNCHER_CMD = "nbook.cmd";
export const LAUNCHER_SH = "nbook";

export interface LauncherFiles {
    write(): Promise<ScriptsResult>;
    remove(): Promise<{readonly ok: boolean; readonly reason?: string}>;
    /** 目录里有没有这两个名字之一（启动时就是关的，只有有残留才去清）。 */
    present(): boolean;
}

export function launcherFiles(directory: string, scripts: LauncherScripts | null): LauncherFiles {
    const files: ReadonlyArray<readonly [string, string | null]> = [[LAUNCHER_CMD, scripts?.cmd ?? null], [LAUNCHER_SH, scripts?.sh ?? null]];
    return {
        async write() {
            if (scripts === null) return {ok: false, reason: "the install channel is not under %LOCALAPPDATA%, so the launcher scripts cannot use relative paths", usable: false};
            const failures: string[] = [];
            try {
                await mkdir(directory, {recursive: true});
            } catch (error) {
                return {ok: false, reason: `cannot create ${directory}: ${message(error)}`, usable: false};
            }
            for (const [name, content] of files) {
                if (content === null) continue;
                const path = join(directory, name);
                // 内容相同就不写：既不碰修改时间，也不与正在读它的 cmd 抢。读不到（不存在）按不同处理。
                if (await readFile(path, "utf8").then((current) => current === content, () => false)) continue;
                const temporary = join(directory, `.${name}.${String(process.pid)}.tmp`);
                try {
                    await writeFile(temporary, content);
                    await rename(temporary, path);
                } catch (error) {
                    await rm(temporary, {force: true});
                    failures.push(`${name}: ${message(error)}`);
                }
            }
            if (failures.length === 0) return {ok: true};
            return {ok: false, reason: failures.join("; "), usable: files.every(([name]) => existsSync(join(directory, name)))};
        },
        async remove() {
            const failures: string[] = [];
            for (const [name] of files) {
                try {
                    await rm(join(directory, name), {force: true});
                } catch (error) {
                    failures.push(`${name}: ${message(error)}`);
                }
            }
            return failures.length === 0 ? {ok: true} : {ok: false, reason: failures.join("; ")};
        },
        present() {
            return files.some(([name]) => existsSync(join(directory, name)));
        },
    };
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
