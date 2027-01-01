/**
 * 行内改稿与续写的提示词，和把回复按号分回几处。模型只交回能直接落在稿纸上的正文：没有解释、标题与 Markdown，否则逐字对照里会混进不是小说的字。
 */

import type {InlineRequest} from "../shared/contracts";

export const SYSTEM = `你是长篇小说作者的改稿助手，就在作者的稿纸上干活，写出来的字直接落在正文里。
作者一次说一句话，每句话管正文里的一处或几处，每一处有自己的号。你写的时候作者可能又补了几句，这几句会一起交给你。

交回的写法：每一处写成 <edit id="原来的号">这一处的新稿</edit>，按先后逐处交回。这次收到的每句话末尾都列着“交回”，把这几份清单里的号合起来，每个号交回一次，一处不漏；同一个号在几句话里都有时，按后说的那句写，只交一次。之前的回复里交过、这次的话没再列出的号不再交。标签外面一个字都不写：不要解释、标题、引号包裹或代码块，也不要重复圈外的正文。

改写：没有要求改的句子逐字保留，段落数尽量不变；几处一起改时，改完要彼此接得上。各处另有意见的按自己的意见改，标出局部字词的只改该改的地方。
写新的：接在前文后面往下写，停在能继续写下去的地方，不收束整场戏。人物没说出口的念头用一对星号括起来，例如 *别看我。*

沿用前文的人称、时态、语气、称呼与标点习惯，对白用前文那种引号。写具体的动作、物件和声音，少用形容词堆叠与总结性的感慨，不替读者下结论。不新增作者没提过的设定、人物与重大情节。文中的 \uFFFC 代表一张图或一个符号，原样留在原处。`;

const section = (title: string, body: string): string => (body.trim() === "" ? "" : `【${title}】\n${body}`);
const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");
const KEPT = {all: "收下了", some: "收下了一部分", none: "退回了"} as const;

/** 圈着几处的正文：标签放在原处，模型看得到每一处的前后。 */
const marked = ({places, after}: InlineRequest): string => `${places.map(({key, before, selection}) => `${before}<edit id="${key}">${selection}</edit>`).join("")}${after}`;
const empty = (key: string): string => `<edit id="${key}">…</edit>`;

/** 一句话交给模型的全文。 */
export function messagePrompt(request: InlineRequest): string {
    const {places} = request;
    const again = places.length > 0 && places.every((place) => place.again === true);
    const notes = places.flatMap((place) => {
        const focus = place.focus?.trim() ?? "";
        const note = place.note?.trim() ?? "";
        const parts = [focus === "" ? "" : `标出“${focus}”`, note].filter((part) => part !== "");
        return parts.length === 0 ? [] : [`- ${place.key}：${parts.join("，")}`];
    }).join("\n");
    const back = `交回：${places.map(({key}) => empty(key)).join("")}`;
    const told = section("上一次的稿", list(request.outcomes.map(({quote, kept}) => `“${quote}”那一处${KEPT[kept]}`)));
    if (again) return [told, section("还是这几处，在刚写的稿上再改一版", list(places.map(({key, quote, selection}) => (selection === "" ? `${key}：“${quote}”` : `${key}：原文是“${selection}”`)))), section("要求", request.instruction), back].filter((part) => part !== "").join("\n\n");
    return [
        told,
        section("本章的拍", list(request.beats)),
        section("人物此刻知道什么（写的时候不能违反，也不要在正文里点破）", list(request.knowing)),
        section("伏笔（可以轻轻带到，不要揭开）", list(request.foreshadows)),
        ...(request.task === "rewrite"
            ? [section("正文，改写圈出的几处", marked(request)), section("各处意见", notes)]
            : [section("前文", places[0]!.before), section("后文", request.after), section(request.task === "beat" ? "写出这一拍，约 200 到 400 字，不提前写后面的拍" : "接着写", request.task === "beat" ? request.beat : "往下写一段，约 150 到 300 字。")]),
        section(request.refine ? "上一版，在它的基础上改" : "上一版，换一种写法，不要与它雷同", request.previous),
        section(notes === "" ? "要求" : "总的要求，管所有处", request.instruction),
        back,
    ].filter((part) => part !== "").join("\n\n");
}

/** 说完了的一句话进历史的样子：原文与前后文不再带，正文早就变了。 */
export function messageBrief(request: InlineRequest): string {
    const what = request.task === "rewrite" ? "改" : request.task === "beat" ? "按一拍写" : "接着写";
    return [
        list(request.outcomes.map(({quote, kept}) => `“${quote}”那一处${KEPT[kept]}`)),
        `${what}：${request.places.map(({key, quote, note}) => `${key}${quote === "" ? "" : `“${quote}”`}${note === undefined ? "" : `（意见：${note}）`}`).join("，")}`,
        request.instruction.trim() === "" ? "" : `要求：${request.instruction}`,
    ].filter((part) => part !== "").join("\n");
}

export interface PlaceText {
    readonly text: string;
    /** 收尾的标签到了。 */
    readonly closed: boolean;
}

/** 号要双引号；模型写成单引号、不写引号也认。 */
const OPEN = /<edit id=["']?([A-Za-z0-9]+)["']?\s*>/gu;
const CLOSE = "</edit>";
/** 末尾可能是标签的一半：等看得出来再给。 */
const HALF_TAG = /<(?:\/?e?d?i?t?|edit [^<>]*)$/u;

/**
 * 把回复按号分给 `keys` 那几处，没写到、漏掉的不在结果里。末尾的空白与半个标签先不给，所以边来边读时同一处的稿只往后长，不会缩回去。
 * 号重复时认头一次；认不出的号丢掉，只有一种补救：它是 1 到 n 的数，当作第几处。只等着一处、又一个标签都没有时，整段就是它的稿。
 */
export function readPlaces(raw: string, keys: readonly string[]): ReadonlyMap<string, PlaceText> {
    const out = new Map<string, PlaceText>();
    const heads = [...raw.matchAll(OPEN)];
    if (heads.length === 0) {
        const text = raw.replace(HALF_TAG, "").trim();
        if (keys.length === 1 && text !== "") out.set(keys[0]!, {text, closed: false});
        return out;
    }
    heads.forEach((head, index) => {
        const said = head[1]!.toLowerCase();
        const key = keys.includes(said) ? said : /^\d+$/u.test(said) ? keys[Number(said) - 1] : undefined;
        if (key === undefined || out.has(key)) return;
        const from = head.index + head[0].length;
        const next = heads[index + 1]?.index ?? raw.length;
        const end = raw.indexOf(CLOSE, from);
        const closed = end >= 0 && end <= next;
        const body = raw.slice(from, closed ? end : next);
        const settled = closed || next < raw.length;
        out.set(key, {text: (settled ? body : body.replace(HALF_TAG, "")).trimEnd().replace(/^\s*\n/u, ""), closed: settled});
    });
    return out;
}
