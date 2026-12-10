/**
 * 反馈窗口里的两处格式化：时间（本机时区、按界面语言排）与“将要发送的原文”。
 *
 * 原文的键与顺序对着服务端确认时组的请求体（`backend/messages.ts`）：format、category、title、body 在先，联系方式不空时才有，
 * 勾了环境时 environment 在最后；去掉首尾空白。服务端的 `messageId` 在确认时才分配，预览里没有。预览显示的与实际发出的只差这一个键，
 * 两处要一起改。
 */

import {FORMAT_VERSION} from "@notnotype/nb-site-feedback-contract/constants";
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

import type {DraftBuffer} from "./session";

/** `Intl.DateTimeFormat` 建一次反复用：窗口里每行都要格式化，建对象比格式化本身贵。 */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, kind: "day" | "moment"): Intl.DateTimeFormat {
    const key = `${kind}|${locale}`;
    let found = formatters.get(key);
    if (found === undefined) {
        // 不设 `timeZone`：用本机时区。给不出合法语言标签时（测试端口、旧数据）退回 `undefined`，由运行环境选默认。
        const options: Intl.DateTimeFormatOptions = kind === "day" ? {year: "numeric", month: "2-digit", day: "2-digit"} : {month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false};
        let created: Intl.DateTimeFormat;
        try {
            created = new Intl.DateTimeFormat(locale, options);
        } catch {
            created = new Intl.DateTimeFormat(undefined, options);
        }
        found = created;
        formatters.set(key, found);
    }
    return found;
}

/** 已发送行右端的日期（只到日，不带时分）。 */
export const formatDay = (timestamp: number, locale: string): string => formatter(locale, "day").format(timestamp);

/** 草稿行右端的更新时间：月日加时分。 */
export const formatMoment = (timestamp: number, locale: string): string => formatter(locale, "moment").format(timestamp);

/** 预览里“将要发送的原文”：缩进两格的 JSON。 */
export function previewBody(buffer: DraftBuffer, environment: Environment | null): string {
    const contact = buffer.contact.trim();
    return JSON.stringify(
        {
            format: FORMAT_VERSION,
            category: buffer.category,
            title: buffer.title.trim(),
            body: buffer.body.trim(),
            ...(contact === "" ? {} : {contact}),
            ...(buffer.includeEnvironment && environment !== null ? {environment} : {}),
        },
        null,
        2,
    );
}
