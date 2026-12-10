/**
 * 站点外壳（`SiteShell.vue`）：装起整个站点（`testing/site-harness.ts`），以管理员或普通用户打开。断言左栏导航有哪几组、哪几项、
 * 当前页标在哪一项、在账号的各节与管理面板的各页之间走时外壳不重建，与左下角账号菜单的外观、退出登录。没有页面级横向滚动、
 * 内容区的高度、手机宽时导航变成顶上一排要真实布局，在 `e2e/dashboard.e2e.ts` 与 `e2e/account.e2e.ts`；菜单与按钮同宽、
 * 内容区在宽窗口里居中、首帧的明暗在 `e2e/admin-lists.e2e.ts` 与 `e2e/login.e2e.ts`。
 */

import {IDENTITY_PATHS} from "@notnotype/nb-site-identity-contract/constants";
import {afterEach, describe, expect, it, vi} from "vitest";

import zhCN from "../locales/zh-CN.json";
import {APPEARANCE_KEY} from "../host/storage";
import {feedbackHandlers, publishedDetail, surveyDetail} from "../testing/feedback-answers";
import {inboxHandlers} from "../testing/inbox-answers";
import {cleanUp, failure, identityUrl, menuClosed, nextTask, openMenu, openSubmenu, pressEscape, radioStates, settledAt, startAt, stopKeepingStorage} from "../testing/site-harness";
import {loadAdminNav} from "./shell-chunks";
import type {Handler, Harness} from "../testing/site-harness";
import adminZhCN from "./admin/locales/zh-CN.json";

const LOGOUT = identityUrl(IDENTITY_PATHS.logout);

afterEach(cleanUp);

const ACCOUNT_NAV = [
    {id: "profile", path: "/account/profile", title: zhCN.account.profile.title},
    {id: "security", path: "/account/security", title: zhCN.account.security.title},
    {id: "sessions", path: "/account/sessions", title: zhCN.account.sessions.title},
    {id: "invites", path: "/account/invites", title: zhCN.account.invites.title},
    {id: "apps", path: "/account/apps", title: zhCN.account.apps.title},
] as const;

const ADMIN_NAV = [
    {route: "admin-dashboard", path: "/admin", title: adminZhCN.admin.dashboard.title},
    {route: "admin-surveys", path: "/admin/surveys", title: adminZhCN.admin.surveys.title},
    {route: "admin-reports", path: "/admin/reports", title: adminZhCN.admin.reports.title},
    {route: "admin-messages", path: "/admin/messages", title: adminZhCN.admin.messages.title},
    {route: "admin-users", path: "/admin/users", title: adminZhCN.admin.users.title},
    {route: "admin-codes", path: "/admin/codes", title: adminZhCN.admin.codes.title},
    {route: "admin-clients", path: "/admin/clients", title: adminZhCN.admin.clients.title},
    {route: "admin-audit", path: "/admin/audit", title: adminZhCN.admin.audit.title},
] as const;

/** 账号页进页要取的四份列表：都回空的。 */
const EMPTY_LISTS: Readonly<Record<string, Handler>> = Object.fromEntries(
    [IDENTITY_PATHS.meSessions, IDENTITY_PATHS.meIdentities, IDENTITY_PATHS.meInviteCodes, IDENTITY_PATHS.meGrants].map((path) => [`GET ${identityUrl(path)}`, () => Response.json({items: []})]),
);

async function openAs(role: "admin" | "user", path: string, page: string, handlers: Readonly<Record<string, Handler>> = {}): Promise<Harness> {
    const harness = startAt(path, {session: {role, consentRequired: false}, handlers: {...EMPTY_LISTS, ...handlers}});
    await settledAt(harness, path, page);
    return harness;
}

const openAdmin = (path: string, page: string, handlers?: Readonly<Record<string, Handler>>): Promise<Harness> => openAs("admin", path, page, handlers);

function shell(harness: Harness): HTMLElement {
    const found = harness.target.querySelector<HTMLElement>("[data-site-shell]");
    if (found === null) throw new Error("没有站点外壳");
    return found;
}

