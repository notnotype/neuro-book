<script setup lang="ts">
/** 本章要守住的秘密（同名 .md）：从“更多”菜单点开，列出本章涉及与还要守住的全部秘密以及“不能说破”，可看全文、可整份复制。 */
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {LedgerSecret} from "../../beats/chapter-outline-view";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSecretsCard"});

const props = withDefaults(defineProps<{
    /** 本章动到的秘密及读者知情程度。 */
    secrets: readonly LedgerSecret[];
    /** 本章没动到、但仍要守住的秘密。 */
    guarded: readonly string[];
    /** 作者为本章写的“不能说破”。 */
    avoid?: readonly string[];
    loading?: boolean;
    failed?: boolean;
}>(), {avoid: () => [], loading: false, failed: false});

const emit = defineEmits<{close: []}>();
const text = usePlotText();

const total = computed(() => props.secrets.length + props.guarded.length + props.avoid.length);
const plainText = computed((): string => {
    const blocks: string[] = [];
    if (props.secrets.length > 0) {
        blocks.push(`${text("cheat.secretsTouched")}：\n${props.secrets.map((item) => `- ${item.name}（${item.reader}）`).join("\n")}`);
    }
    if (props.guarded.length > 0) {
        blocks.push(`${text("cheat.secretsGuarded")}：\n${props.guarded.map((name) => `- ${name}`).join("\n")}`);
    }
    if (props.avoid.length > 0) {
        blocks.push(`${text("cheat.secretsAvoid")}：\n${props.avoid.map((line) => `- ${line}`).join("\n")}`);
    }
    return blocks.join("\n\n");
});

const copied = ref<"idle" | "copied" | "failed">("idle");
let timer: ReturnType<typeof setTimeout> | undefined;
watch(plainText, () => (copied.value = "idle"));
onBeforeUnmount(() => clearTimeout(timer));
async function copy(): Promise<void> {
    if (plainText.value === "") return;
    copied.value = await navigator.clipboard.writeText(plainText.value).then(() => "copied" as const, () => "failed" as const);
    clearTimeout(timer);
    timer = setTimeout(() => (copied.value = "idle"), 1800);
}
const COPY = {
    idle: {key: "cheat.secretsCopy", icon: "i-lucide-copy"},
    copied: {key: "cheat.secretsCopied", icon: "i-lucide-check"},
    failed: {key: "cheat.secretsCopyFailed", icon: "i-lucide-triangle-alert"},
} as const;
</script>

<template>
    <section class="csc cp-card cp-scope" data-chapter-secrets>
        <header class="csc-head">
            <span class="csc-icon i-lucide-eye-off" aria-hidden="true" />
            <h3 class="csc-title">{{ text("cheat.secretsTitle") }}</h3>
            <span v-if="total > 0" class="csc-count">{{ text("cheat.secretsCount", {count: total}) }}</span>
            <Button v-if="total > 0" size="xs" variant="subtle" class="csc-copy" :icon-class="COPY[copied].icon" data-secrets-copy :data-copied="copied" @click="copy">{{ text(COPY[copied].key) }}</Button>
            <button type="button" class="csc-close cp-hit nb-ui-focus-ring" :aria-label="text('cheat.secretsClose')" :title="text('cheat.secretsClose')" data-secrets-close @click="emit('close')"><span class="i-lucide-x" aria-hidden="true" /></button>
        </header>
        <div class="csc-body">
            <div v-if="props.loading" class="cp-lines" role="status" aria-busy="true"><span class="sr-only">{{ text("page.loading") }}</span></div>
            <p v-else-if="props.failed" class="csc-empty" role="status">{{ text("cheat.readFailed") }}</p>
            <p v-else-if="total === 0" class="csc-empty" data-secrets-empty>{{ text("cheat.secretsEmpty") }}</p>
            <template v-else>
                <div v-if="props.secrets.length > 0" class="csc-group" data-secrets-touched>
                    <p class="csc-label">{{ text("cheat.secretsTouched") }}</p>
                    <ul class="csc-list">
                        <li v-for="item in props.secrets" :key="item.key" class="csc-item">
                            <span class="csc-name">{{ item.name }}</span>
                            <span class="csc-reader">{{ item.reader }}</span>
                        </li>
                    </ul>
                </div>
                <div v-if="props.guarded.length > 0" class="csc-group" data-secrets-guarded>
                    <p class="csc-label">{{ text("cheat.secretsGuarded") }}</p>
                    <ul class="csc-list">
                        <li v-for="name in props.guarded" :key="name" class="csc-item"><span class="csc-name">{{ name }}</span></li>
                    </ul>
                </div>
                <div v-if="props.avoid.length > 0" class="csc-group" data-secrets-avoid>
                    <p class="csc-label">{{ text("cheat.secretsAvoid") }}</p>
                    <ul class="csc-list">
                        <li v-for="line in props.avoid" :key="line" class="csc-item"><span class="csc-name">{{ line }}</span></li>
                    </ul>
                </div>
            </template>
        </div>
    </section>
</template>

<style scoped>
.csc {
    margin-top: 10px;
}

.csc-head {
    display: flex;
    height: 36px;
    align-items: center;
    gap: 6px;
    padding: 0 8px 0 12px;
    border-bottom: 1px solid var(--cp-line);
}

.csc-icon {
    width: 13px;
    height: 13px;
    flex: none;
    color: var(--status-warning);
}

.csc-title {
    margin: 0;
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: 600;
}

.csc-count {
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
}

.csc-copy {
    margin-inline-start: auto;
}

.csc-close {
    display: grid;
    width: 24px;
    height: 24px;
    flex: none;
    border-radius: 6px;
    color: var(--text-muted);
    place-items: center;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.csc-head > .csc-close:first-of-type {
    margin-inline-start: auto;
}

.csc-copy + .csc-close {
    margin-inline-start: 0;
}

.csc-close:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

.csc-close > .i-lucide-x {
    width: 13px;
    height: 13px;
}

.csc-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px 12px 12px;
}

.csc-empty {
    margin: 0;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.55;
}

.csc-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.csc-label {
    margin: 0;
    color: var(--status-warning);
    font-size: 11px;
    font-weight: 600;
}

.csc-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.csc-item {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    color: var(--text-main);
    font-size: 12.5px;
    line-height: 1.55;
}

.csc-name {
    overflow-wrap: anywhere;
}

.csc-reader {
    color: var(--text-muted);
    font-size: 11px;
}
</style>
