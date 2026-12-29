import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import type {DefaultTreeAdapterMap} from "parse5";
import {
    artifactDirPath,
    artifactFileSet,
    assertArtifactId,
    listArtifactIds,
    QUESTIONS_ARTIFACT,
    readArtifact,
    versionSeeds,
    type ArtifactRef,
} from "../core/artifacts.js";
import {publishArtifact, type ArtifactOpOptions, type PublishData, type WriteOutcome} from "../core/artifact-ops.js";
import {NbdevError, type Warning} from "../core/errors.js";
import {posterKeyForLabEmbed, posterRelPathForLabEmbed} from "../core/poster-key.js";
import {listProcRuns} from "../core/procs.js";
import {resolveTaskExecution} from "../core/checkouts.js";
import {listCheckouts, type CheckoutInfo, type RepoContext} from "../core/repo.js";
import {matchRef, readTransitionState} from "../core/status.js";
import {listTaskIds, listWorkIds} from "../core/records.js";
import {DEFAULT_DEV_PACKAGE, DEFAULT_DEV_SCRIPT, DEFAULT_LIGHT_DEV_SCRIPT, PanelDevPool} from "../server/dev-pool.js";
import {reusable, urlReady} from "./dev-ops.js";

/**
 * 历史归档海报冻结（w00022/t30 Phase 3）：
 * 扫描产物文件集中的全部 `[data-nbdev-lab]`，按目标 checkout 分组复用已有服务或临时拉起纯前端轻模式
 * `dev:lab-embed`，经无头浏览器截取清晰 WebP 存入 `_posters/<sha12>.webp`，并随 `publishArtifact`
 * 纳入产物文件集与 Git 提交。worktree 合入清理后历史评审板自动回退展示归档海报。
 */

export type ScannedLabEmbed = {
    page: string;
    component: string;
    scene: string;
    checkout: string | null;
    vp: string;
    theme: string;
    cw: string;
    backdrop: string;
    posterKey: string;
    posterRelPath: string;
};

export type PosterCaptureTask = {
    url: string;
    outPath: string;
    width?: number;
    height?: number;
};

export type PosterCaptureResult = {
    outPath: string;
    ok: boolean;
    bytes?: number;
    error?: string;
};

export type PosterCaptureRunner = (tasks: readonly PosterCaptureTask[], env: NodeJS.ProcessEnv) => Promise<PosterCaptureResult[]>;

export type FreezeArtifactItem = {
    workId: string;
    taskId: string;
    artifactId: string;
    embedsFound: number;
    captured: string[];
    skipped: Array<{posterRelPath: string; component: string; checkoutKey: string; reason: string}>;
    publish: PublishData | null;
    committed: boolean;
};

export type FreezeArtifactInput = {
    workRef: string;
    taskRef: string;
    artifactId?: string;
    packageDir?: string;
};

export type FreezeArtifactOptions = ArtifactOpOptions & {
    env?: NodeJS.ProcessEnv;
    capture?: PosterCaptureRunner;
    log?: (message: string) => void;
    readyTimeoutMs?: number;
};

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

const CAPTURE_SCRIPT_PATH = fileURLToPath(new URL("./capture-posters.mjs", import.meta.url));
const SHM = "/dev/shm";

function isElement(node: Node): node is Element {
    return "tagName" in node;
}

function attr(el: Element, name: string): string | null {
    return el.attrs.find((entry) => entry.name === name)?.value ?? null;
}

function parseViewportWidth(vp: string): {width?: number; height?: number} {
    if (vp === "phone") return {width: 390, height: 844};
    if (vp === "tablet") return {width: 768, height: 1024};
    if (vp === "1024" || vp === "700" || vp === "390") return {width: Number(vp)};
    const m = /^(\d{1,5})x(\d{1,5})$/u.exec(vp);
    if (!m) return {};
    const w = Number(m[1]);
    const h = Number(m[2]);
    return {...(w > 0 ? {width: w} : {}), ...(h > 0 ? {height: h} : {})};
}

