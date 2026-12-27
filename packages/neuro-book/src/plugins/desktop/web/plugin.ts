/**
 * `nbook.desktop` 的浏览器入口（docs/specs/runtime/desktop-shell.md 的“桌面专属设置”）。
 *
 * - 公开状态 `nbook.desktop/inDesktop` 总是声明：浏览器里为 false，桌面里为 true。缩放命令拿它作 `when`；不声明的话，它们每次
 *   启动都会报“未声明的键”。
 * - 在桌面壳的窗口里，把本插件各项的有效值交给壳（激活时一次，之后每次有效值变化、每次改缩放）。几个窗口各交一次，壳按值去重。
 *   设置的拥有者是服务端的 `nbook.settings`：直接改设置文件时它监视到变化、推给窗口，这里同样收到。
 * - 缩放的快捷键只在桌面里接管（`zoom.ts`）；Ctrl+滚轮在桌面里不换界面缩放（编辑器上改字号，见编辑器插件的 `wheel-zoom.ts`）；浏览器里都留给浏览器自己的缩放。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {watch} from "vue";

import {COMMANDS_POINT} from "nbook/plugins/commands/shared/contracts";
import type {WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {PUBLIC_STATE_POINT} from "nbook/plugins/state/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import type {DesktopSettingValues} from "nbook/shared/desktop-bridge";
import {windowDesktopKey} from "nbook/shared/host";
import {bindingsOf} from "nbook/shared/store/public";

import {descriptor} from "../plugin";
import {desktopPreferencesKey, desktopSettings} from "../shared/contracts";
import {onboardingEntry} from "./onboarding-entry";
import {desktopState} from "./state";
import {createZoomController, zoomKeyAction} from "./zoom";
import type {ZoomAction, ZoomKey} from "./zoom";

export {desktopState};

/** 内置命令的 id 是 `nbook.<域>.<动作>`（commands.md），缩放属于视图域；旧桌面菜单的 `view.zoom-*` 落到这三条。 */
export const ZOOM_IN_COMMAND = "nbook.view.zoom-in";
export const ZOOM_OUT_COMMAND = "nbook.view.zoom-out";
export const RESET_ZOOM_COMMAND = "nbook.view.zoom-reset";

const ZOOM_COMMANDS: ReadonlyArray<{readonly id: string; readonly action: ZoomAction; readonly declaration: WrittenCommandDeclaration}> = [
    {id: ZOOM_IN_COMMAND, action: "in", declaration: zoomCommand({"zh-CN": "放大", "en-US": "Zoom In"}, "Zoom every desktop window in by one step.")},
    {id: ZOOM_OUT_COMMAND, action: "out", declaration: zoomCommand({"zh-CN": "缩小", "en-US": "Zoom Out"}, "Zoom every desktop window out by one step.")},
    {id: RESET_ZOOM_COMMAND, action: "reset", declaration: zoomCommand({"zh-CN": "重置缩放", "en-US": "Reset Zoom"}, "Reset the zoom of every desktop window to 100%.")},
];

function zoomCommand(title: {readonly "zh-CN": string; readonly "en-US": string}, description: string): WrittenCommandDeclaration {
    return {
        title,
        category: {"zh-CN": "视图", "en-US": "View"},
        description,
        args: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        when: {requires: [desktopState.key("inDesktop")]},
        expose: {agent: "never"},
    };
}

