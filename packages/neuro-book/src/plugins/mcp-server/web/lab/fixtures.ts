/**
 * `nbook.mcp-server` 的 Lab 场景（docs/specs/agent/mcp-server.md 输出 12）：设置窗口“外部 Agent”页里的接法。场景 id 以
 * `english` 结尾的用英文界面，各场景的含义见 `McpServerPageFixture.vue`。
 */

import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type McpServerPage from "nbook/plugins/mcp-server/web/components/McpServerPage.vue";

const XINGXIA = {id: "0b7c2f4e-8d51-4a8e-9f3a-2c6d1e5b7a90", title: "星瑕"};
const ORIGIN = "http://127.0.0.1:4217";

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof McpServerPage>({
        component: "McpServerPage",
        scenes: [
            {id: "default", label: "绑窗口打开的作品", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA}}},
            {id: "off", label: "总开关关着：整段收起", input: {props: {enabled: false, origin: ORIGIN, current: XINGXIA}}},
            {id: "no-project", label: "窗口没打开作品：配置不带作品", input: {props: {enabled: true, origin: ORIGIN, current: null}}},
            {id: "projects-failed", label: "读不到书架：行下写出来", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA}}},
            {id: "copy-failed", label: "复制失败（点复制看提示）", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA}}},
            {id: "english", label: "英文界面（按 390 宽看换行）", input: {props: {enabled: true, origin: ORIGIN, current: XINGXIA}}},
        ],
        load: async () => (await import("./McpServerPageFixture.vue")).default,
    }),
];
