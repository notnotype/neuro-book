/**
 * 后端生产构建 smoke：先用 Bun 打包 `src/server/main.ts`，再对打包产物运行真实进程场景。
 *
 *   bun run smoke:server
 *
 * 场景：S1 启动后 health 为 200，标准输入 stop 以 0 退出且日志落盘；S2 SIGTERM 以 0 退出；
 * S3 缺少状态根以 1 退出；S4 端口已被占用时启动失败、写出致命诊断并以 1 退出；
 * S5 设置 `NBOOK_WEB_ROOT` 时提供外壳、页面路径回退到外壳，引导接口返回协议版本；S6 引导接口给出的内核 RPC 端口上，
 * 本服务页面来源的 WebSocket 握手得到 welcome，别的来源连不上；S7 登记一个临时项目目录，握手请求绑定它：打包产物里的
 * `project.js` 起项目子进程（它在自己的日志位置建目录），welcome 带项目代次，停止时子进程随服务端收口、以 0 退出；
 * S8 以客户端身份经 `nbook.storage/user` 保存并读回一条记录：打包产物里的 SQLite 分区落在 `<状态根>/storage/user.sqlite`，
 * 停止时关库（WAL 文件收回），重启后读到同一个值；S9 状态根里先放一份带注释的 `settings.json`，以客户端身份经
 * `nbook.settings/user`（合同版本 4）写一个键，注释与其余内容保留；以 `nbook.settings` 的身份整份读出这份文件，拿旧的
 * 修订号整份写被拒为 `conflict`、文件不变；文件改坏后服务端照常启动，日志里有“配置文件当前无效”的诊断；S10 同一状态根
 * 再起一个打包产物：以 1 退出，致命诊断 `runtime.state-root.busy` 带第一个的地址，第一个不受影响、照常以 0 退出；
 * S11 状态迁移（docs/specs/runtime/state-migrations.md 的 Smoke）：上一版的状态根夹具（`src/server/state-migrations/fixtures/`，两份各一遍）
 * 起一次，迁移通过、账本里 0001 是 `applied`、bot 目录在新位置且字节与夹具相同，停止后再起一次什么都不改；`user/bots` 与非空 `bots`
 * 并存的状态根以 78 退出、写出 `runtime.state-migration.failed`、认领已放下、两处不动；账本里有本版本不认识的迁移的状态根以 79 退出、
 * 账本不动；另有一份带 v1 插件登记表与已装插件的状态根（`fixtures/plugin-registry-v1/`，上一版真实写出的）起两次：登记表升到 v2、
 * 原件备份在 `migration-backups/0002-plugin-registry-origin/`、待切换版本切过去、卸载中的移除，第二次启动什么都不改。
 * 任一场景失败或未执行都以非零退出；状态根放在测试临时根下，结束时删除。
 */

import {existsSync} from "node:fs";
import {cp, mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {WIRE_PROTOCOL_VERSION} from "@notnotype/nb-runtime/remote";

import {queryNeuroBook} from "nbook/server/instance";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {filesUnder, FIXTURES, FIXTURE_SOURCES, RESIDUE, RESIDUE_MOVED} from "nbook/server/state-migrations/testing/upgrade-fixtures";
import {BROWSER_PROTOCOL_VERSION} from "nbook/shared/browser-bootstrap";

const packageRoot = resolve(import.meta.dir, "..");
const bundle = join(packageRoot, "dist", "server", "main.js");

type Result = {readonly id: string; readonly ok: boolean; readonly evidence: string};

interface Running {
    readonly url: Promise<string>;
    readonly exit: Promise<number | null>;
    readonly stderr: () => string;
    stop(how: "stdin" | "SIGTERM"): void;
}

function run(env: Record<string, string>): Running {
    const child = Bun.spawn(["bun", bundle, "--stop-stdin"], {env: {...process.env, NBOOK_RPC_PORT: "0", ...env}, stdin: "pipe", stdout: "pipe", stderr: "pipe"});
    const listening = Promise.withResolvers<string>();
    // 预期启动失败的场景不读地址；不让这条拒绝变成未处理的 Promise 拒绝。
    listening.promise.catch(() => undefined);
    let stderr = "";
    void (async () => {
        let stdout = "";
        for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
            stdout += chunk;
            const match = /Listening on (\S+)/u.exec(stdout);
            if (match) listening.resolve(match[1] as string);
        }
        listening.reject(new Error("进程没有开始监听"));
    })();
    const stderrRead = (async () => {
        for await (const chunk of child.stderr.pipeThrough(new TextDecoderStream())) stderr += chunk;
    })();
    return {
        url: listening.promise,
        // 等 stderr 读完再交回退出码：进程退出时管道里可能还有没读到的行（S10 在 CI 上读不到“占用中”那一行，2026-11-20）。
        exit: Promise.all([child.exited, stderrRead]).then(() => child.exitCode),
        stderr: () => stderr,
        stop: (how) => {
            if (how === "SIGTERM") {
                child.kill("SIGTERM");
                return;
            }
            child.stdin.write("stop\n");
            child.stdin.flush();
        },
    };
}

