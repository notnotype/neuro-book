/**
 * 用 ChatGPT 登录的服务商在“服务商与模型”页上（docs/specs/models/settings-pages.md 输出 23）：添加后详情里是登录块、没有密钥框与
 * 地址、协议；点登录交出授权地址给浏览器，打不开时显示成链接；登录中可以取消；已登录写账号、能退出；失效与失败写原因；额度用完给
 * “管理用量”。数据经 Lab 场景同一份假远端（`fake-remote.ts`，走 JSON 编解码）；登录、退出的服务端行为由 nb-models 的 chatgpt.test.ts 对假授权服务验。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import type {SnapshotProvider} from "@notnotype/nb-models/contract";
import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {SAMPLE_LOGIN_PROVIDERS, SAMPLE_SNAPSHOT} from "nbook/plugins/models/web/lab/sample";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {createModelsStore} from "../models-store";
import {modelsCatalogs} from "../text";
import ProvidersPage from "./ProvidersPage.vue";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: Array<{unmount(): void}> = [];
const stores: Array<{dispose(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    for (const store of stores.splice(0)) store.dispose();
    document.body.innerHTML = "";
});

/** 失败过一次的第三家：上一次登录被拒绝。 */
const DENIED: SnapshotProvider = {...SAMPLE_LOGIN_PROVIDERS[0]!, id: "chatgpt-denied", name: "ChatGPT（被拒）", key: {kind: "login", state: "signed-out", account: null, error: "denied", limited: false}};

async function render(opened: "opened" | "blocked") {
    const fake = createFakeModelsRemote({...SAMPLE_SNAPSHOT, providers: [...SAMPLE_LOGIN_PROVIDERS, DENIED, ...SAMPLE_SNAPSHOT.providers]});
    const store = createModelsStore(fake.remote);
    stores.push(store);
    const external: string[] = [];
    const reported: string[] = [];
    const wrapper = mount(ProvidersPage, {global, props: {store, writable: true, reportWriteFailure: (subject: string) => void reported.push(subject), openExternal: (href: string) => (external.push(href), opened)}, attachTo: document.body});
    mounted.push(wrapper);
    await waitUntil("服务商详情", () => document.querySelector("[data-provider-detail]") !== null, {timeoutMs: 10_000});
    return {store, external, fake, reported};
}
const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const loginState = (): string | null => document.querySelector("[data-login-state]")?.getAttribute("data-login-state") ?? null;
async function select(id: string): Promise<void> {
    query<HTMLButtonElement>(`[data-provider-rail-item='${id}']`).click();
    await waitUntil(`选中 ${id}`, () => document.querySelector(`[data-provider-detail='${id}']`) !== null, {timeoutMs: 10_000});
}

