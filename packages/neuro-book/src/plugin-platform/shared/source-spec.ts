/**
 * 来源写法：用户在命令行或插件页输入的那串文字（docs/specs/runtime/plugin-sources.md 输入里的“来源写法”表）。
 *
 * 只做文字到结构的解析，不联网、不读盘：本机有没有这个路径由调用方注入的 `exists` 回答，所以同一套规则在命令行（真实文件
 * 系统）与测试（给定的集合）里行为一致。按次序取第一个命中的：本地、GitHub、git、市场，都不是就 `source-invalid`。
 */

import {redactCredentials} from "@notnotype/nb-plugin-format/marketplace";
import {isPluginId} from "@notnotype/nb-runtime/plugin-manifest";

export type SourceSpec =
    /** `file`：路径以插件包的扩展名结尾（插件包），否则是文件夹。 */
    | {readonly kind: "local"; readonly path: string; readonly file: boolean}
    /**
     * `repo` 是 `owner/name`；`sel` 是 `@` 后面的版本或标签，没写为 null（装上即固定）。`exactTag` 只在粘贴的 Release 页面地址
     * （`…/releases/tag/<标签>`）上为真：`sel` 就是这个 Release 的标签，原样取，不试 `v` 前缀也不比对包说明的版本。
     */
    | {readonly kind: "github"; readonly repo: string; readonly sel: string | null; readonly exactTag?: true}
    /** `url` 是交给 git 的地址（`git+` 已去掉）；`ref` 是 `#` 后面的标签、分支或提交，没写为 null。 */
    | {readonly kind: "git"; readonly url: string; readonly ref: string | null}
    /** 市场（w00038 t04）：`market` 是 `<市场>:` 前缀，没写为 null。 */
    | {readonly kind: "market"; readonly market: string | null; readonly id: string; readonly version: string | null; /** 检查更新与一键更新用：按索引地址找市场（用户写的写法里没有它）。 */ readonly marketUrl?: string};

export type SourceSpecResult =
    /** `hint`：解析成功但值得告诉用户的一句话（例如本地路径盖住了 `o/r` 的写法）。 */
    | {readonly ok: true; readonly spec: SourceSpec; readonly hint?: string}
    | {readonly ok: false; readonly code: "source-invalid"; readonly detail: string};

export interface SourceSpecOptions {
    /** 本机有没有这个路径（文件夹或文件）。相对路径按调用方的工作目录。 */
    readonly exists: (path: string) => boolean;
    /** 插件包的扩展名，含开头的点（平台档案的 `packageExtension`）；缺省 `.zip`。 */
    readonly packageExtension?: string;
}

