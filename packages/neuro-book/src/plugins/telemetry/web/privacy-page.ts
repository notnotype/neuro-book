/**
 * 设置窗口“统计与隐私”页里“发给 NeuroBook 的”一组（docs/specs/telemetry/client.md 输出 5、13、15）：`nbook.telemetry` 贡献的 column 页面，只在用户层。窗口第一次
 * 显示这页时才激活。
 *
 * 页面挂着期间订阅 `changed`、窗口拿到焦点时重读 `status()`（“下一份将要发送的内容”展开着时连 `preview()` 一起）：别的窗口改了
 * 设置、写下告知，或服务端发出了一份，这里都跟着换。先订阅再读，读与订阅之间的变化不漏。卸载时退订。
 *
 * 用渲染函数包页面，组件在 `load()` 里动态导入：插件的合同测试在 bun test 里导入插件，bun 不能加载 `.vue`。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {defineComponent, h, onBeforeUnmount, onMounted, ref} from "vue";
import type {Component, PropType} from "vue";

import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {TELEMETRY_PLUGIN, TELEMETRY_SECTION, telemetryContract} from "../shared/contracts";
import type {LastSent, TelemetryPreview} from "../shared/contracts";
import {telemetryText} from "../shared/text";

// “统计与隐私”页里排在本机统计（10）之后。三项设置都只在用户层。
const PRIVACY_PAGE: WrittenSettingsPageDeclaration = {
    title: telemetryText("settingsPages.nbook.telemetry.title"),
    description: telemetryText("settingsPages.nbook.telemetry.description"),
    icon: "i-lucide-shield",
    category: "app",
    place: "privacy",
    order: 20,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [telemetryText("keywords.privacy"), telemetryText("keywords.heartbeat"), telemetryText("keywords.usage"), telemetryText("keywords.next")],
};

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

/**
 * 设置窗口给页面 `context`；这里拆成页面要的几样，连同配置服务与读到的状态交给页面组件（页面因此能在 Lab 里直接摆）。
 *
 * 下一份将要发送的内容在挂上时先读一次（展开时内容已经在，展开的高度过渡按真实的高度走），展开时、展开着时窗口拿到焦点或收到
 * `changed` 时再读。几次读可能交叠：只收最后发出的那一次的结果。读预览会让服务端按此刻的设置核对待发的一份（与下一次尝试做的核对
 * 相同），多读一次不改变将要发出的内容。
 *
 * 状态同样只收最后的那份：`status()` 的读与 `changed` 推来的状态按到达窗口的先后排，收到 `changed` 时在途的读作废（它的回复是服务端
 * 推这份之前读的，晚到也不盖掉）。读不到时“最近一次发送”写“读不到”；还没读到时为 null，那一格空着。
 */
function privacyHost(component: Component, remote: RemoteUse<typeof telemetryContract>, settings: SettingsService, warn: Warn): Component {
    return defineComponent({
        name: "TelemetrySettingsHost",
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        setup(props) {
            const lastSent = ref<LastSent | {state: "unreadable"} | null>(null);
            const preview = ref<TelemetryPreview | {state: "unreadable"} | null>(null);
            const previewOpen = ref(false);
            let previewRead = 0;
            let statusRead = 0;
            let release: (() => void) | null = null;
            let unmounted = false;
            const read = async (): Promise<void> => {
                statusRead += 1;
                const mine = statusRead;
                const result = await remote.status({});
                if (unmounted || mine !== statusRead) return;
                if (result.ok) {
                    lastSent.value = result.value.lastSent;
                } else {
                    lastSent.value = {state: "unreadable"};
                    warn("telemetry.status-unreadable", "the privacy page could not read the telemetry status", {failure: result.code});
                }
            };
            const readPreview = async (): Promise<void> => {
                previewRead += 1;
                const mine = previewRead;
                const result = await remote.preview({});
                if (unmounted || mine !== previewRead) return;
                if (result.ok) {
                    preview.value = result.value;
                } else {
                    preview.value = {state: "unreadable"};
                    warn("telemetry.preview-unreadable", "the privacy page could not read the next report", {failure: result.code});
                }
            };
            const reread = (): void => {
                void read();
                if (previewOpen.value) void readPreview();
            };
            const setPreviewOpen = (open: boolean): void => {
                previewOpen.value = open;
                if (open) void readPreview();
            };
            onMounted(async () => {
                globalThis.addEventListener("focus", reread);
                const subscribed = await remote.events.changed.subscribe({}, (status) => {
                    statusRead += 1;
                    lastSent.value = status.lastSent;
                    if (previewOpen.value) void readPreview();
                }, {onResync: reread});
                if (subscribed.ok) {
                    if (unmounted) subscribed.value.release();
                    else release = () => subscribed.value.release();
                } else {
                    warn("telemetry.status-unsubscribed", "the privacy page will not follow telemetry status changes", {failure: subscribed.code});
                }
                if (!unmounted) await Promise.all([read(), readPreview()]);
            });
            onBeforeUnmount(() => {
                unmounted = true;
                globalThis.removeEventListener("focus", reread);
                release?.();
            });
            return () => h(component, {
                settings,
                writable: props.context.writable.value,
                reportWriteFailure: props.context.reportWriteFailure,
                lastSent: lastSent.value,
                preview: preview.value,
                previewOpen: previewOpen.value,
                "onUpdate:previewOpen": setPreviewOpen,
            });
        },
    });
}

export const privacyPageEntry = defineEntry({
    id: "privacy",
    location: "browser",
    dependencies: [{key: diagnosticsKey}, {key: settingsKey}],
    activationEvents: [settingsPageEvent(TELEMETRY_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: TELEMETRY_SECTION, declaration: PRIVACY_PAGE}],
    activate: (context) => {
        const diagnostics = context.services.require(diagnosticsKey);
        const settings = context.services.require(settingsKey);
        const remote = context.remote.use(telemetryContract);
        // 遥测自己的诊断一律 `warn`、不带错误码（`data.code` 会被本机统计记成错误码）。
        const warn: Warn = (event, message, data) => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: TELEMETRY_PLUGIN}});
        };
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [TELEMETRY_SECTION]: settingsPage(async () => privacyHost((await import("./components/TelemetrySettingsPage.vue")).default, remote, settings, warn)),
        }}};
    },
});
