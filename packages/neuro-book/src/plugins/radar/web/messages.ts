/**
 * 组件之外（控制器、浏览器入口）要当场拿到一句字符串时用的翻译：直接读随插件打包的目录。组件里用 `useRadarText`，交给通知、命令标题
 * 这类收 `TextRef` 的地方用 `shared/text` 的 `radarText`。
 */

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import type {RadarTextKey} from "../shared/text";

export type RadarMessage = (key: RadarTextKey, params?: Readonly<Record<string, string | number>>) => string;

function lookup(catalog: unknown, key: string): string | null {
    let node = catalog;
    for (const part of key.split(".")) {
        if (typeof node !== "object" || node === null) return null;
        node = (node as Record<string, unknown>)[part];
    }
    return typeof node === "string" ? node : null;
}

export function radarMessages(locale: () => string): RadarMessage {
    return (key, params = {}) => {
        const template = lookup(locale() === "en-US" ? enUS : zhCN, key) ?? lookup(zhCN, key) ?? key;
        return template.replace(/\{\{(\w+)\}\}/gu, (whole, name: string) => String(params[name] ?? whole));
    };
}
