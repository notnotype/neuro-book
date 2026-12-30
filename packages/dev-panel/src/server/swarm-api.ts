import {closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync} from "node:fs";
import {basename, extname, isAbsolute, relative, resolve} from "node:path";
import {isNbdevError, type Warning} from "../core/errors.js";
import type {AttributionSlice} from "../core/live-attribution.js";
import {
    allocateBudgetPools,
    buildSeededChangeRequest,
    evaluateGateA,
    isSwarmNodeWaitingForOwner,
    ownerDecisionSlices,
    resolveIsolatedSwarmPaths,
    sampleHostTelemetry,
    sampleOrcaQuotas,
    SwapRateWindow,
    SwarmStore,
    SWARM_SCHEMA_VERSIONS,
    validateSwarmBundle,
    type HandoffSlice,
    type HostTelemetrySnapshot,
    type OwnerCommandIntent,
    type OwnerWaitNode,
    type QuotaSnapshot,
    type ReadOnlyRef,
    type SwarmBudgetPolicy,
    type SwarmChangeRequest,
    type SwarmStateSnapshot,
    type SwarmStorePaths,
    type SwarmTopology,
    type VisualCapture,
    type VisualEvidence,
} from "../swarm/index.js";
import {trainProgress} from "../swarm/train.js";
import {contentType} from "./guard.js";
import type {PanelState} from "./state.js";
import {readFields, statusOf, type Envelope, type Schema} from "./writes.js";

/**
 * 裁定 2 & 5：4400 同源蜂群总控面板受限 HTTP 通道。
 * - `GET /api/swarm/:workId/state`：严格只读（绝不递增 state_revision、绝不写库或覆写磁盘 state.json）；
 *   优先以只读连接读取隔离区 SQLite 账本，未初始化时只读加载校验后的待命配置，并在内存中叠加最新遥测与配额。
 * - `POST /api/swarm/:workId/command`：<= 32 KiB 白名单字段，服务端定 actor/receivedAt/workId，只写隔离区 SQLite 收件箱。
 * - `GET /api/swarm/:workId/capture/:captureId`：仅按已登记白名单 captureId 读取私有 2x 截图，realpath 守卫防逃逸。
 */

const WORK_ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/u;
const COMMAND_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const CAPTURE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const WORKTREE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u;
const SHA256_DIGEST_RE = /^sha256:[0-9a-f]{64}$/u;
const ALLOWED_CAPTURE_EXTS = new Set([".png", ".webp", ".jpg", ".jpeg"]);
const MAX_COMMAND_BODY_BYTES = 32 * 1024;
const MAX_MESSAGE_LEN = 4000;
const QUOTA_REFRESH_MS = 60_000;
const QUOTA_PROBE_TIMEOUT_MS = 12_000;
const CAPTURE_CACHE_TTL_MS = 3_000;

const ALLOWED_INTENTS = new Set<OwnerCommandIntent>([
    "feedback",
    "approve_change",
    "reject_change",
    "defer_change",
    "pause",
    "resume",
    "cancel",
    "inject_feature",
    "inject_core",
    "approve_final_merge",
]);

const COMMAND_SCHEMA: Schema = {
    commandId: {type: "string", required: true},
    intent: {type: "string", required: true},
    targetNodeId: {type: "nullable-string"},
    message: {type: "string"},
    changeRequestId: {type: "nullable-string"},
    baseTopologyRevision: {type: "nullable-number"},
    requestRevision: {type: "nullable-number"},
    payloadDigest: {type: "nullable-string"},
    ownerProposal: {type: "object"},
};

const PROPOSAL_ALLOWED_KEYS = new Set([
    "title",
    "description",
    "targetTeamId",
    "estimatedCalls",
    "backwardCompatible",
    "breakingMigrationPlan",
]);

const IMAGE_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; sandbox",
};

type LoadedConfigBundle = {
    configRoot: string;
    configDir: string;
    topology: SwarmTopology;
    policy: SwarmBudgetPolicy;
    seedState: SwarmStateSnapshot | null;
    updatedAtIso: string;
};

/**
 * 轻量只读蜂群聚合摘要（供 `GET /api/swarms`、`GET /api/overview` 与 `GET /api/work/:workId` 使用）：
 * 零外部子进程调用、零截图目录遍历与文件头扫描，单 Work 读取 < 5ms。
 */
export type SwarmSummary = {
    workId: string;
    workNumber: string;
    title: string;
    lifecyclePhase: SwarmStateSnapshot["lifecyclePhase"];
    source: "live-ledger" | "standby-config";
    isolatedWritable: boolean;
    activeAgents: number;
    externalObserved: number;
    /** 预算策略里的并发硬上限。动态上限要实时采样才算得出，摘要里不给。 */
    hardCap: number;
    totalNodes: number;
    /** 总装进度，口径见 `trainProgress`：分子、分母都只数产品交付节点。 */
    mergedNodes: number;
    trainTotal: number;
    deliveredNodes: number;
    budgetAvailable: number;
    budgetTotal: number;
    readyCrCount: number;
    auditCrCount: number;
    /** 恒等于 `ownerItems.length`。 */
    needsOwnerCount: number;
    ownerItems: SwarmOwnerItem[];
    awaitingFinalMerge: boolean;
    updatedAt: string;
};

/** 等主人拍板的一件事：节点待定夺、变更请求待批，或总装待终审。首页、「此刻」与角标都列这一份。 */
export type SwarmOwnerItem = {kind: "node" | "change" | "final"; id: string; title: string; detail: string | null};

type RegisteredCaptureEntry = {
    capture: VisualCapture;
    nodeId: string;
    category: "real" | "design" | "base";
    filePath: string;
    allowedRoot: string;
    ext: string;
};

type CaptureScanResult = {
    byNode: Map<string, Array<{capture: VisualCapture; category: "real" | "design" | "base"}>>;
    byId: Map<string, RegisteredCaptureEntry>;
};

export type SwarmEvidenceRefLink = {
    url: string | null;
    kind: ReadOnlyRef["kind"];
    openableInIframe: boolean;
    isImage: boolean;
};

export type SwarmApiDeps = {
    state: PanelState;
    env: NodeJS.ProcessEnv;
    envelope: Envelope;
    artifactBaseOf: (requestHost: string) => string;
    log: (message: string) => void;
};

export function isValidSwarmWorkId(workId: string): boolean {
    return WORK_ID_RE.test(workId);
}

function isRegularFile(path: string): boolean {
    try {
        const stat = lstatSync(path);
        return stat.isFile() && !stat.isSymbolicLink();
    } catch {
        return false;
    }
}

/**
 * 解析读取 `.agents/works/<workId>/swarm/` 配置包的候选根目录优先级：
 * 显式 `preferredRoot` > 主工作区 `mainRoot`（`master` 单一真相源）> `callerRoot` > `knownWork?.checkout` > 其余非 prunable checkouts。
 * 绝不让过期的孤枝工作树（如旧分支上的陈旧 state.json）覆盖主工作区已更新的账本。
 */
export function candidateConfigRoots(state: PanelState, workId: string, preferredRoot?: string | null): string[] {
    const roots: string[] = [];
    const push = (root: string | null | undefined) => {
        if (root && !roots.includes(root)) roots.push(root);
    };
    push(preferredRoot);
    push(state.context.mainRoot);
    push(state.context.callerRoot);
    const knownWork = state.records.part.value?.records.works.find((w) => w.workId === workId);
    push(knownWork?.checkout);
    for (const checkout of state.checkouts) {
        if (!checkout.prunable) push(checkout.root);
    }
    return roots;
}

/** 供 Work 概览与详情接口判断该 Work 是否已声明蜂群编排配置（纯只读探测）。 */
export function hasSwarmConfig(state: PanelState, workId: string, preferredRoot?: string | null): boolean {
    if (!WORK_ID_RE.test(workId)) return false;
    for (const root of candidateConfigRoots(state, workId, preferredRoot)) {
        const dir = resolve(root, ".agents", "works", workId, "swarm");
        if (isRegularFile(resolve(dir, "topology.json")) && isRegularFile(resolve(dir, "budget-policy.json"))) {
            return true;
        }
    }
    return false;
}

const jsonFileCache = new Map<string, {mtimeMs: number; size: number; parsed: unknown; mtimeIso: string}>();

function readCachedJsonFile<T>(filePath: string): {parsed: T; mtimeIso: string} {
    const stat = statSync(filePath);
    const cached = jsonFileCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return {parsed: cached.parsed as T, mtimeIso: cached.mtimeIso};
    }
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as T;
    const mtimeIso = stat.mtime.toISOString();
    if (jsonFileCache.size > 256) jsonFileCache.clear();
    jsonFileCache.set(filePath, {mtimeMs: stat.mtimeMs, size: stat.size, parsed, mtimeIso});
    return {parsed, mtimeIso};
}

