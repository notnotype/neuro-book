<script setup lang="ts">
/**
 * 出题页的邀请条件（同名 .md；第 3 轮定稿）：收起时一行摘要，展开后两列。改动经 `model.ts` 的 `withAudience` 整份换新交出去。
 */

import type {Audience, Issue} from "@notnotype/nb-site-feedback-contract/constants";
import {Checkbox, Input, NumberInput, Select} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";

import {useAdminText} from "../text";
import {audienceListText, audienceSummary, audienceValueLabel} from "./audience-text";
import {AUDIENCE_VALUES, integerOf, withAudience} from "./model";
import type {AudienceList} from "./model";

const props = withDefaults(defineProps<{
    audience: Audience;
    open: boolean;
    issues: readonly Issue[];
    error?: {readonly path: string; readonly text: string};
}>(), {error: undefined});

const emit = defineEmits<{
    (event: "update:audience", audience: Audience): void;
    (event: "update:open", open: boolean): void;
}>();

const t = useAdminText();
const daysId = useId();
const localeId = useId();
const channelId = useId();
const revealId = useId();

/** 下拉里“不限”的值：取值表里没有星号，不会撞。 */
const ANY = "*";

const invalid = computed(() => new Set(props.issues.map((issue) => issue.path)));

const valueLabel = (list: AudienceList, value: string): string => audienceValueLabel(t, list, value);
const listText = (list: AudienceList, values: readonly string[]): string => audienceListText(t, list, values);
const summary = computed(() => audienceSummary(t, props.audience));

function change(next: Parameters<typeof withAudience>[1]): void {
    emit("update:audience", withAudience(props.audience, next));
}

/** 下拉的选项：不限、取值表里的每一个；草稿里有几个取值时另加一项写着它们。 */
function selectOptions(list: "locale" | "channel"): {value: string; label: string}[] {
    const base = [{value: ANY, label: t("admin.surveys.editor.audience.any")}, ...AUDIENCE_VALUES[list].map((value) => ({value, label: valueLabel(list, value)}))];
    const current = props.audience[list] ?? [];
    return current.length > 1 ? [...base, {value: current.join(","), label: listText(list, current)}] : base;
}

function selectValue(list: "locale" | "channel"): string {
    const current = props.audience[list] ?? [];
    return current.length === 0 ? ANY : current.join(",");
}

function setSelect(list: "locale" | "channel", value: string): void {
    change({key: list, values: value === ANY ? [] : value.split(",")});
}

function setOs(value: string, checked: boolean): void {
    const current = props.audience.os ?? [];
    change({key: "os", values: checked ? [...current, value] : current.filter((os) => os !== value)});
}

const daysText = computed(() => {
    const days = props.audience.minInstallDays;
    return days === undefined || !Number.isFinite(days) ? "" : String(days);
});

function setDays(text: string): void {
    change({key: "minInstallDays", value: text.trim() === "" ? undefined : integerOf(text)});
}
</script>

