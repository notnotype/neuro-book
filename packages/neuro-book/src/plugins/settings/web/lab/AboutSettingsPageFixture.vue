<script setup lang="ts">
/**
 * “关于 NeuroBook”页的 Lab 场景：
 * - `desktop-idle`：桌面端默认态，点击“检查更新”返回已是最新
 * - `desktop-available`：桌面端发现新版本，展示“下载更新”与“检查更新”
 * - `desktop-download-failed`：桌面端下载未完成，展示“重试下载”，并可在下方控制栏切换各更新态与剪贴板失败态
 * - `web-cli`：网页 / 命令行模式（`updater: null`），展示无报错的发行页指引
 * - `desktop-english`：英文界面（`en-US`）桌面端有更新，供多语言与 390px 窄屏检验
 */
import {Button} from "@notnotype/nb-ui/components";
import {readonly, ref, shallowRef} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import AboutSettingsPage from "nbook/plugins/settings/web/components/AboutSettingsPage.vue";
import type {AboutUpdater} from "nbook/plugins/settings/web/about-environment";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {ManualUpdateCheckResult, UpdateChoice} from "nbook/shared/desktop-bridge";
import type {DesktopActiveUpdateHint} from "nbook/shared/host";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof AboutSettingsPage>(() => props.input);
const record = useLabEventSink();

const isEnglish = /(?:^|-)english$/u.test(props.scene);
const locale = isEnglish ? "en-US" : "zh-CN";
const engine = createHostTextEngine({locale});
engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
provideHostText(engine.port);

const isWebCli = props.scene === "web-cli";
const failClipboard = ref(false);

const initialHint = (): DesktopActiveUpdateHint | null => {
    if (props.scene === "desktop-available" || props.scene === "desktop-english") {
        return {id: 1, hint: {kind: "available", version: "0.22.0"}, tray: false};
    }
    if (props.scene === "desktop-download-failed") {
        return {id: 2, hint: {kind: "download-failed", version: "0.22.0"}, tray: false};
    }
    return null;
};

const activeHint = shallowRef<DesktopActiveUpdateHint | null>(initialHint());
let hintSeq = 10;

const updater: AboutUpdater | null = isWebCli
    ? null
    : {
        hint: readonly(activeHint),
        check: async (): Promise<ManualUpdateCheckResult> => {
            record("update-check", {});
            if (activeHint.value?.hint.kind === "available") {
                return {status: "available", version: activeHint.value.hint.version};
            }
            return {status: "up-to-date", version: PRODUCT_VERSION};
        },
        choose: (id: number, choice: UpdateChoice): void => {
            record("update-choice", {id, choice});
            if (choice === "download" || choice === "retry") {
                activeHint.value = {id: (hintSeq += 1), hint: {kind: "downloading", version: "0.22.0"}, tray: false};
            } else if (choice === "open-page") {
                activeHint.value = null;
            }
        },
    };

function setSimulatedHint(hint: DesktopActiveUpdateHint["hint"] | null): void {
    activeHint.value = hint === null ? null : {id: (hintSeq += 1), hint, tray: false};
}

function onOpenExternal(url: string): void {
    record("open-external", {url});
}

async function onCopyText(payload: string): Promise<void> {
    if (failClipboard.value) {
        record("copy-failed", {});
        throw new Error("Simulated clipboard write rejection");
    }
    record("copy-diagnostics", {payload});
}
</script>

<template>
    <div class="w-full">
        <LabFixtureControls>
            <div class="flex flex-wrap items-center gap-2">
                <Button v-if="!isWebCli" size="sm" variant="secondary" @click="setSimulatedHint(null)">清空提示</Button>
                <Button v-if="!isWebCli" size="sm" variant="secondary" @click="setSimulatedHint({kind: 'available', version: '0.22.0'})">模拟可更新</Button>
                <Button v-if="!isWebCli" size="sm" variant="secondary" @click="setSimulatedHint({kind: 'notify-only', version: '0.22.0'})">模拟便携版提示</Button>
                <Button v-if="!isWebCli" size="sm" variant="secondary" @click="setSimulatedHint({kind: 'downloaded', version: '0.22.0'})">模拟已下载</Button>
                <Button size="sm" variant="secondary" @click="failClipboard = !failClipboard">{{ failClipboard ? "恢复剪贴板" : "模拟剪贴板受拒" }}</Button>
            </div>
        </LabFixtureControls>
        <AboutSettingsPage
            data-lab-subject
            v-bind="subject.bindings.value"
            :updater="updater"
            :open-external="onOpenExternal"
            :copy-text="onCopyText"
        />
    </div>
</template>
