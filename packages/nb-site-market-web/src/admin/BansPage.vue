<script setup lang="ts">
/** 管理区：封禁。列出（含撤销过的，新的在前）、新增（公开理由必填，内部备注只给管理员）、撤销（理由必填）。 */
import type {Ban} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, Field, Input} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref} from "vue";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import ReasonDialog from "../console/ReasonDialog.vue";
import SectionHeading from "../console/SectionHeading.vue";
import {useWrite} from "../console/use-write";
import WriteStatus from "../console/WriteStatus.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.bans.title"));

const block = useCatalogBlock((signal) => ctx.api.adminBans(signal), (data) => data.items.length === 0);
onMounted(() => void block.run());
const bans = computed(() => block.data.value?.items ?? []);

const id = ref("");
const versions = ref("*");
const reason = ref("");
const note = ref("");
const touched = ref(false);
const createWrite = useWrite();
const problem = computed(() => (touched.value && (id.value.trim() === "" || versions.value.trim() === "" || reason.value.trim() === "") ? t("admin.bans.formIncomplete") : null));

async function create(): Promise<void> {
    touched.value = true;
    if (id.value.trim() === "" || versions.value.trim() === "" || reason.value.trim() === "") return;
    const result = await createWrite.run(() => ctx.api.adminCreateBan({id: id.value.trim(), versions: versions.value.trim(), reason: reason.value.trim(), ...(note.value.trim() === "" ? {} : {note: note.value.trim()})}));
    if (!result.ok) return;
    id.value = "";
    versions.value = "*";
    reason.value = "";
    note.value = "";
    touched.value = false;
    await block.run();
}

const revoking = ref<Ban | null>(null);
const revokeOpen = ref(false);
const revokeWrite = useWrite();
const revoke = (text: string) => ctx.api.adminRevokeBan(revoking.value?.id ?? 0, text);
</script>

<template>
    <section data-block="bans" :data-state="block.state.value">
        <SectionHeading>{{ t("admin.bans.title") }}</SectionHeading>
        <form class="market-bans__form" data-ban-form @submit.prevent="create">
            <Field :label="t('admin.bans.id')"><Input v-model="id" autocomplete="off" data-ban-id /></Field>
            <Field :label="t('admin.bans.versions')"><Input v-model="versions" :placeholder="t('admin.bans.versionsPlaceholder')" autocomplete="off" data-ban-versions /></Field>
            <Field :label="t('admin.bans.reason')"><Input v-model="reason" autocomplete="off" data-ban-reason /></Field>
            <Field :label="t('admin.bans.note')"><Input v-model="note" autocomplete="off" data-ban-note /></Field>
            <Button type="submit" variant="primary" :disabled="createWrite.pending.value" data-ban-submit>{{ t("admin.bans.add") }}</Button>
        </form>
        <WriteStatus :write="createWrite" :problem="problem" />

        <BlockError v-if="block.state.value === 'error'" block="bans" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('admin.list.loadFailed')" @retry="block.run()" />
        <p v-else-if="block.state.value === 'empty'" class="market-bans__empty" data-admin-empty>{{ t("admin.bans.empty") }}</p>
        <ul v-else class="market-bans__list">
            <li v-for="ban in bans" :key="ban.id" class="market-bans__row" :data-ban-row="ban.id" :data-state="ban.revokedAt === null ? 'active' : 'revoked'">
                <code class="market-bans__id">{{ ban.pluginId }}</code>
                <code>{{ ban.versions }}</code>
                <Badge :tone="ban.revokedAt === null ? 'danger' : 'neutral'" variant="soft" size="sm">{{ ban.revokedAt === null ? t("admin.bans.active") : t("admin.bans.revoked") }}</Badge>
                <span class="market-bans__reason">{{ ban.reason }}<template v-if="ban.note"> · {{ ban.note }}</template></span>
                <span class="market-bans__time">{{ fullDate(ban.at) }}</span>
                <Button v-if="ban.revokedAt === null" variant="subtle" size="sm" data-ban-revoke @click="revoking = ban; revokeOpen = true">{{ t("admin.bans.revoke") }}</Button>
            </li>
        </ul>
        <ReasonDialog v-model:open="revokeOpen" :title="t('admin.bans.revokeTitle', {id: revoking?.pluginId ?? ''})" :description="t('admin.bans.revokeDesc')" :confirm-label="t('admin.bans.revokeConfirm')" :write="revokeWrite" :action="revoke" required data-dialog="revoke-ban" @done="block.run()" />
    </section>
</template>

<style scoped>
.market-bans__form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
    align-items: end;
}

.market-bans__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-bans__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-height: 48px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-bans__row[data-state="revoked"] {
    color: var(--text-muted);
}

.market-bans__reason {
    flex: 1;
    min-width: 12em;
    font-size: var(--text-sm);
}

.market-bans__time {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-bans__empty {
    color: var(--text-muted);
}

@media (max-width: 720px) {
    .market-bans__form {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
