/** 设定目录里一条怎么认：分类的色相（印章、色点、图鉴拼贴共用），与人物的单字印章。都是纯函数。 */

/** `ui/sidebar/sidebar-paper.css` 里的几档色相。 */
const TONES = {
    person: "var(--side-tone-person)",
    org: "var(--side-tone-org)",
    place: "var(--side-tone-place)",
    item: "var(--side-tone-item)",
    idea: "var(--side-tone-idea)",
    line: "var(--side-tone-line)",
    seed: "var(--side-tone-seed)",
    role: "var(--side-tone-role)",
    plain: "var(--side-tone-plain)",
} as const;

/** 分类用哪一档；没列的种类用中性色。 */
const KIND_TONES: Readonly<Record<string, keyof typeof TONES>> = {
    人物: "person",
    物种: "person",
    组织: "org",
    势力: "org",
    门派: "org",
    地点: "place",
    物品: "item",
    器物: "item",
    概念: "idea",
    法则: "idea",
    剧情线: "line",
    目标: "line",
    伏笔: "seed",
    知识点: "plain",
    秘密: "plain",
    身份: "role",
};

export const kindTone = (kind: string): string => TONES[KIND_TONES[kind.trim()] ?? "plain"];

/** 名字里拿来刻章的字：括号里的补充不算，汉字优先；没有汉字时是第一个字母或数字。 */
function strokesOf(name: string): readonly string[] {
    const plain = name.replace(/[（(【[].*?[）)】\]]/gu, "").trim();
    const han = [...plain].filter((char) => /\p{Script=Han}/u.test(char));
    if (han.length > 0) return han;
    const letter = /[\p{L}\p{N}]/u.exec(plain)?.[0];
    return letter === undefined ? [] : [letter.toUpperCase()];
}

/**
 * 每个人物一个单字印章，取分得开的那个字：从名字末尾往前找别人名字里没有的字（“星瑕”“星瑾”是“瑕”“瑾”，不是两个“星”），
 * 都和别人重时取末字。键是条目 id；名字里没有字的不在表里。
 */
export function entryStamps(people: readonly {readonly id: string; readonly name: string}[]): ReadonlyMap<string, string> {
    const strokes = people.map(({id, name}) => ({id, chars: strokesOf(name)}));
    const owners = new Map<string, number>();
    for (const {chars} of strokes) for (const char of new Set(chars)) owners.set(char, (owners.get(char) ?? 0) + 1);
    return new Map(strokes.flatMap(({id, chars}) => {
        const last = chars.at(-1);
        return last === undefined ? [] : [[id, chars.findLast((char) => owners.get(char) === 1) ?? last] as const];
    }));
}
