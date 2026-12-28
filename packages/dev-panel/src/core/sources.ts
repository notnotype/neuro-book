import {basename} from "node:path";
import {isNbdevError, NbdevError, type Warning} from "./errors.js";
import {gitOutput, runGit, splitLines, splitNul} from "./git.js";
import {WORK_ID_PATTERN} from "./ids.js";
import {findWork, isClaimedTask, type Registry} from "./registry.js";
import {MASTER_REF, WORKS_ROOT, type CheckoutInfo} from "./repo.js";

/**
 * 过渡期判定的缓存（常驻的面板用；命令行每次现算，不传）。已提交的部分只取决于 master 与该 checkout 的 HEAD，按两者缓存；
 * 未提交的部分（`uncommitted_branch_records` 的来源）要逐个 checkout 跑 `git status`，判定时只读缓存、从不现算，
 * 由面板在后台用 `refreshUncommittedRecords` 刷新：记录重算排在写接口的回应前面，不能等一百多个 checkout。
 * 登记表不在缓存里：它影响的执行 worktree 与 Task 来源每次都按现读的登记表算。
 */
export type BranchChangesCache = {committed: Map<string, Set<string>>; uncommitted: Map<string, Set<string>>};

export function createBranchChangesCache(): BranchChangesCache {
    return {committed: new Map(), uncommitted: new Map()};
}

/** 过渡期里一个 Work 的执行 worktree 与其余副本。 */
export type ExecutionCheckout = {chosen: CheckoutInfo; rule: "home" | "name" | "recent"; others: CheckoutInfo[]};

/**
 * `findBranchRecordChanges` 的取舍。`workId` 只判这一个 Work（写事务只关心正在写的那个）；
 * `uncommitted: false` 不看未提交的改动（它只产生警告，不影响判定，丢弃警告的调用方不该为它付钱）。
 */
export type BranchChangesOptions = {cache?: BranchChangesCache | null; uncommitted?: boolean; workId?: string};

/** 后台逐个跑 `git status` 时同时最多几个，留出名额给同一进程里的写请求。 */
const STATUS_PARALLEL = 4;

function workIdOfPath(path: string): string | null {
    const segments = path.split("/");
    if (`${segments[0]}/${segments[1]}` !== WORKS_ROOT) return null;
    const workId = segments[2] ?? "";
    return WORK_ID_PATTERN.test(workId) ? workId : null;
}

/**
 * 两份 diff 的交集里，去掉分支上只是留着 `master` 旧版本的路径：分支上的 blob 等于 merge-base 的版本，
 * 或等于 `master` 自 merge-base 以来任一提交里的版本，就是旧副本。t05 的迁移先把记录合进 master、再把分支恢复成
 * master 的版本；之后 master 每改一次，这些路径都会同时出现在两份 diff 里，只有比对 blob 才分得出不是分支改的。
 */
async function withoutStaleCopies(mainRoot: string, head: string, candidates: readonly string[]): Promise<string[]> {
    if (candidates.length === 0) return [];
    const base = (await gitOutput(mainRoot, ["merge-base", MASTER_REF, head], {readOnly: true})).trim();
    const history = await gitOutput(mainRoot, ["log", "--no-renames", "--format=%x00%H", "--name-only", `${base}..${MASTER_REF}`, "--", `${WORKS_ROOT}/`], {readOnly: true});
    const masterCommitsByPath = new Map<string, string[]>();
    for (const chunk of history.split("\0")) {
        const [commit, ...paths] = splitLines(chunk);
        if (!commit) continue;
        for (const path of paths) {
            const commits = masterCommitsByPath.get(path);
            if (commits) commits.push(commit);
            else masterCommitsByPath.set(path, [commit]);
        }
    }
    const queries: Array<{path: string; role: "branch" | "known"}> = [];
    const lines: string[] = [];
    for (const path of candidates) {
        const revisions: Array<[string, "branch" | "known"]> = [[head, "branch"], [base, "known"], ...(masterCommitsByPath.get(path) ?? []).map((commit): [string, "known"] => [commit, "known"])];
        for (const [rev, role] of revisions) {
            queries.push({path, role});
            lines.push(`${rev}:${path}\n`);
        }
    }
    const output = splitLines(await gitOutput(mainRoot, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], {readOnly: true, input: lines.join("")}));
    const branchBlob = new Map<string, string>();
    const knownBlobs = new Map<string, Set<string>>();
    for (const [index, query] of queries.entries()) {
        const [oid, type] = (output[index] ?? "").split(" ");
        if (!oid || type !== "blob") continue;
        if (query.role === "branch") branchBlob.set(query.path, oid);
        else {
            const known = knownBlobs.get(query.path) ?? new Set<string>();
            known.add(oid);
            knownBlobs.set(query.path, known);
        }
    }
    return candidates.filter((path) => {
        const blob = branchBlob.get(path);
        return blob === undefined || !knownBlobs.get(path)?.has(blob);
    });
}

