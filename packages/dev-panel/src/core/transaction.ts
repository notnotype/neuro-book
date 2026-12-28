import {createHash, randomBytes} from "node:crypto";
import {link, lstat, mkdir, readFile, rename, rm, unlink, writeFile} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {isNbdevError, NbdevError, systemErrorCode, type Warning} from "./errors.js";
import {gitOutput, runGit, splitLines, splitNul, type GitResult} from "./git.js";
import {acquireRecordsLock, agentPaths, DEFAULT_LOCK_WAIT_MS, prepareAgentDirectories, type RecordsLock} from "./lock.js";
import {AGENT_LOCAL_ROOT, claimTask, claimWork, importScanned, readRegistry, setTaskHome, writeRegistry, type Registry, type RegistryBy} from "./registry.js";
import {unsafePathReason} from "./paths.js";
import {assertMainWritable, listCheckouts, WORKS_ROOT, type CheckoutInfo, type RepoContext} from "./repo.js";
import {scannedIds, scanNumbers, type NumberScan} from "./scan.js";

/** 持锁者等 index.lock 等 Git 锁的预算。 */
export const DEFAULT_GIT_LOCK_WAIT_MS = 10_000;

export type CommitOutcome =
    | {committed: true; sha: string; paths: string[]; viaOtherCommit: boolean}
    | {committed: false; reason: "nothing_to_commit"; paths: string[]}
    | {committed: false; reason: "git_lock_timeout" | "git_failed"; writtenPaths: string[]; detail: string};

export type TransactionOptions = {
    now?: () => Date;
    lockWaitMs?: number;
    /** 记录锁在别的进程手里、开始排队时给 true，排完给 false。 */
    onLockWait?: (waiting: boolean) => void;
    gitLockWaitMs?: number;
    /**
     * 面板的写请求：取到锁之后、写第一个文件之前看一次，客户端已经断开就放锁、什么都不写（`request_aborted`）。
     * 开发者看不到结果时会再提交一次，照写就会多领一个号、多一份答复。写了之后才断开的照常提交。
     */
    signal?: AbortSignal;
};

export type WriteTx = {
    readonly context: RepoContext;
    readonly now: Date;
    readonly registry: Registry;
    readonly checkouts: readonly CheckoutInfo[];
    /** 本事务扫描时补登为 `imported` 的 id。 */
    readonly imported: readonly string[];
    /** 同一事务内只扫一次；顺带把登记表里没有的号补登为 `imported`。 */
    scan(): Promise<NumberScan>;
    /** `by` 是领号的会话（登记表的 `by` 字段），未知调用者为 null。 */
    claimWork(workId: string, by?: RegistryBy | null): void;
    claimTask(workId: string, taskId: string, by?: RegistryBy | null): void;
    /** 写 Task 的 `home`（绝对路径）；登记表里没有这个 Task 时回 false（先 `scan()` 补登）。 */
    setHome(workId: string, taskId: string, home: string): boolean;
    /** 新目录：落位时整体改名到位，目标必须不存在。`files` 的键是相对目标目录的路径。 */
    createDirectory(targetDir: string, files: Readonly<Record<string, string>>): void;
    /** 新文件：落位时独占创建（先写临时文件，再 link 到目标）。 */
    createFile(target: string, content: string): void;
    /**
     * 只留在本机、不进 Git 的新文件（答复的图片附件）：目标在 `.local/agent/` 下，与别的操作一起先写临时文件、确认锁还在再按登记的顺序落位，
     * 但不进提交，也不算 `writtenPaths`。落位中途失败时删掉已落位的，不留没有记录引用的文件。
     */
    createLocalFile(target: string, content: Uint8Array): void;
    /** 改已有文件：落位前重读，sha256 与 `expectedHash` 不同就报 `hash_mismatch`。 */
    replaceFile(target: string, content: string, expectedHash: string): void;
    /**
     * 改 `.agents/works/` 之外的仓库文件（面板编辑主工作区的文档），其余同 `replaceFile`。
     * 这里只做段检查（`unsafePathReason`）与符号链接检查；能不能改（白名单）由调用方在锁内判定。
     */
    replaceRepoFile(target: string, content: string, expectedHash: string): void;
    /** 调用方已写好的现有文件，一起提交。 */
    includePaths(paths: readonly string[]): void;
    warn(warning: Warning): void;
};

