import {runGit, splitLines} from "../core/git.js";
import {attributeLive, type LiveAttribution} from "../core/live-attribution.js";
import {MASTER_REF} from "../core/repo.js";
import type {InboxItem} from "../core/status.js";
import type {AgentTail, LiveAgentItem} from "./orca-live.js";
import {publicText} from "./redact.js";
import type {PanelState} from "./state.js";
import {listSwarmAttributionSlices, listSwarmSummaries, type SwarmOwnerItem, type SwarmSummary} from "./swarm-api.js";

/**
 * “此刻”：等你的、在干活的、刚交付的、各蜂群。只有三个来源，各带自己的取数时间：Orca（会话）、Git（分支）、工作记录（评审板与蜂群配置）。
 * 某个来源读不到时照样给出别的，并在 `sources` 里写明原因；从不拿别的数字顶替。
 */

const DAY_MS = 24 * 3_600_000;
const GIT_TTL_MS = 5_000;
const GIT_TIMEOUT_MS = 5_000;
const GIT_MAX_TRANSIENT_FAILURES = 1;
const DELIVERED_LIMIT = 40;
const SUBJECT_LIMIT = 160;

/** 归属的显示字段；`checkoutKey` 是取改动统计用的键，分支没有 worktree 时为 null。 */
type Placement = LiveAttribution & {checkoutKey: string | null};
export type WaitingAgent = LiveAgentItem & Placement & {quietMinutes: number | null};
export type WaitingItem =
    | {kind: "board"; workId: string; taskId: string; artifactId: string; title: string | null; questionCount: number; labels: string[]}
    | {kind: "conflict"; label: string; ids: string[]}
    | {kind: "swarm"; workId: string; swarmTitle: string; item: SwarmOwnerItem}
    | {kind: "agent"; agent: WaitingAgent};
export type WorkingItem = WaitingAgent & {runningMinutes: number | null};
export type DeliveredItem =
    | (Placement & {kind: "branch"; branch: string; sha: string; subject: string; at: string; merged: boolean})
    | {kind: "board"; workId: string; taskId: string | null; artifactId: string; title: string | null; at: string; waiting: number};
export type NowData = {
    waitingForOwner: WaitingItem[];
    workingNow: WorkingItem[];
    /** 24 小时内最新的几条；总数看 `deliveredTotal`。 */
    recentDelivered: DeliveredItem[];
    deliveredTotal: number;
    swarms: Array<SwarmSummary & {liveAgentCount: number}>;
    sources: {
        orca: {available: boolean; error: string | null; fetchedAt: string | null};
        git: {available: boolean; error: string | null; fetchedAt: string | null};
        records: {fetchedAt: string | null};
    };
};
export type NowCounts = {workingCount: number; waitingTotal: number; orcaAvailable: boolean};

/** 快照里的会话按此刻的 checkout 列表再筛一遍：快照可能是几分钟前的（Orca 读不到时保留），其间 checkout 可能已经删掉。 */
function currentAgents(state: PanelState): LiveAgentItem[] {
    return (state.now.part.value?.agents ?? []).filter((agent) => state.checkoutByKey(state.keyOf(agent.checkoutRoot) ?? "") !== null);
}

/** 收件箱里等你的事按产物合并：一块评审板有几道题也只算一件；撞号一条算一件。 */
function recordItems(inbox: readonly InboxItem[]): WaitingItem[] {
    const boards = new Map<string, WaitingItem & {kind: "board"}>();
    const items: WaitingItem[] = [];
    for (const item of inbox) {
        if (item.kind === "number_conflict") {
            items.push({kind: "conflict", label: item.label, ids: item.ids.map((entry) => entry.id)});
            continue;
        }
        const key = `${item.workId}/${item.taskId}/${item.artifactId}`;
        let board = boards.get(key);
        if (!board) {
            board = {kind: "board", workId: item.workId, taskId: item.taskId, artifactId: item.artifactId, title: item.artifactTitle, questionCount: 0, labels: []};
            boards.set(key, board);
            items.push(board);
        }
        board.questionCount += 1;
        board.labels.push(item.label);
    }
    return items;
}

function swarmItems(swarms: readonly SwarmSummary[]): WaitingItem[] {
    return swarms.flatMap((swarm) => swarm.ownerItems.map((item): WaitingItem => ({kind: "swarm", workId: swarm.workId, swarmTitle: swarm.title, item})));
}

/** 概览带的计数，与 `/api/now` 的列表同一个口径；只看缓存，不等 Orca。 */
export function nowCounts(state: PanelState, inbox: readonly InboxItem[], swarms: readonly SwarmSummary[]): NowCounts {
    const agents = currentAgents(state);
    return {
        workingCount: agents.filter((agent) => agent.state === "working").length,
        waitingTotal: recordItems(inbox).length + swarmItems(swarms).length + agents.filter((agent) => agent.state === "waiting").length,
        orcaAvailable: state.now.part.value?.available ?? false,
    };
}

