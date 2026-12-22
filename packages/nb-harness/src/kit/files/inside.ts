/** 真实路径之间的上下级（docs/specs/harness/host-kit.md 输出 10）：审批核对“只写自有目录”与 `write` 核对共用的根都用它。 */

/**
 * `path` 在真实路径 `root` 之下（含相等）时交回相对部分（按 `/` 分隔），否则 null。分隔符按本机：Windows 两种都认，别处只认 `/`，
 * 反斜杠是文件名里的普通字符（`home\x` 是 `home` 旁边的另一个目录，不是它下面的 `x`）。
 */
export function relativeInside(root: string, path: string): string | null {
    const windows = process.platform === "win32";
    if (path === root) return "";
    for (const separator of windows ? ["/", "\\"] : ["/"]) {
        const prefix = root.endsWith(separator) ? root : `${root}${separator}`;
        if (path.startsWith(prefix)) return windows ? path.slice(prefix.length).split(/[\\/]/u).join("/") : path.slice(prefix.length);
    }
    return null;
}
