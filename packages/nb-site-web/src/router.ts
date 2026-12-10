/**
 * 路由表与守卫（t10 计划 3.1）。页面按需加载：访客的入口块里只有外壳与登录页（它就是主页，打开站点第一眼就要它），
 * 管理面板、看板（带 ECharts）点到才取。
 *
 * 账号的五节与管理面板的各页套同一个外壳（w00037 t14 第 1 条；`pages/SiteShell.vue`，左栏导航与账号菜单）：路由写
 * `layout: "shell"`，外壳由 `App.vue` 套上，在这些页之间切换时不重建。账号的五节是一条路由 `/account/:section`，节与节之间切换时
 * 账号页也不重建，已经取到的列表留着；`/account` 跳到资料（查询参数与锚点照带）。管理面板的各页是 `/admin` 这条父路由的子路由，
 * 父路由没有组件，只写访问级别与版式，子路由的 `meta` 合并它们。
 *
 * 隐私政策与服务条款各自一个块，正文随块下载（`pages/legal/`，计划 3.11）。
 * 看板是单独的 `admin/DashboardPage.vue`：构建测试按它认出看板的块（ECharts 只许在那里）。用户、注册码与邀请码、OAuth 客户端、
 * 审计四个列表页、问卷三页与报告、反馈两页各自一个块，共用的取数与表格骨架由打包器拆成它们共用的块。
 */

import {CONTINUE_PARAM, OAUTH_ERROR_PARAM, OAUTH_PAGES} from "@notnotype/nb-site-identity-contract/constants";
import type {TextRef} from "@notnotype/nb-ui/text";
import {createRouter} from "vue-router";
import type {LocationQueryValue, RouteLocationNormalized, Router, RouterHistory} from "vue-router";

import LoginPage from "./pages/LoginPage.vue";
import {ACCOUNT_SECTIONS, accountSectionOf} from "./pages/account/sections";
import {adminRef} from "./pages/admin/text-ref";
import {loadAdminNav, loadSiteShell} from "./pages/shell-chunks";
import {knownAccount} from "./session/account";
import type {CurrentAccount} from "./session/account";
import {guard} from "./session/guard";
import type {Access, GuardTarget} from "./session/guard";
import {siteRef} from "./text";

declare module "vue-router" {
    interface RouteMeta {
        /** 谁能进（`session/guard.ts` 的 `Access`）。没写的按 `public`。 */
        access?: Access;
        /**
         * 页面套哪种版式：四张稿纸页、登录后的外壳（账号与管理面板）、普通版式（公开页与“没有这一页”）。稿纸与外壳由 `App.vue`
         * 套上，页面只画里面的内容；普通版式由页面自己画。
         */
        layout?: "paper" | "shell" | "plain";
        /** 标签页标题。管理面板的各页取管理面板目录里的字（`pages/admin/text-ref.ts`），别的页取站点目录里的。 */
        title?: TextRef;
        /** 见 `GuardTarget.signedInWithContinue`。 */
        signedInWithContinue?: boolean;
        /**
         * 地址带这个查询参数（非空）时，这条路由对任何人开放，`access` 不算数。只有授权确认页：授权端点把客户端或回调地址不对的人
         * 带到 `/oauth/consent?error=<码>`（`site.oauth-provider` 输出 3），那时他可能还没登录，页面只显示一张说明卡片、不取接口；
         * 带 `request` 的要登录、要交齐同意。
         */
        publicWith?: string;
    }
}

export interface SiteRouterOptions {
    readonly history: RouterHistory;
    readonly account: CurrentAccount;
    /** 站点的 origin，校验 `next` 用；产品里是 `location.origin`。 */
    readonly origin: string;
}

/** 路由翻成守卫认识的样子；统一处理（`site.ts`）也用它判断当前页。 */
export function guardTarget(route: RouteLocationNormalized): GuardTarget {
    const publicWith = route.meta.publicWith;
    const opened = publicWith !== undefined && nonEmpty(route.query[publicWith]);
    return {
        fullPath: route.fullPath,
        access: opened ? "public" : (route.meta.access ?? "public"),
        next: route.query.next,
        signedInWithContinue: route.meta.signedInWithContinue === true,
        hasContinue: nonEmpty(route.query[CONTINUE_PARAM]),
    };
}

/** 查询参数带了非空的值（重复的参数看第一个，与页面读它的方式相同）。 */
function nonEmpty(value: LocationQueryValue | LocationQueryValue[] | undefined): boolean {
    const first = Array.isArray(value) ? value[0] : value;
    return typeof first === "string" && first !== "";
}

