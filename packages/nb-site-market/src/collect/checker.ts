/**
 * 收录流水线（`site.market` 输出 5 到 9）：读仓库的发布列表，把没见过的稳定版记进尝试表，再逐个读包说明、交子进程检查。
 *
 * 同一个插件同一时刻只有一次检查；进行中又被要求检查时得到同一次的结果。作者改仓库地址或管理员批准来源之后（`restart`），
 * 在途那次读到的东西作废、什么也不写，做完再查一次。同时进行的插件数有上限，下载与解包全站一次一个。停止时中止在途请求与子进程，
 * 没做完的留在尝试表里。
 */

import type {Database} from "bun:sqlite";
import {randomUUID} from "node:crypto";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {download, DOWNLOAD_LIMITS} from "@notnotype/nb-plugin-format/fetch";
import {atomUrl, parseAtomReleases, readPackageInfo, releaseAssetUrl} from "@notnotype/nb-plugin-format/github";
import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {compareVersions, isCanonicalVersion, packageFileName, type PackageInfo} from "@notnotype/nb-plugin-format/package";
import {MARKET_LIMITS, type TransientReason} from "@notnotype/nb-site-market-contract/constants";

import type {MarketLog} from "../log";
import {readPlugin} from "../plugin-views";
import {readPublisher} from "../publishers";
import {versionEntry} from "../publish/index-file";
import {classifyDownload, failed} from "./classify";
import {createMarketFetch} from "./egress";
import {clip} from "./protocol";
import {recordVerdict, verifyRegistration, type Attempt, type Verdict} from "./record";
import {differsFromPinned, queueAttempt, reconcileSource, type SeenSource} from "./source";
import {runCheckProcess, type WorkerLimits} from "./spawn";

const ACTIVE_CHECKS = 4;

export interface CheckerDeps {
    readonly db: Database;
    readonly log: MarketLog;
    readonly clock: {now(): number};
    readonly pollMs: number;
    /** 子进程解包用的目录的父目录。 */
    readonly tmpDir: string;
    readonly workerCommand: () => readonly string[];
    readonly testGithub: string | null;
    readonly workerLimits?: WorkerLimits;
    /** 收录了新版本。 */
    readonly publish: () => void;
}

export class Checker {
    private readonly pending = new Map<string, number>();
    /** `again`：进行中又被要求过，做完接着排一次。 */
    private readonly active = new Map<string, {readonly owner: number; readonly done: Promise<void>; again: boolean}>();
    private readonly stopped = new AbortController();
    /** 服务要停时 abort。 */
    get signal(): AbortSignal {
        return this.stopped.signal;
    }
    /** 下载与解包的那一个名额。 */
    private slot: Promise<unknown> = Promise.resolve();

    constructor(private readonly deps: CheckerDeps) {}

    isChecking(pluginId: string): boolean {
        return this.pending.has(pluginId) || this.active.has(pluginId);
    }

    /** 这个账号还能不能再排一个检查。 */
    hasRoom(owner: number, pluginId: string): boolean {
        if (this.isChecking(pluginId)) return true;
        const queued = [...this.pending.values(), ...[...this.active.values()].map((check) => check.owner)].filter((account) => account === owner).length;
        return queued < MARKET_LIMITS.queuedChecksPerAccount;
    }

    /** 排一次检查；账号排满时不排（到期的插件下一轮还会被挑到）。 */
    request(pluginId: string): void {
        if (this.stopped.signal.aborted || this.isChecking(pluginId)) return;
        const plugin = readPlugin(this.deps.db, pluginId);
        const owner = plugin === null ? undefined : readPublisher(this.deps.db, plugin.publisher)?.owner_user_id;
        if (owner === undefined || !this.hasRoom(owner, pluginId)) return;
        this.pending.set(pluginId, owner);
        this.pump();
    }

