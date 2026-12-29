/**
 * 两页按打开时的 `focus` 定位（docs/specs/models/settings-pages.md 输出 18）：数据到了才取走；角色页滚到那个角色、聚焦它的模型选择框；
 * 服务商页的服务商 id 展开这家、聚焦密钥框，`add` 打开“接上一家”；认不出的取走后不动。数据经 Lab 场景同一份假远端（`fake-remote.ts`）。
 */

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, ref} from "vue";

import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {SAMPLE_LOGIN_PROVIDERS, SAMPLE_SNAPSHOT} from "nbook/plugins/models/web/lab/sample";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {createConnectPanel} from "../connect/panel-state";
import {createModelsStore} from "../models-store";
import {modelsCatalogs} from "../text";
import ProvidersPage from "./ProvidersPage.vue";
import RolesPage from "./RolesPage.vue";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
const stores: Array<{dispose(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    for (const store of stores.splice(0)) store.dispose();
    document.body.innerHTML = "";
});

/** 像设置窗口那样：等着的定位是一个值，取走即清空。 */
function pending(initial: string | null) {
    const focus = ref<string | null>(initial);
    const takeFocus = (): string | null => {
        const value = focus.value;
        focus.value = null;
        return value;
    };
    return {focus, takeFocus};
}

function render(page: typeof RolesPage | typeof ProvidersPage, focus: ReturnType<typeof pending>, snapshot = SAMPLE_SNAPSHOT) {
    const {remote} = createFakeModelsRemote(snapshot);
    const store = createModelsStore(remote);
    const connect = createConnectPanel({remote, clock: systemClock});
    stores.push(store, connect);
    const wrapper = mount(page as typeof ProvidersPage, {
        global,
        props: {store, ...(page === ProvidersPage ? {connect} : {}), writable: true, reportWriteFailure: () => undefined, focus: focus.focus.value, takeFocus: focus.takeFocus} as InstanceType<typeof ProvidersPage>["$props"],
        attachTo: document.body,
    });
    mounted.push(wrapper);
    return wrapper;
}

