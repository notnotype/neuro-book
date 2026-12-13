<script setup lang="ts">
/**
 * 控制台里的单个插件 `/console/plugins/:publisher/:name`：状态行、操作与版本表。
 * 作者看自己的；管理员打开别人的插件时同一页给管理员版的操作（撤下与下架理由必填，多出恢复、释放登记、清除副本问题）。
 * 属主的判断：插件的发布者名在 `/me.publishers` 里。检查进行中每 3 秒重读一次，冷却倒数由每秒一次的时钟驱动。
 */
import type {PluginDetail} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, Field, Input, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {RouterLink, useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import {pluginPath} from "../catalog/paths";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import NotFoundView from "../components/NotFoundView.vue";
import PluginMark from "../components/PluginMark.vue";
import {cooldownClock, cooldownSeconds} from "../console/cooldown";
import ReasonDialog from "../console/ReasonDialog.vue";
import {pluginStatusKind, STATUS_TONE} from "../console/status";
import {useWrite} from "../console/use-write";
import {repositoryProblem} from "../console/validate";
import VersionManager from "../console/VersionManager.vue";
import WriteStatus from "../console/WriteStatus.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import SectionHeading from "../console/SectionHeading.vue";

const POLL_EVERY_TICKS = 3;

const ctx = useAppContext();
const t = useMarketText();
const route = useRoute();
const router = useRouter();

const id = computed(() => `${String(route.params.publisher)}.${String(route.params.name)}`);
const block = useCatalogBlock((signal) => ctx.api.getManagedPlugin(id.value, signal));
const plugin = computed<PluginDetail | null>(() => (block.data.value !== null && block.data.value.id === id.value ? block.data.value : null));
const gone = computed(() => block.state.value === "error" && block.failure.value?.kind === "code" && (block.failure.value.code === "not_found" || block.failure.value.code === "forbidden"));
useDocumentTitle(() => id.value);

const isOwner = computed(() => ctx.account.value?.publishers.some((publisher) => publisher.name === plugin.value?.publisher) ?? false);
const isAdmin = computed(() => ctx.user.value?.role === "admin");
const status = computed(() => (plugin.value === null ? null : pluginStatusKind(plugin.value)));
const backTo = computed(() => (isOwner.value || !isAdmin.value ? "/console" : "/admin/plugins"));

// 一个每秒走一次的时钟：驱动冷却倒数，也每隔几秒在检查进行时重读。
const now = ref(Date.now());
let ticks = 0;
const timer = setInterval(() => {
    now.value = Date.now();
    ticks += 1;
    // 限流倒数期间不再重读（再读只会再撞上限）。
    if (plugin.value?.checking === true && ticks % POLL_EVERY_TICKS === 0 && !block.pending.value && block.retryIn.value === 0) void block.run();
}, 1000);
onBeforeUnmount(() => clearInterval(timer));

onMounted(() => void block.run());
watch(id, () => void block.run());

const cooldown = computed(() => cooldownSeconds(plugin.value?.nextManualCheckAt ?? null, now.value));

const actionWrite = useWrite();
async function checkNow(): Promise<void> {
    const result = await actionWrite.run(() => ctx.api.checkPlugin(id.value));
    if (result.ok) await block.run();
}

const delistWrite = useWrite();
const releaseWrite = useWrite();
const restoreWrite = useWrite();
const deleteWrite = useWrite();
const repoWrite = useWrite();
const delistOpen = ref(false);
const restoreOpen = ref(false);
const releaseOpen = ref(false);
const deleteOpen = ref(false);
const repoOpen = ref(false);
const repoValue = ref("");
const repoInitial = ref("");
const repoTouched = ref(false);
const repoProblem = computed(() => {
    if (!repoTouched.value) return null;
    const found = repositoryProblem(repoValue.value.trim());
    return found === null ? null : t(`console.problem.${found}`);
});

const delist = (reason: string) => (isOwner.value ? ctx.api.delistPlugin(id.value, reason) : ctx.api.adminDelist(id.value, reason));
const restore = () => ctx.api.adminRestore(id.value);
const release = () => ctx.api.adminRelease(id.value);
async function deleteRegistration() {
    return ctx.api.deleteRegistration(id.value);
}

function openRepoDialog(): void {
    repoInitial.value = plugin.value?.requestedRepository ?? plugin.value?.repository ?? "";
    repoValue.value = repoInitial.value;
    repoTouched.value = false;
    repoWrite.clear();
    repoOpen.value = true;
}
async function submitRepo(): Promise<void> {
    repoTouched.value = true;
    const value = repoValue.value.trim();
    if (repositoryProblem(value) !== null) return;
    const result = await repoWrite.run(() => ctx.api.changeRepository(id.value, value));
    if (!result.ok) return;
    repoOpen.value = false;
    await block.run();
}

async function afterChange(): Promise<void> {
    await block.run();
    await ctx.refreshSession();
}

/** 登记被删除或释放后这个插件页不再有内容：回到来处。 */
async function leave(): Promise<void> {
    await ctx.refreshSession();
    await router.replace(backTo.value);
}

const sourceLine = computed(() => {
    const pending = plugin.value?.sourcePending;
    if (pending === null || pending === undefined) return null;
    return t(pending.requested ? "console.plugin.status.sourcePendingRequested" : "console.plugin.status.sourcePendingFound", {path: pending.path});
});
const checkErrorLine = computed(() => {
    const error = plugin.value?.checkError;
    if (error === null || error === undefined) return null;
    return t("console.plugin.checkError", {reason: `${t(`console.versions.failure.${error.code}`)}${error.detail === null ? "" : ` ${error.detail}`}`});
});
const publicVisible = computed(() => plugin.value !== null && plugin.value.verified && !plugin.value.delisted && plugin.value.versionCounts.included > 0);
</script>

<template>
    <NotFoundView v-if="gone" title="catalog.pluginNotFound" />
    <div v-else class="market-cplugin" data-market-page="console-plugin" data-block="plugin" :data-state="block.state.value">
        <nav class="market-cplugin__back">
            <RouterLink :to="backTo" class="market-cplugin__back-link" data-console-back>{{ t("console.plugin.back") }}</RouterLink>
        </nav>

        <BlockError v-if="block.state.value === 'error' && plugin === null" block="plugin" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('catalog.loadFailed')" @retry="block.run()" />

        <template v-else-if="plugin">
            <!-- 重读失败（含限流）时旧内容留着，状态行可能已经过时，所以在上面说一声并给重试。 -->
            <BlockError v-if="block.state.value === 'error'" block="plugin" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('console.plugin.refreshFailed')" @retry="block.run()" />
            <header class="market-cplugin__head">
                <PluginMark :id="plugin.id" size="lg" />
                <div class="market-cplugin__ids">
                    <h1 class="market-cplugin__id" data-plugin-id>{{ plugin.id }}</h1>
                    <span class="market-cplugin__repo">{{ t("console.plugin.repository") }} {{ plugin.repository }}</span>
                </div>
                <RouterLink v-if="publicVisible" :to="pluginPath(plugin.id)" class="market-cplugin__public" data-view-public>{{ t("console.plugin.viewPublic") }}</RouterLink>
            </header>

            <section class="market-cplugin__status" data-plugin-status :data-status="status ?? undefined" :data-checking="plugin.checking ? 'true' : undefined">
                <div class="market-cplugin__badges">
                    <Badge :tone="STATUS_TONE[status ?? 'verified']" variant="soft" size="sm" :dot="plugin.checking">{{ t(`console.plugin.status.${status ?? 'verified'}`) }}</Badge>
                    <Badge v-if="plugin.delisted && status !== 'delisted'" tone="neutral" variant="soft" size="sm">{{ t("console.plugin.status.delisted") }}</Badge>
                    <span class="market-cplugin__time">{{ plugin.lastCheckAt === null ? t("console.plugin.neverChecked") : t("console.plugin.lastCheck", {time: fullDate(plugin.lastCheckAt)}) }}</span>
                </div>
                <p v-if="sourceLine" class="market-cplugin__line" data-source-pending>{{ sourceLine }}</p>
                <p v-if="checkErrorLine" class="market-cplugin__line market-cplugin__line--danger" data-check-error>{{ checkErrorLine }}</p>
                <p v-if="plugin.transientReason" class="market-cplugin__line">{{ t(`console.plugin.transient.${plugin.transientReason}`) }}</p>
                <p v-if="!isOwner && isAdmin" class="market-cplugin__line" data-admin-note>{{ t("console.plugin.adminNote") }}</p>
            </section>

            <div class="market-cplugin__actions" data-plugin-actions>
                <Button v-if="isOwner" variant="primary" size="sm" class="market-cplugin__tnum" :disabled="cooldown > 0 || actionWrite.pending.value" :data-cooldown="cooldown > 0 ? cooldown : undefined" data-check-now @click="checkNow">
                    {{ cooldown > 0 ? t("console.plugin.cooldown", {time: cooldownClock(cooldown)}) : t("console.plugin.checkNow") }}
                </Button>
                <Button v-if="isOwner && plugin.verified" variant="subtle" size="sm" data-change-repo @click="openRepoDialog">{{ t("console.plugin.changeRepo") }}</Button>
                <Button v-if="!plugin.delisted" variant="subtle" size="sm" data-delist @click="delistOpen = true">{{ t("console.plugin.delist") }}</Button>
                <Button v-if="isOwner && !plugin.verified" variant="subtle" size="sm" data-delete-registration @click="deleteOpen = true">{{ t("console.plugin.deleteReg") }}</Button>
                <Button v-if="!isOwner && isAdmin && plugin.delisted" variant="subtle" size="sm" data-admin-restore @click="restoreOpen = true">{{ t("console.plugin.restore") }}</Button>
                <Button v-if="!isOwner && isAdmin && !plugin.verified" variant="subtle" size="sm" data-admin-release @click="releaseOpen = true">{{ t("console.plugin.release") }}</Button>
            </div>
            <WriteStatus :write="actionWrite" />

            <VersionManager :plugin="plugin" :is-owner="isOwner" :cooldown="cooldown" @changed="afterChange" />

            <section v-if="plugin.waitingTags.length > 0" class="market-cplugin__waiting" data-waiting-tags>
                <SectionHeading>{{ t("console.plugin.waitingTitle") }}</SectionHeading>
                <ul class="market-cplugin__tags">
                    <li v-for="tag in plugin.waitingTags" :key="tag.tag" :data-waiting-tag="tag.tag">
                        <code>{{ tag.tag }}</code>
                        <span v-if="tag.gaveUp" class="market-cplugin__time">{{ t("console.plugin.waitingGaveUp") }}</span>
                    </li>
                </ul>
            </section>

            <ReasonDialog
                v-model:open="delistOpen"
                :title="t('console.dialog.delistTitle', {id: plugin.id})"
                :description="t('console.dialog.delistDesc')"
                :confirm-label="t('console.dialog.delistConfirm')"
                :write="delistWrite"
                :action="delist"
                :required="!isOwner"
                data-dialog="delist"
                @done="afterChange"
            />
            <ReasonDialog
                v-model:open="deleteOpen"
                :title="t('console.dialog.deleteTitle', {id: plugin.id})"
                :description="t('console.dialog.deleteDesc')"
                :confirm-label="t('console.dialog.deleteConfirm')"
                :write="deleteWrite"
                :action="deleteRegistration"
                no-reason
                data-dialog="delete-registration"
                @done="leave"
            />
            <ReasonDialog
                v-model:open="restoreOpen"
                :title="t('console.dialog.restoreTitle', {id: plugin.id})"
                :description="t('console.dialog.restoreDesc')"
                :confirm-label="t('console.dialog.restoreConfirm')"
                :write="restoreWrite"
                :action="restore"
                no-reason
                data-dialog="restore"
                @done="afterChange"
            />
            <ReasonDialog
                v-model:open="releaseOpen"
                :title="t('console.dialog.releaseTitle', {id: plugin.id})"
                :description="t('console.dialog.releaseDesc')"
                :confirm-label="t('console.dialog.releaseConfirm')"
                :write="releaseWrite"
                :action="release"
                no-reason
                data-dialog="release"
                @done="leave"
            />

            <!-- 挡页面：网页表单，改仓库地址要填一个字段后提交 -->
            <ModalDialog v-model:open="repoOpen" :dirty="repoValue.trim() !== repoInitial" :title="t('console.dialog.repoTitle')" size="default" data-dialog="repository">
                <form class="market-cplugin__repo-form" @submit.prevent="submitRepo">
                    <p class="market-cplugin__line">{{ t("console.dialog.repoDesc") }}</p>
                    <Field :label="t('console.register.repoLabel')" :error="repoProblem ?? ''">
                        <Input v-model="repoValue" :placeholder="t('console.register.repoPlaceholder')" autocomplete="off" data-repo-input />
                    </Field>
                    <WriteStatus :write="repoWrite" :problem="repoProblem" />
                    <div class="market-cplugin__repo-actions">
                        <Button variant="ghost" size="sm" @click="repoOpen = false">{{ t("common.cancel") }}</Button>
                        <Button type="submit" variant="primary" size="sm" :disabled="repoWrite.pending.value" data-repo-submit>{{ t("console.dialog.repoConfirm") }}</Button>
                    </div>
                </form>
            </ModalDialog>
        </template>

        <div v-else class="market-cplugin__skeleton" aria-busy="true" />
    </div>
</template>

<style scoped>
/* 冷却倒计时每秒变一次，等宽数字让按钮宽度不跟着抖。 */
.market-cplugin__tnum {
    font-variant-numeric: tabular-nums;
}

.market-cplugin {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-height: 520px;
}

.market-cplugin__back-link {
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-decoration: none;
}

.market-cplugin__head {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.market-cplugin__ids {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.market-cplugin__id {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: var(--weight-normal);
    line-height: 1.2;
    overflow-wrap: anywhere;
}

.market-cplugin__repo,
.market-cplugin__time {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-cplugin__public {
    font-size: var(--text-sm);
}

.market-cplugin__status {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-4);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    background: var(--page-surface);
}

.market-cplugin__badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.market-cplugin__line {
    margin: 0;
    font-size: var(--text-sm);
}

.market-cplugin__line--danger {
    color: var(--status-danger);
}

.market-cplugin__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
}

.market-cplugin__tags {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}

.market-cplugin__tags li {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
}

.market-cplugin__repo-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.market-cplugin__repo-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
}
</style>