function loadConfigBundle(state: PanelState, workId: string, preferredRoot?: string | null): LoadedConfigBundle | null {
    for (const root of candidateConfigRoots(state, workId, preferredRoot)) {
        const dir = resolve(root, ".agents", "works", workId, "swarm");
        const topoPath = resolve(dir, "topology.json");
        const policyPath = resolve(dir, "budget-policy.json");
        if (!isRegularFile(topoPath) || !isRegularFile(policyPath)) continue;
        const topoLoaded = readCachedJsonFile<SwarmTopology>(topoPath);
        const policyLoaded = readCachedJsonFile<SwarmBudgetPolicy>(policyPath);
        const statePath = resolve(dir, "state.json");
        const seedLoaded = isRegularFile(statePath) ? readCachedJsonFile<SwarmStateSnapshot>(statePath) : null;
        return {
            configRoot: root,
            configDir: dir,
            topology: topoLoaded.parsed,
            policy: policyLoaded.parsed,
            seedState: seedLoaded?.parsed ?? null,
            updatedAtIso: seedLoaded?.mtimeIso ?? topoLoaded.mtimeIso,
        };
    }
    return null;
}

function parseCheckoutMap(raw: string | undefined): Record<string, string> {
    if (!raw || !raw.trim()) return {};
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
        try {
            const parsed = JSON.parse(trimmed) as unknown;
            if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
                const out: Record<string, string> = {};
                for (const [k, v] of Object.entries(parsed)) {
                    if (typeof v === "string" && v.trim()) out[k] = v.trim();
                }
                return out;
            }
        } catch {
            return {};
        }
    }
    const out: Record<string, string> = {};
    for (const pair of trimmed.split(",")) {
        const eq = pair.indexOf("=");
        if (eq > 0) {
            const k = pair.slice(0, eq).trim();
            const v = pair.slice(eq + 1).trim();
            if (k && v) out[k] = v;
        }
    }
    return out;
}

/**
 * SF-3：仅从显式服务端环境变量（`NBDEV_SWARM_CHECKOUT_MAP` / `NBDEV_SWARM_ISOLATED_ROOT`）或
 * 本仓受管 `state.checkouts`（`!isMain && !prunable`）解析隔离路径，移除对 `dirname(mainRoot)` 兄弟目录的盲探，
 * 并经 `resolveIsolatedSwarmPaths` 硬拒绝落入主工作区。
 */
function resolveTrustedIsolatedPaths(
    state: PanelState,
    env: NodeJS.ProcessEnv,
    workId: string,
    topology: SwarmTopology,
): {paths: SwarmStorePaths; checkoutRoot: string; checkoutKey: string | null} | null {
    const candidates: string[] = [];
    const map = parseCheckoutMap(env.NBDEV_SWARM_CHECKOUT_MAP);
    if (map[workId]) candidates.push(map[workId]!);
    if (env.NBDEV_SWARM_ISOLATED_ROOT?.trim()) candidates.push(env.NBDEV_SWARM_ISOLATED_ROOT.trim());

    const rawName = topology.integrationWorktreeName ?? null;
    const integrationName = rawName && WORKTREE_NAME_RE.test(rawName) ? rawName : null;
    for (const checkout of state.checkouts) {
        if (checkout.prunable || checkout.isMain) continue;
        if (integrationName && basename(checkout.root) === integrationName) {
            candidates.push(checkout.root);
        } else if (checkout.branch === topology.integrationBranch) {
            candidates.push(checkout.root);
        }
    }

    for (const rawCandidate of candidates) {
        if (!isAbsolute(rawCandidate) || !existsSync(rawCandidate)) continue;
        try {
            const stat = statSync(rawCandidate);
            if (!stat.isDirectory()) continue;
            const paths = resolveIsolatedSwarmPaths({
                checkoutRoot: rawCandidate,
                workId,
                mainRoot: state.context.mainRoot,
            });
            const resolvedRoot = realpathSync(rawCandidate);
            return {
                paths,
                checkoutRoot: resolvedRoot,
                checkoutKey: state.keyOf(resolvedRoot),
            };
        } catch {
            // 主工作区或非法路径一律拒绝并跳过
        }
    }
    return null;
}