/**
 * 判定哪些 Work 的记录还在分支上维护（过渡期，现算不存标记）。
 * 一个路径要同时满足：分支自分出以来新增或改过（`master...HEAD` 的 AM），与当前 `master` 仍不同（`master HEAD`），
 * 而且不是 `master` 某个旧版本的副本（见 `withoutStaleCopies`）。
 * 只有未提交改动的 worktree 不算，只给 `uncommitted_branch_records` 警告。
 */
export async function findBranchRecordChanges(mainRoot: string, checkouts: readonly CheckoutInfo[], options: BranchChangesOptions = {}): Promise<{changes: Map<string, CheckoutInfo[]>; warnings: Warning[]}> {
    const cache = options.cache ?? null;
    const scope = options.workId === undefined ? `${WORKS_ROOT}/` : `${WORKS_ROOT}/${options.workId}/`;
    const changes = new Map<string, CheckoutInfo[]>();
    const warnings: Warning[] = [];
    const master = await runGit(mainRoot, ["rev-parse", "--verify", "--quiet", MASTER_REF], {readOnly: true});
    if (master.exitCode !== 0) {
        throw new NbdevError("master_not_found", "仓库里没有 master 分支：记录只放主工作区的 master", {details: {mainRoot}});
    }
    const masterSha = master.stdout.trim();
    const linked = checkouts.filter((checkout) => !checkout.isMain);
    const readable: CheckoutInfo[] = [];
    for (const checkout of linked) {
        if (checkout.prunable) {
            warnings.push({code: "prunable_worktree", message: `已登记的 worktree 目录不存在，跳过：${checkout.root}`, details: {checkout: checkout.root}});
        } else if (/^0*$/u.test(checkout.head)) {
            warnings.push({code: "worktree_skipped", message: `worktree 的 HEAD 还没有提交，跳过：${checkout.root}`, details: {checkout: checkout.root, reason: "unborn_head"}});
        } else {
            readable.push(checkout);
        }
    }
    const touched = await headsWithRecordCommits(mainRoot, masterSha, readable.map((checkout) => checkout.head), scope);
    const results = await Promise.all(readable.map(async (checkout) => {
        try {
            return await branchChangesOf(mainRoot, checkout, {masterSha, scope, committed: touched.has(checkout.head), uncommitted: options.uncommitted ?? true, cache});
        } catch (error) {
            // 与 master 没有共同祖先、浅克隆截断了历史等：只影响这一个 worktree，跳过它，别让整个 status 与写命令失败。
            if (!isNbdevError(error) || error.code !== "git_failed") throw error;
            warnings.push({code: "worktree_skipped", message: `读不出 worktree 相对 master 的记录改动，跳过：${checkout.root}`, details: {checkout: checkout.root, reason: "git_failed", detail: error.message}});
            return null;
        }
    }));
    for (const result of results) {
        if (!result) continue;
        const {checkout, committed, uncommittedOnly} = result;
        for (const workId of committed) {
            const copies = changes.get(workId);
            if (copies) copies.push(checkout);
            else changes.set(workId, [checkout]);
        }
        if (uncommittedOnly.size > 0) {
            warnings.push({
                code: "uncommitted_branch_records",
                message: `worktree 里有未提交的记录改动，没有算作“来自分支”：${checkout.root}`,
                details: {checkout: checkout.root, branch: checkout.branch, workIds: [...uncommittedOnly].sort()},
            });
        }
    }
    return {changes, warnings};
}

