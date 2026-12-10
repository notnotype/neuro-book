import type {NovelsTextKey} from "../../text";

type Translate = (key: NovelsTextKey, params?: Readonly<Record<string, string | number>>) => string;

/** 书目与作者页的字数写法：满一万字写“x.x 万字”，不满写带千分位的“n 字”。 */
export function formatWords(t: Translate, count: number): string {
    return count >= 10_000 ? t("work.wordsWan", {count: (count / 10_000).toFixed(1)}) : t("common.wordsUnit", {count: count.toLocaleString("zh-CN")});
}