function isWithinRoot(realFile: string, realRoot: string): boolean {
    const rel = relative(realRoot, realFile);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function sanitizeCaptureId(raw: string): string {
    return raw.toLowerCase().replace(/[^a-z0-9._-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 120);
}

/**
 * M5：只读解析 PNG（IHDR）、WebP（VP8 / VP8L / VP8X）与 JPEG（SOFn）文件头的真实像素尺寸（零外部依赖）。
 * 仅读取文件前 64 KiB，读不到或格式异常时返回 null 由调用方回退 1440×900。
 */
function readImagePixelDimensions(filePath: string): {width: number; height: number} | null {
    let fd: number | null = null;
    try {
        fd = openSync(filePath, "r");
        const buf = Buffer.allocUnsafe(65536);
        const bytesRead = readSync(fd, buf, 0, buf.length, 0);
        if (bytesRead < 16) return null;

        // 1) PNG: 89 50 4E 47 0D 0A 1A 0A + length(4) + "IHDR"(4) + width(4 BE) + height(4 BE)
        if (
            bytesRead >= 24
            && buf[0] === 0x89
            && buf[1] === 0x50
            && buf[2] === 0x4e
            && buf[3] === 0x47
            && buf[4] === 0x0d
            && buf[5] === 0x0a
            && buf[6] === 0x1a
            && buf[7] === 0x0a
            && buf.toString("ascii", 12, 16) === "IHDR"
        ) {
            const width = buf.readUInt32BE(16);
            const height = buf.readUInt32BE(20);
            if (width >= 1 && height >= 1 && width <= 32768 && height <= 32768) {
                return {width, height};
            }
            return null;
        }

        // 2) WebP: "RIFF" + size(4) + "WEBP" + chunk("VP8 " | "VP8L" | "VP8X")
        if (
            bytesRead >= 30
            && buf.toString("ascii", 0, 4) === "RIFF"
            && buf.toString("ascii", 8, 12) === "WEBP"
        ) {
            const chunk = buf.toString("ascii", 12, 16);
            if (chunk === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
                const width = buf.readUInt16LE(26) & 0x3fff;
                const height = buf.readUInt16LE(28) & 0x3fff;
                if (width >= 1 && height >= 1) return {width, height};
            } else if (chunk === "VP8L" && buf[20] === 0x2f) {
                const bits = buf.readUInt32LE(21);
                const width = (bits & 0x3fff) + 1;
                const height = ((bits >>> 14) & 0x3fff) + 1;
                if (width >= 1 && height >= 1) return {width, height};
            } else if (chunk === "VP8X") {
                const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
                const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
                if (width >= 1 && height >= 1 && width <= 32768 && height <= 32768) {
                    return {width, height};
                }
            }
            return null;
        }

        // 3) JPEG: FF D8 ... SOFn (C0..CF 除 C4/C8/CC)
        if (bytesRead >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
            let offset = 2;
            while (offset < bytesRead) {
                if (buf[offset] !== 0xff) {
                    offset += 1;
                    continue;
                }
                while (offset < bytesRead && buf[offset] === 0xff) offset += 1;
                if (offset >= bytesRead) break;
                const marker = buf[offset]!;
                offset += 1;
                if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
                    continue;
                }
                if (offset + 2 > bytesRead) break;
                const segLen = buf.readUInt16BE(offset);
                if (segLen < 2) break;
                const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
                if (isSof) {
                    if (offset + 7 <= bytesRead) {
                        const height = buf.readUInt16BE(offset + 3);
                        const width = buf.readUInt16BE(offset + 5);
                        if (width >= 1 && height >= 1 && width <= 32768 && height <= 32768) {
                            return {width, height};
                        }
                    }
                    break;
                }
                offset += segLen;
            }
        }
        return null;
    } catch {
        return null;
    } finally {
        if (fd !== null) {
            try {
                closeSync(fd);
            } catch {
                // 忽略关闭异常
            }
        }
    }
}

function classifyShotFile(stem: string): {category: "real" | "design" | "base"; theme: "light" | "dark"; viewport: "desktop" | "narrow" | "mobile"; label: string} {
    const lower = stem.toLowerCase();
    const theme: "light" | "dark" = lower.includes("dark") ? "dark" : "light";
    const viewport: "desktop" | "narrow" | "mobile" = lower.includes("mobile")
        ? "mobile"
        : lower.includes("narrow")
            ? "narrow"
            : "desktop";
    const category: "real" | "design" | "base" = lower.startsWith("design-")
        ? "design"
        : lower.startsWith("base-")
            ? "base"
            : "real";
    const prefix = category === "design" ? "原稿参考" : category === "base" ? "改造前基线" : "实装 2x";
    const cleanScene = stem
        .replace(/^(?:real|design|base)-/iu, "")
        .replace(/-(?:light|dark)$/iu, "");
    const themeLabel = theme === "dark" ? "暗色" : "亮色";
    return {
        category,
        theme,
        viewport,
        label: `${prefix} · ${cleanScene}（${themeLabel}）`,
    };
}

/** SF-3：切片 worktree 只从本仓受管 `state.checkouts` 解析，校验单段标识符，绝不盲探仓库父目录。 */
function resolveSliceCheckoutRoot(state: PanelState, worktreeName: string | null, branch: string): string | null {
    const validName = worktreeName && WORKTREE_NAME_RE.test(worktreeName) ? worktreeName : null;
    for (const checkout of state.checkouts) {
        if (checkout.prunable) continue;
        if (validName && basename(checkout.root) === validName) return checkout.root;
        if (checkout.branch === branch) return checkout.root;
    }
    return null;
}

/**
 * 收集该 Work 下全部已登记的私有 2x 截图白名单：
 * 1) 隔离区 `.local/agent/works/<W>/swarm/captures/<nodeId>/*` 或已写入快照 `latestCaptures` 对应的文件；
 * 2) 拓扑 `handoffSlices` 登记的在制/已交接 worktree 的 `.local/agent/works/<W>/tasks/* /shots/*`。
 */
function collectRegisteredCaptures(options: {
    state: PanelState;
    workId: string;
    topology: SwarmTopology;
    registeredCapturesByNode: ReadonlyMap<string, readonly VisualCapture[]>;
    fallbackCommitSha: string;
    fallbackUpdatedAt: string;
    isolatedRoot: string | null;
}): CaptureScanResult {
    const byNode = new Map<string, Array<{capture: VisualCapture; category: "real" | "design" | "base"}>>();
    const byId = new Map<string, RegisteredCaptureEntry>();

    const register = (entry: RegisteredCaptureEntry) => {
        if (!CAPTURE_ID_RE.test(entry.capture.captureId) || !ALLOWED_CAPTURE_EXTS.has(entry.ext)) return;
        if (byId.has(entry.capture.captureId)) return;
        byId.set(entry.capture.captureId, entry);
        const list = byNode.get(entry.nodeId) ?? [];
        list.push({capture: entry.capture, category: entry.category});
        byNode.set(entry.nodeId, list);
    };

    const scanImageDir = (dirPath: string, allowedRoot: string, nodeId: string, prefix: string, commitSha: string, capturedFallback: string) => {
        if (!existsSync(dirPath) || !existsSync(allowedRoot)) return;
        let realAllowedRoot: string;
        try {
            realAllowedRoot = realpathSync(allowedRoot);
        } catch {
            return;
        }
        let entries: string[];
        try {
            entries = readdirSync(dirPath).sort((a, b) => a.localeCompare(b));
        } catch {
            return;
        }
        for (const name of entries) {
            const ext = extname(name).toLowerCase();
            if (!ALLOWED_CAPTURE_EXTS.has(ext)) continue;
            const fullPath = resolve(dirPath, name);
            let realFile: string;
            try {
                const lstat = lstatSync(fullPath);
                if (lstat.isSymbolicLink() || !lstat.isFile()) continue;
                realFile = realpathSync(fullPath);
            } catch {
                continue;
            }
            if (!isWithinRoot(realFile, realAllowedRoot)) continue;
            const stem = name.slice(0, -ext.length);
            const captureId = sanitizeCaptureId(`${prefix}--${stem}`);
            const meta = classifyShotFile(stem);
            const dims = readImagePixelDimensions(realFile);
            const width = dims?.width ?? 1440;
            const height = dims?.height ?? 900;
            const viewport: "desktop" | "narrow" | "mobile" = meta.viewport !== "desktop"
                ? meta.viewport
                : width < height
                    ? "mobile"
                    : "desktop";
            let capturedAt = capturedFallback;
            try {
                capturedAt = statSync(realFile).mtime.toISOString();
            } catch {
                // 使用回退时间
            }
            register({
                nodeId,
                category: meta.category,
                filePath: realFile,
                allowedRoot: realAllowedRoot,
                ext,
                capture: {
                    captureId,
                    label: meta.label,
                    theme: meta.theme,
                    viewport,
                    width,
                    height,
                    dpr: 2,
                    commitSha,
                    scene: stem,
                    capturedAt,
                    round: 1,
                },
            });
        }
    };

    // 1) 隔离区已登记的截图（快照里明确登记的 captureId 或 captures/<nodeId>/ 下的图片）
    if (options.isolatedRoot) {
        const swarmLocalRoot = resolve(options.isolatedRoot, ".local", "agent", "works", options.workId, "swarm");
        const capturesRoot = resolve(swarmLocalRoot, "captures");
        if (existsSync(capturesRoot)) {
            let realSwarmRoot: string | null = null;
            try {
                realSwarmRoot = realpathSync(swarmLocalRoot);
            } catch {
                realSwarmRoot = null;
            }
            if (realSwarmRoot) {
                for (const node of options.topology.nodes) {
                    for (const cap of options.registeredCapturesByNode.get(node.id) ?? []) {
                        if (!CAPTURE_ID_RE.test(cap.captureId)) continue;
                        for (const ext of ALLOWED_CAPTURE_EXTS) {
                            const candidates = [
                                resolve(capturesRoot, node.id, `${cap.captureId}${ext}`),
                                resolve(capturesRoot, `${cap.captureId}${ext}`),
                            ];
                            const found = candidates.find((p) => existsSync(p));
                            if (!found) continue;
                            try {
                                const lstat = lstatSync(found);
                                if (lstat.isSymbolicLink() || !lstat.isFile()) continue;
                                const realFile = realpathSync(found);
                                if (!isWithinRoot(realFile, realSwarmRoot)) continue;
                                register({
                                    nodeId: node.id,
                                    category: "real",
                                    filePath: realFile,
                                    allowedRoot: realSwarmRoot,
                                    ext,
                                    capture: cap,
                                });
                                break;
                            } catch {
                                // 忽略不可读文件
                            }
                        }
                    }
                    const nodeDir = resolve(capturesRoot, node.id);
                    scanImageDir(nodeDir, swarmLocalRoot, node.id, node.id, options.fallbackCommitSha, options.fallbackUpdatedAt);
                }
            }
        }
    }

    // 2) 拓扑已登记交接切片（如 S4-Workflow、S1-Writing）的 .local/agent/works/<W>/tasks/*/shots/
    for (const slice of options.topology.handoffSlices) {
        if (slice.state === "released" && slice.disposition === "merged_consumed") continue;
        const sliceRoot = resolveSliceCheckoutRoot(options.state, slice.worktreeName, slice.branch);
        if (!sliceRoot) continue;
        const workLocalRoot = resolve(sliceRoot, ".local", "agent", "works", options.workId);
        const tasksDir = resolve(workLocalRoot, "tasks");
        if (!existsSync(tasksDir)) continue;
        let taskDirs: string[];
        try {
            taskDirs = readdirSync(tasksDir).sort((a, b) => a.localeCompare(b));
        } catch {
            continue;
        }
        for (const taskDir of taskDirs) {
            if (slice.sourceTaskId && !taskDir.startsWith(slice.sourceTaskId)) continue;
            const shotsDir = resolve(tasksDir, taskDir, "shots");
            scanImageDir(
                shotsDir,
                workLocalRoot,
                slice.nodeId,
                slice.nodeId,
                slice.knownHeadSha ?? "unknown",
                slice.lastEvidenceAt ?? options.fallbackUpdatedAt,
            );
        }
    }

    // 按优先级排序：real 实装图在前，design 原稿参考其次，base 改造前基线在后
    const rank = (cat: "real" | "design" | "base") => (cat === "real" ? 0 : cat === "design" ? 1 : 2);
    for (const [nodeId, list] of byNode.entries()) {
        list.sort((a, b) => (rank(a.category) - rank(b.category)) || a.capture.captureId.localeCompare(b.capture.captureId));
        byNode.set(nodeId, list);
    }

    return {byNode, byId};
}

function buildReferenceUrlMap(options: {
    state: PanelState;
    topology: SwarmTopology;
    configRoot: string;
    artifactBase: string;
}): Record<string, SwarmEvidenceRefLink> {
    const out: Record<string, SwarmEvidenceRefLink> = {};
    const mainKey = options.state.keyOf(options.state.context.mainRoot) ?? "main";
    const configKey = options.state.keyOf(options.configRoot) ?? mainKey;

    for (const node of options.topology.nodes) {
        for (const ref of node.readOnlyRefs) {
            if (Object.hasOwn(out, ref.path)) continue;
            const ext = extname(ref.path).toLowerCase();
            const isImage = ref.kind === "gallery-image" || ALLOWED_CAPTURE_EXTS.has(ext);
            const openableInIframe = ref.kind === "prototype-html";
            if (ref.path.startsWith(".agents/works/")) {
                const inMain = existsSync(resolve(options.state.context.mainRoot, ref.path));
                const inConfig = existsSync(resolve(options.configRoot, ref.path));
                const checkoutKey = inMain ? mainKey : inConfig ? configKey : mainKey;
                const encoded = ref.path.split("/").map(encodeURIComponent).join("/");
                out[ref.path] = {
                    url: `${options.artifactBase}/${encodeURIComponent(checkoutKey)}/${encoded}`,
                    kind: ref.kind,
                    openableInIframe,
                    isImage,
                };
            } else {
                out[ref.path] = {
                    url: `/docs?checkout=${encodeURIComponent(configKey)}&path=${encodeURIComponent(ref.path)}`,
                    kind: ref.kind,
                    openableInIframe: false,
                    isImage: false,
                };
            }
        }
    }
    return out;
}

function buildStandbySnapshot(options: {
    topology: SwarmTopology;
    policy: SwarmBudgetPolicy;
    seedState: SwarmStateSnapshot | null;
    telemetry: HostTelemetrySnapshot;
    liveQuotas: QuotaSnapshot[];
    nowIso: string;
}): SwarmStateSnapshot {
    const {topology, policy, seedState, telemetry, liveQuotas, nowIso} = options;
    const active = seedState?.cockpit.agents.active ?? 0;
    const externalObserved = seedState?.cockpit.agents.externalObserved ?? topology.nodes.filter((n) => n.initialStatus === "external_running").length;
    const systemReservedUnused = policy.concurrency.reservedSystemSeats.l0Chief + policy.concurrency.reservedSystemSeats.auditMin;
    // MF-2：绝不把已过期的 seedState.cockpit.quotas 喂进 Gate A 导致误锁 tokenTier；仅把实时探测配额交由 Gate A 评估
    const gateA = evaluateGateA({
        policy,
        telemetry,
        quotas: liveQuotas,
        occupancy: {active, starting: 0, externalObserved, systemReservedUnused},
        previous: {
            currentCap: policy.concurrency.maxParallelAgents,
            recoverySinceMs: null,
        },
        nowMs: Date.parse(nowIso) || Date.now(),
    });
    const displayQuotas: QuotaSnapshot[] = liveQuotas.length > 0
        ? gateA.evaluatedQuotas
        : (seedState?.cockpit.quotas ?? []).map((q) => ({...q, stale: true, status: "unknown"}));

    if (seedState) {
        const isTerminalPhase = seedState.lifecyclePhase === "completed" || seedState.lifecyclePhase === "aborted";
        const effectiveSlices = seedState.handoffSlices;
        const computedNeedsOwner = isTerminalPhase
            ? 0
            : seedState.nodes.filter((node) => isSwarmNodeWaitingForOwner(node, effectiveSlices)).length;
        return {
            ...seedState,
            cockpit: {
                ...seedState.cockpit,
                agents: {
                    ...seedState.cockpit.agents,
                    active: isTerminalPhase ? 0 : seedState.cockpit.agents.active,
                    externalObserved: isTerminalPhase ? 0 : seedState.cockpit.agents.externalObserved,
                    needsOwner: computedNeedsOwner,
                    effectiveCap: gateA.effectiveCap,
                    availableForNewDispatch: isTerminalPhase ? 0 : gateA.availableForNewDispatch,
                },
                hostTelemetry: {
                    ...telemetry,
                    limitingGate: gateA.limitingGate,
                },
                quotas: displayQuotas,
            },
            nodes: seedState.nodes.map((node) => ({
                ...node,
                blockedReasons: isTerminalPhase ? [] : node.blockedReasons,
                visualEvidence: node.visualEvidence
                    ? {
                        ...node.visualEvidence,
                        references: topology.nodes.find((t) => t.id === node.nodeId)?.readOnlyRefs ?? node.visualEvidence.references,
                        latestCaptures: [...node.visualEvidence.latestCaptures],
                    }
                    : null,
            })),
        };
    }

    const pools = allocateBudgetPools(policy);
    const auditAllocated = topology.organization.auditGroup.subBudget.allocatedCalls;
    return {
        schemaVersion: SWARM_SCHEMA_VERSIONS.state,
        swarmId: topology.swarmId,
        runId: `standby-${topology.swarmId}`,
        title: topology.title,
        projectName: topology.project.name,
        topologyRevision: topology.topologyRevision,
        policyDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        stateRevision: 1,
        updatedAt: nowIso,
        lifecyclePhase: "standby",
        integrationBranch: {
            name: topology.integrationBranch,
            worktreeName: topology.integrationWorktreeName ?? null,
            headSha: null,
            coreVersion: 0,
            mergedNodeIds: [],
            mergeQueue: [],
        },
        cockpit: {
            agents: {
                active: 0,
                starting: 0,
                externalObserved,
                systemReservedUnused,
                availableForNewDispatch: gateA.availableForNewDispatch,
                effectiveCap: gateA.effectiveCap,
                hardCap: policy.concurrency.maxParallelAgents,
                standby: topology.nodes.length - externalObserved,
                paused: 0,
                needsOwner: standbyOwnerNodes(topology).filter((node) => isSwarmNodeWaitingForOwner(node, topology.handoffSlices)).length,
            },
            budget: {
                totalCalls: policy.callBudget.totalCallBudget,
                spentCalls: 0,
                reservedCalls: 0,
                availableCalls: policy.callBudget.totalCallBudget,
                pools: {
                    mainline: {allocated: pools.mainline, spent: 0, reserved: 0, available: pools.mainline},
                    rework: {allocated: pools.rework, spent: 0, reserved: 0, available: pools.rework},
                    dynamicReserve: {allocated: pools.dynamicReserve, spent: 0, reserved: 0, available: pools.dynamicReserve},
                },
                auditBudget: {allocated: auditAllocated, spent: 0, reserved: 0, available: auditAllocated},
                historicalImport: null,
            },
            hostTelemetry: {...telemetry, limitingGate: gateA.limitingGate},
            permits: {
                buildTypecheck: {inUse: 0, suspectCount: 0, limit: policy.gateBHeavyPermits.buildTypecheckPermits.defaultPermits, leases: []},
                browserPreview: {inUse: 0, suspectCount: 0, limit: policy.gateBHeavyPermits.browserPreviewPermits.defaultPermits, leases: []},
            },
            quotas: displayQuotas,
            auditSummary: {greenCount: 0, yellowCount: 0, redCount: 0, activeVetoCount: 0},
        },
        teams: topology.organization.l1DomainTeams.map((team) => ({
            teamId: team.teamId,
            name: team.name,
            tier: team.tier,
            status: "standby",
            allocatedCalls: team.subBudget.allocatedCalls,
            spentCalls: 0,
            reservedCalls: 0,
            activeAgents: 0,
            nodeIds: topology.nodes.filter((n) => n.parentTeamId === team.teamId).map((n) => n.id),
        })),
        nodes: topology.nodes.map((node) => ({
            nodeId: node.id,
            title: node.title,
            parentTeamId: node.parentTeamId,
            tier: node.tier,
            wave: node.wave,
            kind: node.kind,
            deliverableKind: node.deliverableKind,
            executionStatus: node.initialStatus ?? "standby",
            integrationStatus: node.deliverableKind === "tooling" ? "tooling_only" : node.dependsOn.length > 0 ? "blocked_by_deps" : "not_queued",
            canonicalDependsOn: [...node.dependsOn],
            blockedReasons: [],
            activeSeats: 0,
            callsSpent: 0,
            callsReserved: 0,
            reflectionRound: 0,
            maxReflectionRounds: node.maxReflectionRounds,
            executionRef: {runtime: "none", branch: null, workspace: null, refId: null, attempt: null},
            lastHeartbeatAt: null,
            stalledSince: null,
            visualEvidence: node.readOnlyRefs.length > 0 || node.acceptance.visualCompareRequired
                ? {
                    references: node.readOnlyRefs,
                    latestCaptures: [],
                    labEmbed: null,
                    auditVerdict: {status: "pending", vetoActive: false, defectCount: 0},
                    gapList: [],
                }
                : null,
        })),
        notifications: topology.notifications ?? [],
        handoffSlices: topology.handoffSlices,
        changeRequests: [],
        ownerCommands: [],
        recentEvents: [],
    };
}

function attachCapturesToSnapshot(
    snapshot: SwarmStateSnapshot,
    capturesByNode: Map<string, Array<{capture: VisualCapture; category: "real" | "design" | "base"}>>,
): SwarmStateSnapshot {
    return {
        ...snapshot,
        nodes: snapshot.nodes.map((node) => {
            const extra = capturesByNode.get(node.nodeId);
            if (!extra || extra.length === 0) return node;
            const existing: VisualEvidence = node.visualEvidence ?? {
                references: [],
                latestCaptures: [],
                labEmbed: null,
                auditVerdict: {status: "pending", vetoActive: false, defectCount: 0},
                gapList: [],
            };
            const merged = new Map<string, VisualCapture>();
            for (const item of extra) merged.set(item.capture.captureId, item.capture);
            for (const cap of existing.latestCaptures) {
                if (!merged.has(cap.captureId)) merged.set(cap.captureId, cap);
            }
            return {
                ...node,
                visualEvidence: {
                    ...existing,
                    latestCaptures: [...merged.values()],
                },
            };
        }),
    };
}

function validateOwnerProposal(
    intent: OwnerCommandIntent,
    proposal: Record<string, unknown>,
): {ok: true; summary: string} | {ok: false; message: string} {
    if (intent !== "inject_feature" && intent !== "inject_core") {
        return {ok: false, message: "仅 inject_feature 与 inject_core 允许携带 ownerProposal"};
    }
    for (const key of Object.keys(proposal)) {
        if (!PROPOSAL_ALLOWED_KEYS.has(key)) {
            return {ok: false, message: `ownerProposal 包含未授权字段：${key}`};
        }
    }
    const title = typeof proposal.title === "string" ? proposal.title.trim() : "";
    const description = typeof proposal.description === "string" ? proposal.description.trim() : "";
    if (!title || title.length > 160) return {ok: false, message: "ownerProposal.title 必须为 1..160 字符"};
    if (!description || description.length > 2000) return {ok: false, message: "ownerProposal.description 必须为 1..2000 字符"};

    const targetTeamId = typeof proposal.targetTeamId === "string" ? proposal.targetTeamId.trim() : "";
    const estimatedCalls = typeof proposal.estimatedCalls === "number" ? proposal.estimatedCalls : null;
    if (estimatedCalls !== null && (!Number.isInteger(estimatedCalls) || estimatedCalls < 1 || estimatedCalls > 64)) {
        return {ok: false, message: "ownerProposal.estimatedCalls 必须为 1..64 的整数"};
    }
    // SF-6：严格布尔校验，拒绝字符串 "false" 被 Boolean("false") 误判为 true
    if (proposal.backwardCompatible !== undefined && typeof proposal.backwardCompatible !== "boolean") {
        return {ok: false, message: "ownerProposal.backwardCompatible 必须是布尔值"};
    }
    const backwardCompatible = proposal.backwardCompatible === undefined ? true : proposal.backwardCompatible;
    const breakingMigrationPlan = typeof proposal.breakingMigrationPlan === "string" ? proposal.breakingMigrationPlan.trim() : "";
    if (intent === "inject_core" && !backwardCompatible && !breakingMigrationPlan) {
        return {ok: false, message: "破坏性核心改动（inject_core）必须填写迁移方案（breakingMigrationPlan）"};
    }

    const parts = [
        `[${intent === "inject_core" ? "Tier 0 核心插单" : "业务新需求"}] ${title}`,
        description,
        ...(targetTeamId ? [`归属战队：${targetTeamId}`] : []),
        ...(estimatedCalls !== null ? [`预计席次：${estimatedCalls}`] : []),
        ...(intent === "inject_core" ? [`向后兼容：${backwardCompatible ? "是" : `否（迁移：${breakingMigrationPlan}）`}`] : []),
    ];
    return {ok: true, summary: parts.join(" | ").slice(0, MAX_MESSAGE_LEN)};
}

const SUMMARY_TERMINAL_CR_STATUSES = new Set([
    "applied",
    "rejected",
    "approved_promoted",
    "approved",
    "deferred_to_backlog",
]);

function extractWorkNumber(workId: string): string {
    return /^w\d+/iu.exec(workId)?.[0].toLowerCase() ?? workId;
}

/** 等主人拍板的节点；切片的说明就是要拍板的事。 */
function ownerNodeItems(nodes: ReadonlyArray<OwnerWaitNode & {title: string}>, slices: readonly HandoffSlice[]): SwarmOwnerItem[] {
    return nodes.filter((node) => isSwarmNodeWaitingForOwner(node, slices)).map((node) => ({
        kind: "node",
        id: node.nodeId,
        title: node.title,
        detail: ownerDecisionSlices(node.nodeId, slices)[0]?.note
            ?? node.blockedReasons?.find((reason) => reason.kind === "owner_decision")?.detail
            ?? null,
    }));
}

function finalMergeItems(awaiting: boolean, workId: string): SwarmOwnerItem[] {
    return awaiting ? [{kind: "final", id: workId, title: "总装完成，等你终审放行", detail: null}] : [];
}

function summarizeChangeRequests(changeRequests: readonly SwarmChangeRequest[]): {readyCrCount: number; auditCrCount: number; items: SwarmOwnerItem[]} {
    const items: SwarmOwnerItem[] = [];
    let auditCrCount = 0;
    for (const cr of changeRequests) {
        if (SUMMARY_TERMINAL_CR_STATUSES.has(cr.status)) continue;
        let canApprove = false;
        if (cr.kind === "agent_scope_rfc") {
            canApprove = cr.status === "pending_owner";
        } else if (cr.kind === "agent_primitive_request") {
            canApprove = cr.status === "validating" && cr.primitiveRequestDetail.deduplication.auditDecision !== "pending";
        } else {
            canApprove = cr.status === "validating";
        }
        if (canApprove) items.push({kind: "change", id: cr.requestId, title: cr.title, detail: null});
        else auditCrCount += 1;
    }
    return {readyCrCount: items.length, auditCrCount, items};
}

/** 没有种子状态时，节点的状态只有配置里的初始值。 */
function standbyOwnerNodes(topology: SwarmTopology): Array<OwnerWaitNode & {title: string}> {
    return topology.nodes.map((node) => ({nodeId: node.id, title: node.title, executionStatus: node.initialStatus ?? "standby", integrationStatus: "not_queued"}));
}

/**
 * 各蜂群登记的交接切片，供实时会话与分支认出自己属于哪个节点。只读配置包（有内存缓存）；
 * 运行中的账本可能改过拓扑，但切片的分支与 worktree 登记在配置里。
 */
export function listSwarmAttributionSlices(state: PanelState): AttributionSlice[] {
    return (state.records.part.value?.records.works ?? []).flatMap((work) => {
        if (!hasSwarmConfig(state, work.workId)) return [];
        const bundle = loadConfigBundle(state, work.workId);
        const slices = bundle?.seedState?.handoffSlices ?? bundle?.topology.handoffSlices;
        // 配置是手写的，形状不对时这个蜂群不参与归属，不让整页出错。
        if (!Array.isArray(slices)) return [];
        return slices.filter((slice) => slice.state !== "released").map((slice) => ({
            swarmWorkId: work.workId,
            nodeId: slice.nodeId,
            branch: slice.branch ?? null,
            worktreeName: slice.worktreeName ?? null,
            sourceWorkId: slice.sourceWorkId ?? null,
            sourceTaskId: slice.sourceTaskId ?? null,
        }));
    });
}

function summaryText(value: unknown, fallback: string): string {
    return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

/**
 * 极快只读读取单个 Work 的蜂群聚合摘要（单 Work < 5ms）：
 * 仅读配置包 JSON（带 mtime 内存缓存）及存在时的只读 SQLite 账本摘要；
 * 绝不调用 `orca account list` 外部进程、绝不扫描磁盘截图目录或读图片头。
 *
 * 不抛异常：配置是各 checkout 里手写或正在写的文件，JSON 合法但形状不对时返回 `null` 并记一条告警。
 * 首页、蜂群页、Work 页和搜索都直接调用它，抛出去会让整页出错。
 */
export function summarizeSwarm(
    state: PanelState,
    env: NodeJS.ProcessEnv,
    workId: string,
    preferredRoot?: string | null,
): SwarmSummary | null {
    if (!WORK_ID_RE.test(workId)) return null;
    try {
        return computeSwarmSummary(state, env, workId, preferredRoot);
    } catch (error) {
        console.warn(`蜂群摘要读取失败，跳过 ${workId}：${error instanceof Error ? error.message : String(error)}`);
        return null;
    }
}

function computeSwarmSummary(
    state: PanelState,
    env: NodeJS.ProcessEnv,
    workId: string,
    preferredRoot?: string | null,
): SwarmSummary | null {
    const bundle = loadConfigBundle(state, workId, preferredRoot);
    if (!bundle) return null;

    const workNumber = extractWorkNumber(workId);
    const isolated = resolveTrustedIsolatedPaths(state, env, workId, bundle.topology);
    const isolatedWritable = isolated !== null;

    if (isolated && existsSync(isolated.paths.dbPath)) {
        try {
            const store = new SwarmStore(isolated.paths, {readonly: true});
            try {
                const runId = store.getActiveRunId(bundle.topology.swarmId) ?? store.getLatestRunId(bundle.topology.swarmId);
                if (runId) {
                    const live = store.readRunSummary(runId);
                    const mergedSet = new Set(live.mergedNodeIds);
                    const runtimeByNode = new Map(live.runtimeRows.map((r) => [r.nodeId, r]));
                    let activeAgents = 0;
                    let externalObserved = 0;
                    let deliveredNodes = 0;
                    const liveNodes: Array<OwnerWaitNode & {title: string}> = [];
                    const isTerminalRun = live.lifecyclePhase === "completed" || live.lifecyclePhase === "aborted";

                    const deliveredSliceNodes = new Set(
                        live.topology.handoffSlices
                            .filter((s) => s.state === "delivered" || s.state === "integrated")
                            .map((s) => s.nodeId),
                    );

                    for (const node of live.topology.nodes) {
                        const rt = runtimeByNode.get(node.id);
                        const execStatus = rt?.executionStatus ?? node.initialStatus ?? "standby";
                        const intStatus = rt?.integrationStatus ?? "not_queued";
                        activeAgents += isTerminalRun ? 0 : (rt?.activeSeats ?? 0);
                        if (!isTerminalRun && execStatus === "external_running") externalObserved += 1;
                        liveNodes.push({
                            nodeId: node.id,
                            title: node.title,
                            executionStatus: execStatus,
                            integrationStatus: mergedSet.has(node.id) ? "merged" : intStatus,
                        });
                        if (
                            mergedSet.has(node.id)
                            || intStatus === "merged"
                            || intStatus === "queued_merge"
                            || intStatus === "ready_for_audit"
                            || execStatus === "completed"
                            || deliveredSliceNodes.has(node.id)
                        ) {
                            deliveredNodes += 1;
                        }
                    }

                    const {readyCrCount, auditCrCount, items: changeItems} = summarizeChangeRequests(isTerminalRun ? [] : live.changeRequests);
                    const awaitingFinalMerge = live.lifecyclePhase === "awaiting_owner_merge";
                    const ownerItems = isTerminalRun
                        ? []
                        : [...finalMergeItems(awaitingFinalMerge, workId), ...ownerNodeItems(liveNodes, live.topology.handoffSlices), ...changeItems];

                    const train = trainProgress(
                        live.topology.nodes.filter((n) => n.deliverableKind === "product").map((n) => n.id),
                        mergedSet,
                    );

                    return {
                        workId,
                        workNumber,
                        title: summaryText(live.topology.title, workId),
                        lifecyclePhase: live.lifecyclePhase,
                        source: "live-ledger",
                        isolatedWritable,
                        activeAgents,
                        externalObserved,
                        hardCap: live.policy.concurrency.maxParallelAgents,
                        totalNodes: live.topology.nodes.length,
                        mergedNodes: train.merged,
                        trainTotal: train.total,
                        deliveredNodes,
                        budgetAvailable: live.budgetAvailable,
                        budgetTotal: live.budgetTotal,
                        readyCrCount,
                        auditCrCount,
                        needsOwnerCount: ownerItems.length,
                        ownerItems,
                        awaitingFinalMerge,
                        updatedAt: live.updatedAt,
                    };
                }
            } finally {
                store.close();
            }
        } catch (error) {
            // 回退出来的是待命配置，运行中的蜂群会显示成待命，所以要留下原因。
            console.warn(`蜂群账本读取失败，${workId} 回退为待命配置摘要：${error instanceof Error ? error.message : String(error)}`);
        }
    }

    const {topology, policy, seedState} = bundle;
    const lifecyclePhase = seedState?.lifecyclePhase ?? "standby";
    const isTerminalPhase = lifecyclePhase === "completed" || lifecyclePhase === "aborted";
    const mergedSet = new Set(seedState?.integrationBranch.mergedNodeIds ?? []);
    const slices = seedState?.handoffSlices ?? topology.handoffSlices;
    const deliveredSliceNodes = new Set(
        slices.filter((s) => s.state === "delivered" || s.state === "integrated").map((s) => s.nodeId),
    );

    let deliveredNodes = 0;
    if (seedState) {
        for (const node of seedState.nodes) {
            if (
                mergedSet.has(node.nodeId)
                || node.integrationStatus === "merged"
                || node.integrationStatus === "queued_merge"
                || node.integrationStatus === "ready_for_audit"
                || node.executionStatus === "completed"
                || deliveredSliceNodes.has(node.nodeId)
            ) {
                deliveredNodes += 1;
            }
        }
    } else {
        for (const node of topology.nodes) {
            if (node.initialStatus === "completed" || deliveredSliceNodes.has(node.id)) {
                deliveredNodes += 1;
            }
        }
    }

    const seededCrs = isTerminalPhase
        ? []
        : (seedState?.changeRequests ?? []).map((cr) => buildSeededChangeRequest(topology, cr));
    const {readyCrCount, auditCrCount, items: changeItems} = summarizeChangeRequests(seededCrs);
    const awaitingFinalMerge = lifecyclePhase === "awaiting_owner_merge";
    // 种子里的 `cockpit.agents.needsOwner` 是写配置时手填的数，与节点对不上，不用它。
    const ownerItems = isTerminalPhase
        ? []
        : [...finalMergeItems(awaitingFinalMerge, workId), ...ownerNodeItems(seedState?.nodes ?? standbyOwnerNodes(topology), slices), ...changeItems];
    const activeAgents = isTerminalPhase ? 0 : (seedState?.cockpit.agents.active ?? 0);
    const externalObserved = isTerminalPhase
        ? 0
        : (seedState?.cockpit.agents.externalObserved
            ?? topology.nodes.filter((n) => n.initialStatus === "external_running").length);

    const train = trainProgress(
        topology.nodes.filter((n) => n.deliverableKind === "product").map((n) => n.id),
        mergedSet,
    );

    return {
        workId,
        workNumber,
        title: summaryText(topology.title, workId),
        lifecyclePhase,
        source: "standby-config",
        isolatedWritable,
        activeAgents,
        externalObserved,
        hardCap: policy.concurrency.maxParallelAgents,
        totalNodes: seedState?.nodes.length ?? topology.nodes.length,
        mergedNodes: train.merged,
        trainTotal: train.total,
        deliveredNodes,
        budgetAvailable: seedState?.cockpit.budget.availableCalls ?? policy.callBudget.totalCallBudget,
        budgetTotal: seedState?.cockpit.budget.totalCalls ?? policy.callBudget.totalCallBudget,
        readyCrCount,
        auditCrCount,
        needsOwnerCount: ownerItems.length,
        ownerItems,
        awaitingFinalMerge,
        updatedAt: summaryText(seedState?.updatedAt, bundle.updatedAtIso),
    };
}

function swarmSummaryPriority(item: SwarmSummary): number {
    if (item.lifecyclePhase === "completed" || item.lifecyclePhase === "aborted") {
        return 3;
    }
    if (
        item.needsOwnerCount > 0
        || item.awaitingFinalMerge
        || item.lifecyclePhase === "running"
        || item.lifecyclePhase === "draining"
    ) {
        return 0;
    }
    if (item.lifecyclePhase === "paused") return 1;
    return 2;
}

/**
 * 扫描仓库所有已配置蜂群的 Work 并返回按优先级（运行中/待主人拍板 → 暂停 → 待命 → 完成）稳定排序的只读摘要列表。
 */
export function listSwarmSummaries(state: PanelState, env: NodeJS.ProcessEnv): SwarmSummary[] {
    const works = state.records.part.value?.records.works ?? [];
    const items: Array<{summary: SwarmSummary; index: number}> = [];
    for (let i = 0; i < works.length; i += 1) {
        const work = works[i]!;
        if (!hasSwarmConfig(state, work.workId)) continue;
        const summary = summarizeSwarm(state, env, work.workId);
        if (summary) items.push({summary, index: i});
    }
    items.sort((left, right) => {
        const rankDiff = swarmSummaryPriority(left.summary) - swarmSummaryPriority(right.summary);
        if (rankDiff !== 0) return rankDiff;
        const ownerDiff = right.summary.needsOwnerCount - left.summary.needsOwnerCount;
        if (ownerDiff !== 0) return ownerDiff;
        const timeDiff = right.summary.updatedAt.localeCompare(left.summary.updatedAt);
        if (timeDiff !== 0) return timeDiff;
        return left.index - right.index;
    });
    return items.map((entry) => entry.summary);
}

export function createSwarmApiHandler(deps: SwarmApiDeps) {
    const swapWindow = new SwapRateWindow();
    let cachedQuotas: QuotaSnapshot[] = [];
    let lastQuotaWarning: string | null = null;
    let lastQuotaFetchMs = 0;
    let quotaProbePromise: Promise<void> | null = null;
    const captureCache = new Map<string, {atMs: number; result: CaptureScanResult}>();

    async function refreshQuotasIfNeeded(policy: SwarmBudgetPolicy, awaitFirstMs = 0): Promise<void> {
        if (deps.env.NBDEV_SWARM_NO_QUOTA_PROBE === "1") return;
        if (policy.modelRouting.quotaSource !== "orca-account-api") return;
        const now = Date.now();
        if (!quotaProbePromise && (now - lastQuotaFetchMs >= QUOTA_REFRESH_MS || lastQuotaFetchMs === 0)) {
            lastQuotaFetchMs = now;
            quotaProbePromise = sampleOrcaQuotas({timeoutMs: QUOTA_PROBE_TIMEOUT_MS})
                .then((res) => {
                    if (res.quotas.length > 0) {
                        cachedQuotas = res.quotas;
                        lastQuotaWarning = null;
                    } else {
                        lastQuotaWarning = res.warning;
                    }
                })
                .catch((error) => {
                    lastQuotaWarning = `orca account list 采样失败：${error instanceof Error ? error.message : String(error)}`;
                })
                .finally(() => {
                    quotaProbePromise = null;
                });
        }
        // 首查预热：等待最多 awaitFirstMs 让热态配额（通常 0.7s 内）首帧即就绪，冷态不阻塞请求
        if (quotaProbePromise && cachedQuotas.length === 0 && awaitFirstMs > 0) {
            await Promise.race([
                quotaProbePromise,
                new Promise<void>((resolveTimer) => setTimeout(resolveTimer, awaitFirstMs)),
            ]);
        }
    }

    async function readLiveTelemetry(): Promise<HostTelemetrySnapshot> {
        return sampleHostTelemetry({now: new Date(), swapWindow});
    }

    function getCapturesCached(options: {
        workId: string;
        topology: SwarmTopology;
        registeredCapturesByNode: ReadonlyMap<string, readonly VisualCapture[]>;
        fallbackCommitSha: string;
        fallbackUpdatedAt: string;
        isolatedRoot: string | null;
    }): CaptureScanResult {
        const key = `${options.workId}::${options.isolatedRoot ?? ""}::${options.topology.topologyRevision}`;
        const now = Date.now();
        const cached = captureCache.get(key);
        if (cached && (now - cached.atMs) < CAPTURE_CACHE_TTL_MS) {
            return cached.result;
        }
        const result = collectRegisteredCaptures({
            state: deps.state,
            ...options,
        });
        captureCache.set(key, {atMs: now, result});
        return result;
    }

    /** `GET /api/swarm/:workId/state`（MF-3 严格只读：不写库、不自增 state_revision、不覆写磁盘 state.json） */
    async function handleState(workId: string, requestHost: string): Promise<Response> {
        if (!WORK_ID_RE.test(workId)) {
            return deps.envelope(null, [], {code: "invalid_work_id", message: `非法 workId：${workId}`}, 400);
        }
        let bundle: LoadedConfigBundle | null;
        try {
            bundle = loadConfigBundle(deps.state, workId);
        } catch (error) {
            return deps.envelope(null, [], {
                code: "invalid_swarm_bundle",
                message: `蜂群配置文件读取失败：${error instanceof Error ? error.message : String(error)}`,
            }, 500);
        }
        if (!bundle) {
            return deps.envelope(null, [], {code: "swarm_not_found", message: `Work ${workId} 未配置蜂群编排`}, 404);
        }

        const isolated = resolveTrustedIsolatedPaths(deps.state, deps.env, workId, bundle.topology);
        const [telemetry] = await Promise.all([
            readLiveTelemetry(),
            refreshQuotasIfNeeded(bundle.policy, 1_500),
        ]);
        const warnings: Warning[] = [];
        if (lastQuotaWarning) {
            warnings.push({code: "quota_probe_unavailable", message: lastQuotaWarning});
        }
        const artifactBase = deps.artifactBaseOf(requestHost);
        const nowIso = new Date().toISOString();

        let source: "live-ledger" | "standby-config" = "standby-config";
        let snapshot: SwarmStateSnapshot;
        let topology = bundle.topology;
        let policy = bundle.policy;
        let changeRequestDetails: SwarmChangeRequest[] = [];

        if (isolated && existsSync(isolated.paths.dbPath)) {
            const store = new SwarmStore(isolated.paths, {readonly: true});
            try {
                const runId = store.getActiveRunId(bundle.topology.swarmId);
                if (runId) {
                    const ctx = store.getRunContext(runId);
                    topology = ctx.topology;
                    policy = ctx.policy;
                    changeRequestDetails = ctx.changeRequests;
                    snapshot = store.readStateSnapshot(runId, {
                        telemetry,
                        quotas: cachedQuotas,
                        nowIso,
                    });
                    source = "live-ledger";
                } else {
                    const validation = validateSwarmBundle(bundle.topology, bundle.policy, bundle.seedState);
                    if (!validation.ok) {
                        return deps.envelope(null, [], {
                            code: "invalid_swarm_bundle",
                            message: `待命配置校验未通过：${validation.errors.map((e) => `[${e.code}] ${e.message}`).join("；")}`,
                            details: {errors: validation.errors},
                        }, 500);
                    }
                    snapshot = buildStandbySnapshot({
                        topology: bundle.topology,
                        policy: bundle.policy,
                        seedState: bundle.seedState,
                        telemetry,
                        liveQuotas: cachedQuotas,
                        nowIso,
                    });
                    changeRequestDetails = (bundle.seedState?.changeRequests ?? []).map((cr) =>
                        buildSeededChangeRequest(bundle.topology, cr),
                    );
                }
            } finally {
                store.close();
            }
        } else {
            const validation = validateSwarmBundle(bundle.topology, bundle.policy, bundle.seedState);
            if (!validation.ok) {
                return deps.envelope(null, [], {
                    code: "invalid_swarm_bundle",
                    message: `待命配置校验未通过：${validation.errors.map((e) => `[${e.code}] ${e.message}`).join("；")}`,
                    details: {errors: validation.errors},
                }, 500);
            }
            for (const w of validation.warnings) warnings.push({code: w.code, message: `${w.path}: ${w.message}`});
            snapshot = buildStandbySnapshot({
                topology: bundle.topology,
                policy: bundle.policy,
                seedState: bundle.seedState,
                telemetry,
                liveQuotas: cachedQuotas,
                nowIso,
            });
            changeRequestDetails = (bundle.seedState?.changeRequests ?? []).map((cr) =>
                buildSeededChangeRequest(bundle.topology, cr),
            );
        }

        const registeredCapturesByNode = new Map<string, readonly VisualCapture[]>(
            snapshot.nodes.map((node) => [node.nodeId, node.visualEvidence?.latestCaptures ?? []]),
        );
        const captures = getCapturesCached({
            workId,
            topology,
            registeredCapturesByNode,
            fallbackCommitSha: snapshot.integrationBranch.headSha ?? "local",
            fallbackUpdatedAt: snapshot.updatedAt,
            isolatedRoot: isolated?.checkoutRoot ?? null,
        });
        snapshot = attachCapturesToSnapshot(snapshot, captures.byNode);

        const captureUrls: Record<string, string> = {};
        const captureCategories: Record<string, "real" | "design" | "base"> = {};
        for (const [id, entry] of captures.byId.entries()) {
            captureUrls[id] = `/api/swarm/${encodeURIComponent(workId)}/capture/${encodeURIComponent(id)}`;
            captureCategories[id] = entry.category;
        }
        const referenceUrls = buildReferenceUrlMap({
            state: deps.state,
            topology,
            configRoot: bundle.configRoot,
            artifactBase,
        });

        return deps.envelope({
            workId,
            source,
            isolatedWritable: isolated !== null,
            isolatedCheckoutKey: isolated?.checkoutKey ?? null,
            artifactBase,
            snapshot,
            topology: {
                swarmId: topology.swarmId,
                topologyRevision: topology.topologyRevision,
                title: topology.title,
                description: topology.description ?? null,
                integrationBranch: topology.integrationBranch,
                integrationWorktreeName: topology.integrationWorktreeName ?? null,
                workRef: topology.workRef,
                organization: topology.organization,
                ownershipPolicy: topology.ownershipPolicy,
                nodes: topology.nodes.map((node) => ({
                    id: node.id,
                    title: node.title,
                    description: node.description ?? null,
                    kind: node.kind,
                    deliverableKind: node.deliverableKind,
                    wave: node.wave,
                    parentTeamId: node.parentTeamId,
                    tier: node.tier,
                    ownedPaths: node.ownedPaths,
                    dependsOn: node.dependsOn,
                    heavyClass: node.heavyClass,
                    subBudget: node.subBudget,
                    modelAssignment: node.modelAssignment ?? null,
                    acceptance: node.acceptance,
                })),
            },
            policy: {
                policyId: policy.policyId,
                policyVersion: policy.policyVersion,
                concurrency: policy.concurrency,
                callBudget: policy.callBudget,
                hostProfile: policy.hostProfile,
                gateBHeavyPermits: policy.gateBHeavyPermits,
                activeMode: policy.modelRouting.activeMode,
                modes: policy.modelRouting.modes,
            },
            evidenceUrls: {
                references: referenceUrls,
                captures: captureUrls,
                captureCategories,
            },
            changeRequestDetails,
        }, warnings, null);
    }

    /** `POST /api/swarm/:workId/command`（已由 serve.ts 验过登录 + Sec-Fetch-Site + Origin + CSRF） */
    async function handleCommand(req: Request, workId: string): Promise<Response> {
        if (!WORK_ID_RE.test(workId)) {
            return deps.envelope(null, [], {code: "invalid_work_id", message: `非法 workId：${workId}`}, 400);
        }
        let fields: Record<string, unknown>;
        try {
            fields = await readFields(req, MAX_COMMAND_BODY_BYTES, COMMAND_SCHEMA);
        } catch (error) {
            if (!isNbdevError(error)) throw error;
            return deps.envelope(null, [], {code: error.code, message: error.message, details: error.details}, statusOf(error));
        }

        const commandId = (fields.commandId as string).trim();
        if (!COMMAND_ID_RE.test(commandId)) {
            return deps.envelope(null, [], {code: "invalid_command_id", message: "commandId 格式不合法（仅允许字母、数字与 . _ : -，1..128 字符）"}, 400);
        }

        const rawIntent = (fields.intent as string).trim() as OwnerCommandIntent;
        if (!ALLOWED_INTENTS.has(rawIntent)) {
            return deps.envelope(null, [], {code: "invalid_intent", message: `不支持的指令意图：${rawIntent}`}, 400);
        }

        const targetNodeId = typeof fields.targetNodeId === "string" && fields.targetNodeId.trim() !== ""
            ? fields.targetNodeId.trim()
            : null;
        const changeRequestId = typeof fields.changeRequestId === "string" && fields.changeRequestId.trim() !== ""
            ? fields.changeRequestId.trim()
            : null;
        const baseTopologyRevision = typeof fields.baseTopologyRevision === "number"
            ? fields.baseTopologyRevision
            : (typeof fields.requestRevision === "number" ? fields.requestRevision : null);
        if (baseTopologyRevision !== null && (!Number.isInteger(baseTopologyRevision) || baseTopologyRevision < 0)) {
            return deps.envelope(null, [], {code: "invalid_revision", message: "baseTopologyRevision 必须是非负整数"}, 400);
        }
        const payloadDigest = typeof fields.payloadDigest === "string" && fields.payloadDigest.trim() !== ""
            ? fields.payloadDigest.trim()
            : null;

        // MF-5：审批/拒绝/暂缓变更请求强制要求绑定 changeRequestId + baseTopologyRevision + payloadDigest
        if (rawIntent === "approve_change" || rawIntent === "reject_change" || rawIntent === "defer_change") {
            if (!changeRequestId) {
                return deps.envelope(null, [], {code: "missing_target_entity", message: `${rawIntent} 必须提供 changeRequestId`}, 400);
            }
            if (baseTopologyRevision === null) {
                return deps.envelope(null, [], {code: "missing_target_revision", message: `${rawIntent} 必须提供非负整数 baseTopologyRevision`}, 400);
            }
            if (!payloadDigest || !SHA256_DIGEST_RE.test(payloadDigest)) {
                return deps.envelope(null, [], {code: "missing_target_digest", message: `${rawIntent} 必须提供完整的 sha256 payloadDigest`}, 400);
            }
        }

        let message = typeof fields.message === "string" ? fields.message.trim() : "";
        if (message.length > MAX_MESSAGE_LEN) {
            return deps.envelope(null, [], {code: "message_too_long", message: `指令正文不能超过 ${MAX_MESSAGE_LEN} 字符`}, 400);
        }

        if (fields.ownerProposal !== undefined) {
            const check = validateOwnerProposal(rawIntent, fields.ownerProposal as Record<string, unknown>);
            if (!check.ok) {
                return deps.envelope(null, [], {code: "invalid_proposal", message: check.message}, 400);
            }
            if (!message) message = check.summary;
        }

        if (!message) {
            if (rawIntent === "feedback" || rawIntent === "inject_feature" || rawIntent === "inject_core") {
                return deps.envelope(null, [], {code: "missing_message", message: `${rawIntent} 必须填写内容或提案`}, 400);
            }
            const defaultMessages: Record<OwnerCommandIntent, string> = {
                feedback: "",
                approve_change: `批准变更请求 ${changeRequestId ?? ""}`.trim(),
                reject_change: `拒绝变更请求 ${changeRequestId ?? ""}`.trim(),
                defer_change: `暂缓变更请求 ${changeRequestId ?? ""}`.trim(),
                pause: targetNodeId ? `暂停节点 ${targetNodeId}` : "全局暂停新派发",
                resume: targetNodeId ? `恢复节点 ${targetNodeId}` : "全局恢复调度",
                cancel: targetNodeId ? `取消节点 ${targetNodeId}` : "取消当前 Run",
                inject_feature: "",
                inject_core: "",
                approve_final_merge: "批准最终合入基准分支",
            };
            message = defaultMessages[rawIntent];
        }

        const bundle = loadConfigBundle(deps.state, workId);
        if (!bundle) {
            return deps.envelope(null, [], {code: "swarm_not_found", message: `找不到 Work ${workId} 的蜂群配置`}, 404);
        }

        const isolated = resolveTrustedIsolatedPaths(deps.state, deps.env, workId, bundle.topology);
        if (!isolated) {
            return deps.envelope(null, [], {
                code: "isolated_checkout_required",
                message: `未找到 ${workId} 的受控隔离工作区（严禁往主工作区写入蜂群账本）`,
            }, 409);
        }

        const nowIso = new Date().toISOString();
        const telemetry = await readLiveTelemetry();
        const store = new SwarmStore(isolated.paths);
        try {
            let runId = store.getActiveRunId(bundle.topology.swarmId);
            if (!runId) {
                const validation = validateSwarmBundle(bundle.topology, bundle.policy);
                if (!validation.ok) {
                    return deps.envelope(null, [], {
                        code: "invalid_swarm_bundle",
                        message: `初始化隔离账本失败：配置校验未通过（${validation.errors.length} 项错误）`,
                        details: {errors: validation.errors},
                    }, 400);
                }
                const init = store.initOrResumeRun({
                    topology: bundle.topology,
                    policy: bundle.policy,
                    integrationHeadSha: bundle.seedState?.integrationBranch.headSha ?? null,
                    historicalImport: bundle.seedState?.cockpit.budget.historicalImport ?? null,
                    seedState: bundle.seedState,
                    telemetry,
                    quotas: cachedQuotas,
                    nowIso,
                });
                runId = init.runId;
            }

            const ctx = store.getRunContext(runId);
            if (targetNodeId !== null && !ctx.topology.nodes.some((n) => n.id === targetNodeId)) {
                return deps.envelope(null, [], {code: "node_not_found", message: `找不到节点：${targetNodeId}`}, 404);
            }

            const result = store.enqueueCommand({
                runId,
                commandId,
                source: "nbdev-swarm-inbox",
                targetNodeId,
                targetEntityId: changeRequestId,
                targetRevision: baseTopologyRevision,
                targetDigest: payloadDigest,
                intent: rawIntent,
                message,
                nowIso,
            });
            if (!result.ok) {
                return deps.envelope(null, [], {code: result.code, message: result.message}, result.httpStatus);
            }
            return deps.envelope({
                workId,
                runId,
                idempotentReplay: result.idempotentReplay,
                command: result.command,
            }, [], null, result.httpStatus);
        } finally {
            store.close();
        }
    }

    /** `GET /api/swarm/:workId/capture/:captureId` */
    async function handleCapture(workId: string, captureId: string): Promise<Response> {
        if (!WORK_ID_RE.test(workId) || !CAPTURE_ID_RE.test(captureId)) {
            return deps.envelope(null, [], {code: "invalid_capture_request", message: "非法的 workId 或 captureId"}, 400);
        }
        const bundle = loadConfigBundle(deps.state, workId);
        if (!bundle) {
            return deps.envelope(null, [], {code: "swarm_not_found", message: `找不到 Work ${workId}`}, 404);
        }
        const isolated = resolveTrustedIsolatedPaths(deps.state, deps.env, workId, bundle.topology);

        let topology = bundle.topology;
        let registeredCapturesByNode = new Map<string, readonly VisualCapture[]>(
            (bundle.seedState?.nodes ?? []).map((n) => [n.nodeId, n.visualEvidence?.latestCaptures ?? []]),
        );
        if (isolated && existsSync(isolated.paths.dbPath)) {
            const store = new SwarmStore(isolated.paths, {readonly: true});
            try {
                const runId = store.getActiveRunId(bundle.topology.swarmId);
                if (runId) {
                    const ctx = store.getRunContext(runId);
                    topology = ctx.topology;
                    registeredCapturesByNode = store.listNodeVisualCaptures(runId);
                }
            } finally {
                store.close();
            }
        }

        const captures = getCapturesCached({
            workId,
            topology,
            registeredCapturesByNode,
            fallbackCommitSha: bundle.seedState?.integrationBranch.headSha ?? "local",
            fallbackUpdatedAt: bundle.seedState?.updatedAt ?? new Date().toISOString(),
            isolatedRoot: isolated?.checkoutRoot ?? null,
        });
        const entry = captures.byId.get(captureId);
        if (!entry) {
            return deps.envelope(null, [], {code: "capture_not_found", message: `未登记的截图：${captureId}`}, 404);
        }
        if (!ALLOWED_CAPTURE_EXTS.has(entry.ext)) {
            return deps.envelope(null, [], {code: "capture_not_found", message: "不允许的截图格式"}, 404);
        }

        let realFile: string;
        let realRoot: string;
        try {
            const lstat = lstatSync(entry.filePath);
            if (lstat.isSymbolicLink() || !lstat.isFile()) {
                return deps.envelope(null, [], {code: "capture_not_found", message: "截图不可读"}, 404);
            }
            realFile = realpathSync(entry.filePath);
            realRoot = realpathSync(entry.allowedRoot);
        } catch {
            return deps.envelope(null, [], {code: "capture_not_found", message: "截图文件不存在"}, 404);
        }
        if (!isWithinRoot(realFile, realRoot)) {
            deps.log(`拒绝越界截图读取：${workId}/${captureId}`);
            return deps.envelope(null, [], {code: "capture_not_found", message: "截图路径超出受控目录"}, 404);
        }

        return new Response(Bun.file(realFile), {
            status: 200,
            headers: {
                ...IMAGE_SECURITY_HEADERS,
                "Content-Type": contentType(realFile),
            },
        });
    }

    /** `GET /api/swarms`：返回全仓轻量只读蜂群聚合摘要列表。 */
    function handleList(): Response {
        const swarms = listSwarmSummaries(deps.state, deps.env);
        return deps.envelope({swarms}, [], null);
    }

    return {handleList, handleState, handleCommand, handleCapture};
}
