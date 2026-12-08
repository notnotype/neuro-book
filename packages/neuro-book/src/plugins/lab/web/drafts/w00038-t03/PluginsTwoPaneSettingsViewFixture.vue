<script setup lang="ts">
/**
 * PluginsTwoPaneSettingsView 的 Lab 夹具：
 * - 画布本体保持纯净产品形态（同 ModelsPageFixture.vue）；
 * - 原型模拟按钮（刷新出封禁、快捷打开安装并预填示例、重置）放进 LabFixtureControls 抽屉。
 */
import {Button} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import {LabFixtureControls, useLabEventSink, useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import PluginsTwoPaneSettingsView from "./PluginsTwoPaneSettingsView.vue";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof PluginsTwoPaneSettingsView>(() => props.input, []);
const viewRef = ref<InstanceType<typeof PluginsTwoPaneSettingsView> | null>(null);
const banExhausted = ref(false);

function handleSimulateBan(): void {
    const applied = viewRef.value?.triggerBan() ?? false;
    if (!applied) banExhausted.value = true;
}

function handleReset(): void {
    banExhausted.value = false;
    viewRef.value?.resetWorld();
}
</script>

<template>
    <div class="two-pane-fixture-wrap">
        <LabFixtureControls>
            <div class="flex flex-wrap items-center gap-2">
                <Button
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-shield-ban"
                    :disabled="banExhausted"
                    data-sim-ban
                    @click="handleSimulateBan"
                >
                    {{ banExhausted ? "已全部模拟封禁" : "刷新出封禁" }}
                </Button>
                <Button size="sm" variant="ghost" data-sim-fill-ok @click="viewRef?.openInstallWith('acme/nbook-tts')">
                    安装 acme/nbook-tts
                </Button>
                <Button size="sm" variant="ghost" data-sim-fill-miss @click="viewRef?.openInstallWith('acme/missing')">
                    安装 acme/missing
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    data-sim-fill-warn
                    @click="viewRef?.openInstallWith('git+https://codeberg.org/inkworks/scene-cards#v2.0.0')"
                >
                    安装警告升级
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    data-sim-fill-tree
                    @click="viewRef?.openInstallWith('https://github.com/acme/nbook-tts/tree/main')"
                >
                    GitHub 分支链接
                </Button>
                <Button size="sm" variant="ghost" icon-class="i-lucide-rotate-ccw" data-sim-reset @click="handleReset">
                    重置
                </Button>
            </div>
        </LabFixtureControls>

        <div
            class="two-pane-fixture"
            :class="{'two-pane-fixture--narrow': scene === 'r2-narrow'}"
            data-lab-subject
        >
            <PluginsTwoPaneSettingsView
                ref="viewRef"
                v-bind="subject.bindings.value"
                @select="(target) => record('select', {target})"
                @action="(name, detail) => record(name, detail)"
            />
        </div>
    </div>
</template>

<style scoped>
.two-pane-fixture-wrap {
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    justify-content: center;
}

.two-pane-fixture {
    box-sizing: border-box;
    width: 100%;
    height: 640px;
    min-height: 0;
    padding: var(--space-5);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
}

.two-pane-fixture--narrow {
    width: min(440px, 100%);
}
</style>
