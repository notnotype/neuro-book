<script setup lang="ts">
/**
 * 发布者名：至多三块名牌，没占满的留空位，第一个空位里直接填名字占用。
 * 写法先在本地检查（`validate.ts`），服务端的失败码（已被占用、数量上限）显示在输入旁。
 */
import {MARKET_LIMITS, type Publisher} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, Input} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useAppContext} from "../app-context";
import {useMarketText} from "../text";
import {useWrite} from "./use-write";
import {publisherNameProblem} from "./validate";
import WriteStatus from "./WriteStatus.vue";
import SectionHeading from "./SectionHeading.vue";

const props = defineProps<{readonly publishers: readonly Publisher[]}>();
const ctx = useAppContext();
const t = useMarketText();
const write = useWrite();

const name = ref("");
const touched = ref(false);
const freeSlots = computed(() => Math.max(0, MARKET_LIMITS.publishersPerAccount - props.publishers.length));
const problem = computed(() => {
    if (!touched.value) return null;
    const found = publisherNameProblem(name.value.trim());
    return found === null ? null : t(`console.problem.${found}`);
});

async function claim(): Promise<void> {
    touched.value = true;
    const value = name.value.trim();
    if (publisherNameProblem(value) !== null) return;
    const result = await write.run(() => ctx.api.createPublisher(value));
    if (!result.ok) return;
    name.value = "";
    touched.value = false;
    await ctx.refreshSession();
}
</script>

<template>
    <section class="market-publishers" data-console-block="publishers" :aria-label="t('console.publishers.title')">
        <SectionHeading>{{ t("console.publishers.title") }}</SectionHeading>
        <ul class="market-publishers__row">
            <li v-for="publisher in publishers" :key="publisher.name" class="market-publishers__card" :data-publisher-card="publisher.name" :data-state="publisher.state">
                <code class="market-publishers__name">{{ publisher.name }}</code>
                <Badge v-if="publisher.state === 'frozen'" tone="warning" variant="soft" size="sm">{{ t("console.publishers.frozen") }}</Badge>
            </li>
            <li v-for="index in freeSlots" :key="`free-${index}`" class="market-publishers__card market-publishers__card--free" data-publisher-slot>
                <form v-if="index === 1" class="market-publishers__form" @submit.prevent="claim">
                    <Input v-model="name" size="sm" :placeholder="t('console.publishers.claimPlaceholder')" :aria-label="t('console.publishers.claimLabel')" :maxlength="MARKET_LIMITS.publisherNameMax" autocomplete="off" data-publisher-input />
                    <Button type="submit" variant="subtle" size="sm" :disabled="write.pending.value" data-publisher-claim>{{ t("console.publishers.claim") }}</Button>
                </form>
                <span v-else class="market-publishers__free">{{ t("console.publishers.free") }}</span>
            </li>
        </ul>
        <WriteStatus :write="write" :problem="problem" />
    </section>
</template>

<style scoped>
.market-publishers__row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}

.market-publishers__card {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    box-sizing: border-box;
    min-height: 64px;
    padding: var(--space-3) var(--space-4);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    background: var(--page-surface);
}

.market-publishers__card--free {
    border-style: dashed;
    background: transparent;
    color: var(--text-muted);
}

.market-publishers__name {
    font-family: var(--font-display);
    font-size: var(--text-lg);
}

.market-publishers__form {
    display: flex;
    flex: 1;
    gap: var(--space-2);
    min-width: 0;
}

@media (max-width: 720px) {
    .market-publishers__row {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
