/**
 * runtime.diagnostics 的平台中立行为：有界记录与查询、脱敏、早期缓冲补写、降级兜底、收口与恢复、
 * 本机观察，以及经真实 createApplication 装配的启动门禁失败记录。文件出口由宿主侧的诊断插件提供，不在本包。
 */

import {readdir, readFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

import {describe, expect, it, vi} from "bun:test";

import {createApplication} from "../application/application";
import type {ApplicationManifest, EmergencyReport} from "../application/application";
import type {PluginDefinition} from "../plugins/plugins";
import {defineServiceKey} from "../services/services";

import {
    DiagnosticsError,
    createDiagnosticsPlugin,
    createDiagnosticsStore,
    diagnosticsKey,
    mechanismObservers,
    recordingEmergency,
    serializeDiagnosticError,
} from "./diagnostics";
import type {
    DiagnosticExporter,
    DiagnosticObservation,
    DiagnosticObserveOptions,
    DiagnosticRecord,
    DiagnosticsDegraded,
    DiagnosticsService,
    DiagnosticsStore,
} from "./diagnostics";

const moduleDir = dirname(fileURLToPath(import.meta.url));
const identity = {location: "server", instanceId: "diag-1"} as const;

/** 内存出口：记录写入与关闭次数；可注入写失败与关闭失败。 */
function memoryExporter(options: {failWrite?: boolean; failClose?: () => boolean} = {}) {
    const written: DiagnosticRecord[] = [];
    let closes = 0;
    const exporter: DiagnosticExporter = {
        kind: "memory",
        write: (record) => {
            if (options.failWrite) {
                throw new Error("disk full");
            }
            written.push(record);
        },
        close: async () => {
            closes += 1;
            if (options.failClose?.()) {
                throw new Error("flush failed");
            }
        },
    };
    return {exporter, written, closes: () => closes};
}

async function attached(store: DiagnosticsStore, exporter: DiagnosticExporter, fallback = vi.fn()) {
    await store.attach({outcome: {status: "open", exporter}, fallback});
    return fallback;
}

/** 登记一个只收集观察的观察者。 */
function watch(service: DiagnosticsService, options?: DiagnosticObserveOptions) {
    const seen: DiagnosticObservation[] = [];
    const stop = service.observe((observation) => {
        seen.push(observation);
    }, options);
    return {seen, stop, events: () => seen.map((observation) => observation.event)};
}

/** 带码的错误：宿主错误（ELOCKED 一类）把码放在 Error 的 `code` 上。 */
function errorWithCode(code: unknown, message = "failed"): Error {
    return Object.assign(new Error(message), {code});
}

describe("runtime.diagnostics 模块边界", () => {
    it("实现只导入同目录与 runtime 机制入口，不引用框架、进程、DOM、文件或网络", async () => {
        const sources = (await readdir(moduleDir)).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
        for (const name of sources) {
            const code = await readFile(join(moduleDir, name), "utf8");
            const specifiers = [...code.matchAll(/^\s*(?:import|export)\b[^"']*?\bfrom\s+["']([^"']+)["']/gmu)].map((match) => match[1]);
            for (const specifier of specifiers) {
                expect(specifier, `${name} 导入了 ${specifier}`).toMatch(/^(?:\.\/[^/]+|\.\.\/(?:lifecycle\/lifecycle|services\/services|plugins\/plugins|application\/application))$/u);
            }
            expect(code, `${name} 不得引用 process/window/fetch`).not.toMatch(/\b(?:process|window|document)\.|\bfetch\(/u);
        }
    });
});

describe("记录、查询与预算", () => {
    it("提供者写入位置与实例身份，调用方不能覆盖；按级别与来源过滤；limit 取最近 N 条并报告截断", () => {
        const store = createDiagnosticsStore({identity});
        store.record({level: "debug", event: "a", message: "1", source: {plugin: "p1"}});
        store.record({level: "warn", event: "b", message: "2", source: {plugin: "p2", scopeId: "s"}});
        const forged = store.record({level: "error", event: "b", message: "3", source: {plugin: "p2", instanceId: "evil", location: "browser"} as never});
        expect(forged).toEqual({status: "accepted", sequence: 3});
        const all = store.query();
        expect(all.records.map((record) => record.origin.instanceId)).toEqual(["diag-1", "diag-1", "diag-1"]);
        expect(all.records[2].origin.location).toBe("server");
        expect(all.records[0].origin.scopeId).toBeNull();
        expect(store.query({minLevel: "warn"}).records.map((record) => record.message)).toEqual(["2", "3"]);
        expect(store.query({levels: ["debug", "error"], minLevel: "warn"}).records.map((record) => record.message)).toEqual(["3"]);
        expect(store.query({plugin: "p2", scopeId: "s"}).records.map((record) => record.message)).toEqual(["2"]);
        expect(store.query({event: "b", limit: 1})).toMatchObject({records: [{message: "3"}], truncatedByLimit: true});
        expect(() => store.query({limit: 0})).toThrow(TypeError);
        expect(() => store.query({minLevel: "loud" as never})).toThrow(TypeError);
    });

    it("非法输入被拒绝且不消耗序号，也不抛；恶意 getter 同样按非法处理", () => {
        const store = createDiagnosticsStore({identity});
        expect(store.record({level: "loud" as never, event: "x", message: "m"})).toEqual({status: "rejected", reason: "invalid-input"});
        expect(store.record({level: "info", event: "", message: "m"})).toEqual({status: "rejected", reason: "invalid-input"});
        const hostile = {level: "info", event: "x", message: "m", get source(): never {
            throw new Error("boom");
        }};
        expect(store.record(hostile as never)).toEqual({status: "rejected", reason: "invalid-input"});
        expect(store.record({level: "info", event: "x", message: "ok"})).toEqual({status: "accepted", sequence: 1});
    });

    it("超出记录预算淘汰最旧项并累计淘汰数；消息按预算截断；预算非法在装配期抛错", () => {
        const store = createDiagnosticsStore({identity, budget: {maxRecords: 2, maxMessageChars: 5}});
        for (const message of ["one", "two", "three-long-message"]) {
            store.record({level: "info", event: "e", message});
        }
        const result = store.query();
        expect(result.records.map((record) => record.sequence)).toEqual([2, 3]);
        expect(result.evicted).toBe(1);
        expect(result.records[1].message.startsWith("three")).toBe(true);
        expect(result.records[1].message).not.toContain("long-message");
        expect(store.status()).toMatchObject({budget: {maxRecords: 2, maxMessageChars: 5}, retained: 2, evicted: 1});
        expect(() => createDiagnosticsStore({identity, budget: {maxRecords: 0}})).toThrow(TypeError);
        expect(() => createDiagnosticsStore({identity, budget: {maxRecords: Number.POSITIVE_INFINITY}})).toThrow(TypeError);
    });

    it("脱敏覆盖消息、结构化数据与错误对象：token/password/cookie/恢复码只剩占位符", () => {
        const store = createDiagnosticsStore({identity});
        const recovery = `NBK1-${"a".repeat(43)}-0123abcd`;
        const error = new Error(`auth failed token=abc123secret ${recovery}`);
        store.record({
            level: "error",
            event: "leak",
            message: `password=hunter2 Bearer eyJhbGciOi cookie: sid=zzz`,
            data: {password: "hunter2", nested: {apiKey: "sk-live-abcdefgh"}, note: `recovery ${recovery}`},
            error,
        });
        const text = JSON.stringify(store.query().records[0]);
        for (const secret of ["hunter2", "eyJhbGciOi", "sid=zzz", "sk-live-abcdefgh", "abc123secret", recovery]) {
            expect(text).not.toContain(secret);
        }
        expect(text).toContain("[REDACTED]");
    });
});

describe("插件诊断的级别", () => {
    it("正常关闭带来的撤回记 debug；失败带来的、带错误的撤回仍记 warn", () => {
        const store = createDiagnosticsStore({identity});
        const observers = mechanismObservers(store);
        const revoke = (reason: string, error: {name: string; message: string} | null = null) => observers.plugins!.diagnosticRecorded!({
            sequence: 1, instanceId: "i", location: "browser", plugin: "x.p", entry: "browser", generation: 1, stage: "revoke", reason, capability: "x.point", contribution: null, error,
        });
        for (const reason of ["receiver-closed", "scope-closed", "activation-stopped", "delivery-failed", "activation-failed"]) revoke(reason);
        revoke("receiver-closed", {name: "Error", message: "boom"});
        const levels = store.query({event: "plugins.diagnostic"}).records.map((record) => `${String((record.data as {reason: string}).reason)}:${record.level}`);
        expect(levels).toEqual(["receiver-closed:debug", "scope-closed:debug", "activation-stopped:debug", "delivery-failed:warn", "activation-failed:warn", "receiver-closed:warn"]);
    });
});

describe("出口挂接与降级", () => {
    it("记录能力先于订阅：挂接前的记录按顺序补写到出口，之后记录直接写出", async () => {
        const store = createDiagnosticsStore({identity});
        store.record({level: "info", event: "early", message: "before"});
        const memory = memoryExporter();
        await attached(store, memory.exporter);
        store.record({level: "info", event: "late", message: "after"});
        await store.flush();
        expect(memory.written.map((record) => record.event)).toEqual(["early", "late"]);
        expect(store.status()).toMatchObject({phase: "available", degraded: null, exporter: {kind: "memory", state: "open"}});
        await expect(store.attach({outcome: {status: "open", exporter: memory.exporter}, fallback: vi.fn()})).rejects.toMatchObject({code: "already-attached"});
    });

    it("出口不可用：降级原因可查询，记录仍被接受，只有 error/fatal 走兜底", async () => {
        const store = createDiagnosticsStore({identity});
        const fallback = vi.fn();
        await store.attach({outcome: {status: "degraded", reason: "location-unavailable", detail: "EEXIST"}, fallback});
        expect(store.record({level: "info", event: "i", message: "m"}).status).toBe("accepted");
        expect(store.record({level: "fatal", event: "f", message: "m"}).status).toBe("accepted");
        expect(fallback.mock.calls.map(([record]) => record.event)).toEqual(["f"]);
        expect(store.status()).toMatchObject({phase: "available", degraded: {reason: "location-unavailable", detail: "EEXIST"}});
        expect(store.query().records).toHaveLength(2);
    });

    it("写入失败或出口自报失守：进入降级、不再写出口，记录调用仍成功；兜底抛错不影响结果", async () => {
        const store = createDiagnosticsStore({identity});
        const fallback = vi.fn(() => {
            throw new Error("stderr closed");
        });
        await attached(store, memoryExporter({failWrite: true}).exporter, fallback);
        store.record({level: "info", event: "first", message: "m"});
        await store.flush();
        expect(store.status().degraded?.reason).toBe("exporter-write-failed");
        expect(store.record({level: "error", event: "second", message: "m"}).status).toBe("accepted");
        expect(fallback).toHaveBeenCalledTimes(1);

        const lost = Promise.withResolvers<DiagnosticsDegraded>();
        const other = createDiagnosticsStore({identity: {location: "server", instanceId: "diag-2"}});
        const memory = memoryExporter();
        await other.attach({outcome: {status: "open", exporter: memory.exporter, degraded: lost.promise}, fallback: vi.fn()});
        lost.resolve({reason: "location-compromised", detail: null});
        await Promise.resolve();
        other.record({level: "info", event: "after-loss", message: "m"});
        await other.flush();
        expect(other.status()).toMatchObject({degraded: {reason: "location-compromised"}, exporter: {state: "degraded"}});
        expect(memory.written).toHaveLength(0);
    });
});

describe("本机观察", () => {
    it("缺省不补交登记之前的记录；之后每条被接受的记录交一次，只有约定的字段", () => {
        const store = createDiagnosticsStore({identity});
        store.record({level: "info", event: "before", message: "m"});
        const observer = watch(store);
        expect(observer.seen).toEqual([]);
        store.record({
            level: "error",
            event: "after",
            message: "password=hunter2",
            data: {code: "x.failed", detail: "d"},
            error: new Error("boom"),
            source: {plugin: "x.p", service: "x.p/svc", scopeId: "s", entry: "main", stage: "activate", correlation: "c"},
        });
        store.record({level: "loud" as never, event: "invalid", message: "m"});
        expect(observer.seen).toHaveLength(1);
        const [observation] = observer.seen;
        expect(Object.keys(observation).sort()).toEqual(["code", "event", "level", "origin", "sequence", "time"]);
        expect(Object.keys(observation.origin).sort()).toEqual(["location", "plugin", "service"]);
        expect(observation).toEqual({
            sequence: 2,
            time: store.query({event: "after"}).records[0].timestamp,
            level: "error",
            event: "after",
            origin: {location: "server", plugin: "x.p", service: "x.p/svc"},
            code: "x.failed",
        });
        expect(JSON.stringify(observation)).not.toContain("hunter2");
        expect(JSON.stringify(observation)).not.toContain("diag-1");
    });

    it("replay 先按同一形状补交有界缓冲里还在的记录，再接实时的；序号递增，可与查询结果按序号去重", () => {
        const store = createDiagnosticsStore({identity, budget: {maxRecords: 2}});
        for (const event of ["evicted", "kept-1", "kept-2"]) {
            store.record({level: "warn", event, message: "m", data: {code: `${event}.code`}});
        }
        const observer = watch(store, {replay: true});
        expect(observer.events()).toEqual(["kept-1", "kept-2"]);
        expect(observer.seen[0]).toMatchObject({sequence: 2, code: "kept-1.code", origin: {location: "server", plugin: null, service: null}});
        store.record({level: "info", event: "live", message: "m"});
        expect(observer.events()).toEqual(["kept-1", "kept-2", "live"]);
        const sequences = observer.seen.map((observation) => observation.sequence);
        expect(sequences).toEqual([2, 3, 4]);
        // 调用方拿补交与自己先前读到的记录合并时，按序号去重后每条恰好一次。
        const merged = new Set([...store.query().records.map((record) => record.sequence), ...sequences]);
        expect([...merged].sort((a, b) => a - b)).toEqual([2, 3, 4]);
    });

    it("挂接出口时补写挂接前的缓冲不交给观察者；挂接后的实时记录照常交", async () => {
        const store = createDiagnosticsStore({identity});
        store.record({level: "info", event: "early", message: "m"});
        const observer = watch(store);
        const memory = memoryExporter();
        await attached(store, memory.exporter);
        await store.flush();
        expect(memory.written.map((record) => record.event)).toEqual(["early"]);
        expect(observer.seen).toEqual([]);
        store.record({level: "info", event: "late", message: "m"});
        await store.flush();
        expect(observer.events()).toEqual(["late"]);
        expect(memory.written.map((record) => record.event)).toEqual(["early", "late"]);
    });

    it("交付途中又被接受的记录照常记录与写出口，但不交给任何观察者，只计数", async () => {
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter();
        await attached(store, memory.exporter);
        const nested: string[] = [];
        const first = store.observe((observation) => {
            if (observation.event === "outer") {
                const receipt = store.record({level: "error", event: "nested", message: "m"});
                nested.push(receipt.status);
            }
        });
        const second = watch(store);
        expect(store.record({level: "info", event: "outer", message: "m"})).toEqual({status: "accepted", sequence: 1});
        expect(nested).toEqual(["accepted"]);
        expect(second.events()).toEqual(["outer"]);
        expect(store.query().records.map((record) => record.event)).toEqual(["outer", "nested"]);
        await store.flush();
        expect(memory.written.map((record) => record.event)).toEqual(["outer", "nested"]);
        expect(store.status()).toMatchObject({observerReentries: 1, observerFailures: 0});
        // 交付结束后照常交。
        store.record({level: "info", event: "after", message: "m"});
        expect(second.events()).toEqual(["outer", "after"]);
        first();
    });

    it("撤销之后不再收到；撤销是幂等的", () => {
        const store = createDiagnosticsStore({identity});
        const observer = watch(store);
        const other = watch(store);
        store.record({level: "info", event: "one", message: "m"});
        observer.stop();
        observer.stop();
        store.record({level: "info", event: "two", message: "m"});
        expect(observer.events()).toEqual(["one"]);
        expect(other.events()).toEqual(["one", "two"]);
    });

    it("交付途中撤销：撤销自己不让同一轮里排在后面的观察者漏收；被别人撤销的这一条就不再收到", () => {
        const store = createDiagnosticsStore({identity});
        const order: string[] = [];
        const self: {stop: () => void} = {stop: () => undefined};
        self.stop = store.observe((observation) => {
            order.push(`self:${observation.event}`);
            self.stop();
        });
        const victim: {stop: () => void} = {stop: () => undefined};
        store.observe((observation) => {
            order.push(`killer:${observation.event}`);
            victim.stop();
        });
        victim.stop = store.observe((observation) => order.push(`victim:${observation.event}`));
        const last = watch(store);
        store.record({level: "info", event: "one", message: "m"});
        store.record({level: "info", event: "two", message: "m"});
        expect(order).toEqual(["self:one", "killer:one", "killer:two"]);
        expect(last.events()).toEqual(["one", "two"]);
    });

    it("观察者抛错不影响记录的收据与出口，也不写诊断；计入 observerFailures，别的观察者照收", async () => {
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter();
        await attached(store, memory.exporter);
        store.observe(() => {
            throw new Error("observer broke");
        });
        const other = watch(store);
        expect(store.record({level: "error", event: "e", message: "m"})).toEqual({status: "accepted", sequence: 1});
        await store.flush();
        expect(memory.written.map((record) => record.event)).toEqual(["e"]);
        expect(store.query().records).toHaveLength(1);
        expect(other.events()).toEqual(["e"]);
        expect(store.status()).toMatchObject({observerFailures: 1, observerReentries: 0});
    });

    it("停止中与已关闭时不交付，replay 也不补交", async () => {
        const store = createDiagnosticsStore({identity});
        const closing = Promise.withResolvers<void>();
        await attached(store, {kind: "memory", write: () => undefined, close: () => closing.promise});
        store.record({level: "info", event: "kept", message: "m"});
        const observer = watch(store);
        const shutdown = store.shutdown();
        expect(store.status().phase).toBe("stopping");
        expect(store.record({level: "error", event: "during", message: "m"})).toEqual({status: "rejected", reason: "stopping"});
        const lateDuringStop = watch(store, {replay: true});
        closing.resolve();
        await shutdown;
        expect(store.status().phase).toBe("closed");
        const lateAfterClose = watch(store, {replay: true});
        expect(store.record({level: "error", event: "closed", message: "m"})).toEqual({status: "rejected", reason: "closed"});
        expect(observer.seen).toEqual([]);
        expect(lateDuringStop.seen).toEqual([]);
        expect(lateAfterClose.seen).toEqual([]);
    });

    it("错误码按 data.code、机制事件的 data.reason、错误对象的 code 取第一个合格的，取值都是脱敏之后的", () => {
        const store = createDiagnosticsStore({identity});
        const observer = watch(store);
        const observers = mechanismObservers(store);
        // 第一个来源：data.code，胜过错误对象的码。
        store.record({level: "error", event: "x.data", message: "m", data: {code: "x.write-rejected"}, error: errorWithCode("EACCES")});
        // 第二个来源：经真实的机制观察者记下的插件诊断，码在 data.reason。
        observers.plugins!.diagnosticRecorded!({
            sequence: 1, instanceId: "i", location: "server", plugin: "x.p", entry: "main", generation: 1, stage: "activate", reason: "activation-threw", capability: null, contribution: null, error: {name: "Error", message: "boom"},
        });
        // 第三个来源：错误对象的 code。
        store.record({level: "error", event: "x.error", message: "m", error: errorWithCode("ELOCKED")});
        // 非机制事件的 data.reason 不算码。
        store.record({level: "error", event: "x.reason", message: "m", data: {reason: "not-a-code-source"}});
        // 前面的来源不合格时往后找。
        store.record({level: "error", event: "x.fallthrough", message: "m", data: {code: "has space"}, error: errorWithCode("ENOENT")});
        store.record({level: "error", event: "plugins.diagnostic", message: "m", data: {reason: "-leading-dash"}, error: errorWithCode("E2BIG")});
        // 都不合格：太长、非字符串、凭据（脱敏后带方括号）。
        store.record({level: "error", event: "x.none", message: "m", data: {code: "a".repeat(65)}, error: errorWithCode(42)});
        store.record({level: "error", event: "x.secret", message: "m", error: errorWithCode("sk-abcdefgh12345678")});
        // 每段至多 24 个字符：长段多半是混进来的密钥（Google API key 的样子），整体合格的长度也不放行。
        store.record({level: "error", event: "x.key", message: "m", data: {code: `AIzaSy${"B".repeat(33)}`}});
        store.record({level: "error", event: "x.max", message: "m", data: {code: `A${"b".repeat(23)}.${"c".repeat(24)}-${"d".repeat(14)}`}});
        expect(observer.seen.map((observation) => [observation.event, observation.code ?? null])).toEqual([
            ["x.data", "x.write-rejected"],
            ["plugins.diagnostic", "activation-threw"],
            ["x.error", "ELOCKED"],
            ["x.reason", null],
            ["x.fallthrough", "ENOENT"],
            ["plugins.diagnostic", "E2BIG"],
            ["x.none", null],
            ["x.secret", null],
            ["x.key", null],
            ["x.max", `A${"b".repeat(23)}.${"c".repeat(24)}-${"d".repeat(14)}`],
        ]);
        expect(observer.seen.filter((observation) => observation.code === undefined).every((observation) => !("code" in observation))).toBe(true);
    });

    it("插件归属：来源里的插件优先，空串当没有；只有服务装配的诊断按声明 id 回退，数据里的 plugin 字段不当来源", () => {
        const store = createDiagnosticsStore({identity});
        const observer = watch(store);
        store.record({level: "error", event: "x.custom", message: "m", source: {plugin: "x.from-source"}});
        store.record({level: "error", event: "x.custom", message: "m", source: {plugin: ""}});
        store.record({level: "error", event: "x.custom", message: "m", data: {plugin: "x.from-data"}});
        store.record({level: "error", event: "services.diagnostic", message: "m", data: {entryId: "plugin:x.owner/main@2:x.owner/svc", key: "x.owner/svc"}, source: {plugin: ""}});
        // 本地能力的声明 id 不带插件前缀，键里的 `/` 不算插件归属。
        store.record({level: "error", event: "services.diagnostic", message: "m", data: {entryId: "host.clock", key: "nbook/clock"}});
        expect(observer.seen.map((observation) => observation.origin.plugin)).toEqual(["x.from-source", null, null, "x.owner", null]);
    });

    it("交出的观察对象与来源都冻结：一个观察者改不了别的观察者看到的值，改的那一下计为观察者失败", () => {
        const store = createDiagnosticsStore({identity});
        const received: DiagnosticObservation[] = [];
        store.observe((observation) => {
            received.push(observation);
            // 测试文件是 ES 模块（严格模式），给冻结对象赋值会抛 TypeError；两处都要试到，所以用 finally。
            try {
                (observation as {level: string}).level = "debug";
            } finally {
                (observation.origin as {plugin: string | null}).plugin = "x.forged";
            }
        });
        const other = watch(store);
        store.record({level: "error", event: "e", message: "m", source: {plugin: "x.p"}});
        expect(other.seen).toMatchObject([{level: "error", origin: {plugin: "x.p"}}]);
        expect(received[0]).toBe(other.seen[0]);
        expect(Object.isFrozen(received[0]) && Object.isFrozen(received[0].origin)).toBe(true);
        expect(store.status().observerFailures).toBe(1);
    });

    it("观察者是 async 函数且 reject：记录照常被接受，失败计入 observerFailures，不成为未处理的 rejection", async () => {
        const store = createDiagnosticsStore({identity});
        const rejected = Promise.withResolvers<void>();
        store.observe(async () => {
            await Promise.resolve();
            rejected.resolve();
            throw new Error("async observer broke");
        });
        const other = watch(store);
        expect(store.record({level: "error", event: "e", message: "m"})).toEqual({status: "accepted", sequence: 1});
        await rejected.promise;
        // reject 之后挂上的处理函数在后续的微任务里执行；等一个宏任务让它跑完。
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(store.status().observerFailures).toBe(1);
        expect(other.events()).toEqual(["e"]);
    });

    it("replay 补交途中观察者又记的一条不交给任何观察者，只计数；补交的序号严格递增", () => {
        const store = createDiagnosticsStore({identity});
        for (const event of ["a", "b"]) {
            store.record({level: "info", event, message: "m"});
        }
        const existing = watch(store);
        const replayed: number[] = [];
        store.observe((observation) => {
            replayed.push(observation.sequence);
            if (observation.event === "a") {
                store.record({level: "error", event: "nested", message: "m"});
            }
        }, {replay: true});
        expect(replayed).toEqual([1, 2]);
        expect(existing.seen).toEqual([]);
        expect(store.query().records.map((record) => record.event)).toEqual(["a", "b", "nested"]);
        expect(store.status().observerReentries).toBe(1);
    });

    it("观察者在交付途中登记新的 replay 观察者：补交结束后外层这一轮仍算交付途中，再记的不交；之后两者照常收", () => {
        const store = createDiagnosticsStore({identity});
        const late: string[] = [];
        const outer = store.observe((observation) => {
            if (observation.event === "outer") {
                store.observe((inner) => late.push(inner.event), {replay: true});
                store.record({level: "info", event: "inner", message: "m"});
            }
        });
        const witness = watch(store);
        store.record({level: "info", event: "outer", message: "m"});
        expect(late).toEqual(["outer"]);
        expect(witness.events()).toEqual(["outer"]);
        expect(store.status().observerReentries).toBe(1);
        store.record({level: "info", event: "after", message: "m"});
        expect(late).toEqual(["outer", "after"]);
        expect(witness.events()).toEqual(["outer", "after"]);
        outer();
    });

    it("观察者在交付途中让实例开始停止：同一轮里排在后面的观察者不再收到这一条", async () => {
        const store = createDiagnosticsStore({identity});
        let shutdown: Promise<void> | null = null;
        store.observe((observation) => {
            if (observation.event === "stop-now") {
                shutdown = store.shutdown();
            }
        });
        const after = watch(store);
        store.record({level: "info", event: "before", message: "m"});
        expect(store.record({level: "error", event: "stop-now", message: "m"}).status).toBe("accepted");
        expect(after.events()).toEqual(["before"]);
        await shutdown;
        expect(store.status().phase).toBe("closed");

        // replay 补交途中开始停止：剩下的补交不再交。
        const replaying = createDiagnosticsStore({identity});
        for (const event of ["a", "b"]) {
            replaying.record({level: "info", event, message: "m"});
        }
        const replayed: string[] = [];
        let replayShutdown: Promise<void> | null = null;
        replaying.observe((observation) => {
            replayed.push(observation.event);
            replayShutdown ??= replaying.shutdown();
        }, {replay: true});
        expect(replayed).toEqual(["a"]);
        await replayShutdown;
    });

    it("错误对象序列化保留合格的 code，丢掉不合格的与凭据", () => {
        for (const code of ["ELOCKED", "ENOENT", "ERR_INVALID_ARG_TYPE", "initialization-failed", `${"a".repeat(24)}:${"b".repeat(24)}`]) {
            expect(serializeDiagnosticError(errorWithCode(code)), code).toMatchObject({name: "Error", message: "failed", code});
        }
        // 每段（按 `.`、`_`、`:`、`-` 切开）至多 24 个字符：39 个字符的 Google API key 字符集合格、没有可认的前缀，靠段长挡下。
        for (const code of ["has space", "a".repeat(65), "_leading", 42, "sk-abcdefgh12345678", `NBK1-${"a".repeat(43)}-0123abcd`, `AIzaSy${"B".repeat(33)}`, `E_${"x".repeat(25)}`]) {
            const serialized = serializeDiagnosticError(errorWithCode(code)) as Record<string, unknown>;
            expect(serialized.message, String(code)).toBe("failed");
            expect(Object.hasOwn(serialized, "code"), String(code)).toBe(false);
        }
        expect(Object.hasOwn(serializeDiagnosticError(new Error("plain")) as object, "code")).toBe(false);
    });
});

describe("停止与恢复", () => {
    it("关闭补写后拒绝新记录；重复关闭共享结果；已关闭不能被新激活复活", async () => {
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter();
        await attached(store, memory.exporter);
        store.record({level: "info", event: "pending", message: "m"});
        const first = store.shutdown();
        expect(store.record({level: "info", event: "during", message: "m"})).toEqual({status: "rejected", reason: "stopping"});
        expect(store.shutdown()).toBe(first);
        await first;
        expect(memory.written.map((record) => record.event)).toEqual(["pending"]);
        expect(memory.closes()).toBe(1);
        expect(store.status()).toMatchObject({phase: "closed", exporter: {state: "closed"}});
        expect(store.record({level: "fatal", event: "late", message: "m"})).toEqual({status: "rejected", reason: "closed"});
        await store.shutdown();
        expect(memory.closes()).toBe(1);
        await expect(store.attach({outcome: {status: "open", exporter: memory.exporter}, fallback: vi.fn()})).rejects.toBeInstanceOf(DiagnosticsError);
    });

    it("出口关闭失败：留在停止中并报告 close-incomplete；显式再次关闭只重试失败步骤，并发调用不重入", async () => {
        let failClose = true;
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter({failClose: () => failClose});
        await attached(store, memory.exporter);
        await expect(store.shutdown()).rejects.toMatchObject({code: "close-incomplete"});
        expect(store.status()).toMatchObject({phase: "stopping", degraded: {reason: "exporter-close-failed"}, exporter: {state: "close-failed"}});
        failClose = false;
        const retry = store.shutdown();
        expect(store.shutdown()).toBe(retry);
        await retry;
        expect(memory.closes()).toBe(2);
        expect(store.status().phase).toBe("closed");
    });
});

describe("经 createApplication 装配", () => {
    const blockerKey = defineServiceKey<string>("blocker");

    function manifestWith(store: DiagnosticsStore, exporter: DiagnosticExporter, fallback: (record: DiagnosticRecord) => void, failRequired: boolean): ApplicationManifest {
        return {
            plugins: [createDiagnosticsPlugin({location: "server", store, exporter: async () => ({status: "open", exporter}), fallback})],
            gates: [
                {id: "diagnostics", kind: "activate", entry: {plugin: "runtime.diagnostics", entry: "main"}},
                ...(failRequired ? [{id: "needs-blocker", kind: "resolve" as const, key: blockerKey}] : []),
            ],
            observers: mechanismObservers(store),
        };
    }

    it("消费者经服务键记录与查询；消费者先收口，其清理记录仍写出，之后诊断出口补写并关闭，实例 closed", async () => {
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter();
        const receipts: string[] = [];
        const consumer: PluginDefinition = {
            id: "consumer",
            entries: [{
                id: "main",
                location: "server",
                dependencies: [{key: diagnosticsKey}],
                activate: (context) => {
                    const diagnostics = context.services.require(diagnosticsKey);
                    diagnostics.record({level: "info", event: "consumer.started", message: "hi", source: {plugin: "consumer"}});
                    receipts.push(`query:${diagnostics.query({plugin: "consumer", event: "consumer.started"}).records.length}`);
                    context.scope.register({kind: "consumer-cleanup", label: "cleanup", value: null, release: () => {
                        receipts.push(`cleanup:${diagnostics.record({level: "info", event: "consumer.cleanup", message: "bye"}).status}`);
                    }});
                    return {};
                },
            }],
        };
        const base = manifestWith(store, memory.exporter, vi.fn(), false);
        const application = createApplication(
            {identity, stopSignal: new AbortController().signal, emergency: recordingEmergency(store, () => undefined)},
            {...base, plugins: [...base.plugins, consumer], gates: [...base.gates, {id: "consumer", kind: "activate", entry: {plugin: "consumer", entry: "main"}}]},
        );
        expect((await application.startup).status).toBe("available");
        expect(receipts).toEqual(["query:1"]);
        expect(store.query({event: "lifecycle.phase-changed"}).records.length).toBeGreaterThan(0);
        expect(store.query({event: "plugins.diagnostic", plugin: "runtime.diagnostics"}).records.length).toBeGreaterThan(0);
        expect(await application.stop()).toEqual({status: "closed"});
        expect(receipts).toEqual(["query:1", "cleanup:accepted"]);
        expect(store.status().phase).toBe("closed");
        expect(memory.closes()).toBe(1);
        expect(memory.written.map((record) => record.event)).toEqual(expect.arrayContaining(["consumer.started", "consumer.cleanup"]));
    });

    it("消费者经服务键登记观察者：replay 补交激活之前的内核记录，之后的记录实时交", async () => {
        const store = createDiagnosticsStore({identity});
        const seen: DiagnosticObservation[] = [];
        const consumer: PluginDefinition = {
            id: "observer",
            entries: [{
                id: "main",
                location: "server",
                dependencies: [{key: diagnosticsKey}],
                activate: (context) => {
                    const diagnostics = context.services.require(diagnosticsKey);
                    const stop = diagnostics.observe((observation) => {
                        seen.push(observation);
                    }, {replay: true});
                    context.scope.register({kind: "observer", label: "observer", value: null, release: stop});
                    diagnostics.record({level: "warn", event: "observer.started", message: "m", data: {code: "observer.ready"}, source: {plugin: "observer"}});
                    return {};
                },
            }],
        };
        const base = manifestWith(store, memoryExporter().exporter, () => undefined, false);
        const application = createApplication(
            {identity, stopSignal: new AbortController().signal, emergency: recordingEmergency(store, () => undefined)},
            {...base, plugins: [...base.plugins, consumer], gates: [...base.gates, {id: "observer", kind: "activate", entry: {plugin: "observer", entry: "main"}}]},
        );
        expect((await application.startup).status).toBe("available");
        const started = seen.find((observation) => observation.event === "observer.started");
        expect(started).toMatchObject({origin: {plugin: "observer"}, code: "observer.ready"});
        // 补交里有诊断插件自己激活时的内核记录，序号都在消费者自己那条之前。
        expect(seen.some((observation) => observation.event === "plugins.diagnostic" && observation.origin.plugin === "runtime.diagnostics" && observation.sequence < started!.sequence)).toBe(true);
        expect(await application.stop()).toEqual({status: "closed"});
    });

    it("服务提供者初始化失败：交给观察者的服务装配诊断归到提供它的插件，码是装配给的原因", async () => {
        const store = createDiagnosticsStore({identity});
        const seen: DiagnosticObservation[] = [];
        const serviceKey = defineServiceKey<{value: number}>("x.provider/svc");
        const observer: PluginDefinition = {
            id: "observer",
            entries: [{
                id: "main",
                location: "server",
                dependencies: [{key: diagnosticsKey}],
                activate: (context) => {
                    const stop = context.services.require(diagnosticsKey).observe((observation) => {
                        seen.push(observation);
                    }, {replay: true});
                    context.scope.register({kind: "observer", label: "observer", value: null, release: stop});
                    return {};
                },
            }],
        };
        const provider: PluginDefinition = {
            id: "x.provider",
            entries: [{id: "main", location: "server", provides: [serviceKey], activate: () => {
                throw errorWithCode("EACCES");
            }}],
        };
        const base = manifestWith(store, memoryExporter().exporter, () => undefined, false);
        const application = createApplication(
            {identity, stopSignal: new AbortController().signal, emergency: recordingEmergency(store, () => undefined)},
            {
                ...base,
                plugins: [...base.plugins, observer, provider],
                gates: [
                    ...base.gates,
                    {id: "observer", kind: "activate", entry: {plugin: "observer", entry: "main"}},
                    {id: "svc", required: false, kind: "resolve", key: serviceKey},
                ],
            },
        );
        expect((await application.startup).status).toBe("available");
        const failures = seen.filter((observation) => observation.event === "services.diagnostic" && observation.level === "error");
        expect(failures.length).toBeGreaterThan(0);
        for (const failure of failures) {
            expect(failure).toMatchObject({origin: {plugin: "x.provider", service: "x.provider/svc"}, code: "initialization-failed"});
        }
        expect(await application.stop()).toEqual({status: "closed"});
    });

    it("必需门禁失败：失败在收口前进入诊断记录并写到出口，宿主紧急输出仍收到同一报告", async () => {
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter();
        const emergencies: EmergencyReport[] = [];
        const application = createApplication(
            {identity, stopSignal: new AbortController().signal, emergency: recordingEmergency(store, (report) => emergencies.push(report))},
            manifestWith(store, memory.exporter, vi.fn(), true),
        );
        const startup = await application.startup;
        expect(startup).toMatchObject({status: "failed", stop: {status: "closed"}});
        expect(emergencies).toHaveLength(1);
        const recorded = store.query({event: "application.startup-emergency"}).records;
        expect(recorded).toHaveLength(1);
        expect(recorded[0]).toMatchObject({level: "fatal", message: emergencies[0].reason, origin: {instanceId: "diag-1", stage: "startup"}});
        expect(memory.written.some((record) => record.event === "application.startup-emergency")).toBe(true);
        expect(store.status().phase).toBe("closed");
    });

    it("诊断出口关闭失败让实例停止未完成且不报 closed；显式恢复只重试失败的关闭一次，之后实例 closed", async () => {
        let failClose = true;
        const store = createDiagnosticsStore({identity});
        const memory = memoryExporter({failClose: () => failClose});
        const application = createApplication(
            {identity, stopSignal: new AbortController().signal, emergency: recordingEmergency(store, () => undefined)},
            manifestWith(store, memory.exporter, vi.fn(), false),
        );
        expect((await application.startup).status).toBe("available");
        const stop = await application.stop();
        expect(stop.status).toBe("incomplete");
        expect(application.status().phase).toBe("stopping");
        expect(store.status()).toMatchObject({phase: "stopping", exporter: {state: "close-failed"}});
        expect(store.record({level: "info", event: "late", message: "m"})).toEqual({status: "rejected", reason: "stopping"});
        failClose = false;
        expect(await application.recover()).toEqual({status: "closed"});
        expect(memory.closes()).toBe(2);
        expect(store.status().phase).toBe("closed");
        expect(application.status().phase).toBe("closed");
    });

    it("出口打开失败时诊断降级可用，不阻止启动失败被记录：fatal 走兜底通道", async () => {
        const store = createDiagnosticsStore({identity});
        const fallback = vi.fn();
        const manifest: ApplicationManifest = {
            ...manifestWith(store, memoryExporter().exporter, fallback, true),
            plugins: [createDiagnosticsPlugin({location: "server", store, exporter: async () => {
                throw new Error("EACCES");
            }, fallback})],
        };
        const application = createApplication({identity, stopSignal: new AbortController().signal, emergency: recordingEmergency(store, () => undefined)}, manifest);
        expect((await application.startup).status).toBe("failed");
        expect(fallback.mock.calls.map(([record]) => record.event)).toContain("application.startup-emergency");
    });
});
