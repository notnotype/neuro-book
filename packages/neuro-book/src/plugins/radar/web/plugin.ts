/**
 * `nbook.radar` 浏览器入口（docs/specs/radar/dashboard-ui.md）：
 * - 绑定 `nbook.radar/radar` 远程服务客户端并作为 `radarBrowserClientKey` 暴露给工作台看板视图、设置分区与开书交接流；
 * - 登记 `nbook.radar.open`（打开扫榜采风看板）与 `nbook.radar.open-run-status`（后台任务行 `open` 跳转查看采集与验证状态）两条标准命令。
 *
 * Wave 1 仅落地浏览器远程客户端与命令桩位，Vue 看板界面组件由 Wave 2 紧接实装挂载。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";

import {COMMANDS_POINT} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation} from "nbook/plugins/commands/shared/contracts";

import {descriptor} from "../plugin";
import {
    RADAR_OPEN_COMMAND,
    RADAR_OPEN_RUN_STATUS_COMMAND,
    radarBrowserClientKey,
    radarContract,
} from "../shared/contracts";

const OpenRadarArgsSchema = Type.Object({
    platform: Type.Optional(Type.String({maxLength: 32})),
}, {additionalProperties: false});

const OpenRunStatusArgsSchema = Type.Object({
    runId: Type.Optional(Type.String({maxLength: 200})),
}, {additionalProperties: false});

export const radarBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        provides: [radarBrowserClientKey],
        contributions: [
            {
                capability: COMMANDS_POINT,
                id: RADAR_OPEN_COMMAND,
                declaration: {
                    description: "Open Rank Radar market research dashboard",
                    args: OpenRadarArgsSchema,
                    effect: "read",
                },
            },
            {
                capability: COMMANDS_POINT,
                id: RADAR_OPEN_RUN_STATUS_COMMAND,
                declaration: {
                    description: "Inspect Rank Radar collection run status and verification channel",
                    args: OpenRunStatusArgsSchema,
                    effect: "read",
                },
            },
        ],
        activate: (context) => {
            const client = context.remote.use(radarContract);
            const openImpl: CommandImplementation = {
                run: (args) => ({ok: true, value: args ?? null}),
            };
            const openStatusImpl: CommandImplementation = {
                run: (args) => ({ok: true, value: args ?? null}),
            };
            return {
                services: [provideService(radarBrowserClientKey, client)],
                contributions: {
                    [COMMANDS_POINT]: {
                        [RADAR_OPEN_COMMAND]: openImpl,
                        [RADAR_OPEN_RUN_STATUS_COMMAND]: openStatusImpl,
                    },
                },
            };
        },
    })],
};
