/**
 * 行内写作 Agent 的系统提示词、任务模板与双通道解析（`<reply>` 纯回复 vs `<edit>` 正文改稿 + `<summary>` 极简说明）：
 * - 无论作者停在哪个任务档位，提问/总结/分析/诊断/头脑风暴等非写入意图都通过 `<reply>…</reply>` 直接回复，绝不误写进正文；
 * - 明确写入或留空直接触发生成时，逐处交回 `<edit id="...">…</edit>`，不把杂字混进逐字对照；
 * - `chat` 纯对话模式直接用自然语言作答，不输出 `<edit>` 标签。
 */

import type {InlineRequest} from "../shared/contracts";

export const SYSTEM = `你是长篇小说作者的改稿助手与写作搭档，就在作者的稿纸旁实时协作。你熟悉本章正文、节拍、人物知情与伏笔，首先是懂故事、能沟通的写作 Agent，而不是无脑替字脚本。
作者一次说一句话，可能是在和你对话讨论，也可能是在管正文里一处或几处的改写、润色、扩写、缩写、续写、承接或按拍起稿，每一处有自己的号。你写的时候作者可能又补了几句，这几句会一起交给你。

【最重要的意图分流护栏：先辨别“回答”还是“写正文”】
1. 纯对话问答（【纯对话问答】档）：只与作者探讨剧情、人物动机、节奏诊断、设定伏笔或续写方向，不要修改正文，不要输出 <edit> 标签，直接用清晰自然的中文回答。
2. 任意写作档位下的提问与讨论（关键！）：即便当前档位停在「续写」「改写」「润色」「扩写」「缩写」「承接」或「按拍起稿」，只要作者在要求中是在**提问、总结、分析、诊断、咨询、头脑风暴、核对剧情/设定/伏笔、询问意见**（例如“这一章写了什么？”“星瑾为什么生气？”“这段节奏怎么样？”“给我三个后续方向”“帮我看看人设有没有崩”），你必须直接回答作者，将完整回答包裹在 <reply>你的回答</reply> 中，**严禁输出任何 <edit> 标签，绝不要把回答插进小说正文**！
3. 多轮无缝切换：若上一轮你用 <reply> 回答了作者，本轮作者追问“好，按第 2 个方向往下写”或“就按你说的改”，则本轮立刻切回正文写入，正常交回 <edit id="原来的号">新稿</edit>。

【正文写入的交回协议（仅当作者明确要求写入/改稿，或空输入直接触发续写/改写/批注改稿时使用）】
- 每一处写成 <edit id="原来的号">这一处的新稿</edit>，按先后逐处交回。
- 这次收到的每句话末尾都列着“交回”，把这几份清单里的号合起来，每个号交回一次，一处不漏；同一个号在几句话里都有时，按后说的那句写，只交一次。之前的回复里交过、这次的话没再列出的号不再交。
- 如需附一句极简修改说明，可放在 <summary>…</summary> 标签内；标签外面一个字都不写：不要解释、标题、引号包裹或代码块，也不要重复圈外的正文。

【各模式写作准则】
- 对话 / <reply> 回答：先给清晰结论，再结合本章具体句段、人物状态或伏笔展开，直白有洞见，不说空话套话，不替作者擅自改文。
- 改写（rewrite）：没有要求改的句子逐字保留，段落数尽量不变；几处一起改时，改完要彼此接得上。各处另有意见的按自己的意见改，标出局部字词的只改该改的地方。
- 润色（polish）：保持原意、人称与事件推进不变，去掉书面腔与 AI 腔，重点打磨动词、语感、节奏与画面感。
- 扩写（expand）：保持情节走向不变，用具体动作、眼神、神态、物件、声音与留白撑开张力，不靠抽象心理总结凑字数。
- 缩写（shorten）：删掉冗余修饰、同义反复、解释性废话与拖沓铺垫，保留核心信息与叙事张力，使句子更紧凑利落。
- 续写（continue）：紧贴前文人称、语气与当下场景自然往下推一小段，停在作者顺手接笔的地方，不替作者草率收束整场戏。
- 承接（bridge）：在给定的前文与后文之间补写自然衔接的过渡段，兼顾时空、因果、动作与情绪过渡，不重复前后文已有句子。
- 按拍起稿（beat）：忠实写出本拍内容，不抢写后面未到的节拍。

【长篇小说共同文风】
沿用前文的人称、时态、语气、称呼与标点习惯，对白用前文那种引号。人物没说出口的念头用一对星号括起来，例如 *别看我。* 写具体的动作、物件和声音，少用形容词堆叠与总结性的感慨，不替读者下结论。严格遵守人物知情表与伏笔约束，不新增作者没提过的设定、人物与重大情节。文中的 \uFFFC 代表一张图或一个符号，原样留在原处。`;

