/**
 * 检查更新（updates.ts，plugin-sources 输出 15 到 18、验收 6 与 7 的取得部分）：本机的 `Bun.serve` 扮演 GitHub（Atom 是真实样本），
 * git 一路用真实的 `git` 与 `file://` 仓库。时钟、网络出口与镜像表都是注入的；检查状态用真实的文件读写。
 */

import {afterAll, beforeAll, beforeEach, describe, expect, it, setDefaultTimeout} from "bun:test";
import {createHash} from "node:crypto";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {FAKE_ATOM, FAKE_ATOM_TAGS, FakeGithub} from "../../testing/fake-github";
import {marketIndexDocument} from "../../testing/fake-market";
import {marketsWorld} from "../../testing/markets-world";
import {publish} from "../../testing/market-packages";
import {ACME_PROFILE} from "../../testing/profile";
import type {Mirror} from "../../shared/mirrors";
import type {Origin} from "../../shared/origin";
import type {PackageInfo} from "../../shared/package-format";
import type {SourceFetch} from "./download";
import type {SourceFailure} from "./failure";
import {createUpdateChecker, currentUpdate, hasUpdate, hostOfOrigin, isCheckable, openUpdateStore, prepareUpdate, trackingSpec, UPDATE_CONCURRENCY} from "./updates";
import type {UpdateStore, UpdateTarget} from "./updates";

setDefaultTimeout(60_000);

const [TAG_NEW, TAG_OLD] = [FAKE_ATOM_TAGS[1], FAKE_ATOM_TAGS[4]];
const INFO_FILE = ACME_PROFILE.packageInfoFile;
const realFetch: SourceFetch = (input, init) => fetch(input, init);

let tmp = "";
let cases = 0;
let github: FakeGithub;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plugin-updates", "检查更新");
    github = new FakeGithub("vuejs/core", INFO_FILE);
});
afterAll(async () => {
    github.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});
beforeEach(() => {
    github.releases = new Map();
    github.requests = [];
    github.atom = FAKE_ATOM;
});

function stateFile(): string {
    cases += 1;
    return join(tmp, `state-${String(cases)}`, "plugin-sources", "updates.json");
}

function infoOf(version: string, overrides: Partial<PackageInfo> = {}): PackageInfo {
    const bytes = new TextEncoder().encode(`package ${version}`);
    return {
        schema: ACME_PROFILE.packageSchema,
        id: "acme.tts",
        version,
        engines: {acme: "^0.1.0"},
        contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        file: `acme.tts-${version}${ACME_PROFILE.packageExtension}`,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        ...overrides,
    };
}

const githubOrigin = (tag: string, repo = "vuejs/core"): Origin => ({kind: "github", repo, tag, sha256: "0".repeat(64)});

function target(id: string, version: string, origin: Origin, extra: Partial<UpdateTarget> = {}): UpdateTarget {
    return {id, version, origin, pinned: false, state: "enabled", ...extra};
}

interface Harness {
    readonly store: UpdateStore;
    readonly file: string;
    readonly failures: Array<{readonly id: string; readonly failure: SourceFailure}>;
    readonly checker: ReturnType<typeof createUpdateChecker>;
}

async function harness(extra: {readonly fetch?: SourceFetch; readonly concurrency?: number; readonly file?: string; readonly now?: () => number; readonly mirrors?: ReadonlyArray<Mirror>} = {}): Promise<Harness> {
    const file = extra.file ?? stateFile();
    const store = await openUpdateStore(file);
    const failures: Harness["failures"] = [];
    const checker = createUpdateChecker({
        store,
        profile: ACME_PROFILE,
        fetch: extra.fetch ?? realFetch,
        mirrors: () => extra.mirrors ?? github.mirrors,
        relaxRemote: true,
        now: extra.now ?? (() => 1_000),
        ...(extra.concurrency === undefined ? {} : {concurrency: extra.concurrency}),
        onFailure: (failure, failed) => failures.push({id: failed.id, failure}),
    });
    return {store, file, failures, checker};
}

