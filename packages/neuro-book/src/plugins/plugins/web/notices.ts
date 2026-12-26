/**
 * 封禁通知（docs/specs/runtime/plugin-marketplace.md 输出 12）：窗口启动时向服务端取还没通知过的封禁、发工作台通知；窗口开着时刷新
 * 发现了新的封禁，服务端用事件 `noticesChanged` 推来。通知显示之后才调 `ackNotice`，所以重启前没人看到的、命令行写下的，下次有窗口
 * 打开时补发；没有通知服务的窗口（设置窗口、测试窗口）什么都不取，也就不会确认。
 *
 * 通知服务一条通知只有一个动作：服务端能立即重启时是“立即重启”（有工作在跑、需要用户确认时转去插件页，那里有带工作清单的确认框），
 * 不能重启时是“去插件页”。先订阅事件再读一次，反过来读与订阅之间推来的会漏；订阅断了重新接上时（`onResync`）再读一次。
 * 一个窗口里同一条只发一次。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";

import {descriptor} from "../plugin";
import {PLUGINS_SECTION, pluginMarketsContract, pluginsRegistryContract} from "../shared/contracts";
import {marketOwnName} from "./plugin-status";
import {pluginsText} from "./text";

export const noticesEntry = defineEntry({
    id: "notices",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: notificationsKey, required: false}, {key: commandServiceKey, required: false}],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const [notificationsResolved, commandsResolved] = await Promise.all([
            context.services.resolve(notificationsKey, {signal: context.signal}),
            context.services.resolve(commandServiceKey, {signal: context.signal}),
        ]);
        if (notificationsResolved.status !== "resolved") return {};
        const notifications = notificationsResolved.instance;
        const commands = commandsResolved.status === "resolved" ? commandsResolved.instance : null;
        const registry = context.remote.use(pluginsRegistryContract);
        const markets = context.remote.use(pluginMarketsContract);
        const warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
        };
        const shown = new Set<string>();

        const openPluginsPage = (): void => {
            if (commands === null) {
                warn("plugins.ban-notice-open-failed", "the plugins page could not be opened: no command service in this window");
                return;
            }
            void commands.execute(OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION}).then((result) => {
                if (!result.ok) warn("plugins.ban-notice-open-failed", "the plugins page could not be opened", {failure: result.code});
            });
        };
        /** 立即重启；要用户确认（有工作在跑）或现在不能重启时，转去插件页，那里的确认框写明会中断什么。 */
        const restartNow = async (): Promise<void> => {
            const result = await registry.restart({force: false});
            if (!result.ok && !context.signal.aborted) openPluginsPage();
        };

        const show = async (items: ReadonlyArray<{readonly id: string; readonly version: string; readonly market: string; readonly reason: string}>): Promise<void> => {
            const fresh = items.filter((item) => !shown.has(`${item.id}\u0000${item.version}\u0000${item.market}`));
            if (fresh.length === 0) return;
            const [listed, marketList] = await Promise.all([registry.list({}), markets.list({})]);
            const canRestart = listed.ok && listed.value.restart.available;
            const nameOf = (id: string): string => (listed.ok ? listed.value.plugins.find((plugin) => plugin.id === id)?.displayName : null) ?? id;
            /**
             * 封禁的市场写成界面上的名字：第三方取索引里的名字，没有名字写 key（`marketOwnName`，与界面其余各处同一条规则）；市场已被移除或读不到列表时写 key。
             * 官方市场的固定名字要经目录翻译，而文字引用的参数只能是字符串，所以官方那条通知另用一个键（`banNotice.messageOfficial`）。
             */
            const marketOf = (key: string): {readonly official: boolean; readonly name: string} => {
                const source = marketList.ok ? marketList.value.markets.find((candidate) => candidate.key === key) : undefined;
                return {official: source?.official ?? false, name: marketOwnName({key, displayName: source?.displayName ?? null})};
            };
            for (const item of fresh) {
                // 一次推送里别的调用已经发过的不重发：两次读几乎同时进来时，先到的先标记。
                const key = `${item.id}\u0000${item.version}\u0000${item.market}`;
                if (shown.has(key)) continue;
                shown.add(key);
                const market = marketOf(item.market);
                notifications.notify({
                    tone: "warning",
                    background: true,
                    message: market.official
                        ? pluginsText("banNotice.messageOfficial", {plugin: nameOf(item.id), reason: item.reason})
                        : pluginsText("banNotice.message", {plugin: nameOf(item.id), market: market.name, reason: item.reason}),
                    action: canRestart
                        ? {label: pluginsText("banNotice.restart"), run: () => void restartNow()}
                        : {label: pluginsText("banNotice.openPage"), run: openPluginsPage},
                });
                const acked = await registry.ackNotice({id: item.id, version: item.version, market: item.market});
                if (!acked.ok && !context.signal.aborted) warn("plugins.ban-notice-not-recorded", "the window could not record that the ban notice was shown", {failure: acked.code});
            }
        };
        const read = async (): Promise<void> => {
            const result = await registry.notices({});
            if (result.ok) await show(result.value.items);
            else if (!context.signal.aborted) warn("plugins.ban-notices-unreadable", "the window could not read the pending ban notices", {failure: result.code});
        };
        const subscribed = await registry.events.noticesChanged.subscribe({}, (payload) => void show(payload.items), {onResync: () => void read()});
        if (subscribed.ok) context.onStop(() => subscribed.value.release());
        else warn("plugins.ban-notices-unsubscribed", "ban notices found while this window is open will not reach it", {failure: subscribed.code});
        void read();
        return {};
    },
});