/** 在干活的代理按 Work 数：`inSwarm` 对上了这个 Work 的蜂群登记的切片，`outside` 归到这个 Work 但不在蜂群里。 */
export type LiveAgentTally = {inSwarm: number; outside: number};

/** 只看缓存，不等 Orca。读不到 Orca 时返回 null：调用方要写“读不到”，不能当成没有代理在动。 */
export function liveAgentTallies(state: PanelState): ReadonlyMap<string, LiveAgentTally> | null {
    if (state.now.part.value?.available !== true) return null;
    const works = state.records.part.value?.records.works ?? [];
    const slices = listSwarmAttributionSlices(state);
    const tallies = new Map<string, LiveAgentTally>();
    const tallyOf = (workId: string) => {
        const tally = tallies.get(workId) ?? {inSwarm: 0, outside: 0};
        tallies.set(workId, tally);
        return tally;
    };
    for (const agent of currentAgents(state)) {
        if (agent.state !== "working") continue;
        const placed = attributeLive({root: agent.checkoutRoot === state.context.mainRoot ? null : agent.checkoutRoot, branch: agent.branch}, works, slices);
        if (placed.swarmWorkId !== null) tallyOf(placed.swarmWorkId).inSwarm += 1;
        if (placed.workId !== null && placed.workId !== placed.swarmWorkId) tallyOf(placed.workId).outside += 1;
    }
    return tallies;
}

type BranchTip = {branch: string; sha: string; subject: string; at: string; merged: boolean};
type GitRecent = {available: boolean; error: string | null; fetchedAt: string | null; tips: BranchTip[]};

export class NowView {
    private recent: GitRecent = {available: false, error: null, fetchedAt: null, tips: []};
    private recentExpires = 0;
    private gitFailures = 0;
    private reading: Promise<GitRecent> | null = null;
    /** 分支末端是“把 master 并进来”时，它前面那个自己的提交；提交不会变，按提交号留着。 */
    private readonly ownCommits = new Map<string, {subject: string; at: string} | null>();

    constructor(
        private readonly state: PanelState,
        private readonly env: NodeJS.ProcessEnv,
        private readonly log: (message: string) => void,
        private readonly clock: () => number = Date.now,
    ) {}

    async view(): Promise<NowData> {
        const {state} = this;
        const [live, git] = await Promise.all([state.freshNow(), this.recentTips()]);
        const works = state.records.part.value?.records.works ?? [];
        const slices = listSwarmAttributionSlices(state);
        const nowMs = this.clock();
        const place = (root: string | null, branch: string | null): Placement => ({
            ...attributeLive({root: root === state.context.mainRoot ? null : root, branch}, works, slices),
            checkoutKey: root === null ? null : state.keyOf(root),
        });
        const minutesSince = (at: string | null) => (at === null ? null : Math.max(0, Math.floor((nowMs - Date.parse(at)) / 60_000)));
        const agents = currentAgents(state).map((agent) => ({
            ...agent,
            ...place(agent.checkoutRoot, agent.branch),
            quietMinutes: minutesSince(agent.updatedAt),
            runningMinutes: minutesSince(agent.startedAt),
        }));
        const workingNow = agents.filter((agent) => agent.state === "working");
        const summaries = listSwarmSummaries(state, this.env);
        const since = new Date(nowMs - DAY_MS).toISOString();
        const checkoutOfBranch = new Map(state.checkouts.filter((checkout) => !checkout.prunable && checkout.branch !== null).map((checkout) => [checkout.branch!, checkout.root]));
        const boards = works.flatMap((work) => [
            ...work.artifacts.map((artifact) => ({taskId: null as string | null, artifact})),
            ...work.tasks.flatMap((task) => task.artifacts.map((artifact) => ({taskId: task.taskId as string | null, artifact}))),
        ].flatMap(({taskId, artifact}): DeliveredItem[] => {
            if (artifact.publishedAt === null || Date.parse(artifact.publishedAt) < nowMs - DAY_MS) return [];
            return [{kind: "board", workId: work.workId, taskId, artifactId: artifact.artifactId, title: artifact.title, at: new Date(artifact.publishedAt).toISOString(), waiting: artifact.waiting}];
        }));
        const branches = git.tips.filter((tip) => tip.at >= since).map((tip): DeliveredItem => ({kind: "branch", ...tip, ...place(checkoutOfBranch.get(tip.branch) ?? null, tip.branch)}));
        return {
            waitingForOwner: [
                ...swarmItems(summaries),
                ...recordItems(state.records.part.value?.records.inbox ?? []),
                ...agents.filter((agent) => agent.state === "waiting").map((agent): WaitingItem => ({kind: "agent", agent})),
            ],
            workingNow,
            recentDelivered: [...branches, ...boards].sort((left, right) => right.at.localeCompare(left.at)).slice(0, DELIVERED_LIMIT),
            deliveredTotal: branches.length + boards.length,
            swarms: summaries.map((summary) => ({...summary, liveAgentCount: workingNow.filter((agent) => agent.workId === summary.workId || agent.swarmWorkId === summary.workId).length})),
            sources: {
                orca: {available: live.available, error: live.error, fetchedAt: live.fetchedAt},
                git: {available: git.available, error: git.error, fetchedAt: git.fetchedAt},
                records: {fetchedAt: state.records.part.at},
            },
        };
    }

