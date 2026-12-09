/** w00032 t49 第 1 轮的样本：插进对话的消息与切开的一轮。轮次取自 Lab 的“多轮长对话”样本。 */
import type {MessageView} from "@notnotype/nb-agent-ui";

import {longConversationMessages} from "../../fixtures/nb-agent-ui/data";

/** 插进对话的一条：标题、正文（Markdown，可以为空），模型看不看得到。 */
export interface DraftEntry {
    readonly id: string;
    readonly icon: string;
    readonly label: string;
    readonly text: string;
    readonly modelVisible: boolean;
}

const ids = longConversationMessages.map((message) => message.id);
const between = (from: string, to: string): MessageView[] => longConversationMessages.slice(ids.indexOf(from), ids.indexOf(to) + 1);

/** 第一轮（问答）与第二轮（14 次操作、收起）。第二轮在第 6 次请求之后切开：前一组 12 次操作，后一组接着跑到回复。 */
export const firstTurn = between("u1", "a1");
export const secondTurn = between("u2", "a8");
export const secondBefore = between("u2", "a6");
export const secondAfter = between("r2", "a8");
/** 下一轮：用户接着问。 */
export const nextTurn = between("u3", "a10");

/** 后台任务的回执，模型看得到：运行中进来，落在一轮中间。 */
export const receipt: DraftEntry = {
    id: "e-receipt", icon: "i-lucide-bot", label: "后台任务 · 核对年表", modelVisible: true,
    text: "子代理「年表」已完成：第三章与年表一致；第五章“三年前”应为“四年前”。",
};
/** 命令写的笔记，模型看得到，一行。 */
export const note: DraftEntry = {
    id: "e-note", icon: "i-lucide-notebook-pen", label: "笔记", modelVisible: true,
    text: "第五章：表铺地址改为北街 12 号。",
};
/** 命令写的字数统计，只给用户看，多行。 */
export const stats: DraftEntry = {
    id: "e-stats", icon: "i-lucide-chart-column", label: "字数统计", modelVisible: false,
    text: "全书 12.4 万字，比昨天多 3,210 字。\n\n| 章 | 字数 | 今天 |\n|---|---:|---:|\n| 第三章 | 8,940 | −412 |\n| 第四章 | 7,210 | +96 |\n| 第五章 | 6,320 | +3,526 |\n\n第五章已超过本卷平均长度（6,100 字）。",
};
/** 没写标题、正文为空的事件：标题回退到“插件名 · 事件名”。 */
export const bare: DraftEntry = {
    id: "e-bare", icon: "i-lucide-puzzle", label: "大纲检查 · checked", modelVisible: true, text: "",
};

export const englishEntries: DraftEntry[] = [
    {...note, label: "Note", text: "Chapter 5: the watch shop moves to 12 North Street."},
    {...stats, label: "Word count", text: "124k words in total, 3,210 more than yesterday.\n\n| Chapter | Words | Today |\n|---|---:|---:|\n| Chapter 3 | 8,940 | −412 |\n| Chapter 5 | 6,320 | +3,526 |"},
];