describe("检查 GitHub 来源", () => {
    it("结果带最新兼容版本与比已装版本新的最新不兼容版本；比已装版本新的兼容版本才算可更新", async () => {
        github.releases.set(TAG_NEW, {info: infoOf("1.2.0", {engines: {acme: "^0.3.0"}})});
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const {store, checker} = await harness();

        const installed = target("acme.tts", "0.9.0", githubOrigin("v0.9.0"));
        const [result] = await checker.check([installed]);

        expect(result).toMatchObject({id: "acme.tts", entry: {latest: "1.0.0", newestIncompatible: "1.2.0", error: null, checkedAt: 1_000}});
        const info = currentUpdate(store, installed)!;
        expect(hasUpdate(info, "0.9.0")).toBe(true);
        expect(hasUpdate(info, "1.0.0")).toBe(false);
        expect(store.checkedAt()).toBe(1_000);

        // 已装版本已经是最新兼容版本：没有更新；不兼容的 1.2.0 仍比它新，所以仍标出来。
        const current = target("acme.tts", "1.0.0", githubOrigin(TAG_OLD));
        const [again] = await checker.check([current]);
        expect(again!.entry).toMatchObject({latest: "1.0.0", newestIncompatible: "1.2.0"});
        expect(hasUpdate(currentUpdate(store, current)!, "1.0.0")).toBe(false);
    });

    it("包说明要宿主没有的宿主特性：那个版本算不兼容；要的宿主都有的照常兼容", async () => {
        github.releases.set(TAG_NEW, {info: infoOf("1.2.0", {hostFeatures: ["acme.views", "acme.stages"]})});
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0", {hostFeatures: ["acme.views"]})});
        const {checker} = await harness();
        const [result] = await checker.check([target("acme.tts", "0.9.0", githubOrigin("v0.9.0"))]);
        expect(result).toMatchObject({entry: {latest: "1.0.0", newestIncompatible: "1.2.0", error: null}});
    });

    it("同一个仓库的几个插件只读一次 Atom", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const {checker} = await harness();

        const results = await checker.check([target("acme.one", "0.1.0", githubOrigin("v0.1.0")), target("acme.two", "0.2.0", githubOrigin("v0.2.0"))]);

        expect(results.map((result) => [result.id, result.entry.latest])).toEqual([["acme.one", "1.0.0"], ["acme.two", "1.0.0"]]);
        expect(github.requests.filter((request) => request.path.endsWith("releases.atom"))).toHaveLength(1);
    });

    it("固定的、卸载中的与本地来源的不查：一个请求也不发，也没有结果", async () => {
        const {store, checker} = await harness();
        const targets = [
            target("acme.pinned", "0.1.0", githubOrigin("v0.1.0"), {pinned: true}),
            target("acme.leaving", "0.1.0", githubOrigin("v0.1.0"), {state: "uninstalling"}),
            target("acme.local", "0.1.0", {kind: "local", path: "/x", file: false}),
        ];
        expect(targets.map(isCheckable)).toEqual([false, false, false]);

        expect(await checker.check(targets)).toEqual([]);

        expect(github.requests).toEqual([]);
        // 没有要查的插件也算检查完成：插件页的“上次检查”随之更新（plugin-sources 输出 17）。
        expect(store.checkedAt()).toBe(1_000);
        expect(targets.map((each) => currentUpdate(store, each))).toEqual([null, null, null]);
    });

    it("目标版本或来源变了，旧结果作废；同一仓库的别的标签不算换了来源", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const {store, checker} = await harness();
        const before = target("acme.tts", "0.9.0", githubOrigin("v0.9.0"));
        await checker.check([before]);
        expect(currentUpdate(store, before)).not.toBeNull();

        expect(currentUpdate(store, target("acme.tts", "1.0.0", githubOrigin(TAG_OLD)))).toBeNull();
        expect(currentUpdate(store, target("acme.tts", "0.9.0", githubOrigin("v0.9.0", "other/repo")))).toBeNull();
        expect(currentUpdate(store, target("acme.tts", "0.9.0", githubOrigin("v0.9.0-rebuild")))).not.toBeNull();
        // 固定之后不检查：读出来是没有结果，而不是旧结果。
        expect(currentUpdate(store, {...before, pinned: true})).toBeNull();
    });

    it("失败只记进检查状态与失败回调：保留上一次的结论，加上失败码", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const {store, failures, checker} = await harness();
        const installed = target("acme.tts", "0.9.0", githubOrigin("v0.9.0"));
        await checker.check([installed]);

        github.atom = {status: 500};
        const [failed] = await checker.check([installed]);

        expect(failed!.entry).toMatchObject({latest: "1.0.0", error: {code: "source-unreachable", detail: expect.any(String)}});
        expect(currentUpdate(store, installed)).toMatchObject({latest: "1.0.0", error: {code: "source-unreachable"}});
        expect(failures.map((item) => [item.id, item.failure.code])).toEqual([["acme.tts", "source-unreachable"]]);
    });

    it("限流之后这一轮不再请求这个主机：后面的来源不发请求，记同一个失败，只报一次", async () => {
        github.atom = {status: 429, retryAfter: "90"};
        const {store, failures, checker} = await harness({concurrency: 1});
        const first = target("acme.tts", "0.1.0", githubOrigin("v0.1.0"));
        const second = target("acme.other", "0.1.0", githubOrigin("v0.1.0", "other/repo"));

        const results = await checker.check([first, second]);

        expect(results.map((result) => [result.id, result.entry.error?.code])).toEqual([["acme.tts", "rate-limited"], ["acme.other", "rate-limited"]]);
        expect(github.requests.some((request) => request.path.startsWith("/other/repo/"))).toBe(false);
        expect(failures.map((item) => item.id)).toEqual(["acme.tts"]);
        expect(currentUpdate(store, second)!.error?.code).toBe("rate-limited");
    });

    it("不同来源同时最多进行 4 个", async () => {
        let inflight = 0;
        let peak = 0;
        const release = Promise.withResolvers<void>();
        const slow: SourceFetch = async (input, init) => {
            inflight += 1;
            peak = Math.max(peak, inflight);
            await release.promise;
            inflight -= 1;
            return realFetch(input, init);
        };
        const {checker} = await harness({fetch: slow});
        const targets = Array.from({length: 7}, (_, index) => target(`acme.p${String(index)}`, "0.1.0", githubOrigin("v0.1.0", `owner${String(index)}/repo`)));

        const running = checker.check(targets);
        await waitUntil("四个来源同时在请求", () => inflight >= UPDATE_CONCURRENCY);
        release.resolve();
        await running;

        expect(peak).toBe(UPDATE_CONCURRENCY);
    });

    it("取消：已经取得的不丢，没取到的不写，也不更新上次检查的时刻", async () => {
        let started = 0;
        const hanging: SourceFetch = (_input, init) => {
            started += 1;
            return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
        };
        const {store, failures, checker} = await harness({fetch: hanging});
        const abort = new AbortController();

        const running = checker.check([target("acme.tts", "0.1.0", githubOrigin("v0.1.0"))], abort.signal);
        await waitUntil("请求已发出", () => started > 0);
        abort.abort();

        expect(await running).toEqual([]);
        expect(store.checkedAt()).toBeNull();
        expect(store.entry("acme.tts")).toBeUndefined();
        expect(failures).toEqual([]);
    });
});

