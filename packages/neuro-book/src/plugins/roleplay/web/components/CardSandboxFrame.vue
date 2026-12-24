<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import type {CardAnswer, CardReport} from "../../shared/card-client";
import {CardBridge} from "../sandbox/bridge";
import {CARD_SANDBOX, composeSandbox} from "../sandbox/document";
import {readCardTheme, watchCardTheme} from "../sandbox/theme";
import "../roleplay.css";

/** 卡片界面的沙箱（同名 .md）。 */
const props = withDefaults(defineProps<{
    /** 清洗过的整页；换了就从头开始。 */
    html: string;
    title: string;
    /** 当前这一段与它的状态：变了就告诉卡片。 */
    revision?: string;
    /** 用户允许了哪几项：变了也告诉卡片。 */
    grants?: string;
    maxHeight?: number;
    /** 兼容酒馆接口的脚本与它开局要的快照；没开是空串。 */
    compat?: string;
    seed?: unknown;
    call: (method: string, params: unknown, gesture: boolean) => Promise<CardAnswer>;
}>(), {revision: "", grants: "", maxHeight: 420, compat: "", seed: undefined});
const emit = defineEmits<{
    (e: "report", items: CardReport[]): void;
    (e: "ready"): void;
    /** 停用了：想换掉整页，或刷个不停。父组件把这一块换成说明。 */
    (e: "stop", reason: "navigation" | "flood"): void;
}>();

const MIN_HEIGHT = 96;
const frame = ref<HTMLIFrameElement | null>(null);
const wanted = ref(MIN_HEIGHT);
const height = computed(() => Math.max(MIN_HEIGHT, Math.min(props.maxHeight, wanted.value)));
const source = shallowRef<{readonly nonce: string; readonly document: string} | null>(null);
let bridge: CardBridge | null = null;
let stopTheme: (() => void) | null = null;

function compose(): void {
    bridge?.close();
    bridge = null;
    const at = frame.value;
    if (at === null) return;
    const nonce = crypto.randomUUID();
    // 主题只在开头写进文档：之后换主题走端口，重写文档会让卡片从头开始。
    source.value = {nonce, document: composeSandbox({html: props.html, title: props.title, nonce, theme: readCardTheme(at), compat: props.compat, seed: props.seed})};
}

/** 每次载入只交一次端口：交出去以后，除了这对端口没有别的通道。 */
function connect(): void {
    const at = frame.value;
    const current = source.value;
    if (at === null || at.contentWindow === null || current === null) return;
    bridge?.close();
    const calls = new MessageChannel();
    const guard = new MessageChannel();
    const theme = (): ReturnType<typeof readCardTheme> => readCardTheme(at);
    bridge = new CardBridge(calls.port1, guard.port1, {
        nonce: current.nonce,
        theme,
        call: props.call,
        resize: (value) => (wanted.value = Math.ceil(value)),
        report: (items) => emit("report", items),
        stop: (reason) => emit("stop", reason),
    });
    // 沙箱里的来源是不透明的，写不出它的名字，只能是 `*`；收的一方核对编号。
    at.contentWindow.postMessage({type: "nbcard:init", nonce: current.nonce, theme: theme()}, "*", [calls.port2, guard.port2]);
    emit("ready");
}

onMounted(() => {
    compose();
    stopTheme = watchCardTheme(() => bridge?.themeChanged());
});
onBeforeUnmount(() => {
    stopTheme?.();
    bridge?.close();
});
watch([() => props.html, () => props.compat], compose);
watch(() => props.revision, () => bridge?.notify("turn"));
watch(() => props.grants, () => bridge?.notify("grants"));
</script>

<template>
    <iframe
        ref="frame"
        class="rp-card-frame"
        :sandbox="CARD_SANDBOX"
        allow=""
        referrerpolicy="no-referrer"
        :title="title"
        :srcdoc="source?.document"
        :style="{height: `${height}px`}"
        data-rp-card-frame
        @load="connect"
    />
</template>

<style scoped>
.rp-card-frame {
    display: block;
    width: 100%;
    border: 0;
    background: transparent;
    transition: height var(--motion-base) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .rp-card-frame {
        transition: none;
    }
}
</style>
