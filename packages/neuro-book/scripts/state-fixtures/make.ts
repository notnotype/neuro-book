/**
 * 生成状态迁移的“上一版夹具”（docs/specs/runtime/state-migrations.md 验收 1；计划见 w00043 t27“发版冒烟与上一版夹具”）：
 * 取一个检出（版本标签或提交），在临时 worktree 里起真实服务端，等缺省 bot 建好、停下，把状态根按**文件白名单**
 * 复制进 `src/server/state-migrations/fixtures/<名字>/`。迁移测试从这些真实字节起步，抓得到手造数据想不到的形状。
 *
 *   prox bun scripts/state-fixtures/make.ts --ref v0.19.2 --name v0.19.2
 *   prox bun scripts/state-fixtures/make.ts --ref <提交> --name pre-t27-master --remove-bot --note "<README 里的说明>"
 *
 * `--remove-bot`：服务端起来后再新建一个 bot 并删掉它，得到墓碑 `.removed-<id>/` 与删除标记 `.removed.json`
 * （发布版 v0.19.2 没有删除功能，只有 t30 之后的提交才有）。装依赖要联网，命令前加 `prox`。
 *
 * 白名单只收 `user/bots/**` 下的普通文件。状态根里别的东西一律不收：`agent/identity.key`（节点私钥）、`agent/credentials.db`
 * （凭据库）、`agent/requests/`、`logs/`、`storage/user.sqlite`（bot 记录不放进夹具：缺省 bot 目录在、记录不在时由创建凭据
 * `.created.json` 补记录，`src/plugins/bots/backend/create.ts` 顶部；夹具测试证实这一点）。复制完再核对一次：路径都在白名单里、
 * 内容里没有 `sk-`、`identity`、`credentials`，不满足就不写盘。
 *
 * 夹具必须含旧版独有的数据，迁移后核对它们原样在新位置，不能靠新版现场产生的东西通过：服务端停下之后，脚本往缺省 bot
 * 目录写一份带唯一标记的 `persona.md` 改动与 `memory/` 下的记忆文件，另造 `avatar-user.png/` 目录残留（里面放一个文件，
 * Git 不记录空目录）。这几处是手加的，生成的 README 逐文件标明哪些是真跑产出、哪些是手加。
 *
 * 目标目录已存在时拒绝写入：要重新生成，先自己挪走旧的。
 */

import {randomUUID} from "node:crypto";
import {existsSync} from "node:fs";
import {copyFile, lstat, mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {dirname, join, relative, resolve, sep} from "node:path";
import {parseArgs} from "node:util";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {WIRE_PROTOCOL_VERSION} from "@notnotype/nb-runtime/remote";

const packageRoot = resolve(import.meta.dir, "..", "..");
const fixturesRoot = join(packageRoot, "src", "server", "state-migrations", "fixtures");
const GIT = "/usr/bin/git";

/** 缺省 bot 的 id 与缺省预设：夹具来源的两个版本都是这两个值（`git show <版本>:packages/neuro-book/src/plugins/bots/shared/contracts.ts`）。 */
const DEFAULT_BOT = "lyra";
const DEFAULT_PRESET = "nbook.bots.lyra";
/** 夹具里不许出现的内容：密钥前缀与两个身份文件的名字。 */
const FORBIDDEN = ["sk-", "identity", "credentials"] as const;

class UsageError extends Error {}

type Options = {readonly ref: string; readonly name: string; readonly removeBot: boolean; readonly note: string; readonly keep: boolean};

function parseOptions(argv: readonly string[]): Options {
    let values: Record<string, string | boolean | undefined>;
    try {
        ({values} = parseArgs({args: [...argv], options: {ref: {type: "string"}, name: {type: "string"}, "remove-bot": {type: "boolean"}, note: {type: "string"}, keep: {type: "boolean"}}}));
    } catch (error) {
        throw new UsageError((error as Error).message);
    }
    if (typeof values.ref !== "string" || typeof values.name !== "string") throw new UsageError("用法：bun scripts/state-fixtures/make.ts --ref <标签或提交> --name <夹具目录名> [--remove-bot] [--note <说明>] [--keep]");
    if (!/^[A-Za-z0-9._-]+$/u.test(values.name)) throw new UsageError(`夹具目录名只许字母、数字、点、下划线和短横线：${values.name}`);
    return {ref: values.ref, name: values.name, removeBot: values["remove-bot"] === true, note: typeof values.note === "string" ? values.note : "", keep: values.keep === true};
}

const step = (line: string): void => console.log(line);

async function exec(command: readonly string[], cwd: string): Promise<string> {
    const child = Bun.spawn([...command], {cwd, stdout: "pipe", stderr: "pipe"});
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`${command.join(" ")}（${cwd}）退出码 ${String(code)}：${stderr.trim() || stdout.trim()}`);
    return stdout.trim();
}

