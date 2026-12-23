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

const section = (title: string, body: string): string => (body.trim() === "" ? "" : `【${title}】\n${body}`);
const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

export function inlinePrompt(request: InlineRequest): {readonly system: string; readonly user: string} {
    const user = [
        section("本章的拍", list(request.beats)),
        section("人物此刻知道什么（写的时候不能违反，也不要在正文里点破）", list(request.knowing)),
        section("伏笔（可以轻轻带到，不要揭开）", list(request.foreshadows)),
        section("前文", request.before),
        request.task === "rewrite" ? section("原文", request.selection) : "",
        section("后文", request.after),
        request.task === "beat" ? section("这一拍", request.beat) : "",
        section(request.refine ? "上一版（在它的基础上改）" : "上一版（换一种写法，不要与它雷同）", request.previous),
        section("要求", request.instruction),
    ].filter((part) => part !== "").join("\n\n");
    return {system: `${COMMON}\n${TASKS[request.task]}`, user};
}
