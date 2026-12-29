/**
 * ConnectPanel（同名 .md，docs/specs/models/connect.md 输出 1 到 4、6、9）：真实的面板状态，远程合同用内存替身（Lab 的 fake-remote），
 * 经组件的按键与点击走各页。连接本身（真实服务端）在 panel-state.test.ts 与 connector.test.ts。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {shallowRef} from "vue";
import {afterEach, describe, expect, it, vi} from "vitest";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {SAMPLE_SNAPSHOT} from "nbook/plugins/models/web/lab/sample";

import type {ExternalAgentRow} from "../../../shared/contracts";
import {MODELS_TEXT_NAMESPACE} from "../../../shared/text";
import {modelsCatalogs} from "../../text";
import ConnectPanel from "./ConnectPanel.vue";
import {createConnectPanel} from "../../connect/panel-state";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

async function render(options: {readonly silentWindows?: boolean} = {}) {
    const fake = createFakeModelsRemote({providers: [], roles: SAMPLE_SNAPSHOT.roles.map((role) => ({...role, model: null, status: "unbound" as const})), catalog: SAMPLE_SNAPSHOT.catalog}, options);
    const panel = createConnectPanel({remote: fake.remote, clock: systemClock});
    const wrapper = mount(ConnectPanel, {global, props: {panel}, attachTo: document.body});
    mounted.push(wrapper);
    await vi.waitFor(() => expect(document.querySelector("[data-connect-provider='deepseek']")).not.toBeNull(), {timeout: 15_000});
    return {wrapper, panel};
}
const page = (): string | null => document.querySelector("[data-connect-page]")?.getAttribute("data-connect-page") ?? null;
const press = async (key: string): Promise<void> => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
    await flushPromises();
};
const type = async (selector: string, value: string): Promise<void> => {
    const input = document.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
};

describe("接上模型面板", () => {
    it("别的接法：没有外部 Agent 时不分组；有时分两组，点一家原地检测，装好、登录、开始聊各一步（输出 18）", async () => {
        const {wrapper} = await render();
        document.querySelector<HTMLButtonElement>("[data-connect-others]")!.click();
        await vi.waitFor(() => expect(page()).toBe("all"));
        expect(document.body.textContent).not.toContain("接进 NeuroBook");

        const row = shallowRef<ExternalAgentRow>({id: "codex", name: "Codex", template: "openai-codex", state: "unknown", note: null});
        const calls: string[] = [];
        const call = (name: string) => (id: string) => void calls.push(`${name}:${id}`);
        await wrapper.setProps({external: {rows: () => [row.value], detect: call("detect"), install: call("install"), signIn: call("sign-in"), start: call("start")}});
        expect(document.body.textContent).toContain("接进 NeuroBook");
        document.querySelector<HTMLButtonElement>("[data-connect-provider='external:codex']")!.click();
        await vi.waitFor(() => expect(page()).toBe("external"));
        await vi.waitFor(() => expect(calls).toEqual(["detect:codex"]));

        const click = async (state: ExternalAgentRow["state"], target: string): Promise<void> => {
            row.value = {...row.value, state};
            const button = await vi.waitFor(() => {
                const found = document.querySelector<HTMLButtonElement>(`[data-external-setup='${state}'] [${target}]`);
                expect(found).not.toBeNull();
                return found!;
            });
            button.click();
        };
        await click("missing", "data-external-install");
        await click("signed-out", "data-external-sign-in");
        await click("ready", "data-external-start");
        expect(calls).toEqual(["detect:codex", "install:codex", "sign-in:codex", "start:codex"]);

        document.querySelector<HTMLButtonElement>("[data-connect-back]")!.click();
        await vi.waitFor(() => expect(page()).toBe("all"));
    });

    it("选一家：推荐 DeepSeek 与常用四家里能加的、“别的接法”；没有核实过的话不出现（输出 1）", async () => {
        await render();
        expect(document.querySelector("[data-connect-provider='deepseek']")!.textContent).toContain("推荐");
        expect(document.body.textContent).not.toContain("够用很久");
        expect(document.querySelector("[data-connect-others]")).not.toBeNull();
    });

    it("点一家到填密钥：焦点在密钥框，接上按钮在没填时停用，填了能点；Esc 回到选一家，再 Esc 发 leave（输出 2、4、9）", async () => {
        const {wrapper} = await render();
        document.querySelector<HTMLButtonElement>("[data-connect-provider='deepseek']")!.click();
        await vi.waitFor(() => expect(page()).toBe("key"));
        await vi.waitFor(() => expect(document.activeElement?.hasAttribute("data-connect-key")).toBe(true));
        const submit = document.querySelector<HTMLButtonElement>("[data-connect-submit]")!;
        expect(submit.disabled).toBe(true);
        await type("[data-connect-key]", "sk-test");
        expect(submit.disabled).toBe(false);
        expect(document.querySelector("[data-connect-key-link]")?.getAttribute("href")).toBe("https://platform.deepseek.com/api_keys");
        await press("Escape");
        expect(page()).toBe("pick");
        expect(wrapper.emitted("leave")).toBeUndefined();
        document.querySelector<HTMLElement>("[data-connect-back]")!.focus();
        await press("Escape");
        expect(wrapper.emitted("leave")).toHaveLength(1);
    });

    it("别的接法：搜索按别名命中，没有命中时写没有这一家并给出中转站（输出 3）", async () => {
        await render();
        document.querySelector<HTMLButtonElement>("[data-connect-others]")!.click();
        await vi.waitFor(() => expect(page()).toBe("all"));
        await type("[data-connect-search]", "没有这家");
        expect(document.body.textContent).toContain("没有“没有这家”");
        expect(document.querySelector("[data-connect-provider='relay']")).not.toBeNull();
        const chatgpt = document.querySelector<HTMLButtonElement>("[data-connect-provider='openai-codex']");
        expect(chatgpt).toBeNull();
        await type("[data-connect-search]", "");
        expect(document.querySelector<HTMLButtonElement>("[data-connect-provider='openai-codex']")!.disabled).toBe(true);
        // 要登录的 ChatGPT 模板不收密钥，不当成能填密钥的一家列出来。
        expect(document.querySelector("[data-connect-provider='openai']")).not.toBeNull();
        expect(document.querySelector("[data-connect-provider='chatgpt']")).toBeNull();
    });

    it("别的接法：宿主接得住登录时“ChatGPT 账号”能点，点了发 sign-in、留在这一页（输出 3）", async () => {
        const {wrapper} = await render();
        await wrapper.setProps({chatgpt: {added: false}});
        document.querySelector<HTMLButtonElement>("[data-connect-others]")!.click();
        await vi.waitFor(() => expect(page()).toBe("all"));
        const chatgpt = document.querySelector<HTMLButtonElement>("[data-connect-provider='openai-codex']")!;
        expect(chatgpt.disabled).toBe(false);
        chatgpt.click();
        await flushPromises();
        expect(wrapper.emitted("sign-in")).toHaveLength(1);
        expect(page()).toBe("all");
    });

    it("中转站：地址与密钥都填了才能点；更多里收起时不可聚焦（输出 4、5）", async () => {
        const {panel} = await render();
        await panel.choose("relay");
        await flushPromises();
        const submit = document.querySelector<HTMLButtonElement>("[data-connect-submit]")!;
        await type("[data-connect-key]", "sk-test");
        expect(submit.disabled).toBe(true);
        await type("[data-connect-url]", "https://relay.example.com/v1");
        expect(submit.disabled).toBe(false);
        expect(document.querySelector("#connect-more")!.hasAttribute("inert")).toBe(true);
        document.querySelector<HTMLButtonElement>("[data-connect-more-toggle]")!.click();
        await flushPromises();
        expect(document.querySelector("#connect-more")!.hasAttribute("inert")).toBe(false);
    });

    it("不知道一次能读多少：失败说明里当场能填，敲字时说明不收、读不懂的数停用按钮并说原因；填好再点就连上（输出 10）", async () => {
        const {wrapper, panel} = await render({silentWindows: true});
        const opened: string[] = [];
        await wrapper.setProps({openSettings: () => opened.push("settings")});
        await panel.choose("relay");
        await type("[data-connect-url]", "https://relay.example.com/v1");
        await type("[data-connect-key]", "sk-test");
        const submit = () => document.querySelector<HTMLButtonElement>("[data-connect-submit]")!;
        submit().click();
        await vi.waitFor(() => expect(panel.view.value.failure).toBe("window"), {timeout: 15_000});
        await flushPromises();
        expect(submit().textContent).toContain("接着连");
        expect(submit().disabled).toBe(true);
        expect(submit().title).toBe("先填上一次能读多少");

        await type("[data-connect-failure-window]", "很多");
        expect(document.querySelector("[data-connect-failure-window]")!.getAttribute("aria-invalid")).toBe("true");
        expect(submit().disabled).toBe(true);
        await type("[data-connect-failure-window]", "128K");
        expect(document.querySelector("[data-connect-failure-window]")).not.toBeNull();
        expect(submit().disabled).toBe(false);
        document.querySelector<HTMLButtonElement>("[data-connect-settings]")!.click();
        expect(opened).toEqual(["settings"]);
        submit().click();
        await vi.waitFor(() => expect(page()).toBe("pick-model"), {timeout: 15_000});
        expect(panel.view.value.chosen).toMatchObject({contextWindow: 128_000});
    });
});
