<script setup lang="ts">
/** 输入框上方浮签的外壳（同名 .md）：模型故障与换模型两张卡共用一套外观，各自只管内容。 */
import type {SlipAction} from "./slip";

defineOptions({name: "AgentSlipCard"});

const props = withDefaults(defineProps<{
    tone?: "accent" | "warning" | "danger";
    title?: string;
    /** 跟在标题后面的一句次要的话。 */
    tag?: string;
    message?: string;
    actions?: readonly SlipAction[];
}>(), {tone: "accent", title: undefined, tag: undefined, message: "", actions: () => []});

const emit = defineEmits<{
    (e: "act", id: string): void;
    /** 焦点在签里时按了 Esc；要不要拦下由用它的卡决定。 */
    (e: "escape", event: KeyboardEvent): void;
}>();

const isCjkQuoteTitle = (title: string): boolean => /^[\u201c\u300c\u300e]/u.test(title);
</script>

<template>
    <aside class="acv-slip-card" :data-slip-tone="props.tone" data-slip-card @keydown.esc="emit('escape', $event)">
        <div class="acv-slip-card__body">
            <div class="acv-slip-card__lead">
                <span class="acv-slip-card__well" aria-hidden="true"><slot name="icon" /></span>
                <div class="acv-slip-card__copy">
                    <p v-if="props.title !== undefined" class="acv-slip-card__title" :class="{'is-cjk-quote': isCjkQuoteTitle(props.title)}" data-slip-title>{{ props.title }}<span v-if="props.tag !== undefined" class="acv-slip-card__tag"> · {{ props.tag }}</span></p>
                    <p v-if="props.message !== ''" class="acv-slip-card__message" data-slip-message>{{ props.message }}</p>
                    <slot name="below" />
                </div>
            </div>
            <div v-if="props.actions.length > 0" class="acv-slip-card__actions">
                <button
                    v-for="item in props.actions"
                    :key="item.id"
                    type="button"
                    class="acv-slip-card__btn nb-ui-focus-ring"
                    :class="`is-${item.look}`"
                    :disabled="item.disabled"
                    v-bind="item.attrs"
                    @click="emit('act', item.id)"
                >
                    {{ item.label }}
                </button>
            </div>
        </div>
    </aside>
</template>

<style scoped>
.acv-slip-card {
    --acv-slip-tone: var(--accent-main);
    container-type: inline-size;
    display: block;
    min-width: 0;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background-color: var(--surface-elevated, var(--bg-panel));
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--bg-panel) 94%, transparent),
        0 4px 14px -4px color-mix(in srgb, var(--shadow-color) 9%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 5%, transparent);
}

:root[data-nb-appearance="dark"] .acv-slip-card {
    border-color: color-mix(in srgb, var(--text-main) 12%, var(--border-color));
    background-color: color-mix(in srgb, var(--text-main) 3%, var(--surface-elevated, var(--bg-input)));
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 7%, transparent),
        0 8px 20px -4px color-mix(in srgb, var(--shadow-color) 42%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 28%, transparent);
}

.acv-slip-card[data-slip-tone="warning"] {
    --acv-slip-tone: var(--status-warning);
}

.acv-slip-card[data-slip-tone="danger"] {
    --acv-slip-tone: var(--status-danger);
}

.acv-slip-card__body {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 13px;
}

.acv-slip-card__lead {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    align-items: center;
    gap: 10px;
}

/* 32×32（8px 圆角）柔和语义图标徽章，与右侧两行文案等高呼应。 */
.acv-slip-card__well {
    display: inline-flex;
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--acv-slip-tone) 10%, var(--bg-panel));
    color: var(--acv-slip-tone);
}

:root[data-nb-appearance="dark"] .acv-slip-card__well {
    background-color: color-mix(in srgb, var(--acv-slip-tone) 15%, var(--bg-panel));
}

.acv-slip-card__copy {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1px;
}

.acv-slip-card__title {
    margin: 0;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 1px);
    font-weight: var(--weight-strong);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.acv-slip-card__title.is-cjk-quote {
    text-indent: -0.4em;
}

.acv-slip-card__tag {
    color: var(--text-muted);
    font-weight: var(--weight-normal);
}

.acv-slip-card__message {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 17px;
    overflow-wrap: anywhere;
}

.acv-slip-card__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

/* 纸签按钮统一 28px 高与 6px 小按钮圆角（var(--radius-button-sm)），全签至多一个主按钮，次要操作为干净细边纸钮。 */
.acv-slip-card__btn {
    display: inline-flex;
    flex: none;
    height: 28px;
    align-items: center;
    justify-content: center;
    padding: 0 11px;
    border-radius: var(--radius-button-sm);
    font-size: var(--text-xs);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.acv-slip-card__btn:disabled {
    cursor: default;
    opacity: 0.55;
}

.acv-slip-card__btn.is-primary {
    border: var(--border-w) solid transparent;
    background-color: var(--accent-main);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--accent-main) 22%, transparent);
    color: var(--text-inverse);
    font-weight: var(--weight-medium);
}

.acv-slip-card__btn.is-primary:hover {
    background-color: color-mix(in srgb, var(--accent-main) 88%, var(--text-main));
}

.acv-slip-card__btn.is-secondary {
    border: var(--border-w) solid var(--border-color);
    background-color: var(--bg-panel);
    color: var(--text-main);
    font-weight: var(--weight-normal);
}

:root[data-nb-appearance="dark"] .acv-slip-card__btn.is-secondary {
    background-color: color-mix(in srgb, var(--text-main) 5%, var(--bg-panel));
}

.acv-slip-card__btn.is-secondary:hover {
    border-color: color-mix(in srgb, var(--text-main) 18%, var(--border-color));
    background-color: var(--bg-subtle);
}

.acv-slip-card__btn.is-ghost {
    border: var(--border-w) solid transparent;
    background-color: transparent;
    color: var(--text-secondary);
    font-weight: var(--weight-normal);
}

.acv-slip-card__btn.is-ghost:hover:enabled {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

/* 窄栏（含 380px、320px 侧栏）：折成紧凑两行，操作组左缘与标题左缘（32 + 10 = 42px）对齐。 */
@container (max-width: 520px) {
    .acv-slip-card__body {
        flex-direction: column;
        align-items: stretch;
        gap: 9px;
        padding: 10px 11px;
    }

    .acv-slip-card__lead {
        align-items: flex-start;
    }

    .acv-slip-card__well {
        margin-top: 1px;
    }

    .acv-slip-card__actions {
        flex-wrap: wrap;
        padding-left: 42px;
    }

    /* 没有底的按钮退回自己的内边距，让字而不是看不见的框与标题对齐。 */
    .acv-slip-card__btn.is-ghost:first-child {
        margin-left: -11px;
    }
}
</style>