/** S8 用的记录描述：与 `defineRecord({key: "smoke-notes", scope: "user", locality: "shared", ...})` 的描述相同。 */
const SMOKE_RECORD = {
    key: "smoke-notes",
    scope: "user",
    locality: "shared",
    version: 1,
    keyed: false,
    maxBytes: 1024,
    schema: {type: "object", required: ["text"], properties: {text: {type: "string"}}, additionalProperties: false},
};

/**
 * 握手后按顺序调用 `nbook.storage/user` 的方法（前一个有结果才发下一个），返回各次的结果；握手被拒或连接断开时
 * 返回已收到的。调用方身份是插件 `smoke.notes`，路由按握手登记的描述填写客户端身份。
 */
function storageCalls(rpcPort: number, origin: string, calls: ReadonlyArray<{readonly method: string; readonly effect: "read" | "write"; readonly input: Record<string, unknown>}>): Promise<unknown[]> {
    const {promise, resolve} = Promise.withResolvers<unknown[]>();
    const outcomes: unknown[] = [];
    const socket = new WebSocket(`ws://127.0.0.1:${String(rpcPort)}/`, {headers: {Origin: origin}});
    const send = (index: number): void => {
        const call = calls[index]!;
        socket.send(JSON.stringify({
            type: "request",
            id: `call-${String(index)}`,
            target: "server",
            contract: "nbook.storage/user",
            version: 1,
            method: call.method,
            effect: call.effect,
            input: {record: SMOKE_RECORD, resource: "", ...call.input},
            $nbConsumer: {instanceId: "smoke-storage", location: "browser", client: "smoke", plugin: "smoke.notes", entry: "main", generation: 1, via: null},
            $nbChain: [],
        }));
    };
    socket.addEventListener("open", () => {
        socket.send(JSON.stringify({type: "hello", wire: WIRE_PROTOCOL_VERSION, instance: {id: "smoke-storage", kind: "browser", role: "client", project: null, client: "smoke"}, bind: null, boot: null}));
    });
    socket.addEventListener("message", (event) => {
        const frame = JSON.parse(String(event.data)) as {type?: unknown; outcome?: unknown};
        if (frame.type === "welcome") send(0);
        if (frame.type !== "result") return;
        outcomes.push(frame.outcome);
        if (outcomes.length < calls.length) send(outcomes.length);
        else socket.close();
    });
    socket.addEventListener("close", () => resolve(outcomes));
    return promise;
}

/**
 * S9：握手后按顺序调用 `nbook.settings/user`（版本 4）的方法（前一个有结果才发下一个），返回各次的结果；握手失败或连接
 * 断开时返回已收到的。每次调用自己给出调用方插件：声明者的写入用声明它的插件，整份读写只接受 `nbook.settings`。
 */
