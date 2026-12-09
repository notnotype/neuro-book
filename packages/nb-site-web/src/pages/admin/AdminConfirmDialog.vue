<script setup lang="ts">
/**
 * 管理面板里一次处置的确认（t10 计划 3.13）：建在 nb-ui `AlertDialog` 上的薄壳，说清后果，确认后才调 `run`，结果在框里等：
 * 失败写在框的正文里、框留着，可以再试或取消。成功时关掉并发 `done`。
 *
 * 不拆给十二处调用各自接 `AlertDialog`：把 `Result` 译成“成功 `null`、失败一句给人看的话”并按码发 `missing`、`failed` 的这一段
 * 每处都一样，放在这里只写一份。
 *
 * `not_found`（对象已经不在了）另发 `missing`，列表该重取。别的失败照样写在正文里，另发 `failed` 带上失败：码说明页面上的状态已经
 * 过时（问卷各页的 `stale_revision`、`not_published` 这类）时，页面据此重读。统一处理接走的失败（`handled`，会话没了这类，页面已被带走）
 * 不写、不发，框直接关上。`rate_limited` 写不带秒数的那句（`dialogFailureText`）：框里的失败原因是静态的一段，不倒数。
 */

import {AlertDialog} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {Failure, Result} from "../../http/core";
import {dialogFailureText} from "../../http/failure-text";
import type {FailureOwner} from "../../http/failure-text";

const props = defineProps<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    /** 不能撤回或会让人失去访问的处置：确认按钮用危险色。 */
    danger?: boolean;
    run: () => Promise<Result<unknown>>;
    /** 失败码归哪个模块（失败文案取 `errors.<拥有者>`）；缺省是账号模块，问卷各页传 `feedback`。 */
    owner?: FailureOwner;
}>();
const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "done"): void;
    (event: "missing"): void;
    (event: "failed", failure: Failure): void;
}>();

const port = useText();

/** `AlertDialog` 的 `run`：成功回 `null`（框关上），失败回给人看的那句。 */
async function execute(): Promise<string | null> {
    const result = await props.run();
    if (result.ok) {
        emit("done");
        return null;
    }
    const failure = result.failure;
    if (failure.kind === "code" && failure.handled === true) return null;
    if (failure.kind === "code" && failure.code === "not_found") emit("missing");
    else emit("failed", failure);
    return port.t(dialogFailureText(props.owner ?? "identity", failure));
}
</script>

<template>
    <AlertDialog
        :open="props.open"
        :title="props.title"
        :confirm-label="props.confirmLabel"
        :tone="props.danger ? 'danger' : 'neutral'"
        :run="execute"
        data-site-admin-confirm
        @update:open="emit('update:open', $event)"
    >
        <template #description>
            <p class="admin-confirm__text">{{ props.description }}</p>
            <!-- 说明之后的补充（问卷发布前的摘要）；多数处置只有一句说明，不传。 -->
            <slot />
        </template>
    </AlertDialog>
</template>

<style scoped>
.admin-confirm__text {
    margin: 0;
}
</style>