    /**
     * 要读的仓库换了（作者改地址、管理员批准来源）：在途的那次读的是旧的，它的结果会作废（`check` 里的 `outdated`），
     * 所以做完之后要再查一次；没有在途的就同 `request`。普通的“立即检查”不用它：在途的那次会接着做新追加的尝试行。
     */
    restart(pluginId: string): void {
        const running = this.active.get(pluginId);
        if (running === undefined) this.request(pluginId);
        else running.again = true;
    }

    /** 把到期的插件排上。 */
    poll(): void {
        const due = this.deps.db
            .query<{id: string}, [number]>(
                `SELECT p.id FROM plugins p JOIN publishers q ON q.name = p.publisher
                 WHERE p.delisted = 0 AND q.state = 'active' AND p.next_check_at <= ? ORDER BY p.next_check_at, p.id`,
            )
            .all(this.deps.clock.now());
        for (const {id} of due) this.request(id);
    }

    /** 当前排着与正在做的都做完（测试用）。 */
    async idle(): Promise<void> {
        while (this.active.size > 0) await Promise.allSettled([...this.active.values()].map((check) => check.done));
    }

    stop(): void {
        this.pending.clear();
        this.stopped.abort();
    }

    async close(): Promise<void> {
        this.stop();
        await this.idle();
    }

    private pump(): void {
        while (this.active.size < ACTIVE_CHECKS && this.pending.size > 0 && !this.stopped.signal.aborted) {
            const [pluginId, owner] = this.next();
            this.pending.delete(pluginId);
            const done = this.check(pluginId)
                .catch((error: unknown) => {
                    if (this.stopped.signal.aborted) return;
                    this.deps.log.error("market.check_failed", "check threw", {plugin: pluginId, errorType: error instanceof Error ? error.name : typeof error});
                })
                .finally(() => {
                    const again = this.active.get(pluginId)!.again;
                    this.active.delete(pluginId);
                    if (again) this.request(pluginId);
                    this.pump();
                });
            this.active.set(pluginId, {owner, done, again: false});
        }
    }

    /** 轮着来：优先挑正在做的检查最少的账号，同样多时按排队先后。 */
    private next(): [string, number] {
        const busy = (owner: number): number => [...this.active.values()].filter((check) => check.owner === owner).length;
        return [...this.pending].reduce((best, entry) => (busy(entry[1]) < busy(best[1]) ? entry : best));
    }

