<script setup lang="ts">
import type {ComposerGroupView, ComposerModelView} from "../../types";
import {useAgentText} from "../host";
import AgentIcon from "./AgentIcon.vue";

/** 模型列表里的一行（行为见同名 `.md`）：左边是星，点其余地方选它。 */
const props = defineProps<{
    model: ComposerModelView;
    /** 窗口与单价，已经排好的一段文字；不知道时为空串。 */
    facts: string;
    /** 用不了的原因；有它时不能选。 */
    reason: string | null;
    /** `reason` 说的是这场对话换不过去，不是模型出了问题。 */
    locked?: boolean;
    group: ComposerGroupView | null;
    active: boolean;
    starred: boolean;
    canStar: boolean;
    showImageSupport: boolean;
    /** 排在最前面的那几个：不在服务商的组里，整家用不了的原因也写在行里。 */
    card?: boolean;
}>();
const emit = defineEmits<{
    (e: "select"): void;
    (e: "star"): void;
}>();

const {t} = useAgentText();
</script>

<template>
    <div class="acv-model-row" :class="{'is-active': props.active, 'is-off': props.reason !== null}" data-model-row>
        <button
            type="button"
            class="acv-model-row__pick"
            :disabled="props.reason !== null"
            :aria-current="props.active ? 'true' : undefined"
            :data-model-picker-model="props.model.key"
            :data-roving="props.reason === null ? '' : undefined"
            @click="emit('select')"
        >
            <AgentIcon v-if="props.group !== null" :icon="props.group.icon" :size="15" class="acv-model-row__icon" />
            <span class="acv-model-row__main">
                <span class="acv-model-row__name" :title="props.model.label">{{ props.model.label }}</span>
                <span v-if="props.model.reasoning === true" class="i-lucide-brain acv-model-row__cap" role="img" :title="t('composer.model.reasoning')" :aria-label="t('composer.model.reasoning')" />
                <span v-if="props.showImageSupport && !props.model.supportsImages" class="i-lucide-image-off acv-model-row__cap" role="img" :title="t('composer.model.noImages')" :aria-label="t('composer.model.noImages')" />
            </span>
            <span v-if="props.card && props.group !== null" class="acv-model-row__origin" :title="props.group.name"><span>{{ props.group.name }}</span></span>
            <span class="acv-model-row__facts">
                <!-- 整组的原因写在组头上，行里只写自己的；最前面那几个没有组头，两种都写。 -->
                <span v-if="props.reason !== null && (props.card || props.reason !== props.group?.unavailable)" class="acv-model-row__reason" :class="{'is-locked': props.locked}" :title="props.reason ?? undefined">{{ props.reason }}</span>
                <span v-else>{{ props.facts }}</span>
            </span>
            <span class="acv-model-row__check" :class="{'i-lucide-check': props.active}" aria-hidden="true" />
        </button>
        <button
            v-if="props.canStar"
            type="button"
            class="acv-model-row__star"
            :class="{'is-on': props.starred}"
            tabindex="-1"
            :aria-pressed="props.starred"
            :title="props.starred ? t('composer.model.unstar') : t('composer.model.star')"
            :aria-label="`${props.starred ? t('composer.model.unstar') : t('composer.model.star')} ${props.model.label}`"
            :data-model-picker-star="props.model.key"
            @click="emit('star')"
        >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.4 1.1 6.3L12 17.2l-5.7 3 1.1-6.3L2.8 9.5l6.4-.9z" /></svg>
        </button>
    </div>
</template>

<style scoped>
.acv-model-row {
    position: relative;
    flex: none;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.acv-model-row:not(.is-off):hover {
    background: var(--overlay-item-active, var(--bg-hover));
}

.acv-model-row.is-active {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
}

.acv-model-row__pick {
    display: flex;
    width: 100%;
    min-width: 0;
    height: 30px;
    align-items: center;
    gap: 8px;
    padding: 0 8px 0 26px;
    border-radius: inherit;
    text-align: left;
}

.acv-model-row__pick:disabled {
    cursor: not-allowed;
}

.acv-model-row__pick:focus-visible,
.acv-model-row__star:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}

.acv-model-row__icon {
    flex: none;
}

.acv-model-row__main {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    align-items: center;
    gap: 5px;
}

.acv-model-row__name {
    overflow: hidden;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-active .acv-model-row__name {
    color: var(--accent-text);
}

.is-off .acv-model-row__name {
    color: var(--text-muted);
    font-weight: var(--weight-normal);
}

.is-off :is(.acv-model-row__icon, .acv-model-row__cap) {
    opacity: 0.55;
}

.acv-model-row__cap {
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--text-muted);
}

.acv-model-row__facts {
    max-width: 50%;
    flex: none;
    overflow: hidden;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-model-row__reason {
    color: var(--status-warning);
}

.acv-model-row__reason.is-locked {
    color: var(--text-muted);
}

/* 来自哪一家：放不下时整个收掉（折到第二行、被裁去），名字与单价留着，图标仍认得出是哪家。 */
.acv-model-row__origin {
    display: flex;
    min-width: 0;
    height: 1lh;
    flex: 0 999 auto;
    flex-wrap: wrap;
    justify-content: flex-end;
    overflow: hidden;
    color: var(--text-muted);
}

.acv-model-row__origin::before {
    width: 0;
    height: 1lh;
    content: "";
}

.acv-model-row__origin > span {
    max-width: 7em;
    flex: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-model-row__check {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--accent-text);
}

/* 星平时不出现，标过的常显；占的是行首的缩进，出现时不挪动别的东西。 */
.acv-model-row__star {
    position: absolute;
    top: 50%;
    left: 1px;
    display: grid;
    width: 24px;
    height: 24px;
    place-items: center;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    opacity: 0;
    transform: translateY(-50%);
    transition: opacity var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-model-row__star svg {
    width: 13px;
    height: 13px;
    fill: none;
    stroke: currentcolor;
    stroke-linejoin: round;
    stroke-width: 1.8;
}

.acv-model-row:hover .acv-model-row__star,
.acv-model-row:focus-within .acv-model-row__star,
.acv-model-row__star.is-on {
    opacity: 1;
}

.acv-model-row__star:hover {
    color: var(--text-main);
}

.acv-model-row__star.is-on {
    color: var(--sky-mark);
}

.acv-model-row__star.is-on svg {
    fill: currentcolor;
}

/* 手指按得到但没有悬停的屏幕上，星一直在。 */
@media (hover: none) {
    .acv-model-row__star {
        opacity: 1;
    }
}
</style>
