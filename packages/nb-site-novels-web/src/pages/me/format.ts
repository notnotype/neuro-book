import {relativeAge} from "../../components/discover/resume";
import type {NovelsTextKey} from "../../text";

type Translate = (key: NovelsTextKey, params?: Readonly<Record<string, string | number>>) => string;

/** 距现在多久的文字；与首页“继续阅读”条同一套档位与文案。 */
export function ageText(t: Translate, timestamp: number, nowMs = Date.now()): string {
    const age = relativeAge(timestamp, nowMs);
    return t(age.key, age.count === undefined ? undefined : {count: age.count});
}

/** 接口给的 ISO 时间转毫秒；解析不了时当作现在（“刚刚”），列表不为一个坏时间挂掉。 */
export function isoToMs(iso: string | null, fallbackMs = Date.now()): number {
    if (iso === null) return fallbackMs;
    const parsed = Date.parse(iso);
    return Number.isNaN(parsed) ? fallbackMs : parsed;
}
