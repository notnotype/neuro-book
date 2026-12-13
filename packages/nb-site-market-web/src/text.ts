import {registerDefaultCatalog, useText} from "@notnotype/nb-ui/text-port";
import {textRef} from "@notnotype/nb-ui/text";
import type {TextParams, TextRef} from "@notnotype/nb-ui/text";

import zhCN from "./locales/zh-CN.json";

export const MARKET_TEXT_NAMESPACE = "nb-site-market";

registerDefaultCatalog(MARKET_TEXT_NAMESPACE, {"zh-CN": zhCN});

type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type WithoutPlural<Key extends string> = Key extends `${infer Base}_${PluralSuffix}` ? Base : Key;

export type CatalogKey<Source, Prefix extends string = ""> = {
    [Key in keyof Source & string]: Source[Key] extends string ? WithoutPlural<`${Prefix}${Key}`> : CatalogKey<Source[Key], `${Prefix}${Key}.`>;
}[keyof Source & string];

export type MarketTextKey = CatalogKey<typeof zhCN>;

export function marketRef(key: MarketTextKey, params?: TextParams): TextRef {
    return textRef(key, params, MARKET_TEXT_NAMESPACE);
}

export function useMarketText(): (key: MarketTextKey, params?: TextParams) => string {
    const port = useText();
    return (key, params) => port.t(marketRef(key, params));
}

/** 失败码对应的文案键；目录里没有的码（服务端比网页新）落到通用说明。 */
export function errorTextKey(code: string): MarketTextKey {
    if (Object.hasOwn(zhCN.errors, code)) return `errors.${code}` as MarketTextKey;
    return "common.unknownError";
}
