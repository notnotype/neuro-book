/**
 * 文档地址的运算：前缀按段边界判断，`a/b` 不是 `a/bc` 的前缀；方案根（路径为空）是同方案全部地址的前缀。地址可以是本地方案，
 * 也可以是挂载方案（`sessions://` 等）：运算只看方案名与方案根下的路径，不区分两者。
 */

import {parseAddress, parseFileAddress, watchUnitKey, watchUnitOf} from "nbook/plugins/files/shared/contracts";
import type {Address, FileAddress, WatchUnit} from "nbook/plugins/files/shared/contracts";

/** 方案名与方案根下的路径；地址不合法时抛错（进编辑器的地址都已在入口核对过）。 */
export function addressOf(address: string): Address {
    const parsed = parseAddress(address);
    if (!parsed.ok) throw new RangeError(parsed.detail);
    return parsed.address;
}

export function fileAddressOf(address: string): FileAddress {
    const parsed = parseFileAddress(address);
    if (!parsed.ok) throw new RangeError(parsed.detail);
    return parsed.address;
}

/** 地址所在的订阅单位与它的键；挂载方案的根（虚拟目录）没有，为 null。 */
export function unitOf(address: string): {readonly unit: WatchUnit; readonly key: string} | null {
    const unit = watchUnitOf(fileAddressOf(address));
    return unit === null ? null : {unit, key: watchUnitKey(unit)};
}

/** 方案名加方案根下的路径拼成地址。 */
export function addressAt(scheme: string, path: string): string {
    return `${scheme}://${path}`;
}

/** `address` 是 `prefix` 本身或它的后代。 */
export function isWithin(address: string, prefix: string): boolean {
    const target = addressOf(address);
    const base = addressOf(prefix);
    if (target.scheme !== base.scheme) return false;
    return base.path === "" || target.path === base.path || target.path.startsWith(`${base.path}/`);
}

/** 把 `address` 里的 `from` 前缀换成 `to`；不在 `from` 之下时原样返回。 */
export function rebase(address: string, from: string, to: string): string {
    if (!isWithin(address, from)) return address;
    const rest = addressOf(address).path.slice(addressOf(from).path.length);
    const next = addressOf(to);
    return addressAt(next.scheme, next.path === "" ? rest.replace(/^\//u, "") : `${next.path}${rest}`);
}

/** 正文按 UTF-8 编码后的 SHA-256（十六进制），与 Files 的磁盘基线同一算法。 */
export async function textHash(text: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 地址的最后一段：标签与提示里的文件名。 */
export function nameOf(address: string): string {
    const path = address.replace(/^[a-z][a-z0-9+.-]*:\/\//u, "");
    return path.slice(path.lastIndexOf("/") + 1) || address;
}
