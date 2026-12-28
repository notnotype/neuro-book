/**
 * 用 ChatGPT 登录的服务商在“服务商与模型”页上（docs/specs/models/settings-pages.md 输出 23）：从“接上一家”添加后详情里是登录块、
 * 没有密钥框与地址、接口格式；点登录交出授权地址给浏览器，打不开时显示成链接；登录中可以取消；已登录写账号、能退出；失效与失败写
 * 原因；额度用完给“管理用量”。数据经 Lab 场景同一份假远端（`fake-remote.ts`，走 JSON 编解码）；登录、退出的服务端行为由 nb-models 的
 * chatgpt.test.ts 对假授权服务验。
 */

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import type {SnapshotProvider} from "@notnotype/nb-models/contract";
import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {SAMPLE_LOGIN_PROVIDERS, SAMPLE_ROWS, SAMPLE_SNAPSHOT} from "nbook/plugins/models/web/lab/sample";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {createConnectPanel} from "../connect/panel-state";
import {createModelsStore} from "../models-store";
import type {ModelsRemote} from "../models-store";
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
const WITH_LOGINS = [...SAMPLE_LOGIN_PROVIDERS, DENIED, ...SAMPLE_SNAPSHOT.providers];

async function render(
    opened: "opened" | "blocked",
    providers: readonly SnapshotProvider[] = WITH_LOGINS,
    options: {readonly rows?: Parameters<typeof createFakeModelsRemote>[1]; readonly writable?: boolean; readonly wrap?: (remote: ModelsRemote) => ModelsRemote} = {},
) {
    const fake = createFakeModelsRemote({...SAMPLE_SNAPSHOT, providers: [...providers]}, options.rows);
    const remote = options.wrap === undefined ? fake.remote : options.wrap(fake.remote);
    const store = createModelsStore(remote);
    const connect = createConnectPanel({remote, clock: systemClock});
    stores.push(store, connect);
    const external: string[] = [];
    const reported: string[] = [];
    const wrapper = mount(ProvidersPage, {global, props: {store, connect, writable: options.writable ?? true, reportWriteFailure: (subject: string) => void reported.push(subject), openExternal: (href: string) => (external.push(href), opened)}, attachTo: document.body});
    mounted.push(wrapper);
    await waitUntil("名单或“接上一家”", () => document.querySelector("[data-provider-detail], [data-connect-page]") !== null, {timeoutMs: 10_000});
    return {store, external, fake, reported, wrapper};
}
const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const loginState = (): string | null => document.querySelector("[data-login-state]")?.getAttribute("data-login-state") ?? null;
/** 只剩这一家的详情：上一家收起的动画走完了。 */
const only = (id: string): boolean => [...document.querySelectorAll("[data-provider-detail]")].map((detail) => detail.getAttribute("data-provider-detail")).join() === id;
/** 展开一家；第一家打开页面时就展开着。 */
async function expand(id: string): Promise<void> {
    const toggle = query<HTMLButtonElement>(`[data-provider-item='${id}'] [data-provider-toggle]`);
    if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
    await waitUntil(`只剩 ${id} 的详情`, () => only(id), {timeoutMs: 10_000});
}
const rowStatus = (id: string): {tone: string | null; text: string} => {
    const status = query(`[data-provider-item='${id}'] [data-settings-disclosure-status]`);
    return {tone: status.getAttribute("data-tone"), text: status.textContent ?? ""};
};
/** “接上一家”→“别的接法”，等“ChatGPT 账号”那一行。 */
async function openOthers(): Promise<HTMLButtonElement> {
    if (document.querySelector("[data-connect-page]") === null) query<HTMLButtonElement>("[data-provider-add]").click();
    await waitUntil("别的接法", () => document.querySelector("[data-connect-others]") !== null, {timeoutMs: 10_000});
    query<HTMLButtonElement>("[data-connect-others]").click();
    await waitUntil("ChatGPT 一行能点", () => document.querySelector<HTMLButtonElement>("[data-connect-provider='openai-codex']")?.disabled === false, {timeoutMs: 10_000});
    return query<HTMLButtonElement>("[data-connect-provider='openai-codex']");
}