describe("用 ChatGPT 登录（输出 23）", () => {
    it("添加 ChatGPT：详情里是登录块，没有密钥框、地址与协议；点登录在浏览器里打开授权页，打不开时给链接，登录中可以取消", async () => {
        const {store, external} = await render("blocked");
        query<HTMLButtonElement>("[data-provider-add]").click();
        await waitUntil("添加窗口有 ChatGPT", () => document.querySelector("[data-add-provider='chatgpt']") !== null, {timeoutMs: 10_000});
        expect(query("[data-add-provider='chatgpt']").textContent).toContain("用订阅额度");
        query<HTMLButtonElement>("[data-add-provider='chatgpt']").click();
        await waitUntil("选中新服务商", () => document.querySelector("[data-provider-detail='chatgpt-2']") !== null, {timeoutMs: 10_000});
        expect(loginState()).toBe("signed-out");
        for (const selector of ["[data-key-input]", "[data-url-input]", "[data-api-select]"]) expect(document.querySelector(selector)).toBeNull();
        expect(query("[data-source-needs-key]").textContent).toContain("先登录");
        // 高级里只有代理：认证方式与请求头是定的。
        expect(query("[data-provider-advanced]").textContent).not.toContain("认证方式");
        query<HTMLButtonElement>("[data-provider-advanced]").click();
        await waitUntil("展开高级", () => document.querySelector("[data-proxy-select]") !== null, {timeoutMs: 10_000});
        expect(query("[data-provider-detail]").textContent).not.toContain("请求头");

        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        await waitUntil("授权页的链接", () => document.querySelector("[data-login-link]") !== null, {timeoutMs: 10_000});
        expect(external).toHaveLength(1);
        expect(query<HTMLAnchorElement>("[data-login-link]").href).toBe(external[0]);
        expect(query("[data-login-status]").textContent).toContain("在浏览器里完成登录");

        query<HTMLButtonElement>("[data-login-cancel]").click();
        await waitUntil("取消后回到没登录", () => loginState() === "signed-out", {timeoutMs: 10_000});
        expect(document.querySelector("[data-login-link]")).toBeNull();
        expect(store.snapshot.value?.providers.find((item) => item.id === "chatgpt-2")?.key).toMatchObject({kind: "login", state: "signed-out"});
    });

    it("浏览器打开了授权页：不给链接", async () => {
        const {external} = await render("opened");
        await select("chatgpt-denied");
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        await flushPromises();
        expect(external).toHaveLength(1);
        expect(document.querySelector("[data-login-link]")).toBeNull();
    });

    it("已登录：写账号、额度用完时给“管理用量”；退出登录后回到没登录", async () => {
        await render("opened");
        await select("chatgpt");
        expect(loginState()).toBe("signed-in");
        expect(query("[data-login-status]").textContent).toContain("writer@example.com");
        expect(query("[data-login-limited]").textContent).toContain("额度已用完");
        expect(query<HTMLAnchorElement>("[data-login-usage]").href).toBe("https://chatgpt.com/settings/usage");
        expect(document.querySelector("[data-login-start]")).toBeNull();
        query<HTMLButtonElement>("[data-login-logout]").click();
        await waitUntil("退出后没登录", () => loginState() === "signed-out", {timeoutMs: 10_000});
        expect(document.querySelector("[data-login-logout]")).toBeNull();
        expect(document.querySelector("[data-login-start]")).not.toBeNull();
    });

    it("登录失效与上次登录失败：写原因，按钮是“重新登录”或“用 ChatGPT 登录”；左栏标出这两家", async () => {
        await render("opened");
        expect(query("[data-provider-rail-item='chatgpt-work'] [data-provider-status]").getAttribute("data-provider-status")).toBe("error");
        expect(query("[data-provider-rail-item='chatgpt-denied'] [data-provider-status]").getAttribute("data-provider-status")).toBe("warning");
        await select("chatgpt-work");
        expect(loginState()).toBe("expired");
        expect(query("[data-login-status]").textContent).toContain("登录已失效");
        expect(query("[data-login-start]").textContent).toContain("重新登录");
        await select("chatgpt-denied");
        expect(query("[data-login-error]").textContent).toContain("没有同意授权");
        expect(query("[data-login-start]").textContent).toContain("用 ChatGPT 登录");
    });

    it("键盘操作：登录、取消是同一个按钮；登录成功后焦点到“退出登录”，退出后回到登录按钮", async () => {
        await render("opened");
        await select("chatgpt-denied");
        const button = query<HTMLButtonElement>("[data-login-start]");
        button.focus();
        button.click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        expect(document.activeElement).toBe(button);
        expect(button.hasAttribute("data-login-cancel")).toBe(true);
        // 假远端过 2.5 秒像用户点了同意那样变成已登录。
        await waitUntil("已登录", () => loginState() === "signed-in", {timeoutMs: 10_000});
        expect(document.activeElement).toBe(query("[data-login-logout]"));
        query<HTMLButtonElement>("[data-login-logout]").click();
        await waitUntil("退出后没登录", () => loginState() === "signed-out", {timeoutMs: 10_000});
        expect(document.activeElement).toBe(query("[data-login-start]"));
    });

    it("退出没能确认注销：写说明；再登录时去掉", async () => {
        const {fake} = await render("opened");
        fake.failRevoke(true);
        await select("chatgpt");
        query<HTMLButtonElement>("[data-login-logout]").click();
        await waitUntil("说明", () => document.querySelector("[data-login-notice]") !== null, {timeoutMs: 10_000});
        expect(query("[data-login-notice]").textContent).toContain("没能向 OpenAI 确认注销");
        expect(loginState()).toBe("signed-out");
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        expect(document.querySelector("[data-login-notice]")).toBeNull();
    });

    it("登录开不了：交给窗口通知，状态不变", async () => {
        const {fake, reported} = await render("opened");
        await select("chatgpt-denied");
        fake.failWrites(true);
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("通知", () => reported.length > 0, {timeoutMs: 10_000});
        expect(reported[0]).toContain("ChatGPT（被拒）");
        expect(loginState()).toBe("signed-out");
    });

    it("登录失效时取消登录：回到失效，账号还在", async () => {
        const {store} = await render("opened");
        await select("chatgpt-work");
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-login-cancel]").click();
        await waitUntil("回到失效", () => loginState() === "expired", {timeoutMs: 10_000});
        expect(store.snapshot.value?.providers.find((item) => item.id === "chatgpt-work")?.key).toMatchObject({state: "expired", account: "team@example.com"});
    });

    it("左栏标出额度用完；添加窗口里 ChatGPT 一行算已添加", async () => {
        await render("opened");
        expect(query("[data-provider-rail-item='chatgpt'] [data-provider-status]").getAttribute("data-provider-status")).toBe("error");
        expect(query("[data-provider-rail-item='chatgpt']").textContent).toContain("额度已用完");
        query<HTMLButtonElement>("[data-provider-add]").click();
        await waitUntil("添加窗口有 ChatGPT", () => document.querySelector("[data-add-provider='chatgpt']") !== null, {timeoutMs: 10_000});
        expect(query("[data-add-provider='chatgpt']").textContent).toContain("已添加");
    });
});
