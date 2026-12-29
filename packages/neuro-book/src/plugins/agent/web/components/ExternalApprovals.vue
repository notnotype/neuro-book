<script setup lang="ts">
/**
 * 外部 Agent 的审批卡（见同名 `.md`）：把 `AgentDock` 浮在页面底部。数据与应答在 `external-approvals.ts`。
 */
import {computed, nextTick, onMounted, ref, shallowRef, watch} from "vue";

import type {PendingApprovalView} from "@notnotype/nb-agent-ui";
import {AgentDock} from "@notnotype/nb-agent-ui/vue";
import type {ViewAction} from "@notnotype/nb-agent-ui/vue";
import {useTeleportTarget} from "@notnotype/nb-ui/composables";
import {NB_Z_INDEX} from "@notnotype/nb-ui/theme";

import type {ExternalAnswer} from "../external-approvals";
import {useAgentPageText} from "../text";

const props = defineProps<{items: readonly PendingApprovalView[]}>();
const emit = defineEmits<{answer: [id: string, answer: ExternalAnswer]}>();

const text = useAgentPageText();
const teleportTo = useTeleportTarget(() => undefined);

const rootRef = ref<HTMLElement | null>(null);
const dockRef = ref<InstanceType<typeof AgentDock> | null>(null);

/** 画着的事项：都答完时停在最后那一份上，淡出的过程里卡不先变空。 */
const shown = shallowRef(props.items);
watch(() => props.items, (items) => {
    if (items.length > 0) shown.value = items;
});

/** 进卡之前有焦点的元素：都答完了还给它。 */
let returnTo: HTMLElement | null = null;
function onFocusIn(event: FocusEvent): void {
    const from = event.relatedTarget;
    if (from instanceof HTMLElement && rootRef.value?.contains(from) !== true) returnTo = from;
}

watch(() => props.items, (items) => {
    if (rootRef.value?.contains(document.activeElement) !== true) return;
    // 答完的那张卡随重建离开文档，焦点会掉到页面上：重建之后再放。
    void nextTick(() => {
        if (items.length > 0) dockRef.value?.focusRoot();
        else returnTo?.focus({preventScroll: true});
    });
}, {flush: "pre"});

// 播报的文字在挂上之后才写：区域要先在文档里，读屏才播。
const mounted = ref(false);
onMounted(() => void nextTick(() => {
    mounted.value = true;
}));
const announcement = computed(() => {
    const first = props.items[0];
    if (!mounted.value || first === undefined) return "";
    return text("externalApprovals.announce", {name: first.source?.name ?? "", count: props.items.length});
});

function onAction(action: ViewAction): void {
    if (action.type !== "input.submit" || action.resolutions.kind !== "approval") return;
    const {decision, note} = action.resolutions;
    emit("answer", action.batchKey, {decision, ...(note === undefined ? {} : {note})});
}
</script>

<template>
    <Teleport :to="teleportTo()">
        <div class="external-approvals" :style="{zIndex: NB_Z_INDEX.sidePanel}">
            <p class="sr-only" role="status" data-external-approvals-status>{{ announcement }}</p>
            <Transition name="external-approvals" appear>
                <div v-if="props.items.length > 0" ref="rootRef" class="external-approvals__card" data-external-approvals @focusin="onFocusIn">
                    <AgentDock ref="dockRef" :items="shown" @action="onAction" />
                </div>
            </Transition>
        </div>
    </Teleport>
</template>

<style scoped>
/* 外层不接指针：它只定位置，卡以外的地方还是页面。下边让过 28px 的状态栏。 */
.external-approvals {
    position: fixed;
    right: 0;
    bottom: 40px;
    left: 0;
    display: flex;
    justify-content: center;
    padding: 0 12px;
    pointer-events: none;
}

/* 压在页面内容上，要浮层的阴影；里面的停靠面只有贴边的轻阴影。 */
.external-approvals__card {
    --acv-dock-max-height: min(640px, 65vh);
    --acv-dock-margin: 0;
    width: 480px;
    max-width: 100%;
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
    pointer-events: auto;
}

.external-approvals-enter-active {
    transition:
        opacity var(--motion-base) var(--ease-layout),
        translate var(--motion-move) var(--ease-layout);
}

.external-approvals-leave-active {
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-dialog-leave);
}

.external-approvals-enter-from {
    opacity: 0;
    translate: 0 8px;
}

.external-approvals-leave-to {
    opacity: 0;
}
</style>
