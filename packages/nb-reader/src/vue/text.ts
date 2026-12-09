/**
 * 组件取文字（docs/specs/ui/i18n.md）：读宿主注入的翻译端口，本包目录的键绑定命名空间 `nb-reader`、按源语言目录核对。
 *
 * 端口从哪来，按先后：
 * 1. 宿主注入的端口（nb-ui 的 `TEXT_PORT_KEY`）。宿主要登记本包目录（`@notnotype/nb-reader/locales`），语言以它为准。
 * 2. 没有注入时，提供方（调用 `provideReaderText` 的根组件，例如宿主页面或 Lab 夹具）按自己给的 `locale`（缺省 zh-CN）建
 *    nb-ui 的缺省端口并 provide：子组件、嵌套的 nb-ui 控件拿到同一个。
 * 3. 部件脱离提供方单独挂载、上面也没有注入时，用 nb-ui 的缺省端口，语言 zh-CN。
 *
 * 缺省端口的目录是所有已导入共享包登记的（nb-ui 的 `registerDefaultCatalog`）：本模块导入时登记本包目录，用到本包部件就会导入它。
 */

import type {Ref} from "vue";

import {textRef} from "@notnotype/nb-ui/text";
import type {Text, TextParams, TextRef} from "@notnotype/nb-ui/text";
import {provideDefaultText, registerDefaultCatalog, useText} from "@notnotype/nb-ui/text-port";
import type {TextPort} from "@notnotype/nb-ui/text-port";

import {NB_READER_CATALOGS, NB_READER_NAMESPACE, NB_READER_SOURCE_LOCALE} from "../locales";
import type zhCN from "../locales/zh-CN";

registerDefaultCatalog(NB_READER_NAMESPACE, NB_READER_CATALOGS, NB_READER_SOURCE_LOCALE);

/** i18next 的复数形后缀：目录里写 `<键>_one`、`<键>_other`，引用写 `<键>` 加 `count` 参数。 */
type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";

type WithoutPlural<Key extends string> = Key extends `${infer Base}_${PluralSuffix}` ? Base : Key;

/** 目录推出的键：嵌套对象展开成点号路径，复数形归到不带后缀的键。 */
type CatalogKey<Source, Prefix extends string = ""> = {
    [Key in keyof Source & string]: Source[Key] extends string ? WithoutPlural<`${Prefix}${Key}`> : CatalogKey<Source[Key], `${Prefix}${Key}.`>;
}[keyof Source & string];

/** 本包目录里的键，按源语言（中文）目录核对，写错编译不过。 */
export type ReaderTextKey = CatalogKey<typeof zhCN>;

/** 本包目录里一条文字的引用；带数量的写 `count`。 */
export function readerRef(key: ReaderTextKey, params?: TextParams): TextRef {
    return textRef(key, params, NB_READER_NAMESPACE);
}

export type ReaderTextApi = {
    /** 当前语言；格式化数字与时间时用。 */
    locale: Readonly<Ref<string>>;
    /** 本包目录里的一条。 */
    t: (key: ReaderTextKey, params?: TextParams) => string;
    /** 宿主给的文字值。 */
    text: (value: Text) => string;
};

function textApi(port: TextPort): ReaderTextApi {
    return {locale: port.locale, t: (key, params) => port.t(readerRef(key, params)), text: (value) => port.t(value)};
}

/**
 * 提供方在 `setup` 里调用：有注入的端口就用它；没有时按 `locale` 建缺省端口并 provide 给子树（nb-ui 的 `provideDefaultText`）。
 * 返回提供方自己用的文字函数（Vue 的 `inject` 只看祖先，提供方自己调用 `useReaderText` 拿不到它 provide 的端口）。
 */
export function provideReaderText(locale: () => string | undefined): ReaderTextApi {
    return textApi(provideDefaultText(locale));
}

/** 部件在 `setup` 里调用。读注入的组件要在同名 `.md` 里声明 `state:inject`。 */
export function useReaderText(): ReaderTextApi {
    return textApi(useText());
}