/** 扫描产物 HTML 文件里的全部 `[data-nbdev-lab]` 元素，按 `posterKey` 去重。 */
export async function scanArtifactLabEmbeds(mainRoot: string, ref: ArtifactRef, pages: readonly string[]): Promise<ScannedLabEmbed[]> {
    if (pages.length === 0) return [];
    const {parse} = await import("parse5");
    const dir = artifactDirPath(ref);
    const seen = new Set<string>();
    const embeds: ScannedLabEmbed[] = [];

    for (const page of pages) {
        const html = await readFile(resolve(mainRoot, dir, page), "utf8");
        const doc = parse(html);
        const stack: Node[] = [...doc.childNodes].reverse();
        while (stack.length > 0) {
            const node = stack.pop()!;
            if (!isElement(node)) continue;
            const component = attr(node, "data-nbdev-lab")?.trim() ?? "";
            if (component !== "") {
                const scene = attr(node, "data-scene")?.trim() ?? "";
                const rawCheckout = attr(node, "data-checkout")?.trim() ?? "";
                const checkout = rawCheckout === "" ? null : rawCheckout;
                const vp = attr(node, "data-vp")?.trim() || "free";
                const theme = attr(node, "data-theme")?.trim() || "nbook";
                const cw = attr(node, "data-cw")?.trim() || "auto";
                const backdrop = attr(node, "data-backdrop")?.trim() || "panel";
                const identity = {component, scene, checkout, vp, theme, cw, backdrop};
                const posterKey = posterKeyForLabEmbed(identity);
                if (!seen.has(posterKey)) {
                    seen.add(posterKey);
                    embeds.push({
                        page,
                        component,
                        scene,
                        checkout,
                        vp,
                        theme,
                        cw,
                        backdrop,
                        posterKey,
                        posterRelPath: posterRelPathForLabEmbed(identity),
                    });
                }
            }
            for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
                stack.push(node.childNodes[i]!);
            }
        }
    }
    return embeds;
}

function buildEmbedCaptureUrl(baseUrl: string, embed: ScannedLabEmbed): string {
    const base = baseUrl.replace(/\/+$/u, "");
    const params = new URLSearchParams();
    params.set("embed", "1");
    params.set("c", embed.component);
    if (embed.scene) params.set("s", embed.scene);
    if (embed.vp && embed.vp !== "free") params.set("vp", embed.vp);
    if (embed.theme) params.set("theme", embed.theme);
    params.set("cw", embed.cw === "auto" ? "light" : embed.cw);
    if (embed.backdrop) params.set("bg", embed.backdrop);
    return `${base}/lab?${params.toString()}`;
}

