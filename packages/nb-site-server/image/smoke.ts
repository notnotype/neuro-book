/**
 * 镜像的冒烟（包脚本 `smoke:image`）：对 `build:image` 打好的镜像起真容器，核对部署时会碰到的几件事。
 *
 * 1. 挂宿主的临时目录、以宿主的 uid 跑（容器写出的文件宿主删得掉；CI 的 runner 不是 uid 1000）：就绪检查 200，
 *    数据目录里有每个模块的锁文件；第二个容器挂同一个目录时以 `data_dir_busy` 退出，证明打成单文件之后 nb-flock
 *    （bun:ffi 加载 libc 的 flock）在容器里照样起作用。`docker stop` 之后退出码 0、日志里有 `site.stopped`：
 *    bun 是 1 号进程，内核不替 1 号进程执行信号的缺省动作，这一步证明进程自己处理了 SIGTERM。
 *    同一个容器上 `/` 回镜像里的 `index.html`（与 `build:image` 写进 `dist/image/web/` 的那份逐字节相同）并带内容安全策略：
 *    镜像设好了 `NB_SITE_WEB_DIR`，网页随镜像一起发（`site.operations` 输出 12）。
 *    这个容器也启用插件市场：私钥文件只读挂载、属主是进程用户、权限 0600；市场 Host 上取到索引与签名文件，签名能用这把钥的公钥验过。
 *    收录检查的子进程在打成单文件之后照样起得来，由合同测试对着 `dist/image/server.js` 跑时覆盖，这里不重复。
 * 2. 不带 `--user`、挂一个新的命名卷：镜像里的 `/data` 属于 bun 用户，卷照它初始化，进程能写；同样就绪、停止后退出码 0。
 * 3. 给容器设 `NB_SITE_TEST_CONTROL`：镜像监听 0.0.0.0，进程以 `config_invalid` 拒绝，问题是 `NB_SITE_HOST` 的 `not_loopback`。
 *
 * 用法：`bun run smoke:image [--tag <名字>]`，缺省 `nb-site:local`。起过的容器、卷与临时目录在 finally 里删掉，失败时也删；
 * 删不掉的逐个报出来并让脚本以非零退出（`smoke:image passed` 只在清理也成功之后打印）。
 * 会话密钥与测试控制口令每次随机生成，经 `docker run -e 名字`（不带值）从本进程的环境传进去，不出现在命令行与输出里。
 *
 * 时限：每条 docker 命令都有上限，到点结束 docker 命令行并让冒烟失败。第 1 步的第二个容器与第 3 步的容器预期自己退出，
 * 回归时它们会一直跑着 `serve`：结束 docker 命令行不会停掉容器，所以容器都在 `docker run` 之前按名字登记，清理按名字删。
 * 不靠 CI 作业的时限收口：作业被取消时不保证执行 finally，本地也没有那个时限。
 */

