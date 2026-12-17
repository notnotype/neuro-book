/**
 * `memory/PROFILE.md` 的读写格式：人和研究机器人都读得懂的 Markdown，同时能被个性化排序按行解析。
 *
 * 只记偏好与配置摘要，密钥、账号、真实群号永远不写进来：这份文件会被放进模型上下文。
 */

export const PROFILE_PATH = "PROFILE.md";

export interface CosmosProfile {
    readonly domains: readonly string[];
    readonly sourceTypes: readonly string[];
    readonly microApps: readonly string[];
    /** 配置摘要，例如“模型：已配置”；只放状态，不放凭据。 */
    readonly configSummary: readonly string[];
}

const SECTIONS: ReadonlyArray<readonly [keyof CosmosProfile, string]> = [
    ["domains", "关注领域"],
    ["sourceTypes", "信息源偏好"],
    ["microApps", "每日微应用"],
    ["configSummary", "配置摘要"],
];

export const EMPTY_PROFILE: CosmosProfile = {domains: [], sourceTypes: [], microApps: [], configSummary: []};

export function renderProfile(profile: CosmosProfile): string {
    const lines = ["# Cosmos 个人画像", ""];
    for (const [key, title] of SECTIONS) {
        lines.push(`## ${title}`);
        for (const entry of profile[key]) lines.push(`- ${entry}`);
        lines.push("");
    }
    return lines.join("\n");
}

export function parseProfile(markdown: string): CosmosProfile {
    const collected: Record<keyof CosmosProfile, string[]> = {domains: [], sourceTypes: [], microApps: [], configSummary: []};
    let current: keyof CosmosProfile | null = null;
    for (const line of markdown.split(/\r?\n/u)) {
        const heading = /^##\s+(.+?)\s*$/u.exec(line);
        if (heading !== null) {
            current = SECTIONS.find(([, title]) => title === heading[1])?.[0] ?? null;
            continue;
        }
        const bullet = /^-\s+(.+?)\s*$/u.exec(line);
        if (bullet !== null && current !== null) collected[current].push(bullet[1]!);
    }
    return collected;
}
