<script setup lang="ts">
/**
 * 账号页的“邀请码”一节（t10 计划 3.12；`site.accounts` 输出 18；审定 D10 加“停用”）：每个码一行，写已用次数、可用次数与过期时间，
 * 还能用的可以复制邀请链接（`/register?invite=<码>`，注册页会预填）与停用。
 *
 * - 同时有效的码到了上限（`INVITE_CODE_ACTIVE_LIMIT`）时“生成邀请码”不可用，旁边写原因；没到时写还能生成几个。列表可能是旧的，
 *   服务端仍可能回 `invite_code_limit`：写状态行、重取列表。
 * - 停用不能撤回，先确认，结果在确认框里等（`AlertDialog` 的 `run`）。已停用的再停用照样成功（合同），所以回来的那一项直接换上。
 * - 状态行放在标题行（`statusInHead`）：节底已经有配额说明，两段说明挤在按钮旁边哪段都写不全。
 */

import {INVITE_CODE_ACTIVE_LIMIT} from "@notnotype/nb-site-identity-contract/constants";
import type {InviteCodeItem} from "@notnotype/nb-site-identity-contract/constants";
import {AlertDialog, Button, CopyButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, shallowRef, useTemplateRef} from "vue";

import {useSite} from "../../context";
import {locale} from "../../locale";
import {dialogFailureText} from "../../http/failure-text";
import {useSiteText} from "../../text";
import {useFormFeedback} from "../form-feedback";
import type {RemoteList} from "./account-lists";
import AccountSection from "./AccountSection.vue";

const props = defineProps<{invites: RemoteList<InviteCodeItem>}>();

const {identity, clock} = useSite();
const t = useSiteText();

const section = useTemplateRef<InstanceType<typeof AccountSection>>("section");
const root = computed(() => section.value?.root ?? null);
const feedback = useFormFeedback<never>(root, clock);
const {status, statusText, statusSpoken} = feedback;

const generating = shallowRef(false);
const port = useText();
/** 确认停用的对话框开着没有，与要停用的那个码。分开记：对话框关上之后（淡出期间）标题仍要写着那个码。 */
const confirmOpen = shallowRef(false);
const confirming = shallowRef<InviteCodeItem>();

const usableCount = computed(() => props.invites.items.value.filter((item) => item.usable).length);
const full = computed(() => usableCount.value >= INVITE_CODE_ACTIVE_LIMIT);

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, {year: "numeric", month: "numeric", day: "numeric"}));

/** 邀请链接：注册页认 `?invite=` 并预填（`site.accounts` 输出 18）。 */
function inviteLink(item: InviteCodeItem): string {
    return new URL(`/register?invite=${encodeURIComponent(item.code)}`, window.location.origin).href;
}

function usage(item: InviteCodeItem): string {
    return item.maxUses === null ? t("account.invites.used", {count: item.usedCount}) : t("account.invites.usedOf", {count: item.usedCount, max: item.maxUses});
}

async function reload(): Promise<void> {
    const result = await props.invites.reload();
    if (!result.ok) feedback.showFailure(result.failure);
}

async function generate(): Promise<void> {
    if (generating.value || full.value || feedback.waiting.value) return;
    generating.value = true;
    feedback.reset();
    try {
        const result = await identity.createInviteCode();
        if (!result.ok) {
            feedback.showFailure(result.failure);
            // 列表旧了（别的标签页刚生成过）：重取，按钮跟着变成不可用。
            if (result.failure.kind === "code" && result.failure.code === "invite_code_limit") await props.invites.reload();
            return;
        }
        await reload();
    } finally {
        generating.value = false;
    }
}

function askDisable(item: InviteCodeItem): void {
    confirming.value = item;
    confirmOpen.value = true;
}

/**
 * `AlertDialog` 的 `run`：停用的结果在框里等。成功重取列表、关框；`not_found`（码已经不在了）本节状态行写原因、重取列表、关框；
 * 统一处理接走的失败（页面已被带走）也直接关；别的失败写在框里，可以再试。
 */
