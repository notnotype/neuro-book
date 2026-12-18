/**
 * 工作台界面的文字。目录在 `locales/`，键按源语言（中文）目录核对。
 *
 * Cosmos 自己就是宿主，但只有两种语言、没有运行中切换，所以用 nb-ui 的缺省端口：根组件按语言建一个，
 * 子组件与嵌套的共享组件（nb-ui、nb-markdown）拿同一个。
 */

import {NB_MARKDOWN_CATALOGS, NB_MARKDOWN_NAMESPACE, NB_MARKDOWN_SOURCE_LOCALE} from "@notnotype/nb-markdown/locales";
import type {TextParams, TextRef} from "@notnotype/nb-ui/text";
import {provideDefaultText, registerDefaultCatalog, useText} from "@notnotype/nb-ui/text-port";
import type {TextPort} from "@notnotype/nb-ui/text-port";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

const NAMESPACE = "cosmos.workbench-shell";

registerDefaultCatalog(NAMESPACE, {"zh-CN": zhCN, "en-US": enUS});
registerDefaultCatalog(NB_MARKDOWN_NAMESPACE, NB_MARKDOWN_CATALOGS, NB_MARKDOWN_SOURCE_LOCALE);

export type CosmosLocale = "zh-CN" | "en-US";

type CatalogKey<Source, Prefix extends string = ""> = {
    [Key in keyof Source & string]: Source[Key] extends string ? `${Prefix}${Key}` : CatalogKey<Source[Key], `${Prefix}${Key}.`>;
}[keyof Source & string];

export type CosmosTextKey = CatalogKey<typeof zhCN>;

export interface CosmosText {
    readonly locale: CosmosLocale;
    t(key: CosmosTextKey, params?: TextParams): string;
    /** 相对时间（“12 分钟前”）。 */
    ago(thenMs: number, nowMs: number): string;
}

/** 不在组件里时（状态层发通知）交出文字引用，由显示它的组件按当前语言翻。 */
export function cosmosRef(key: CosmosTextKey, params?: TextParams): TextRef {
    return {kind: "text", ns: NAMESPACE, key, ...(params === undefined ? {} : {params})};
}

function api(port: TextPort): CosmosText {
    const locale: CosmosLocale = port.locale.value === "en-US" ? "en-US" : "zh-CN";
    const t: CosmosText["t"] = (key, params) => port.t(cosmosRef(key, params));
    return {
        locale,
        t,
        ago(thenMs, nowMs) {
            const minutes = Math.floor((nowMs - thenMs) / 60_000);
            if (minutes < 1) return t("time.now");
            if (minutes < 60) return t("time.minutes", {n: minutes});
            if (minutes < 24 * 60) return t("time.hours", {n: Math.floor(minutes / 60)});
            return t("time.days", {n: Math.floor(minutes / (24 * 60))});
        },
    };
}

/** 根组件在 `setup` 里调用：上面没有注入翻译端口时按 `locale` 建一个并交给子树。 */
export function provideCosmosText(locale: CosmosLocale): CosmosText {
    return api(provideDefaultText(() => locale));
}

/** 其余组件在 `setup` 里调用；读注入的组件要在同名 `.md` 里声明 `state:inject`。 */
export function useCosmosText(): CosmosText {
    return api(useText());
}