function settingsCalls(rpcPort: number, origin: string, calls: ReadonlyArray<{readonly plugin: string; readonly method: string; readonly effect: "read" | "write"; readonly input: Record<string, unknown>}>): Promise<unknown[]> {
    const {promise, resolve} = Promise.withResolvers<unknown[]>();
    const outcomes: unknown[] = [];
    const socket = new WebSocket(`ws://127.0.0.1:${String(rpcPort)}/`, {headers: {Origin: origin}});
    const send = (index: number): void => {
        const call = calls[index]!;
        socket.send(JSON.stringify({
            type: "request", id: `settings-${String(index)}`, target: "server", contract: "nbook.settings/user", version: 4, method: call.method, effect: call.effect, input: call.input,
            $nbConsumer: {instanceId: "smoke-settings", location: "browser", client: "smoke", plugin: call.plugin, entry: "browser", generation: 1, via: null},
            $nbChain: [],
        }));
    };
    socket.addEventListener("open", () => {
        socket.send(JSON.stringify({type: "hello", wire: WIRE_PROTOCOL_VERSION, instance: {id: "smoke-settings", kind: "browser", role: "client", project: null, client: "smoke"}, bind: null, boot: null}));
    });
    socket.addEventListener("message", (event) => {
        const frame = JSON.parse(String(event.data)) as {type?: unknown; outcome?: unknown};
        if (frame.type === "welcome") send(0);
        if (frame.type !== "result") return;
        outcomes.push(frame.outcome);
        if (outcomes.length < calls.length) send(outcomes.length);
        else socket.close();
    });
    socket.addEventListener("close", () => resolve(outcomes));
    return promise;
}

/** 以 `origin` 连 RPC 端口并握手（可带绑定请求）：打开后发 hello，返回第一帧；没能打开时返回 null。 */
function handshake(rpcPort: number, origin: string, bind: {readonly project: string} | null = null): Promise<Record<string, unknown> | null> {
    const {promise, resolve} = Promise.withResolvers<Record<string, unknown> | null>();
    const socket = new WebSocket(`ws://127.0.0.1:${String(rpcPort)}/`, {headers: {Origin: origin}});
    socket.addEventListener("open", () => {
        socket.send(JSON.stringify({type: "hello", wire: WIRE_PROTOCOL_VERSION, instance: {id: "smoke-client", kind: "browser", role: "client", project: null, client: "smoke"}, bind, boot: null}));
    });
    socket.addEventListener("message", (event) => {
        resolve(JSON.parse(String(event.data)) as Record<string, unknown>);
        socket.close();
    });
    socket.addEventListener("close", () => resolve(null));
    return promise;
}

/** 状态根下全部文件的内容（相对路径到 base64）：比较两次之间有没有变。 */
async function treeOf(directory: string): Promise<Record<string, string>> {
    const tree: Record<string, string> = {};
    if (!existsSync(directory)) return tree;
    for (const [path, bytes] of await filesUnder(directory)) tree[path] = bytes.toString("base64");
    return tree;
}

