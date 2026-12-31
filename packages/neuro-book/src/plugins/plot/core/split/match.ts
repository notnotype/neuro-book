/**
 * 原话改过以后，新拆出的几条各是以前的哪一条（docs/specs/plot/split.md 输出 5）。
 *
 * 一句话常拆成几条，它们的原话一模一样，只看原话会认错人；模型换了说法时节拍的字也未必像。所以两样一起看，并且先按先后整体配：同一句话
 * 里的几件事，改过以后先后多半没变。先后对不上的（作者把两句换了位置），剩下的再挑最像的配。
 */

import {likeness, plainText} from "./clauses";

/** 改过的一句话还是不是原来那条：像到这个程度就当是改了它，不当成删一条、加一条。 */
const SAME_SAID = 0.5;
/** 删掉的那条要更像才算同一句：作者重写过的一句话，是想让它回来。 */
const SAME_DROPPED = 0.8;
/** 原话打平时由节拍的字定：先看连着的字，说法全换了时看单个的字（“哭闹”与“大哭大闹”）。 */
const TEXT_WEIGHT = 2;
/** 模型说就是它：比任何字面的像都算数。 */
const TOLD = 10;

export interface OldBeat {
    readonly id: string;
    readonly quote: string;
    readonly text: string;
    /** 在这一章里排第几；删掉的、挪到别章的没有。 */
    readonly place: number | null;
    readonly dropped: boolean;
}
export interface NewBeat {
    readonly quote: string;
    readonly text: string;
    /** 模型说就是哪一条。 */
    readonly same: string | null;
}

function sharedChars(a: string, b: string): number {
    const [left, right] = [new Set(plainText(a)), new Set(plainText(b))];
    return left.size + right.size === 0 ? 0 : (2 * [...left].filter((char) => right.has(char)).length) / (left.size + right.size);
}

function score(old: OldBeat, next: NewBeat): number {
    const [quote, text] = [likeness(old.quote, next.quote), likeness(old.text, next.text)];
    const told = !old.dropped && next.same === old.id;
    return !told && Math.max(quote, text) < (old.dropped ? SAME_DROPPED : SAME_SAID) ? 0 : quote + TEXT_WEIGHT * text + sharedChars(old.text, next.text) + (told ? TOLD : 0);
}

/** `next` 按粗纲里的先后。返回第几条新的对上哪一条旧的，一条只对一次。 */
export function matchBeats(olds: readonly OldBeat[], next: readonly NewBeat[]): Map<number, string> {
    const matched = new Map<number, string>();
    // 说的明明是作者删掉的那一条时先认它，不让旁边还在的一条顶上：那等于换个身份又回来了。
    for (const [at, item] of next.entries()) {
        const text = (old: OldBeat): number => likeness(old.text, item.text);
        const gone = olds.find((old) => old.dropped && ![...matched.values()].includes(old.id) && likeness(old.quote, item.quote) >= SAME_DROPPED && text(old) >= SAME_DROPPED);
        if (gone !== undefined && olds.every((old) => old.dropped || text(old) < text(gone))) matched.set(at, gone.id);
    }
    const taken = new Set(matched.keys());
    const inPlace = olds.filter((old) => old.place !== null).sort((a, b) => a.place! - b.place!);
    // best[i][j]：旧的从第 i 条起、新的从第 j 条起，最多能配出多少分。
    const best = Array.from({length: inPlace.length + 1}, () => new Array<number>(next.length + 1).fill(0));
    for (let i = inPlace.length - 1; i >= 0; i -= 1) for (let j = next.length - 1; j >= 0; j -= 1) {
        const pair = taken.has(j) ? 0 : score(inPlace[i]!, next[j]!);
        best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, pair > 0 ? pair + best[i + 1]![j + 1]! : 0);
    }
    for (let i = 0, j = 0; i < inPlace.length && j < next.length;) {
        const pair = taken.has(j) ? 0 : score(inPlace[i]!, next[j]!);
        if (pair > 0 && best[i]![j] === pair + best[i + 1]![j + 1]!) {
            matched.set(j, inPlace[i]!.id);
            i += 1;
            j += 1;
        } else if (best[i]![j] === best[i + 1]![j]!) i += 1;
        else j += 1;
    }
    const used = new Set(matched.values());
    const rest = olds.flatMap((old) => next.map((item, at) => ({old, at, score: score(old, item)}))).filter((pair) => pair.score > 0).sort((a, b) => b.score - a.score);
    for (const {old, at} of rest) {
        if (matched.has(at) || used.has(old.id)) continue;
        matched.set(at, old.id);
        used.add(old.id);
    }
    return matched;
}