/**
 * 哪些 HEAD 上可能有已提交的分支记录改动：从它能走到一个不在 master 里、又动过 `scope` 的提交。
 * 一百多个 worktree 也只跑两条 `rev-list`，逐个 diff 只对这里认出的做。宁可多认，不能漏认：
 * diff 里出现的改动一定来自某个这样的提交（`--full-history` 让解决冲突改了记录的合并提交也算上）。
 */
async function headsWithRecordCommits(mainRoot: string, masterSha: string, heads: readonly string[], scope: string): Promise<Set<string>> {
    const distinct = [...new Set(heads)];
    if (distinct.length === 0) return new Set();
    const input = [...distinct, `^${masterSha}`].map((rev) => `${rev}\n`).join("");
    const [graph, touching] = await Promise.all([
        runGit(mainRoot, ["rev-list", "--parents", "--stdin"], {readOnly: true, input}),
        runGit(mainRoot, ["rev-list", "--full-history", "--stdin", "--", scope], {readOnly: true, input}),
    ]);
    // 某个 HEAD 指向缺失的对象时整条命令失败：全部当作要看，逐个 diff 时再单独跳过读不出的。
    if (graph.exitCode !== 0 || touching.exitCode !== 0) return new Set(distinct);
    const parents = new Map(splitLines(graph.stdout).map((line): [string, string[]] => {
        const [commit = "", ...rest] = line.split(" ");
        return [commit, rest];
    }));
    const hits = new Set(splitLines(touching.stdout));
    const reaches = (head: string): boolean => {
        const stack = [head];
        const seen = new Set<string>();
        for (let commit = stack.pop(); commit !== undefined; commit = stack.pop()) {
            if (seen.has(commit) || !parents.has(commit)) continue;
            seen.add(commit);
            if (hits.has(commit)) return true;
            stack.push(...parents.get(commit)!);
        }
        return false;
    };
    return new Set(distinct.filter(reaches));
}

async function committedWorksOf(mainRoot: string, checkout: CheckoutInfo, scope: string): Promise<Set<string>> {
    const [sinceFork, againstMaster] = await Promise.all([
        gitOutput(mainRoot, ["diff", "--name-only", "-z", "--no-renames", "--diff-filter=AM", `${MASTER_REF}...${checkout.head}`, "--", scope], {readOnly: true}),
        gitOutput(mainRoot, ["diff", "--name-only", "-z", "--no-renames", MASTER_REF, checkout.head, "--", scope], {readOnly: true}),
    ]);
    const differing = new Set(splitNul(againstMaster));
    const candidates = splitNul(sinceFork).filter((path) => workIdOfPath(path) !== null && differing.has(path));
    const committed = new Set<string>();
    for (const path of await withoutStaleCopies(mainRoot, checkout.head, candidates)) committed.add(workIdOfPath(path)!);
    return committed;
}

async function uncommittedWorksOf(checkout: CheckoutInfo): Promise<Set<string>> {
    const uncommitted = await gitOutput(checkout.root, ["status", "--porcelain", "-z", "--no-renames", "--", `${WORKS_ROOT}/`], {readOnly: true});
    const workIds = new Set<string>();
    for (const entry of splitNul(uncommitted)) {
        const workId = workIdOfPath(entry.slice(3));
        if (workId) workIds.add(workId);
    }
    return workIds;
}

async function branchChangesOf(
    mainRoot: string,
    checkout: CheckoutInfo,
    input: {masterSha: string; scope: string; committed: boolean; uncommitted: boolean; cache: BranchChangesCache | null},
): Promise<{checkout: CheckoutInfo; committed: Set<string>; uncommittedOnly: Set<string>}> {
    const {cache} = input;
    const committedKey = `${input.masterSha}\0${checkout.head}\0${input.scope}`;
    let committed = new Set<string>();
    if (input.committed) {
        committed = cache?.committed.get(committedKey) ?? await committedWorksOf(mainRoot, checkout, input.scope);
        cache?.committed.set(committedKey, committed);
    }
    const uncommitted = !input.uncommitted ? new Set<string>() : cache ? cache.uncommitted.get(checkout.root) ?? new Set<string>() : await uncommittedWorksOf(checkout);
    const uncommittedOnly = new Set([...uncommitted].filter((workId) => !committed.has(workId)));
    return {checkout, committed, uncommittedOnly};
}

