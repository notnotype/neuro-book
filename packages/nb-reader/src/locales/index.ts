/**
 * nb-reader 自带的目录（docs/specs/ui/i18n.md 的“目录与键”）。写成 `.ts` 模块而不是 JSON：消费方没开 `resolveJsonModule`，
 * 从包源码导入 JSON 会让它们的类型检查失败。
 *
 * 注入翻译端口的宿主在引导时按命名空间 `nb-reader`、源语言 `zh-CN` 登记这份目录；没有宿主注入时，本包的 Vue 层用它与
 * nb-ui 的目录建缺省端口（`src/vue/text.ts`）。
 *
 * 目录属于核心一侧（`boundary.test.ts` 不许核心引 nb-ui），所以这里不用 nb-ui 的 `Catalog` 类型，写一个结构相同的本地类型；
 * 宿主把 `NB_READER_CATALOGS` 交给 nb-ui 时按结构赋值即可。
 */

import enUS from "./en-US";
import zhCN from "./zh-CN";

/** 一种语言的目录：键到文字，值也可以是嵌套对象（键用 `.` 连起来）。结构与 nb-ui 的 `Catalog` 相同。 */
export interface ReaderCatalog {
    readonly [key: string]: string | ReaderCatalog;
}

export const NB_READER_NAMESPACE = "nb-reader";

/** 源语言；宿主登记目录时用。 */
export const NB_READER_SOURCE_LOCALE = "zh-CN";

export const NB_READER_CATALOGS: Readonly<Record<string, ReaderCatalog>> = {"zh-CN": zhCN, "en-US": enUS};