describe("检查状态", () => {
    it("落盘后重开读回；再次检查用上次的 ETag 与包说明，只为新标签发请求", async () => {
        github.releases.set(FAKE_ATOM_TAGS[0], {info: infoOf("1.1.0-rc.1")});
        github.releases.set(TAG_NEW, {info: infoOf("1.0.0")});
        const first = await harness();
        const installed = target("acme.tts", "0.9.0", githubOrigin("v0.9.0"));
        await first.checker.check([installed]);
        await first.store.save();

        github.requests = [];
        const reopened = await harness({file: first.file});
        expect(currentUpdate(reopened.store, installed)).toMatchObject({latest: "1.0.0"});
        expect(reopened.store.checkedAt()).toBe(1_000);
        await reopened.checker.check([installed]);

        const atom = github.requests.filter((request) => request.path.endsWith("releases.atom"));
        expect(atom).toHaveLength(1);
        expect(atom[0]!.ifNoneMatch).toBe(github.etag);
        // 没有新标签：Atom 304 之后不再读任何一个包说明。
        expect(github.downloads).toEqual([]);
    });

    it("丢了、写坏了都当没有，下一次检查重写；里面坏掉的一项只丢它自己", async () => {
        const file = stateFile();
        await mkdir(join(file, ".."), {recursive: true});
        await writeFile(file, "{not json");
        const broken = await openUpdateStore(file);
        expect(broken.checkedAt()).toBeNull();

        const good = {for: {version: "0.9.0", origin: githubOrigin("v0.9.0")}, checkedAt: 5, latest: "1.0.0", newestIncompatible: null, error: null};
        await writeFile(file, JSON.stringify({schema: "plugin-sources.updates/v1", checkedAt: 5, plugins: {"acme.good": good, "acme.bad": {for: 1}}, atoms: {}, infos: {}, git: {}}));
        const partial = await openUpdateStore(file);
        expect(partial.entry("acme.good")).toMatchObject({latest: "1.0.0"});
        expect(partial.entry("acme.bad")).toBeUndefined();
    });

    it("命令行只读打开：读得到服务端写的，自己的结果不落盘", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const written = await harness();
        await written.checker.check([target("acme.tts", "0.9.0", githubOrigin("v0.9.0"))]);
        await written.store.save();
        const before = await readFile(written.file, "utf8");

        const readOnly = await openUpdateStore(written.file, {readOnly: true});
        readOnly.setEntry("acme.tts", {for: {version: "0.9.0", origin: githubOrigin("v0.9.0")}, checkedAt: 9, latest: "9.9.9", newestIncompatible: null, error: null});
        await readOnly.save();
        expect(await readFile(written.file, "utf8")).toBe(before);

        const absent = join(tmp, "absent", "updates.json");
        const fresh = await openUpdateStore(absent, {readOnly: true});
        await fresh.save();
        await expect(readdir(join(tmp, "absent"))).rejects.toThrow();
    });

    it("检查完按登记表清理：已卸载的插件与没人用的仓库的缓存被删掉", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const {store, checker} = await harness();
        const installed = target("acme.tts", "0.9.0", githubOrigin("v0.9.0"));
        await checker.check([installed, target("acme.gone", "0.1.0", githubOrigin("v0.1.0", "other/repo"))]);
        expect(store.atom("other/repo")).toBeUndefined();
        expect(store.info("vuejs/core", TAG_OLD)).toBeDefined();

        await checker.check([installed]);
        expect(store.entry("acme.gone")).toBeUndefined();
    });
});

