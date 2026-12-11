/**
 * 外部链接的严格解析（`nbook://install?source=…`、`nbook://market/add?url=…`，docs/specs/runtime/plugin-sources.md 与
 * plugin-marketplace.md 的“外部链接”）。链接来自网页或别的程序，一律是不可信输入：壳只用 `isAppLinkCandidate` 粗检后转交，
 * 认哪些动作、收哪些来源由这里定。有效的链接交回规范写法，页面预填的是它而不是链接里的原文。
 *
 * 不用 `URLSearchParams`：它把 `+` 解成空格，聚合站最自然的写法 `source=git+https://…` 会悄悄变成另一个来源。查询串这里自己
 * 按 `&`、`=` 切，再用 `decodeURIComponent` 解码。
 *
 * 拒收的规则（每条都有对应的用例）：
 * - 带 `#` 片段：没编码的 `#` 会截掉固定的 ref，装成默认分支而不是用户以为的固定版本，所以要求写成 `%23`；
 * - 参数不是恰好一个、参数名不对、值为空、百分号编码不完整；
 * - 整个链接含空白、控制与双向控制字符，解码后的值另外不能含格式字符（零宽、软连字符等）：它们能让显示的来源与实际内容不同；
 * - 来源只收 GitHub、https 的 git（地址过 `addressProblem(…, "remote")`）与市场 id；本地路径、插件包、`file:`、ssh 与 scp 写法一律不收；
 * - 添加市场的地址只收 https，同样过 `remote` 规则（链接是别人写的，不能让本机去连内网）；
 * - git 与市场的地址主机必须是 ASCII，预填的是解析后的规范形式（见 `remoteAddress`）。
 *
 * 无效时只给原因码；界面按码写固定的文字，不回显链接原文（原文最长 2048 字符，由外部网页决定，回显等于让它在通知里写字）。
 */

import {addressProblem} from "@notnotype/nb-plugin-format/marketplace";

import {parseSourceSpec} from "nbook/plugin-platform/shared/source-spec";
import {APP_LINK_MAX, APP_LINK_SCHEME, isAppLinkCandidate} from "nbook/shared/desktop-bridge";

/** 无效的原因码；界面文字键是 `link.invalid.<码>`。 */
export type InvalidReason =
    /** 不是 `nbook:` 开头的链接。 */
    | "not-link"
    /** 超过 `APP_LINK_MAX`。 */
    | "too-long"
    /** 链接里有空白、控制或双向控制字符，或解码后的值里有格式字符。 */
    | "invalid-chars"
    /** 链接带 `#` 片段。 */
    | "fragment"
    /** 动作不是 `install` 或 `market/add`。 */
    | "unknown-action"
    /** 参数缺了、多了、重复了、名字不对、值为空，或百分号编码不完整。 */
    | "bad-params"
    /** 来源写法认不出，或写法认得但不收这种来源（本地路径、插件包、ssh、`file:`）。 */
    | "source-rejected"
    /** 地址不是 https，带了用户名口令，或指向本机、内网。 */
    | "address-rejected";

export type PluginLink =
    /** `source` 是规范写法：GitHub 写成 `github:o/r[@sel]`，git 写成 `git+https://…[#ref]`，市场照原样。 */
    | {readonly kind: "install"; readonly source: string}
    | {readonly kind: "market-add"; readonly url: string};

export type PluginLinkResult = PluginLink | {readonly kind: "invalid"; readonly reason: InvalidReason};

const invalid = (reason: InvalidReason): {readonly kind: "invalid"; readonly reason: InvalidReason} => ({kind: "invalid", reason});

/** 解码后的值里不收的字符：控制、格式（零宽、软连字符、双向控制）、行与段分隔符、空白。 */
const VALUE_FORBIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]/u;

type Checked<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly reason: InvalidReason};
const pass = <T>(value: T): Checked<T> => ({ok: true, value});
const reject = (reason: InvalidReason): Checked<never> => ({ok: false, reason});

/**
 * 来源写法（解码后）收不收，收的话交回规范写法。按 `parseSourceSpec` 分类，把本机当作什么路径都不存在：页面不知道服务端的
 * 工作目录里有什么。规范写法带前缀（`github:`、`git+https://`），服务端解析时本地路径排在最前，只有名字恰好是 `github:o/r`
 * 的本机目录才会抢走它，网页造不出这样的目录；只写 id 的市场写法没有前缀，理论上会被同名的本机目录抢走，同样不是网页能造的。
 */