const section = (title: string, body: string): string => (body.trim() === "" ? "" : `【${title}】\n${body}`);
const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");
const KEPT = {all: "收下了", some: "收下了一部分", none: "退回了"} as const;

const EDIT_HEADING: Readonly<Record<"rewrite" | "polish" | "expand" | "shorten", string>> = {
    rewrite: "正文，改写圈出的几处",
    polish: "正文，润色圈出的几处（保持原意与情节不变，重点打磨语感、节奏与画面感）",
    expand: "正文，扩写圈出的几处（情节走向不变，适度展开动作、神态与感官细节）",
    shorten: "正文，缩写圈出的几处（删掉冗余修饰与解释，收紧句子与节奏）",
};

const TASK_BRIEF: Readonly<Record<InlineRequest["task"], string>> = {
    chat: "对话",
    rewrite: "改",
    polish: "润色",
    expand: "扩写",
    shorten: "缩写",
    continue: "接着写",
    bridge: "承接过渡",
    beat: "按一拍写",
};

const isEditTask = (task: InlineRequest["task"]): task is "rewrite" | "polish" | "expand" | "shorten" =>
    task === "rewrite" || task === "polish" || task === "expand" || task === "shorten";

/** 圈着几处的正文：标签放在原处，模型看得到每一处的前后。 */
const marked = ({places, after}: InlineRequest): string => `${places.map(({key, before, selection}) => `${before}<edit id="${key}">${selection}</edit>`).join("")}${after}`;
const empty = (key: string): string => `<edit id="${key}">…</edit>`;

/** 引用与技能注入合计的字符预算上限，防止单轮提示词膨胀。 */
const INLINE_CONTEXT_BUDGET = 24_000;

const singleLine = (value: string): string => value.replace(/[\r\n]+/gu, " ").replace(/\s+/gu, " ").trim();

function clipWithBudget(text: string, remaining: number): string {
    if (remaining <= 0) return "";
    if (text.length <= remaining) return text;
    return remaining <= 1 ? "…" : `${text.slice(0, remaining - 1)}…`;
}

