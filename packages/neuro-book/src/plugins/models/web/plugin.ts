/**
 * `nbook.models` 浏览器入口：向设置窗口贡献“服务商”“谁来做”两段，同在“服务商与模型”一页（docs/specs/models/settings-pages.md）。窗口第一次显示
 * 任一页时才激活；激活时建两页共用的数据模块，入口停用时释放它的订阅。另外两个入口：`compaction` 是同一页的“对话太长时”
 * （`compaction-entry.ts`），`connect` 提供接上模型面板（`connect-entry.ts`）。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {SETTINGS_PAGES_POINT, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {clockKey, windowNavigationKey} from "nbook/shared/host";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {descriptor} from "../plugin";
import {compactionEntry} from "./compaction-entry";
import {createConnectPanel} from "./connect/panel-state";
import {connectEntry} from "./connect-entry";
import {modelsSettingsContract} from "../shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "../shared/settings";
import {modelsText} from "../shared/text";
import {createModelsStore} from "./models-store";
import {modelsPage} from "./pages";

const keywords = [modelsText("keywords.apiKey"), modelsText("keywords.llm"), modelsText("keywords.provider"), modelsText("keywords.check")];

// 标题省略：登记处补成约定键 `settingsPages.<本地 id>.title`（本地 id 是去掉插件 id 前缀的 `providers`、`roles`）。
const PROVIDERS_PAGE: WrittenSettingsPageDeclaration = {icon: "i-lucide-server", category: "ai", place: "models", order: 10, layout: "column", ownHeadings: true, layers: ["user"], description: modelsText("settingsPages.providers.description"), keywords};
const ROLES_PAGE: WrittenSettingsPageDeclaration = {icon: "i-lucide-users-round", category: "ai", place: "models", order: 20, layout: "column", ownHeadings: true, layers: ["user"], description: modelsText("settingsPages.roles.description"), keywords: [modelsText("keywords.roles")]};

export const modelsBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: [settingsPageEvent(PROVIDERS_SECTION), settingsPageEvent(ROLES_SECTION)],
        contributions: [
            {capability: SETTINGS_PAGES_POINT, id: PROVIDERS_SECTION, declaration: PROVIDERS_PAGE},
            {capability: SETTINGS_PAGES_POINT, id: ROLES_SECTION, declaration: ROLES_PAGE},
        ],
        dependencies: [{key: clockKey}, {key: windowNavigationKey}],
        activate: (context) => {
            const remote = context.remote.use(modelsSettingsContract);
            const store = createModelsStore(remote);
            context.onStop(() => store.dispose());
            // 设置页自己的一份：与对话旁的面板共用一份时，一边填到一半，另一边会跳到同一页。
            const connect = createConnectPanel({remote, clock: context.services.require(clockKey)});
            context.onStop(() => connect.dispose());
            const navigation = context.services.require(windowNavigationKey);
            const openExternal = (href: string) => navigation.openExternal(href);
            return {contributions: {[SETTINGS_PAGES_POINT]: {
                [PROVIDERS_SECTION]: settingsPage(async () => modelsPage((await import("./components/ProvidersPage.vue")).default, store, {connect, openExternal})),
                [ROLES_SECTION]: settingsPage(async () => modelsPage((await import("./components/RolesPage.vue")).default, store)),
            }}};
        },
    }), compactionEntry, connectEntry],
};
