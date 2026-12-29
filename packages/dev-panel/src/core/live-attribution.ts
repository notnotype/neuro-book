import {basename} from "node:path";

/**
 * 实时会话与分支在界面上归到哪个 Work、哪个 Task。只供显示：不参与 Task 的执行位置、租约与写入判定
 * （那些仍用 `checkoutNamedForTask` 的严格前缀），所以这里可以认 `w76-t05-` 这种短号。
 * 认不准就返回“未归属”：同号的 Work 或 Task 有几个时不挑一个。
 */

export type AttributionTask = {taskId: string};
export type AttributionWork = {workId: string; tasks: readonly AttributionTask[]};
/** 蜂群登记的切片：`workId` 是配置所在的 Work；切片可能是从别的 Work、Task 接过来的。 */
export type AttributionSlice = {
    swarmWorkId: string;
    nodeId: string;
    branch: string | null;
    worktreeName: string | null;
    sourceWorkId: string | null;
    sourceTaskId: string | null;
};
export type LiveAttributionRule = "swarm" | "task-number" | "work-number" | "unassigned";
export type LiveAttribution = {
    rule: LiveAttributionRule;
    workId: string | null;
    taskId: string | null;
    /** 命中蜂群登记的切片时，切片所在的蜂群与节点；它可能与 `workId` 不同。 */
    swarmWorkId: string | null;
    nodeId: string | null;
};

const UNASSIGNED: LiveAttribution = {rule: "unassigned", workId: null, taskId: null, swarmWorkId: null, nodeId: null};
/** 名字开头的 `w76`、`w00076-t05`；后面必须是分隔或结尾，`w76x` 不算。 */
const NUMBERS_RE = /^w(\d{1,5})(?:-t(\d{1,3}))?(?=$|[-_.])/iu;

function numbersIn(name: string | null): {work: number; task: number | null} | null {
    if (!name) return null;
    const match = NUMBERS_RE.exec(name);
    return match ? {work: Number(match[1]), task: match[2] === undefined ? null : Number(match[2])} : null;
}

/** 编号唯一对上时返回那一个；没有或有几个都返回 null。 */
function only<T>(items: readonly T[], idOf: (item: T) => string, prefix: "w" | "t", number: number): T | null {
    const found = items.filter((item) => {
        const match = new RegExp(`^${prefix}(\\d+)(?=$|-)`, "iu").exec(idOf(item));
        return match !== null && Number(match[1]) === number;
    });
    return found.length === 1 ? found[0]! : null;
}

export function shortBranch(branch: string | null): string | null {
    return branch === null ? null : branch.replace(/^refs\/heads\//u, "");
}

function lastSegment(branch: string | null): string | null {
    return branch === null ? null : branch.slice(branch.lastIndexOf("/") + 1);
}

function bySlice(works: readonly AttributionWork[], slices: readonly AttributionSlice[], directory: string | null, branch: string | null): LiveAttribution | null {
    const hits = slices.filter((slice) => (branch !== null && shortBranch(slice.branch) === branch) || (directory !== null && slice.worktreeName === directory));
    if (hits.length === 0) return null;
    const first = hits[0]!;
    // 同一分支登记在几个节点或几个蜂群上：说不清是哪个，退回按编号认。
    if (hits.some((slice) => slice.swarmWorkId !== first.swarmWorkId || slice.nodeId !== first.nodeId)) return null;
    const work = works.find((candidate) => candidate.workId === (first.sourceWorkId ?? first.swarmWorkId)) ?? works.find((candidate) => candidate.workId === first.swarmWorkId);
    if (!work) return null;
    const task = first.sourceTaskId === null ? null : work.tasks.find((candidate) => candidate.taskId === first.sourceTaskId) ?? null;
    return {rule: "swarm", workId: work.workId, taskId: task?.taskId ?? null, swarmWorkId: first.swarmWorkId, nodeId: first.nodeId};
}

/** `root` 是 worktree 的绝对路径（主工作区传 null，它的目录名不代表 Work）；`branch` 可带 `refs/heads/`。 */
export function attributeLive(input: {root: string | null; branch: string | null}, works: readonly AttributionWork[], slices: readonly AttributionSlice[] = []): LiveAttribution {
    const directory = input.root === null ? null : basename(input.root);
    const branch = shortBranch(input.branch);
    const slice = bySlice(works, slices, directory, branch);
    if (slice?.taskId) return slice;

    const byDirectory = numbersIn(directory);
    const byBranch = numbersIn(lastSegment(branch));
    const numbers = byDirectory ?? byBranch;
    const work = numbers === null ? null : only(works, (item) => item.workId, "w", numbers.work);
    // 目录名没写 Task 时，只在分支指向同一个 Work 时用分支上的 Task 编号补。
    const taskNumber = numbers?.task ?? (byBranch !== null && byBranch.work === numbers?.work ? byBranch.task : null);
    const task = work === null || taskNumber === null ? null : only(work.tasks, (item) => item.taskId, "t", taskNumber);
    if (slice) return task && work?.workId === slice.workId ? {...slice, taskId: task.taskId} : slice;
    if (work === null) return UNASSIGNED;
    return {rule: task ? "task-number" : "work-number", workId: work.workId, taskId: task?.taskId ?? null, swarmWorkId: null, nodeId: null};
}
