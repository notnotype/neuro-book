/**
 * 共用的坏预设表（docs/specs/bots/bots.md 输出 1、27、28）：运行时接收预设（`presets.test.ts`）与构建（`plugin-sdk/build-plugin.test.ts`）
 * 各把这张表跑一遍。核对的规则只在一份代码里（`shared/preset.ts` 与 `backend/preset-files.ts`），两边各自跑才能发现某一边悄悄换成了
 * 宽松的副本，或者少调了一步。
 *
 * - `scope: "both"`：运行时与构建都判不可用，出错的字段一致；
 * - `scope: "build"`：只有构建时才查（装上的包里没有这类形状，或只有 `nbooke pack` 才在乎），运行时不跑；
 * - `layer`：`declaration` 是声明本身的结构、名字与路径写法（平台接收声明时核对）；`files` 是文件（接收方核对）。
 *
 * 只给测试用：布局由 `writeBadPreset` 写进一个插件包目录。
 */

import {mkdir, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {AVATAR_MAX_BYTES, PERSONA_MAX_BYTES, SEED_MAX_BYTES, SEED_MAX_FILES} from "../../shared/preset";
import type {BotPresetDeclaration} from "../../shared/preset";

/** 布局里的一项：文本、指定字节数的文件、指向包外文件的链接、空目录；`null` 去掉基础布局里的这个文件。 */
export type LayoutItem = string | {readonly bytes: number} | {readonly link: true} | {readonly directory: true} | null;

export interface BadPreset {
    readonly name: string;
    readonly scope: "both" | "build";
    readonly layer: "declaration" | "files";
    /** 在基础布局上增减的文件，路径相对插件包的根。 */
    readonly files?: Readonly<Record<string, LayoutItem>>;
    /** 覆盖基础声明的字段（值为 `undefined` 的去掉这个字段）。 */
    readonly declaration?: Readonly<Record<string, unknown>>;
    /** 完整的预设 id，缺省 `<插件 id>.bad`。 */
    readonly id?: string;
    /** 同一个预设 id 交两份声明。 */
    readonly duplicate?: true;
    /** 报错信息里必须出现的字段名：`name`、`persona`、`avatar`、`memorySeed`、`profile`、`id`、多出的字段名。 */
    readonly field: string;
}

/** 合规的基础声明与布局：各条在它上面改一处。 */
export const BASE_DECLARATION: BotPresetDeclaration = {name: "校对员", avatar: "a/avatar.png", profile: "test.profile", persona: "a/persona.md", memorySeed: "seed"};
export const BASE_FILES: Readonly<Record<string, LayoutItem>> = {"a/persona.md": "人设", "a/avatar.png": "图", "seed/notes.md": "种子"};

const many = (count: number): Record<string, LayoutItem> => Object.fromEntries(Array.from({length: count}, (_, index) => [`seed/${String(index)}.md`, "x"]));

export const BAD_PRESETS: ReadonlyArray<BadPreset> = [
    // 声明本身：平台接收声明时就拒。
    {name: "多出的字段", scope: "both", layer: "declaration", declaration: {extra: true}, field: "extra"},
    {name: "缺必填字段 profile", scope: "both", layer: "declaration", declaration: {profile: undefined}, field: "profile"},
    {name: "名字首尾有空白", scope: "both", layer: "declaration", declaration: {name: " 校对员 "}, field: "name"},
    {name: "名字是空串", scope: "both", layer: "declaration", declaration: {name: ""}, field: "name"},
    {name: "名字超过 40 个码点", scope: "both", layer: "declaration", declaration: {name: "字".repeat(41)}, field: "name"},
    {name: "名字含控制字符", scope: "both", layer: "declaration", declaration: {name: "两行\n名字"}, field: "name"},
    {name: "人设路径越出插件包", scope: "both", layer: "declaration", declaration: {persona: "../persona.md"}, field: "persona"},
    {name: "头像路径是绝对路径", scope: "both", layer: "declaration", declaration: {avatar: "/a/avatar.png"}, field: "avatar"},
    {name: "记忆种子路径有空段", scope: "both", layer: "declaration", declaration: {memorySeed: "seed//x"}, field: "memorySeed"},
    // 预设 id 要以插件 id 开头：运行时由平台的贡献点规则（idPrefix）在接收前拒，不经接收方；构建时先拦下。
    {name: "预设 id 不以插件 id 开头", scope: "build", layer: "declaration", id: "other.bad", declaration: {}, field: "id"},
    // 文件：接收方核对。
    {name: "人设不是 .md", scope: "both", layer: "files", declaration: {persona: "a/persona.txt"}, files: {"a/persona.txt": "x"}, field: "persona"},
    {name: "头像扩展名不对", scope: "both", layer: "files", declaration: {avatar: "a/avatar.gif"}, files: {"a/avatar.gif": "x"}, field: "avatar"},
    {name: "人设文件不在", scope: "both", layer: "files", files: {"a/persona.md": null}, field: "persona"},
    {name: "头像文件不在", scope: "both", layer: "files", files: {"a/avatar.png": null}, field: "avatar"},
    {name: "人设超过 256 KiB", scope: "both", layer: "files", files: {"a/persona.md": {bytes: PERSONA_MAX_BYTES + 1}}, field: "persona"},
    {name: "头像超过 1 MiB", scope: "both", layer: "files", files: {"a/avatar.png": {bytes: AVATAR_MAX_BYTES + 1}}, field: "avatar"},
    {name: "人设是链接", scope: "both", layer: "files", files: {"a/persona.md": {link: true}}, field: "persona"},
    {name: "头像是链接", scope: "both", layer: "files", files: {"a/avatar.png": {link: true}}, field: "avatar"},
    {name: "记忆种子不在", scope: "both", layer: "files", declaration: {memorySeed: "absent"}, field: "memorySeed"},
    {name: "记忆种子是文件", scope: "both", layer: "files", declaration: {memorySeed: "a/persona.md"}, field: "memorySeed"},
    {name: "记忆种子里有链接", scope: "both", layer: "files", files: {"seed/linked.md": {link: true}}, field: "memorySeed"},
    {name: "记忆种子文件太多", scope: "both", layer: "files", files: many(SEED_MAX_FILES + 1), field: "memorySeed"},
    {name: "记忆种子合计太大", scope: "both", layer: "files", files: {"seed/a.md": {bytes: SEED_MAX_BYTES / 2}, "seed/b.md": {bytes: SEED_MAX_BYTES / 2 + 1}}, field: "memorySeed"},
    // 只有构建时才查。
    {name: "同一预设 id 两份声明", scope: "build", layer: "files", duplicate: true, field: "id"},
    {name: "记忆种子是空目录", scope: "build", layer: "files", declaration: {memorySeed: "empty"}, files: {empty: {directory: true}}, field: "memorySeed"},
    {name: "记忆种子文件都在 node_modules 下", scope: "build", layer: "files", declaration: {memorySeed: "deps"}, files: {"deps/node_modules/x.md": "x"}, field: "memorySeed"},
    {name: "记忆种子文件都在 .git 下", scope: "build", layer: "files", declaration: {memorySeed: "vcs"}, files: {"vcs/.git/x.md": "x"}, field: "memorySeed"},
    {name: "记忆种子里正常文件与 node_modules 下的文件混放", scope: "build", layer: "files", files: {"seed/node_modules/lost.md": "x"}, field: "memorySeed"},
    {name: "记忆种子里正常文件与 .git 下的文件混放", scope: "build", layer: "files", files: {"seed/.git/lost.md": "x"}, field: "memorySeed"},
    {name: "人设路径含 node_modules 段", scope: "build", layer: "files", declaration: {persona: "node_modules/x/persona.md"}, files: {"node_modules/x/persona.md": "x"}, field: "persona"},
    {name: "种子文件名是 Windows 保留名", scope: "build", layer: "files", files: {"seed/CON.md": "x"}, field: "memorySeed"},
    {name: "种子文件名含冒号", scope: "build", layer: "files", files: {"seed/a:b.md": "x"}, field: "memorySeed"},
    {name: "种子里两个文件只差大小写", scope: "build", layer: "files", files: {"seed/Notes.md": "x"}, field: "memorySeed"},
];

/** 一条的合并布局：基础布局加这条的增减，去掉 `null` 的。 */
export function layoutOf(entry: BadPreset): Readonly<Record<string, Exclude<LayoutItem, null>>> {
    const merged = {...BASE_FILES, ...entry.files};
    return Object.fromEntries(Object.entries(merged).filter((pair): pair is [string, Exclude<LayoutItem, null>] => pair[1] !== null));
}

/** 一条的声明：基础声明加覆盖。 */
export function declarationOf(entry: BadPreset): Record<string, unknown> {
    const merged: Record<string, unknown> = {...BASE_DECLARATION, ...entry.declaration};
    for (const [key, value] of Object.entries(merged)) if (value === undefined) delete merged[key];
    return merged;
}

/** 把一条的布局写进插件包目录 `root`；链接指向 `outside`（一个包外的真实文件）。 */
export async function writeBadPreset(root: string, entry: BadPreset, outside: string): Promise<void> {
    for (const [path, item] of Object.entries(layoutOf(entry))) {
        const target = join(root, path);
        if (typeof item === "object" && "directory" in item) {
            await mkdir(target, {recursive: true});
            continue;
        }
        await mkdir(dirname(target), {recursive: true});
        if (typeof item === "string") await writeFile(target, item);
        else if ("bytes" in item) await writeFile(target, "x".repeat(item.bytes));
        else await symlink(outside, target);
    }
}
