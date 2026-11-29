/**
 * 世界宿主转交插件诊断的登记（world-host.ts 的 `registerDiagnostics`；docs/specs/canon/project.md 输出 34）：真实的宿主在临时项目里
 * 打开世界，订阅世界服务的事件。首次登记、同一插件再登记（替换）、注销各通知一次；替换不先注销，旧登记的停止函数之后调不起作用。
 * 另测登记的标签在世界打开期间到达时，打开后补交（docs/specs/canon/tags.md 输出 4）。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {WorldService} from "@notnotype/nb-canon/node";

import {BUILTIN_COMPONENTS} from "../shared/components";
import {BINDER_DIR, BINDER_MANIFEST} from "../shared/binder-files";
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
