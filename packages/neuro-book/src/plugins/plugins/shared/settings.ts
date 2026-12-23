/**
 * `nbook.plugins` 的设置项（docs/specs/runtime/plugin-sources.md“输入与前置条件”的设置项）：镜像表与自动检查。两项都只允许用户层：
 * 它们决定插件从哪里下载、应用什么时候联网，项目层文件可能来自别人的仓库（configuration.md 的作者规则）。
 *
 * 两项都由插件页画：自动检查是“更新”里的一行，镜像表是“下载镜像”那张卡片（`PluginMirrors`）。
 */

import {mirrorsSchema} from "@notnotype/nb-plugin-format/marketplace";
import {Type} from "typebox";

import {defineSettings} from "nbook/shared/settings";

import {PLUGINS_SECTION} from "./contracts";
import {pluginsSharedText} from "./text";

/** 环境变量：设成 `1` 时来自应答的地址也按用户的规则（测试里假的 GitHub 在回环地址上），同 `NBOOK_NETWORK_TEST_URL` 的先例。 */
export const PLUGIN_SOURCES_TEST_ENV = "NBOOK_PLUGIN_SOURCES_TEST";

export const pluginsSettings = defineSettings("nbook.plugins", {
    mirrors: {
        // 对象列表里每项两个文字框；框的标题给了文字引用，设置窗口按界面语言显示（否则显示键名 from、to）。
        schema: mirrorsSchema({from: pluginsSharedText("settings.mirrors.fields.from"), to: pluginsSharedText("settings.mirrors.fields.to")}),
        default: [],
        description: pluginsSharedText("settings.mirrors.description"),
        section: PLUGINS_SECTION,
        layers: ["user"],
        ui: {itemLabel: "from"},
    },
    autoCheck: {
        schema: Type.Boolean(),
        default: true,
        description: pluginsSharedText("settings.autoCheck.description"),
        section: PLUGINS_SECTION,
        layers: ["user"],
    },
});

export const mirrorsSetting = pluginsSettings.settings.mirrors;
export const autoCheckSetting = pluginsSettings.settings.autoCheck;
