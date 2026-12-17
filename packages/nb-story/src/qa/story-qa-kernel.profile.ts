/**
 * 作答 Agent 的 Profile，nb-harness 新内核的写法（docs/specs/story/qa.md 输出 1、9、41）：版本 5。
 *
 * 与版本 4（`story-qa.profile.tsx`，nb-profile 的写法）的差别只有三处：系统提示词的文字与它逐字相同；位置提醒不再是
 * 用户消息加 `meta` 条目，而是本 Profile 自己的对话事件 `story.qa/position`（模型看到提醒原文、界面显示成一条“系统提醒”）；
 * `compaction: false`（旧引擎本来就不压缩）。版本 4 的对话迁移之后只能查看：内核按会话里记的 Profile 版本认，续问要版本一致。
 *
 * 作答方式按对话二选一（`initial.answer`）：`answer` 工具是可选的，由宿主按书的特性与作答方式决定声明不声明
 * （`tools.ts` 的 `storyQaTools`）。全读的原文不进 `initial`（会话头会整份存下 `initial`），由引擎放在第一条用户输入里。
 *
 * 文件名里带 kernel：旧的 `story-qa.profile.tsx` 还在时，`./story-qa.profile` 这个导入写法会按扩展名顺序解到哪个文件不确定；
 * 旧文件删除时改回 `story-qa.profile.ts`。
 */

import {defineProfile, conv, type AnyProfile} from "@notnotype/nb-harness/kernel/contracts";
import {Type} from "typebox";

import {QaAnswerModeSchema} from "../contract/qa-record";
import {ANSWER_RULES, COMMON_RULES, MARKDOWN_RULES, STRUCTURED_RULES} from "./rules";
import {ANSWER_TOOL_ID, QUERY_TOOL_IDS} from "./tools";

export const STORY_QA_PROFILE_ID = "story.qa";
export const STORY_QA_PROFILE_VERSION = "5";
/** 位置事件在日志里的类型名：扩展事件是“扩展 id/事件名”。 */
export const STORY_QA_POSITION_EVENT = `${STORY_QA_PROFILE_ID}/position`;

/** 位置事件的数据（旧 `meta qa.position` 的值，加上给模型与界面的原文）。 */
export interface StoryQaPositionData {
    /** 新位置。 */
    readonly chapter: number;
    readonly paragraph: number;
    /** 从哪里改的。 */
    readonly from: {readonly chapter: number; readonly paragraph: number};
    /** 新位置在没抽取的尾部里时，图只抽到第几章；其余没有。网页与 `staleGraphOf` 按它认出“提醒里写的进度已过期”。 */
    readonly graphThrough?: number;
    /** `<system-reminder>` 包着的提醒原文（`engine.ts` 的 `positionReminder`）：模型看到的与界面显示的是同一份。 */
    readonly text: string;
}

/**
 * 一问一份的写入通道：引擎要在对话中途改阅读位置，而 Profile 的事件只能经 `mount` 拿到的上下文写。Profile 装上时把
 * “写一条位置事件”的函数交给通道，摘下（关闭会话、换 Profile）时收回；引擎在这之间调 `write`。不按会话 id 在进程里登记，
 * 一问一个通道、一个 Profile 对象，所以多问同时跑互不相干。
 */
export interface StoryQaChannel {
    attach(write: (data: StoryQaPositionData) => void): void;
    detach(): void;
}

/** 通道的实现：`write` 在装上期间把位置事件交给内核（空闲时立刻写，运行中到下一个边界写），没装上时返回 false、什么也不写。 */
export function createPositionChannel(): StoryQaChannel & {write(data: StoryQaPositionData): boolean} {
    let current: ((data: StoryQaPositionData) => void) | null = null;
    return {
        attach: write => void (current = write),
        detach: () => void (current = null),
        write(data) {
            if (current === null) return false;
            current(data);
            return true;
        },
    };
}

/**
 * 同旧 nb-profile 的渲染：每一节单独成块，连续三个以上的换行折成一个空行、去掉首尾空白（`collectText`）。规则常量末尾带
 * 换行，不经它系统提示词就和版本 4 差一个换行。
 */
