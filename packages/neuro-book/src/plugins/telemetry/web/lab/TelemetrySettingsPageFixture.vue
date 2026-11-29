<script setup lang="ts">
/**
 * “隐私”页的 Lab 场景。配置服务来自设置场景的局部宿主（用户层在内存里，页面拿到的是 `nbook.telemetry` 自己的配置服务）；最近一次
 * 发送、下一份的内容与可不可写取场景的 props 层，预览展开着取 model 层。写失败交给窗口的通知改记进事件 tab。场景 id 里有两种要
 * 宿主配合：以 `basic-off` 结尾的把用户层的基础统计设成关，`write-failed` 让写都失败；`-english` 结尾的用英文界面。
 */
import {Button} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, ref} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {telemetrySettings} from "nbook/plugins/telemetry/shared/contracts";
import TelemetrySettingsPage from "nbook/plugins/telemetry/web/components/TelemetrySettingsPage.vue";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof TelemetrySettingsPage>(() => props.input);
const scene = props.scene.replace(/-english$/u, "");

const {basic, heartbeat, usage} = telemetrySettings.settings;
const host = createSettingsHost({
    settings: [basic, heartbeat, usage].map((definition) => ({plugin: "nbook.telemetry", definition})),
    sections: [],
    user: {values: scene.endsWith("basic-off") ? {[basic.key]: false} : {}},
    notify: (input) => record("notify", input),
    report: (message) => record("report", message),
});
onBeforeUnmount(() => host.dispose());
const settings = host.service("nbook.telemetry");
const failing = ref(scene === "write-failed");
if (failing.value) host.user.failWrites("write-failed");
function toggleFailing(): void {
    failing.value = !failing.value;
    host.user.failWrites(failing.value ? "write-failed" : null);
}

const reportWriteFailure: SettingsPageContext["reportWriteFailure"] = (subject, failure) => record("reportWriteFailure", {subject, ...failure});
</script>

<template>
    <div class="flex h-full w-full flex-col gap-3">
        <LabFixtureControls>
            <Button size="sm" variant="secondary" @click="toggleFailing">{{ failing ? "恢复写入" : "让写入失败" }}</Button>
        </LabFixtureControls>
        <div class="telemetry-settings-fixture">
            <TelemetrySettingsPage v-bind="subject.bindings.value" :settings="settings" :report-write-failure="reportWriteFailure" data-lab-subject />
        </div>
    </div>
</template>

<style scoped>
.telemetry-settings-fixture {
    width: 100%;
    max-width: 720px;
    padding: 0 var(--space-5);
}
</style>
