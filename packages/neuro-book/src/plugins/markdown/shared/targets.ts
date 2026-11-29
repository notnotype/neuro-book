/**
 * 引用的目标（docs/specs/workspace/markdown-dialect.md 输出 18、27）：链接、图片与 Composer 里引用的目标归哪一类、指向作品里的
 * 哪个文件。编辑器、展示器与 Composer 都按这里判断显示成什么；写回的地址不变，这里只读。
 */

import {classifyScheme, decodeTarget, lastSegment, pathPart, schemeOf} from "@notnotype/nb-markdown";

import {isBuiltinMountedScheme, parseAddress, parseFileAddress} from "nbook/plugins/files/shared/contracts";

/**
 * `work` 作品里的文件；`user` 用户资产；`mounted` 挂载方案里的文件（`sessions://` 等，docs/specs/workspace/resources.md 的“浏览器
 * 访问已注册的方案”，只认内置的几个，见 `isBuiltinMountedScheme`）；`attachment` Composer 的会话附件；`external` 外部链接；`other`
 * 别的方案（旧应用的 `chapter://`、Agent 的 `session://` 等相对地址）与解析不了的。
 */
export type TargetKind = "work" | "user" | "mounted" | "attachment" | "external" | "other";

/** 指向一个文件的几类：编辑器能打开、图片能取字节。 */
export function isFileTarget(kind: TargetKind): kind is "work" | "user" | "mounted" {
    return kind === "work" || kind === "user" || kind === "mounted";
}

export interface Target {
    readonly kind: TargetKind;
    /** 指向文件的几类（`isFileTarget`）是解析出的地址；解析出根以外或不合法时为 null（不显示，输出 18）。 */
    readonly address: string | null;
    /** 显示与取图标用的文件名：路径的最后一段（解码后）；没有路径时为空字符串。 */
    readonly name: string;
}

/** 按 `/` 拼出的段解析 `.` 与 `..`；越出根时为 null。 */
function normalized(segments: ReadonlyArray<string>): string | null {
    const out: string[] = [];
    for (const segment of segments) {
        if (segment === "" || segment === ".") continue;
        if (segment === "..") {
            if (out.length === 0) return null;
            out.pop();
            continue;
        }
        out.push(segment);
    }
    return out.join("/");
}

/** 合法的地址，否则为 null。 */
function addressAt(scheme: string, path: string | null): string | null {
    if (path === null) return null;
    const address = `${scheme}://${path}`;
    return parseAddress(address).ok ? address : null;
}

const kindOf = (scheme: string): "work" | "user" | "mounted" => (scheme === "project" ? "work" : scheme === "user" ? "user" : "mounted");


/** 会话附件在 `session://` 下的目录（docs/specs/agent/resources.md；Composer 的附件，workspace/markdown-dialect.md）。 */
const ATTACHMENTS_PATH = "attachments/";
const SESSION_ATTACHMENT = /^[^/]+\/home\/attachments\/[^/]+$/u;

/**
 * 归类并解析一个目标。`base` 是目标所在文件的地址（编辑器里的文档）；没有所在文件时（Composer、展示器）为 null，这时以 `/`
 * 开头的按作品根解析，相对地址无从解析，归为 `other`。
 */
export function classifyTarget(target: string, base: string | null): Target {
    const scheme = schemeOf(target);
    const path = pathPart(target);
    if (scheme !== undefined) {
        // 外部链接按包的缺省规则判，两个宿主下同一个链接分类一致；文件与附件的方案是 NeuroBook 的。
        if (classifyScheme(target).kind === "external") return {kind: "external", address: null, name: ""};
        // 方案名不分大小写（与下面的 `project`、`user` 一致），只比较方案之后的部分。
        const rest = path.slice(path.indexOf("://") + 3);
        if (scheme === "session" && rest.startsWith(ATTACHMENTS_PATH)) return {kind: "attachment", address: null, name: lastSegment(rest.slice(ATTACHMENTS_PATH.length))};
        // 附件写全局地址（docs/specs/agent/sessions.md 的“附件”），`fork` 之后还指向原来的文件。
        if (scheme === "sessions" && SESSION_ATTACHMENT.test(rest)) return {kind: "attachment", address: null, name: rest.slice(rest.lastIndexOf("/") + 1)};
        // 方案名取小写，路径解码并解析 `.`、`..`。
        if (scheme !== "project" && scheme !== "user" && !isBuiltinMountedScheme(scheme)) return {kind: "other", address: null, name: ""};
        if (path.slice(scheme.length, scheme.length + 3) !== "://") return {kind: "other", address: null, name: ""};
        return {kind: kindOf(scheme), address: addressAt(scheme, normalized(decodeTarget(rest).split("/"))), name: lastSegment(rest)};
    }
    // 不带方案：以 `/` 开头的按根，否则按所在文件的目录（输出 18）。根是所在文件的方案：`user://` 下是用户资产根；挂载方案的根是
    // 所在的挂载点（`sessions://<id>/`），引用越不出它，与 Files 不跨挂载点读写一致。没有所在文件时按作品根。
    const parsedBase = base === null ? null : parseFileAddress(base);
    const at = parsedBase?.ok === true ? parsedBase.address : null;
    const segments = decodeTarget(path).split("/");
    const root = at === null ? "project" : at.kind === "local" ? at.resource.scheme : at.scheme;
    // 根之下的前缀段（挂载方案是挂载点那一段）与所在文件在根下的目录。
    const [prefix, directory] = at === null
        ? [[], []]
        : at.kind === "local"
            ? [[], at.resource.path.split("/").slice(0, -1)]
            : [[at.mount], at.path.split("/").slice(1, -1)];
    const within = (rest: string | null): string | null => (rest === null ? null : addressAt(root, [...prefix, ...(rest === "" ? [] : [rest])].join("/")));
    if (path.startsWith("/")) return {kind: kindOf(root), address: within(normalized(segments)), name: lastSegment(path)};
    if (at === null) return {kind: "other", address: null, name: lastSegment(path)};
    return {kind: kindOf(root), address: within(normalized([...directory, ...segments])), name: lastSegment(path)};
}

/**
 * 文件写进链接时的地址：路径里的 `%`、`#`、`?` 按百分号编码，读回时（`classifyTarget` 去掉查询与片段、再解码）仍是同一个文件。
 * 外部链接与不是 `方案://` 形状的原样：那里的 `#`、`?` 本来就是片段与查询。
 */
export function encodeFileTarget(target: string): string {
    const scheme = schemeOf(target);
    if (scheme !== undefined && !isFileTarget(classifyTarget(target, null).kind)) return target;
    const prefix = scheme === undefined ? "" : `${scheme}://`;
    const path = target.slice(prefix.length === 0 ? 0 : target.indexOf("://") + 3);
    return `${prefix}${path.replace(/[%#?]/gu, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
