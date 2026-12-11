/**
 * 假插件市场（docs/specs/runtime/plugin-marketplace.md 的“Smoke”）：本机的一个 HTTP 服务，按路径出索引与插件包。
 *
 * 接入方式：
 * - 官方市场：被测进程带 `officialEnv()` 交回的两个环境变量（索引地址与这个假市场的测试公钥），再带
 *   `NBOOK_PLUGIN_SOURCES_TEST=1`（与假 GitHub 同一个放行开关，`PLUGIN_SOURCES_TEST_ENV`），官方市场就视为已上线，地址按用户
 *   自己输入的对待。官方索引要验签：`/official.json.sig` 按请求时的 `/official.json` 现签。
 * - 第三方市场与插件包：索引与包的地址在真实世界里必须是 https，所以用例写 `https://market2.example/…`、`https://pkg.example/…` 这样的
 *   地址，用户层 `settings.json` 的镜像表（`nbook.plugins/mirrors`，`writeMarketSettings`）把这几个主机指到本服务。
 *
 * 这里不用 `Bun.serve`：Playwright 在 Node 里跑，e2e 里的假服务都是 `node:http`（同 `fake-github.ts`）。
 * 包是真实的 zip（`fflate`），索引的版本项带真实的 sha256 与大小；包里只有清单，需要“重启后有没有加载”这类可观察结果时，
 * 多放一个服务端入口，激活一次就往 `marker` 文件追加一行。
 */

import {createHash} from "node:crypto";
import {mkdir, writeFile} from "node:fs/promises";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {join} from "node:path";

import {generateSigningKey, MARKETPLACE_SIGNATURE, signIndex} from "@notnotype/nb-plugin-format/signature";
import {zipSync} from "fflate";

import {PLUGIN_SOURCES_TEST_ENV} from "./fake-github";

export {PLUGIN_SOURCES_TEST_ENV};

/** 官方市场地址与测试公钥的环境变量（`src/plugin-platform-profile.ts` 的 `officialMarket`；e2e 在 Node 里跑，不引应用源码）。 */
const OFFICIAL_MARKET_URL_ENV = "NBOOK_OFFICIAL_MARKET_URL";
const OFFICIAL_MARKET_KEYS_ENV = "NBOOK_OFFICIAL_MARKET_KEYS";
const OFFICIAL_INDEX_PATH = "/official.json";

/** 索引的模式标记（`marketSchema`）。 */
const MARKET_SCHEMA = "nbook.marketplace/v1";

/** 镜像表指到本服务的主机：包的下载地址、第二个市场、一个“取不到”的市场，以及官方站的真实地址（证明上线前不发请求）。 */
const MIRRORED_HOSTS = ["pkg.example", "market2.example", "market-down.example", "market.neurobook.net"] as const;

export interface FakeMarket {
    /** 假服务的根地址，不带结尾的斜杠，例如 `http://127.0.0.1:41234`。 */
    readonly origin: string;
    /** 收到的请求，`<方法> <路径>`（不含查询），按先后。 */
    readonly requests: ReadonlyArray<string>;
    /** 放（或换）一份文档：对象按 JSON 写出，字节原样（插件包）。 */
    put(path: string, body: unknown): void;
    /** 把这个假市场当官方市场接入的环境变量。 */
    officialEnv(): Record<string, string>;
    /** 之后的签名换一把被测进程不认识的钥（模拟别人换掉了索引）。 */
    signWithUnknownKey(): void;
    stop(): Promise<void>;
}

