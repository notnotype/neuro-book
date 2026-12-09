/**
 * 外部链接的接收（docs/specs/runtime/plugin-sources.md 输出 22 到 24，plugin-marketplace.md 输出 17）：窗口启动时就订阅壳送来的
 * `nbook://…` 链接（`windowDesktopKey.onLink`），不等用户打开插件页。放在 `onStartup` 的入口里是因为插件页的入口要到设置窗口
 * 打开“插件”分区才激活，而链接的作用恰恰是去打开那个分区；`onLink` 交一次，链接早于激活到达时由窗口的收件箱存着。
 *
 * 这里只做两件事：不合格的链接发一条通知（只写原因，不回显链接里的任何文字，原文由外部网页决定）；合格的经 `nbook.settings.open`
 * 交给插件页，链接原文放在 `focus` 里，页面用 `takeFocus()` 取走后再严格解析一次（`focus` 别的调用方也能给，页面不信它）。
 * 窗口已开、页面未挂载、有未保存改动要确认、确认被取消这些情形都由设置窗口的 `focus` 合同处理，这里不自己存意图。
 * 不自动安装、不自动添加市场：预填之后要用户点了才联网。
 *
 * 前提：链接到达时 `nbook.settings.open` 已经注册。入口自己没有依赖设置插件（`dependencies` 里没有设置的服务键），这个顺序靠壳保证：
 * 壳在页面报 `page-ready`（页面挂好之后，见 `web/host/desktop-updates.ts`）之后才送链接；换掉这个顺序时要先让这个入口依赖设置插件。命令不存在（`unknown-command`）时只记诊断，用户看不到反应，
 * 正常流程走不到这一支。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import type {Notifications} from "nbook/plugins/workbench/shared/contracts";
import {windowDesktopKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {PLUGINS_SECTION} from "../shared/contracts";
import {parsePluginLink} from "../shared/plugin-link";
import type {InvalidReason} from "../shared/plugin-link";
import {pluginsText} from "./text";

/** 每个原因码一整句：文字引用的参数只能是字符串，不能把原因的文字嵌进“这个链接认不出：”后面。 */
const INVALID_TEXT = {
    "not-link": pluginsText("link.invalid.not-link"),
    "too-long": pluginsText("link.invalid.too-long"),
    "invalid-chars": pluginsText("link.invalid.invalid-chars"),
    "fragment": pluginsText("link.invalid.fragment"),
    "unknown-action": pluginsText("link.invalid.unknown-action"),
    "bad-params": pluginsText("link.invalid.bad-params"),
    "source-rejected": pluginsText("link.invalid.source-rejected"),
    "address-rejected": pluginsText("link.invalid.address-rejected"),
} as const satisfies Readonly<Record<InvalidReason, ReturnType<typeof pluginsText>>>;

export interface LinkHandlerDeps {
    /** 拿不到命令服务（例如测试窗口）时为 null：合格的链接丢弃并记诊断。 */
    readonly commands: Pick<CommandService, "execute"> | null;
    /** 没有通知服务时为 null：不合格的链接只丢弃。 */
    readonly notifications: Pick<Notifications, "notify"> | null;
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 处理一条收到的链接；返回的 Promise 在打开命令结束时完成（测试用，调用方不必等）。 */
export function handleLink(link: string, deps: LinkHandlerDeps): Promise<void> {
    const parsed = parsePluginLink(link);
    if (parsed.kind === "invalid") {
        deps.notifications?.notify({tone: "warning", message: INVALID_TEXT[parsed.reason]});
        return Promise.resolve();
    }
    if (deps.commands === null) {
        deps.warn("plugins.link-dropped", "an external link was dropped: no command service in this window", {kind: parsed.kind});
        return Promise.resolve();
    }
    return deps.commands.execute(OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION, focus: link}).then((result) => {
        if (!result.ok) deps.warn("plugins.link-open-failed", "the plugins page could not be opened for an external link", {kind: parsed.kind, failure: result.code});
    });
}

export const linksEntry = defineEntry({
    id: "links",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: windowDesktopKey, required: false}, {key: notificationsKey, required: false}, {key: commandServiceKey, required: false}],
    activate: async (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const [desktopResolved, notificationsResolved, commandsResolved] = await Promise.all([
            context.services.resolve(windowDesktopKey, {signal: context.signal}),
            context.services.resolve(notificationsKey, {signal: context.signal}),
            context.services.resolve(commandServiceKey, {signal: context.signal}),
        ]);
        // 不在壳里的窗口收不到链接，也就不用订阅。
        if (desktopResolved.status !== "resolved" || !desktopResolved.instance.available) return {};
        const deps: LinkHandlerDeps = {
            commands: commandsResolved.status === "resolved" ? commandsResolved.instance : null,
            notifications: notificationsResolved.status === "resolved" ? notificationsResolved.instance : null,
            warn: (event, message, data) => diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}}),
        };
        const stop = desktopResolved.instance.onLink((link) => void handleLink(link, deps));
        context.onStop(stop);
        return {};
    },
});