const DRIVE_PATH = /^[A-Za-z]:[\\/]/u;
const ABSOLUTE_PATH = /^(?:\/|\\\\)/u;
const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const REPO_NAME = "[A-Za-z0-9._-]+";
const SHORT_GITHUB = new RegExp(`^(${OWNER})/(${REPO_NAME})(?:@(.+))?$`, "u");
const SCP_GIT = /^[A-Za-z0-9._~-]+@([^:/\s]+):(?!\/\/)([^#\s]+)(?:#(.+))?$/u;
const SEL_LIMIT = 128;
/** `https://user:token@host/…`、`git+https://…`：authority 里有 `@` 就是带了凭据。ssh 的 `git@host` 是登录名，不在这里拦。 */
const HTTP_CREDENTIALS = /^(?:git\+)?https?:\/\/[^/?#]*@/iu;

const fail = (detail: string): SourceSpecResult => ({ok: false, code: "source-invalid", detail});
const ok = (spec: SourceSpec, hint?: string): SourceSpecResult => (hint === undefined ? {ok: true, spec} : {ok: true, spec, hint});

/** 版本、标签或 ref：非空、不含空白与控制字符、不太长。 */
function badRefText(text: string): boolean {
    return text === "" || text.length > SEL_LIMIT || /[\s\u0000-\u001f\u007f]/u.test(text);
}

function gitHostProblem(host: string): string | null {
    return host.startsWith("-") ? `主机不能以 - 开头：${host}` : null;
}

function parseGithub(text: string): SourceSpecResult | null {
    const prefixed = /^github:(.+)$/iu.exec(text);
    if (prefixed !== null) {
        const match = SHORT_GITHUB.exec(prefixed[1]!);
        if (match === null) return fail("github: 后面要写 owner/仓库名，可以再加 @版本，例如 github:acme/tts-plugin@1.2.0");
        return githubSpec(match[1]!, match[2]!, match[3] ?? null);
    }
    if (/^https:\/\/(?:www\.)?github\.com(?:[/?#]|$)/iu.test(text)) return parseGithubUrl(text);
    const short = SHORT_GITHUB.exec(text);
    // 带 `.` 的单段（`acme.tts`）是市场写法，不会进这里：o/r 里一定有斜杠。
    return short === null ? null : githubSpec(short[1]!, short[2]!, short[3] ?? null);
}

function githubSpec(owner: string, name: string, sel: string | null, exactTag = false): SourceSpecResult {
    if (name === "." || name === "..") return fail(`仓库名不合法：${name}`);
    if (sel !== null && badRefText(sel)) return fail(exactTag ? `Release 页面地址里的标签写得不对：${sel}` : `@ 后面的版本写得不对：${sel}`);
    return ok({kind: "github", repo: `${owner}/${name}`, sel, ...(exactTag && sel !== null ? {exactTag: true as const} : {})});
}

/** `https://github.com/o/r[@sel]` 与用户常粘贴的页面地址。`.git` 结尾的是 git 写法，轮不到这里。 */
function parseGithubUrl(text: string): SourceSpecResult | null {
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        return fail(`不是合法的地址：${text}`);
    }
    const segments = url.pathname.split("/").filter((segment) => segment !== "").map((segment) => {
        try {
            return decodeURIComponent(segment);
        } catch {
            return segment;
        }
    });
    if (segments.length < 2) return fail("GitHub 地址要写到仓库，例如 https://github.com/owner/仓库名");
    if (segments[1]!.endsWith(".git")) return null;
    const at = segments[1]!.indexOf("@");
    const owner = segments[0]!;
    const name = at < 0 ? segments[1]! : segments[1]!.slice(0, at);
    const inline = at < 0 ? null : segments[1]!.slice(at + 1);
    if (!new RegExp(`^${OWNER}$`, "u").test(owner) || !new RegExp(`^${REPO_NAME}$`, "u").test(name)) return fail(`GitHub 地址里的仓库写得不对：${segments[0]!}/${segments[1]!}`);
    const [, , area, kind, ...rest] = segments;
    if (area === undefined) return githubSpec(owner, name, inline);
    if (area === "tree") {
        return fail(`GitHub 只认 Release，要装某个分支请写 git+https://github.com/${owner}/${name}#${rest.length > 0 ? `${kind ?? ""}/${rest.join("/")}` : kind ?? "<分支>"}`);
    }
    if (area === "releases") {
        if (kind === undefined || kind === "latest") return githubSpec(owner, name, inline);
        if (kind === "tag" && rest.length > 0) return githubSpec(owner, name, rest.join("/"), true);
        if (kind === "download") return fail(`这是 Release 附件的地址，请写 github:${owner}/${name}@<标签>`);
    }
    return fail(`认不出这个 GitHub 地址；安装请写 ${owner}/${name}，指定版本再加 @版本，或粘贴 Release 页面地址`);
}

function parseGit(text: string): SourceSpecResult | null {
    const prefixed = /^git\+(.+)$/iu.exec(text);
    const body = prefixed === null ? text : prefixed[1]!;
    const hash = body.indexOf("#");
    const address = hash < 0 ? body : body.slice(0, hash);
    const ref = hash < 0 ? null : body.slice(hash + 1);
    if (ref !== null && (badRefText(ref) || ref.startsWith("-"))) return fail(`# 后面的标签、分支或提交写得不对：${ref}`);

    const scp = SCP_GIT.exec(address);
    if (scp !== null && !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//u.test(address)) {
        // 用户段以 - 开头时整串会被 git 当成选项（`-x@host:path`）。
        const problem = address.startsWith("-") ? `地址不能以 - 开头：${address}` : gitHostProblem(scp[1]!);
        return problem === null ? ok({kind: "git", url: address, ref}) : fail(problem);
    }
    const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//u.exec(address)?.[1]?.toLowerCase();
    if (scheme === undefined) {
        // `git+` 写在前面的才是 git 来源：别的文字交给后面的规则；这里能判断它想写 git 但地址不对。
        return prefixed === null ? null : fail("git+ 后面要写 https、ssh 或 file 地址，或 git@主机:路径");
    }
    const explicit = prefixed !== null;
    const accepted = scheme === "https" || scheme === "ssh" || (scheme === "file" && explicit);
    if (!accepted) {
        if (scheme === "file") return fail("本机仓库要显式写 git+file://");
        if (!explicit) return null;
        return fail(`git 来源只收 https、ssh 与 git+file://，不收 ${scheme}`);
    }
    // 不带 git+ 的 https 地址只有以 .git 结尾的才算 git 来源，其余留给别的规则（市场、认不出）。
    if (!explicit && scheme === "https" && !address.endsWith(".git")) return null;
    let url: URL;
    try {
        url = new URL(address);
    } catch {
        return fail(`不是合法的地址：${address}`);
    }
    if (scheme === "ssh" && url.password !== "") return fail(`ssh 地址里不能带口令：${redactCredentials(address)}`);
    if (scheme !== "file") {
        if (url.hostname === "") return fail(`地址里没有主机：${address}`);
        const problem = gitHostProblem(url.hostname);
        if (problem !== null) return fail(problem);
    }
    return ok({kind: "git", url: address, ref});
}

function parseMarket(text: string): SourceSpecResult | null {
    const colon = text.indexOf(":");
    const market = colon < 0 ? null : text.slice(0, colon);
    const rest = colon < 0 ? text : text.slice(colon + 1);
    if (market !== null && !/^[a-z][a-z0-9-]*$/u.test(market)) return null;
    const at = rest.indexOf("@");
    const id = at < 0 ? rest : rest.slice(0, at);
    const version = at < 0 ? null : rest.slice(at + 1);
    if (!isPluginId(id)) return null;
    if (version !== null && badRefText(version)) return fail(`@ 后面的版本写得不对：${version}`);
    return ok({kind: "market", market, id, version});
}

/** 解析一条来源写法。认不出时 `source-invalid`，`detail` 说明可以怎么写。 */
export function parseSourceSpec(input: string, options: SourceSpecOptions): SourceSpecResult {
    const text = input.trim();
    if (text === "") return fail("来源是空的");
    const extension = (options.packageExtension ?? ".zip").toLowerCase();
    const local = (path: string): SourceSpecResult => ok({kind: "local", path, file: path.toLowerCase().endsWith(extension)});

    // 1. 本地。盘符与绝对路径一看就是路径：不存在时直接报找不到，不去猜别的写法。
    if (DRIVE_PATH.test(text) || ABSOLUTE_PATH.test(text)) return options.exists(text) ? local(text) : fail(`找不到路径：${text}`);
    const exists = options.exists(text);
    if (exists) {
        const shadowed = SHORT_GITHUB.exec(text);
        return shadowed === null
            ? local(text)
            : ok({kind: "local", path: text, file: text.toLowerCase().endsWith(extension)}, `本机有这个路径，按路径安装；要装 GitHub 上的 ${shadowed[1]!}/${shadowed[2]!} 请写 github:${shadowed[1]!}/${shadowed[2]!}`);
    }
    if (/^\.{1,2}[\\/]/u.test(text) || text.toLowerCase().endsWith(extension)) return fail(`找不到路径：${text}`);

    // https 与 http 地址带用户名或口令一律拒绝（输出 4）：令牌会写进登记表。放在各来源的解析之前，说明才讲得清楚；说明里不回显它。
    if (HTTP_CREDENTIALS.test(text)) return fail(`地址里不能带用户名或口令：${redactCredentials(text)}`);

    // 2、3、4. GitHub、git、市场。git 的显式前缀先于 GitHub：`git+https://github.com/o/r` 是用户要走本机 git。
    for (const parse of [parseGit, parseGithub, parseMarket]) {
        const result = parse(text);
        if (result !== null) return result;
    }
    if (/^https?:\/\//iu.test(text)) {
        return fail("认不出这个地址：GitHub 请写 owner/仓库名 或 Release 页面地址；别的 git 服务请写 git+https://…#标签，或以 .git 结尾的 https 地址");
    }
    return fail("认不出这个来源：可以写本机的文件夹或 .zip 插件包、GitHub 的 owner/仓库名[@版本]、git+https://…[#标签]，或市场里的插件 id");
}
