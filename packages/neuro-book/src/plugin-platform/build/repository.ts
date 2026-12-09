/**
 * 作者 `package.json` 的 `repository`（npm 的几种写法）规范成清单要的 https 地址（docs/specs/runtime/plugin-manifest.md 的
 * `repository`）。清单只收 https，界面把它当链接显示；npm 常见的 `git+https://…/x.git`、`github:o/r`、`o/r`、scp 写法
 * 都在这里改写，认不出的返回 null，由构建给一条警告，不让构建失败。
 */

import {repositoryUrl} from "@notnotype/nb-runtime/plugin-manifest";

/** npm 的 `<服务>:o/r` 简写对应的主机。 */
const SHORTHAND_HOSTS: Readonly<Record<string, string>> = {github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org"};

/** 去掉 `#片段`、结尾的 `/` 与 `.git`：它们不属于网页地址。 */
function tidy(path: string): string {
    const withoutFragment = path.split("#")[0] ?? "";
    return withoutFragment.replace(/\/+$/u, "").replace(/\.git$/u, "");
}

/** `repository` 字段（字符串，或 `{type, url}` 对象）规范成 https 地址；写法认不出或不合格为 null。 */
export function normalizeRepository(value: unknown): string | null {
    const written = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as {readonly url?: unknown}).url : value;
    if (typeof written !== "string") return null;
    const text = written.trim();
    let candidate: string | null = null;
    const shorthand = /^(?:([a-z]+):)?([\w.-]+\/[\w.-]+)(?:#.*)?$/iu.exec(text);
    if (shorthand !== null && (shorthand[1] === undefined || SHORTHAND_HOSTS[shorthand[1].toLowerCase()] !== undefined)) {
        // `o/r` 缺省是 GitHub，与 npm 一致。
        candidate = `https://${SHORTHAND_HOSTS[(shorthand[1] ?? "github").toLowerCase()]!}/${tidy(shorthand[2]!)}`;
    } else if (/^(?:git\+)?(?:https?|git|ssh):\/\//iu.test(text)) {
        // 协议部分换成 https；ssh 地址里的账号（git@）与端口不属于网页地址。
        const url = (() => {
            try {
                return new URL(text.replace(/^git\+/iu, ""));
            } catch {
                return null;
            }
        })();
        if (url !== null) candidate = `https://${url.hostname}${tidy(url.pathname)}`;
    } else {
        // scp 写法 `git@github.com:o/r.git`。
        const scp = /^(?:[\w.-]+@)?([\w.-]+\.[\w.-]+):([\w./-]+)$/u.exec(text);
        if (scp !== null) candidate = `https://${scp[1]!}/${tidy(scp[2]!)}`;
    }
    return repositoryUrl(candidate);
}