/** 起服务端、装依赖都吃内存与 CPU：先把负载写出来，开发者看得到为什么慢。 */
async function reportLoad(): Promise<void> {
    const load = existsSync("/proc/loadavg") ? (await readFile("/proc/loadavg", "utf8")).trim() : "（没有 /proc/loadavg）";
    step(`负载：${load}`);
}

interface RunningServer {
    readonly url: string;
    readonly stderr: () => string;
    stop(): Promise<number | null>;
    kill(): void;
}

/** 在检出里起真实服务端（源码入口，不打包）：端口都取空闲的，认领与日志落在 `stateRoot`。交回监听地址。 */
async function startServer(checkoutPackage: string, stateRoot: string): Promise<RunningServer> {
    const child = Bun.spawn(["bun", "src/server/main.ts", "--stop-stdin"], {
        cwd: checkoutPackage,
        env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0"},
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
    });
    const listening = Promise.withResolvers<string>();
    listening.promise.catch(() => undefined);
    let stderr = "";
    void (async () => {
        let stdout = "";
        for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
            stdout += chunk;
            const match = /Listening on (\S+)/u.exec(stdout);
            if (match) listening.resolve(match[1] as string);
        }
        listening.reject(new Error(`服务端没有开始监听。标准错误：${stderr.slice(-1500)}`));
    })();
    const stderrRead = (async () => {
        for await (const chunk of child.stderr.pipeThrough(new TextDecoderStream())) stderr += chunk;
    })();
    const timeout = setTimeout(() => listening.reject(new Error(`服务端 180 秒内没有开始监听。标准错误：${stderr.slice(-1500)}`)), 180_000);
    try {
        const url = await listening.promise;
        return {
            url,
            stderr: () => stderr,
            stop: async () => {
                child.stdin.write("stop\n");
                child.stdin.flush();
                await Promise.all([child.exited, stderrRead]);
                return child.exitCode;
            },
            kill: () => child.kill("SIGKILL"),
        };
    } catch (error) {
        child.kill("SIGKILL");
        throw error;
    } finally {
        clearTimeout(timeout);
    }
}

type Outcome = {readonly ok?: boolean; readonly value?: unknown; readonly code?: string};

/**
 * 检出里 `nbook.bots/bots` 的合同版本：调用要带它（版本不符得 `version-changed`）。v0.19.2 是 5（没有新建与删除），之后的提交是 6；
 * 从检出的源码读，不在这里写死。
 */
async function botsContractVersion(checkoutPackage: string): Promise<number> {
    const text = await readFile(join(checkoutPackage, "src", "plugins", "bots", "shared", "contracts.ts"), "utf8");
    const match = /id: "nbook\.bots\/bots",\s*version: (\d+),/u.exec(text);
    if (match === null) throw new Error("读不出检出里 nbook.bots/bots 的合同版本");
    return Number(match[1]);
}

