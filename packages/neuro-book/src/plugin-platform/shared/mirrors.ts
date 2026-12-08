/**
 * 镜像表：一张地址前缀替换表（docs/specs/runtime/plugin-sources.md 的“术语”与输出 3、4）。设置项在应用侧声明（只在用户层），
 * 形状、校验与替换写在这里，服务端与命令行读到同一份结果。
 *
 * 镜像对插件的一切下载与查询生效，所以经它取得的 sha256 只防传输损坏，不防镜像作恶；这条说明由界面负责写出。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {addressProblem} from "./address";

/** 条数与单条文字的上限：设置文件里的镜像表由用户手写，不让它无限长。 */
export const MAX_MIRRORS = 20;
export const MAX_MIRROR_TEXT = 512;

export const MirrorSchema = Type.Object({
    from: Type.String({minLength: 1, maxLength: MAX_MIRROR_TEXT}),
    to: Type.String({minLength: 1, maxLength: MAX_MIRROR_TEXT}),
});

/**
 * 设置项 `<插件>/mirrors` 的 schema：条数在这里就卡住，设置窗口的列表到界时停用“添加”。表单里字段的标题取 `x-form.label`
 * （文字值，可以是文字引用）；平台这一层不认识应用的文案目录，所以由声明设置项的应用传入，不传时表单显示键名。
 */
export function mirrorsSchema(labels: {readonly from?: unknown; readonly to?: unknown} = {}) {
    const field = (label: unknown) => Type.String({minLength: 1, maxLength: MAX_MIRROR_TEXT, ...(label === undefined ? {} : {"x-form": {label}})});
    return Type.Array(Type.Object({from: field(labels.from), to: field(labels.to)}), {maxItems: MAX_MIRRORS});
}

export const MirrorsSchema = mirrorsSchema();

export type Mirror = Static<typeof MirrorSchema>;

/** 一条镜像不合格的原因，合格时返回 null。`to` 是用户亲手写的地址：https，或回环与私网地址的 http。 */
export function mirrorProblem(value: unknown): string | null {
    if (typeof value !== "object" || value === null) return "不是 {from, to} 对象";
    const {from, to} = value as {from?: unknown; to?: unknown};
    if (typeof from !== "string" || from === "") return "from 要是非空文字";
    if (typeof to !== "string" || to === "") return "to 要是非空文字";
    if (from.length > MAX_MIRROR_TEXT || to.length > MAX_MIRROR_TEXT) return `from 与 to 各至多 ${String(MAX_MIRROR_TEXT)} 个字符`;
    let target: URL;
    try {
        target = new URL(to);
    } catch {
        return "to 不是合法的地址";
    }
    return addressProblem(target, "user");
}

export interface IgnoredMirror {
    /** 在原数组里的下标；超过条数上限的项下标也是它自己的。 */
    readonly index: number;
    readonly reason: string;
}

export interface ReadMirrors {
    readonly mirrors: ReadonlyArray<Mirror>;
    /** 被忽略的项与原因：调用方写一条诊断，不让整张表作废。 */
    readonly ignored: ReadonlyArray<IgnoredMirror>;
}

/**
 * 读设置里的镜像表：至多取前 `MAX_MIRRORS` 条，不合格的项忽略。接受任意值（设置层已按 schema 校验，这里再收一道：
 * 项目层写不进来，但手改的用户设置文件、以后改过的 schema 都可能给出别的形状）。
 */
export function readMirrors(value: unknown): ReadMirrors {
    if (!Array.isArray(value)) return {mirrors: [], ignored: value === undefined || value === null ? [] : [{index: 0, reason: "镜像表要是数组"}]};
    const mirrors: Mirror[] = [];
    const ignored: IgnoredMirror[] = [];
    value.forEach((item: unknown, index) => {
        if (index >= MAX_MIRRORS) {
            ignored.push({index, reason: `超过 ${String(MAX_MIRRORS)} 条的上限`});
            return;
        }
        const problem = mirrorProblem(item);
        if (problem === null) mirrors.push({from: (item as Mirror).from, to: (item as Mirror).to});
        else ignored.push({index, reason: problem});
    });
    return {mirrors, ignored};
}

/**
 * 给一个地址选镜像：在还没用过的项里取 `from` 是地址前缀的最长的一个（相同长度取靠前的），交回替换后的地址与它的下标；没有
 * 命中交回 null。`used` 由一次下载的各跳共用：同一次下载里每个前缀至多替换一次，镜像把地址改成还带着同一前缀的形式时不会无限
 * 套下去。
 */
export function pickMirror(url: string, mirrors: ReadonlyArray<Mirror>, used: ReadonlySet<number>): {readonly index: number; readonly url: string} | null {
    let best = -1;
    mirrors.forEach((mirror, index) => {
        if (used.has(index) || !url.startsWith(mirror.from)) return;
        if (best < 0 || mirror.from.length > mirrors[best]!.from.length) best = index;
    });
    if (best < 0) return null;
    const mirror = mirrors[best]!;
    return {index: best, url: `${mirror.to}${url.slice(mirror.from.length)}`};
}
