/**
 * 把内部资源地址（`projects://<ref>/...`、`project://...`、`bots://<id>/...` 等）格式化成给作者看的可读路径，
 * 避免在卡片标题、说明和改动对比里暴露原始 URI 方案前缀；完整原始地址保留在悬停 `title` 里。
 */

const PREFIX_WITH_SCOPE = /^(?:projects|bots|sessions):\/\/[^/]+\/(.+)$/u;
const PREFIX_DIRECT = /^(?:project|bot|session|tmp|profile):\/\/(.+)$/u;

function decodeSafe(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

export function formatDisplayAddress(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed === "") return "";
    const scoped = PREFIX_WITH_SCOPE.exec(trimmed);
    const direct = scoped === null ? PREFIX_DIRECT.exec(trimmed) : null;
    const inner = scoped?.[1] ?? direct?.[1];
    if (inner === undefined) return trimmed;
    const decoded = decodeSafe(inner).replace(/^\/+/u, "");
    if (decoded === "") return trimmed;
    const parts = decoded.split("/").filter((part) => part !== "");
    return parts.join(" / ");
}
