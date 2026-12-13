/**
 * 插件图标：网页不引用外站图片（内容安全策略只放行本站），所以图标是字标：一个字加一块底色。
 * 字取显示名的第一个字（按码位取，不拆开代理对）；没有显示名时（控制台与管理区的响应里没有）取 id 里点之后的第一个字母。
 * 底色只由插件 id 决定，同一个插件在任何页面都是同一个颜色。
 */

export function markLetter(id: string, displayName: string | null | undefined): string {
    const name = displayName?.trim() ?? "";
    if (name !== "") return String.fromCodePoint(name.codePointAt(0)!);
    const afterDot = id.slice(id.indexOf(".") + 1);
    return (afterDot.match(/[a-z0-9]/iu)?.[0] ?? "?").toUpperCase();
}

/** 0 到 359 的色相：FNV-1a 哈希取模，对同一个 id 永远相同。 */
export function markHue(id: string): number {
    let hash = 0x811c9dc5;
    for (const unit of new TextEncoder().encode(id)) {
        hash ^= unit;
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash % 360;
}
