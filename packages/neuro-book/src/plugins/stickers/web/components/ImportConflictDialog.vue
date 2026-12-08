<script setup lang="ts">
import {Button, ModalDialog} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useStickersPageText} from "../text";

interface PreviewItem {
    readonly url: string;
    readonly label: string;
}

/** 导入同名时的对话框（同名 .md）。 */
const props = withDefaults(defineProps<{
    open: boolean;
    name: string;
    existing: {readonly title: string; readonly count: number; readonly items: readonly PreviewItem[]};
    incoming: {readonly title: string; readonly count: number | null; readonly items: readonly PreviewItem[]};
    copyAs: string | null;
    /** 已有的包拿不到版本令牌（服务端读不到）：不能替换，只能另存。 */
    canReplace?: boolean;
    busy?: boolean;
    status?: string;
}>(), {canReplace: true, busy: false, status: ""});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "choose", mode: "copy" | "replace"): void;
}>();

const text = useStickersPageText();
const note = computed(() => (props.status !== "" ? props.status : props.canReplace ? text("dialog.conflict.replaceNote") : text("dialog.conflict.noToken")));
</script>

<template>
    <!-- 挡页面：确认，覆盖已有表情包收不回；“另存”与“覆盖”两个出口都要在框里等结果并写失败原因，AlertDialog 的第三个出口不支持 run，暂不能换成品 -->
    <ModalDialog
        :open="open"
        size="sm"
        :title="text('dialog.conflict.title', {name})"
        closable
        :show-footer="true"
        :busy="busy"
        data-sticker-conflict
        @update:open="(value: boolean) => emit('update:open', value)"
    >
        <div class="conflict">
            <div v-for="side in [{id: 'existing', label: text('dialog.conflict.existing'), data: existing}, {id: 'incoming', label: text('dialog.conflict.incoming'), data: incoming}]" :key="side.id" class="conflict__side" :data-conflict-side="side.id">
                <span class="conflict__label">{{ side.label }}</span>
                <div class="conflict__strip">
                    <span v-for="item in side.data.items" :key="item.label" class="conflict__slot"><img :src="item.url" alt="" /></span>
                </div>
                <span class="conflict__title">{{ side.data.title }}</span>
                <span class="conflict__count">{{ side.data.count === null ? text("dialog.conflict.countUnknown") : text("dialog.conflict.count", {count: String(side.data.count)}) }}</span>
            </div>
        </div>
        <p class="conflict__status" :class="{'is-error': status !== ''}" role="status" data-conflict-status>{{ note }}</p>
        <template #footer>
            <div class="conflict__footer">
                <Button size="sm" variant="ghost" :disabled="busy" @click="emit('update:open', false)">{{ text("dialog.cancel") }}</Button>
                <span class="conflict__spacer" />
                <Button size="sm" variant="secondary" :disabled="busy || copyAs === null" data-conflict-copy @click="emit('choose', 'copy')">{{ copyAs === null ? text("dialog.conflict.copyUnavailable") : text("dialog.conflict.copyAs", {name: copyAs}) }}</Button>
                <Button size="sm" variant="danger" :disabled="busy || !canReplace" data-conflict-replace @click="emit('choose', 'replace')">{{ text("dialog.conflict.replace") }}</Button>
            </div>
        </template>
    </ModalDialog>
</template>

<style scoped>
.conflict {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-5);
}

.conflict__side {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.conflict__label {
    margin-bottom: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.conflict__strip {
    display: flex;
    gap: var(--space-1);
    min-height: 40px;
    margin-bottom: var(--space-2);
}

.conflict__slot {
    display: flex;
    width: 40px;
    height: 40px;
    align-items: center;
    justify-content: center;
    padding: 3px;
    overflow: hidden;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.conflict__slot > img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
}

.conflict__title {
    font-weight: 600;
    overflow-wrap: anywhere;
}

.conflict__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 固定高度的一行：写“替换会删掉已有的这个包”，失败时换成原因；页脚被自己的按钮占了，Dialog 的状态行出不来。 */
.conflict__status {
    min-height: 36px;
    margin: var(--space-3) 0 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.conflict__status.is-error {
    color: var(--status-danger);
}

.conflict__footer {
    display: flex;
    width: 100%;
    align-items: center;
    gap: var(--space-2);
}

.conflict__spacer {
    flex: 1;
}
</style>