describe("打开设置时定位", () => {
    it("角色页：角色列表到了才取走，焦点落在那个角色的模型选择框上", async () => {
        const focus = pending("main");
        render(RolesPage, focus);
        await waitUntil("定位完", () => document.activeElement?.closest("[data-role-row]")?.getAttribute("data-role-row") === "main", {timeoutMs: 10_000});
        expect(focus.focus.value).toBeNull();
        // 行里有图标按钮、思考档下拉之后焦点仍在模型下拉上，不依赖控件的先后。
        expect(document.activeElement?.closest("[data-role-model]")).not.toBeNull();
    });

    it("角色页：认不出的角色取走后不动焦点", async () => {
        const focus = pending("nowhere");
        render(RolesPage, focus);
        await waitUntil("取走", () => focus.focus.value === null, {timeoutMs: 10_000});
        await flushPromises();
        expect(document.activeElement?.closest("[data-role-row]") ?? null).toBeNull();
    });

    // openai 还没有密钥，连接区自动展开；deepseek 存着密钥，定向聚焦时自动展开连接区并聚焦密钥框。
    for (const id of ["openai", "deepseek"]) it(`服务商页：服务商 id 选中这家、展开连接区并聚焦密钥框（${id}）`, async () => {
        const focus = pending(id);
        render(ProvidersPage, focus);
        await waitUntil("聚焦密钥框", () => document.activeElement?.closest("[data-key-input]") != null, {timeoutMs: 10_000});
        expect(document.querySelector(`[data-provider-detail='${id}']`)).not.toBeNull();
        expect(document.querySelector(`[data-provider-item='${id}'] [data-provider-toggle]`)?.getAttribute("aria-expanded")).toBe("true");
    });

    it("服务商页：用 ChatGPT 登录的服务商没有密钥框，聚焦登录按钮", async () => {
        const focus = pending("chatgpt-work");
        render(ProvidersPage, focus, {...SAMPLE_SNAPSHOT, providers: [...SAMPLE_LOGIN_PROVIDERS, ...SAMPLE_SNAPSHOT.providers]});
        await waitUntil("聚焦登录按钮", () => document.activeElement?.hasAttribute("data-login-start") === true, {timeoutMs: 10_000});
        expect(document.querySelector("[data-provider-detail='chatgpt-work']")).not.toBeNull();
    });

    it("服务商页：add 打开“接上一家”，焦点在第一个选项", async () => {
        const focus = pending("add");
        render(ProvidersPage, focus);
        await waitUntil("焦点在第一个选项", () => document.activeElement?.closest("[data-connect-provider]") != null, {timeoutMs: 10_000});
        expect(document.querySelector("[data-connect-leave]")).not.toBeNull();
    });

    it("服务商页：新建服务商的定位早于快照推送到达时，不在旧快照上提前吞掉 focus，等新快照推到后自动选中并聚焦登录按钮", async () => {
        const focus = pending(null);
        const {remote} = createFakeModelsRemote(SAMPLE_SNAPSHOT);
        const store = createModelsStore(remote);
        const connect = createConnectPanel({remote, clock: systemClock});
        stores.push(store, connect);
        const Host = defineComponent({
            setup: () => () => h(ProvidersPage, {
                store,
                connect,
                writable: true,
                reportWriteFailure: () => undefined,
                focus: focus.focus.value,
                takeFocus: focus.takeFocus,
            }),
        });
        const wrapper = mount(Host, {global, attachTo: document.body});
        mounted.push(wrapper);
        await waitUntil("初始快照已就绪", () => store.snapshot.value !== null, {timeoutMs: 10_000});

        // 模拟外部入口先传入新建服务商 id，而此时当前页面快照里还没有它：短窗口内 takeFocus 不被提前消费清空。
        focus.focus.value = "chatgpt";
        await flushPromises();
        expect(focus.focus.value).toBe("chatgpt");

        // 新服务商经远端添加并推来快照后，定向聚焦立刻完成。
        const added = await remote.addProvider({template: "chatgpt"});
        expect(added.ok).toBe(true);
        await waitUntil("新快照到达后聚焦登录按钮", () => document.activeElement?.hasAttribute("data-login-start") === true, {timeoutMs: 10_000});
        expect(focus.focus.value).toBeNull();
        expect(document.querySelector("[data-provider-detail='chatgpt']")).not.toBeNull();
    });

    it("服务商页：未知或已删的服务商 id 在有界窗口后自动取走清空，之后新增同名 id 服务商不会幽灵抢焦点或关掉添加面板", async () => {
        const focus = pending("chatgpt");
        const {remote} = createFakeModelsRemote(SAMPLE_SNAPSHOT);
        const store = createModelsStore(remote);
        const connect = createConnectPanel({remote, clock: systemClock});
        stores.push(store, connect);
        const Host = defineComponent({
            setup: () => () => h(ProvidersPage, {
                store,
                connect,
                writable: true,
                reportWriteFailure: () => undefined,
                focus: focus.focus.value,
                takeFocus: focus.takeFocus,
            }),
        });
        const wrapper = mount(Host, {global, attachTo: document.body});
        mounted.push(wrapper);

        // 快照里始终没有 chatgpt：有界超时后按输出 18 取走 focus 并什么都不做，默认仍停在第一家服务商。
        await waitUntil("未知服务商定位被有界消费", () => focus.focus.value === null, {timeoutMs: 5_000});
        expect(document.querySelector(`[data-provider-detail='${SAMPLE_SNAPSHOT.providers[0]!.id}']`)).not.toBeNull();

        // 用户随后点开“添加服务商”，哪怕后台此时新增了同名 chatgpt 服务商，也不会被旧定位幽灵抢焦点或强行关掉添加面板。
        focus.focus.value = "add";
        await waitUntil("打开添加服务商面板", () => document.querySelector("[data-connect-leave]") !== null, {timeoutMs: 10_000});
        expect(focus.focus.value).toBeNull();

        const added = await remote.addProvider({template: "chatgpt"});
        expect(added.ok).toBe(true);
        await flushPromises();
        expect(document.querySelector("[data-connect-leave]")).not.toBeNull();
        expect(document.querySelector("[data-provider-detail='chatgpt']")).toBeNull();
    });
});