/** 经 Node + Playwright Chrome 批量截取 WebP 归档海报；使用 `/dev/shm` 临时目录避免占满 `/tmp`。 */
export async function defaultCapturePosters(tasks: readonly PosterCaptureTask[], env: NodeJS.ProcessEnv): Promise<PosterCaptureResult[]> {
    if (tasks.length === 0) return [];
    const scratch = await mkdtemp(join(existsSync(SHM) ? SHM : tmpdir(), "nbdev-poster-"));
    try {
        const child = spawn("node", [CAPTURE_SCRIPT_PATH], {
            env: {...env, TMPDIR: scratch},
            stdio: ["pipe", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        child.stdout!.on("data", (chunk: Buffer) => {
            stdout += chunk.toString("utf8");
        });
        child.stderr!.on("data", (chunk: Buffer) => {
            stderr = (stderr + chunk.toString("utf8")).slice(-4_000);
        });
        child.stdin!.end(JSON.stringify({tasks}));
        const exitCode = await new Promise<number>((done, fail) => {
            child.on("error", fail);
            child.on("close", (code, signal) => done(code ?? (signal ? 128 : 1)));
        });
        if (exitCode !== 0) {
            throw new NbdevError("shot_failed", `归档海报截图失败（退出码 ${exitCode}）：${stderr.trim().split("\n").slice(-8).join("\n")}`);
        }
        const parsed = JSON.parse(stdout.trim()) as {results?: PosterCaptureResult[]};
        return Array.isArray(parsed.results) ? parsed.results : [];
    } finally {
        await rm(scratch, {recursive: true, force: true});
    }
}

async function findRunningDevUrl(mainRoot: string, checkoutRoot: string, packageDir: string): Promise<string | null> {
    const {runs} = await listProcRuns(mainRoot);
    const matching = runs
        .filter((run) => run.checkout === checkoutRoot && run.package === packageDir && (run.script === DEFAULT_LIGHT_DEV_SCRIPT || run.script === DEFAULT_DEV_SCRIPT) && reusable(run) && run.readyAt && run.url)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    for (const run of matching) {
        if (await urlReady(run.url!)) return run.url!;
    }
    return null;
}

async function waitDevPoolReady(pool: PanelDevPool, checkout: CheckoutInfo, checkoutKey: string, timeoutMs: number): Promise<{url: string} | {error: string}> {
    const deadline = Date.now() + timeoutMs;
    const sessionId = `freeze-${Date.now().toString(36)}`;
    while (Date.now() < deadline) {
        const res = await pool.ensure({checkout, checkoutKey, pageSessionId: sessionId, forceLowMem: true});
        if (res.status === "ready" && res.baseUrl) return {url: res.baseUrl};
        if (res.status === "failed" || res.status === "missing_checkout") {
            return {error: res.message ?? `无法拉起 ${checkoutKey} 的开发服务`};
        }
        await sleep(200);
    }
    return {error: `等待 ${checkoutKey} 开发服务就绪超时（${Math.ceil(timeoutMs / 1000)} 秒）`};
}

async function resolveTargetWorkAndTask(mainRoot: string, workRef: string, taskRef: string): Promise<{workId: string; taskId: string}> {
    const works = await listWorkIds(mainRoot);
    const matchedWorks = matchRef(works, workRef, "work");
    if (matchedWorks.length === 0) throw new NbdevError("work_not_found", `找不到 Work：${workRef}`, {details: {workRef}});
    if (matchedWorks.length > 1) throw new NbdevError("ambiguous_work", `Work 引用不唯一：${workRef}（匹配 ${matchedWorks.join("、")}）`, {details: {workRef, matches: matchedWorks}});
    const workId = matchedWorks[0]!;
    const tasks = await listTaskIds(mainRoot, workId);
    const matchedTasks = matchRef(tasks, taskRef, "task");
    if (matchedTasks.length === 0) throw new NbdevError("task_not_found", `找不到 Task：${workId}/${taskRef}`, {details: {workId, taskRef}});
    if (matchedTasks.length > 1) throw new NbdevError("ambiguous_task", `Task 引用不唯一：${workId}/${taskRef}（匹配 ${matchedTasks.join("、")}）`, {details: {workId, taskRef, matches: matchedTasks}});
    return {workId, taskId: matchedTasks[0]!};
}

function checkoutKeyMap(checkouts: readonly CheckoutInfo[]): Map<string, CheckoutInfo> {
    const map = new Map<string, CheckoutInfo>();
    for (const entry of checkouts) {
        const key = entry.isMain ? "main" : entry.root.split("/").at(-1)!;
        map.set(key, entry);
    }
    return map;
}

/** 冻结单个产物的全部 `[data-nbdev-lab]` 为 `_posters/<sha12>.webp` 并纳入产物文件集提交。 */
export async function freezeOneArtifact(
    context: RepoContext,
    ref: {workId: string; taskId: string; artifactId: string},
    options: FreezeArtifactOptions = {},
): Promise<{item: FreezeArtifactItem; publishOutcome: WriteOutcome<PublishData> | null; warnings: Warning[]}> {
    assertArtifactId(ref.artifactId);
    if (ref.artifactId === QUESTIONS_ARTIFACT) {
        throw new NbdevError("usage", `${QUESTIONS_ARTIFACT} 是 Task 的提问集，没有可冻结的 Lab 画布`, {details: {artifactId: ref.artifactId}});
    }
    const {mainRoot} = context;
    const warnings: Warning[] = [];
    const snapshot = await readArtifact(mainRoot, ref);
    const entry = snapshot.latest?.entry ?? "index.html";
    const fileSet = await artifactFileSet(mainRoot, ref, {entry, seeds: versionSeeds(snapshot.latest)});
    const htmlPages = fileSet.pages.map((p) => p.page);
    const embeds = await scanArtifactLabEmbeds(mainRoot, ref, htmlPages);

    if (embeds.length === 0) {
        return {
            item: {
                workId: ref.workId,
                taskId: ref.taskId,
                artifactId: ref.artifactId,
                embedsFound: 0,
                captured: [],
                skipped: [],
                publish: null,
                committed: false,
            },
            publishOutcome: null,
            warnings,
        };
    }

    const checkouts = await listCheckouts(mainRoot);
    const byKey = checkoutKeyMap(checkouts);
    const transition = await readTransitionState(mainRoot);
    const defaultExec = await resolveTaskExecution(mainRoot, transition, ref.workId, ref.taskId, mainRoot);
    const defaultKey = defaultExec.chosen.key;

    const groups = new Map<string, ScannedLabEmbed[]>();
    for (const embed of embeds) {
        const key = embed.checkout ?? defaultKey;
        const list = groups.get(key) ?? [];
        list.push(embed);
        groups.set(key, list);
    }

    const dir = resolve(mainRoot, artifactDirPath(ref));
    const packageDir = DEFAULT_DEV_PACKAGE;
    const capture = options.capture ?? defaultCapturePosters;
    const env = options.env ?? process.env;
    const captured: string[] = [];
    const skipped: FreezeArtifactItem["skipped"] = [];

    for (const [checkoutKey, list] of groups) {
        const checkout = byKey.get(checkoutKey);
        if (!checkout || checkout.prunable) {
            for (const embed of list) {
                skipped.push({posterRelPath: embed.posterRelPath, component: embed.component, checkoutKey, reason: "missing_checkout"});
            }
            warnings.push({
                code: "poster_checkout_missing",
                message: `找不到可用工作区「${checkoutKey}」，跳过 ${list.length} 张归档海报截取`,
                details: {checkoutKey, count: list.length},
            });
            continue;
        }

        let devUrl = await findRunningDevUrl(mainRoot, checkout.root, packageDir);
        let tempPool: PanelDevPool | null = null;
        try {
            if (!devUrl) {
                tempPool = new PanelDevPool({
                    mainRoot,
                    env,
                    log: options.log ?? (() => undefined),
                    packageDir,
                    readyTimeoutMs: options.readyTimeoutMs ?? 120_000,
                });
                const booted = await waitDevPoolReady(tempPool, checkout, checkoutKey, options.readyTimeoutMs ?? 120_000);
                if ("error" in booted) {
                    for (const embed of list) {
                        skipped.push({posterRelPath: embed.posterRelPath, component: embed.component, checkoutKey, reason: booted.error});
                    }
                    warnings.push({
                        code: "poster_capture_failed",
                        message: `无法拉起「${checkoutKey}」开发服务，跳过 ${list.length} 张归档海报：${booted.error}`,
                        details: {checkoutKey, error: booted.error},
                    });
                    continue;
                }
                devUrl = booted.url;
            }

            await mkdir(resolve(dir, "_posters"), {recursive: true});
            const tasks: PosterCaptureTask[] = list.map((embed) => ({
                url: buildEmbedCaptureUrl(devUrl!, embed),
                outPath: resolve(dir, embed.posterRelPath),
                ...parseViewportWidth(embed.vp),
            }));
            const results = await capture(tasks, env);
            for (let i = 0; i < list.length; i += 1) {
                const embed = list[i]!;
                const res = results[i];
                if (res?.ok) {
                    captured.push(embed.posterRelPath);
                } else {
                    const reason = res?.error ?? "截图未返回结果";
                    skipped.push({posterRelPath: embed.posterRelPath, component: embed.component, checkoutKey, reason});
                    warnings.push({
                        code: "poster_capture_failed",
                        message: `截取归档海报失败（${embed.component}）：${reason}`,
                        details: {component: embed.component, posterRelPath: embed.posterRelPath, error: reason},
                    });
                }
            }
        } finally {
            if (tempPool) await tempPool.stopAll();
        }
    }

    let publishOutcome: WriteOutcome<PublishData> | null = null;
    if (captured.length > 0) {
        publishOutcome = await publishArtifact(
            context,
            {
                workRef: ref.workId,
                taskRef: ref.taskId,
                artifactId: ref.artifactId,
                kind: snapshot.latest?.kind ?? "design",
                include: captured,
            },
            options,
        );
        warnings.push(...publishOutcome.warnings);
    }

    return {
        item: {
            workId: ref.workId,
            taskId: ref.taskId,
            artifactId: ref.artifactId,
            embedsFound: embeds.length,
            captured,
            skipped,
            publish: publishOutcome?.data ?? null,
            committed: publishOutcome?.commit.committed ?? false,
        },
        publishOutcome,
        warnings,
    };
}

/** `nbdev artifact freeze <workRef> <taskRef> [<artifactId>]`：省略 `artifactId` 时冻结该 Task 下全部含 Lab 画布的产物。 */
export async function freezeArtifacts(
    context: RepoContext,
    input: FreezeArtifactInput,
    options: FreezeArtifactOptions = {},
): Promise<{workId: string; taskId: string; items: FreezeArtifactItem[]; warnings: Warning[]}> {
    const {workId, taskId} = await resolveTargetWorkAndTask(context.mainRoot, input.workRef, input.taskRef);
    const artifactIds = input.artifactId
        ? [input.artifactId]
        : (await listArtifactIds(context.mainRoot, workId, taskId)).filter((id) => id !== QUESTIONS_ARTIFACT);

    const items: FreezeArtifactItem[] = [];
    const warnings: Warning[] = [];
    for (const artifactId of artifactIds) {
        const res = await freezeOneArtifact(context, {workId, taskId, artifactId}, options);
        items.push(res.item);
        warnings.push(...res.warnings);
    }
    return {workId, taskId, items, warnings};
}