describe("检查 git 来源", () => {
    function git(cwd: string, ...args: string[]): string {
        const result = Bun.spawnSync(["git", ...args], {
            cwd,
            env: {...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com"},
            stderr: "pipe",
        });
        if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} 失败：${result.stderr.toString()}`);
        return result.stdout.toString().trim();
    }

    async function release(repo: string, version: string, engine = "^0.1.0"): Promise<void> {
        await mkdir(join(repo, "dist"), {recursive: true});
        await writeFile(join(repo, "package.json"), JSON.stringify({publisher: "example", name: "hello", version, engines: {acme: engine}, entries: {ui: {location: "browser", main: "dist/ui.js"}}, contributes: []}));
        await writeFile(join(repo, "dist", "ui.js"), `export const v = "${version}";`);
        git(repo, "add", "-A");
        git(repo, "commit", "-q", "-m", version);
        git(repo, "tag", `v${version}`);
    }

    it("取最新的 semver 标签：只为没见过的标签克隆；最新标签不兼容时只标出不兼容的版本，不往回找", async () => {
        cases += 1;
        const repo = join(tmp, `repo-${String(cases)}`);
        await mkdir(repo, {recursive: true});
        git(repo, "init", "-q", "-b", "main");
        await release(repo, "1.0.0");
        const url = `file://${repo}`;
        const origin: Origin = {kind: "git", url, ref: "v0.9.0", commit: "a".repeat(40)};
        const installed = target("example.hello", "0.9.0", origin);
        const {store, checker} = await harness();

        const [first] = await checker.check([installed]);
        expect(first!.entry).toMatchObject({latest: "1.0.0", newestIncompatible: null, error: null});
        expect(store.gitConclusion(url, "v1.0.0", git(repo, "rev-parse", "v1.0.0^{commit}"))).toMatchObject({version: "1.0.0"});

        await release(repo, "2.0.0", "^0.3.0");
        const [second] = await checker.check([installed]);
        expect(second!.entry).toMatchObject({latest: null, newestIncompatible: "2.0.0", error: null});
        expect(hasUpdate(currentUpdate(store, installed)!, "0.9.0")).toBe(false);
    });

    it("仓库读不了：记失败码，不抛出", async () => {
        const {store, checker} = await harness();
        const missing = target("example.hello", "0.9.0", {kind: "git", url: `file://${join(tmp, "no-such-repo")}`, ref: "v0.9.0", commit: "a".repeat(40)});

        const [result] = await checker.check([missing]);

        expect(result!.entry.error?.code).toBe("git-failed");
        expect(currentUpdate(store, missing)!.error).not.toBeNull();
    });
});

