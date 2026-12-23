<script setup lang="ts">
import {Button, SearchSelect, Tooltip} from "@notnotype/nb-ui/components";
import {useId} from "vue";

import type {ProfileView} from "../profile-view";
import {useAgentPageText} from "../text";

/** “岗位”一组里点开的那个岗位（同名 .md）：说明与问题、模型，下面的插槽放工具几节，末尾是用户级的打开与删除。 */
withDefaults(defineProps<{
    profile: ProfileView;
    disabled?: boolean;
}>(), {disabled: false});

const emit = defineEmits<{
    (e: "model", value: string): void;
    (e: "open-file"): void;
    (e: "delete"): void;
}>();

const text = useAgentPageText();
const modelHintId = useId();
</script>

<template>
    <div class="profile-detail" :data-profile-detail="profile.key">
        <div class="profile-detail__about">
            <p v-if="profile.description !== ''">{{ profile.description }}</p>
            <p class="profile-detail__meta">{{ text("profiles.head.meta", {key: profile.key, source: profile.source}) }}</p>
        </div>
        <div v-if="profile.notice !== null" class="profile-detail__notice" :data-tone="profile.notice.tone" data-profile-notice>
            <span :class="profile.notice.tone === 'danger' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'" class="profile-detail__notice-icon" aria-hidden="true" />
            <div>
                <p v-for="(line, index) in profile.notice.lines" :key="index">{{ line }}</p>
            </div>
        </div>
        <div class="profile-detail__row" data-profile-model>
            <div class="profile-detail__label">
                <span class="profile-detail__label-title">
                    {{ text("profiles.model.label") }}
                    <span v-if="profile.model.warning" class="i-lucide-triangle-alert profile-detail__reason" aria-hidden="true" />
                </span>
                <Tooltip :text="profile.model.hint" :disabled="profile.model.hint === ''">
                    <small :id="modelHintId" :class="{'is-warning': profile.model.warning}" data-profile-model-hint>{{ profile.model.hint }}</small>
                </Tooltip>
            </div>
            <SearchSelect
                :model-value="profile.model.value"
                :options="[...profile.model.options]"
                :disabled="disabled || profile.model.disabled"
                size="sm"
                :aria-label="text('profiles.model.label')"
                :aria-describedby="modelHintId"
                @update:model-value="(value: string) => emit('model', value)"
            />
        </div>

        <slot />

        <div v-if="profile.user" class="profile-detail__foot">
            <Button size="sm" variant="ghost" data-profile-open-file @click="emit('open-file')">{{ text("profiles.head.openFile") }}</Button>
            <Button size="sm" variant="danger-ghost" :disabled="disabled" data-profile-delete @click="emit('delete')">{{ text("profiles.head.delete") }}</Button>
        </div>
    </div>
</template>

<style scoped>
.profile-detail {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: 0 var(--space-6) var(--space-6);
}

.profile-detail__about {
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-secondary);
    user-select: text;
}

.profile-detail__about p,
.profile-detail__notice p {
    margin: 0;
    overflow-wrap: anywhere;
}

.profile-detail__meta {
    color: var(--text-muted);
}

/* 问题写全文：它往往是一条打包错误，要照着改文件。 */
.profile-detail__notice {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--status-warning);
    user-select: text;
}

.profile-detail__notice[data-tone="danger"] {
    color: var(--status-danger);
}

.profile-detail__notice-icon {
    width: 14px;
    height: 14px;
    flex: none;
    margin-top: 2px;
}

.profile-detail__row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(200px, 280px);
    align-items: center;
    gap: var(--space-4);
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
}

/* 文字块固定两行（20、2、18），同 SettingsRow：有没有问题、说明换成哪句，这一行都一样高。 */
.profile-detail__label {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.profile-detail__label-title {
    display: flex;
    height: 20px;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.profile-detail__label small {
    height: 18px;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
}

.profile-detail__label small.is-warning {
    color: var(--status-warning);
}

.profile-detail__reason {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--status-warning);
}

/* 按钮自己的内边距往外让出去，最右边的字与上面控件的右缘对齐。 */
.profile-detail__foot {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-right: calc(var(--space-4) * -1);
}

/* 卡片不到 600px：控件换到标题下面，同 SettingsRow。 */
@container (max-width: 600px) {
    .profile-detail__row {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-2);
    }
}
</style>
