/**
 * w00062 t01（小说站 novels.neurobook.net 站点外壳重设计）第 1 轮可交互原型场景登记。
 */
import {defineLabFixture} from "../../fixtures/define";
import type NovelsShell from "./NovelsShell.vue";

type Props = InstanceType<typeof NovelsShell>["$props"];
const scene = (id: string, label: string, props: Props) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof NovelsShell>({
        component: "NovelsShell",
        scenes: [
            scene("r1-home-user", "首页（已登录）", {initialRoute: "home", initialRole: "user"}),
            scene("r1-home-guest", "首页（未登录）", {initialRoute: "home", initialRole: "guest"}),
            scene("r1-me", "用户中心 /me", {initialRoute: "me", initialRole: "user", initialMeSection: "profile"}),
            scene("r1-studio", "创作中心列表 /studio", {initialRoute: "studio", initialRole: "user"}),
            scene("r1-workbench", "创作工作台 /studio/:id", {initialRoute: "workbench", initialRole: "user", initialWorkId: "fog-harbor"}),
            scene("r1-admin", "管理页 /admin", {initialRoute: "admin", initialRole: "admin", initialAdminSection: "reviews"}),
            scene("r1-reader", "沉浸阅读器占位", {initialRoute: "reader", initialRole: "user", initialWorkId: "fog-harbor"}),
            scene("r1-loading", "慢网加载中途（进度条 + 骨架）", {initialRoute: "home", initialRole: "user", initialLatencyMs: 1500, initialLoading: true}),
            scene("r1-404", "404 占位（顶栏常驻）", {initialRoute: "not-found", initialRole: "user"}),
            scene("r1-home-drawer", "首页（移动端抽屉）", {initialRoute: "home", initialRole: "admin", mobileNav: "drawer"}),
            scene("r1-home-drawer-open", "首页（移动端抽屉展开）", {initialRoute: "home", initialRole: "admin", mobileNav: "drawer", initialDrawerOpen: true}),
            scene("r1-me-drawer", "用户中心（移动端抽屉）", {initialRoute: "me", initialRole: "user", mobileNav: "drawer", initialMeSection: "profile"}),
            scene("r1-slide", "首页（方向横移 + 400ms 延迟）", {initialRoute: "home", initialRole: "admin", transition: "slide", initialLatencyMs: 400}),
        ],
        load: async () => (await import("./NovelsShellFixture.vue")).default as never,
    }),
];