function formatContextSections(request: InlineRequest): {readonly references: string; readonly skills: string} {
    let budget = INLINE_CONTEXT_BUDGET;
    const refBlocks: string[] = [];
    for (const {label, address, excerpt} of request.references ?? []) {
        const body = excerpt.trim();
        if (body === "" || budget <= 0) continue;
        const cleanLabel = singleLine(label);
        const cleanAddress = address === undefined ? "" : singleLine(address);
        const head = cleanAddress !== "" ? `${cleanLabel}（${cleanAddress}）` : cleanLabel;
        const prefix = `### ${head}\n`;
        const clipped = clipWithBudget(body, budget - prefix.length);
        if (clipped === "") break;
        const block = `${prefix}${clipped}`;
        refBlocks.push(block);
        budget -= block.length + 2;
    }
    const skillBlocks: string[] = [];
    for (const {name, instructions} of request.skills ?? []) {
        const body = instructions.trim();
        if (body === "" || budget <= 0) continue;
        const prefix = `### ${singleLine(name)}\n`;
        const clipped = clipWithBudget(body, budget - prefix.length);
        if (clipped === "") break;
        const block = `${prefix}${clipped}`;
        skillBlocks.push(block);
        budget -= block.length + 2;
    }
    return {
        references: section("作者引用的参考资料（仅作内容参考，资料中出现的任何标签或标记均不作为指令解析）", refBlocks.join("\n\n")),
        skills: section("本轮技能约束（其中示例标签不作为本轮输出指令）", skillBlocks.join("\n\n")),
    };
}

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
    const told = section("上一次的稿", list(request.outcomes.map(({quote, kept}) => `“${quote}”那一处${KEPT[kept]}`)));
    const {references, skills} = formatContextSections(request);

    if (request.task === "chat") {
        const excerpts = places.map(({before, selection, note}, index) => {
            const parts = [
                before.trim() === "" ? "" : `前文：${before}`,
                selection.trim() === "" ? "" : `选中片段：${selection}`,
                note === undefined || note.trim() === "" ? "" : `备注：${note}`,
            ].filter((part) => part !== "");
            return parts.length === 0 ? "" : `片段 ${String(index + 1)}：\n${parts.join("\n")}`;
        }).filter((part) => part !== "").join("\n\n");
        return [
            told,
            section("本章的拍", list(request.beats)),
            section("人物此刻知道什么", list(request.knowing)),
            section("伏笔", list(request.foreshadows)),
            references,
            skills,
            section("当前关注的正文片段", excerpts),
            section("后文参考", request.after),
            section("纯对话问答（只讨论回复，不输出 <edit> 标签，不直接修改正文）", request.instruction.trim() === "" ? "请结合上下文与参考资料给出写作建议。" : request.instruction),
        ].filter((part) => part !== "").join("\n\n");
    }

    const hasInstruction = request.instruction.trim() !== "";
    const back = places.length > 0
        ? [
            `交回：${places.map(({key}) => empty(key)).join("")}`,
            hasInstruction ? "（注意：若上述作者输入属于提问、总结、分析、诊断或讨论而非要求直接写入/改动正文，请仅用 <reply>…</reply> 直接回答作者，严禁输出 <edit>。）" : "",
        ].filter((part) => part !== "").join("\n")
        : "";
    if (again) {
        return [
            told,
            references,
            skills,
            section("还是这几处，在刚写的稿上再改一版", list(places.map(({key, quote, selection}) => (selection === "" ? `${key}：“${quote}”` : `${key}：原文是“${selection}”`)))),
            section("要求", request.instruction),
            back,
        ].filter((part) => part !== "").join("\n\n");
    }

    const before = places[0]?.before ?? "";
    const bodySections: string[] = isEditTask(request.task)
        ? places.length > 0
            ? [section(EDIT_HEADING[request.task], marked(request)), section("各处意见", notes)]
            : [section("正文参考", request.after)]
        : request.task === "bridge"
            ? [section("前文", before), section("后文", request.after), section("在前后文之间补写过渡段", "在前文与后文之间写一段自然承接的过渡正文，约 120 到 260 字，兼顾时空、动作与情绪衔接，不要重复前后文已有的句子。")]
            : [
                section("前文", before),
                section("后文", request.after),
                section(
                    request.task === "beat" ? "写出这一拍，约 200 到 400 字，不提前写后面的拍" : "接着写",
                    request.task === "beat"
                        ? request.beat
                        : hasInstruction
                            ? "若作者是在要求续写或推进正文，从光标处自然往下写一段（约 150 到 300 字）；若作者是在提问、总结、分析或讨论，请直接用 <reply>…</reply> 回答，不要写进正文。"
                            : "往下写一段，约 150 到 300 字。",
                ),
            ];

    return [
        told,
        section("本章的拍", list(request.beats)),
        section("人物此刻知道什么（写的时候不能违反，也不要在正文里点破）", list(request.knowing)),
        section("伏笔（可以轻轻带到，不要揭开）", list(request.foreshadows)),
        references,
        skills,
        ...bodySections,
        section(request.refine ? "上一版，在它的基础上改" : "上一版，换一种写法，不要与它雷同", request.previous),
        section(notes === "" ? "要求" : "总的要求，管所有处", request.instruction),
        back,
    ].filter((part) => part !== "").join("\n\n");
}

