/**
 * 命令行的网络出口与镜像表（docs/specs/runtime/plugin-sources.md 输出 3、“边界与兼容”；计划 3.8 的接线）。
 *
 * 命令行不连服务端，所以自己读 `<状态根>/settings.json`（用户层）里的 `nbook.network/proxyMode`、`proxyUrl` 与
 * `nbook.plugins/mirrors`，用与服务端同一份 schema 校验（`parseLayerText` 按各项的声明过滤）：读不懂的文件或值按缺省，不让
 * 命令失败。项目层（作品目录里的 `.nbook/settings.json`）不读：它可能来自别人的仓库，改不了插件从哪里下载。
 */

import {readFile} from "node:fs/promises";
import {join} from "node:path";

import {createEgress} from "@notnotype/nb-host/network";
import type {Egress} from "@notnotype/nb-host/network";
import {errno} from "@notnotype/nb-file-lock";

import {parseLayerText} from "nbook/plugins/settings/shared/layer-text";
import {networkSettings} from "nbook/plugins/network/shared/settings";
import {mirrorsSetting, PLUGIN_SOURCES_TEST_ENV} from "nbook/plugins/plugins/shared/settings";
import {readMirrors} from "nbook/plugin-platform/shared/mirrors";
import type {Mirror} from "nbook/plugin-platform/shared/mirrors";
import type {WrittenSettingDeclaration} from "nbook/shared/settings";

export interface CliNetwork {
    readonly egress: Egress;
    readonly mirrors: ReadonlyArray<Mirror>;
    /** 测试环境变量放宽来自应答的地址（假的 GitHub 在回环地址上）。 */
    readonly relaxRemote: boolean;
}

const READ = [networkSettings.settings.proxyMode, networkSettings.settings.proxyUrl, mirrorsSetting];
const DECLARATIONS: ReadonlyMap<string, WrittenSettingDeclaration> = new Map(READ.map((setting) => [setting.key, setting.declaration]));

/** 用户层里这几项的值：文件不存在、读不了、写坏了都得到空（全部按缺省）。 */
async function readUserValues(stateRoot: string): Promise<Readonly<Record<string, unknown>>> {
    let text: string;
    try {
        text = await readFile(join(stateRoot, "settings.json"), "utf8");
    } catch (error) {
        if (errno(error) !== null) return {};
        throw error;
    }
    const parsed = parseLayerText(text, DECLARATIONS, "user");
    return parsed.status === "ok" ? parsed.values : {};
}

export async function cliNetwork(stateRoot: string, env: NodeJS.ProcessEnv = process.env): Promise<CliNetwork> {
    const values = await readUserValues(stateRoot);
    const {proxyMode, proxyUrl} = networkSettings.settings;
    const mode = (values[proxyMode.key] ?? proxyMode.declaration.default) as "system" | "custom" | "direct";
    const url = (values[proxyUrl.key] ?? proxyUrl.declaration.default) as string;
    const egress = createEgress({setting: () => ({mode, url}), startupEnv: env, platform: process.platform});
    return {egress, mirrors: readMirrors(values[mirrorsSetting.key]).mirrors, relaxRemote: env[PLUGIN_SOURCES_TEST_ENV] === "1"};
}