/** 在回环地址上起假市场，端口由系统分配。 */
export async function startFakeMarket(): Promise<FakeMarket> {
    const documents = new Map<string, unknown>();
    const requests: string[] = [];
    const trusted = generateSigningKey();
    let signingKey = trusted.privateKeyPem;
    const bytesOf = (body: unknown): Uint8Array => (body instanceof Uint8Array ? body : new TextEncoder().encode(JSON.stringify(body)));
    const documentAt = (path: string): unknown => {
        const index = documents.get(OFFICIAL_INDEX_PATH);
        if (path === `${OFFICIAL_INDEX_PATH}.sig` && index !== undefined) return signIndex(MARKETPLACE_SIGNATURE, {indexBytes: bytesOf(index), privateKeyPem: signingKey, generatedAtMs: Date.now()});
        return documents.get(path);
    };
    const server = createServer((request, response) => {
        const path = new URL(request.url ?? "/", "http://fake.invalid").pathname;
        requests.push(`${request.method ?? "GET"} ${path}`);
        const body = documentAt(path);
        if (body === undefined || request.method !== "GET") {
            response.writeHead(404, {"content-type": "text/plain; charset=utf-8"});
            return void response.end("Not Found");
        }
        response.writeHead(200, {"content-type": body instanceof Uint8Array ? "application/octet-stream" : "application/json; charset=utf-8"});
        response.end(bytesOf(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    return {
        origin,
        requests,
        put(path, body) {
            documents.set(path, body);
        },
        officialEnv: () => ({[OFFICIAL_MARKET_URL_ENV]: `${origin}${OFFICIAL_INDEX_PATH}`, [OFFICIAL_MARKET_KEYS_ENV]: JSON.stringify([{generation: 1, publicKey: trusted.publicKey.text}])}),
        signWithUnknownKey: () => {
            signingKey = generateSigningKey().privateKeyPem;
        },
        async stop() {
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
}

/** 在用户层 `settings.json` 写镜像表：把 `MIRRORED_HOSTS` 指到假市场；网络出口直连，不走本机的代理环境。 */
export async function writeMarketSettings(stateRoot: string, market: FakeMarket): Promise<void> {
    await mkdir(stateRoot, {recursive: true});
    const mirrors = MIRRORED_HOSTS.map((host) => ({from: `https://${host}/`, to: `${market.origin}/`}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.network/proxyMode": "direct", "nbook.plugins/mirrors": mirrors}));
}

export interface MarketVersionSpec {
    /** `publisher.name`。 */
    readonly id: string;
    readonly version: string;
    readonly displayName?: string;
    readonly description?: string;
    /** `engines.neurobook`，缺省 `>=0.1.0`（装得上）。 */
    readonly engines?: string;
    /** 给了就在包里放一个服务端入口：每次激活往这个文件追加一行 `loaded`。 */
    readonly marker?: string;
}

/** 一个真实的插件包（zip）：清单，加上需要时的服务端入口。 */
function pluginPackage(spec: MarketVersionSpec): Uint8Array {
    const [publisher, name] = spec.id.split(".") as [string, string];
    const manifest = {
        publisher,
        name,
        version: spec.version,
        ...(spec.displayName === undefined ? {} : {displayName: spec.displayName}),
        engines: {neurobook: spec.engines ?? ">=0.1.0"},
        ...(spec.marker === undefined ? {} : {entries: {server: {location: "server", main: "server.js", activationEvents: ["onStartup"]}}}),
    };
    const files: Record<string, Uint8Array> = {"package.json": new TextEncoder().encode(JSON.stringify(manifest))};
    if (spec.marker !== undefined) {
        files["server.js"] = new TextEncoder().encode(`import {appendFileSync} from "node:fs";\nexport async function activate() {\n    appendFileSync(${JSON.stringify(spec.marker)}, "loaded\\n");\n}\n`);
    }
    return zipSync(files);
}

/**
 * 把一个版本的包放进假市场（`/<directory>/<id>-<版本>.zip`），交回写进索引的版本项：下载地址是 `https://pkg.example/…`，
 * 经镜像表回到假市场；`sha256` 与 `size` 取自真实的包。
 */
export function publishVersion(market: FakeMarket, directory: string, spec: MarketVersionSpec): Record<string, unknown> {
    const bytes = pluginPackage(spec);
    const path = `/${directory}/${spec.id}-${spec.version}.zip`;
    market.put(path, bytes);
    return {
        id: spec.id,
        version: spec.version,
        engines: {neurobook: spec.engines ?? ">=0.1.0"},
        ...(spec.displayName === undefined ? {} : {displayName: spec.displayName}),
        ...(spec.description === undefined ? {} : {description: spec.description}),
        contributes: {serverCode: spec.marker !== undefined, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        url: `https://pkg.example${path}`,
    };
}

export interface MarketPluginSpec {
    readonly id: string;
    readonly displayName?: string;
    readonly description?: string;
    readonly versions: ReadonlyArray<Record<string, unknown>>;
}

export interface MarketBanSpec {
    readonly id: string;
    /** semver 范围，`"*"` 是全部。 */
    readonly versions: string;
    readonly reason: string;
}

/** 一份索引。`name` 是市场自报的名字（第三方市场的本地 key 取自它）。 */
export function marketIndex(name: string, plugins: ReadonlyArray<MarketPluginSpec>, options: {readonly displayName?: string; readonly blocked?: ReadonlyArray<MarketBanSpec>} = {}): Record<string, unknown> {
    return {
        schema: MARKET_SCHEMA,
        name,
        ...(options.displayName === undefined ? {} : {displayName: options.displayName}),
        plugins,
        ...(options.blocked === undefined ? {} : {blocked: options.blocked.map((ban) => ({...ban, at: "2026-12-08"}))}),
    };
}