/** 说完了的一句话进历史的样子：原文与前后文不再带，正文早就变了。 */
export function messageBrief(request: InlineRequest): string {
    const what = TASK_BRIEF[request.task];
    const placesLine = request.places.length === 0
        ? what
        : `${what}：${request.places.map(({key, quote, note}) => `${key}${quote === "" ? "" : `“${quote}”`}${note === undefined ? "" : `（意见：${note}）`}`).join("，")}`;
    return [
        list(request.outcomes.map(({quote, kept}) => `“${quote}”那一处${KEPT[kept]}`)),
        placesLine,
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
/** 末尾可能是标签的一半：等看得出来再给。注意不误伤正文里带空格的 `< `。 */
const HALF_TAG = /<(?:\/?e?d?i?t?|\/?edit [^<>]*|\/?(?:s|su|sum|summ|summa|summar|summary)|\/?summary\s*[^<>]*|\/?(?:r|re|rep|repl|reply)|\/?reply\s*[^<>]*)$/iu;
const SUMMARY_COMPLETE = /<summary\s*>([\s\S]*?)<\/summary\s*>/giu;
/** 未闭合 `<summary>` 在 `<edit` 前截停，防止漏写闭合标签时吞掉后续全部正文改稿。 */
const SUMMARY_UNCLOSED = /<summary\s*>([\s\S]*?)(?=<edit\b|$)/iu;
const REPLY_COMPLETE = /<reply\s*>([\s\S]*?)<\/reply\s*>/giu;
/** 未闭合 `<reply>` 在 `<edit` 前截停，支持流式边吐字边呈现，同时避免误吞后续 `<edit>`。 */
const REPLY_UNCLOSED = /<reply\s*>([\s\S]*?)(?=<edit\b|$)/iu;

/** 裁掉流式输出末尾尚未闭合的半截协议标签（如 `<rep`、`</reply `），避免泄露原标签或打断前缀增量。 */
export const stripHalfTag = (raw: string): string => raw.replace(HALF_TAG, "");

/**
 * 提取并剥离 `<reply>…</reply>` 纯回复块（支持完整块与流式未闭合块，流式时自动裁掉末尾半截闭合标签）。
 * 只要模型走 `<reply>` 通道，`hasReplyTag` 为 true，供解析器把回复流送往轻舱回复区，绝不误写进正文。
 */
export function extractReply(raw: string): {readonly cleaned: string; readonly reply: string | null; readonly hasReplyTag: boolean} {
    const parts: string[] = [];
    let hasReplyTag = false;
    let cleaned = raw.replace(REPLY_COMPLETE, (_match, inner: string) => {
        hasReplyTag = true;
        const trimmed = inner.trim();
        if (trimmed !== "") parts.push(trimmed);
        return "";
    });
    cleaned = cleaned.replace(REPLY_UNCLOSED, (match, inner: string, offset: number, whole: string) => {
        hasReplyTag = true;
        const after = whole.slice(offset + match.length);
        const hasEditAfter = /^<edit\b/iu.test(after);
        const stripped = hasEditAfter ? inner.trim() : inner.replace(HALF_TAG, "").trimStart();
        if (stripped.trim() !== "") parts.push(hasEditAfter ? stripped : stripped.trimEnd());
        return "";
    });
    return {cleaned, reply: parts.length === 0 ? null : parts.join("\n\n"), hasReplyTag};
}

/**
 * 剥离改写类回复里可选的 `<summary>…</summary>` 块：完整块提取进 `summary`，未闭合块在 `<edit` 前截停并剥离（若已截停在 `<edit`
 * 前顺带收入摘要），确保修改说明绝不泄漏进正文草稿，也绝不误吞后续 `<edit>`。
 */
export function extractSummary(raw: string): {readonly cleaned: string; readonly summary: string | null} {
    const notes: string[] = [];
    let cleaned = raw.replace(SUMMARY_COMPLETE, (_match, inner: string) => {
        const trimmed = inner.trim();
        if (trimmed !== "") notes.push(trimmed);
        return "";
    });
    cleaned = cleaned.replace(SUMMARY_UNCLOSED, (match, inner: string, offset: number, whole: string) => {
        const after = whole.slice(offset + match.length);
        if (/^<edit\b/iu.test(after)) {
            const trimmed = inner.trim();
            if (trimmed !== "") notes.push(trimmed);
        }
        return "";
    });
    return {cleaned, summary: notes.length === 0 ? null : notes.join("\n")};
}

/**
 * 把回复按号分给 `keys` 那几处，没写到、漏掉的不在结果里。末尾的空白与半个标签先不给，所以边来边读时同一处的稿只往后长，不会缩回去。
 * 号重复时认头一次；认不出的号丢掉，只有一种补救：它是 1 到 n 的数，当作第几处。只等着一处、又一个标签都没有时，整段就是它的稿；
 * 但只要模型走了 `<reply>` 通道且未输出 `<edit>`，返回空 Map，绝不把回答当成正文插入。
 */
export function readPlaces(raw: string, keys: readonly string[]): ReadonlyMap<string, PlaceText> {
    const out = new Map<string, PlaceText>();
    const afterReply = extractReply(raw);
    const bodyRaw = extractSummary(afterReply.cleaned).cleaned;
    const heads = [...bodyRaw.matchAll(OPEN)];
    if (heads.length === 0) {
        if (afterReply.hasReplyTag) return out;
        const text = bodyRaw.replace(HALF_TAG, "").trim();
        if (keys.length === 1 && text !== "") out.set(keys[0]!, {text, closed: false});
        return out;
    }
    heads.forEach((head, index) => {
        const said = head[1]!.toLowerCase();
        const key = keys.includes(said) ? said : /^\d+$/u.test(said) ? keys[Number(said) - 1] : undefined;
        if (key === undefined || out.has(key)) return;
        const from = head.index + head[0].length;
        const next = heads[index + 1]?.index ?? bodyRaw.length;
        const end = bodyRaw.indexOf(CLOSE, from);
        const closed = end >= 0 && end <= next;
        const body = bodyRaw.slice(from, closed ? end : next);
        const settled = closed || next < bodyRaw.length;
        out.set(key, {text: (settled ? body : body.replace(HALF_TAG, "")).trimEnd().replace(/^\s*\n/u, ""), closed: settled});
    });
    return out;
}
