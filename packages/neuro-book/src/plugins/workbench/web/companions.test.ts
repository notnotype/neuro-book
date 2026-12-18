/**
 * 写作搭子贡献点（`workbench.companions`，w00066/t05）：真实内核的浏览器实例，拥有者插件用产品的贡献点校验与
 * `CompanionSlot`；提供方插件自己关闭激活作用域，走内核真实的撤回路径。挂载、属性与事件转发、加载失败在
 * `companions.dom.test.ts`。
 */

import {afterEach, describe, expect, it} from "bun:test";

import {defineComponent} from "vue";

import type {Application} from "@notnotype/nb-runtime/application";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {companionsPoint, WORKBENCH_COMPANIONS_POINT} from "../shared/companions";
import type {CompanionDeclaration} from "../shared/companions";
import type {WorkbenchCompanionImplementation} from "./contracts";
import {CompanionSlot} from "./companions";

import {createApplication} from "nbook/application";

const started: Application[] = [];

afterEach(async () => {
    for (const application of started.splice(0)) await application.stop();
});

const Sample = defineComponent({name: "SampleCompanion", render: () => null});

function provider(plugin: string, companions: Readonly<Record<string, CompanionDeclaration>>, contexts: Map<string, ActivationContext>, location: "browser" | "server" = "browser"): PluginDefinition {
    return {
        id: plugin,
        entries: [{
            id: "main",
            location,
            activationEvents: ["onStartup"],
            contributions: Object.entries(companions).map(([id, declaration]) => ({capability: WORKBENCH_COMPANIONS_POINT, id, declaration})),
            activate: (context) => {
                contexts.set(plugin, context);
                const implementation: WorkbenchCompanionImplementation = {load: async () => Sample};
                return {contributions: {[WORKBENCH_COMPANIONS_POINT]: Object.fromEntries(Object.keys(companions).map((id) => [id, implementation]))}};
            },
        }],
    };
}

async function start(plugins: ReadonlyArray<PluginDefinition>): Promise<{application: Application; slot: CompanionSlot}> {
    const holder: {slot: CompanionSlot | null} = {slot: null};
    const owner: PluginDefinition = {
        id: "test.owner",
        contributionPoints: [companionsPoint],
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            receives: [WORKBENCH_COMPANIONS_POINT],
            activate: (context) => {
                holder.slot = new CompanionSlot(context.signal);
                return {receivers: {[WORKBENCH_COMPANIONS_POINT]: holder.slot.receiver()}};
            },
        }],
    };
    const application = createApplication(
        {identity: {location: "browser", instanceId: "companions"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {plugins: [owner, ...plugins], requiredPlugins: ["test.owner"], gates: []},
    );
    started.push(application);
    await application.startup;
    return {application, slot: holder.slot!};
}

describe("写作搭子贡献点", () => {
    it("同一时刻只挂顺序最前的一个：先按 order 再按 id；加载经交付的实现取组件", async () => {
        const contexts = new Map<string, ActivationContext>();
        const {slot} = await start([
            provider("test.b", {"test.b.buddy": {order: 5}}, contexts),
            provider("test.a", {"test.a.buddy": {order: 5}, "test.a.first": {order: -1}}, contexts),
        ]);
        expect(slot.current.value?.id).toBe("test.a.first");
        expect(await slot.current.value!.load()).toBe(Sample);
        // 承载组件记下出错卸下的那个之后，它不再算可用（标题栏入口与打开消息视图的命令据此不再指望它）。
        expect(slot.available()).toBe(true);
        slot.markBroken("test.a.first");
        expect(slot.available()).toBe(false);
        expect(slot.current.value?.id).toBe("test.a.first");
    });

    it("顺序最前的撤下后换成下一个；全部撤下后没有搭子；撤回后旧的加载入口被内核拒绝", async () => {
        const contexts = new Map<string, ActivationContext>();
        const {slot} = await start([provider("test.a", {"test.a.buddy": {order: 1}}, contexts), provider("test.b", {"test.b.buddy": {order: 2}}, contexts)]);
        const stale = slot.current.value!;
        expect(stale.id).toBe("test.a.buddy");
        expect((await contexts.get("test.a")!.scope.parent!.close()).status).toBe("closed");
        expect(slot.current.value?.id).toBe("test.b.buddy");
        await expect(stale.load()).rejects.toThrow();
        expect((await contexts.get("test.b")!.scope.parent!.close()).status).toBe("closed");
        expect(slot.current.value).toBeNull();
    });

    it("id 要在自己的命名空间里；只接受浏览器入口；声明不认识的字段被拒", async () => {
        const contexts = new Map<string, ActivationContext>();
        const {application, slot} = await start([
            provider("test.a", {"test.a.same": {}}, contexts),
            provider("test.b", {"other.buddy": {}}, contexts),
            provider("test.c", {"test.c.extra": {extra: 1} as CompanionDeclaration}, contexts),
            provider("test.d", {"test.d.server": {}}, contexts, "server"),
        ]);
        expect(slot.current.value?.id).toBe("test.a.same");
        const validation = (id: string) => application.plugins.contribution(WORKBENCH_COMPANIONS_POINT, id).map((entry) => entry.validation);
        expect(validation("other.buddy")[0]).toMatchObject({status: "rejected", detail: "贡献 id 要以插件 id test.b 加“.”开头：other.buddy"});
        expect(validation("test.c.extra")[0]).toMatchObject({status: "rejected"});
        expect(validation("test.d.server")[0]).toMatchObject({status: "rejected", detail: `${WORKBENCH_COMPANIONS_POINT} 只接受浏览器入口的贡献`});
    });

    it("拥有者入口停止：搭子撤下", async () => {
        const contexts = new Map<string, ActivationContext>();
        const {application, slot} = await start([provider("test.a", {"test.a.buddy": {}}, contexts)]);
        expect(slot.current.value?.id).toBe("test.a.buddy");
        await application.stop();
        expect(slot.current.value).toBeNull();
    });
});
