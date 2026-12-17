/**
 * 世界宿主转交插件诊断的登记（world-host.ts 的 `registerDiagnostics`；docs/specs/canon/project.md 输出 34）：真实的宿主在临时项目里
 * 打开世界，订阅世界服务的事件。首次登记、同一插件再登记（替换）、注销各通知一次；替换不先注销，旧登记的停止函数之后调不起作用。
 * 另测登记的标签在世界打开期间到达时，打开后补交（docs/specs/canon/tags.md 输出 4）；没写默认版式的类型由宿主补上通用的（canon.components 的版式）。
 */

import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {defaultPosition} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

import {BUILTIN_COMPONENTS} from "../shared/components";
import {BINDER_DIR, BINDER_MANIFEST} from "../shared/binder-files";
import type {RemoteMethodContext} from "@notnotype/nb-runtime/remote";

import type {canonWorldContract} from "../shared/contracts";
import {remoteWorld} from "./remote";
import {createWorldHost, WORLD_LOCK} from "./world-host";
import type {WorldHost} from "./world-host";

let root = "";
let host: WorldHost | null = null;

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-canon", "world-host");
});

afterEach(async () => {
    await host?.stop();
    host = null;
    await rm(root, {recursive: true, force: true});
});

async function opened(): Promise<{host: WorldHost; service: WorldService}> {
    host = createWorldHost(root, () => undefined);
    host.setComponents(BUILTIN_COMPONENTS);
    const service = await host.ready();
    if ("code" in service) throw new Error(service.code);
    return {host, service};
}

describe("世界宿主：插件诊断的登记", () => {
    it("首次登记、同一插件再登记、注销各通知一次 diagnostics；替换掉的那次登记的停止函数之后调不起作用", async () => {
        const {host, service} = await opened();
        const seen: string[] = [];
        service.subscribe((event) => {
            if (event.kind === "inputChanged") seen.push(event.what);
        });
        const first = host.registerDiagnostics("test.plugin", {compute: {}, dataVersion: "1"});
        expect(seen.splice(0)).toEqual(["diagnostics"]);
        const second = host.registerDiagnostics("test.plugin", {compute: {}, dataVersion: "1"});
        expect(seen.splice(0)).toEqual(["diagnostics"]);
        first();
        expect(seen.splice(0)).toEqual([]);
        second();
        expect(seen.splice(0)).toEqual(["diagnostics"]);
    });
});

describe("世界宿主：登记的标签（tags.md 输出 4）", () => {
    it("世界打开期间到的登记在打开后补交：打开完成后世界的 tags 读取里有这条声明", async () => {
        // 让打开停在“已记下用过哪些登记、等世界日志的锁”这一步：活页夹清单坏了时宿主在记下之前同步写一条诊断，
        // 测试看到这条诊断时，打开已经走到等锁；锁由测试占着，到了这一步才交登记，之后放锁让打开完成。
        await mkdir(join(root, BINDER_DIR), {recursive: true});
        await writeFile(join(root, BINDER_DIR, BINDER_MANIFEST), "<binder>");
        await mkdir(join(root, ".nbook", "locks"), {recursive: true});
        const held = await holdLock(join(root, ".nbook", "locks", WORLD_LOCK), () => undefined);
        if (!held.ok) throw new Error(held.detail);
        const events: string[] = [];
        host = createWorldHost(root, (input) => void events.push(input.event));
        host.setComponents(BUILTIN_COMPONENTS);
        const opening = host.ready();
        await waitUntil("宿主读到坏的活页夹清单", () => events.includes("canon.binder.invalid"));
        host.setTags([{plugin: "acme.cast", declaration: {id: "acme.cast.Gauge", title: "仪表", usage: "把一个数画成仪表。", looks: "一个圆形仪表。", example: "<Gauge />"}}]);
        await held.lock.release();
        const service = await opening;
        if ("code" in service) throw new Error(service.code);
        expect(service.tags().items.map((item) => item.id)).toEqual(["acme.cast.Gauge"]);
    });
});

describe("世界宿主：登记的插件记录种类（components.md 输出 26）", () => {
    const NOTE = {id: "acme.cast.note", declaration: {version: 1, label: "笔记", schema: {type: "object", properties: {text: {type: "string"}}, required: ["text"], additionalProperties: false}}};

    it("打开后到的登记换进世界并发 inputChanged 的 records；写入按它校验；撤掉后已存的照常读到、带 record-kind-unknown", async () => {
        const {host, service} = await opened();
        const seen: string[] = [];
        service.subscribe((event) => {
            if (event.kind === "inputChanged") seen.push(event.what);
        });
        host.setRecords([{plugin: "acme.cast", declaration: {...NOTE.declaration, id: NOTE.id}}]);
        await waitUntil("登记的记录种类换进世界", () => seen.includes("records"));
        const write = (after: unknown) => service.publish({requestId: `note-${String(service.status().version)}`, by: {kind: "author"}, what: "edit", title: "笔记", baseVersion: service.status().version, puts: [{ref: {kind: "record", id: "tmp:n"}, after}]} as never);
        expect(await write({id: "tmp:n", kind: NOTE.id, version: 1, data: {}})).toMatchObject({ok: false, failure: {code: "validation-failed"}});
        const created = await write({id: "tmp:n", kind: NOTE.id, version: 1, data: {text: "钟要拨慢"}});
        if (!created.ok) throw new Error(JSON.stringify(created.failure));

        seen.length = 0;
        host.setRecords([]);
        await waitUntil("登记的记录种类撤出世界", () => seen.includes("records"));
        const listed = service.records(NOTE.id);
        if (listed === "cursor-stale") throw new Error("cursor-stale");
        expect(listed.items.map((item) => item.diagnostic)).toEqual(["record-kind-unknown"]);
    });

    it("世界打开期间到的登记在打开后补交", async () => {
        await mkdir(join(root, BINDER_DIR), {recursive: true});
        await writeFile(join(root, BINDER_DIR, BINDER_MANIFEST), "<binder>");
        await mkdir(join(root, ".nbook", "locks"), {recursive: true});
        const held = await holdLock(join(root, ".nbook", "locks", WORLD_LOCK), () => undefined);
        if (!held.ok) throw new Error(held.detail);
        const events: string[] = [];
        host = createWorldHost(root, (input) => void events.push(input.event));
        host.setComponents(BUILTIN_COMPONENTS);
        const opening = host.ready();
        await waitUntil("宿主读到坏的活页夹清单", () => events.includes("canon.binder.invalid"));
        host.setRecords([{plugin: "acme.cast", declaration: {...NOTE.declaration, id: NOTE.id}}]);
        await held.lock.release();
        const service = await opening;
        if ("code" in service) throw new Error(service.code);
        expect(service.world.options.records?.byKind(NOTE.id)?.version).toBe(1);
    });
});