export const desktopEntry = defineEntry({
    id: "browser",
    location: "browser",
    activationEvents: ["onStartup"],
    provides: [desktopPreferencesKey],
    dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: windowDesktopKey, required: false}, {key: notificationsKey, required: false}],
    contributions: [...desktopState.contributions, ...ZOOM_COMMANDS.map(({id, declaration}) => ({capability: COMMANDS_POINT, id, declaration}))],
    activate: async (context) => {
        const settings = context.services.require(settingsKey);
        const diagnostics = context.services.require(diagnosticsKey);
        const resolved = await context.services.resolve(windowDesktopKey);
        const desktop = resolved.status === "resolved" && resolved.instance.available ? resolved.instance : null;
        const notifications = await context.services.resolve(notificationsKey);
        const zoom = createZoomController({
            settings,
            report: (values) => report(values),
            failed: (detail) => {
                diagnostics.record({level: "warn", event: "desktop.zoom.write-failed", message: "Writing the zoom setting failed", data: {detail}});
                if (notifications.status === "resolved") void notifications.instance.notify({tone: "error", title: {"zh-CN": "缩放没有保存", "en-US": "Zoom was not saved"}, message: {"zh-CN": "界面缩放回到了之前的值。", "en-US": "The zoom is back to its previous value."}, detail});
            },
            schedule: (callback, ms) => {
                const timer = setTimeout(callback, ms);
                return () => clearTimeout(timer);
            },
        });
        context.scope.register({kind: "desktop-zoom", label: `${descriptor.id} zoom`, value: zoom, release: (value) => value.dispose()});
        // 用户层此刻不可用或无效时（连接还没建立、文件写坏了）读到的是缺省值，交给壳会被当真：复位缩放、删掉开机自启。
        // 等它恢复后有效值一变，这里会再交。
        function report(values: DesktopSettingValues): void {
            if (desktop === null || settings.inspect(desktopSettings.zoom).user.status !== "ok") return;
            desktop.reportSettings(values);
        }
        if (desktop !== null) {
            const keys = new Set(Object.values(desktopSettings).map((setting) => setting.key));
            report(zoom.values());
            const stopValues = settings.onDidChange((changed) => {
                if ([...changed].some((key) => keys.has(key))) report(zoom.values());
            });
            // 用户层由不可用或无效变回可用、值却没变时 `onDidChange` 不调用，壳就一直收不到第一份值（桌面快捷方式与开机自启都
            // 靠第一份值对账，desktop-shell 输出 27、33）。所以层变回可用时补交一次。
            const stopLayer = watch(() => settings.inspect(desktopSettings.zoom).user.status, (status, previous) => {
                if (status === "ok" && previous !== "ok") report(zoom.values());
            });
            const stop = (): void => {
                stopValues();
                stopLayer();
            };
            const onPageHide = (): void => zoom.flush();
            // 这个文件在后端的类型检查范围里，没有 DOM 类型：监听挂在 globalThis 上，事件只取用到的成员。keydown、wheel 派发的
            // 就是 KeyboardEvent、WheelEvent，所以按这几个成员读是成立的。
            // 捕获阶段：先于编辑器与工作台的键位处理；认到的组合不再往下传。
            const onKeydown = (event: Event): void => {
                const action = zoomKeyAction(event as unknown as ZoomKey);
                if (action === null) return;
                event.preventDefault();
                event.stopPropagation();
                zoom.apply(action);
            };
            // Ctrl+滚轮不再换界面缩放（界面缩放只走键盘与命令）：它只在图片查看器（缩放图片）与编辑器（改字号）里有用，那两处自己处理。
            // 这里只拦下剩下的：WebView2 自带的页面缩放不叠加。沙箱 iframe（HTML 预览）里的滚轮事件到不了这里，已知限制。
            const onWheel = (event: Event): void => {
                if ((event as unknown as {readonly ctrlKey: boolean}).ctrlKey) event.preventDefault();
            };
            globalThis.addEventListener("pagehide", onPageHide);
            globalThis.addEventListener("keydown", onKeydown, true);
            globalThis.addEventListener("wheel", onWheel, {passive: false});
            context.scope.register({
                kind: "desktop-zoom-input",
                label: `${descriptor.id} zoom input`,
                value: null,
                release: () => {
                    stop();
                    globalThis.removeEventListener("pagehide", onPageHide);
                    globalThis.removeEventListener("keydown", onKeydown, true);
                    globalThis.removeEventListener("wheel", onWheel);
                },
            });
        }
        const published = bindingsOf(desktopState, {inDesktop: {value: desktop !== null}});
        return {
            services: [provideService(desktopPreferencesKey, settings)],
            contributions: {
                [PUBLIC_STATE_POINT]: Object.fromEntries(published.bindings),
                [COMMANDS_POINT]: Object.fromEntries(ZOOM_COMMANDS.map(({id, action}) => [id, {run: () => {
                    zoom.apply(action);
                    return {ok: true as const, value: undefined};
                }}])),
            },
        };
    },
});

export const desktopBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [desktopEntry, onboardingEntry],
};