/** 握手后按顺序调 `nbook.bots/bots`（合同版本 `version`）的方法，返回各次的结果；握手被拒或连接提前断开时少于调用数。 */
function botsCalls(version: number, rpcPort: number, origin: string, calls: ReadonlyArray<{readonly method: string; readonly effect: "read" | "write"; readonly input: Record<string, unknown>}>): Promise<Outcome[]> {
    const {promise, resolve: done} = Promise.withResolvers<Outcome[]>();
    const outcomes: Outcome[] = [];
    const socket = new WebSocket(`ws://127.0.0.1:${String(rpcPort)}/`, {headers: {Origin: origin}});
    const send = (index: number): void => {
        const call = calls[index]!;
        socket.send(JSON.stringify({
            type: "request", id: `bots-${String(index)}`, target: "server", contract: "nbook.bots/bots", version, method: call.method, effect: call.effect, input: call.input,
            $nbConsumer: {instanceId: "state-fixture", location: "browser", client: "state-fixture", plugin: "nbook.bots", entry: "browser", generation: 1, via: null},
            $nbChain: [],
        }));
    };
    socket.addEventListener("open", () => {
        socket.send(JSON.stringify({type: "hello", wire: WIRE_PROTOCOL_VERSION, instance: {id: "state-fixture", kind: "browser", role: "client", project: null, client: "state-fixture"}, bind: null, boot: null}));
    });
    socket.addEventListener("message", (event) => {
        const frame = JSON.parse(String(event.data)) as {type?: unknown; outcome?: Outcome};
        if (frame.type === "welcome") send(0);
        if (frame.type !== "result") return;
        outcomes.push(frame.outcome ?? {});
        if (outcomes.length < calls.length) send(outcomes.length);
        else socket.close();
    });
    socket.addEventListener("close", () => done(outcomes));
    return promise;
}

async function rpcOf(url: string): Promise<{readonly port: number; readonly origin: string}> {
    const announced = (await (await fetch(`${url}api/runtime/browser-bootstrap`)).json()) as {rpc?: {port?: unknown}};
    return {port: Number(announced.rpc?.port), origin: new URL(url).origin};
}

const botIds = (outcome: Outcome | undefined): string[] => (Array.isArray(outcome?.value) ? (outcome.value as Array<{id?: unknown}>).map((bot) => String(bot.id)) : []);

/** 等缺省 bot 出现在 `list` 里（首次启动由预设建出，在后台做）；超时抛错。 */
async function waitForDefaultBot(url: string, version: number): Promise<void> {
    const {port, origin} = await rpcOf(url);
    const deadline = Date.now() + 120_000;
    for (;;) {
        const [listed] = await botsCalls(version, port, origin, [{method: "list", effect: "read", input: {}}]);
        if (botIds(listed).includes(DEFAULT_BOT)) return;
        if (Date.now() > deadline) throw new Error(`120 秒内 ${DEFAULT_BOT} 没有出现在 bot 列表里：${JSON.stringify(listed ?? null)}`);
        await Bun.sleep(500);
    }
}

/** 新建一个 bot 再删掉它，交回它的 id；删除留下墓碑与删除标记。 */
async function createAndRemoveBot(url: string, version: number): Promise<string> {
    const {port, origin} = await rpcOf(url);
    const [created] = await botsCalls(version, port, origin, [{method: "create", effect: "write", input: {preset: DEFAULT_PRESET, name: "待删除的 bot"}}]);
    const botId = (created?.value as {botId?: unknown} | undefined)?.botId;
    if (created?.ok !== true || typeof botId !== "string") throw new Error(`新建 bot 失败：${JSON.stringify(created ?? null)}`);
    const [removed] = await botsCalls(version, port, origin, [{method: "remove", effect: "write", input: {botId}}]);
    if (removed?.ok !== true) throw new Error(`删除 bot 失败：${JSON.stringify(removed ?? null)}`);
    return botId;
}

/** 手加的内容的路径（相对 `user/bots`）与说明：README 逐条标明。 */
type Handmade = {readonly path: string; readonly why: string};

