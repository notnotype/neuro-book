<script setup lang="ts">
import {useText} from "@notnotype/nb-ui/text-port";
import {shortTime} from "nbook/shared/short-time";
import {computed} from "vue";

import type {CardAuditView, CardUsage} from "../../shared/contracts";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 卡片界面被挡下的事（同名 .md）。 */
const props = defineProps<{audit: CardAuditView; usage: CardUsage}>();

const text = useRoleplayText();
const port = useText();
const rows = computed(() => props.audit.rows.map((row) => ({...row, key: `${row.reason}:${row.action}`, time: shortTime(row.at, Date.now(), port.locale.value, text("card.audit.yesterday"))})));
</script>

<template>
    <div class="rp-audit" data-rp-card-audit>
        <p v-if="rows.length === 0" class="rp-audit__none">{{ text("card.audit.none") }}</p>
        <ul v-else>
            <li v-for="row in rows" :key="row.key" class="rp-audit__row" :data-rp-block="row.reason">
                <span class="rp-audit__why">{{ text(`card.audit.reason.${row.reason}`) }}</span>
                <span class="rp-audit__when">{{ row.times > 1 ? text("card.audit.times", {count: row.times}) : "" }} {{ row.time }}</span>
                <code class="rp-audit__what">{{ row.action }}</code>
            </li>
        </ul>
        <p v-if="usage.calls > 0" class="rp-audit__usage" data-rp-card-usage>{{ text("card.audit.usage", {count: usage.calls, input: usage.input, output: usage.output}) }}</p>
    </div>
</template>

<style scoped>
.rp-audit {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: var(--text-xs);
}

.rp-audit ul {
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-audit p {
    margin: 0;
    line-height: 1.6;
    color: var(--text-secondary);
}

.rp-audit__row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 12px;
    padding: 7px 0;
    border-bottom: var(--border-w) solid var(--divider);
}

.rp-audit__row:last-child {
    border-bottom: 0;
}

.rp-audit__when {
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.rp-audit__what {
    grid-column: 1 / -1;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.rp-audit__usage {
    padding-top: 8px;
    border-top: var(--border-w) solid var(--divider);
    font-variant-numeric: tabular-nums;
}
</style>