describe("一键更新的取得", () => {
    const acquireOptions = () => ({profile: ACME_PROFILE, fetch: realFetch, mirrors: github.mirrors, relaxRemote: true});

    it("重新求最新兼容版本：比已装的新才取，相同或更旧是 upToDate；固定的与本地来源的拒绝", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0")});
        const installed = target("acme.tts", "0.9.0", githubOrigin("v0.9.0"));

        const newer = await prepareUpdate(installed, acquireOptions());
        if (!newer.ok || newer.upToDate) throw new Error("应有可更新的取得结果");
        expect(newer.acquisition).toMatchObject({version: "1.0.0", pinned: false, origin: {kind: "github", tag: TAG_OLD}});

        expect(await prepareUpdate({...installed, version: "1.0.0"}, acquireOptions())).toEqual({ok: true, upToDate: true});
        expect(await prepareUpdate({...installed, pinned: true}, acquireOptions())).toMatchObject({ok: false, code: "source-invalid"});
        expect(await prepareUpdate(target("acme.tts", "0.9.0", {kind: "local", path: null, file: false}), acquireOptions())).toMatchObject({ok: false, code: "source-invalid"});
    });

    it("仓库里换成了别的插件：package-invalid", async () => {
        github.releases.set(TAG_OLD, {info: infoOf("1.0.0", {id: "acme.other", file: "acme.other-1.0.0.acme.zip"})});
        expect(await prepareUpdate(target("acme.tts", "0.9.0", githubOrigin("v0.9.0")), acquireOptions())).toMatchObject({ok: false, code: "package-invalid"});
    });
});

describe("来源的小工具", () => {
    it("跟踪最新版本的写法与限流的主机", () => {
        expect(trackingSpec(githubOrigin("v1.0.0"))).toEqual({kind: "github", repo: "vuejs/core", sel: null});
        expect(trackingSpec({kind: "git", url: "git+https://example.com/a/b.git", ref: "dev", commit: "a".repeat(40)})).toEqual({kind: "git", url: "git+https://example.com/a/b.git", ref: null});
        expect(trackingSpec({kind: "local", path: null, file: false})).toBeNull();
        expect([githubOrigin("v1"), {kind: "git", url: "git@Example.com:a/b.git", ref: "x", commit: "c"}, {kind: "git", url: "https://Git.example.org/a/b", ref: "x", commit: "c"}, {kind: "git", url: "file:///tmp/r", ref: "x", commit: "c"}].map((origin) => hostOfOrigin(origin as Origin))).toEqual(["github.com", "example.com", "git.example.org", "file"]);
    });
});

