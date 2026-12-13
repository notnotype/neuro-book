<script setup lang="ts">
/**
 * 撤下、下架、拒绝这类带理由的确认框：建在 nb-ui 的 `AlertDialog` 上，确认时在框里等结果（`run`），
 * 失败把原因写在框里，输入的理由不丢。`required` 为真时理由必填（管理员处置），否则可留空（作者收回自己的东西）。
 */
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";
import {AlertDialog, Textarea} from "@notnotype/nb-ui/components";
import {ref, watch} from "vue";

import {useAppContext} from "../app-context";
import type {ApiResult} from "../http/api";
import {useMarketText} from "../text";
import type {WriteState} from "./use-write";

const props = withDefaults(
    defineProps<{
        readonly open: boolean;
        readonly title: string;
        readonly description: string;
        readonly confirmLabel: string;
        readonly write: WriteState;
        /** 提交理由；理由为空串时传空串，由调用方决定要不要带。 */
        readonly action: (reason: string) => Promise<ApiResult<unknown>>;
        readonly required?: boolean;
        /** 不要理由输入（恢复、释放这类只确认的操作）。 */
        readonly noReason?: boolean;
    }>(),
    {required: false, noReason: false},
);
const emit = defineEmits<{(event: "update:open", value: boolean): void; (event: "done"): void}>();

const ctx = useAppContext();
const t = useMarketText();
const reason = ref("");

watch(
    () => props.open,
    (open) => {
        if (open) {
            reason.value = "";
            props.write.clear();
        }
    },
);

async function run(): Promise<string | null> {
    const text = reason.value.trim();
    if (props.required && !props.noReason && text === "") return t("console.dialog.reasonRequired");
    const result = await props.write.run(() => props.action(props.noReason ? "" : text));
    if (result.ok) {
        emit("done");
        return null;
    }
    if (result.failure.kind === "code" && result.failure.code === "unauthenticated") return t("console.expired");
    const {key, params} = ctx.failureText(result.failure);
    return t(key, params);
}
</script>

<template>
    <AlertDialog
        :open="open"
        :title="title"
        :confirm-label="confirmLabel"
        :run="run"
        size="wide"
        data-reason-dialog
        @update:open="(value: boolean) => emit('update:open', value)"
    >
        <template #description>
            <p class="market-reason__desc">{{ description }}</p>
            <Textarea v-if="!noReason" v-model="reason" :rows="3" :maxlength="MARKET_LIMITS.reasonMax" :placeholder="t('console.dialog.reasonPlaceholder')" :aria-label="required ? t('console.dialog.reasonLabel') : t('console.dialog.reasonOptional')" data-reason-input />
        </template>
    </AlertDialog>
</template>

<style scoped>
.market-reason__desc {
    margin: 0 0 var(--space-3);
}
</style>
