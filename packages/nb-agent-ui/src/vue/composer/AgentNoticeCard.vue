<script setup lang="ts">
/** 输入框上方独立悬停的模型故障轻浮暖纸签（同名 .md）：极简单层卡片，直白写明原因与一步修复/解除动作，不焊进输入框、不堆冗余模型芯片。 */
import type {ComposerModelFaultView} from "../../types";

defineOptions({name: "AgentNoticeCard"});

const props = defineProps<{
    notice: ComposerModelFaultView;
}>();

const isCjkQuoteTitle = (title: string | undefined): boolean => title !== undefined && /^[\u201c\u300c\u300e]/u.test(title);

const emit = defineEmits<{
    (e: "act", action: string): void;
}>();
</script>

<template>
    <aside
        class="acv-notice-card"
        :data-fault-tone="props.notice.tone ?? 'warning'"
        role="alert"
        data-composer-availability
        data-notice-card
    >
        <div class="acv-notice-card__body">
            <div class="acv-notice-card__lead">
                <span class="acv-notice-card__well" aria-hidden="true">
                    <span
                        :class="[props.notice.icon ?? (props.notice.tone === 'danger' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'), 'acv-notice-card__icon']"
                    />
                </span>
                <div class="acv-notice-card__copy">
                    <p
                        v-if="props.notice.title !== undefined"
                        class="acv-notice-card__title"
                        :class="{'is-cjk-quote': isCjkQuoteTitle(props.notice.title)}"
                    >{{ props.notice.title }}</p>
                    <p v-if="props.notice.message !== ''" class="acv-notice-card__message">{{ props.notice.message }}</p>
                </div>
            </div>
            <div v-if="props.notice.actions.length > 0" class="acv-notice-card__actions">
                <button
                    v-for="(item, index) in props.notice.actions"
                    :key="item.id"
                    type="button"
                    class="acv-notice-card__btn nb-ui-focus-ring"
                    :class="index === 0 ? 'is-primary' : 'is-secondary'"
                    :data-availability-action="item.id"
                    @click="emit('act', item.id)"
                >
                    {{ item.label }}
                </button>
            </div>
        </div>
    </aside>
</template>

<style scoped>
.acv-notice-card {
    --acv-brow-tone: var(--status-warning);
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

:root[data-nb-appearance="dark"] .acv-notice-card {
    border-color: color-mix(in srgb, var(--text-main) 12%, var(--border-color));
    background-color: color-mix(in srgb, var(--text-main) 3%, var(--surface-elevated, var(--bg-input)));
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 7%, transparent),
        0 8px 20px -4px color-mix(in srgb, var(--shadow-color) 42%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 28%, transparent);
}

.acv-notice-card[data-fault-tone="danger"] {
    --acv-brow-tone: var(--status-danger);
}

.acv-notice-card__body {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 13px;
}

.acv-notice-card__lead {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    align-items: center;
    gap: 10px;
}

/* 32×32（8px 圆角）柔和语义图标徽章，与右侧两行文案等高呼应。 */
.acv-notice-card__well {
    display: inline-flex;
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--acv-brow-tone) 10%, var(--bg-panel));
    color: var(--acv-brow-tone);
}

:root[data-nb-appearance="dark"] .acv-notice-card__well {
    background-color: color-mix(in srgb, var(--acv-brow-tone) 15%, var(--bg-panel));
}

.acv-notice-card__icon {
    width: 15px;
    height: 15px;
}

.acv-notice-card__copy {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1px;
}

.acv-notice-card__title {
    margin: 0;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 1px);
    font-weight: var(--weight-strong);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.acv-notice-card__title.is-cjk-quote {
    text-indent: -0.4em;
}

.acv-notice-card__message {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 17px;
    overflow-wrap: anywhere;
}

.acv-notice-card__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

/* 纸签按钮统一 28px 高与 6px 小按钮圆角（var(--radius-button-sm)），全签至多一个主按钮，次要操作为干净细边纸钮。 */
.acv-notice-card__btn {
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

.acv-notice-card__btn.is-primary {
    border: var(--border-w) solid transparent;
    background-color: var(--accent-main);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--accent-main) 22%, transparent);
    color: var(--text-inverse);
    font-weight: var(--weight-medium);
}

.acv-notice-card__btn.is-primary:hover {
    background-color: color-mix(in srgb, var(--accent-main) 88%, var(--text-main));
}

.acv-notice-card__btn.is-secondary {
    border: var(--border-w) solid var(--border-color);
    background-color: var(--bg-panel);
    color: var(--text-main);
    font-weight: var(--weight-normal);
}

:root[data-nb-appearance="dark"] .acv-notice-card__btn.is-secondary {
    background-color: color-mix(in srgb, var(--text-main) 5%, var(--bg-panel));
}

.acv-notice-card__btn.is-secondary:hover {
    border-color: color-mix(in srgb, var(--text-main) 18%, var(--border-color));
    background-color: var(--bg-subtle);
}

/* 窄栏（<= 460px，含 380px/320px 侧栏）：自然折为紧凑两行，操作组左缘与标题左缘（32 + 10 = 42px）严丝合缝对齐。 */
@container (max-width: 460px) {
    .acv-notice-card__body {
        flex-direction: column;
        align-items: stretch;
        gap: 9px;
        padding: 10px 11px;
    }

    .acv-notice-card__lead {
        align-items: flex-start;
    }

    .acv-notice-card__well {
        margin-top: 1px;
    }

    .acv-notice-card__actions {
        flex-wrap: wrap;
        padding-left: 42px;
    }
}
</style>
