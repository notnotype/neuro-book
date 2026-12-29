<script setup lang="ts">
import {ref, watch} from "vue";
import {isPlainClick} from "../host/routes.js";

export type MarkdownRefHighlightPayload = {
    ref: string | null;
    label?: string;
    tab?: string | null;
    pinned?: boolean;
    scrollIntoView?: boolean;
};

const emit = defineEmits<{
    navigate: [href: string];
    refHighlight: [payload: MarkdownRefHighlightPayload];
}>();
const props = withDefaults(defineProps<{html: string; inline?: boolean}>(), {inline: false});

const pinnedChip = ref<HTMLElement | null>(null);

watch(() => props.html, () => {
    pinnedChip.value = null;
});

function chipFromTarget(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>(".nbdev-ref-chip[data-nbdev-ref]") : null;
}

function chipPayload(chip: HTMLElement, pinned: boolean, scrollIntoView: boolean): MarkdownRefHighlightPayload {
    const rawRef = chip.getAttribute("data-nbdev-ref") ?? "";
    const tab = chip.getAttribute("data-nbdev-tab");
    const label = (chip.querySelector(".nbdev-ref-chip-label")?.textContent ?? chip.textContent ?? "").replace(/\s+/gu, " ").trim();
    return {
        ref: rawRef,
        label,
        tab: tab && tab.trim() !== "" ? tab.trim() : null,
        pinned,
        scrollIntoView,
    };
}

function setChipPinnedDom(chip: HTMLElement, pinned: boolean): void {
    chip.setAttribute("aria-pressed", pinned ? "true" : "false");
    if (pinned) chip.setAttribute("data-nbdev-ref-pinned", "true");
    else chip.removeAttribute("data-nbdev-ref-pinned");
}

function unpinCurrent(dispatchClear = true): void {
    if (pinnedChip.value) {
        if (pinnedChip.value.isConnected) setChipPinnedDom(pinnedChip.value, false);
        pinnedChip.value = null;
    }
    if (dispatchClear) emit("refHighlight", {ref: null});
}

function toggleChipPin(chip: HTMLElement): void {
    const rawRef = chip.getAttribute("data-nbdev-ref") ?? "";
    const tab = chip.getAttribute("data-nbdev-tab");
    const normalizedTab = tab && tab.trim() !== "" ? tab.trim() : null;
    if (pinnedChip.value === chip) {
        unpinCurrent(true);
        chip.dispatchEvent(new CustomEvent("nbdev:ref-activate", {
            bubbles: true,
            composed: true,
            detail: {ref: rawRef, tab: normalizedTab, pinned: false},
        }));
        return;
    }
    if (pinnedChip.value && pinnedChip.value.isConnected) {
        setChipPinnedDom(pinnedChip.value, false);
    }
    pinnedChip.value = chip;
    setChipPinnedDom(chip, true);
    emit("refHighlight", chipPayload(chip, true, true));
    chip.dispatchEvent(new CustomEvent("nbdev:ref-activate", {
        bubbles: true,
        composed: true,
        detail: {ref: rawRef, tab: normalizedTab, pinned: true},
    }));
}

function onPointerOver(event: PointerEvent): void {
    const chip = chipFromTarget(event.target);
    if (!chip) return;
    if (event.relatedTarget instanceof Node && chip.contains(event.relatedTarget)) return;
    emit("refHighlight", chipPayload(chip, pinnedChip.value === chip, true));
}

function onPointerOut(event: PointerEvent): void {
    const chip = chipFromTarget(event.target);
    if (!chip) return;
    if (event.relatedTarget instanceof Node && chip.contains(event.relatedTarget)) return;
    if (pinnedChip.value && pinnedChip.value.isConnected) {
        emit("refHighlight", chipPayload(pinnedChip.value, true, false));
    } else {
        emit("refHighlight", {ref: null});
    }
}

function onFocusIn(event: FocusEvent): void {
    const chip = chipFromTarget(event.target);
    if (!chip) return;
    emit("refHighlight", chipPayload(chip, pinnedChip.value === chip, true));
}

function onFocusOut(event: FocusEvent): void {
    const chip = chipFromTarget(event.target);
    if (!chip) return;
    if (event.relatedTarget instanceof Node && chip.contains(event.relatedTarget)) return;
    if (pinnedChip.value && pinnedChip.value.isConnected) {
        emit("refHighlight", chipPayload(pinnedChip.value, true, false));
    } else {
        emit("refHighlight", {ref: null});
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    if (event.key === "Escape" && pinnedChip.value) {
        event.preventDefault();
        unpinCurrent(true);
        return;
    }
    const chip = chipFromTarget(event.target);
    if (!chip || chip.tagName === "BUTTON") return;
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggleChipPin(chip);
    }
}

function onClick(event: MouseEvent): void {
    const chip = chipFromTarget(event.target);
    if (chip) {
        event.preventDefault();
        toggleChipPin(chip);
        return;
    }
    if (pinnedChip.value) {
        unpinCurrent(true);
    }
    if (!isPlainClick(event)) return;
    const anchor = (event.target as Element | null)?.closest("a[data-internal]");
    if (!anchor) return;
    event.preventDefault();
    emit("navigate", anchor.getAttribute("href") ?? "/");
}

defineExpose({
    clearPinned: (dispatchClear = true) => unpinCurrent(dispatchClear),
    hasPinned: () => pinnedChip.value !== null,
});
</script>

<template>
    <!-- 只接 host/markdown.ts 清洗过的 HTML。行内的（renderInlineMarkdown 的结果）放进 span，不带正文排版。 -->
    <span
        v-if="inline"
        class="nbdev-markdown-inline"
        @click="onClick"
        @pointerover="onPointerOver"
        @pointerout="onPointerOut"
        @focusin="onFocusIn"
        @focusout="onFocusOut"
        @keydown="onKeydown"
        v-html="html"
    />
    <div
        v-else
        class="nbdev-markdown"
        @click="onClick"
        @pointerover="onPointerOver"
        @pointerout="onPointerOut"
        @focusin="onFocusIn"
        @focusout="onFocusOut"
        @keydown="onKeydown"
        v-html="html"
    />
</template>