    /** 只回快照里有的会话：别的仓库的会话 id 在这里与不存在的一样。 */
    async tail(sessionId: string): Promise<AgentTail | null> {
        if (!currentAgents(this.state).some((agent) => agent.sessionId === sessionId)) return null;
        return this.state.orca.tail(sessionId);
    }

    private recentTips(): Promise<GitRecent> {
        if (this.clock() < this.recentExpires) return Promise.resolve(this.recent);
        this.reading ??= this.readTips()
            .then((recent) => {
                this.gitFailures = 0;
                return recent;
            })
            .catch((error: unknown) => {
                if (!(error instanceof Error)) throw error;
                this.gitFailures += 1;
                if (this.recent.fetchedAt !== null && this.gitFailures <= GIT_MAX_TRANSIENT_FAILURES) {
                    this.log(`读近 24 小时的分支单次失败（第 ${this.gitFailures} 次），继续沿用上次可用快照：${error.message}`);
                    return {...this.recent, available: true, error: null};
                }
                this.log(`读近 24 小时的分支连续失败（第 ${this.gitFailures} 次），沿用上一次快照并标记暂不可用：${error.message}`);
                return {...this.recent, available: false, error: "git 读不出最近的分支"};
            })
            .then((recent) => {
                this.recent = recent;
                this.recentExpires = this.clock() + GIT_TTL_MS;
                return recent;
            })
            .finally(() => {
                this.reading = null;
            });
        return this.reading;
    }

    private async git(args: readonly string[]): Promise<string> {
        const result = await runGit(this.state.context.mainRoot, args, {readOnly: true, timeoutMs: GIT_TIMEOUT_MS});
        if (result.timedOut) throw new Error(`git ${args[0]} 超过 ${GIT_TIMEOUT_MS} 毫秒`);
        if (result.exitCode !== 0) throw new Error(result.stderr.trim());
        return result.stdout;
    }

    private async readTips(): Promise<GitRecent> {
        const master = MASTER_REF.replace(/^refs\/heads\//u, "");
        const [refs, mainline] = await Promise.all([
            this.git(["for-each-ref", "--sort=-committerdate", `--format=%(refname:lstrip=2)%09%(objectname)%09%(committerdate:unix)%09%(ahead-behind:${MASTER_REF})%09%(subject)`, "refs/heads"]),
            this.git(["rev-list", "--first-parent", "--since=25.hours", MASTER_REF]),
        ]);
        const onMainline = new Set(splitLines(mainline));
        const cutoff = this.clock() - DAY_MS;
        const tips: BranchTip[] = [];
        for (const line of splitLines(refs)) {
            const [branch, sha, unix, counts, ...subject] = line.split("\t") as [string, string, string, string, ...string[]];
            const atMs = Number(unix) * 1000;
            // 按提交时间倒序，第一条过期的之后都过期。
            if (atMs < cutoff) break;
            // 停在 master 主线上的分支（刚建还没提交、已快进）没有自己的交付，master 那一行已经代表它。
            if (branch !== master && onMainline.has(sha)) continue;
            const merged = branch === master || counts.startsWith("0 ");
            const own = branch !== master && /^Merge branch '?(?:master|main)'?/u.test(subject.join("\t")) ? await this.ownCommit(sha) : null;
            tips.push({branch, sha, merged, subject: publicText(own?.subject ?? subject.join("\t"), SUBJECT_LIMIT), at: own?.at ?? new Date(atMs).toISOString()});
        }
        return {available: true, error: null, fetchedAt: new Date(this.clock()).toISOString(), tips};
    }

    private async ownCommit(sha: string): Promise<{subject: string; at: string} | null> {
        const known = this.ownCommits.get(sha);
        if (known !== undefined) return known;
        const [unix, ...subject] = (await this.git(["log", "-1", "--first-parent", "--no-merges", "--format=%ct%x09%s", sha])).trim().split("\t");
        const own = subject.length === 0 ? null : {subject: subject.join("\t"), at: new Date(Number(unix) * 1000).toISOString()};
        this.ownCommits.set(sha, own);
        return own;
    }
}