import {createHash, randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {parseArgs} from "node:util";

import {MARKETPLACE_SIGNATURE} from "@notnotype/nb-plugin-format/format";
import {generateSigningKey, parseSignatureFile, verifySignature} from "@notnotype/nb-plugin-format/signature";
import {resolveAgentScratchPath} from "@notnotype/neuro-book-test-support/paths";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

const {values} = parseArgs({
    args: process.argv.slice(2),
    options: {tag: {type: "string", default: "nb-site:local"}},
    strict: true,
});
const IMAGE = values.tag;
/** 停止宽限按 nb-site-server/AGENTS.md 部署一节的公式：停止时限（缺省 10 秒）加 2 秒乘（模块数加 1），再留 1 秒（5 个模块 = 23 秒）。 */
const STOP_GRACE_SECONDS = 23;
const READY_TIMEOUT_MS = 30_000;
/** 预期自己退出的容器（第二个实例、设了测试控制口令的）从 `docker run` 到退出的上限；正常一两秒内退出。 */
const EXPECTED_EXIT_TIMEOUT_MS = 30_000;
/** 别的 docker 命令的缺省上限；`docker stop` 要等停止宽限，另给。 */
const DOCKER_TIMEOUT_MS = 30_000;
/** 就绪轮询里一次 HTTP 请求的上限。 */
const REQUEST_TIMEOUT_MS = 5_000;

interface Docker {
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
}

const runId = `${String(process.pid)}-${randomBytes(4).toString("hex")}`;
/** 只经 `-e 名字` 传给容器的环境：值留在本进程的环境里，不进 docker 的命令行。 */
const secretEnv: Record<string, string> = {
    NB_SITE_SESSION_SECRET: randomBytes(32).toString("base64url"),
    NB_SITE_TEST_CONTROL: randomBytes(24).toString("base64url"),
    NB_SITE_NOVELS_OIDC_CLIENT_SECRET: randomBytes(24).toString("base64url"),
    NB_SITE_NOVELS_SESSION_SECRET: randomBytes(32).toString("base64url"),
    NB_SITE_MARKET_OIDC_CLIENT_SECRET: randomBytes(24).toString("base64url"),
    NB_SITE_MARKET_SESSION_SECRET: randomBytes(32).toString("base64url"),
};
const marketKey = generateSigningKey();
const containers: string[] = [];
const volumes: string[] = [];

/** docker 命令行在时限内没有退出：已经结束了它，它起的容器（如果有）还在，由清理按名字删。 */
class DockerTimeout extends Error {}

/** 跑一条 docker 命令，`timeoutMs` 内没退出就 SIGKILL 它并抛 `DockerTimeout`。 */
async function docker(args: readonly string[], timeoutMs = DOCKER_TIMEOUT_MS): Promise<Docker> {
    const child = Bun.spawn(["docker", ...args], {stdout: "pipe", stderr: "pipe", env: {...process.env, ...secretEnv}});
    const output = Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<"timeout">((resolve) => (timer = setTimeout(() => resolve("timeout"), timeoutMs)));
    try {
        const result = await Promise.race([output, timedOut]);
        if (result === "timeout") {
            child.kill("SIGKILL");
            await child.exited;
            throw new DockerTimeout(`docker ${args[0] ?? ""} did not exit within ${String(timeoutMs)}ms`);
        }
        const [exitCode, stdout, stderr] = result;
        return {exitCode, stdout, stderr};
    } finally {
        clearTimeout(timer);
    }
}

async function dockerOk(args: readonly string[], timeoutMs?: number): Promise<string> {
    const result = await docker(args, timeoutMs);
    if (result.exitCode !== 0) throw new Error(`docker ${args[0] ?? ""} exited with ${String(result.exitCode)}: ${result.stderr.trim()}`);
    return result.stdout.trim();
}

/**
 * 删一个对象，返回是否删成了。`--force` 时对象不存在也以 0 退出（`docker run` 没建成容器时就是这样），所以非零退出与
 * 超时都是真的没删掉，报出来、记为清理失败，接着删别的。
 */
async function remove(args: readonly string[]): Promise<boolean> {
    try {
        const result = await docker(args);
        if (result.exitCode === 0) return true;
        console.error(`cleanup: docker ${args.join(" ")} exited with ${String(result.exitCode)}: ${result.stderr.trim()}`);
    } catch (error) {
        if (!(error instanceof DockerTimeout)) throw error;
        console.error(`cleanup: ${error.message} (docker ${args.join(" ")})`);
    }
    return false;
}

function containerName(label: string): string {
    const name = `nb-site-smoke-${runId}-${label}`;
    containers.push(name);
    return name;
}

/** 镜像里前端构建产出的条款版本（与 `/app/web/legal-manifest.json` 保持一致）。 */
const BUILT_LEGAL_VERSION = (() => {
    const manifest = JSON.parse(readFileSync(resolve(import.meta.dir, "..", "dist", "image", "web", "legal-manifest.json"), "utf8")) as {termsVersion?: unknown};
    if (typeof manifest.termsVersion !== "string" || manifest.termsVersion === "") {
        throw new Error("smoke failed: dist/image/web/legal-manifest.json is missing termsVersion");
    }
    return manifest.termsVersion;
})();
/** 合格的站点配置；会话密钥只写名字，值从环境来。 */
const SITE_ENV = ["-e", "NB_SITE_URL=https://site.test", "-e", "NB_SITE_TELEMETRY_URL=https://telemetry.test", "-e", "NB_SITE_SESSION_SECRET", "-e", `NB_SITE_IDENTITY_TERMS_VERSION=${BUILT_LEGAL_VERSION}`];
const NOVELS_EXTRA_ENV = [
    "-e",
    "NB_SITE_NOVELS_URL=https://novels.test",
    "-e",
    "NB_SITE_NOVELS_OIDC_CLIENT_ID=smoke-novels-client",
    "-e",
    "NB_SITE_NOVELS_OIDC_CLIENT_SECRET",
    "-e",
    "NB_SITE_NOVELS_SESSION_SECRET",
];
const MARKET_KEY_IN_CONTAINER = "/etc/nb-site/secrets/market-signing-key.pem";
const MARKET_EXTRA_ENV = [
    "-e",
    "NB_SITE_MARKET_URL=https://market.test",
    "-e",
    "NB_SITE_MARKET_OIDC_CLIENT_ID=smoke-market-client",
    "-e",
    "NB_SITE_MARKET_OIDC_CLIENT_SECRET",
    "-e",
    "NB_SITE_MARKET_SESSION_SECRET",
    "-e",
    `NB_SITE_MARKET_SIGNING_KEY_FILE=${MARKET_KEY_IN_CONTAINER}`,
];
/** 标准错误里最后一行 JSON 失败行。 */
function failureLine(stderr: string): {code?: unknown; problems?: unknown} | null {
    const lines = stderr.trim().split("\n").filter((line) => line.startsWith("{"));
    const last = lines.at(-1);
    return last === undefined ? null : (JSON.parse(last) as {code?: unknown; problems?: unknown});
}

function check(condition: boolean, message: string): void {
    if (!condition) throw new Error(`smoke failed: ${message}`);
}

/** 前台跑一个预期自己很快退出的容器；`EXPECTED_EXIT_TIMEOUT_MS` 内没退出时让冒烟失败（容器留给清理删）。 */
async function runToExit(label: string, args: readonly string[]): Promise<Docker> {
    try {
        return await docker(["run", "--name", containerName(label), ...args], EXPECTED_EXIT_TIMEOUT_MS);
    } catch (error) {
        if (!(error instanceof DockerTimeout)) throw error;
        throw new Error(`smoke failed: ${label}: the container should exit by itself but was still running after ${String(EXPECTED_EXIT_TIMEOUT_MS)}ms`, {cause: error});
    }
}

/** 起一个后台容器，等到就绪检查 200，返回容器名与映射到本机的 `地址:端口`。 */
async function startServing(label: string, mount: readonly string[], extraEnv: readonly string[] = []): Promise<{readonly name: string; readonly hostPort: string}> {
    const name = containerName(label);
    await dockerOk(["run", "--detach", "--name", name, "--publish", "127.0.0.1:0:8080", ...mount, ...SITE_ENV, ...extraEnv, IMAGE]);
    const hostPort = (await dockerOk(["port", name, "8080/tcp"])).split("\n")[0]!;
    await waitUntil(`${label}: /health/ready returns 200`, async () => {
        const state = await dockerOk(["inspect", "--format", "{{.State.Running}}", name]);
        if (state !== "true") throw new Error(`${label}: container exited before becoming ready\n${(await docker(["logs", name])).stderr}`);
        // 进程还没监听时连接被拒是预期的，当作“还没就绪”再查；进程退出由上面的 Running 判断报出来。
        // 一次请求挂住时也到点放弃，算“还没就绪”，下一轮重查；整体仍受 READY_TIMEOUT_MS 约束。
        const response = await fetch(`http://${hostPort}/health/ready`, {signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)}).catch(() => null);
        return response?.status === 200;
    }, {timeoutMs: READY_TIMEOUT_MS, intervalMs: 200});
    console.log(`${label}: ready on ${hostPort}`);
    return {name, hostPort};
}

