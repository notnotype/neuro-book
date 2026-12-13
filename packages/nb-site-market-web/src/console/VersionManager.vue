<script setup lang="ts">
/**
 * 控制台插件页的版本表：五种状态的筛选标签（带各状态个数）、每个版本的检查结果与失败原因，以及能做的操作。
 * 作者：重新检查（与“立即检查”共用冷却）、撤下（理由可选）。管理员处理别人的插件：撤下（理由必填）、清除副本问题。
 */
import {VERSION_STATES, type PluginDetail, type PluginVersion, type VersionState} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, Tabs, type TabsItem} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useAppContext} from "../app-context";
import {byteSize, fullDate} from "../catalog/format";
import {useMarketText, type MarketTextKey} from "../text";
import {cooldownClock} from "./cooldown";
import ReasonDialog from "./ReasonDialog.vue";
import {useWrite} from "./use-write";
import WriteStatus from "./WriteStatus.vue";
import SectionHeading from "./SectionHeading.vue";

const props = defineProps<{
    readonly plugin: PluginDetail;
    readonly isOwner: boolean;
    /** 手动检查还要等几秒；0 表示现在就能检查。 */
    readonly cooldown: number;
}>();
const emit = defineEmits<{(event: "changed"): void}>();

const ctx = useAppContext();
const t = useMarketText();
const rowWrite = useWrite();
const withdrawWrite = useWrite();

const filter = ref<"all" | VersionState>("all");
const tabs = computed<TabsItem[]>(() => [
    {value: "all", label: t("console.versions.all"), count: props.plugin.versions.length, attrs: {"data-version-filter": "all"}},
    ...VERSION_STATES.map((state) => ({value: state, label: t(`console.versions.state.${state}`), count: props.plugin.versionCounts[state], attrs: {"data-version-filter": state}})),
]);
const shown = computed(() => (filter.value === "all" ? props.plugin.versions : props.plugin.versions.filter((version) => version.state === filter.value)));

const TONE: Record<VersionState, "neutral" | "info" | "success" | "warning" | "danger"> = {check_failed: "danger", pending: "warning", included: "success", refused: "danger", withdrawn: "neutral"};

/** 副本问题的码与检查失败同一套：认得的写成句子，不认得的原样给管理员看。 */
const HOSTED_PROBLEM_CODES = new Set(["source-invalid", "source-not-found", "source-unreachable", "checksum-mismatch", "info-too-large", "repository-taken", "worker-crashed", "resources-exceeded"]);
const hostedProblemText = (code: string): string => (HOSTED_PROBLEM_CODES.has(code) ? t(`console.versions.failure.${code}` as MarketTextKey) : code);

function notes(version: PluginVersion): string[] {
    const lines: string[] = [];
    if (version.failure !== null) {
        const host = version.failure.host === null ? "" : t("console.versions.failureHost", {host: version.failure.host});
        lines.push(`${t(`console.versions.failure.${version.failure.code}` as MarketTextKey)}${host}${version.failure.detail === null ? "" : ` ${version.failure.detail}`}`);
    }
    if (version.state === "pending") for (const reason of version.pendingReasons) lines.push(t(`console.versions.reason.${reason}`));
    for (const finding of version.findings) lines.push(t("console.versions.finding", {rule: finding.rule, path: finding.path}));
    if (version.decisionReason !== null) lines.push(t("console.versions.refusedReason", {reason: version.decisionReason}));
    if (version.withdrawnReason !== null) lines.push(t("console.versions.withdrawnReason", {reason: version.withdrawnReason}));
    if (version.hostedProblem !== null) lines.push(t("console.versions.hostedProblem", {problem: hostedProblemText(version.hostedProblem)}));
    return lines;
}

const canRecheck = (version: PluginVersion): boolean => props.isOwner && (version.state === "check_failed" || version.state === "pending");
const canWithdraw = (version: PluginVersion): boolean => version.state === "included" || (props.isOwner && version.state === "pending");

async function recheck(version: string): Promise<void> {
    const result = await rowWrite.run(() => ctx.api.recheckVersion(props.plugin.id, version));
    if (result.ok) emit("changed");
}