    private async check(pluginId: string): Promise<void> {
        const {db, clock} = this.deps;
        const plugin = readPlugin(db, pluginId);
        if (plugin === null || plugin.delisted === 1 || readPublisher(db, plugin.publisher)?.state !== "active") return;
        const repository = plugin.requested_repo ?? plugin.repo_path ?? plugin.repo_input;
        // 下面每次 await 之后写库之前都要问：这期间要读的仓库换了没有。
        const outdated = (): boolean => {
            const row = readPlugin(db, pluginId);
            return row === null || row.requested_repo !== plugin.requested_repo || row.repo_input !== plugin.repo_input;
        };
        // 304 只说明发布列表和上次读到的一样，给不出现在的来源：那一轮不动来源、不判版本。所以有版本要判时不带条件请求。
        const waiting = db.query(`SELECT 1 FROM check_attempts WHERE plugin_id = ? AND gave_up = 0`).get(pluginId) !== null;
        const etag = waiting ? null : db.query<{etag: string | null}, [string]>(`SELECT atom_etag AS etag FROM plugins WHERE id = ?`).get(pluginId)!.etag;

        let atom = await this.readAtom(repository, etag);
        // 改过名的仓库回 304 时拿不到新的数字 id：不带条件再读一次。
        if (atom.ok && atom.releases === null && atom.path.toLowerCase() !== repository.toLowerCase()) atom = await this.readAtom(repository, null);
        if (this.stopped.signal.aborted || outdated()) return;
        if (!atom.ok) {
            this.finish(pluginId, atom.outcome.kind === "transient" ? atom.outcome.reason : null, atom.outcome.kind === "failed" ? atom.outcome : null);
            return;
        }
        const {releases} = atom;
        if (releases === null) {
            this.finish(pluginId, null, null);
            return;
        }

        const source: SeenSource = {path: atom.path, repoId: releases[0]?.repositoryId ?? null};
        db.transaction(() => {
            reconcileSource(db, pluginId, source, clock.now());
            for (const {tag} of releases) {
                const version = tag.replace(/^v/u, "");
                // 只收稳定版；带构建元数据的与不带的在 semver 里是同一个版本，收了就能绕过“撤下的版本号不能再用”。
                if (!isCanonicalVersion(version) || /[-+]/u.test(version)) continue;
                const used = db.query(`SELECT 1 FROM versions WHERE plugin_id = ? AND version = ?`).get(pluginId, version);
                if (used === null) queueAttempt(db, pluginId, tag, version, clock.now());
            }
            db.query(`UPDATE plugins SET atom_etag = ? WHERE id = ?`).run(atom.etag, pluginId);
        })();

        let transient: TransientReason | null = null;
        const tried = new Set<string>();
        // 空的发布列表给不出数字 id，核对不了钉住的来源：到期的版本留到下一轮。
        while (source.repoId !== null) {
            const due = db
                .query<Attempt, [string, number]>(`SELECT * FROM check_attempts WHERE plugin_id = ? AND gave_up = 0 AND next_try_at <= ?`)
                .all(pluginId, clock.now())
                .filter((attempt) => !tried.has(attempt.tag))
                .sort((left, right) => compareVersions(left.version, right.version));
            const attempt = due[0];
            if (attempt === undefined || this.stopped.signal.aborted) break;
            tried.add(attempt.tag);
            const verdict = await this.judge(pluginId, attempt, source);
            if (verdict === null || this.stopped.signal.aborted) break;
            if (outdated()) return;
            if (verdict.kind === "transient") transient = verdict.reason as TransientReason;
            const now = clock.now();
            if (recordVerdict({db, log: this.deps.log, now, retryAt: now + this.deps.pollMs}, attempt, source, verdict)) this.deps.publish();
        }
        if (!this.stopped.signal.aborted && !outdated()) this.finish(pluginId, transient, null);
    }

    private finish(pluginId: string, transient: TransientReason | null, error: {readonly code: string; readonly detail: string; readonly host: string | null} | null): void {
        const now = this.deps.clock.now();
        const checkError = error === null ? null : JSON.stringify({code: error.code, detail: clip(error.detail), host: error.host});
        this.deps.db
            .query(`UPDATE plugins SET last_check_at = ?, transient_reason = ?, check_error_json = ?, next_check_at = ? WHERE id = ?`)
            .run(now, transient, checkError, now + this.deps.pollMs, pluginId);
    }

    private async readAtom(repository: string, etag: string | null) {
        const egress = createMarketFetch(this.deps.testGithub);
        const result = await download(atomUrl(repository), {
            fetch: egress.fetch,
            mirrors: [],
            limit: DOWNLOAD_LIMITS.queryBytes,
            trust: "remote",
            signal: this.stopped.signal,
            ...(etag === null ? {} : {headers: {"If-None-Match": etag}}),
        });
        if (!result.ok) return {ok: false as const, outcome: classifyDownload(result, egress.blockedHost())};
        const path = new URL(result.url).pathname.split("/").slice(1, 3).join("/");
        if (result.status === 304) return {ok: true as const, path, releases: null, etag};
        const releases = parseAtomReleases(new TextDecoder().decode(result.bytes));
        if (releases === null) return {ok: false as const, outcome: failed("source-invalid", "读不懂这个仓库的发布列表")};
        if (releases.length > 0 && releases[0]!.repositoryId === null) return {ok: false as const, outcome: failed("source-invalid", "发布列表里读不到仓库编号")};
        return {ok: true as const, path, releases, etag: result.etag};
    }