/** `build:image` 拷进构建上下文的网页入口；镜像里的 `/app/web/index.html` 就是它。 */
const BUILT_INDEX = resolve(import.meta.dir, "..", "dist", "image", "web", "index.html");
const BUILT_NOVELS_INDEX = resolve(import.meta.dir, "..", "dist", "image", "novels-web", "index.html");

/** 镜像里的网页：`/` 是一个前端路由地址，回 `index.html` 的内容与 HTML 的安全头。 */
async function checkWebPage(label: string, hostPort: string): Promise<void> {
    const response = await fetch(`http://${hostPort}/`, {signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    const body = Buffer.from(await response.arrayBuffer());
    check(response.status === 200, `${label}: GET / returned ${String(response.status)}, expected 200 with index.html`);
    check(body.equals(await readFile(BUILT_INDEX)), `${label}: GET / did not return the index.html copied into the image`);
    check(response.headers.get("Content-Security-Policy")?.startsWith("default-src 'self'") === true, `${label}: GET / has no Content-Security-Policy`);
    check(response.headers.get("Content-Security-Policy")?.includes("img-src 'self' data: https:;") === true, `${label}: GET / img-src does not allow https avatars`);
    console.log(`${label}: GET / returned the image's index.html`);
}

/** 三 Host（含小说站）与容器内备份、SEO、SPA 回退检查。 */
async function checkNovelsSurface(label: string, hostPort: string, container: string): Promise<void> {
    const novelsHeaders = {Host: "novels.test"};
    const indexRes = await fetch(`http://${hostPort}/`, {headers: novelsHeaders, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    const indexBuf = Buffer.from(await indexRes.arrayBuffer());
    check(indexRes.status === 200, `${label}: novels GET / returned ${String(indexRes.status)}`);
    check(indexBuf.equals(await readFile(BUILT_NOVELS_INDEX)), `${label}: novels GET / did not return novels-web index.html`);
    check(indexRes.headers.get("Content-Security-Policy")?.includes("img-src 'self' data:;") === true, `${label}: novels GET / missing strict img-src CSP`);

    const spaRes = await fetch(`http://${hostPort}/studio`, {headers: novelsHeaders, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    const spaBuf = Buffer.from(await spaRes.arrayBuffer());
    check(spaRes.status === 200 && spaBuf.equals(await readFile(BUILT_NOVELS_INDEX)), `${label}: novels GET /studio did not fall back to novels-web index.html`);

    const robotsRes = await fetch(`http://${hostPort}/robots.txt`, {headers: novelsHeaders, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    const robotsText = await robotsRes.text();
    check(robotsRes.status === 200 && robotsText.includes("Sitemap: https://novels.test/sitemap.xml"), `${label}: novels /robots.txt invalid`);

    const sitemapRes = await fetch(`http://${hostPort}/sitemap.xml`, {headers: novelsHeaders, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    const sitemapText = await sitemapRes.text();
    check(sitemapRes.status === 200 && sitemapText.includes("<urlset"), `${label}: novels /sitemap.xml invalid`);

    const metaRes = await fetch(`http://${hostPort}/api/novels/v1/meta`, {headers: novelsHeaders, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    check(metaRes.status === 200, `${label}: novels GET /api/novels/v1/meta returned ${String(metaRes.status)}`);

    // 未登录在 novels Host 访问账号站路径应隔离（不回账号站首页）
    const telemetryRes = await fetch(`http://${hostPort}/health/ready`, {headers: {Host: "telemetry.test"}, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    check(telemetryRes.status === 200, `${label}: telemetry Host /health/ready failed`);

    // 容器内执行一次在线备份，核对退出码 0、backup.done 事件包含 novels 且备份目录已落盘
    const backupOut = await dockerOk(["exec", container, "bun", "--no-env-file", "/app/server.js", "backup"]);
    const backupEvents = backupOut
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as {event?: unknown; name?: unknown; modules?: unknown});
    const doneEvent = backupEvents.find((ev) => ev.event === "backup.done");
    check(doneEvent !== undefined && typeof doneEvent.name === "string" && doneEvent.name.length > 0, `${label}: container backup missing backup.done event`);
    const backedModules = Array.isArray(doneEvent?.modules) ? doneEvent.modules : [];
    check(
        backedModules.includes("identity") && backedModules.includes("novels") && backedModules.includes("market"),
        `${label}: container backup modules missing identity/novels/market (${JSON.stringify(backedModules)})`,
    );
    const backupDirFiles = await readdir(join(dataDir, "backups", String(doneEvent?.name)));
    check(
        backupDirFiles.some((file) => file.startsWith("novels")),
        `${label}: container backup directory missing novels snapshot (${backupDirFiles.join(", ")})`,
    );
    console.log(`${label}: 3-Host novels SPA/SEO/meta & container backup (${String(doneEvent?.name)}) passed`);
}
/** 市场的公开文件只在市场的 Host 上。 */
async function getAsMarket(hostPort: string, path: string): Promise<{readonly status: number; readonly body: Buffer}> {
    const response = await fetch(`http://${hostPort}${path}`, {headers: {Host: "market.test"}, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
    return {status: response.status, body: Buffer.from(await response.arrayBuffer())};
}

/** 启动时就签出了空索引，签名对得上这把钥与索引的字节。 */
async function checkMarketSurface(label: string, hostPort: string): Promise<void> {
    const index = await getAsMarket(hostPort, "/nbook-marketplace.json");
    const signature = await getAsMarket(hostPort, "/nbook-marketplace.json.sig");
    check(index.status === 200 && signature.status === 200, `${label}: market index/signature returned ${String(index.status)}/${String(signature.status)}`);
    const parsed = parseSignatureFile(MARKETPLACE_SIGNATURE, signature.body);
    if (!parsed.ok) throw new Error(`smoke failed: ${label}: signature file does not parse (${parsed.detail})`);
    check(parsed.file.indexSha256 === createHash("sha256").update(index.body).digest("hex"), `${label}: signature is not for the served index`);
    check(verifySignature(MARKETPLACE_SIGNATURE, parsed.file, marketKey.publicKey), `${label}: signature does not verify with the mounted key`);
    console.log(`${label}: market served a signed index`);
}

/** `docker stop` 之后核对退出码 0 与日志里的 `site.stopped`。 */
async function stopCleanly(label: string, name: string): Promise<void> {
    await dockerOk(["stop", "--time", String(STOP_GRACE_SECONDS), name], (STOP_GRACE_SECONDS + 15) * 1_000);
    const exitCode = await dockerOk(["inspect", "--format", "{{.State.ExitCode}}", name]);
    const logs = await docker(["logs", name]);
    const events = logs.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => (JSON.parse(line) as {event?: unknown}).event);
    check(exitCode === "0", `${label}: exit code after docker stop is ${exitCode}, expected 0`);
    check(events.includes("site.stopped"), `${label}: no site.stopped in the log after docker stop`);
    console.log(`${label}: stopped with exit code 0 and site.stopped`);
}

const dataDir = resolveAgentScratchPath("nb-site-smoke-image", runId);
/** 放在数据目录之外：私钥不该进备份。 */
const keyDir = resolveAgentScratchPath("nb-site-smoke-image", `${runId}-key`);
/** 全部检查都过了；清理也成功时才打印通过。 */
let checksPassed = false;
try {
    await mkdir(dataDir, {recursive: true});
    const uid = process.getuid?.();
    const gid = process.getgid?.();
    check(uid !== undefined && gid !== undefined, "smoke:image needs a POSIX host (process.getuid)");
    const hostMount = ["--user", `${String(uid)}:${String(gid)}`, "--volume", `${dataDir}:/data`];

    await mkdir(keyDir, {recursive: true});
    const keyFile = join(keyDir, "market-signing-key.pem");
    await writeFile(keyFile, marketKey.privateKeyPem, {mode: 0o600});
    const keyMount = ["--volume", `${keyFile}:${MARKET_KEY_IN_CONTAINER}:ro`];

    // 1. 宿主目录、宿主 uid（含小说站与插件市场）。
    const {name: first, hostPort: firstHostPort} = await startServing("host-dir", [...hostMount, ...keyMount], [...NOVELS_EXTRA_ENV, ...MARKET_EXTRA_ENV]);
    await checkWebPage("host-dir", firstHostPort);
    await checkNovelsSurface("host-dir", firstHostPort, first);
    await checkMarketSurface("host-dir", firstHostPort);
    const files = await readdir(dataDir);
    check(
        files.includes("identity.lock") && files.includes("telemetry.lock") && files.includes("novels.lock") && files.includes("market.lock"),
        `host-dir: lock files missing in the data directory (found ${files.join(", ")})`,
    );
    const busy = await runToExit("busy", [...hostMount, ...SITE_ENV, ...NOVELS_EXTRA_ENV, IMAGE]);
    check(busy.exitCode !== 0 && failureLine(busy.stderr)?.code === "data_dir_busy", `busy: second container on the same data directory should exit with data_dir_busy (exit ${String(busy.exitCode)})`);
    console.log("busy: second container exited with data_dir_busy");
    await stopCleanly("host-dir", first);
    // 2. 命名卷、镜像里的 bun 用户。
    const volume = `nb-site-smoke-${runId}`;
    await dockerOk(["volume", "create", volume]);
    volumes.push(volume);
    const {name: second} = await startServing("named-volume", ["--volume", `${volume}:/data`]);
    await stopCleanly("named-volume", second);

    // 3. 镜像里设测试控制口令被拒。
    const control = await runToExit("test-control", [...hostMount, ...SITE_ENV, "-e", "NB_SITE_TEST_CONTROL", IMAGE]);
    const failure = failureLine(control.stderr);
    const problems = Array.isArray(failure?.problems) ? (failure.problems as {name?: unknown; problem?: unknown}[]) : [];
    check(
        control.exitCode !== 0 && failure?.code === "config_invalid" && problems.some((item) => item.name === "NB_SITE_HOST" && item.problem === "not_loopback"),
        `test-control: expected config_invalid with NB_SITE_HOST not_loopback (exit ${String(control.exitCode)})`,
    );
    console.log("test-control: rejected with config_invalid, NB_SITE_HOST not_loopback");
    checksPassed = true;
} finally {
    // 容器都不带 --rm，名字在 docker run 之前登记。删不掉的都要人看：报出来、接着删别的，最后让脚本失败。
    // 冒烟本身已经失败时，原来的错误照样在 finally 之后抛出，这里只追加清理的问题。
    let cleanupFailures = 0;
    for (const name of containers) if (!(await remove(["rm", "--force", name]))) cleanupFailures += 1;
    for (const volume of volumes) if (!(await remove(["volume", "rm", "--force", volume]))) cleanupFailures += 1;
    try {
        await rm(dataDir, {recursive: true, force: true});
        await rm(keyDir, {recursive: true, force: true});
    } catch (error) {
        cleanupFailures += 1;
        console.error(`cleanup: could not remove the temporary data directory (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`);
    }
    if (cleanupFailures > 0) {
        console.error(`smoke:image cleanup failed for ${String(cleanupFailures)} item(s)`);
        process.exitCode = 1;
    } else if (checksPassed) {
        console.log("smoke:image passed");
    }
}
