/**
 * `project` 参数的解析（docs/specs/runtime/projects.md 输出 25）：作品管理工具、外部会话的 `open` 与命令行离线读登记表都用这一个函数，
 * 同一个字符串在哪都找到同一本作品。
 *
 * 接两种写法：项目引用（id 或短名，先比 id、再比短名，同 `registry.resolve`），或绝对路径。路径取真实路径（解析符号链接、去掉末尾分隔符，
 * 与登记时 `checkProjectDirectory` 的展开是同一套），再与登记的路径逐字比：相等或落在它之下都算那一本，所以作品里的子目录就是这本作品；
 * 登记里套着登记时取路径段最长的那一项。找不到为 `null`，由调用方换成自己的 `project-not-found`。
 *
 * 路径只认绝对写法（和 `~` 开头）：相对路径要按调用方的工作目录解析，服务端的工作目录对外部调用没有意义，命令行换算成绝对路径再交来。
 * 不要求目录可读写、不在状态根之外：这里是找，不是登记。目录不存在（作品目录被删了、移走了）时退回字面路径比，仍能找到登记着它的那一项。
 * Windows 上大小写与 8.3 短名是否由真实路径统一，未验证（计划“未验证边界”）。
 */

import {realpath} from "node:fs/promises";
import {homedir} from "node:os";
import {isAbsolute, resolve, sep} from "node:path";

import {expandHome} from "nbook/plugins/projects/shared/paths";
import type {ProjectRecord} from "nbook/shared/projects";

export interface FindOptions {
    /** `~` 展开用的主目录；缺省是进程用户的主目录（同 `checkProjectDirectory`）。 */
    readonly home?: string;
}

/** 写的是路径而不是引用：展开 `~` 之后是绝对路径。短名没有 `/`、`\`、`~` 开头，不会被当成路径。 */
export function pathReference(reference: string, options: FindOptions = {}): string | null {
    const expanded = expandHome(reference.trim(), options.home ?? homedir());
    return expanded !== "" && !expanded.includes("\0") && isAbsolute(expanded) ? resolve(expanded) : null;
}

/** 已存在的目录取真实路径；不存在或取不到时用字面路径。 */
async function realOrLiteral(path: string): Promise<string> {
    try {
        return await realpath(path);
    } catch {
        return path;
    }
}

const within = (path: string, root: string): boolean => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

export async function findProject<Record extends ProjectRecord>(records: ReadonlyArray<Record>, reference: string, options: FindOptions = {}): Promise<Record | null> {
    const byReference = records.find((project) => project.id === reference) ?? records.find((project) => project.name === reference);
    if (byReference !== undefined) return byReference;
    const literal = pathReference(reference, options);
    if (literal === null) return null;
    const real = await realOrLiteral(literal);
    let found: Record | null = null;
    for (const project of records) {
        if (!within(real, project.path)) continue;
        if (found === null || project.path.length > found.path.length) found = project;
    }
    return found;
}
