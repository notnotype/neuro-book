import {registerDefaultCatalog, useText} from "@notnotype/nb-ui/text-port";
import {textRef} from "@notnotype/nb-ui/text";
import type {TextParams, TextRef} from "@notnotype/nb-ui/text";

import zhCN from "./locales/zh-CN.json";

export const NOVELS_TEXT_NAMESPACE = "nb-site-novels";
export const NOVELS_SOURCE_CATALOG = zhCN;

registerDefaultCatalog(NOVELS_TEXT_NAMESPACE, {"zh-CN": zhCN});

type PluralSuffix = "zero" | "one" | "two" | "few" | "many" | "other";
type WithoutPlural<Key extends string> = Key extends `${infer Base}_${PluralSuffix}` ? Base : Key;

export type CatalogKey<Source, Prefix extends string = ""> = {
    [Key in keyof Source & string]: Source[Key] extends string ? WithoutPlural<`${Prefix}${Key}`> : CatalogKey<Source[Key], `${Prefix}${Key}.`>;
}[keyof Source & string];

export type NovelsTextKey = CatalogKey<typeof zhCN>;

export function novelsRef(key: NovelsTextKey, params?: TextParams): TextRef {
    return textRef(key, params, NOVELS_TEXT_NAMESPACE);
}

export function useNovelsText(): (key: NovelsTextKey, params?: TextParams) => string {
    const port = useText();
    return (key, params) => port.t(novelsRef(key, params));
}

export function errorTextKey(code: string): NovelsTextKey {
    if (Object.hasOwn(zhCN.errors, code)) {
        return `errors.${code}` as NovelsTextKey;
    }
    return "common.unknownError";
}

export function formatNovelsErrorCode(code: string, params?: Record<string, string | number>): string {
    const errorsMap = zhCN.errors as Record<string, string>;
    let template = Object.hasOwn(errorsMap, code) ? errorsMap[code]! : zhCN.common.unknownError;
    if (params) {
        for (const [k, v] of Object.entries(params)) {
            template = template.replaceAll(`{{${k}}}`, String(v));
        }
    }
    return template;
}
