/**
 * 资源地址 `方案://路径`（docs/specs/workspace/resources.md 的“输入与前置条件”）：浏览器与后端共用的纯函数。
 *
 * 路径是方案根下的相对路径，段之间用 `/`；地址里不出现服务端绝对路径。这里只做与平台无关的规则，Windows 宿主另拒绝的
 * 写法（含 `:` 的段、UNC、设备名）由提供者按宿主判定。
 */

/** 本应用已有提供者的方案；其它方案随各自的使用方加入。 */
export const SCHEMES = ["project", "user"] as const;
export type Scheme = (typeof SCHEMES)[number];

export interface Resource {
    readonly scheme: Scheme;
    /** 相对方案根，空字符串是根本身。 */
    readonly path: string;
}

export type ParsedResource = {readonly ok: true; readonly resource: Resource} | {readonly ok: false; readonly code: "invalid-address" | "unknown-scheme"; readonly detail: string};

/** 编码后路径的字节上限。 */
export const MAX_PATH_BYTES = 4096;

const SCHEME_PATTERN = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/su;
/** 第一段像盘符（`C:`、`C:notes.md`）：在 Windows 上会被当作另一个盘的路径。 */
const DRIVE_PATTERN = /^[A-Za-z]:/u;

export function parseResource(address: string): ParsedResource {
    const parsed = parseAddress(address);
    if (!parsed.ok) return parsed;
    const {scheme, path} = parsed.address;
    return isScheme(scheme) ? {ok: true, resource: {scheme, path}} : {ok: false, code: "unknown-scheme", detail: `没有方案 ${scheme}://`};
}

/** 全局地址：方案名不限于本应用已知的两个，存不存在由服务端的方案注册表判定（docs/specs/workspace/resources.md）。 */
export interface Address {
    readonly scheme: string;
    readonly path: string;
}

export type ParsedAddress = {readonly ok: true; readonly address: Address} | {readonly ok: false; readonly code: "invalid-address"; readonly detail: string};

/** 只按写法解析：方案名的形状与路径规则同 `parseResource`，不核对方案是否存在。服务端的文件服务与 Agent 用它。 */
export function parseAddress(address: string): ParsedAddress {
    const match = SCHEME_PATTERN.exec(address);
    if (match === null) return {ok: false, code: "invalid-address", detail: `${address} 不是“方案://路径”形式的资源地址`};
    const problem = pathProblem(match[2] as string);
    return problem === null ? {ok: true, address: {scheme: match[1] as string, path: match[2] as string}} : {ok: false, code: "invalid-address", detail: `${address}：${problem}`};
}

/**
 * `pathProblem` 的结构规则写成 JSON Schema 的 `pattern`，给持久化记录里存相对路径的字段用：记录被外部改坏时 Storage 按
 * schema 判为损坏并保护原件，不把非法路径交给地址运算。字节上限正则表达不了，字段另配 `maxLength: MAX_PATH_BYTES`
 * （按字符数，比字节宽松），读出后仍要经 `parseResource`。
 */
export const RESOURCE_PATH_PATTERN = "^(?:(?![A-Za-z]:)(?!\\.{1,2}(?:/|$))[^/\\\\\\u0000]+(?:/(?!\\.{1,2}(?:/|$))[^/\\\\\\u0000]+)*)?$";

/** 全局地址（任意合法写法的方案加 `RESOURCE_PATH_PATTERN` 的路径）写成 JSON Schema 的 `pattern`：持久化记录里存地址的字段用。 */
export const ADDRESS_PATTERN = `^[a-z][a-z0-9+.-]*://${RESOURCE_PATH_PATTERN.slice(1)}`;

/** 相对路径不合法的原因；合法为 `null`。 */
export function pathProblem(path: string): string | null {
    if (path === "") return null;
    if (new TextEncoder().encode(path).length > MAX_PATH_BYTES) return `路径超过 ${String(MAX_PATH_BYTES)} 字节`;
    if (path.includes("\0")) return "路径含 NUL";
    if (path.includes("\\")) return "路径含反斜杠";
    const segments = path.split("/");
    if (segments.some((segment) => segment === "")) return "路径含空段（开头、结尾或连续的 /）";
    if (segments.some((segment) => segment === "." || segment === "..")) return "路径含 . 或 .. 段";
    if (DRIVE_PATTERN.test(segments[0] as string)) return "路径以盘符开头";
    return null;
}

