/**
 * 遥测测试用的写入口：官方站统计模块的真实写入口（`createTelemetryModule` 的 `ingest` 子应用，挂在 `TELEMETRY_INGEST_PREFIX` 下），
 * 库是 `dir` 下的真实 SQLite 文件，按模块包公开的 `telemetryMigrations` 建表；经 `Bun.serve` 监听本机的随机端口。限流放宽到测试碰不到。
 * 模块的时钟用测试给的（与应用共用一只手动时钟，服务端日随它走）。
 *
 * 故障点放在 HTTP 边界上（docs/testing/README.md 的“断线、丢回复这类时序”）：
 * - `script(...)`：之后的几个请求不交给模块，按给的状态码与头直接回应（400、413、429、503 这类）；请求体照样记下。
 * - `loseNextResponse()`：下一个请求照常交给模块处理（记进库），然后关掉连接、不回应，再在同一个端口上重新监听。发送方看到的是
 *   连接被重置，结果未知。
 * - `stop()` 与 `listen()`：停掉监听（之后连不上），再在同一个端口上起来。
 * - `holdNext()`：下一个请求记下之后先不回应，等调用方交来回应再回（不交给模块）。发送方看到的是一次在途的请求，用来在它在途期间
 *   改设置、写记录。
 *
 * 只由测试使用，不含断言。
 */

import {Database} from "bun:sqlite";
import {join} from "node:path";

import {createTelemetryModule, TELEMETRY_INGEST_PREFIX, telemetryMigrations} from "@notnotype/nb-site-telemetry";
import {Hono} from "hono";

/** 收到的一个请求：路径、原样的请求体文字与收到时的时刻（按交进来的时钟）。 */
export interface ReceivedRequest {
    readonly path: string;
    readonly body: string;
    readonly at: number;
}

/** 一个脚本化的回应：状态码、头与回应体。 */
export interface ScriptedResponse {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
}

/** 一个被挂住的请求（`holdNext`）。 */
export interface HeldRequest {
    /** 请求已经到达、正挂着。 */
    arrived(): boolean;
    release(response: ScriptedResponse): void;
}

export interface TestIngest {
    /** `http://127.0.0.1:<端口>`：交给遥测插件的写入口地址。 */
    readonly origin: string;
    /** 至今收到的请求，按到达先后（含脚本化回应与丢掉回应的）。 */
    readonly requests: ReadonlyArray<ReceivedRequest>;
    /** 原始上报表里的上报编号，按写入先后：写入口真正记下了几份、是哪几份。 */
    storedReportIds(): string[];
    /** 原始事件表里的上报编号，按写入先后。 */
    storedEventIds(): string[];
    script(...responses: ScriptedResponse[]): void;
    loseNextResponse(): void;
    /** 挂住下一个请求；交回的 `release` 用给的回应回它（在请求到达之前调也行，到达时立刻回）。 */
    holdNext(): HeldRequest;
    /** 停止监听；之后的请求连不上，直到 `listen()`。 */
    stop(): Promise<void>;
    listen(): void;
    close(): Promise<void>;
}

/** 打开（不存在就新建并迁移）`<dir>/telemetry.db`，连接参数照官方站的入口（`nb-site-server/src/db/open.ts`）。 */
function openDb(dir: string): Database {
    const db = new Database(join(dir, "telemetry.db"), {create: true, strict: true});
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA busy_timeout = 250");
    // 迁移照入口的运行器：每条一个 `BEGIN IMMEDIATE` 事务。
    for (const migration of telemetryMigrations) db.transaction(() => db.exec(migration.sql)).immediate();
    return db;
}

export function startTestIngest(dir: string, clock: {now(): number}): TestIngest {
    const db = openDb(dir);
    const silent = (): void => undefined;
    const module = createTelemetryModule({
        db,
        config: {retentionDays: 7, rateLimit: 100_000, aggregateIntervalMs: 600_000},
        log: {info: silent, warn: silent, error: silent},
        clock,
        // 定时任务（聚合、清理）不调度：这里只测写入口。
        jobs: {register: () => undefined},
        clientAddress: () => "127.0.0.1",
        // 看板的查询接口（`module.site`）不挂，问身份不会被调到。
        whoami: async () => Response.json({state: "anonymous"}),
    });
    const app = new Hono();
    app.route(TELEMETRY_INGEST_PREFIX, module.ingest);

    const requests: ReceivedRequest[] = [];
    const scripted: ScriptedResponse[] = [];
    let lose = false;
    /** `holdNext()` 排下、还没被请求认领的那一个。 */
    let hold: {readonly response: Promise<ScriptedResponse>; arrived: boolean} | null = null;
    let server: ReturnType<typeof Bun.serve> | null = null;
    let port = 0;

    const handle = async (request: Request): Promise<Response> => {
        const body = await request.text();
        const path = new URL(request.url).pathname;
        requests.push({path, body, at: clock.now()});
        const held = hold;
        if (held !== null) {
            hold = null;
            held.arrived = true;
            const response = await held.response;
            return new Response(response.body ?? null, {status: response.status, headers: response.headers});
        }
        const next = scripted.shift();
        if (next !== undefined) return new Response(next.body ?? null, {status: next.status, headers: next.headers});
        const response = await app.request(path, {method: request.method, headers: request.headers, body});
        if (lose) {
            lose = false;
            // 模块已经记下了这一份；关掉连接（发送方读到连接被重置），再在同一个端口上起来，之后的请求照常到达。
            const current = server;
            server = null;
            void current?.stop(true).then(() => listen());
        }
        return response;
    };

    const listen = (): void => {
        if (server !== null) return;
        server = Bun.serve({port, hostname: "127.0.0.1", fetch: handle});
        port = server.port ?? 0;
    };
    listen();

    return {
        origin: `http://127.0.0.1:${String(port)}`,
        requests,
        storedReportIds: () => db.query<{report_id: string}, []>("SELECT report_id FROM telemetry_daily_raw ORDER BY id").all().map((row) => row.report_id),
        storedEventIds: () => db.query<{report_id: string}, []>("SELECT report_id FROM telemetry_event_raw ORDER BY id").all().map((row) => row.report_id),
        script: (...responses) => void scripted.push(...responses),
        loseNextResponse: () => {
            lose = true;
        },
        holdNext: () => {
            const {promise, resolve} = Promise.withResolvers<ScriptedResponse>();
            const held = {response: promise, arrived: false};
            hold = held;
            return {arrived: () => held.arrived, release: resolve};
        },
        stop: async () => {
            const current = server;
            server = null;
            await current?.stop(true);
        },
        listen,
        close: async () => {
            const current = server;
            server = null;
            await current?.stop(true);
            await module.close();
            db.close();
        },
    };
}