function section(text: string): string {
    return text.replace(/\n{3,}/gu, "\n\n").trim();
}

/**
 * `channel` 由引擎一问建一个。同一个工厂每次交回的 Profile，id 与版本都相同；内核按 id 与版本认会话，通道只被 `mount` 闭包
 * 捕获，不进 Profile 的哈希。
 */
export function storyQaProfile(channel: StoryQaChannel): AnyProfile {
    const profile = defineProfile({
        id: STORY_QA_PROFILE_ID,
        version: STORY_QA_PROFILE_VERSION,
        name: "剧情问答",
        description: "按阅读位置回答小说剧情问题，查图、读原文，用 Markdown 回答或用 answer 交卷；可以追问。",
        initial: Type.Object({
            title: Type.String(),
            /** 阅读位置，写成“章.段”。 */
            at: Type.String(),
            mode: Type.Union([Type.Literal("graph"), Type.Literal("full")]),
            /** 图当目录的章数上限；全读时为 null。 */
            maxChapters: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
            /** 这本书记不记数值（ingest.md 输出 18）；不记时提示词里不提数值。没有这一项的旧会话按记。 */
            ledger: Type.Optional(Type.Boolean()),
            /** 作答方式：Markdown 文字，或用 answer 工具交结构化的卷。 */
            answer: QaAnswerModeSchema,
        }),
        // 出处复查的第二次输入带 `payload.check`（被查的出处），网页按它认出这是复查，不再另写 meta。
        payload: Type.Object({check: Type.Optional(Type.Array(Type.String()))}),
        // answer 一律可选：声明不声明由宿主按作答方式决定。
        tools: {optional: [...QUERY_TOOL_IDS, ANSWER_TOOL_ID]},
        compaction: false,
        events: {
            // 标题是给人看的：声明里写死中文，同系统提醒的叫法。
            position: conv<StoryQaPositionData>({display: {label: "系统提醒"}}),
        },
        // 模型与界面同一份文字：提醒原文由引擎按旧规则拼好，放在数据里。
        render: {position: event => event.data.text},
        mount: ctx => {
            channel.attach(ctx.callback((data: StoryQaPositionData) => ctx.emit("position", data)));
            return () => channel.detach();
        },
        system: ({initial}) => [
            section(
                `你是熟读小说原文的读者，回答关于小说《${initial.title}》的问题。读者读到了第 ${initial.at.replace(".", " 章第 ")} 段（${initial.at}）：只依据这个位置以前的内容回答，不提及之后的任何内容。读者之后改过阅读位置时，对话里会出现 <system-reminder> 标签写明新位置，阅读位置以最近一条 system-reminder 写的为准。图工具的结果末尾写了“图只抽到第 N 章”时，第 N 章之后的内容图里没有记录，只能用 read 读原文。只依据原文和工具查到的材料，不使用外部知识。小说可能有笔误、措辞不严谨、比喻或网络梗，要结合上下文判断真实含义。`,
            ),
            section(
                initial.mode === "graph"
                    ? `工具里有系统自动抽取的记忆图（人物、身份、谁知道什么、情节、${initial.ledger === false ? "" : "数值、"}悬念、时间线）和原文。先用图和搜索找到相关的人物与章节，再用 read 读原文核对；图是自动抽取的，会有错，结论以原文为准，答案里的每个出处都要是你读过的段落。一问最多读 ${initial.maxChapters} 个不同的章，挑着读，读过的章可以再读。`
                    : "第一条消息里已经给出了阅读位置以前的全部原文（每行“章.段 正文”），可以直接引用其中任何段落；工具也可以用来查图、定位。",
            ),
            section(ANSWER_RULES),
            section(initial.answer === "markdown" ? MARKDOWN_RULES : STRUCTURED_RULES),
            section(COMMON_RULES),
        ],
    });
    // 带具体类型参数的处理函数表赋不进 AnyProfile（见 nb-harness 的 `AnyProfile` 说明），验收门同样这样收窄。
    return profile as unknown as AnyProfile;
}