export function formatResource(resource: Resource): string {
    return `${resource.scheme}://${resource.path}`;
}

/** 父目录；根的父目录是 `null`。 */
export function parentOf(resource: Resource): Resource | null {
    if (resource.path === "") return null;
    const slash = resource.path.lastIndexOf("/");
    return {scheme: resource.scheme, path: slash < 0 ? "" : resource.path.slice(0, slash)};
}

/** 最后一段名字；根是空字符串。 */
export function basenameOf(resource: Resource): string {
    return resource.path.slice(resource.path.lastIndexOf("/") + 1);
}

/** 在目录下接一个子项名；名字必须是单个合法的段。 */
export function joinResource(directory: Resource, name: string): Resource {
    const path = directory.path === "" ? name : `${directory.path}/${name}`;
    if (name === "" || name.includes("/") || pathProblem(path) !== null) throw new RangeError(`${JSON.stringify(name)} 不是 ${formatResource(directory)} 下的单个目录项名`);
    return {scheme: directory.scheme, path};
}

function isScheme(value: string): value is Scheme {
    return (SCHEMES as ReadonlyArray<string>).includes(value);
}

/**
 * 浏览器里能打开的地址（docs/specs/workspace/resources.md 的“浏览器访问已注册的方案”）：`project://`、`user://` 是本地方案，
 * 其它合法写法的方案是挂载方案，存不存在由服务端的方案表判定。`Resource` 只表示本地方案；接受挂载方案的地方用这个联合类型并按
 * `kind` 穷举，不留“不是 project 就是 user”的缺省（否则 `sessions://` 的地址会被当成 `user://` 读写）。
 *
 * 挂载方案的 `path` 是方案根下的完整路径（第一段是挂载点），`mount` 是那一段，方案根本身两者都为空字符串。
 */
export type FileAddress =
    | {readonly kind: "local"; readonly resource: Resource}
    | {readonly kind: "mounted"; readonly scheme: string; readonly mount: string; readonly path: string};

export type ParsedFileAddress = {readonly ok: true; readonly address: FileAddress} | {readonly ok: false; readonly code: "invalid-address"; readonly detail: string};

/** 只校验写法；`projects://` 只在服务端，浏览器没有它的合同，按挂载方案对待，由服务端答“没有这个方案”。 */
export function parseFileAddress(address: string): ParsedFileAddress {
    const parsed = parseAddress(address);
    if (!parsed.ok) return parsed;
    const {scheme, path} = parsed.address;
    if (isScheme(scheme)) return {ok: true, address: {kind: "local", resource: {scheme, path}}};
    const slash = path.indexOf("/");
    return {ok: true, address: {kind: "mounted", scheme, mount: slash < 0 ? path : path.slice(0, slash), path}};
}

export function formatFileAddress(address: FileAddress): string {
    return address.kind === "local" ? formatResource(address.resource) : `${address.scheme}://${address.path}`;
}

/** 订阅变更的单位：本地方案是整个根，挂载方案是一个挂载点。 */
export type WatchUnit = {readonly kind: "local"; readonly scheme: Scheme} | {readonly kind: "mounted"; readonly scheme: string; readonly mount: string};

/** 地址所在的订阅单位；挂载方案的根（虚拟目录）没有，它的变化按根订阅（`watchRoot`）。 */
export function watchUnitOf(address: FileAddress): WatchUnit | null {
    if (address.kind === "local") return {kind: "local", scheme: address.resource.scheme};
    return address.mount === "" ? null : {kind: "mounted", scheme: address.scheme, mount: address.mount};
}

/** 订阅单位的键：同一单位的订阅共用一条远程订阅。 */
export function watchUnitKey(unit: WatchUnit): string {
    return unit.kind === "local" ? `${unit.scheme}://` : `${unit.scheme}://${unit.mount}`;
}
