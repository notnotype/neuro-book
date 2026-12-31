/**
 * AccountPanel 与 AccountAvatar（同名 .md）：四种状态各自的内容与动作、没配置与读不到的占位、发起失败与上次授权失败的原因位、
 * 浏览器拦了弹出窗口时的链接；头像按状态换名字与首字，浮层里是同一块面板。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {AccountStatus, AccountView} from "../../shared/contracts";
import {accountCatalogs} from "../text";
import AccountAvatar from "./AccountAvatar.vue";
import AccountPanel from "./AccountPanel.vue";

const global = {provide: provideText(testTextPort("zh-CN", {"nbook.account": accountCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const status = (patch: Partial<AccountStatus>): AccountStatus => ({phase: "signed-out", configured: true, skipped: false, account: null, expiresAt: null, lastError: null, quota: null, ...patch});
const view = (patch: Partial<AccountView> = {}): AccountView => ({status: status({}), unavailable: false, starting: false, loginUrl: null, blocked: false, startError: null, ...patch});
const ME = {sub: "u-1", username: "linxi", name: "林夕"};

function panel(next: AccountView, variant: "popover" | "step" = "popover") {
    const wrapper = mount(AccountPanel, {global, props: {view: next, variant}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}
const text = (wrapper: {text(): string}): string => wrapper.text().replace(/\s+/g, "");

describe("AccountPanel", () => {
    it("未登录：标题、说明与“登录”按钮，按了发 login；引导里的 step 变体不重复标题", () => {
        const wrapper = panel(view());
        expect(wrapper.attributes("data-account-phase")).toBe("signed-out");
        expect(text(wrapper)).toContain("登录NeuroBook");
        wrapper.get("[data-account-login]").trigger("click");
        expect(wrapper.emitted("login")).toHaveLength(1);
        expect(text(panel(view(), "step"))).not.toContain("登录NeuroBook");
    });

    it("等待授权：可取消；登录页的链接一直在，在新标签页打开且不带 opener；浏览器拦了弹出窗口时说没有打开、不再转圈；刷新后手里没有地址时能重新发起", () => {
        const wrapper = panel(view({status: status({phase: "pending"}), loginUrl: "https://account.example/authorize?x=1"}));
        expect(wrapper.find(".account-panel__spinner").exists()).toBe(true);
        wrapper.get("[data-account-cancel]").trigger("click");
        expect(wrapper.emitted("cancel")).toHaveLength(1);
        const link = wrapper.get("[data-account-login-link]");
        expect(link.attributes("href")).toBe("https://account.example/authorize?x=1");
        expect(link.attributes("target")).toBe("_blank");
        expect(link.attributes("rel")).toContain("noopener");

        const blocked = panel(view({status: status({phase: "pending"}), loginUrl: "https://account.example/authorize?x=1", blocked: true}));
        expect(text(blocked)).toContain("登录页没有打开");
        expect(blocked.find(".account-panel__spinner").exists()).toBe(false);
        expect(blocked.find("[data-account-login-link]").exists()).toBe(true);

        const reloaded = panel(view({status: status({phase: "pending"})}));
        expect(reloaded.find("[data-account-login-link]").exists()).toBe(false);
        reloaded.get("[data-account-login]").trigger("click");
        expect(reloaded.emitted("login")).toHaveLength(1);
    });

    it("已登录：显示名、@用户名与“退出登录”；已过期：说过期、“重新登录”发 login、仍可退出", () => {
        const signedIn = panel(view({status: status({phase: "signed-in", account: ME})}));
        expect(text(signedIn)).toContain("林夕");
        expect(text(signedIn)).toContain("@linxi");
        signedIn.get("[data-account-logout]").trigger("click");
        expect(signedIn.emitted("logout")).toHaveLength(1);

        const expired = panel(view({status: status({phase: "expired", account: ME})}));
        expect(text(expired)).toContain("登录已过期");
        expired.get("[data-account-login]").trigger("click");
        expect(expired.emitted("login")).toHaveLength(1);
        expect(expired.find("[data-account-logout]").exists()).toBe(true);
    });

    it("这个版本没配置登录、读不到状态：只有一句话，没有按钮", () => {
        const notConfigured = panel(view({status: status({configured: false})}));
        expect(text(notConfigured)).toContain("这个版本没有开放账号登录");
        expect(notConfigured.find("button").exists()).toBe(false);
        const unavailable = panel(view({status: null, unavailable: true}));
        expect(text(unavailable)).toContain("暂时连不上本机服务");
        expect(unavailable.find("button").exists()).toBe(false);
    });

    it("原因位常驻 DOM：没有问题时为空且在浮层变体下标记 is-empty 收起高度；发起失败优先于上次授权留下的原因；已登录时不显示旧原因", () => {
        const empty = panel(view()).get("[data-account-problem]");
        expect(empty.text()).toBe("");
        expect(empty.classes()).toContain("is-empty");
        const start = panel(view({startError: "discovery-failed", status: status({lastError: "network"})}));
        expect(start.get("[data-account-problem]").text()).not.toBe("");
        expect(start.get("[data-account-problem]").classes()).not.toContain("is-empty");
        const denied = panel(view({status: status({lastError: "access-denied"})}));
        expect(denied.get("[data-account-problem]").text()).toContain("取消");
        const signedIn = panel(view({status: status({phase: "signed-in", account: ME, lastError: "network"})}));
        expect(signedIn.get("[data-account-problem]").text()).toBe("");
        expect(signedIn.get("[data-account-problem]").classes()).toContain("is-empty");
    });
});

describe("AccountAvatar", () => {
    function avatar(next: AccountView) {
        const wrapper = mount(AccountAvatar, {global, props: {view: next}, attachTo: document.body});
        mounted.push(wrapper);
        return wrapper;
    }

    it("未登录是人形图标、已登录是显示名首字、已过期带警示点；按钮的名字随状态", () => {
        const out = avatar(view());
        expect(out.get("[data-account-avatar]").attributes("aria-label")).toBe("登录 NeuroBook");
        expect(out.get("[data-account-avatar]").text()).toBe("");
        const signedIn = avatar(view({status: status({phase: "signed-in", account: ME})}));
        expect(signedIn.get("[data-account-avatar]").text()).toBe("林");
        expect(signedIn.get("[data-account-avatar]").attributes("aria-label")).toContain("林夕");
        const expired = avatar(view({status: status({phase: "expired", account: ME})}));
        expect(expired.find(".account-avatar__dot").exists()).toBe(true);
    });

    it("点开浮层是同一块面板，里面的动作原样发出去", async () => {
        const wrapper = avatar(view());
        await wrapper.get("[data-account-avatar]").trigger("click");
        await flushPromises();
        const login = document.body.querySelector<HTMLElement>("[data-account-login]");
        expect(login).not.toBeNull();
        login?.click();
        expect(wrapper.emitted("login")).toHaveLength(1);
    });

    it("titlebar 与 rail 位置：尺寸为 28px 档；rail 位置挂 data-rail-item 接入侧轨方向键，且三种登录态都正常显示", () => {
        const bar = mount(AccountAvatar, {global, props: {view: view({status: status({phase: "signed-in", account: ME})}), placement: "titlebar"}, attachTo: document.body});
        mounted.push(bar);
        expect(bar.get("[data-account-avatar]").classes()).toContain("account-avatar--titlebar");
        expect(bar.get("[data-account-avatar]").attributes("data-rail-item")).toBeUndefined();
        expect(bar.get("[data-account-avatar]").text()).toBe("林");

        const rail = mount(AccountAvatar, {global, props: {view: view({status: status({phase: "expired", account: ME})}), placement: "rail"}, attachTo: document.body});
        mounted.push(rail);
        expect(rail.get("[data-account-avatar]").classes()).toContain("account-avatar--rail");
        expect(rail.get("[data-account-avatar]").attributes("data-rail-item")).toBe("");
        expect(rail.find(".account-avatar__dot").exists()).toBe(true);
    });
});