describe("用 ChatGPT 登录（输出 23）", () => {
    // 一家都没有时“接上一家”收不起来；有别家时点得开、点得走：两种都要走到详情。
    for (const [name, providers] of [["已经有别家", SAMPLE_SNAPSHOT.providers], ["一家都没有", []]] as const) it(`从“接上一家”添加（${name}）：展开新的一家、焦点在登录按钮，没有密钥框、地址与接口格式`, async () => {
        const {store} = await render("blocked", providers);
        const row = await openOthers();
        expect(row.textContent).toContain("套餐额度");
        row.click();
        await waitUntil("展开新服务商", () => only("chatgpt"), {timeoutMs: 10_000});
        await waitUntil("焦点在登录按钮", () => document.activeElement?.hasAttribute("data-login-start") === true, {timeoutMs: 10_000});
        expect(document.querySelector("[data-connect-page]")).toBeNull();
        expect(loginState()).toBe("signed-out");
        expect(store.snapshot.value?.providers.filter((provider) => provider.key.kind === "login")).toHaveLength(1);
        // 代理与模型名单直接可见，无需展开隐藏折叠区；点开代理项即可见代理下拉。
        expect(document.querySelector("[data-conn-attr='proxy']")).not.toBeNull();
        expect(document.querySelector("[data-conn-attr='auth']")).toBeNull();
        expect(document.querySelector("[data-conn-attr='headers']")).toBeNull();
        query<HTMLButtonElement>("[data-conn-attr='proxy']").click();
        await waitUntil("展开代理编辑", () => document.querySelector("[data-proxy-select]") !== null, {timeoutMs: 10_000});
        for (const selector of ["[data-key-input]", "[data-url-input]", "[data-api-select]", "[data-api-detect-start]"]) expect(document.querySelector(selector)).toBeNull();
        // 整个详情都不提密钥：没有模型时说的是登录后去取。
        expect(query("[data-provider-detail]").textContent).not.toContain("填好密钥");
        // 密钥怎么带与请求头是定的，不列。
        expect(query("[data-provider-detail]").textContent).not.toContain("密钥怎么带");
        expect(query("[data-provider-detail]").textContent).not.toContain("请求头");
        expect(query("[data-source-needs-key]").textContent).toContain("先登录");
    });

    it("添加过的：那一行写“已添加”，点了展开已有的那家，不再建一家", async () => {
        const {store} = await render("opened");
        await expand("deepseek");
        const row = await openOthers();
        expect(row.textContent).toContain("已添加");
        const before = store.snapshot.value?.providers.length;
        row.click();
        await waitUntil("展开已有的那家", () => only("chatgpt"), {timeoutMs: 10_000});
        expect(store.snapshot.value?.providers).toHaveLength(before!);
    });

    it("点登录在浏览器里打开授权页，打不开时给链接，登录中可以取消", async () => {
        const {store, external} = await render("blocked");
        await expand("chatgpt-denied");
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        await waitUntil("授权页的链接", () => document.querySelector("[data-login-link]") !== null, {timeoutMs: 10_000});
        expect(external).toHaveLength(1);
        expect(query<HTMLAnchorElement>("[data-login-link]").href).toBe(external[0]);
        expect(query("[data-login-status]").textContent).toContain("在浏览器里完成登录");

        query<HTMLButtonElement>("[data-login-cancel]").click();
        await waitUntil("取消后回到没登录", () => loginState() === "signed-out", {timeoutMs: 10_000});
        expect(document.querySelector("[data-login-link]")).toBeNull();
        expect(store.snapshot.value?.providers.find((item) => item.id === "chatgpt-denied")?.key).toMatchObject({kind: "login", state: "signed-out"});
    });

    it("浏览器打开了授权页：不给链接", async () => {
        const {external} = await render("opened");
        await expand("chatgpt-denied");
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        await flushPromises();
        expect(external).toHaveLength(1);
        expect(document.querySelector("[data-login-link]")).toBeNull();
    });

    it("已登录：写账号、额度用完时给“管理用量”；退出登录后回到没登录", async () => {
        await render("opened");
        await expand("chatgpt");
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

    it("登录失效与上次登录失败：写原因，按钮是“重新登录”或“用 ChatGPT 登录”", async () => {
        await render("opened");
        await expand("chatgpt-work");
        expect(loginState()).toBe("expired");
        expect(query("[data-login-status]").textContent).toContain("登录已失效");
        expect(query("[data-login-start]").textContent).toContain("重新登录");
        await expand("chatgpt-denied");
        expect(query("[data-login-error]").textContent).toContain("没有同意授权");
        expect(query("[data-login-start]").textContent).toContain("用 ChatGPT 登录");
    });

    it("行尾标出额度用完、登录失效与没登录", async () => {
        await render("opened");
        expect(rowStatus("chatgpt")).toEqual({tone: "error", text: expect.stringContaining("额度用完")});
        expect(rowStatus("chatgpt-work")).toEqual({tone: "error", text: expect.stringContaining("登录已失效")});
        expect(rowStatus("chatgpt-denied")).toEqual({tone: "warning", text: expect.stringContaining("还没有登录")});
    });

    it("键盘操作：登录、取消是同一个按钮；登录成功后焦点到“退出登录”，退出后回到登录按钮", async () => {
        await render("opened");
        await expand("chatgpt-denied");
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
        await expand("chatgpt");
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
        await expand("chatgpt-denied");
        fake.failWrites(true);
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("通知", () => reported.length > 0, {timeoutMs: 10_000});
        expect(reported[0]).toContain("ChatGPT（被拒）");
        expect(loginState()).toBe("signed-out");
    });

    it("登录失效时取消登录：回到失效，账号还在", async () => {
        const {store} = await render("opened");
        await expand("chatgpt-work");
        query<HTMLButtonElement>("[data-login-start]").click();
        await waitUntil("登录中", () => loginState() === "pending", {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-login-cancel]").click();
        await waitUntil("回到失效", () => loginState() === "expired", {timeoutMs: 10_000});
        expect(store.snapshot.value?.providers.find((item) => item.id === "chatgpt-work")?.key).toMatchObject({state: "expired", account: "team@example.com"});
    });

    it("登录型服务商拉取名单鉴权失败：写“拉取失败：登录已失效”（不写“密钥被拒绝”），旁给“重新登录”直达按钮；模型单价写“订阅包含”且保留套餐额度提示", async () => {
        const authFailed: SnapshotProvider = {
            ...SAMPLE_LOGIN_PROVIDERS[0]!,
            id: "chatgpt-source-auth",
            name: "ChatGPT（拉取鉴权失败）",
            key: {kind: "login", state: "expired", account: "writer@example.com", error: null, limited: false},
            source: {state: "none", refreshing: false, checkedAt: null, error: {reason: "auth", message: "401 unauthorized"}},
        };
        const {external} = await render("blocked", [authFailed], {rows: {rows: {...SAMPLE_ROWS, "chatgpt-source-auth": SAMPLE_ROWS.openai!}}});
        await expand("chatgpt-source-auth");
        const alert = query("[data-conn-alert]");
        expect(alert.textContent).toContain("拉取失败：登录已失效");
        expect(alert.textContent).not.toContain("密钥被拒绝");
        expect(document.querySelector("[data-login-hint]")).not.toBeNull();

        const relogin = query<HTMLButtonElement>("[data-conn-relogin]");
        expect(relogin.textContent).toContain("重新登录");
        relogin.click();
        await waitUntil("点重新登录发起登录", () => external.length === 1 && loginState() === "pending", {timeoutMs: 10_000});

        // 取消登录以免影响后续，并无条件核对模型行单价列写“订阅包含”。
        query<HTMLButtonElement>("[data-login-cancel]").click();
        await waitUntil("回到失效", () => loginState() === "expired", {timeoutMs: 10_000});
        await waitUntil("模型行渲染", () => document.querySelectorAll("[data-model-price]").length > 0, {timeoutMs: 10_000});
        const prices = [...document.querySelectorAll("[data-model-price]")].map((el) => el.textContent?.trim());
        expect(prices.length).toBeGreaterThan(0);
        expect(prices.every((price) => price === "订阅包含")).toBe(true);
    });

    it("F8：单作品只读态下，ChatGPT 处于登录中时“取消登录”按钮禁用且点击绝不发出 cancelLogin", async () => {
        const pendingLogin: SnapshotProvider = {
            ...SAMPLE_LOGIN_PROVIDERS[0]!,
            id: "chatgpt-pending",
            name: "ChatGPT（登录中）",
            key: {kind: "login", state: "pending", account: null, error: null, limited: false},
        };
        const cancelCalls: string[] = [];
        await render("opened", [pendingLogin], {
            writable: false,
            wrap: (remote) => ({
                ...remote,
                cancelLogin: async (input) => {
                    cancelCalls.push(input.provider);
                    return remote.cancelLogin(input);
                },
            }),
        });
        await expand("chatgpt-pending");
        const cancelButton = query<HTMLButtonElement>("[data-login-cancel]");
        expect(cancelButton.disabled).toBe(true);
        cancelButton.click();
        await flushPromises();
        expect(cancelCalls).toEqual([]);
        expect(loginState()).toBe("pending");
    });
});