export function createSiteRouter(options: SiteRouterOptions): Router {
    const router = createRouter({
        history: options.history,
        routes: [
            {path: "/", name: "home", component: LoginPage, meta: {access: "guest", layout: "paper", title: siteRef("login.title")}},
            {path: "/login", name: "login", component: LoginPage, meta: {access: "guest", layout: "paper", title: siteRef("login.title"), signedInWithContinue: true}},
            {path: "/register", name: "register", component: () => import("./pages/RegisterPage.vue"), meta: {access: "guest", layout: "paper", title: siteRef("register.title")}},
            {path: "/consent", name: "consent", component: () => import("./pages/ConsentPage.vue"), meta: {access: "consent", layout: "paper", title: siteRef("consent.title")}},
            // 原来一页到底时的锚点（`/account#sessions`）换成那一节的子页面，别的去资料；查询参数照带。
            {path: "/account", redirect: (to) => ({path: `/account/${accountSectionOf(to.hash.slice(1)) ?? "profile"}`, query: to.query, hash: ""})},
            {
                path: `/account/:section(${ACCOUNT_SECTIONS.map((section) => section.id).join("|")})`,
                // 节名只认小写：`/account/Security` 是没有这一页，不画成资料、左栏也不会一项都没标。
                sensitive: true,
                name: "account",
                component: () => import("./pages/account/AccountPage.vue"),
                meta: {access: "user", layout: "shell", title: siteRef("account.title")},
            },
            // 路径是 `site.oauth-provider` 输出 3、5 定的（`OAUTH_PAGES.consent`）。
            {
                path: OAUTH_PAGES.consent,
                name: "oauth-consent",
                component: () => import("./pages/OAuthConsentPage.vue"),
                meta: {access: "user", publicWith: OAUTH_ERROR_PARAM, layout: "paper", title: siteRef("oauthConsent.title")},
            },
            {
                path: "/admin",
                meta: {access: "admin", layout: "shell"},
                children: [
                    {path: "", name: "admin-dashboard", component: () => import("./pages/admin/DashboardPage.vue"), meta: {title: adminRef("admin.dashboard.title")}},
                    // 问卷三页（w00053 t04 计划 3.4）：列表、出题（只给草稿）、结果（已发布与已关闭）。地址与问卷的状态对不上时由页面换成另一页。
                    {path: "surveys", name: "admin-surveys", component: () => import("./pages/admin/SurveysPage.vue"), meta: {title: adminRef("admin.surveys.title")}},
                    {path: "surveys/:id/edit", name: "admin-survey-edit", component: () => import("./pages/admin/SurveyEditPage.vue"), meta: {title: adminRef("admin.surveys.editor.title")}},
                    {path: "surveys/:id", name: "admin-survey", component: () => import("./pages/admin/SurveyResultsPage.vue"), meta: {title: adminRef("admin.surveys.results.title")}},
                    // Agent 的报告与用户反馈（w00053 t11 S3）：两个列表页，各自一个块。
                    {path: "reports", name: "admin-reports", component: () => import("./pages/admin/ReportsPage.vue"), meta: {title: adminRef("admin.reports.title")}},
                    {path: "messages", name: "admin-messages", component: () => import("./pages/admin/MessagesPage.vue"), meta: {title: adminRef("admin.messages.title")}},
                    {path: "users", name: "admin-users", component: () => import("./pages/admin/UsersPage.vue"), meta: {title: adminRef("admin.users.title")}},
                    {path: "codes", name: "admin-codes", component: () => import("./pages/admin/CodesPage.vue"), meta: {title: adminRef("admin.codes.title")}},
                    {path: "clients", name: "admin-clients", component: () => import("./pages/admin/ClientsPage.vue"), meta: {title: adminRef("admin.clients.title")}},
                    {path: "audit", name: "admin-audit", component: () => import("./pages/admin/AuditPage.vue"), meta: {title: adminRef("admin.audit.title")}},
                ],
            },
            {path: "/privacy", name: "privacy", component: () => import("./pages/legal/PrivacyPage.vue"), meta: {access: "public", layout: "plain", title: siteRef("legal.privacy.title")}},
            {path: "/terms", name: "terms", component: () => import("./pages/legal/TermsPage.vue"), meta: {access: "public", layout: "plain", title: siteRef("legal.terms.title")}},
            // `/admin/` 下没有的地址也落到这里，不按管理员守卫：没有的页对谁都是没有。
            {path: "/:rest(.*)*", name: "not-found", component: () => import("./pages/NotFoundPage.vue"), meta: {access: "public", layout: "plain", title: siteRef("notFound.title")}},
        ],
    });

    router.beforeEach(async (to) => {
        // 第一次导航时取身份，之后用缓存（`CurrentAccount.ensure`）。取不到时放行：外壳整页显示连不上与重试，不画页面。
        const account = knownAccount(await options.account.ensure());
        if (account === undefined) return true;
        return guard(guardTarget(to), account, options.origin);
    });

    // 外壳与“管理”一组的块先加载完再换页（`pages/shell-chunks.ts`）：加载失败时这次导航失败，不画空白的外壳。
    router.beforeResolve(async (to) => {
        if (to.meta.layout !== "shell") return;
        const account = knownAccount(await options.account.ensure());
        await Promise.all([loadSiteShell(), ...(account?.kind === "signed-in" && account.role === "admin" ? [loadAdminNav()] : [])]);
    });

    return router;
}