async function clearProblem(version: string): Promise<void> {
    const result = await rowWrite.run(() => ctx.api.adminClearHostedProblem(props.plugin.id, version));
    if (result.ok) emit("changed");
}

const withdrawing = ref<string | null>(null);
const withdrawOpen = ref(false);
function askWithdraw(version: string): void {
    withdrawing.value = version;
    withdrawOpen.value = true;
}
const withdraw = (reason: string) => {
    const version = withdrawing.value ?? "";
    return props.isOwner ? ctx.api.withdrawVersion(props.plugin.id, version, reason) : ctx.api.adminWithdraw(props.plugin.id, version, reason);
};
</script>

<template>
    <section class="market-vm" data-block="versions" :data-state="plugin.versions.length === 0 ? 'empty' : 'ready'" :aria-label="t('console.versions.title')">
        <header class="market-vm__head">
            <SectionHeading>{{ t("console.versions.title") }}</SectionHeading>
        </header>
        <Tabs v-model="filter" :items="tabs" :aria-label="t('console.versions.filterLabel')" size="sm" overflow="scroll" />
        <p v-if="plugin.versions.length === 0" class="market-vm__empty" data-versions-empty>{{ t("console.versions.empty") }}</p>
        <p v-else-if="shown.length === 0" class="market-vm__empty" data-versions-empty>{{ t("console.versions.emptyFiltered") }}</p>
        <ul v-else class="market-vm__list">
            <li v-for="version in shown" :key="version.version" class="market-vm__row" :data-version-row="version.version" :data-state="version.state">
                <div class="market-vm__line">
                    <code class="market-vm__no">{{ version.version }}</code>
                    <Badge :tone="TONE[version.state]" variant="soft" size="sm">{{ t(`console.versions.state.${version.state}`) }}</Badge>
                    <span v-if="version.size !== null" class="market-vm__meta">{{ byteSize(version.size) }}</span>
                    <span v-if="version.includedAt !== null" class="market-vm__meta">{{ t("console.versions.includedAt", {time: fullDate(version.includedAt)}) }}</span>
                    <span class="market-vm__actions">
                        <Button v-if="canRecheck(version)" variant="subtle" size="sm" class="market-vm__tnum" :disabled="cooldown > 0 || rowWrite.pending.value" data-version-recheck @click="recheck(version.version)">
                            {{ cooldown > 0 ? t("console.plugin.cooldown", {time: cooldownClock(cooldown)}) : t("console.versions.recheck") }}
                        </Button>
                        <Button v-if="canWithdraw(version)" variant="subtle" size="sm" data-version-withdraw @click="askWithdraw(version.version)">{{ t("console.versions.withdraw") }}</Button>
                        <Button v-if="!isOwner && version.hostedProblem !== null" variant="subtle" size="sm" :disabled="rowWrite.pending.value" data-admin-clear-problem @click="clearProblem(version.version)">{{ t("console.plugin.clearProblem") }}</Button>
                    </span>
                </div>
                <ul v-if="notes(version).length > 0" class="market-vm__notes" data-version-notes>
                    <li v-for="(note, index) in notes(version)" :key="index">{{ note }}</li>
                </ul>
            </li>
        </ul>
        <WriteStatus :write="rowWrite" />
        <ReasonDialog
            v-model:open="withdrawOpen"
            :title="t('console.dialog.withdrawTitle', {version: withdrawing ?? ''})"
            :description="t('console.dialog.withdrawDesc')"
            :confirm-label="t('console.dialog.withdrawConfirm')"
            :write="withdrawWrite"
            :action="withdraw"
            :required="!isOwner"
            data-dialog="withdraw"
            @done="emit('changed')"
        />
    </section>
</template>

<style scoped>
.market-vm__tnum {
    font-variant-numeric: tabular-nums;
}

.market-vm {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.market-vm__empty {
    margin: var(--space-4) 0;
    color: var(--text-muted);
}

.market-vm__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-vm__row {
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-vm__line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-height: 32px;
}

.market-vm__no {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.market-vm__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.market-vm__actions {
    display: flex;
    gap: var(--space-2);
    margin-inline-start: auto;
}

.market-vm__notes {
    margin: var(--space-2) 0 0;
    padding: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    list-style: none;
}
</style>