<template>
    <section class="audience-card" :class="{'is-open': open}">
        <button type="button" class="audience-card__head" :aria-expanded="open" :aria-controls="revealId" @click="emit('update:open', !open)">
            <span class="i-lucide-chevron-right audience-card__chevron" aria-hidden="true" />
            <span class="audience-card__title">{{ t("admin.surveys.editor.audience.title") }}</span>
            <span class="audience-card__summary">{{ summary }}</span>
        </button>
        <div :id="revealId" class="audience-card__reveal" :inert="!open">
            <div class="audience-card__grid">
                <div class="audience-card__field">
                    <span class="audience-card__label">{{ t("admin.surveys.editor.audience.version") }}</span>
                    <span class="audience-card__range">
                        <Input
                            size="sm"
                            :model-value="audience.appVersion?.min ?? ''"
                            :placeholder="t('admin.surveys.editor.audience.any')"
                            :aria-label="t('admin.surveys.editor.audience.versionMin')"
                            :invalid="invalid.has('audience.appVersion.min')"
                            @update:model-value="(value: string) => change({key: 'versionMin', value})"
                        />
                        <i>{{ t("admin.surveys.editor.audience.versionTo") }}</i>
                        <Input
                            size="sm"
                            :model-value="audience.appVersion?.max ?? ''"
                            :placeholder="t('admin.surveys.editor.audience.any')"
                            :aria-label="t('admin.surveys.editor.audience.versionMax')"
                            :invalid="invalid.has('audience.appVersion.max')"
                            @update:model-value="(value: string) => change({key: 'versionMax', value})"
                        />
                    </span>
                </div>
                <div class="audience-card__field">
                    <label class="audience-card__label" :for="daysId">{{ t("admin.surveys.editor.audience.installDays") }}</label>
                    <span class="audience-card__range">
                        <NumberInput :id="daysId" size="sm" min="0" :model-value="daysText" :placeholder="t('admin.surveys.editor.audience.any')" :invalid="invalid.has('audience.minInstallDays')" @update:model-value="setDays" />
                        <i>{{ t("admin.surveys.editor.audience.days") }}</i>
                    </span>
                </div>
                <div class="audience-card__field">
                    <span class="audience-card__label">{{ t("admin.surveys.editor.audience.os") }}</span>
                    <span class="audience-card__checks">
                        <Checkbox
                            v-for="os in AUDIENCE_VALUES.os"
                            :key="os"
                            :model-value="audience.os?.includes(os) ?? false"
                            :label="valueLabel('os', os)"
                            @update:model-value="(checked: boolean | 'indeterminate') => setOs(os, checked === true)"
                        />
                    </span>
                </div>
                <div class="audience-card__field">
                    <label class="audience-card__label" :for="localeId">{{ t("admin.surveys.editor.audience.locale") }}</label>
                    <Select :id="localeId" size="sm" :options="selectOptions('locale')" :model-value="selectValue('locale')" @update:model-value="(value: string) => setSelect('locale', value)" />
                </div>
                <div class="audience-card__field">
                    <label class="audience-card__label" :for="channelId">{{ t("admin.surveys.editor.audience.channel") }}</label>
                    <Select :id="channelId" size="sm" :options="selectOptions('channel')" :model-value="selectValue('channel')" @update:model-value="(value: string) => setSelect('channel', value)" />
                </div>
                <p class="audience-card__error">
                    <Transition name="audience-card-fade">
                        <span v-if="error !== undefined" :key="error.path" :data-survey-error="error.path">{{ error.text }}</span>
                    </Transition>
                </p>
            </div>
        </div>
    </section>
</template>

<style scoped>
/* 收起时一行摘要；展开后两列（第 3 轮定稿）。 */
.audience-card {
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.audience-card__head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    padding: 14px 16px;
    border: none;
    border-radius: var(--radius-panel);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.audience-card__chevron {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.audience-card.is-open .audience-card__chevron {
    transform: rotate(90deg);
}

.audience-card__title {
    flex: none;
    font-weight: var(--weight-medium);
}

.audience-card__summary {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.audience-card__reveal {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--motion-move) var(--ease-layout);
}

.audience-card.is-open .audience-card__reveal {
    grid-template-rows: 1fr;
}

.audience-card__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 16px;
    min-height: 0;
    padding: 0 16px;
    overflow: hidden;
}

.audience-card.is-open .audience-card__grid {
    padding-bottom: 12px;
}

.audience-card__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.audience-card__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.audience-card__range {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.audience-card__range i {
    flex: none;
    font-style: normal;
    color: var(--text-muted);
}

.audience-card__checks {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-height: var(--control-h-sm);
}

.audience-card__error {
    grid-column: 1 / -1;
    min-height: 18px;
    margin: 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.audience-card-fade-enter-active,
.audience-card-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.audience-card-fade-enter-from,
.audience-card-fade-leave-to {
    opacity: 0;
}
</style>