describe("世界宿主：模块的默认版式", () => {
    it("没写默认版式、写得超长的类型（第三方）由宿主补上通用字段表 <Fields module=\"…\" />；写了的照它的", async () => {
        host = createWorldHost(root, () => undefined);
        host.setComponents([
            ...BUILTIN_COMPONENTS,
            {id: "acme.cast.stats", label: "属性", namespace: "stats", version: 1, fields: [{id: "力量", label: "力量", kind: "number"}]},
            {id: "acme.cast.notes", label: "笔记", namespace: "notes", version: 1, fields: [{id: "内容", label: "内容", kind: "text"}], layout: "字".repeat(50_001)},
        ]);
        const service = await host.ready();
        if ("code" in service) throw new Error(service.code);
        const created = await service.editEntries({requestId: "layout-host", by: {kind: "author"}, what: "edit", title: "建", baseVersion: service.status().version, ops: [
            {op: "create", id: "tmp:a", entry: {name: "星瑕", kind: "人物", components: [{type: "acme.cast.stats"}, {type: "acme.cast.notes"}, {type: "nbook.canon.panel"}]}},
        ]});
        if (!created.ok) throw new Error(JSON.stringify(created.failure));
        const entry = created.ids["tmp:a"]!;
        const position = defaultPosition(service.world.options.order);
        const sourceOf = (namespace: string) => {
            const read = service.layout(entry, namespace, position, "actual");
            return read === null || typeof read === "string" || "unavailable" in read ? read : read.source;
        };
        expect(sourceOf("stats")).toBe('<Fields module="stats" />');
        expect(sourceOf("notes")).toBe('<Fields module="notes" />');
        expect(sourceOf("panel")).toBe("<PanelBoard />");
    });
});

/** 远程方法的调用上下文：这几个方法都不用它，只为满足签名（同 author-sign.test.ts）。 */
const methodContext = {
    signal: new AbortController().signal,
    ok: (value: unknown) => ({ok: true as const, value}),
    fail: (code: string, detail?: unknown) => ({ok: false as const, code, ...(detail === undefined ? {} : {detail})}),
} as unknown as RemoteMethodContext<(typeof canonWorldContract)["methods"]["status"]> & RemoteMethodContext<(typeof canonWorldContract)["methods"]["entry"]> & RemoteMethodContext<(typeof canonWorldContract)["methods"]["chapters"]> & RemoteMethodContext<(typeof canonWorldContract)["methods"]["tree"]> & RemoteMethodContext<(typeof canonWorldContract)["methods"]["acquireExclusive"]>;

describe("世界宿主：旧格式的日志（canon.project 输出 36）", () => {
    it("status 读得到格式、段与行，其余读写经远程入口得到 world-format-outdated，日志一个字节不变", async () => {
        const logDir = join(root, ".nbook", "world", "log");
        await mkdir(logDir, {recursive: true});
        const text = '{"format":2,"id":"r1","version":1}\n';
        await writeFile(join(logDir, "000001.jsonl"), text);
        host = createWorldHost(root, () => undefined);
        host.setComponents(BUILTIN_COMPONENTS);
        const remote = remoteWorld(host, {tokens: new Set(), views: new Set()});
        const status = await remote.methods.status({}, methodContext);
        expect(status).toMatchObject({ok: true, value: {state: "needs-conversion", outdated: {format: 2, segment: "000001.jsonl", line: 1}}});
        const outdated = {ok: false as const, code: "canon" as const, detail: {code: "world-format-outdated", format: 2, segment: "000001.jsonl", line: 1}};
        expect(await remote.methods.entry({id: "e1", mode: "actual"}, methodContext)).toEqual(outdated);
        expect(await remote.methods.chapters({}, methodContext)).toEqual(outdated);
        expect(await remote.methods.tree({parent: null}, methodContext)).toEqual(outdated);
        expect(await remote.methods.acquireExclusive({label: "记账"}, methodContext)).toEqual(outdated);
        expect(await readFile(join(logDir, "000001.jsonl"), "utf8")).toBe(text);
    });
});
