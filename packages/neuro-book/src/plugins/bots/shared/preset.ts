/**
 * 预设声明的叶子（docs/specs/bots/bots.md“输入与前置条件”、输出 1、27）：贡献点 `bots.presets` 的形状、名字与路径规则、文件上限，
 * 以及作者声明预设用的助手 `botPreset`。只依赖 TypeBox 与平台的类型：插件 SDK 的 `/bots` 与构建期核对（`plugin-sdk/bots-build.ts`）
 * 从这里取，不经 `contracts.ts`，免得把远程合同（`botsContract`，版本已迭代多次）带进作者的构建产物与公开面。
 * `contracts.ts` 原样再导出这里的名字，应用里的调用方照旧从那边取。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionDeclaration, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

export const PRESETS_POINT = "bots.presets";

/** bot 名字的上限（bots.md“输入与前置条件”），按码点数。 */
export const BOT_NAME_MAX = 40;

export type BotNameProblem = "empty" | "too-long" | "control";
export type BotNameCheck = {readonly ok: true; readonly name: string} | {readonly ok: false; readonly problem: BotNameProblem; readonly detail: string};

/**
 * bot 名字的规则（bots.md“输入与前置条件”）：去掉首尾空白后 1–40 个码点、不含 Unicode 的 Cc 控制字符。改名、“Bot”页与预设的校验都用这
 * 一份。交回去掉空白的名字；不合时交回哪一条不合（`problem` 给程序分支，`detail` 给人看）。
 */
export function normalizeBotName(raw: string): BotNameCheck {
    const name = raw.trim();
    if (name === "") return {ok: false, problem: "empty", detail: "名字是空的"};
    const length = [...name].length;
    if (length > BOT_NAME_MAX) return {ok: false, problem: "too-long", detail: `名字至多 ${String(BOT_NAME_MAX)} 个字符，这个有 ${String(length)} 个`};
    if (/\p{Cc}/u.test(name)) return {ok: false, problem: "control", detail: "名字里不能有换行、制表这类控制字符"};
    return {ok: true, name};
}

/** 预设文件的上限（bots.md“输入与前置条件”）。 */
export const PERSONA_MAX_BYTES = 256 * 1024;
export const AVATAR_MAX_BYTES = 1024 * 1024;
export const AVATAR_EXTENSIONS = ["png", "jpg", "jpeg", "webp"] as const;
export const SEED_MAX_FILES = 200;
export const SEED_MAX_BYTES = 4 * 1024 * 1024;

/** `bots.presets` 的声明；贡献 id 就是预设 id。名字照 bot 名字的规则，由贡献点的 `validate` 核对（`normalizeBotName`）。 */
export const PresetDeclarationSchema = Type.Object({
    name: Type.String({minLength: 1}),
    avatar: Type.String({minLength: 1}),
    profile: Type.String({minLength: 1}),
    persona: Type.String({minLength: 1}),
    memorySeed: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
export type BotPresetDeclaration = Static<typeof PresetDeclarationSchema>;

/** 插件包里的相对路径：用 `/` 分段，没有空段、`.`、`..`，不以 `/` 开头，没有反斜杠与冒号（协议、盘符）。 */
export function presetPathProblem(field: string, path: string): string | null {
    if (path.startsWith("/") || path.includes("\\") || path.includes(":")) return `${field} 要写成插件包里的相对路径（用 / 分段，不带协议或盘符）：${path}`;
    if (path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) return `${field} 不能有空段、. 或 ..：${path}`;
    return null;
}

export const presetsPoint: ContributionPointDefinition<BotPresetDeclaration> = {
    id: PRESETS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    schema: PresetDeclarationSchema,
    validate: ({declaration}) => {
        // 预设的名字原样成为 bot 的名字：首尾带空白的不收，免得存下的与 `rename` 存下的形状不同。
        const name = normalizeBotName(declaration.name);
        if (!name.ok) return `name 不合 bot 名字的规则：${name.detail}`;
        if (name.name !== declaration.name) return "name 的首尾不能有空白";
        const paths: [string, string | undefined][] = [["avatar", declaration.avatar], ["persona", declaration.persona], ["memorySeed", declaration.memorySeed]];
        for (const [field, path] of paths) {
            const problem = path === undefined ? null : presetPathProblem(field, path);
            if (problem !== null) return problem;
        }
        return null;
    },
};

/**
 * 顶层贡献：只有声明，不用激活事件（预设不经入口激活，装好就在目录里）。`id` 是预设 id，要以插件 id 加 `.` 开头（例如
 * `acme.helper.proofreader`）；路径相对插件包的根，`nbooke build` 会核对文件并带进产物（bots.md 输出 27）。
 */
export function botPreset(id: string, declaration: BotPresetDeclaration): ContributionDeclaration<BotPresetDeclaration> {
    return {capability: PRESETS_POINT, id, declaration};
}
