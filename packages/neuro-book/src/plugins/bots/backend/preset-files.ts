/**
 * 预设声明的文件核对（docs/specs/bots/bots.md“输入与前置条件”、输出 1、27）：人设、头像、记忆种子在不在、是不是普通文件、
 * 有没有越出插件包、大小与数量合不合规则。运行时接收预设（`presets.ts`）与 SDK 的构建（`plugin-sdk/bots-build.ts`）用同一份，规则
 * 只改这一处；所以这个文件只依赖 `node:fs`、`node:path` 与 `shared/preset.ts`，不连带 bot 的远程合同与别的运行时模块。
 *
 * 找文件由调用方注入（`PresetLocator`）：运行时按平台的插件包查询，构建时按作者目录。
 */

import {lstat, readdir} from "node:fs/promises";
import {extname, join} from "node:path";

import {Value} from "typebox/value";

import {AVATAR_EXTENSIONS, AVATAR_MAX_BYTES, PERSONA_MAX_BYTES, PresetDeclarationSchema, PRESETS_POINT, presetsPoint, SEED_MAX_BYTES, SEED_MAX_FILES} from "../shared/preset";
import type {BotPresetDeclaration} from "../shared/preset";

/** 按插件包里的相对路径找真实路径：是这一种（普通文件或目录）、在插件包里、各段都不是链接时交回，否则 null。 */
export type PresetLocator = (plugin: string, path: string, kind: "file" | "directory") => Promise<string | null>;

/** 声明里带文件的三个字段；构建的问题与诊断都按它说明哪一处不合。 */
export type PresetField = "persona" | "avatar" | "memorySeed";

/** 核对过的文件：已换成真实路径，没有记忆种子时为 null。 */
export interface PresetFiles {
    readonly persona: string;
    readonly avatar: string;
    readonly memorySeed: string | null;
}

/** `reason` 的文字是 `bots.preset-invalid` 诊断的原因，也是构建问题的原因；`field` 指明是哪个字段。 */
export type PresetFilesCheck = {readonly ok: true; readonly files: PresetFiles} | {readonly ok: false; readonly field: PresetField; readonly reason: string};

/**
 * 声明本身的核对：结构与名字、路径的写法，平台接收声明时用的就是 `PresetDeclarationSchema` 与 `presetsPoint.validate` 这两样，这里把
 * 它们连起来，构建期用它。交回第一个不合的字段与原因，合规为 null。`validate` 的原因都以字段名开头（`name 不合……`），字段名从那里取。
 */
export function presetDeclarationProblem(plugin: string, id: string, declaration: unknown): {readonly field: string; readonly message: string} | null {
    const first = Value.Errors(PresetDeclarationSchema, declaration)[0];
    if (first !== undefined) {
        const params = first.params as {readonly requiredProperties?: ReadonlyArray<string>; readonly additionalProperties?: ReadonlyArray<string>};
        const field = first.instancePath !== "" ? first.instancePath.slice(1) : (params.requiredProperties?.[0] ?? params.additionalProperties?.[0] ?? "声明");
        return {field, message: `声明不合：${first.message}`};
    }
    const reason = presetsPoint.validate!({plugin, entry: null, location: "server", capability: PRESETS_POINT, id, declaration: declaration as BotPresetDeclaration});
    if (reason === null) return null;
    return {field: /^(name|avatar|persona|memorySeed)(?=\s)/u.exec(reason)?.[1] ?? "声明", message: reason};
}

/** 文件核对：不在、越出插件包、不是普通文件、超出大小或数量的都不合。 */
export async function checkPresetFiles(locate: PresetLocator, plugin: string, declaration: BotPresetDeclaration): Promise<PresetFilesCheck> {
    if (extname(declaration.persona).toLowerCase() !== ".md") return {ok: false, field: "persona", reason: `人设要是 Markdown 文件（.md）：${declaration.persona}`};
    const extension = extname(declaration.avatar).slice(1).toLowerCase();
    if (!(AVATAR_EXTENSIONS as readonly string[]).includes(extension)) return {ok: false, field: "avatar", reason: `头像要是 ${AVATAR_EXTENSIONS.join("、")} 图片：${declaration.avatar}`};
    const persona = await sizedFile(locate, plugin, "persona", declaration.persona, PERSONA_MAX_BYTES);
    if (typeof persona !== "string") return persona;
    const avatar = await sizedFile(locate, plugin, "avatar", declaration.avatar, AVATAR_MAX_BYTES);
    if (typeof avatar !== "string") return avatar;
    let memorySeed: string | null = null;
    if (declaration.memorySeed !== undefined) {
        const found = await locate(plugin, declaration.memorySeed, "directory");
        if (found === null) return {ok: false, field: "memorySeed", reason: `记忆种子不是插件包里的目录：${declaration.memorySeed}`};
        const problem = await seedProblem(found);
        if (problem !== null) return {ok: false, field: "memorySeed", reason: `记忆种子 ${declaration.memorySeed}：${problem}`};
        memorySeed = found;
    }
    return {ok: true, files: {persona, avatar, memorySeed}};
}

async function sizedFile(locate: PresetLocator, plugin: string, field: PresetField, path: string, max: number): Promise<string | {readonly ok: false; readonly field: PresetField; readonly reason: string}> {
    const found = await locate(plugin, path, "file");
    if (found === null) return {ok: false, field, reason: `${path} 不存在，或不是插件包里的普通文件`};
    const {size} = await lstat(found);
    return size > max ? {ok: false, field, reason: `${path} 有 ${String(size)} 字节，超过 ${String(max)}`} : found;
}

/** 记忆种子：只有普通文件与目录，不含链接；至多 200 个文件、合计不大于 4 MiB。 */
async function seedProblem(root: string): Promise<string | null> {
    let files = 0;
    let bytes = 0;
    const pending = [root];
    while (pending.length > 0) {
        const directory = pending.pop()!;
        for (const entry of await readdir(directory, {withFileTypes: true})) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                pending.push(path);
                continue;
            }
            if (!entry.isFile()) return `${entry.name} 不是普通文件或目录`;
            files += 1;
            bytes += (await lstat(path)).size;
            if (files > SEED_MAX_FILES) return `多于 ${String(SEED_MAX_FILES)} 个文件`;
            if (bytes > SEED_MAX_BYTES) return `合计超过 ${String(SEED_MAX_BYTES)} 字节`;
        }
    }
    return null;
}
