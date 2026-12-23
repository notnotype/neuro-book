<script setup lang="ts">
import type {SnapshotProvider} from "@notnotype/nb-models/contract";
import {computed} from "vue";

import SettingsDisclosureRow from "nbook/ui/settings/SettingsDisclosureRow.vue";

import type {CheckState} from "../models-store";
import {useModelsText} from "../text";
import ProviderIcon from "./ProviderIcon.vue";

/**
 * “服务商与模型”页里的一家（docs/specs/models/settings-pages.md 输出 1）：一行写图标、名字、几个模型在用与连得上连不上，点开后
 * 详情在这一行下面就地展开。展开的是哪一家由页面记着。
 */
const props = withDefaults(defineProps<{
    provider: SnapshotProvider;
    open: boolean;
    checks?: ReadonlyMap<string, CheckState>;
}>(), {checks: () => new Map()});

const emit = defineEmits<{(e: "toggle"): void}>();
defineSlots<{default(): unknown}>();

const text = useModelsText();

/**
 * 行尾的状态只说有依据的话：密钥的问题先说，再说检测失败；检测通过过，或刚从这家拉到过模型列表，才写“连得上”；都没有就不写。
 */
const status = computed((): {tone: "ok" | "warning" | "error"; text: string} | null => {
    const {provider} = props;
    if (provider.key.kind === "none" && provider.auth !== "none") return {tone: "warning", text: text("list.keyMissing")};
    // 登录型服务商：没登录、登录中像缺密钥那样提醒，失效与额度用完算错误（输出 23）。
    if (provider.key.kind === "login") {
        if (provider.key.state === "signed-out" || provider.key.state === "pending") return {tone: "warning", text: text("list.loginMissing")};
        if (provider.key.state === "expired") return {tone: "error", text: text("list.loginExpired")};
        if (provider.key.limited) return {tone: "error", text: text("list.usageLimited")};
    }
    if (provider.key.kind === "env" && !provider.key.found) return {tone: "error", text: text("list.envMissing")};
    const results = [...props.checks].flatMap(([key, state]) => (key.startsWith(`${provider.id}/`) && state.status === "done" ? [state.result.ok] : []));
    if (results.includes(false)) return {tone: "error", text: text("list.checkFailed")};
    if (results.length > 0 || (provider.source.state === "ok" && provider.source.error === null && provider.source.checkedAt !== null)) return {tone: "ok", text: text("list.reachable")};
    return null;
});
</script>

<template>
    <SettingsDisclosureRow
        :title="provider.name"
        :description="text('list.using', {count: provider.enabledCount})"
        :status="status"
        :open="open"
        :toggle-attrs="{'data-provider-toggle': ''}"
        :data-provider-item="provider.id"
        @toggle="emit('toggle')"
    >
        <template #leading><ProviderIcon :icon="provider.icon" :template="provider.template" :name="provider.name" :size="30" /></template>
        <slot />
    </SettingsDisclosureRow>
</template>
