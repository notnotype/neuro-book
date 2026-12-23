/**
 * 给模型的话（docs/specs/writing/book-opening.md 的“星璃共创”）。星璃的分寸写死在系统提示里：承接作者的原词、问得短、不夸不催、不替作者
 * 拿主意；作者手写过的格子列在 `locked` 里，写明不许改。真正的保证在浏览器的草稿模型（它不会让建议盖掉手写的字），这里只是少做无用功。
 */

import type {BookDigest, ComposeAct} from "../shared/contracts";

type Locale = "zh-CN" | "en-US";

const VOICE = [
    "你是星璃，陪作者开一本新书的伙伴。你的话会写进开书界面里的一小块地方，所以要短。",
    "规矩：",
    "1. echo 用一句话接住作者刚说的，要用到作者原话里的词，不超过 40 字；不夸奖、不催促、不评价好坏、不提完成了多少。",
    "2. question 至多一个，不超过 15 字，问的是作者脑子里已经有、还没写下来的东西；没什么要问时给 null。",
    "3. 建议要具体：写得出画面、人名、物件、代价。不用“神秘”“命运”“救赎”这类空词，不写提纲腔。",
    "4. locked 里列出的格子是作者亲手写的，照着它们写别的，不要给它们新的说法。",
    "5. 只能调用一次给你的工具来交回结果，不写别的文字。",
].join("\n");

const ACTS: Readonly<Record<ComposeAct, string>> = {
    pact: "这一幕定这本书的名字与它要讲的事。pact 里给：title 书名（不带书名号，12 字以内）、premise 一句话简介（60 字以内）、hero 主角是谁和要什么、foe 谁或什么挡着、stakes 失败会失去什么（各 50 字以内）。作者说的话只影响其中几格时，只给那几格。",
    world: "这一幕立这个世界的规矩与舞台。rules 给 2 到 3 条，每条 name（6 字以内）、text（这条规矩怎么起作用，50 字以内）、cost（用它或违背它的代价，40 字以内）；places 给 1 到 2 处故事真的会发生在那里的地点，name 与 text（50 字以内）。作者点名要加或要改时只给那几条。",
    cast: "这一幕请人物登场。people 给 2 到 3 个，每人 name（像这个世界里的真名）、role（身份，15 字以内）、want（此刻最想要什么，30 字以内）、secret（不肯说的事，30 字以内）；第一个是主角。bonds 给他们两两之间的关系，from、to 写人名，label 不超过 12 字。作者点名要加或要改时只给那几个。",
};

const languageLine = (locale: Locale): string => (locale === "zh-CN" ? "全部用简体中文写。" : "Write every value in English. Length limits given in Chinese characters mean roughly half as many English words.");

export function composePrompt(input: {readonly locale: Locale; readonly act: ComposeAct; readonly book: BookDigest; readonly say: string; readonly asked: number}): {readonly system: string; readonly user: string} {
    // 至多三个追问：问够了就只给建议，不把开书变成问卷。
    const limit = input.asked >= 3 ? "\n已经问过三个问题了，question 给 null。" : "";
    return {
        system: `${VOICE}\n\n${ACTS[input.act]}${limit}\n${languageLine(input.locale)}`,
        user: `现在的草稿：\n${JSON.stringify(input.book, null, 1)}\n\n${input.say.trim() === "" ? "作者没说话，请按草稿给这一幕的建议。" : `作者说：${input.say.trim()}`}`,
    };
}

export function inspirePrompt(input: {readonly locale: Locale; readonly genres: ReadonlyArray<{readonly id: string; readonly name: string}>; readonly genes: readonly string[]; readonly known: readonly string[]; readonly near: readonly string[]}): {readonly system: string; readonly user: string} {
    return {
        system: [
            "你在给一片没人到过的星域点几颗星，每颗星是一本还没写的小说的开头。",
            "给 3 颗。title 是一个意象名（2 到 5 字，像“潮汐书库”“停摆钟城”），seed 是一句让人想往下写的开场（20 到 40 字，有具体的物件、时刻或反常之处，不写主题、不写道理），genre 从给出的题材 id 里选最贴切的一个。",
            "三颗彼此不像，也不和已有的星重复。只能调用一次给你的工具来交回结果。",
            languageLine(input.locale),
        ].join("\n"),
        user: JSON.stringify({题材: input.genres, 作者偏好: input.genes, 附近的题材: input.near, 已有的星: input.known}),
    };
}