/** 服务端停下之后往缺省 bot 目录写旧版独有的数据。 */
async function addLegacyOnlyData(botsDir: string, marker: string): Promise<Handmade[]> {
    const bot = join(botsDir, DEFAULT_BOT);
    const added: Handmade[] = [];
    const put = async (relativePath: string, content: string, why: string): Promise<void> => {
        const path = join(bot, relativePath);
        await mkdir(dirname(path), {recursive: true});
        await writeFile(path, content);
        added.push({path: `${DEFAULT_BOT}/${relativePath}`, why});
    };
    const persona = await readFile(join(bot, "persona.md"), "utf8");
    await put("persona.md", `${persona.trimEnd()}\n\n旧版人设改动：唯一标记 legacy-persona-${marker}\n`, "覆盖真跑产出的 persona.md：在末尾追加一段带唯一标记的改动（用户改过人设）");
    await put("memory/legacy-note.md", `旧版记忆：唯一标记 legacy-memory-${marker}\n`, "新增：旧版写下的记忆文件");
    await put("avatar-user.png/leftover.txt", `目录残留里的文件：唯一标记 legacy-residue-${marker}\n`, "新增：名为 avatar-user.png 的目录残留（头像位置上的目录；里面放一个文件，Git 不记录空目录）");
    return added;
}

/** 白名单复制：只收 `user/bots` 下的普通文件（目录随文件建出）；遇到链接或别的类型就报错。交回相对 `user/bots` 的文件清单（排序，用 `/`）。 */
async function listFiles(directory: string, base: string = directory): Promise<string[]> {
    const files: string[] = [];
    for (const entry of (await readdir(directory)).sort()) {
        const path = join(directory, entry);
        const stats = await lstat(path);
        if (stats.isDirectory()) files.push(...(await listFiles(path, base)));
        else if (stats.isFile()) files.push(relative(base, path).split(sep).join("/"));
        else throw new Error(`${path} 既不是目录也不是普通文件，夹具不收`);
    }
    return files;
}

/** 提交前的核对：路径在白名单内（相对 `user/bots`，不含 `..`）、内容不含禁用字串。 */
async function auditFixture(files: readonly string[], source: string): Promise<void> {
    for (const file of files) {
        if (file.split("/").includes("..") || file.startsWith("/")) throw new Error(`夹具里有白名单之外的路径：${file}`);
        const bytes = Buffer.from(await readFile(join(source, file)));
        const text = bytes.toString("latin1");
        for (const word of FORBIDDEN) {
            if (text.includes(word) || file.includes(word)) throw new Error(`夹具文件 ${file} 含有 ${word}：不收，先查来源`);
        }
    }
}