/**
 * 面板后台用：逐个 checkout 现算未提交的记录改动写进缓存，同时最多 `STATUS_PARALLEL` 个。返回有没有变化。
 * HEAD 与 index 都没变也可能有没暂存的改动，所以没有可以跳过的 checkout。读不出的沿用空集合（判定时另有 `worktree_skipped`）。
 */
export async function refreshUncommittedRecords(checkouts: readonly CheckoutInfo[], cache: BranchChangesCache): Promise<boolean> {
    const queue = checkouts.filter((checkout) => !checkout.isMain && !checkout.prunable && !/^0*$/u.test(checkout.head));
    const roots = new Set(queue.map((checkout) => checkout.root));
    let changed = false;
    const worker = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
            let found: Set<string>;
            try {
                found = await uncommittedWorksOf(next);
            } catch (error) {
                if (!isNbdevError(error) || error.code !== "git_failed") throw error;
                found = new Set();
            }
            const before = cache.uncommitted.get(next.root);
            if ([...found].sort().join() !== [...before ?? []].sort().join()) changed = true;
            cache.uncommitted.set(next.root, found);
        }
    };
    await Promise.all(Array.from({length: STATUS_PARALLEL}, worker));
    for (const root of [...cache.uncommitted.keys()]) if (!roots.has(root)) cache.uncommitted.delete(root);
    return changed;
}

/**
 * 认执行 worktree：依次按登记表的 `home` 提示、目录名（以 Work 编号开头且第二段不是 Task 号）、最近改过记录的那一份；
 * 同一条规则命中几份时取最近的，时间相同按 checkout 路径排序。
 */
export async function chooseExecutionCheckout(mainRoot: string, workId: string, candidates: readonly CheckoutInfo[], registry: Registry): Promise<ExecutionCheckout> {
    const sorted = [...candidates].sort((left, right) => left.root < right.root ? -1 : left.root > right.root ? 1 : 0);
    const others = (chosen: CheckoutInfo): CheckoutInfo[] => sorted.filter((candidate) => candidate !== chosen);
    const home = findWork(registry, workId)?.home;
    const homeMatch = home ? sorted.find((candidate) => candidate.root === home) : undefined;
    if (homeMatch) return {chosen: homeMatch, rule: "home", others: others(homeMatch)};
    const number = workId.slice(0, 6);
    const named = sorted.filter((candidate) => {
        const name = basename(candidate.root);
        return name.startsWith(`${number}-`) && !/^w\d{5}-t\d{2,3}-/u.test(name);
    });
    const pool = named.length > 0 ? named : sorted;
    const rule = named.length > 0 ? "name" : "recent";
    if (pool.length === 1) return {chosen: pool[0]!, rule, others: others(pool[0]!)};
    const times = await Promise.all(pool.map(async (candidate) => {
        const output = await gitOutput(mainRoot, ["log", "-1", "--format=%ct", candidate.head, "--", `${WORKS_ROOT}/${workId}`], {readOnly: true});
        return {candidate, time: Number(output.trim() || "0")};
    }));
    // pool 已按路径排好；稳定排序保证时间相同时取路径靠前的。
    times.sort((left, right) => right.time - left.time);
    const chosen = times[0]!.candidate;
    return {chosen, rule, others: others(chosen)};
}

/**
 * 来自分支的 Work 里一个 Task 的来源：在执行 worktree 里存在、且不是经 nbdev 领号新建（登记表 `claimed`）的，算分支；
 * 其余（只在 `master` 上有的，例如已迁的与经 nbdev 新建的）算 `master`。
 */
export function taskSourceInBranchWork(registry: Registry, workId: string, taskId: string, presentInExecution: boolean): "branch" | "master" {
    return presentInExecution && !isClaimedTask(registry, workId, taskId) ? "branch" : "master";
}