    /** 读包说明、核对，再交子进程。返回 null 是服务要停。 */
    private async judge(pluginId: string, attempt: Attempt, source: SeenSource): Promise<Verdict | null> {
        const egress = createMarketFetch(this.deps.testGithub);
        const read = await readPackageInfo(source.path, attempt.tag, {
            profile: NEUROBOOK_DISTRIBUTION,
            fetch: egress.fetch,
            mirrors: [],
            signal: this.stopped.signal,
        });
        if (this.stopped.signal.aborted) return null;
        if (!read.ok) {
            if (!("skip" in read)) return classifyDownload(read, egress.blockedHost());
            if (read.skip.reason === "no-package-info") return {kind: "no-info"};
            return failed("source-invalid", clip(read.skip.detail ?? "包说明不合格"));
        }
        const info = read.info;
        if (info.id !== pluginId) return failed("source-invalid", clip(`包说明里的插件是 ${info.id}`));
        if (info.version !== attempt.version) return failed("source-invalid", clip(`包说明里的版本 ${info.version} 与标签 ${attempt.tag} 对不上`));
        // 从还没批准的新来源读到的不算证据：钉住的那个仓库没有证明过什么。
        const plugin = readPlugin(this.deps.db, pluginId);
        if (plugin !== null && !differsFromPinned(plugin, source) && !this.deps.db.transaction(() => verifyRegistration(this.deps.db, pluginId))()) {
            return failed("repository-taken", "这个仓库已经归另一个验证过的插件");
        }
        if (info.size > MARKET_LIMITS.packageMaxBytes) return failed("source-invalid", "插件包超过 32 MiB");
        const assetUrl = releaseAssetUrl(source.path, attempt.tag, packageFileName(NEUROBOOK_DISTRIBUTION, info.id, info.version));
        const stored = storedInfo(info);
        const entry = versionEntry({version: info.version, info: stored, url: assetUrl, publishedAt: 0});
        if (Buffer.byteLength(JSON.stringify(entry)) > MARKET_LIMITS.versionEntryMaxBytes) {
            const longest = Object.entries(entry).sort((left, right) => JSON.stringify(right[1]).length - JSON.stringify(left[1]).length)[0]![0];
            return failed("info-too-large", `写进索引的版本项超过 8 KiB，最长的字段是 ${longest}`);
        }

        const run = await this.inSlot(async () => {
            const workDir = join(this.deps.tmpDir, randomUUID());
            await mkdir(workDir, {recursive: true});
            return runCheckProcess(
                this.deps.workerCommand(),
                {url: assetUrl, id: info.id, version: info.version, sha256: info.sha256, size: info.size, workDir, testGithub: this.deps.testGithub},
                this.stopped.signal,
                this.deps.workerLimits,
            );
        });
        if (run.kind === "stopped") return null;
        if (run.kind !== "passed") return run;
        return {kind: "passed", info: stored, sha256: info.sha256, size: info.size, assetUrl, findings: run.findings};
    }

    /** 占下载与解包的那一个名额做一件事；副本的下载也走这里。 */
    inSlot<T>(work: () => Promise<T>): Promise<T> {
        const result = this.slot.then(work, work);
        this.slot = result.catch(() => undefined);
        return result;
    }
}

/**
 * 存下的包说明字段：只留认识的（`extra` 原样），不认识的不带。`categories` 与 `keywords` 已经由 `parsePackageInfo` 按
 * 同一套规则规范过（写错的只当没写，不让检查不通过，site.market 输出 30），公开目录与索引的插件条目读它们；
 * 写进索引的版本项不带这两个字段（`versionEntry`）。
 */
function storedInfo(info: PackageInfo): Record<string, unknown> {
    const {id, version, engines, pluginVersions, hostFeatures, displayName, description, license, repository, categories, keywords, contributes, size, sha256, extra} = info;
    return JSON.parse(JSON.stringify({id, version, engines, pluginVersions, hostFeatures, displayName, description, license, repository, categories, keywords, contributes, size, sha256, extra})) as Record<string, unknown>;
}