function checkInstallSource(value: string): Checked<string> {
    if (VALUE_FORBIDDEN.test(value)) return reject("invalid-chars");
    const parsed = parseSourceSpec(value, {exists: () => false});
    if (!parsed.ok) return reject("source-rejected");
    const spec = parsed.spec;
    switch (spec.kind) {
        // 本机当作什么路径都不存在时 `parseSourceSpec` 不会交回 `local`（路径一律报找不到）；留着这一支是让换了 `exists` 之后，本地路径也不会被收下。
        case "local":
            return reject("source-rejected");
        case "github":
            // Release 页面地址（`exactTag`）的语义是“按这个标签原样取”，换成 `github:o/r@标签` 会改成别的试法；它以 `https://github.com/`
            // 开头，不会撞上本机的相对路径，所以原样交回。
            return pass(spec.exactTag === true ? value.trim() : `github:${spec.repo}${spec.sel === null ? "" : `@${spec.sel}`}`);
        case "git": {
            // 按解析出的地址再判一次：`kind` 为 git 的还有 ssh、`git+file://` 与 scp 写法，都不收。
            let url: URL;
            try {
                url = new URL(spec.url);
            } catch {
                return reject("source-rejected");
            }
            if (url.protocol !== "https:") return reject("source-rejected");
            const address = remoteAddress(spec.url, url);
            return address.ok ? pass(`git+${address.value}${spec.ref === null ? "" : `#${spec.ref}`}`) : address;
        }
        case "market":
            return pass(`${spec.market === null ? "" : `${spec.market}:`}${spec.id}${spec.version === null ? "" : `@${spec.version}`}`);
    }
}

/** 地址里“协议与斜杠之后、第一个 `/`、`\`、`?`、`#` 之前”的一段：WHATWG 解析认作主机（和用户名口令）的那一段。 */
const authorityOf = (raw: string): string => raw.replace(/^[^:]*:[/\\]*/u, "").split(/[/\\?#]/u, 1)[0] ?? "";

/**
 * 远程地址收不收，收的话交回规范形式（`url.href`）：预填给用户看的是解析之后的地址，用户读到的主机就是将要连接的主机。
 * - 主机含非 ASCII 字符（西里尔同形字、全角字母）一律拒收：解析会把它们变成 punycode 或 NFKC 形式，用户看到的字与实际主机对不上；
 * - `\`、`https:/x`、大写协议这类写法经解析后与原文不同（`https://a.com\@b.com/x` 的主机是 `a.com`），所以规范后的地址要再过一遍 `remote` 规则；
 * - `remote` 规则只收 https，且不收带口令与指向本机、内网的地址。
 */
function remoteAddress(raw: string, url: URL): Checked<string> {
    if (/[^\u0000-\u007f]/u.test(authorityOf(raw))) return reject("address-rejected");
    if (addressProblem(url, "remote") !== null) return reject("address-rejected");
    const canonical = url.href;
    if (addressProblem(new URL(canonical), "remote") !== null) return reject("address-rejected");
    return pass(canonical);
}

/** 添加市场的地址（解码后）收不收，收的话交回规范形式；规则见 `remoteAddress`。 */
function checkMarketUrl(value: string): Checked<string> {
    if (VALUE_FORBIDDEN.test(value)) return reject("invalid-chars");
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return reject("address-rejected");
    }
    return remoteAddress(value, url);
}

/** 粗检没过时的原因：先看长度，再看前缀，剩下的是不收的字符。 */
function coarseReason(text: string): InvalidReason {
    if (text.length > APP_LINK_MAX) return "too-long";
    if (text.slice(0, APP_LINK_SCHEME.length).toLowerCase() !== APP_LINK_SCHEME) return "not-link";
    return "invalid-chars";
}

/** 解析一条 `nbook://` 链接；认不出时交回原因码。 */
export function parsePluginLink(text: string): PluginLinkResult {
    if (!isAppLinkCandidate(text)) return invalid(coarseReason(text));
    // 粗检放过了普通空白（壳不拒它）；链接里不该有，浏览器与系统交来的链接都已把它编码。
    if (/[\s\p{Cf}\p{Zl}\p{Zp}]/u.test(text)) return invalid("invalid-chars");
    if (text.includes("#")) return invalid("fragment");

    const rest = text.slice(APP_LINK_SCHEME.length);
    if (!rest.startsWith("//")) return invalid("unknown-action");
    const queryAt = rest.indexOf("?");
    const head = queryAt < 0 ? rest.slice(2) : rest.slice(2, queryAt);
    const query = queryAt < 0 ? "" : rest.slice(queryAt + 1);

    // 主机不区分大小写；路径结尾的一个 `/` 忽略。
    const slash = head.indexOf("/");
    const host = (slash < 0 ? head : head.slice(0, slash)).toLowerCase();
    const path = slash < 0 ? "" : head.slice(slash).replace(/\/$/u, "");
    let kind: PluginLink["kind"];
    let name: "source" | "url";
    if (host === "install" && path === "") {
        kind = "install";
        name = "source";
    } else if (host === "market" && path === "/add") {
        kind = "market-add";
        name = "url";
    } else {
        return invalid("unknown-action");
    }

    // 恰好一个参数；`&` 多出来的与重复的都拒收，免得悄悄取第一个。
    const parts = query.split("&");
    if (parts.length !== 1) return invalid("bad-params");
    const equals = parts[0]!.indexOf("=");
    if (equals < 0 || parts[0]!.slice(0, equals) !== name) return invalid("bad-params");
    let value: string;
    try {
        value = decodeURIComponent(parts[0]!.slice(equals + 1));
    } catch {
        return invalid("bad-params");
    }
    if (value === "") return invalid("bad-params");

    if (kind === "install") {
        const checked = checkInstallSource(value);
        return checked.ok ? {kind, source: checked.value} : invalid(checked.reason);
    }
    const checked = checkMarketUrl(value);
    return checked.ok ? {kind, url: checked.value} : invalid(checked.reason);
}
