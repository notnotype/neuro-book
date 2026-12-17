/**
 * Cosmos 产品插件清单（唯一入口）：只引用各插件描述，不引用前后端实现。
 */

import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {descriptor as agent} from "./plugins/agent/plugin";
import {descriptor as bilibili} from "./plugins/collectors-bilibili/plugin";
import {descriptor as rss} from "./plugins/collectors-rss/plugin";
import {descriptor as xCollector} from "./plugins/collectors-x/plugin";
import {descriptor as qq} from "./plugins/channels-qq/plugin";
import {descriptor as digest} from "./plugins/digest/plugin";
import {descriptor as onboarding} from "./plugins/onboarding/plugin";
import {descriptor as researchBot} from "./plugins/research-bot/plugin";
import {descriptor as watchdog} from "./plugins/watchdog/plugin";
import {descriptor as diagnostics} from "./plugins/diagnostics/plugin";
import {descriptor as http} from "./plugins/http/plugin";
import {descriptor as media} from "./plugins/media/plugin";
import {descriptor as models} from "./plugins/models/plugin";
import {descriptor as network} from "./plugins/network/plugin";
import {descriptor as safeHtml} from "./plugins/safe-html/plugin";
import {descriptor as secrets} from "./plugins/secrets/plugin";
import {descriptor as settings} from "./plugins/settings/plugin";
import {descriptor as storage} from "./plugins/storage/plugin";
import {descriptor as workbenchShell} from "./plugins/workbench-shell/plugin";
import {descriptor as workflows} from "./plugins/workflows/plugin";

export type {PluginDescriptor};

export const productPlugins: ReadonlyArray<PluginDescriptor> = [
    diagnostics,
    http,
    storage,
    secrets,
    settings,
    network,
    media,
    models,
    workflows,
    agent,
    safeHtml,
    rss,
    bilibili,
    xCollector,
    qq,
    watchdog,
    researchBot,
    digest,
    onboarding,
    workbenchShell,
];