function readme(options: Options, commit: string, command: string, files: readonly string[], handmade: readonly Handmade[], tombstone: string | null): string {
    const handmadePaths = new Map(handmade.map((item) => [item.path, item.why]));
    const lines = [
        `# 状态迁移夹具：${options.name}`,
        "",
        "由 `scripts/state-fixtures/make.ts` 生成，是迁移测试（`../../upgrade-fixtures.test.ts`、`src/plugins/bots/bots.test.ts`）与发布冒烟的输入；不要手工改，要重新生成。",
        "",
        "## 来源",
        "",
        `- 检出：\`${options.ref}\`，提交 \`${commit}\`。`,
        ...(options.note === "" ? [] : [`- ${options.note}`]),
        `- 生成命令（在 \`packages/neuro-book\` 下）：\`${command}\``,
        "- 做法：在临时 worktree 里装依赖、起真实服务端（源码入口，空状态根），等缺省 bot 建好，停下；",
        ...(tombstone === null ? [] : [`  服务端运行期间新建一个 bot 并经 \`nbook.bots/bots\` 的 \`remove\` 删掉它（墓碑 \`.removed-${tombstone}/\`）；`]),
        "  停下之后加上下面“手加”的几处，再按文件白名单复制：只收 `user/bots/` 下的普通文件。",
        "- 不收：`agent/identity.key`、`agent/credentials.db`、`agent/requests/`、`logs/`、`storage/user.sqlite`。不放 SQLite：缺省 bot 目录在、记录不在时，由 `.created.json` 补记录。",
        "- 空目录不进 Git，所以夹具里没有空目录（例如没写过记忆的 bot 的空 `memory/`）；比较时只看文件。",
        "",
        "## 文件",
        "",
        "路径相对夹具根；“真跑”是旧版服务端写下的字节，“手加”是生成脚本在服务端停下后写的（旧版独有的数据，迁移后要在新位置逐字节相同）。",
        "",
        ...files.map((file) => `- \`${file}\`：${handmadePaths.has(file.replace(/^user\/bots\//u, "")) ? `手加。${handmadePaths.get(file.replace(/^user\/bots\//u, ""))}` : "真跑"}`),
        "",
    ];
    return lines.join("\n");
}

async function make(options: Options): Promise<void> {
    const target = join(fixturesRoot, options.name);
    if (existsSync(target)) throw new UsageError(`${target} 已存在：要重新生成，先自己挪走旧的`);
    await reportLoad();
    const work = await createTestTmpRoot("nbook-state-fixture", "state-fixture-make");
    const checkout = join(work, "checkout");
    let added = false;
    let server: RunningServer | null = null;
    try {
        const repo = await exec([GIT, "rev-parse", "--show-toplevel"], packageRoot);
        const commit = await exec([GIT, "rev-parse", `${options.ref}^{commit}`], repo);
        await exec([GIT, "worktree", "add", "--detach", checkout, commit], repo);
        added = true;
        step(`检出 ${options.ref}（${commit}）到 ${checkout}`);
        await reportLoad();
        await exec(["bun", "install", "--frozen-lockfile"], checkout);
        step("依赖装好");

        const stateRoot = join(work, "state");
        await reportLoad();
        server = await startServer(join(checkout, "packages", "neuro-book"), stateRoot);
        step(`服务端在 ${server.url}`);
        const contractVersion = await botsContractVersion(join(checkout, "packages", "neuro-book"));
        await waitForDefaultBot(server.url, contractVersion);
        step(`缺省 bot ${DEFAULT_BOT} 已建好`);
        const tombstone = options.removeBot ? await createAndRemoveBot(server.url, contractVersion) : null;
        if (tombstone !== null) step(`新建并删除了 ${tombstone}`);
        const exitCode = await server.stop();
        server = null;
        if (exitCode !== 0) throw new Error(`服务端停止时退出码是 ${String(exitCode)}，不是 0`);

        const botsDir = join(stateRoot, "user", "bots");
        if (!existsSync(join(botsDir, DEFAULT_BOT, ".created.json"))) throw new Error(`${botsDir} 下没有 ${DEFAULT_BOT}/.created.json：这个版本首次启动没建出缺省 bot？`);
        if (tombstone !== null && !existsSync(join(botsDir, `.removed-${tombstone}`))) throw new Error(`${botsDir} 下没有墓碑 .removed-${tombstone}`);
        const handmade = await addLegacyOnlyData(botsDir, randomUUID());
        const files = await listFiles(botsDir);
        await auditFixture(files, botsDir);

        const destination = join(target, "user", "bots");
        for (const file of files) {
            await mkdir(dirname(join(destination, file)), {recursive: true});
            await copyFile(join(botsDir, file), join(destination, file));
        }
        const command = `prox bun scripts/state-fixtures/make.ts --ref ${options.ref} --name ${options.name}${options.removeBot ? " --remove-bot" : ""}${options.note === "" ? "" : ` --note ${JSON.stringify(options.note)}`}`;
        await writeFile(join(target, "README.md"), readme(options, commit, command, files.map((file) => `user/bots/${file}`), handmade, tombstone));
        step(`写入 ${target}（${String(files.length)} 个文件）`);
    } finally {
        server?.kill();
        if (!options.keep) {
            if (added) await exec([GIT, "worktree", "remove", "--force", checkout], packageRoot).catch((error: unknown) => console.error(`移除临时 worktree 失败：${error instanceof Error ? error.message : String(error)}`));
            await rm(work, {recursive: true, force: true});
        } else {
            step(`--keep：保留 ${work}（里面的 checkout 是 worktree，用完 git worktree remove --force）`);
        }
    }
}

try {
    await make(parseOptions(Bun.argv.slice(2)));
} catch (error) {
    console.error(error instanceof UsageError ? `用法错误：${error.message}` : error);
    process.exitCode = error instanceof UsageError ? 2 : 1;
}
