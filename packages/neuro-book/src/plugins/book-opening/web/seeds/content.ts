/** 内置种子的形状与取用（docs/specs/writing/book-opening.md 的“没有模型”）：全是写好的内容，不经翻译目录，因为它们会原样进作者的草稿。 */

import type {DisplayLocale} from "nbook/shared/localized-text";

import enUS from "./en-US";
import type {WorldGroup} from "./genres";
import zhCN from "./zh-CN";

export interface GenreSeed {
    /** 题材的名字。 */
    readonly name: string;
    /** 这颗星的意象名。 */
    readonly star: string;
    /** 开场的一句。 */
    readonly seed: string;
}

export interface WorldKit {
    readonly rules: ReadonlyArray<{readonly name: string; readonly text: string; readonly cost: string}>;
    readonly places: ReadonlyArray<{readonly name: string; readonly text: string}>;
    readonly people: ReadonlyArray<{readonly name: string; readonly role: string; readonly want: string; readonly secret: string}>;
    /** 三个人两两之间的关系：0-1、0-2、1-2。 */
    readonly bonds: readonly [string, string, string];
    readonly foe: string;
    readonly stakes: string;
}

export interface SeedContent {
    readonly groups: Readonly<Record<WorldGroup, string>>;
    readonly genres: Readonly<Record<string, GenreSeed>>;
    readonly kits: Readonly<Record<WorldGroup, WorldKit>>;
    /** 没到过的星域里等着的几颗。 */
    readonly wild: ReadonlyArray<{readonly star: string; readonly seed: string; readonly genre: string}>;
}

const CONTENT: Readonly<Record<DisplayLocale, SeedContent>> = {"zh-CN": zhCN, "en-US": enUS};

export const seedContent = (locale: string): SeedContent => CONTENT[locale as DisplayLocale] ?? enUS;
