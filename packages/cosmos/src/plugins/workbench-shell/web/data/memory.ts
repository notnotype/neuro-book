/**
 * `memory/` 的读写口（生产实现走 `cosmos.agent` 远程合同）和工作台对它做的两种修改。
 *
 * 研究机器人与别的窗口也写这些文件，所以每次修改都带读到时的内容哈希；被别人抢先写过就重读一次再改。
 */

import {newVocabEntry, parseVocab, renderVocab, reviewVocabEntry, VOCAB_PATH, MASTERED_LEVEL, utcDay} from "cosmos/shared/vocab-doc";

import type {VocabCardView, VocabReviewChoice} from "../../shared/dto";

export const NOTES_PATH = "notes.md";

export interface MemoryFile {
    readonly content: string;
    readonly hash: string;
}

export interface MemoryPort {
    /** 文件不存在时返回 null；其它失败抛错。 */
    read(path: string): Promise<MemoryFile | null>;
    /**
     * `expectedHash` 是读到时的哈希；读的时候文件还不存在就给 `null`，只在它仍不存在时写。
     * 条件不成立（别人改过或刚建出来）返回 `conflict`；其它失败抛错。
     */
    write(path: string, content: string, expectedHash: string | null): Promise<{readonly status: "ok"; readonly hash: string} | {readonly status: "conflict"}>;
}

export class MemoryConflictError extends Error {
    constructor(path: string) {
        super(`memory/${path} 正在被别处修改`);
        this.name = "MemoryConflictError";
    }
}

const queues = new WeakMap<MemoryPort, Promise<unknown>>();

/** 页面里对 `memory/` 的“读了再写”一次只跑一件：页面自己的两次修改不靠写入冲突来发现彼此。 */
export function serializeMemoryChange<T>(memory: MemoryPort, change: () => Promise<T>): Promise<T> {
    const result = (queues.get(memory) ?? Promise.resolve()).then(change);
    queues.set(memory, result.catch(() => {}));
    return result;
}

function update(memory: MemoryPort, path: string, change: (content: string | null) => string): Promise<void> {
    return serializeMemoryChange(memory, async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const file = await memory.read(path);
            const outcome = await memory.write(path, change(file?.content ?? null), file?.hash ?? null);
            if (outcome.status === "ok") return;
        }
        throw new MemoryConflictError(path);
    });
}

/** 把一段摘录追加进 `memory/notes.md`。 */
export async function appendExcerpt(memory: MemoryPort, excerpt: {readonly quote: string; readonly title: string; readonly source: string}, nowMs: number): Promise<void> {
    const quote = excerpt.quote.trim().split(/\r?\n/u).map((line) => `> ${line}`).join("\n");
    const block = `${quote}\n>\n> 摘自《${excerpt.title}》· ${excerpt.source} · ${utcDay(nowMs)}\n`;
    await update(memory, NOTES_PATH, (content) => (content === null || content.trim() === "" ? `# 研究笔记\n\n${block}` : `${content.trimEnd()}\n\n${block}`));
}

/** 示例数据下的背单词：按 `memory/vocab.md` 的格式写回这次复习，返回写进去的掌握等级。 */
export async function writeVocabReview(memory: MemoryPort, card: VocabCardView, choice: VocabReviewChoice, nowMs: number): Promise<{level: number; mastered: boolean}> {
    let level = card.level;
    await update(memory, VOCAB_PATH, (content) => {
        const entries = content === null ? [] : parseVocab(content);
        const index = entries.findIndex((entry) => entry.term === card.term);
        const current = index >= 0 ? entries[index]! : {...newVocabEntry(card), level: card.level};
        const next = reviewVocabEntry(current, choice, utcDay(nowMs));
        level = next.level;
        if (index >= 0) entries[index] = next;
        else entries.push(next);
        return renderVocab(entries);
    });
    return {level, mastered: level >= MASTERED_LEVEL};
}

/** 已经写进 `memory/vocab.md` 的掌握等级；示例词卡据此恢复上次的进度。 */
export async function readVocabLevels(memory: MemoryPort): Promise<ReadonlyMap<string, number>> {
    const file = await memory.read(VOCAB_PATH);
    return new Map(file === null ? [] : parseVocab(file.content).map((entry) => [entry.term, entry.level]));
}
