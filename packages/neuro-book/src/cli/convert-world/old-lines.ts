/**
 * 旧版每条世界线看得到哪些变更、按计划读时一条计划从哪一章起算（v0.20.1 的 canon/worldlines.md 输出 1 到 3、model.md 输出 5）。
 * 只给报告用：新旧两版的继承规则不同，要逐条线比才知道哪些读数变了。
 */

import {compareOldRanks, lineOf, MAIN} from "./format2";
import type {OldChange, OldRank, OldState} from "./format2";
import type {Layout} from "./layout";

/** 带过去的值在旧版里是切口处的一条合成记录，排在切口同一位置的所有记录之后。 */
const CARRIED = 2 ** 40;

export class OldLines {
    /** 主线以外、有定义的线；`planned` 的只由计划分叉定义，旧版按实际读时没有它。 */
    readonly lines = new Map<string, {readonly fork: OldChange; readonly planned: boolean}>();
    readonly #state: OldState;
    readonly #broken = new Map<string, boolean>();
    readonly #written = new Map<string, ReadonlySet<number>>();

    constructor(private readonly layout: Layout) {
        this.#state = layout.final;
        const created = (change: OldChange): number => layout.createdAt.get(change.id) ?? 0;
        const replaced = new Set([...this.#state.change.values()].flatMap((change) => (change.kind === "plan" && change.status === "active" ? change.links.flatMap((link) => (link.kind === "replaces" ? [link.plan] : [])) : [])));
        for (const change of this.#state.change.values()) {
            if (change.nature !== "fork" || change.fork === undefined || change.status !== "active" || change.fork.line === MAIN) continue;
            const planned = change.kind === "plan";
            if (planned && replaced.has(change.id)) continue;
            const known = this.lines.get(change.fork.line);
            // 已写的分叉优先；同一种里取最早写下的。
            if (known === undefined || (known.planned && !planned) || (known.planned === planned && created(change) < created(known.fork))) this.lines.set(change.fork.line, {fork: change, planned});
        }
    }

    #rank(id: string): OldRank | null {
        const change = this.#state.change.get(id);
        return change === undefined ? null : this.layout.rankOf(change);
    }

    /** 切口没有先后、看不到，或父线链绕成圈：这条线建不出来，什么也看不到。 */
    #unbuildable(line: string): boolean {
        if (line === MAIN) return false;
        const known = this.#broken.get(line);
        if (known !== undefined) return known;
        // 先记成建不出来：父线链绕回自己时停在这里。
        this.#broken.set(line, true);
        const fork = this.lines.get(line)?.fork.fork;
        const broken = fork === undefined || this.#unbuildable(fork.parent) || this.#rank(fork.cut) === null || !this.visible(fork.parent, fork.cut);
        this.#broken.set(line, broken);
        return broken;
    }

    visible(line: string, id: string): boolean {
        const change = this.#state.change.get(id);
        if (change === undefined) return false;
        if (line === MAIN) return lineOf(change.at) === MAIN;
        if (this.#unbuildable(line)) return false;
        const {fork, planned} = this.lines.get(line)!;
        const cut = this.#rank(fork.fork!.cut)!;
        const rank = this.#rank(id);
        if (lineOf(change.at) === line) {
            if (planned && change.kind === "written" && change.status !== "undone") return false;
            return rank === null || rank[0] - cut[0] > 0 || (rank[0] === cut[0] && (rank[1] - cut[1] || rank[2] - cut[2]) > 0);
        }
        if (!this.visible(fork.fork!.parent, id)) return false;
        if (rank !== null && compareOldRanks(rank, cut) <= 0) return true;
        // 分叉以前写下的计划随子线走。
        return change.kind === "plan" && (this.layout.createdAt.get(id) ?? 0) < (this.layout.createdAt.get(fork.id) ?? 0);
    }

    /** 这条线算不算它：拆出来的计划，要在这条线上看得到拆出它的那次兑现才算。 */
    counts(line: string, id: string): boolean {
        if (!this.visible(line, id)) return false;
        return this.#state.change.get(id)!.links.every((link) => link.kind !== "splitFrom" || this.visible(line, link.by));
    }

    /** 这条线按计划读时算不算这条计划：算它，而且在这条线上看不到兑现、取代它的。 */
    open(line: string, id: string): boolean {
        const plan = this.#state.change.get(id);
        if (plan?.kind !== "plan" || plan.status !== "active" || !this.counts(line, id)) return false;
        return ![...this.#state.change.values()].some((change) => change.status === "active" && this.visible(line, change.id) && change.links.some((link) => link.kind !== "splitFrom" && link.plan === id && (link.kind === "replaces" ? change.kind === "plan" : change.kind === "written" && this.layout.rankOf(change) !== null)));
    }

    /** 这条线上带过去的值（自己的与看得到的祖先线的）排在哪里。 */
    #carried(line: string): readonly OldRank[] {
        if (line === MAIN || this.#unbuildable(line)) return [];
        const {fork} = this.lines.get(line)!;
        const cut = this.#rank(fork.fork!.cut)!;
        return [...this.#carried(fork.fork!.parent).filter((rank) => compareOldRanks(rank, cut) <= 0), [cut[0], cut[1], cut[2], CARRIED, fork.id]];
    }

    /** 这条线上已经写过的章：里面没兑现的计划推到下一章才算。 */
    #writtenIn(line: string): ReadonlySet<number> {
        let found = this.#written.get(line);
        if (found === undefined) {
            const ranks = [...this.#state.change.values()].filter((change) => change.kind === "written" && change.status === "active" && this.visible(line, change.id)).map((change) => this.layout.rankOf(change));
            this.#written.set(line, (found = new Set([...ranks, ...this.#carried(line)].flatMap((rank) => (rank !== null && rank[0] === 1 ? [rank[1]] : [])))));
        }
        return found;
    }

    /**
     * 这条线上旧版从哪一章的末尾起算一条变更：前史是 -1，没有先后的是 null。推到最后一章以后的计划，各章末尾都读不到，返回的数等于章数。
     */
    start(line: string, id: string): number | null {
        const change = this.#state.change.get(id);
        const rank = this.#rank(id);
        if (change === undefined || rank === null) return null;
        if (rank[0] === 0) return -1;
        return change.kind === "plan" && change.status === "active" && this.#writtenIn(line).has(rank[1]) ? rank[1] + 1 : rank[1];
    }
}
