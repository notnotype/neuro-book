/**
 * 行内改稿与续写的提示词。模型只交回能直接落在稿纸上的正文：没有解释、标题与 Markdown，否则逐字对照里会混进不是小说的字。
 */

import type {InlineRequest} from "../shared/contracts";

const COMMON = `你是长篇小说作者的改稿助手，写出来的字直接落在作者的稿纸上。
只输出正文，不要解释、标题、引号包裹或代码块。沿用前文的人称、时态、语气、称呼与标点习惯，对白用前文那种引号。
写具体的动作、物件和声音，少用形容词堆叠与总结性的感慨，不替读者下结论。
不新增作者没提过的设定、人物与重大情节。`;

const TASKS: Readonly<Record<InlineRequest["task"], string>> = {
    rewrite: "按要求改写【原文】。没有要求改的句子逐字保留，段落数尽量不变；只交回改好的这一段，不要重复它前后的正文。文中的 \uFFFC 代表一张图或一个符号，原样留在原处。",
    continue: "接着【前文】往下写一段，约 150 到 300 字，停在能继续写下去的地方，不收束整场戏。人物没说出口的念头用一对星号括起来，例如 *别看我。*",
    beat: "接着【前文】写出【这一拍】，约 200 到 400 字，只写这一拍里发生的事，不提前写后面的拍。人物没说出口的念头用一对星号括起来，例如 *别看我。*",
};

/** 几处一起改时换掉 `rewrite` 那一句。 */
const REWRITE_MANY = "【正文】里用 <edit id=\"1\">…</edit> 这样的标签圈出了几处，按要求改写这几处，改完要彼此接得上。没有要求改的句子逐字保留，段落数尽量不变。按先后逐处交回，每一处写成 <edit id=\"原来的编号\">改好的这一处</edit>，一处不漏；标签外面一个字都不写，也不要重复圈外的正文。文中的 \uFFFC 代表一张图或一个符号，原样留在原处。";

const section = (title: string, body: string): string => (body.trim() === "" ? "" : `【${title}】\n${body}`);
const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

/** 圈了几处的正文：标签放在原处，模型看得到每一处的前后。 */
const marked = ({places, after}: InlineRequest): string => `${places.map(({before, selection}, at) => `${before}<edit id="${String(at + 1)}">${selection}</edit>`).join("")}${after}`;

export function inlinePrompt(request: InlineRequest): {readonly system: string; readonly user: string} {
    const [place] = request.places;
    const many = request.places.length > 1;
    const singleFocus = !many ? (place?.focus?.trim() ?? "") : "";
    const singleNote = !many ? (place?.note?.trim() ?? "") : "";
    const manyNotes = many
        ? request.places
            .map((item, index) => {
                const focus = item.focus?.trim() ?? "";
                const note = item.note?.trim() ?? "";
                const parts = [focus === "" ? "" : `标出“${focus}”`, note].filter((part) => part !== "");
                return parts.length === 0 ? "" : `- 第 ${String(index + 1)} 处：${parts.join(" — ")}`;
            })
            .filter((line) => line !== "")
            .join("\n")
        : "";
    const user = [
        section("本章的拍", list(request.beats)),
        section("人物此刻知道什么（写的时候不能违反，也不要在正文里点破）", list(request.knowing)),
        section("伏笔（可以轻轻带到，不要揭开）", list(request.foreshadows)),
        ...(many ? [
            section("正文", marked(request)),
            section("各处意见（每处按自己的意见改；标出局部字词的只改该改的地方，句中其余没问题的字逐字保留）", manyNotes),
        ] : [
            section("前文", place!.before),
            request.task === "rewrite" ? section("原文", place!.selection) : "",
            section("后文", request.after),
            section("批注标出的位置（已带上整句作上下文，只改该改的地方，句中其余没问题的字逐字保留）", singleFocus),
            section("这一处的意见", singleNote),
        ]),
        request.task === "beat" ? section("这一拍", request.beat) : "",
        section(request.refine ? "上一版（在它的基础上改）" : "上一版（换一种写法，不要与它雷同）", request.previous),
        section(manyNotes !== "" ? "总体要求（管所有处）" : "要求", request.instruction),
    ].filter((part) => part !== "").join("\n\n");
    return {system: `${COMMON}\n${many ? REWRITE_MANY : TASKS[request.task]}`, user};
}

export interface PlaceText {
    readonly text: string;
    /** 收尾的标签到了。 */
    readonly closed: boolean;
}

/** 编号要双引号；模型写成单引号、不写引号也认。 */
const OPEN = /<edit id=["']?(\d+)["']?>/gu;
const CLOSE = "</edit>";
/** 末尾可能是标签的一半：等看得出来再给。 */
const HALF_TAG = /<(?:\/?e?d?i?t?|edit [^<>]*)$/u;

/**
 * 把几处一起交回来的稿按标签分开，返回每一处此刻为止的稿，还没写到、漏掉的为 null。末尾的空白与半个标签先不给，
 * 所以边来边读时同一处的稿只往后长，不会缩回去。编号重复时认头一次。
 */
export function readPlaces(raw: string, count: number): ReadonlyArray<PlaceText | null> {
    const out = Array.from({length: count}, () => null as PlaceText | null);
    const heads = [...raw.matchAll(OPEN)];
    heads.forEach((head, index) => {
        const at = Number(head[1]) - 1;
        if (at < 0 || at >= count || out[at] !== null) return;
        const from = head.index + head[0].length;
        const next = heads[index + 1]?.index ?? raw.length;
        const end = raw.indexOf(CLOSE, from);
        const closed = end >= 0 && end <= next;
        const body = raw.slice(from, closed ? end : next);
        const settled = closed || next < raw.length;
        out[at] = {text: (settled ? body : body.replace(HALF_TAG, "")).trimEnd().replace(/^\s*\n/u, ""), closed: settled};
    });
    return out;
}