export type TransactionResult<T> = {result: T; commit: CommitOutcome; warnings: Warning[]};

type Operation =
    | {kind: "directory"; target: string; files: Readonly<Record<string, string>>}
    | {kind: "file"; target: string; content: string}
    | {kind: "local"; target: string; content: Uint8Array}
    | {kind: "replace"; target: string; content: string; expectedHash: string};

export function sha256(text: string | Buffer): string {
    return createHash("sha256").update(text).digest("hex");
}

/** 目标必须在 `<主工作区>/.agents/works/` 下，不含 `..`，路径上任何一级都不能是符号链接。 */
function normalizeRecordPath(path: string): string {
    const normalized = path.replaceAll("\\", "/");
    const segments = normalized.split("/");
    if (!normalized.startsWith(`${WORKS_ROOT}/`) || segments.some((segment) => segment === "" || segment === "." || segment === ".." || segment === ".git")) {
        throw new NbdevError("unsafe_path", `只能写 ${WORKS_ROOT}/ 下的记录：${path}`, {details: {path}});
    }
    return normalized;
}

/** 本机文件只能写在 `.local/agent/` 下，不含 `..`。`.local/` 属于用户区、可能整个是符号链接，所以不查链接（与登记表、租约一样）。 */
function normalizeLocalPath(path: string): string {
    if (!path.startsWith(`${AGENT_LOCAL_ROOT}/`) || path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
        throw new NbdevError("unsafe_path", `只能写 ${AGENT_LOCAL_ROOT}/ 下的本机文件：${path}`, {details: {path}});
    }
    return path;
}

/** 仓库里的任意文件：段检查与面板读文件的守卫相同（拒绝 `..`、`.git`、`node_modules`、`.env*`、`.local` 等）。 */
function normalizeRepoPath(path: string): string {
    const reason = unsafePathReason(path);
    if (reason !== null) throw new NbdevError("unsafe_path", `不能写这个路径（${reason}）：${path}`, {details: {path, reason}});
    return path;
}

export async function assertNoSymlinkOnPath(mainRoot: string, relativePath: string): Promise<void> {
    const segments = relativePath.split("/");
    for (let index = 1; index <= segments.length; index += 1) {
        const partial = segments.slice(0, index).join("/");
        let stats;
        try {
            stats = await lstat(resolve(mainRoot, partial));
        } catch (error) {
            if (systemErrorCode(error) === "ENOENT") return;
            throw error;
        }
        if (stats.isSymbolicLink()) throw new NbdevError("unsafe_path", `记录路径经过符号链接：${partial}`, {details: {path: relativePath, symlink: partial}});
    }
}

async function pathExists(path: string): Promise<boolean> {
    try {
        await lstat(path);
        return true;
    } catch (error) {
        if (systemErrorCode(error) === "ENOENT") return false;
        throw error;
    }
}

/** 这个操作写进仓库、要提交的路径；本机文件不提交，没有。 */
function operationPaths(operation: Operation): string[] {
    if (operation.kind === "local") return [];
    if (operation.kind === "directory") return Object.keys(operation.files).map((file) => `${operation.target}/${file}`);
    return [operation.target];
}

