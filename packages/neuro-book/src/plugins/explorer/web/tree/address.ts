/**
 * 资源管理器里的地址运算：树的键、展开集合、选择都用完整地址（`project://a/b`、`sessions://s1/home/a.md`）。前缀判断按段边界，
 * `a/b` 不是 `a/bc` 的前缀；方案根（路径为空）是同方案全部地址的前缀。
 *
 * 这里只做写法上的运算，对本地方案与挂载方案一视同仁；要按方案种类分开处理的（选合同、订阅单位）用 `parseFileAddress`。
 */

import {parseAddress, parseFileAddress, pathProblem} from "nbook/plugins/files/shared/contracts";
import type {Address} from "nbook/plugins/files/shared/contracts";

function parsed(address: string): Address {
    const result = parseAddress(address);
    if (!result.ok) throw new RangeError(result.detail);
    return result.address;
}

function format(address: Address): string {
    return `${address.scheme}://${address.path}`;
}

export function rootAddress(scheme: string): string {
    return `${scheme}://`;
}

export function schemeOf(address: string): string {
    return parsed(address).scheme;
}

/** 方案根下的相对路径；根本身是空字符串。 */
export function pathOf(address: string): string {
    return parsed(address).path;
}

export function addressOf(scheme: string, path: string): string {
    return format({scheme, path});
}

/** 父目录地址；方案根没有父目录。 */
export function parentAddress(address: string): string | null {
    const {scheme, path} = parsed(address);
    if (path === "") return null;
    const slash = path.lastIndexOf("/");
    return format({scheme, path: slash < 0 ? "" : path.slice(0, slash)});
}

export function childAddress(directory: string, name: string): string {
    const {scheme, path} = parsed(directory);
    const child = path === "" ? name : `${path}/${name}`;
    if (name === "" || name.includes("/") || pathProblem(child) !== null) throw new RangeError(`${JSON.stringify(name)} 不是 ${directory} 下的单个目录项名`);
    return format({scheme, path: child});
}

export function nameOf(address: string): string {
    const {path} = parsed(address);
    return path.slice(path.lastIndexOf("/") + 1);
}

/** 地址在方案根下第几层：根是 0，挂载方案的挂载点是 1。 */
export function depthOf(address: string): number {
    const {path} = parsed(address);
    return path === "" ? 0 : path.split("/").length;
}

/** `address` 是 `prefix` 本身或它的后代。 */
export function isWithin(address: string, prefix: string): boolean {
    const target = parsed(address);
    const base = parsed(prefix);
    if (target.scheme !== base.scheme) return false;
    return base.path === "" || target.path === base.path || target.path.startsWith(`${base.path}/`);
}

/** 把 `address` 里的 `from` 前缀换成 `to`；不在 `from` 之下时原样返回。 */
export function rebase(address: string, from: string, to: string): string {
    if (!isWithin(address, from)) return address;
    const target = parsed(address);
    const base = parsed(from);
    const rest = target.path.slice(base.path.length);
    const next = parsed(to);
    const path = next.path === "" ? rest.replace(/^\//u, "") : `${next.path}${rest}`;
    return format({scheme: next.scheme, path});
}

/**
 * 搬运单位（docs/specs/workspace/files.md：不跨根搬运）：移动、复制、粘贴只在同一单位里。本地方案是整个根，挂载方案是一个
 * 挂载点（虚拟根自己算一个单位，里面只有挂载点）。
 */
export function transferUnitOf(address: string): string {
    const parsedAddress = parseFileAddress(address);
    if (!parsedAddress.ok) throw new RangeError(parsedAddress.detail);
    const target = parsedAddress.address;
    return target.kind === "local" ? `${target.resource.scheme}://` : `${target.scheme}://${target.mount}`;
}
