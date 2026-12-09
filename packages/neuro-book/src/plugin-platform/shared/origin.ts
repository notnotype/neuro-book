/**
 * 来源记录：登记表里每个第三方插件“目标版本是从哪里装的”（docs/specs/runtime/plugin-install.md 的“术语”，类型取舍见
 * w00038 t03 计划 3.3）。登记表读它、插件列表交给窗口也用它，所以放在两端都能引的 `shared/`。
 *
 * 来源只记目标版本的：从 GitHub 装了 1.0 再从文件夹装 1.1，之后按本地处理，不再查更新。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

/**
 * 四种来源。几个种类都不写 `additionalProperties: false`：以后给某一种加字段（例如 Release 的上传者）时，旧构建读到的
 * 仍是这一种，多出来的字段原样留在对象里，旧构建写回登记表时一并带回。
 */
export const OriginSchema = Type.Union([
    /** 文件夹或插件包；`path` 是装时的源路径，拖入的没有路径为 null。 */
    Type.Object({kind: Type.Literal("local"), path: Type.Union([Type.String(), Type.Null()]), file: Type.Boolean()}),
    Type.Object({kind: Type.Literal("github"), repo: Type.String({minLength: 1}), tag: Type.String({minLength: 1}), sha256: Type.String({minLength: 1})}),
    /** `ref` 是装时解析到的标签、分支或提交。 */
    Type.Object({kind: Type.Literal("git"), url: Type.String({minLength: 1}), ref: Type.String({minLength: 1}), commit: Type.String({minLength: 1})}),
    /** 市场（t04）；`market` 是索引地址。 */
    Type.Object({kind: Type.Literal("market"), market: Type.String({minLength: 1}), sha256: Type.String({minLength: 1})}),
]);

export type Origin = Static<typeof OriginSchema>;

/** 来源不明时的取值：不查更新，也就是按本地处理。 */
export const UNKNOWN_ORIGIN: Origin = Object.freeze({kind: "local", path: null, file: false});

/**
 * 读登记表里的 `origin`：认得的种类原样交回，认不出的（更新的版本加的种类、手改坏的形状）按本地处理。
 *
 * 登记表的读取是“整表通过校验，或整表不可用”（`backend/record.ts` 的 `readRecord`），而一个插件的来源写法认不出，不该让所有
 * 第三方插件一起不加载。所以登记表的 TypeBox 校验里 `origin` 只写 `Type.Unknown()`、其余字段照常严格，校验之后再经本函数
 * 逐项收窄：这一项的宽容不放宽别的字段。代价：旧构建读到新种类、再写回登记表时，这一项会变成本地，之后不再查更新；
 * 安装目录与启停不受影响。
 */
export function readOrigin(value: unknown): Origin {
    return Value.Check(OriginSchema, value) ? value : UNKNOWN_ORIGIN;
}

/**
 * 装的来源与已装的来源是不是“来源变了”（plugin-sources 输出 11 的提醒）：种类不同，或同种里指向另一个地方（另一个仓库、
 * 另一个 git 地址、另一个市场）。同一仓库的另一个标签、本地路径换了都不算：升级本来就换标签，开发者常常从不同目录构建。
 */
export function originSourceChanged(from: Origin, to: Origin): boolean {
    if (from.kind !== to.kind) return true;
    switch (from.kind) {
        case "local": return false;
        case "github": return from.repo !== (to as typeof from).repo;
        case "git": return from.url !== (to as typeof from).url;
        case "market": return from.market !== (to as typeof from).market;
    }
}