/** 在动第一个目标之前查完全部冲突：路径护栏、目标已存在、哈希不一致。 */
async function validateOperations(mainRoot: string, operations: readonly Operation[], included: readonly string[]): Promise<void> {
    for (const operation of operations) {
        if (operation.kind !== "local") await assertNoSymlinkOnPath(mainRoot, operation.target);
        const absolute = resolve(mainRoot, operation.target);
        if (operation.kind === "replace") {
            const current = await readFile(absolute).catch((error: unknown) => {
                if (systemErrorCode(error) === "ENOENT") throw new NbdevError("target_missing", `要改的文件不存在：${operation.target}`, {details: {path: operation.target}});
                throw error;
            });
            const actual = sha256(current);
            if (actual !== operation.expectedHash) {
                throw new NbdevError("hash_mismatch", `文件在读取之后被改过：${operation.target}`, {details: {path: operation.target, expected: operation.expectedHash, actual}});
            }
        } else if (await pathExists(absolute)) {
            throw new NbdevError("target_exists", `目标已存在：${operation.target}`, {details: {path: operation.target}});
        }
    }
    // 一起提交的路径来自用户输入（`answers ack --include`）：目录与被忽略的文件会让落位之后的 git hash-object 或 git add 失败，
    // 留下写了却没提交的记录，所以在动第一个目标之前拒绝。
    for (const path of included) {
        await assertNoSymlinkOnPath(mainRoot, path);
        let stats;
        try {
            stats = await lstat(resolve(mainRoot, path));
        } catch (error) {
            if (systemErrorCode(error) === "ENOENT" || systemErrorCode(error) === "ENOTDIR") throw new NbdevError("target_missing", `要一起提交的文件不存在：${path}`, {details: {path}});
            throw error;
        }
        if (!stats.isFile()) throw new NbdevError("usage", `要一起提交的路径不是普通文件：${path}；写具体的文件（例如 Task 的 README.md）`, {details: {path, reason: "not_file"}});
    }
    if (included.length > 0) {
        // 不用 git check-ignore：它不支持 GIT_LITERAL_PATHSPECS。列出“未跟踪且被忽略”的，正是 git add 会拒绝的那些。
        const ignored = splitNul(await gitOutput(mainRoot, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--", ...included], {readOnly: true}));
        if (ignored.length > 0) throw new NbdevError("usage", `要一起提交的文件被 .gitignore 忽略，提交不了：${ignored.join("、")}`, {details: {paths: ignored, reason: "ignored"}});
    }
}

async function stageOperations(txDir: string, operations: readonly Operation[]): Promise<string[]> {
    await mkdir(txDir, {recursive: true});
    const staged: string[] = [];
    for (const [index, operation] of operations.entries()) {
        const stagedPath = join(txDir, String(index));
        if (operation.kind === "directory") {
            for (const [file, content] of Object.entries(operation.files)) {
                const path = join(stagedPath, file);
                await mkdir(dirname(path), {recursive: true});
                await writeFile(path, content, {encoding: "utf8", flag: "wx"});
            }
        } else {
            await writeFile(stagedPath, operation.content, {encoding: "utf8", flag: "wx"});
        }
        staged.push(stagedPath);
    }
    return staged;
}

async function applyOperation(mainRoot: string, operation: Operation, stagedPath: string): Promise<void> {
    const absolute = resolve(mainRoot, operation.target);
    await mkdir(dirname(absolute), {recursive: true});
    if (operation.kind === "directory") {
        // Linux 的 rename 能覆盖空目录，所以落位前再查一次；检查与改名之间只剩不经锁的手工建目录。
        if (await pathExists(absolute)) throw new NbdevError("target_exists", `目标已存在：${operation.target}`, {details: {path: operation.target}});
        await rename(stagedPath, absolute);
    } else if (operation.kind === "file" || operation.kind === "local") {
        try {
            await link(stagedPath, absolute);
        } catch (error) {
            if (systemErrorCode(error) === "EEXIST") throw new NbdevError("target_exists", `目标已存在：${operation.target}`, {details: {path: operation.target}});
            throw error;
        }
        await unlink(stagedPath);
    } else {
        const actual = sha256(await readFile(absolute));
        if (actual !== operation.expectedHash) {
            throw new NbdevError("hash_mismatch", `文件在读取之后被改过：${operation.target}`, {details: {path: operation.target, expected: operation.expectedHash, actual}});
        }
        await rename(stagedPath, absolute);
    }
}

/** 连续这么多次 128 都没见到 index.lock，就不再当作锁冲突重试。 */
const MAX_UNEXPLAINED_128 = 5;

type GitLockState = {indexLockPath: string; deadline: number; sawIndexLock: boolean};

/**
 * 128 是 Git 通用的 fatal 退出码，锁冲突（index.lock 被编辑器、别的会话的 git status 短暂占着）只是其中一种。
 * add 与限定路径的 commit 都可以安全重放，所以 128 一律在预算内重试，不以“锁文件此刻在不在”为前提（查的时候它可能已经消失）；
 * 但只有重试期间真的见过 index.lock，才把最终失败报成锁超时，连续多次 128 都没见到锁就提前停下。
 */
async function retryOnGitLock(mainRoot: string, args: readonly string[], state: GitLockState): Promise<GitResult> {
    let unexplained = 0;
    for (;;) {
        const result = await runGit(mainRoot, args);
        if (result.exitCode !== 128) return result;
        if (await pathExists(state.indexLockPath)) {
            state.sawIndexLock = true;
            unexplained = 0;
        } else {
            unexplained += 1;
        }
        if (Date.now() >= state.deadline || unexplained >= MAX_UNEXPLAINED_128) return result;
        await sleep(100 + Math.floor(Math.random() * 200));
    }
}

/**
 * 提交没有正常完成（add 或 commit 失败，或暂存区里这些路径与 HEAD 相同）时，按结果而不是按 Git 的退出码判定：
 * HEAD 里这些路径的 blob 都等于本次写入的内容时，`<起始HEAD>..HEAD` 有触及它们的提交就是被别的提交带走了，没有就是无需提交；
 * 否则才是真的失败。别的会话不带路径的提交可能发生在我们的 `diff --cached` 之后、`commit` 之前。
 */
export async function resolveCommitOutcome(mainRoot: string, input: {
    startHead: string;
    paths: readonly string[];
    expectedBlobs: ReadonlyMap<string, string>;
    lastFailure: GitResult | null;
    timedOut: boolean;
}): Promise<CommitOutcome> {
    const listing = await gitOutput(mainRoot, ["ls-tree", "-r", "-z", "HEAD", "--", ...input.paths], {readOnly: true});
    const headBlobs = new Map<string, string>();
    for (const entry of splitNul(listing)) {
        const tab = entry.indexOf("\t");
        const oid = entry.slice(0, tab).split(" ")[2];
        if (oid) headBlobs.set(entry.slice(tab + 1), oid);
    }
    const allInHead = input.paths.every((path) => headBlobs.get(path) === input.expectedBlobs.get(path));
    if (allInHead) {
        const touching = splitLines(await gitOutput(mainRoot, ["log", "--format=%H", `${input.startHead}..HEAD`, "--", ...input.paths], {readOnly: true}));
        if (touching.length > 0) return {committed: true, sha: touching[0]!, paths: [...input.paths], viaOtherCommit: true};
        return {committed: false, reason: "nothing_to_commit", paths: [...input.paths]};
    }
    return {
        committed: false,
        reason: input.timedOut ? "git_lock_timeout" : "git_failed",
        writtenPaths: [...input.paths],
        detail: input.lastFailure ? `git 退出码 ${input.lastFailure.exitCode}：${input.lastFailure.stderr.trim()}` : "HEAD 里的内容与写入的不一致",
    };
}

/**
 * 落位之后、`git add` 之前重读本次写入的每个文件：别的会话（不经 nbdev、不取锁）可能在这之间又改了同一个文件，
 * 路径限定的提交会把它的改动当成我们的一起提交。不一样就不提交，报 `changed_after_write`。
 * 返回各路径应有的 blob：写入的按写入的内容算（`--path` 让 Git 按这个路径的属性过滤，与 `git add` 一致），一起提交的现有文件按工作区算。
 */
async function verifyWritten(mainRoot: string, paths: readonly string[], written: ReadonlyMap<string, string>): Promise<Map<string, string>> {
    const changed: string[] = [];
    for (const [path, content] of written) {
        if (sha256(await readFile(resolve(mainRoot, path))) !== sha256(content)) changed.push(path);
    }
    if (changed.length > 0) {
        throw new NbdevError("changed_after_write", `写完之后、提交之前有别的进程又改了：${changed.join("、")}；你的改动已在工作区，没有提交`, {details: {changed}});
    }
    const blobs = new Map<string, string>();
    const others = paths.filter((path) => !written.has(path));
    const otherHashes = others.length > 0 ? splitLines(await gitOutput(mainRoot, ["hash-object", "--", ...others], {readOnly: true})) : [];
    others.forEach((path, index) => blobs.set(path, otherHashes[index] ?? ""));
    for (const [path, content] of written) {
        blobs.set(path, (await gitOutput(mainRoot, ["hash-object", "--stdin", `--path=${path}`], {readOnly: true, input: content})).trim());
    }
    return blobs;
}

/** 提交里这些路径的 blob 与应有的不同：核对之后、`git add` 之前的一瞬间有别的改动混了进来。 */
async function foreignChanges(mainRoot: string, sha: string, expectedBlobs: ReadonlyMap<string, string>): Promise<string[]> {
    const listing = splitNul(await gitOutput(mainRoot, ["ls-tree", "-r", "-z", sha, "--", ...expectedBlobs.keys()], {readOnly: true}));
    const committed = new Map(listing.map((entry) => {
        const tab = entry.indexOf("\t");
        return [entry.slice(tab + 1), entry.slice(0, tab).split(" ")[2] ?? ""] as const;
    }));
    return [...expectedBlobs].filter(([path, blob]) => committed.get(path) !== blob).map(([path]) => path);
}

/** `foreign`：自己的提交里与写入内容不同的路径（见 `foreignChanges`）。 */
async function commitPaths(mainRoot: string, input: {paths: readonly string[]; written: ReadonlyMap<string, string>; message: string; startHead: string; budgetMs: number}): Promise<{commit: CommitOutcome; foreign: string[]}> {
    const lockState: GitLockState = {
        indexLockPath: (await gitOutput(mainRoot, ["rev-parse", "--path-format=absolute", "--git-path", "index.lock"], {readOnly: true})).trim(),
        deadline: Date.now() + input.budgetMs,
        sawIndexLock: false,
    };
    const expectedBlobs = await verifyWritten(mainRoot, input.paths, input.written);
    const resolveWith = (lastFailure: GitResult | null) => resolveCommitOutcome(mainRoot, {
        startHead: input.startHead,
        paths: input.paths,
        expectedBlobs,
        lastFailure,
        timedOut: lastFailure?.exitCode === 128 && lockState.sawIndexLock,
    });
    const add = await retryOnGitLock(mainRoot, ["add", "--", ...input.paths], lockState);
    if (add.exitCode !== 0) return {commit: await resolveWith(add), foreign: []};
    // 暂存区里这些路径与 HEAD 相同时（被别的提交带走、或写回了原值），commit 以 1 退出，同样交给 resolveCommitOutcome 判定。
    const commit = await retryOnGitLock(mainRoot, ["commit", "--quiet", "-m", input.message, "--", ...input.paths], lockState);
    if (commit.exitCode !== 0) return {commit: await resolveWith(commit), foreign: []};
    // 不用 rev-parse HEAD：别的会话可能紧接着又提交了一次，HEAD 已不是我们的提交。
    const sha = (await gitOutput(mainRoot, ["log", "-1", "--format=%H", `${input.startHead}..HEAD`, "--", ...input.paths], {readOnly: true})).trim();
    if (sha === "") throw new NbdevError("git_failed", "git commit 报告成功，但在起始 HEAD 之后找不到触及本次路径的提交", {details: {startHead: input.startHead, paths: [...input.paths]}});
    return {commit: {committed: true, sha, paths: [...input.paths], viaOtherCommit: false}, foreign: await foreignChanges(mainRoot, sha, expectedBlobs)};
}

function withWrittenPaths(error: unknown, writtenPaths: readonly string[]): unknown {
    if (writtenPaths.length === 0) return error;
    if (isNbdevError(error)) {
        return new NbdevError(error.code, error.message, {cause: error.cause, details: {...error.details, committed: false, writtenPaths: [...writtenPaths]}});
    }
    return new NbdevError("write_failed", `写记录中途失败：${error instanceof Error ? error.message : String(error)}`, {cause: error, details: {committed: false, writtenPaths: [...writtenPaths]}});
}

function localDate(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** `updated` 字段的取值：本机本地日期。 */
export function recordDate(date: Date): string {
    return localDate(date);
}

/** 提交要用作者与提交者身份；缺了 git commit 会以 128 失败，所以在写任何东西之前先查。 */
async function assertGitIdentity(mainRoot: string): Promise<void> {
    for (const variable of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
        const result = await runGit(mainRoot, ["var", variable], {readOnly: true});
        if (result.exitCode !== 0) {
            throw new NbdevError("git_identity_missing", `主工作区没有可用的 Git 提交身份（${variable}），先配置 user.name 与 user.email`, {
                details: {variable, stderr: result.stderr.trim()},
            });
        }
    }
}

/** 写入之前发现锁已不属于本进程时，最多重新取锁的次数。 */
const LOCK_ATTEMPTS = 3;
const LOCK_LOST = Symbol("lock lost before writes");

type TransactionBody<T> = (tx: WriteTx) => Promise<{message: string | null; result: T}>;

/**
 * 写事务：命令行与面板的所有写入都经这里，因此串行。
 * 前置检查 → 取锁 → 锁内复查并记下起始 HEAD → body 计算并登记操作 → 校验全部目标 → 在 run/tmp 里准备 →
 * 写登记表 → 落位 → 路径限定提交（或判定无需提交）→ 放锁。各步失败时留下什么见 docs/cli.md。
 * 写登记表之前发现锁已被别人拿走（还什么都没写），就重新取锁、从头再算一遍，不报错；写了之后才发现则报 `lock_compromised`。
 * `repoWrites: false` 的事务（registry import）不要求主工作区在 master，也不碰仓库。
 */
export async function runWriteTransaction<T>(
    context: RepoContext,
    options: TransactionOptions & {repoWrites?: boolean},
    body: TransactionBody<T>,
): Promise<TransactionResult<T>> {
    const {mainRoot} = context;
    const repoWrites = options.repoWrites ?? true;
    const now = (options.now ?? (() => new Date()))();
    if (repoWrites) {
        await assertMainWritable(mainRoot);
        await assertGitIdentity(mainRoot);
    }
    await prepareAgentDirectories(mainRoot);
    for (let attempt = 1; ; attempt += 1) {
        const recordsLock = await acquireRecordsLock(mainRoot, options.lockWaitMs ?? DEFAULT_LOCK_WAIT_MS, options.onLockWait);
        const outcome = await attemptTransaction(context, {repoWrites, now, gitLockWaitMs: options.gitLockWaitMs, signal: options.signal}, body, recordsLock);
        if (outcome !== LOCK_LOST) {
            if (attempt > 1) outcome.warnings.push({code: "lock_reacquired", message: `写入之前发现记录锁被别的进程拿走，已重新取锁并重算（第 ${attempt} 次）`, details: {attempts: attempt}});
            return outcome;
        }
        if (attempt >= LOCK_ATTEMPTS) {
            throw new NbdevError("lock_compromised", `连续 ${LOCK_ATTEMPTS} 次在写入之前丢了记录锁，什么都没写`, {details: {attempts: attempt}});
        }
    }
}

async function attemptTransaction<T>(
    context: RepoContext,
    options: {repoWrites: boolean; now: Date; gitLockWaitMs?: number; signal?: AbortSignal},
    body: TransactionBody<T>,
    recordsLock: RecordsLock,
): Promise<TransactionResult<T> | typeof LOCK_LOST> {
    const {mainRoot} = context;
    const {repoWrites, now} = options;
    const warnings: Warning[] = [...recordsLock.takeovers];
    const txDir = join(agentPaths(mainRoot).tmpRoot, `${Date.now()}-${process.pid}-${randomBytes(4).toString("hex")}`);
    const written: string[] = [];
    let lost = false;
    try {
        if (repoWrites) await assertMainWritable(mainRoot);
        const startHead = repoWrites ? (await gitOutput(mainRoot, ["rev-parse", "HEAD"], {readOnly: true})).trim() : "";
        const loaded = await readRegistry(mainRoot);
        const registry = loaded.registry;
        const checkouts = await listCheckouts(mainRoot);
        const operations: Operation[] = [];
        const included: string[] = [];
        const imported: string[] = [];
        let registryChanged = false;
        let scanned: NumberScan | null = null;
        const at = now.toISOString();
        const tx: WriteTx = {
            context,
            now,
            registry,
            checkouts,
            imported,
            async scan() {
                if (scanned) return scanned;
                scanned = await scanNumbers(mainRoot, checkouts, registry);
                const added = importScanned(registry, scannedIds(scanned), at);
                if (added.length > 0) {
                    registryChanged = true;
                    imported.push(...added);
                    warnings.push(loaded.exists
                        ? {code: "unregistered_ids", message: `扫描到 ${added.length} 个登记表里没有的号，已补登为 imported（有人绕过了 nbdev）`, details: {ids: added}}
                        : {code: "registry_initialized", message: `登记表原本不存在，已按扫描结果导入 ${added.length} 个 id`, details: {count: added.length}});
                }
                return scanned;
            },
            claimWork(workId, by = null) {
                claimWork(registry, workId, at, by);
                registryChanged = true;
            },
            claimTask(workId, taskId, by = null) {
                claimTask(registry, workId, taskId, at, by);
                registryChanged = true;
            },
            setHome(workId, taskId, home) {
                const done = setTaskHome(registry, workId, taskId, home);
                if (done) registryChanged = true;
                return done;
            },
            createDirectory(targetDir, files) {
                const target = normalizeRecordPath(targetDir);
                for (const file of Object.keys(files)) normalizeRecordPath(`${target}/${file}`);
                operations.push({kind: "directory", target, files});
            },
            createFile(target, content) {
                operations.push({kind: "file", target: normalizeRecordPath(target), content});
            },
            createLocalFile(target, content) {
                operations.push({kind: "local", target: normalizeLocalPath(target), content});
            },
            replaceFile(target, content, expectedHash) {
                operations.push({kind: "replace", target: normalizeRecordPath(target), content, expectedHash});
            },
            replaceRepoFile(target, content, expectedHash) {
                operations.push({kind: "replace", target: normalizeRepoPath(target), content, expectedHash});
            },
            includePaths(paths) {
                included.push(...paths.map(normalizeRecordPath));
            },
            warn(warning) {
                warnings.push(warning);
            },
        };
        const {message, result} = await body(tx);
        const paths = [...new Set([...operations.flatMap(operationPaths), ...included])];
        await validateOperations(mainRoot, operations, included);
        const staged = await stageOperations(txDir, operations);
        // 到这里还没有写任何东西（staged 只在本事务的临时目录里）：锁丢了就从头再来，号也会重新算。
        if (!await recordsLock.isHeld()) {
            lost = true;
            return LOCK_LOST;
        }
        if (options.signal?.aborted) {
            throw new NbdevError("request_aborted", "提交写入的客户端已经断开，什么都没写", {details: {}});
        }
        if (registryChanged) await writeRegistry(mainRoot, registry);
        // 登记表已写：此后丢锁不能再悄悄重算，否则本次领的号会变成没人用的 claimed。
        if (operations.length > 0) await recordsLock.assertHealthy("落位");
        const placedLocal: string[] = [];
        try {
            for (const [index, operation] of operations.entries()) {
                await applyOperation(mainRoot, operation, staged[index]!);
                written.push(...operationPaths(operation));
                if (operation.kind === "local") placedLocal.push(operation.target);
            }
        } catch (error) {
            // 删不掉只是多留一个没人引用的本机文件，不盖过真正的错误。
            await Promise.allSettled(placedLocal.map((target) => rm(resolve(mainRoot, target), {force: true})));
            throw withWrittenPaths(error, written);
        }
        if (!repoWrites || message === null || paths.length === 0) {
            return {result, commit: {committed: false, reason: "nothing_to_commit", paths}, warnings};
        }
        // 落位之后不再查锁：提交只碰本次自己的路径，此时丢锁也不会造成重号，中途放弃反而留下未提交的文件。
        // 提交阶段里任何一条 Git 调用失败时，文件都已经写在主工作区、号已经领了：错误里带上 writtenPaths，免得调用方重跑领第二个号。
        let commit: CommitOutcome;
        try {
            const writtenContent = new Map(operations.flatMap((operation): Array<[string, string]> => operation.kind === "directory"
                ? Object.entries(operation.files).map(([file, content]) => [`${operation.target}/${file}`, content])
                : operation.kind === "local" ? [] : [[operation.target, operation.content]]));
            const committed = await commitPaths(mainRoot, {paths, written: writtenContent, message, startHead, budgetMs: options.gitLockWaitMs ?? DEFAULT_GIT_LOCK_WAIT_MS});
            commit = committed.commit;
            if (commit.committed && committed.foreign.length > 0) {
                warnings.push({code: "commit_included_foreign_changes", message: `提交里有不是这次写的内容（核对之后、提交之前混进来的）：${committed.foreign.join("、")}`, details: {sha: commit.sha, paths: committed.foreign}});
            }
            if (commit.committed && commit.viaOtherCommit) {
                warnings.push({code: "commit_via_other_commit", message: `本次的文件被别的提交一起带走了：${commit.sha}`, details: {sha: commit.sha, paths}});
            } else if (commit.committed) {
                const committedPaths = splitNul(await gitOutput(mainRoot, ["diff-tree", "--no-commit-id", "--name-only", "-r", "-z", commit.sha], {readOnly: true})).sort();
                const expected = [...paths].sort();
                if (committedPaths.join("\n") !== expected.join("\n")) {
                    warnings.push({code: "commit_paths_mismatch", message: "本次提交的路径与预期不一致", details: {sha: commit.sha, expected, committed: committedPaths}});
                }
            }
        } catch (error) {
            throw withWrittenPaths(error, paths);
        }
        return {result, commit, warnings};
    } finally {
        await rm(txDir, {recursive: true, force: true}).catch((error: unknown) => {
            warnings.push({code: "tmp_cleanup_failed", message: `删除事务临时目录失败：${error instanceof Error ? error.message : String(error)}`, details: {txDir}});
        });
        const releaseWarning = await recordsLock.release();
        // 丢锁重来时放锁必然被跳过（锁已属于别人），不必再报。
        if (releaseWarning && !lost) warnings.push(releaseWarning);
    }
}