/** S11 的升级一段：夹具放成状态根起两次。交回结果与证据。 */
async function upgradeFromFixture(root: string, source: string): Promise<{readonly ok: boolean; readonly evidence: string}> {
    const stateRoot = join(root, `S11-${source}`);
    await cp(join(FIXTURES, source, "user"), join(stateRoot, "user"), {recursive: true});
    const fixture = await filesUnder(join(FIXTURES, source, "user", "bots"));

    const first = run({NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0"});
    const health = (await fetch(`${await first.url}api/runtime/health`)).status;
    first.stop("stdin");
    const firstCode = await first.exit;
    const migrated = await filesUnder(join(stateRoot, "bots"));
    // bot 目录与夹具逐字节相同；只有手加的目录残留改了名。
    const expected = [...fixture].map(([path, bytes]) => [path.replace(`lyra/${RESIDUE}/`, `lyra/${RESIDUE_MOVED}/`), bytes] as const);
    const sameBytes = expected.every(([path, bytes]) => migrated.get(path)?.equals(bytes) === true);
    const ledger = JSON.parse(await readFile(join(stateRoot, "state-migrations.json"), "utf8")) as {migrations?: Array<{id?: unknown; state?: unknown}>};
    const applied = ledger.migrations?.some((entry) => entry.id === "0001-bots-out-of-user" && entry.state === "applied") === true;
    const legacyGone = !existsSync(join(stateRoot, "user", "bots"));
    const afterFirst = {ledger: await readFile(join(stateRoot, "state-migrations.json"), "utf8"), log: await readFile(join(stateRoot, "logs", "state-migrations.log"), "utf8"), bots: await treeOf(join(stateRoot, "bots"))};

    const second = run({NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0"});
    const secondHealth = (await fetch(`${await second.url}api/runtime/health`)).status;
    second.stop("stdin");
    const secondCode = await second.exit;
    const afterSecond = {ledger: await readFile(join(stateRoot, "state-migrations.json"), "utf8"), log: await readFile(join(stateRoot, "logs", "state-migrations.log"), "utf8"), bots: await treeOf(join(stateRoot, "bots"))};
    const unchanged = JSON.stringify(afterFirst) === JSON.stringify(afterSecond);
    return {
        ok: health === 200 && firstCode === 0 && sameBytes && applied && legacyGone && secondHealth === 200 && secondCode === 0 && unchanged,
        evidence: `${source}: health=${String(health)} exit=${String(firstCode)} bytes-same=${String(sameBytes)} files=${String(expected.length)} ledger-applied=${String(applied)} legacy-gone=${String(legacyGone)} second-health=${String(secondHealth)} second-exit=${String(secondCode)} second-unchanged=${String(unchanged)}`,
    };
}

/** S11 的插件登记表升级一段：v1 登记表夹具放成状态根起两次。交回结果与证据。 */
async function upgradeRegistryFromFixture(root: string): Promise<{readonly ok: boolean; readonly evidence: string}> {
    const stateRoot = join(root, "S11-plugin-registry");
    const fixture = join(FIXTURES, "plugin-registry-v1", "plugins");
    await cp(fixture, join(stateRoot, "plugins"), {recursive: true});
    const original = await readFile(join(fixture, "plugins.json"), "utf8");
    const snapshot = async () => ({
        ledger: await readFile(join(stateRoot, "state-migrations.json"), "utf8"),
        log: await readFile(join(stateRoot, "logs", "state-migrations.log"), "utf8"),
        registry: await readFile(join(stateRoot, "plugins", "plugins.json"), "utf8"),
    });

    const first = run({NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0"});
    const health = (await fetch(`${await first.url}api/runtime/health`)).status;
    first.stop("stdin");
    const firstCode = await first.exit;
    const afterFirst = await snapshot();
    const ledger = JSON.parse(afterFirst.ledger) as {migrations?: Array<{id?: unknown; state?: unknown}>};
    const applied = ledger.migrations?.some((entry) => entry.id === "0002-plugin-registry-origin" && entry.state === "applied") === true;
    const registry = JSON.parse(afterFirst.registry) as {schema?: unknown; plugins?: Record<string, {version?: unknown; pendingVersion?: unknown; origin?: {kind?: unknown}; pinned?: unknown}>};
    // 迁移之后同一次启动处理待生效变化：example.pend 切到 1.1.0，卸载中的 example.gone 移除；别的项补全了字段。
    const registryOk = registry.schema === "nbook.plugins/v2"
        && Object.keys(registry.plugins ?? {}).sort().join(",") === "example.hello,example.off,example.pend"
        && registry.plugins?.["example.pend"]?.version === "1.1.0" && registry.plugins["example.pend"].pendingVersion === null
        && Object.values(registry.plugins ?? {}).every((entry) => entry.origin?.kind === "local" && entry.pinned === false);
    const backup = await readFile(join(stateRoot, "migration-backups", "0002-plugin-registry-origin", "plugins.json"), "utf8").catch(() => null);
    const backedUp = backup === original;

    const second = run({NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0"});
    const secondHealth = (await fetch(`${await second.url}api/runtime/health`)).status;
    second.stop("stdin");
    const secondCode = await second.exit;
    const unchanged = JSON.stringify(afterFirst) === JSON.stringify(await snapshot());
    return {
        ok: health === 200 && firstCode === 0 && applied && registryOk && backedUp && secondHealth === 200 && secondCode === 0 && unchanged,
        evidence: `plugin-registry-v1: health=${String(health)} exit=${String(firstCode)} ledger-applied=${String(applied)} registry-v2=${String(registryOk)} backup-same=${String(backedUp)} second-health=${String(secondHealth)} second-exit=${String(secondCode)} second-unchanged=${String(unchanged)}`,
    };
}

async function main(): Promise<number> {
    const build = Bun.spawnSync(["bun", "run", "build:server"], {cwd: packageRoot, stdout: "inherit", stderr: "inherit"});
    if (build.exitCode !== 0 || !existsSync(bundle)) {
        console.error(`后端打包失败（退出码 ${String(build.exitCode)}），smoke 未执行`);
        return 1;
    }
    const root = await createTestTmpRoot("neuro-book-smoke-server", "smoke-server");
    const results: Result[] = [];
    try {
        for (const how of ["stdin", "SIGTERM"] as const) {
            const id = how === "stdin" ? "S1" : "S2";
            const stateRoot = join(root, id);
            const server = run({NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0"});
            const url = await server.url;
            const health = await fetch(`${url}api/runtime/health`);
            server.stop(how);
            const code = await server.exit;
            const logged = existsSync(join(stateRoot, "logs", "server-current.jsonl"));
            results.push({id, ok: health.status === 200 && code === 0 && logged, evidence: `health=${String(health.status)} exit=${String(code)} log=${String(logged)}`});
        }

        const missing = run({NBOOK_STATE_ROOT: "", NBOOK_PORT: "0"});
        const missingCode = await missing.exit;
        results.push({id: "S3", ok: missingCode === 1 && missing.stderr().includes("missing-state-root"), evidence: `exit=${String(missingCode)}`});

        const holder = run({NBOOK_STATE_ROOT: join(root, "S4-holder"), NBOOK_PORT: "0"});
        const port = new URL(await holder.url).port;
        const conflict = run({NBOOK_STATE_ROOT: join(root, "S4"), NBOOK_PORT: port});
        const conflictCode = await conflict.exit;
        holder.stop("stdin");
        const holderCode = await holder.exit;
        results.push({
            id: "S4",
            ok: conflictCode === 1 && conflict.stderr().includes("runtime.startup.failed") && holderCode === 0,
            evidence: `conflict-exit=${String(conflictCode)} holder-exit=${String(holderCode)}`,
        });

        const webRoot = join(root, "S5-web");
        await mkdir(join(webRoot, "assets"), {recursive: true});
        await writeFile(join(webRoot, "index.html"), "<!doctype html><title>smoke-shell</title>");
        const web = run({NBOOK_STATE_ROOT: join(root, "S5"), NBOOK_PORT: "0", NBOOK_WEB_ROOT: webRoot});
        const webUrl = await web.url;
        const shell = await (await fetch(webUrl)).text();
        const fallback = await (await fetch(`${webUrl}some/page`)).text();
        const bootstrap = (await (await fetch(`${webUrl}api/runtime/browser-bootstrap`)).json()) as {protocolVersion?: unknown};
        web.stop("stdin");
        const webCode = await web.exit;
        results.push({
            id: "S5",
            ok: shell.includes("smoke-shell") && fallback === shell && bootstrap.protocolVersion === BROWSER_PROTOCOL_VERSION && webCode === 0,
            evidence: `shell=${String(shell.includes("smoke-shell"))} fallback=${String(fallback === shell)} protocol=${String(bootstrap.protocolVersion)} exit=${String(webCode)}`,
        });

        const rpc = run({NBOOK_STATE_ROOT: join(root, "S6"), NBOOK_PORT: "0"});
        const rpcPageUrl = await rpc.url;
        const announced = (await (await fetch(`${rpcPageUrl}api/runtime/browser-bootstrap`)).json()) as {rpc?: {port?: unknown}};
        const rpcPort = Number(announced.rpc?.port);
        const welcome = await handshake(rpcPort, new URL(rpcPageUrl).origin);
        const foreign = await handshake(rpcPort, "http://evil.example");
        rpc.stop("stdin");
        const rpcCode = await rpc.exit;
        results.push({
            id: "S6",
            ok: welcome?.type === "welcome" && typeof welcome.boot === "string" && foreign === null && rpcCode === 0,
            evidence: `rpc-port=${String(rpcPort)} welcome=${String(welcome?.type)} foreign=${foreign === null ? "refused" : "accepted"} exit=${String(rpcCode)}`,
        });

        const s7State = join(root, "S7");
        const s7Project = join(root, "S7-Book");
        await mkdir(s7Project, {recursive: true});
        const registered = await createProjectRegistry({stateRoot: s7State, cwd: root}).register(s7Project);
        const bound = run({NBOOK_STATE_ROOT: s7State, NBOOK_PORT: "0"});
        const boundUrl = await bound.url;
        const boundPort = Number(((await (await fetch(`${boundUrl}api/runtime/browser-bootstrap`)).json()) as {rpc?: {port?: unknown}}).rpc?.port);
        const binding = (await handshake(boundPort, new URL(boundUrl).origin, {project: "s7-book"}))?.binding as {name?: unknown; generation?: unknown} | undefined;
        const projectLogs = existsSync(join(s7State, "logs", "projects", "s7-book"));
        bound.stop("stdin");
        const boundCode = await bound.exit;
        results.push({
            id: "S7",
            ok: registered.ok && binding?.name === "s7-book" && binding.generation === 1 && projectLogs && boundCode === 0,
            evidence: `registered=${String(registered.ok)} binding=${JSON.stringify(binding ?? null)} project-logs=${String(projectLogs)} exit=${String(boundCode)}`,
        });

        const s8State = join(root, "S8");
        const library = join(s8State, "storage", "user.sqlite");
        const rpcOf = async (server: Running): Promise<{readonly port: number; readonly origin: string}> => {
            const pageUrl = await server.url;
            const port = Number(((await (await fetch(`${pageUrl}api/runtime/browser-bootstrap`)).json()) as {rpc?: {port?: unknown}}).rpc?.port);
            return {port, origin: new URL(pageUrl).origin};
        };
        const writer = run({NBOOK_STATE_ROOT: s8State, NBOOK_PORT: "0"});
        const writerRpc = await rpcOf(writer);
        const written = await storageCalls(writerRpc.port, writerRpc.origin, [
            {method: "open", effect: "read", input: {}},
            {method: "save", effect: "write", input: {value: {text: "smoke"}, expect: null}},
            {method: "read", effect: "read", input: {}},
        ]);
        writer.stop("stdin");
        const writerCode = await writer.exit;
        const stored = existsSync(library);
        const walGone = !existsSync(`${library}-wal`);
        const reader = run({NBOOK_STATE_ROOT: s8State, NBOOK_PORT: "0"});
        const readerRpc = await rpcOf(reader);
        const [reread] = await storageCalls(readerRpc.port, readerRpc.origin, [{method: "read", effect: "read", input: {}}]);
        reader.stop("stdin");
        const readerCode = await reader.exit;
        const readBack = (outcome: unknown): string => {
            const value = (outcome as {ok?: unknown; value?: {status?: unknown; value?: {text?: unknown}}} | undefined)?.value;
            return value?.status === "ok" ? String(value.value?.text) : JSON.stringify(outcome ?? null);
        };
        results.push({
            id: "S8",
            ok: (written[1] as {ok?: unknown} | undefined)?.ok === true && readBack(written[2]) === "smoke" && stored && walGone && readBack(reread) === "smoke" && writerCode === 0 && readerCode === 0,
            evidence: `save=${JSON.stringify(written[1] ?? null)} read=${readBack(written[2])} library=${String(stored)} wal-gone=${String(walGone)} after-restart=${readBack(reread)} exit=${String(writerCode)}/${String(readerCode)}`,
        });

        const s9State = join(root, "S9");
        const settingsFile = join(s9State, "settings.json");
        await mkdir(s9State, {recursive: true});
        const original = "// 我的设置\n{\n    // 主题\n    \"nbook.workbench/theme\": \"nbook\",\n    \"other.plugin/kept\": 1\n}\n";
        await writeFile(settingsFile, original);
        const editor = run({NBOOK_STATE_ROOT: s9State, NBOOK_PORT: "0"});
        const editorRpc = await rpcOf(editor);
        const [setOutcome, readOutcome, staleOutcome] = await settingsCalls(editorRpc.port, editorRpc.origin, [
            {plugin: "nbook.workbench", method: "set", effect: "write", input: {key: "nbook.workbench/theme", value: "macos"}},
            {plugin: "nbook.settings", method: "readText", effect: "read", input: {}},
            {plugin: "nbook.settings", method: "writeText", effect: "write", input: {text: "{}", revision: "stale"}},
        ]);
        const edited = await readFile(settingsFile, "utf8");
        editor.stop("stdin");
        const editorCode = await editor.exit;
        await writeFile(settingsFile, "{\"nbook.workbench/theme\": ");
        const broken = run({NBOOK_STATE_ROOT: s9State, NBOOK_PORT: "0"});
        const brokenHealth = (await fetch(`${await broken.url}api/runtime/health`)).status;
        broken.stop("stdin");
        const brokenCode = await broken.exit;
        const logDir = join(s9State, "logs");
        const logs = (await Promise.all((await readdir(logDir)).filter((name) => name.endsWith(".jsonl")).map((name) => readFile(join(logDir, name), "utf8")))).join("\n");
        const keptComments = edited === original.replace("\"nbook\"", "\"macos\"");
        const readText = (readOutcome as {ok?: unknown; value?: {text?: unknown}} | undefined)?.value?.text;
        const staleCode = (staleOutcome as {ok?: unknown; detail?: {code?: unknown}} | undefined)?.detail?.code;
        results.push({
            id: "S9",
            ok: (setOutcome as {ok?: unknown} | undefined)?.ok === true && keptComments && readText === edited && staleCode === "conflict" && editorCode === 0 && brokenHealth === 200 && brokenCode === 0 && logs.includes("settings.layer.invalid"),
            evidence: `set=${JSON.stringify((setOutcome as {ok?: unknown} | undefined)?.ok ?? null)} comments-kept=${String(keptComments)} read-text=${String(readText === edited)} stale-write=${String(staleCode)} broken-health=${String(brokenHealth)} invalid-logged=${String(logs.includes("settings.layer.invalid"))} exit=${String(editorCode)}/${String(brokenCode)}`,
        });

        const s10State = join(root, "S10");
        const first = run({NBOOK_STATE_ROOT: s10State, NBOOK_PORT: "0"});
        const firstUrl = await first.url;
        // “Listening on” 只说明端口已监听，认领要到可用之后才公布地址；health 在可用之后才应答，等到它再起第二个。
        const firstHealth = (await fetch(`${firstUrl}api/runtime/health`)).status;
        const second = run({NBOOK_STATE_ROOT: s10State, NBOOK_PORT: "0"});
        const secondCode = await second.exit;
        const busy = second.stderr().split("\n").find((line) => line.includes("runtime.state-root.busy")) ?? "";
        const stillHealthy = (await fetch(`${firstUrl}api/runtime/health`)).status;
        first.stop("stdin");
        const firstCode = await first.exit;
        results.push({
            id: "S10",
            ok: secondCode === 1 && busy.includes(firstUrl) && firstHealth === 200 && stillHealthy === 200 && firstCode === 0,
            // 占用提示没带地址时（认领探测 3 秒内没得到应答会写“没有应答”那一条、不带地址），要看第二个实例到底写了什么。
            evidence: `second-exit=${String(secondCode)} busy-has-url=${String(busy.includes(firstUrl))} first-health=${String(firstHealth)}/${String(stillHealthy)} first-exit=${String(firstCode)}${busy.includes(firstUrl) ? "" : ` first-url=${firstUrl} second-stderr=${JSON.stringify(second.stderr().slice(-800))}`}`,
        });

        const upgrades = [];
        for (const source of FIXTURE_SOURCES) upgrades.push(await upgradeFromFixture(root, source));
        upgrades.push(await upgradeRegistryFromFixture(root));

        // 迁移失败：user/bots 与非空的 bots 并存。以 78 退出、认领已放下（问认领得到“没有实例”）、两处原样。
        const s11Both = join(root, "S11-both");
        await mkdir(join(s11Both, "user", "bots", "old"), {recursive: true});
        await mkdir(join(s11Both, "bots", "new"), {recursive: true});
        await writeFile(join(s11Both, "user", "bots", "old", "persona.md"), "旧位置的人设");
        await writeFile(join(s11Both, "bots", "new", "persona.md"), "新位置的人设");
        const bothBefore = JSON.stringify([await treeOf(join(s11Both, "user")), await treeOf(join(s11Both, "bots"))]);
        const failing = run({NBOOK_STATE_ROOT: s11Both, NBOOK_PORT: "0"});
        const failingCode = await failing.exit;
        const failedLine = failing.stderr().split("\n").find((line) => line.includes("runtime.state-migration.failed")) ?? "";
        const claimGone = (await queryNeuroBook(s11Both)).state === "none";
        const bothAfter = JSON.stringify([await treeOf(join(s11Both, "user")), await treeOf(join(s11Both, "bots"))]);

        // 装回旧版本：账本里有本版本清单里没有的迁移。以 79 退出、账本原样。
        const s11Newer = join(root, "S11-newer");
        await mkdir(s11Newer, {recursive: true});
        const futureLedger = JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "9999-from-the-future", state: "applied", version: "99.0.0", at: "2099-01-01T00:00:00.000Z"}]});
        await writeFile(join(s11Newer, "state-migrations.json"), futureLedger);
        const newer = run({NBOOK_STATE_ROOT: s11Newer, NBOOK_PORT: "0"});
        const newerCode = await newer.exit;
        const newerLine = newer.stderr().split("\n").find((line) => line.includes("runtime.state-migration.newer")) ?? "";
        const ledgerKept = (await readFile(join(s11Newer, "state-migrations.json"), "utf8")) === futureLedger;

        results.push({
            id: "S11",
            ok: upgrades.every((upgrade) => upgrade.ok)
                && failingCode === 78 && failedLine.includes("both-present") && claimGone && bothBefore === bothAfter
                && newerCode === 79 && newerLine.includes("9999-from-the-future") && ledgerKept,
            evidence: `${upgrades.map((upgrade) => upgrade.evidence).join(" | ")} | both: exit=${String(failingCode)} failed-line=${String(failedLine.includes("both-present"))} claim-released=${String(claimGone)} untouched=${String(bothBefore === bothAfter)} | newer: exit=${String(newerCode)} newer-line=${String(newerLine.includes("9999-from-the-future"))} ledger-kept=${String(ledgerKept)}`,
        });
    } finally {
        await rm(root, {recursive: true, force: true});
    }
    console.log(JSON.stringify({schema: "nbook.smoke/server/v1", results}, null, 2));
    const expected = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11"];
    const complete = expected.every((id) => results.some((result) => result.id === id));
    return complete && results.every((result) => result.ok) ? 0 : 1;
}

process.exit(await main());