async function disable(): Promise<string | null> {
    const item = confirming.value;
    if (item === undefined) return null;
    feedback.reset();
    const result = await identity.disableInviteCode(item.id);
    if (result.ok) {
        await reload();
        return null;
    }
    const failure = result.failure;
    if (failure.kind === "code" && failure.handled === true) return null;
    if (failure.kind === "code" && failure.code === "not_found") {
        feedback.showFailure(failure);
        await props.invites.reload();
        return null;
    }
    return port.t(dialogFailureText("identity", failure));
}
</script>

<template>
    <AccountSection
        id="invites"
        ref="section"
        padding="list"
        :title="t('account.invites.title')"
        :count="props.invites.items.value.length > 0 ? t('account.invites.count', {count: props.invites.items.value.length}) : ''"
        :status-text="statusText"
        :status-reason="status?.reason"
        :status-spoken="statusSpoken"
        :status-tone="status?.tone === 'success' ? 'success' : 'danger'"
        status-in-head
    >
        <TransitionGroup name="account-row" tag="ul" class="account-rows">
            <li v-for="item in props.invites.items.value" :key="item.id" :data-site-account-invite="item.code" :data-site-account-invite-usable="item.usable ? 'true' : 'false'">
                <span class="account-rows__main account-code">{{ item.code }}</span>
                <span class="account-rows__meta account-invites__meta">
                    <template v-if="item.usable">
                        <span>{{ usage(item) }}</span>
                        <time v-if="item.expiresAt !== null" :datetime="item.expiresAt">{{ t("account.invites.expires", {time: dateFormat.format(new Date(item.expiresAt))}) }}</time>
                    </template>
                    <span v-else>{{ t("account.invites.unusable") }}</span>
                </span>
                <span v-if="item.usable" class="account-rows__actions">
                    <CopyButton :text="inviteLink(item)" :label="t('account.invites.copy')" data-site-account-invite-copy />
                    <Button
                        variant="ghost"
                        size="sm"
                        :aria-label="t('account.invites.disableNamed', {code: item.code})"
                        data-site-account-invite-disable
                        @click="askDisable(item)"
                    >{{ t("account.invites.disable") }}</Button>
                </span>
            </li>
            <li v-if="props.invites.items.value.length === 0" key="empty" class="account-invites__empty">{{ t("account.invites.empty") }}</li>
        </TransitionGroup>
        <template #actions>
            <Button variant="secondary" :disabled="full || generating || feedback.waiting.value" :loading="generating" aria-describedby="account-invites-quota" data-site-account-invite-generate @click="generate">{{ t("account.invites.generate") }}</Button>
            <span id="account-invites-quota" class="account-invites__quota" data-site-account-invite-quota>{{
                full ? t("account.invites.full", {limit: INVITE_CODE_ACTIVE_LIMIT}) : t("account.invites.remaining", {count: INVITE_CODE_ACTIVE_LIMIT - usableCount})
            }}</span>
        </template>
        <AlertDialog
            :open="confirmOpen"
            :title="confirming === undefined ? '' : t('account.invites.disableTitle', {code: confirming.code})"
            :description="t('account.invites.disableDescription')"
            :confirm-label="t('account.invites.disable')"
            :cancel-label="t('account.cancel')"
            tone="danger"
            :run="disable"
            @update:open="confirmOpen = $event"
        />
    </AccountSection>
</template>

<style scoped>
.account-invites__empty {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

/* 两段说明之间留一个字宽，窄时整段换行，不在一段中间断开。 */
.account-invites__meta {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    column-gap: 1em;
}

.account-invites__meta > * {
    white-space: nowrap;
}

@media (max-width: 560px) {
    .account-invites__meta {
        justify-content: flex-start;
    }
}

.account-invites__quota {
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
}
</style>
