/**
 * 在一段字里认设定的名字（docs/specs/workbench/prose-marks.md 的“设定名词”）：纯函数，词表进、命中出。
 *
 * 从左往右扫，同一个起点取最长的词，认出一个就跳到它后面，所以“星瑕城”里不会再标出“星瑕”。不标的词与常用称呼也在词表里，只占位置、
 * 不出命中：作者说了“星瑕城”不标，就不该退而标出其中的“星瑕”。
 */

import type {AnnotationTone} from "nbook/plugins/markdown/shared/contracts";

import {MIXED_TONE, nameKindOf, NAME_TONES} from "../../shared/name-marks";
import type {NameKind} from "../../shared/name-marks";

/** 一个条目在这一章开头的称呼；没出场的、已删除的由调用方先去掉。 */
export interface NamedEntry {
    readonly id: string;
    readonly name: string;
    readonly aliases: readonly string[];
    /** 存在条目上的种类词。 */
    readonly kind: string;
    /** 是谁的另一个身份（马甲）。 */
    readonly sameAs?: string;
}

export interface NameRules {
    readonly aliases: boolean;
    readonly kinds: readonly NameKind[];
    readonly skipCommon: boolean;
    readonly always: readonly string[];
    readonly never: readonly string[];
}

export interface NameHit {
    readonly from: number;
    readonly to: number;
    readonly tone: AnnotationTone;
    /** 叫这个名字的条目，按 id 排；多于一个就是同名，不替作者猜。 */
    readonly entries: readonly string[];
}

export interface NameIndex {
    /** 词表里有没有认得出的名字。 */
    readonly size: number;
    find(text: string): readonly NameHit[];
}

/**
 * 常用称呼与日常词：条目叫这些、或拿它们当别名时，正文里绝大多数都不是在叫这个条目。作者要标的写进“始终标出的名字”。
 * 只收两个字以上的，单个字另有规则（一律不标）。
 */
const COMMON = new Set((
    "先生 小姐 女士 太太 夫人 老师 师父 师傅 师兄 师姐 师弟 师妹 师尊 老板 老大 大人 大哥 大姐 大叔 大爷 大妈 大娘 大婶 阿姨 叔叔 伯伯 爷爷 奶奶 外公 外婆 姥姥 姥爷 "
    + "爸爸 妈妈 父亲 母亲 爹爹 娘亲 哥哥 姐姐 弟弟 妹妹 兄长 儿子 女儿 孩子 丈夫 妻子 老公 老婆 相公 娘子 公子 少爷 老爷 殿下 陛下 皇上 皇帝 王爷 将军 掌柜 医生 队长 同学 朋友 "
    + "男人 女人 少年 少女 老人 老头 姑娘 小子 丫头 家伙 自己 别人 大家 我们 你们 他们 她们 主人 客人 "
    + "今天 明天 昨天 今晚 明日 今日 昨日 早上 晚上 中午 下午 现在 以后 以前 时候 时间 东西 地方 "
    + "Mr Mrs Ms Miss Sir Madam Lord Lady Doctor Dr Mom Dad Mother Father Brother Sister Uncle Aunt"
).split(" "));

const LATIN = /[\p{Script=Latin}\p{Nd}_]/u;

interface Word {
    readonly text: string;
    /** 空的是只占位置的词。 */
    readonly hit: Pick<NameHit, "tone" | "entries"> | null;
}

/** 按头两个 UTF-16 单元分桶；单字名按那一个单元。两千个词时每个起点平均比不到一个词，不用建状态机。 */
const bucketOf = (text: string): string => text.slice(0, 2);

export function buildNameIndex(entries: readonly NamedEntry[], rules: NameRules): NameIndex {
    const always = new Set(rules.always.map((word) => word.trim()));
    const never = new Set(rules.never.map((word) => word.trim()).filter((word) => word !== ""));
    const kinds = new Set(rules.kinds);
    const owners = new Map<string, NamedEntry[]>();
    for (const entry of entries) {
        // 马甲只认它自己的名字：别名里常写着本名，标成同一个就等于替读者揭了底。
        const words = new Set([entry.name, ...(entry.sameAs === undefined ? entry.aliases : [])].map((word) => word.trim()));
        for (const word of words) {
            if (word === "" || never.has(word)) continue;
            if (!always.has(word)) {
                if ([...word].length === 1 || (rules.skipCommon && COMMON.has(word))) continue;
                if (!kinds.has(nameKindOf(entry.kind)) || (!rules.aliases && word !== entry.name.trim())) continue;
            }
            const held = owners.get(word);
            if (held === undefined) owners.set(word, [entry]);
            else held.push(entry);
        }
    }
    const words = new Map<string, Word>();
    for (const word of never) words.set(word, {text: word, hit: null});
    if (rules.skipCommon) for (const word of COMMON) words.set(word, {text: word, hit: null});
    for (const [word, all] of owners) {
        // 本体的别名里写着马甲的名字：正文写的是马甲，不把本体也算成候选。
        const masked = new Set(all.flatMap((entry) => (entry.sameAs === undefined ? [] : [entry.sameAs])));
        const candidates = all.filter((entry) => !masked.has(entry.id));
        const found = candidates.length === 0 ? all : candidates;
        const tones = new Set(found.map((entry) => NAME_TONES[nameKindOf(entry.kind)]));
        words.set(word, {text: word, hit: {tone: tones.size === 1 ? [...tones][0]! : MIXED_TONE, entries: found.map((entry) => entry.id).sort()}});
    }
    const buckets = new Map<string, Word[]>();
    for (const word of words.values()) {
        const bucket = buckets.get(bucketOf(word.text));
        if (bucket === undefined) buckets.set(bucketOf(word.text), [word]);
        else bucket.push(word);
    }
    for (const bucket of buckets.values()) bucket.sort((a, b) => b.text.length - a.text.length);

    const wordAt = (text: string, at: number): Word | undefined => {
        const two = buckets.get(text.slice(at, at + 2))?.find((word) => text.startsWith(word.text, at) && standsAlone(text, at, word.text));
        return two ?? buckets.get(text[at]!)?.find((word) => word.text === text[at] && standsAlone(text, at, word.text));
    };
    return {
        size: owners.size,
        find: (text) => {
            const hits: NameHit[] = [];
            for (let at = 0; at < text.length; at += 1) {
                const word = wordAt(text, at);
                if (word === undefined) continue;
                if (word.hit !== null) hits.push({from: at, to: at + word.text.length, ...word.hit});
                at += word.text.length - 1;
            }
            return hits;
        },
    };
}

/** 拉丁字母与数字的名字要是完整的词：`Ann` 不认 `Anna` 里的。中文没有词界，不看。 */
function standsAlone(text: string, at: number, word: string): boolean {
    const end = at + word.length;
    if (LATIN.test(word[0]!) && at > 0 && LATIN.test(text[at - 1]!)) return false;
    return !(LATIN.test(word.at(-1)!) && end < text.length && LATIN.test(text[end]!));
}
