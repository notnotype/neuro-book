<script setup lang="ts">
/**
 * 强行解除独占写入的二次确认（同名 .md；docs/specs/canon/author-ui.md 输出 23）。受控：开着没有由宿主给；确认后在框里等结果
 * 是 nb-ui `AlertDialog` 的 `run`（进行中按钮不可用、不关，失败的原因写在框里），宿主只交回“成功”或一句原因。
 */
import {AlertDialog} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";

const props = defineProps<{
    open: boolean;
    holder: string;
    /** 点“强行解除”后调用：resolve `null` 关闭，resolve 字符串留着并把它写在框里。 */
    run: () => Promise<string | null>;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "closed"): void;
}>();

const text = useCanonText();
</script>

<template>
    <AlertDialog
        :open="props.open"
        :title="text('pending.breakExclusive.title', {holder: props.holder})"
        :confirm-label="text('pending.breakExclusive.confirm')"
        :cancel-label="text('pending.breakExclusive.cancel')"
        :run="props.run"
        @update:open="(value: boolean) => emit('update:open', value)"
        @closed="emit('closed')"
    >
        <template #description>
            <p class="text-[var(--text-secondary)]" data-break-exclusive-dialog>{{ text("pending.breakExclusive.body") }}</p>
        </template>
    </AlertDialog>
</template>
