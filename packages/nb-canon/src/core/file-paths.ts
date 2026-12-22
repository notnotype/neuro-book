/**
 * 日志与缓存文件的路径拼接：世界服务只把路径交给宿主注入的文件端口（`LogFiles`），自己不碰文件系统，所以不引
 * `node:path`，浏览器里的内存文件端口也能用同一份代码（`./service` 子路径，见 package.json）。
 *
 * 分隔符跟着传进来的目录走：目录里只有反斜杠（Windows 上宿主给的绝对路径）就用反斜杠拼，其余一律用斜杠，
 * 拼出的路径与 `node:path` 在同一平台上的结果一致，诊断里给作者看的另存路径不会混用两种分隔符。
 * 不做 `..`、`.` 与重复分隔符的规范化：调用方给的目录本来就是规范的，名字是本包自己生成的单段文件名。
 */

function separatorOf(dir: string): "/" | "\\" {
    return dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
}

/** 目录加一段文件名。 */
export function joinFilePath(dir: string, name: string): string {
    if (dir === "") return name;
    const sep = separatorOf(dir);
    return dir.endsWith("/") || dir.endsWith("\\") ? `${dir}${name}` : `${dir}${sep}${name}`;
}

/** 路径所在的目录；没有分隔符时是 `.`，根下的文件是根本身。 */
export function parentDir(path: string): string {
    const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    if (cut < 0) return ".";
    if (cut === 0) return path.slice(0, 1);
    // Windows 盘符根：`C:\x` 的目录是 `C:\`
    if (cut === 2 && path[1] === ":") return path.slice(0, 3);
    return path.slice(0, cut);
}