/** 左栏的组：组名（普通用户不写）与各项的字和地址。 */
async function groups(harness: Harness): Promise<{name: string | undefined; items: {text: string | undefined; href: string | null}[]}[]> {
    if (harness.site.account.state.value.kind === "signed-in" && harness.site.account.state.value.me.role === "admin") {
        await vi.waitFor(() => expect(shell(harness).querySelector('[data-site-nav-group="admin"]')).not.toBeNull());
    } else {
        // “管理”一组是异步组件：不是管理员时也先等它的块到了、再让出两轮任务，它要是被错画出来这时已经在了，下面的“没有”才不空过。
        await loadAdminNav();
        await nextTask();
        await nextTask();
    }
    return [...shell(harness).querySelectorAll<HTMLElement>("nav [data-site-nav-group]")].map((group) => ({
        name: group.querySelector("[data-nb-site-nav-group-title]")?.textContent?.trim(),
        items: [...group.querySelectorAll<HTMLAnchorElement>("a")].map((link) => ({text: link.textContent?.trim(), href: link.getAttribute("href")})),
    }));
}

/** 标成当前页（`aria-current="page"`）的导航项：账号的节名或管理面板的路由名。 */
function current(harness: Harness): string[] {
    return [...shell(harness).querySelectorAll<HTMLAnchorElement>('nav a[aria-current="page"]')].map((link) => link.dataset.siteAccountNav ?? link.dataset.siteAdminNav ?? "");
}

function navLink(harness: Harness, key: string): HTMLAnchorElement {
    const found = shell(harness).querySelector<HTMLAnchorElement>(`nav a[data-site-account-nav="${key}"], nav a[data-site-admin-nav="${key}"]`);
    if (found === null) throw new Error(`左栏没有 ${key}`);
    return found;
}

