<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {ExternalAgentRow} from "../../../shared/contracts";
import {useModelsText} from "../../text";

/** 接上一个外部 Agent（同名 .md，connect.md 输出 18）：检测、安装、登录、开始聊，每一步都由宿主做。 */
const props = defineProps<{row: ExternalAgentRow}>();
const emit = defineEmits<{(e: "detect"): void; (e: "install"): void; (e: "sign-in"): void; (e: "start"): void}>();
const text = useModelsText();

/** 打开过安装说明：主按钮换成“重新检测”。 */
const guided = ref(false);
const waiting = computed(() => props.row.state === "missing" || props.row.state === "signed-out" || props.row.state === "problem" || props.row.state === "unknown");
const phase = computed(() => (props.row.state === "unknown" ? "checking" : props.row.state));
const title = computed(() => {
    const {name} = props.row;
    switch (phase.value) {
        case "checking": return text("connect.external.checking");
        case "missing": return text("connect.external.missing", {name});
        case "signed-out": return text("connect.external.signedOut", {name});
        case "signing-in": return text("connect.external.signingIn");
        case "problem": return props.row.note ?? text("connect.external.missing", {name});
        default: return text("connect.external.ready", {name});
    }
});
const help = computed(() => {
    const {name, note} = props.row;
    switch (phase.value) {
        case "missing": return text("connect.external.missingHelp");
        case "signed-out": return text("connect.external.signedOutHelp", {name});
        case "signing-in": return text("connect.external.signingInHelp");
        case "ready": return note === null ? "" : text("connect.external.plan", {plan: note});
        default: return "";
    }
});

function install(): void {
    guided.value = true;
    emit("install");
}
const recheck = (): void => {
    if (waiting.value) emit("detect");
};
onMounted(() => {
    recheck();
    window.addEventListener("focus", recheck);
});
onBeforeUnmount(() => window.removeEventListener("focus", recheck));
</script>

<template>
    <div class="external-setup" :data-external-setup="phase" aria-live="polite">
        <Transition name="nb-ui-switch" mode="out-in">
            <div :key="phase" class="external-setup__state">
                <p class="external-setup__title">
                    <span v-if="phase === 'checking' || phase === 'signing-in'" class="external-setup__busy i-lucide-loader-circle animate-spin" aria-hidden="true" />
                    <span v-else-if="phase === 'ready'" class="external-setup__ok i-lucide-check" aria-hidden="true" />
                    <span>{{ title }}</span>
                </p>
                <p v-if="help !== ''" class="external-setup__help">{{ help }}</p>
                <div v-if="phase === 'missing'" class="external-setup__actions">
                    <Button :variant="guided ? 'ghost' : 'primary'" size="md" data-external-install @click="install">{{ text("connect.external.install") }}</Button>
                    <Button :variant="guided ? 'primary' : 'ghost'" size="md" data-external-recheck @click="emit('detect')">{{ text("connect.external.recheck") }}</Button>
                </div>
                <div v-else-if="phase === 'signed-out'" class="external-setup__actions">
                    <Button variant="primary" size="md" data-external-sign-in @click="emit('sign-in')">{{ text("connect.external.signIn") }}</Button>
                    <Button variant="ghost" size="md" data-external-recheck @click="emit('detect')">{{ text("connect.external.recheck") }}</Button>
                </div>
                <div v-else-if="phase === 'problem'" class="external-setup__actions">
                    <Button variant="primary" size="md" data-external-recheck @click="emit('detect')">{{ text("connect.external.recheck") }}</Button>
                </div>
                <div v-else-if="phase === 'ready'" class="external-setup__actions">
                    <Button variant="primary" size="md" data-external-start @click="emit('start')">{{ text("connect.external.start") }}</Button>
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.external-setup {
    padding-top: 6px;
}
.external-setup__title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
    margin: 0;
    font-size: var(--text-md);
    font-weight: 500;
}
.external-setup__ok,
.external-setup__busy {
    flex: none;
    width: 16px;
    height: 16px;
}
.external-setup__ok {
    color: var(--status-success);
}
.external-setup__help {
    margin: 4px 0 0;
    line-height: 1.7;
    color: var(--text-secondary);
}
.external-setup__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 16px;
}
</style>
