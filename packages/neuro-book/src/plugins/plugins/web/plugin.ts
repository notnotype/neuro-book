/**
 * `nbook.plugins` 的浏览器入口：向设置窗口贡献“插件”分区的页面（docs/specs/runtime/plugin-install.md 输出 1–4、7–9）。
 *
 * page 分区要有实现，所以写在入口下而不是插件描述的顶层（docs/specs/settings/settings-window.md）。设置窗口只给页面
 * `context`；远程合同的客户端、显示语言与本窗口的插件状态由这里经闭包交给页面，不扩张设置窗口给页面的上下文。
 */

import {computed, defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {windowLocale, windowTextKey} from "nbook/shared/window-text";
import {displayLocale, SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import type {SettingsPageContext, SettingsPageImplementation} from "nbook/plugins/settings/web/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import {windowPluginsKey} from "nbook/shared/host";
import type {WindowPlugins} from "nbook/shared/host";
import type {DisplayLocale} from "nbook/shared/localized-text";
import type {SettingsService} from "nbook/shared/settings";

import {descriptor} from "../plugin";
import {PLUGINS_SECTION, pluginMarketsContract, pluginsRegistryContract} from "../shared/contracts";
import type {PluginMarkets, PluginsRegistry} from "../shared/contracts";
import {createFolderUploadClient} from "./folder-upload";
import type {FolderUploadClient} from "./folder-upload";
import {linksEntry} from "./links";
import {noticesEntry} from "./notices";
import {pluginsText} from "./text";

export {PLUGINS_SECTION};

/** 标题省略，登记时补成约定键 `settingsPages.installed.title`；说明是可选字段，不补键，要自己写引用。 */
const SECTION: WrittenSettingsPageDeclaration = {
    description: pluginsText("settingsPages.installed.description"),
    icon: "i-lucide-puzzle",
    category: "plugins",
    place: "plugins",
    ownHeadings: true,
    settingRows: true,
    layers: ["user"],
    keywords: [pluginsText("keywords.market"), pluginsText("keywords.install"), pluginsText("keywords.mirrors")],
};

export const pluginsBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        // 打开设置窗口的“插件”分区时才激活（settings-window.md 输出 4）。
        activationEvents: [settingsPageEvent(PLUGINS_SECTION)],
        // 本窗口的插件问题（入口失败、受阻、被拒的贡献）经宿主能力 `window.plugins` 查；拿不到时插件页只显示服务端的。
        dependencies: [{key: settingsKey}, {key: windowPluginsKey, required: false}, {key: windowTextKey, required: false}, {key: notificationsKey, required: false}],
        contributions: [{capability: SETTINGS_PAGES_POINT, id: PLUGINS_SECTION, declaration: SECTION}],
        activate: async (context) => {
            const settings = context.services.require(settingsKey);
            const windowPlugins = await context.services.resolve(windowPluginsKey);
            const notifications = await context.services.resolve(notificationsKey, {signal: context.signal});
            // 页面忙、接不了外部链接时的通知（plugin-sources.md 输出 24）；没有通知服务的窗口由页面写在提示行里。
            const notifyBusy = notifications.status === "resolved" ? () => void notifications.instance.notify({tone: "warning", message: pluginsText("link.busy")}) : undefined;
            const registry = context.remote.use(pluginsRegistryContract);
            const markets = context.remote.use(pluginMarketsContract);
            const locale = await windowLocale(context.services, () => displayLocale(settings));
            // 上传文件夹的请求由这个客户端发（页面不自己伸出去发请求）；同源的 `/api/nbook.plugins/uploads`。
            const folderUpload = createFolderUploadClient();
            const page: SettingsPageImplementation = {
                load: async () => withRegistry((await import("./components/PluginsPage.vue")).default, settings, registry, markets, locale, windowPlugins.status === "resolved" ? windowPlugins.instance : null, folderUpload, notifyBusy),
            };
            return {contributions: {[SETTINGS_PAGES_POINT]: {[PLUGINS_SECTION]: page}}};
        },
    }), noticesEntry, linksEntry],
};

/**
 * 设置窗口只给页面一个 `context` 属性；合同客户端与当前显示语言由这里补上。用渲染函数写：插件的合同测试在 bun test
 * 里导入本文件，Bun 不能加载 `.vue`，`.vue` 只在 `load()` 里动态导入。
 */
function withRegistry(page: Component, settings: SettingsService, registry: PluginsRegistry, markets: PluginMarkets, locale: Readonly<{value: DisplayLocale}>, windowPlugins: WindowPlugins | null, folderUpload: FolderUploadClient, notifyBusy: (() => void) | undefined): Component {
    return defineComponent({
        name: "PluginsSettingsSection",
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        // `focus` 与 `takeFocus` 是设置窗口交给这一页的定位（外部链接，docs/specs/runtime/plugin-sources.md 输出 23）：原样往下传，页面在数据到了之后取走。
        setup: (props) => () => h(page, {context: props.context, settings, registry, markets, locale: locale.value, windowPlugins, folderUpload, focus: props.context.focus.value, takeFocus: props.context.takeFocus, ...(notifyBusy === undefined ? {} : {notifyBusy})}),
    });
}
