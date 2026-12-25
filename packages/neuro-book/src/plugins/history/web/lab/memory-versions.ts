/** 版本历史的 Lab 与组件测试样本：内存里的一份文件与它的几个版本，动作的先后同真实的来源（恢复会多出一版）。 */

import type {ChangeSource, FileVersion, RestoreOutcome, VersionRef} from "../../shared/contracts";
import type {VersionsApi} from "../versions";

interface Kept {
    readonly ref: VersionRef;
    readonly at: string;
    readonly source: ChangeSource;
    readonly text: string;
}

const HEAD = "---\ntitle: 雨夜\n---\n\n";
const PARAGRAPHS = [
    "雨是从傍晚开始下的。星瑕把车停在旧剧院门口，没有立刻熄火。",
    "她数了一遍口袋里的零钱，又把那张皱巴巴的票根翻过来看。",
    "“你迟到了。”门廊里的人说。",
    "她没有回答，只是把伞收起来，水顺着伞尖滴在台阶上。",
    "剧院里很暗，只有舞台上亮着一盏灯。",
    "座椅上落了灰，最后一排却有人坐过的痕迹。",
];
const ENGLISH = [
    "The rain had started at dusk. Xia pulled up outside the old theatre and left the engine running.",
    "She counted the change in her pocket again, then turned over the crumpled ticket stub.",
    "“You're late,” said the man in the porch.",
    "She said nothing, only folded her umbrella and let it drip on the step.",
    "It was dark inside, with a single lamp lit on the stage.",
];

function samples(english: boolean): Kept[] {
    const at = (daysAgo: number, hour: number, minute: number): string => {
        const day = new Date();
        day.setDate(day.getDate() - daysAgo);
        day.setHours(hour, minute, 0, 0);
        return day.toISOString();
    };
    const base = english ? ENGLISH : PARAGRAPHS;
    const text = (lines: readonly string[]): string => HEAD + lines.join("\n\n") + "\n";
    const swap = (lines: readonly string[], index: number, line: string): string[] => lines.map((item, at) => (at === index ? line : item));
    const second = swap(base, 1, english ? "She counted the change in her pocket, then looked at the ticket stub." : "她数了口袋里的零钱，又看了看那张票根。");
    const agent = [...swap(second, 3, english ? "She said nothing. The umbrella dripped on the step." : "她没有回答。伞尖的水滴在台阶上，一声，又一声。"), english ? "Somebody coughed." : "有人咳了一声。"];
    return [
        {ref: {entry: 1, side: "before"}, at: at(9, 21, 4), source: {kind: "external"}, text: text(base.slice(0, 3))},
        {ref: {entry: 1, side: "after"}, at: at(9, 21, 4), source: {kind: "user"}, text: text(base.slice(0, 4))},
        {ref: {entry: 4, side: "after"}, at: at(1, 22, 40), source: {kind: "user"}, text: text(second)},
        {ref: {entry: 6, side: "after"}, at: at(0, 0, 12), source: {kind: "agent", session: "s1", entry: "i1"}, text: text(agent)},
        {ref: {entry: 8, side: "after"}, at: at(0, 0, 31), source: {kind: "user"}, text: text(base)},
    ];
}

export interface MemoryVersions extends VersionsApi {
    /** 之后的恢复都这样结束；null 是照常恢复。 */
    refuse(outcome: RestoreOutcome | null): void;
}

export function memoryVersions(options: {readonly english?: boolean; readonly empty?: boolean; readonly available?: boolean; readonly broken?: boolean; readonly latency?: number} = {}): MemoryVersions {
    const kept = options.empty === true ? [] : samples(options.english === true);
    let refused: RestoreOutcome | null = null;
    const pause = async (): Promise<void> => {
        if (options.latency !== undefined) await new Promise((resolve) => setTimeout(resolve, options.latency));
    };
    const now = (): string => kept.at(-1)?.text ?? "";
    const find = (ref: VersionRef): Kept | undefined => kept.find((item) => item.ref.entry === ref.entry && item.ref.side === ref.side);
    return {
        save: () => Promise.resolve(),
        versions: async () => {
            await pause();
            if (options.broken === true) return null;
            // 内容相同的几版里只有最新的一版是“现在”，同真实的来源。
            const current = kept.findLast((item) => item.text === now());
            const versions = kept.map((item): FileVersion => ({ref: item.ref, at: item.at, source: item.source, words: item.text.slice(HEAD.length).replace(/\s/gu, "").length, current: item === current}));
            return {available: options.available !== false, versions: options.available === false ? [] : versions.toReversed()};
        },
        text: async (_address, ref) => {
            await pause();
            return ref === null ? now() : find(ref)?.text ?? null;
        },
        restore: async (_address, ref) => {
            await pause();
            if (refused !== null) return refused;
            const found = find(ref);
            if (found === undefined) return {status: "failed", code: "not-found"};
            kept.push({ref: {entry: (kept.at(-1)?.ref.entry ?? 0) + 1, side: "after"}, at: new Date().toISOString(), source: {kind: "user", restore: true}, text: found.text});
            return {status: "restored"};
        },
        refuse: (outcome) => {
            refused = outcome;
        },
    };
}
