import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";

import type RadarDashboard from "../components/RadarDashboard.vue";
import type RadarSidebarView from "../components/RadarSidebarView.vue";
import {LAB_RADAR_PLATFORMS} from "./mock-remote";
import {withRadarText} from "./radar-text";

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof RadarDashboard>({
        component: "RadarDashboard",
        scenes: [
            {id: "fanqie-overview", label: "番茄总览与合并走势主表", input: {props: {showBackToShelf: false}}},
            {id: "qidian-drilldown", label: "起点单书吸顶脉冲与三段上下文", input: {props: {showBackToShelf: false}}},
            {id: "jjwxc-degrade", label: "晋江无段评降级与个人盯盘池", input: {props: {showBackToShelf: false}}},
            {id: "qimao-partial", label: "七猫部分字段与昨日热度分离", input: {props: {showBackToShelf: false}}},
            {id: "custom-sixth", label: "异构第 6 扩展源自动渲染", input: {props: {showBackToShelf: false}}},
            {id: "day1-single", label: "Day-1 单日快照（隐藏走势线）", input: {props: {showBackToShelf: false}}},
            {id: "cold-start", label: "首开零快照冷启动引导", input: {props: {showBackToShelf: true}}},
            {id: "loading", label: "加载中", input: {props: {showBackToShelf: false}}},
            {id: "error", label: "读取失败重试", input: {props: {showBackToShelf: false}}},
            {id: "fanqie-overview-english", label: "English Interface", input: {props: {showBackToShelf: false}}},
        ],
        load: async () => withRadarText((await import("./RadarDashboardFixture.vue")).default),
    }),
    defineLabFixture<typeof RadarSidebarView>({
        component: "RadarSidebarView",
        scenes: [
            {
                id: "default",
                label: "多源与扩展源侧栏",
                input: {
                    props: {
                        platforms: [...LAB_RADAR_PLATFORMS],
                        activePlatform: "fanqie",
                        watchlistCount: 3,
                    },
                },
            },
            {
                id: "default-english",
                label: "English Sidebar",
                input: {
                    props: {
                        platforms: [...LAB_RADAR_PLATFORMS],
                        activePlatform: "boluobao",
                        watchlistCount: 3,
                    },
                },
            },
        ],
        load: async () =>
            withRadarText(
                createSubjectFixture<typeof RadarSidebarView>(
                    (await import("../components/RadarSidebarView.vue")).default,
                    {
                        events: ["open-dashboard", "open-channel-status"],
                        class: "h-full w-full",
                    },
                ),
            ),
    }),
];
