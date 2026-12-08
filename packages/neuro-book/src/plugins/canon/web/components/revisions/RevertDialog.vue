<script setup lang="ts">
/**
 * 还原的对话框（docs/specs/canon/author-ui.md 输出 22、29、30）：预览中、没有依赖（带来的变化与“还原”）、有依赖（依赖它的修订
 * 从新到旧与“连同这些一起还原”）、不能还原（只写原因）。受控：阶段、预览的结果、原因都由宿主给（`revert.ts`）；结果回来之前
 * 宿主让 `saving` 为真，对话框不关、按钮不可用。
 */
import {computed} from "vue";

import {Button, ModalDialog} from "@notnotype/nb-ui/components";
import type {NeededAuthorization} from "@notnotype/nb-canon";

import type {RevertPhase} from "../../revert";
import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    open: boolean;
    /** 原来那次修订的标题；还不知道时为空。 */
    title?: string;
    phase: RevertPhase;
    /** 没有依赖时：带来的变化，一句一行。 */
    impact?: readonly string[];
    /** 有依赖时：依赖它的修订的标题，从新到旧；还没读到的为 null。 */
    dependents?: readonly (string | null)[];
    /** 依赖的修订里没列出来的条数。 */
    moreDependents?: number;
    /** 需要作者确认的受保护变更列表（如决定）。 */
    needed?: readonly NeededAuthorization[];
    /** 作者是否已勾选确认受保护变更。 */
    authorConfirmed?: boolean;
    /** 世界已变动并重预览，提醒重新确认。 */
    confirmStale?: boolean;
    /** 不能还原的原因，或世界写不了的原因；没有时为空。 */
    reason?: string;
    /** 还原被拒收的原因（`role="alert"`）。 */
    error?: string;
    /** 结局不明：给“再查一次”。 */
    recheck?: boolean;
    saving?: boolean;
}>(), {title: "", impact: () => [], dependents: () => [], moreDependents: 0, needed: () => [], authorConfirmed: false, confirmStale: false, reason: "", error: "", recheck: false, saving: false});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "update:authorConfirmed", value: boolean): void;
    (event: "confirm"): void;
    (event: "recheck"): void;
    /** 关闭的动画结束了（nb-ui `ModalDialog` 的 `closed`）。 */
    (event: "closed"): void;
}>();

const text = useCanonText();
const needsConfirm = computed(() => props.needed.length > 0);
const confirmable = computed(() => (props.phase === "ready" || props.phase === "dependents") && props.reason === "" && !props.saving && (!needsConfirm.value || props.authorConfirmed));
</script>

<template>
    <!-- 挡页面：确认，还原要先预览、按阶段换确认钮或只留“关闭”、勾了作者确认才放行，`AlertDialog` 成品装不下这几个阶段 -->
    <ModalDialog
        :open="props.open"
        size="md"
        :close-on-overlay="false"
        :dirty="false"
        :title="props.title === '' ? text('revert.titleUnknown') : text('revert.title', {title: props.title})"
        :busy="props.saving"
        :close-on-request="!props.saving"
        @update:open="(value: boolean) => emit('update:open', value)"
        @closed="emit('closed')"
    >
        <div class="flex flex-col gap-2 text-[length:var(--text-sm)]" data-revert-dialog :data-phase="props.phase">
            <p v-if="props.phase === 'previewing'" role="status" class="text-[var(--text-muted)]">{{ text("edit.previewing") }}</p>
            <template v-else-if="props.phase === 'ready'">
                <p class="text-[var(--text-secondary)]">{{ text("revert.impact") }}</p>
                <ul class="m-0 list-none p-0 text-[var(--text-main)]" data-revert-impact>
                    <li v-for="(line, index) in props.impact" :key="index">{{ line }}</li>
                </ul>
            </template>
            <template v-else-if="props.phase === 'dependents'">
                <p class="text-[var(--text-secondary)]">{{ text("revert.dependents") }}</p>
                <ul class="m-0 list-disc pl-5 text-[var(--text-main)]" data-revert-dependents>
                    <li v-for="(title, index) in props.dependents" :key="index">{{ title ?? text("entries.loading") }}</li>
                    <li v-if="props.moreDependents > 0" class="text-[var(--text-muted)]">{{ text("revert.moreDependents", {count: props.moreDependents}) }}</li>
                </ul>
            </template>
            <div v-if="(props.phase === 'ready' || props.phase === 'dependents') && props.needed.length > 0" class="mt-1 flex flex-col gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--bg-subtle)] p-2.5" data-revert-author-confirm>
                <p class="font-medium text-[var(--text-main)]">{{ text("revert.authorConfirmHeading") }}</p>
                <ul class="m-0 list-disc pl-5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    <li v-for="(item, index) in props.needed" :key="`${item.decision}:${item.transition}:${index}`">{{ item.decision }} · {{ item.transition }}</li>
                </ul>
                <p v-if="props.confirmStale" role="status" class="text-[length:var(--text-xs)] text-[var(--status-warning)]" data-revert-confirm-stale>{{ text("revert.authorConfirmStale") }}</p>
                <label class="flex cursor-pointer items-center gap-2 text-[var(--text-main)]">
                    <input type="checkbox" :checked="props.authorConfirmed" :disabled="props.saving" data-revert-confirm-checkbox @change="emit('update:authorConfirmed', ($event.target as HTMLInputElement).checked)">
                    <span>{{ text("revert.authorConfirmCheck") }}</span>
                </label>
            </div>
            <p v-if="props.reason !== ''" :role="props.phase === 'blocked' ? undefined : 'status'" class="text-[var(--text-secondary)]" data-revert-reason>{{ props.reason }}</p>
            <p v-if="props.error !== ''" role="alert" class="flex flex-wrap items-center gap-2 text-[var(--status-danger)]">
                {{ props.error }}
                <Button v-if="props.recheck" size="sm" variant="ghost" @click="emit('recheck')">{{ text("failure.recheck") }}</Button>
            </p>
        </div>
        <template #footer="{cancel}">
            <Button variant="ghost" :disabled="props.saving" @click="cancel()">{{ text(props.phase === "blocked" ? "notice.close" : "edit.cancel") }}</Button>
            <Button variant="primary" v-if="props.phase !== 'blocked'" :disabled="!confirmable" @click="emit('confirm')">{{ text(needsConfirm ? "revert.authorConfirmAction" : props.phase === "dependents" ? "revert.withDependents" : "revert.confirm") }}</Button>
        </template>
    </ModalDialog>
</template>