/** 打开左下角的账号菜单，回菜单项。 */
async function openUserMenu(harness: Harness): Promise<HTMLElement[]> {
    await openMenu(shell(harness).querySelector<HTMLElement>("[data-site-shell-menu]")!);
    return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

describe("导航", () => {
    it("管理员：上面“我的账号”五项、下面“管理”八项，各指向自己的页；当前页那一项标成当前", async () => {
        const harness = await openAdmin("/admin", "admin-dashboard");
        expect(await groups(harness)).toEqual([
            {name: zhCN.account.group, items: ACCOUNT_NAV.map(({title, path}) => ({text: title, href: path}))},
            {name: adminZhCN.admin.nav, items: ADMIN_NAV.map(({title, path}) => ({text: title, href: path}))},
        ]);
        expect(current(harness)).toEqual(["admin-dashboard"]);
        expect(shell(harness).querySelector("nav")?.getAttribute("aria-label")).toBe(zhCN.shell.nav);
    });

    it("普通用户：只有账号五项，不写组名，没有管理面板的项", async () => {
        const harness = await openAs("user", "/account/sessions", "account");
        expect(await groups(harness)).toEqual([{name: undefined, items: ACCOUNT_NAV.map(({title, path}) => ({text: title, href: path}))}]);
        expect(current(harness)).toEqual(["sessions"]);
    });

    it("/account 跳到资料，查询参数照带；带着原来一页到底时的锚点跳到那一节；节名写成大写是没有这一页", async () => {
        const session = {role: "user" as const, consentRequired: false};
        const redirected = startAt("/account?x=1", {session, handlers: EMPTY_LISTS});
        await settledAt(redirected, "/account/profile?x=1", "account");
        expect(current(redirected)).toEqual(["profile"]);
        cleanUp();

        const anchored = startAt("/account#sessions", {session, handlers: EMPTY_LISTS});
        await settledAt(anchored, "/account/sessions", "account");
        expect(anchored.site.router.currentRoute.value.hash).toBe("");
        expect(current(anchored)).toEqual(["sessions"]);
        cleanUp();

        await settledAt(startAt("/account/Security", {session, handlers: EMPTY_LISTS}), "/account/Security", "not-found");
    });

    it("在管理面板的各页与账号的各节之间点来点去：当前项跟着换，外壳不重建", async () => {
        const harness = await openAdmin("/admin", "admin-dashboard", inboxHandlers({reports: [], messages: []}));
        const before = shell(harness);

        for (const {route, path} of ADMIN_NAV.slice(1)) {
            navLink(harness, route).click();
            await settledAt(harness, path, route);
            expect(current(harness)).toEqual([route]);
            expect(shell(harness)).toBe(before);
        }
        for (const {id, path} of ACCOUNT_NAV) {
            navLink(harness, id).click();
            await settledAt(harness, path, "account");
            expect(current(harness)).toEqual([id]);
            // 第一次进账号页要等列表取到、“正在载入”淡出，路由停下时这一节可能还没画。
            await vi.waitFor(() => expect(harness.target.querySelector(`[data-site-account-section="${id}"]`)).not.toBeNull());
            expect(shell(harness)).toBe(before);
        }

        navLink(harness, "admin-dashboard").click();
        await settledAt(harness, "/admin", "admin-dashboard");
        expect(current(harness)).toEqual(["admin-dashboard"]);
        expect(shell(harness)).toBe(before);
    });

    it("内容区在路径变了时回到顶上（换页、账号里换节、同一页换一份问卷），只改查询参数时留在原处", async () => {
        const handlers = feedbackHandlers({surveys: [{detail: publishedDetail("live-1"), responses: []}, {detail: publishedDetail("live-2"), responses: []}], otherPublished: 0});
        const harness = await openAdmin("/admin/users", "admin-users", handlers);
        const main = shell(harness).querySelector<HTMLElement>("main")!;
        const goFrom300 = async (path: string): Promise<void> => {
            main.scrollTop = 300;
            await harness.site.router.push(path);
        };
        const backAtTop = (): Promise<void> => vi.waitFor(() => expect(main.scrollTop, harness.site.router.currentRoute.value.fullPath).toBe(0));
        const stays = async (path: string): Promise<void> => {
            await goFrom300(path);
            await nextTask();
            expect(main.scrollTop, path).toBe(300);
        };

        await stays("/admin/users?q=a");
        await goFrom300("/admin/surveys/live-1");
        await backAtTop();
        await settledAt(harness, "/admin/surveys/live-1", "admin-survey");
        await goFrom300("/admin/surveys/live-2");
        await backAtTop();
        await goFrom300("/account/profile");
        await backAtTop();
        // 账号页的列表取到、各节画出来之后换节才有过渡。
        await vi.waitFor(() => expect(harness.target.querySelector('[data-site-account-section="profile"]')).not.toBeNull());
        await settledAt(harness, "/account/profile", "account");
        await goFrom300("/account/security");
        await backAtTop();
    });

    it("只改查询参数不欠着一次回顶：之后同一节里换内容（列表失败后重试），内容区仍在原处", async () => {
        let attempts = 0;
        const harness = await openAs("user", "/account/sessions", "account", {
            [`GET ${identityUrl(IDENTITY_PATHS.meSessions)}`]: () => {
                attempts += 1;
                return attempts === 1 ? failure({error: {code: "unavailable"}}, 503) : Response.json({items: []});
            },
        });
        const retry = await vi.waitFor(() => {
            const found = harness.target.querySelector<HTMLElement>("[data-site-account-failed] button");
            expect(found).not.toBeNull();
            return found!;
        });
        const main = shell(harness).querySelector<HTMLElement>("main")!;
        await vi.waitFor(() => expect(harness.target.querySelector("[data-nb-site-transitioning]")).toBeNull());
        main.scrollTop = 300;
        await harness.site.router.push("/account/sessions?x=1");

        retry.click();
        await vi.waitFor(() => expect(harness.target.querySelector('[data-site-account-section="sessions"]')).not.toBeNull());
        await vi.waitFor(() => expect(harness.target.querySelector("[data-nb-site-transitioning]")).toBeNull());
        expect(main.scrollTop).toBe(300);
    });

    it("问卷的出题页与结果页：左栏标成当前的是“问卷”", async () => {
        const handlers = feedbackHandlers({surveys: [{detail: surveyDetail("draft-1"), responses: []}, {detail: publishedDetail("live-1"), responses: []}], otherPublished: 0});
        const harness = await openAdmin("/admin/surveys/draft-1/edit", "admin-survey-edit", handlers);
        expect(current(harness)).toEqual(["admin-surveys"]);
        await harness.site.router.push("/admin/surveys/live-1");
        await settledAt(harness, "/admin/surveys/live-1", "admin-survey");
        expect(current(harness)).toEqual(["admin-surveys"]);
    });
});

describe("用户菜单", () => {
    it("写着当前用户的用户名、头像首字取显示名；菜单里只有外观与退出登录，中间隔一道线", async () => {
        const harness = await openAdmin("/admin/users", "admin-users");
        const trigger = shell(harness).querySelector<HTMLButtonElement>("[data-site-shell-menu]")!;
        // 显示名是 Alice，用户名是 alice：首字大写说明取的是显示名。
        expect(trigger.textContent?.replace(/\s+/gu, "")).toBe("Aalice");
        expect(trigger.getAttribute("aria-label")).toBe(zhCN.account.menu.replace("{{username}}", "alice"));

        const items = await openUserMenu(harness);
        expect(items.map((item) => item.textContent?.trim())).toEqual([zhCN.account.appearance.title, zhCN.account.signOut]);
        expect(document.body.querySelectorAll('[role="menu"] [role="separator"]').length).toBe(1);
    });

    it("退出登录：结束会话，回到首页的登录表单", async () => {
        const harness = await openAdmin("/admin/users", "admin-users", {
            [`POST ${LOGOUT}`]: (_body, server) => {
                server.session = undefined;
                return Response.json({});
            },
        });
        const items = await openUserMenu(harness);
        items[1]!.click();

        await settledAt(harness, "/", "home");
        expect(harness.requests.filter((request) => request.method !== "GET")).toEqual([{method: "POST", path: LOGOUT, body: undefined}]);
        expect(harness.site.account.state.value).toEqual({kind: "anonymous"});
    });

    it("退出登录没成：留在这一页，菜单上方写原因", async () => {
        const harness = await openAdmin("/admin/users", "admin-users", {[`POST ${LOGOUT}`]: () => failure({error: {code: "unavailable"}}, 503)});
        const items = await openUserMenu(harness);
        items[1]!.click();

        await vi.waitFor(() => expect(shell(harness).querySelector("nav")?.textContent).toContain(zhCN.errors.identity.unavailable));
        expect(harness.site.router.currentRoute.value.path).toBe("/admin/users");
    });
});

describe("外观", () => {
    const APPEARANCE = zhCN.account.appearance;
    const trigger = (harness: Harness): HTMLElement => shell(harness).querySelector<HTMLElement>("[data-site-shell-menu]")!;

    it("子菜单是跟随系统、亮色、暗色，当前的打勾；选暗色后整站换成暗色并存下，刷新后仍是暗色；选回跟随系统按系统的明暗", async () => {
        const harness = await openAdmin("/admin/users", "admin-users");
        const radios = await openSubmenu(trigger(harness), APPEARANCE.title);
        expect(radioStates(radios)).toEqual([
            {label: APPEARANCE.system, checked: true},
            {label: APPEARANCE.light, checked: false},
            {label: APPEARANCE.dark, checked: false},
        ]);

        radios[2]!.click();
        await menuClosed(trigger(harness));
        expect(document.documentElement.dataset.nbAppearance).toBe("dark");
        expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe("dark");
        expect(radioStates(await openSubmenu(trigger(harness), APPEARANCE.title)).map((radio) => radio.checked)).toEqual([false, false, true]);
        pressEscape(document.activeElement as HTMLElement);
        await menuClosed(trigger(harness));

        // 刷新：停掉站点、存储照旧，再从同一页装起来。happy-dom 的系统明暗是亮色。
        stopKeepingStorage(harness);
        const reloaded = await openAdmin("/admin/users", "admin-users");
        expect(document.documentElement.dataset.nbAppearance).toBe("dark");

        (await openSubmenu(trigger(reloaded), APPEARANCE.title))[0]!.click();
        await menuClosed(trigger(reloaded));
        expect(document.documentElement.dataset.nbAppearance).toBe("light");
        expect(window.localStorage.getItem(APPEARANCE_KEY)).toBe("system");
        expect(reloaded.site.router.currentRoute.value.path).toBe("/admin/users");
    });
});
