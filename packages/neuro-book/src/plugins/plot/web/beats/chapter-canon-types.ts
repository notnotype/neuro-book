/**
 * 「设定」页签跨入口共享的纯类型与默认词表规则（不引 DOM，供 `plot/web/plugin.ts` 与后端类型检查安全引用）。
 */

import {NAME_KINDS} from "nbook/plugins/canon/shared/contracts";
import type {CanonNameRules} from "nbook/plugins/canon/shared/contracts";

export const DEFAULT_NAME_RULES: CanonNameRules = {
    aliases: true,
    kinds: [...NAME_KINDS],
    skipCommon: true,
    always: [],
    never: [],
};

/** 一次正文命中：带原文件 UTF-16 区间（供 `revealHit` 精准定位）与正文段号。 */
export interface ProseTermHit {
    readonly rawStart: number;
    readonly rawEnd: number;
    readonly matchedText: string;
    readonly paragraph: number;
    readonly offset: number;
}

export interface ChapterCanonSource {
    /** 读取本章正文（优先编辑器内存实时文本，未打开回退磁盘文件）。 */
    readonly readProse?: (chapter: string) => Promise<string | null>;
    /** 读取项目正文设定词规则（来自 `nameSettings`）；未提供时走默认规则。 */
    readonly nameRules?: () => CanonNameRules;
}
