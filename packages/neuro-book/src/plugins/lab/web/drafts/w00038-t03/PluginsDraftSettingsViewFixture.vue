<script setup lang="ts">
/**
 * PluginsDraftSettingsView 的 Lab 夹具：提供面板底色滚动容器、顶部轻量原型模拟条（刷新出封禁、快捷填入示例、重置状态），
 * 并将组件交互记入 Lab 事件面板。产品组件本体不含任何模拟按钮。
 */
import {Button} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import {useLabEventSink, useLabSubject} from "../../scene-kit";
import type {LabFixtureProps} from "../../scene-kit";
import PluginsDraftSettingsView from "./PluginsDraftSettingsView.vue";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof PluginsDraftSettingsView>(() => props.input, []);
const viewRef = ref<InstanceType<typeof PluginsDraftSettingsView> | null>(null);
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
    <div class="draft-fixture nb-ui-scrollbar-thin" data-lab-subject>
        <div class="draft-sim-bar" role="toolbar" aria-label="原型模拟控制">
            <span class="draft-sim-bar__tag">原型模拟</span>
            <div class="draft-sim-bar__group">
                <Button
                    size="sm"
                    variant="subtle"
                    icon-class="i-lucide-shield-ban"
                    :disabled="banExhausted"
                    data-sim-ban
                    @click="handleSimulateBan"
                >
                    {{ banExhausted ? "已全部模拟封禁" : "刷新出封禁" }}
                </Button>
                <Button size="sm" variant="ghost" data-sim-fill-ok @click="viewRef?.fillSource('acme/nbook-tts')">
                    填 acme/nbook-tts
                </Button>
                <Button size="sm" variant="ghost" data-sim-fill-miss @click="viewRef?.fillSource('acme/missing')">
                    填 acme/missing
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    data-sim-fill-warn
                    @click="viewRef?.fillSource('git+https://codeberg.org/inkworks/scene-cards#v2.0.0')"
                >
                    填警告升级
                </Button>
                <Button size="sm" variant="ghost" icon-class="i-lucide-rotate-ccw" data-sim-reset @click="handleReset">
                    重置
                </Button>
            </div>
        </div>

        <PluginsDraftSettingsView
            ref="viewRef"
            v-bind="subject.bindings.value"
            @tab-change="(tab) => record('tab-change', {tab})"
            @action="(name, detail) => record(name, detail)"
        />
    </div>
</template>

<style scoped>
.draft-fixture {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    scrollbar-gutter: stable;
    background-color: var(--bg-panel);
    color: var(--text-main);
}

.draft-sim-bar {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
    align-items: center;
    max-width: 720px;
    margin: 0 auto;
    padding: var(--space-3) var(--space-6);
    border-bottom: var(--border-w) dashed var(--divider);
    user-select: none;
}

.draft-sim-bar__tag {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
    letter-spacing: 0.04em;
}

.draft-sim-bar__group {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    align-items: center;
}
</style>