describe("检查与更新市场来源", () => {
    const INDEX_URL = "https://m1.example/m1.json";
    const marketOrigin = (url = INDEX_URL): Origin => ({kind: "market", market: url, sha256: "0".repeat(64)});

    /** 一个带第三方市场的场地：市场里的 example.notes 有给定的几个版本（包是真的）。 */
    async function marketHarness(versions: ReadonlyArray<string>) {
        const world = await marketsWorld();
        const markets = world.build({mirrors: world.mirrorOf("m1.example", "pkg.example")});
        const putIndex = (ids: Record<string, ReadonlyArray<string>>): void => {
            world.market.put("/m1.json", {body: marketIndexDocument(ACME_PROFILE, "third", {plugins: Object.entries(ids).map(([id, list]) => ({id, displayName: id, versions: list.map((version) => publish(ACME_PROFILE, world.market, "third", id, version))}))})});
        };
        putIndex({"example.notes": versions});
        const added = await markets.add(INDEX_URL);
        if (!added.ok) throw new Error(added.detail);
        const store = await openUpdateStore(stateFile());
        const checker = createUpdateChecker({store, profile: ACME_PROFILE, fetch: realFetch, mirrors: () => world.mirrorOf("pkg.example"), now: () => 2_000, markets});
        return {world, markets, store, checker, putIndex};
    }

    it("用刚刷新的缓存求最新兼容版本，检查本身不发任何请求；比已装的新才算可更新", async () => {
        const {world, store, checker} = await marketHarness(["1.0.0", "1.2.0"]);
        try {
            const installed = target("example.notes", "1.0.0", marketOrigin());
            const before = world.market.requests.length;
            const [result] = await checker.check([installed]);
            expect(result).toMatchObject({id: "example.notes", entry: {latest: "1.2.0", error: null, checkedAt: 2_000}});
            expect(hasUpdate(currentUpdate(store, installed)!, "1.0.0")).toBe(true);
            expect(world.market.requests.length).toBe(before);
        } finally {
            await world.cleanup();
        }
    });

    it("索引里已没有这个插件：记 delisted，不是失败（不触发失败回调），已有的“最新版本”结论清空", async () => {
        const {world, store, checker, putIndex, markets} = await marketHarness(["1.0.0"]);
        try {
            const installed = target("example.notes", "1.0.0", marketOrigin());
            await checker.check([installed]);
            putIndex({"example.other": ["1.0.0"]});
            await markets.refresh();
            const [result] = await checker.check([installed]);
            expect(result!.entry).toMatchObject({latest: null, error: {code: "delisted"}});
            expect(hasUpdate(currentUpdate(store, installed)!, "1.0.0")).toBe(false);
        } finally {
            await world.cleanup();
        }
    });

    it("装它的市场已经移除：market-missing，找市场按索引地址，不按 key", async () => {
        const {world, store, checker, markets} = await marketHarness(["1.0.0"]);
        try {
            const removed = await markets.remove("third");
            expect(removed.ok).toBe(true);
            const installed = target("example.notes", "1.0.0", marketOrigin());
            const [result] = await checker.check([installed]);
            expect(result!.entry.error?.code).toBe("market-missing");
            expect(currentUpdate(store, installed)).toMatchObject({error: {code: "market-missing"}});
            // 换了 key 重新添加同一个地址：又找得到。
            expect((await markets.add(INDEX_URL)).ok).toBe(true);
            const [again] = await checker.check([installed]);
            expect(again!.entry).toMatchObject({latest: "1.0.0", error: null});
        } finally {
            await world.cleanup();
        }
    });

    it("一键更新取最新兼容版本：来源记录里是市场的索引地址", async () => {
        const {world, markets} = await marketHarness(["1.0.0", "1.2.0"]);
        try {
            const options = {profile: ACME_PROFILE, fetch: realFetch, mirrors: world.mirrorOf("pkg.example"), markets, now: () => world.clock.now};
            const prepared = await prepareUpdate(target("example.notes", "1.0.0", marketOrigin()), options);
            if (!prepared.ok || prepared.upToDate) throw new Error("应有可更新的取得结果");
            expect(prepared.acquisition).toMatchObject({version: "1.2.0", pinned: false, origin: {kind: "market", market: INDEX_URL}});
            expect(await prepareUpdate(target("example.notes", "1.2.0", marketOrigin()), options)).toEqual({ok: true, upToDate: true});
            expect(await prepareUpdate(target("example.notes", "1.0.0", marketOrigin("https://gone.example/x.json")), options)).toMatchObject({ok: false, code: "market-missing"});
        } finally {
            await world.cleanup();
        }
    });
});
