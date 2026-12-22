<script setup lang="ts">
/** 设置卡片里能点开的一行（同名 .md）：整行是一个按钮，点开后内容在这一行下面就地展开。开没开由调用方记着。 */
import {Collapsible} from "@notnotype/nb-ui/components";
import {useId} from "vue";

defineOptions({name: "SettingsDisclosureRow"});

withDefaults(defineProps<{
    title: string;
    /** 标题下面一行小字；放不下时截断，全文在悬停里。 */
    description?: string | null;
    open: boolean;
    /** 行尾的状态：前面一个圆点按 `tone` 取色。 */
    status?: {readonly tone: "ok" | "warning" | "error"; readonly text: string} | null;
    /** 加在按钮上的属性（调用方的 `data-*` 定位点）。 */
    toggleAttrs?: Readonly<Record<string, string>>;
}>(), {description: null, status: null, toggleAttrs: () => ({})});

const emit = defineEmits<{(event: "toggle"): void}>();

defineSlots<{
    /** 展开后的内容。 */
    default(): unknown;
    /** 标题前的图标或头像。 */
    leading?(): unknown;
    /** 紧跟在标题后面的标记。 */
    badge?(): unknown;
    /** 按钮右边、不归它管的控件（开关、“更多”）；给了时展开的箭头挪到标题后面。 */
    actions?(): unknown;
}>();

const id = useId();
</script>

<template>
    <div class="settings-disclosure" data-settings-disclosure>
        <div class="settings-disclosure__bar">
            <button
                type="button"
                class="settings-disclosure__head nb-ui-focus-ring-inset"
                :aria-expanded="open"
                :aria-controls="open ? `${id}-body` : undefined"
                :aria-describedby="status === null ? undefined : `${id}-status`"
                v-bind="toggleAttrs"
                @click="emit('toggle')"
            >
                <slot name="leading" />
                <span class="settings-disclosure__text">
                    <span class="settings-disclosure__title-line">
                        <span class="settings-disclosure__title" :title="title">{{ title }}</span>
                        <slot name="badge" />
                        <span v-if="$slots.actions !== undefined" class="i-lucide-chevron-down settings-disclosure__chevron" aria-hidden="true" />
                    </span>
                    <span v-if="description !== null" class="settings-disclosure__description" :title="description">{{ description }}</span>
                </span>
                <span v-if="status !== null" :id="`${id}-status`" class="settings-disclosure__status" :data-tone="status.tone" data-settings-disclosure-status>{{ status.text }}</span>
                <span v-if="$slots.actions === undefined" class="i-lucide-chevron-down settings-disclosure__chevron" aria-hidden="true" />
            </button>
            <div v-if="$slots.actions !== undefined" class="settings-disclosure__actions"><slot name="actions" /></div>
        </div>
        <div :id="`${id}-body`">
            <Collapsible :open="open">
                <slot />
            </Collapsible>
        </div>
    </div>
</template>

<style scoped>
/* 卡片的左右内边距让给整行：行的底色铺到卡片边上，里面的内容与别的行仍在同一条线上。 */
.settings-disclosure {
    margin-inline: calc(-1 * var(--space-6));
}

.settings-disclosure__bar {
    display: flex;
    align-items: center;
}

.settings-disclosure__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
    padding-right: var(--space-6);
}

.settings-disclosure__head {
    display: flex;
    min-width: 0;
    flex: 1;
    min-height: 60px;
    align-items: center;
    gap: var(--space-5);
    padding: var(--space-4) var(--space-6);
    border: 0;
    border-radius: var(--radius-panel);
    background: none;
    color: var(--text-main);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.settings-disclosure__head:hover {
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.settings-disclosure__text {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-1);
}

.settings-disclosure__title-line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

.settings-disclosure__title,
.settings-disclosure__description {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.settings-disclosure__title {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.settings-disclosure__description {
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.settings-disclosure__status {
    --settings-disclosure-dot: var(--status-success);
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
}

.settings-disclosure__status::before {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--settings-disclosure-dot);
    content: "";
}

.settings-disclosure__status[data-tone="warning"] {
    --settings-disclosure-dot: var(--status-warning);
}

.settings-disclosure__status[data-tone="error"] {
    --settings-disclosure-dot: var(--status-danger);
}

.settings-disclosure__chevron {
    width: 16px;
    height: 16px;
    flex: none;
    color: var(--text-muted);
    transition: rotate var(--motion-move) var(--ease-layout);
}

.settings-disclosure__head[aria-expanded="true"] .settings-disclosure__chevron {
    rotate: 180deg;
}
</style>
