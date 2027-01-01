/**
 * 行内轻舱的 `@` 文件引用与 `$` 技能检索/读取端口：由 `nbook.markdown` 浏览器入口基于 `filesKey`、`projectFilesContract` 与
 * `agentSessionsContract` 装配后经 Vue 注入下发，避免编辑器组件直接跨插件引用 `nbook.agent` 实现。
 */

import type {InjectionKey} from "vue";

export interface MarkdownReferenceCandidate {
    readonly path: string;
    readonly name: string;
    readonly title?: string;
}

export interface MarkdownSkillCandidate {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    /** 可读取技能说明文档的资源地址（`user://skills/.../SKILL.md` 或 `skills://.../SKILL.md`）。 */
    readonly address: string;
}

export interface MarkdownReferencesHost {
    /** 当前窗口是否绑定了作品（绑定后才可检索作品内文件）。 */
    readonly bound: boolean;
    /** 按关键词检索作品内文件（设定卡、人物卡、章节等）。 */
    find(query: string, limit?: number): Promise<readonly MarkdownReferenceCandidate[]>;
    /** 按资源地址读取文本内容；读不到或非文本文件时返回 null。 */
    read(address: string): Promise<string | null>;
    /** 列出可用写作技能（没装 Agent 插件或读取失败时返回空数组）。 */
    skills(): Promise<readonly MarkdownSkillCandidate[]>;
}

export const markdownReferencesKey: InjectionKey<MarkdownReferencesHost> = Symbol("nbook.markdown/references");
