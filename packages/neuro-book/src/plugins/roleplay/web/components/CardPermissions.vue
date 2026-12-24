<script setup lang="ts">
import {Button, Switch} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {CARD_GRANT_LEVEL} from "../../shared/card-client";
import type {CardGrant} from "../../shared/card-client";
import type {CardGrants} from "../../shared/contracts";
import {useRoleplayText} from "../text";
import CardGrantList from "./CardGrantList.vue";
import "../roleplay.css";

/** 卡片界面的权限确认卡（同名 .md）。 */
const props = withDefaults(defineProps<{
    title: string;
    /** 要决定的几项。 */
    asks: readonly CardGrant[];
    /** 刚点出来的一次请求，而不是首次开启。 */
    again?: boolean;
    slots?: readonly string[];
    /** 卡用的是酒馆的接口：一并问要不要兼容。 */
    tavern?: boolean;
    compat?: boolean;
}>(), {again: false, slots: () => [], tavern: false, compat: false});
const emit = defineEmits<{(e: "decide", grants: CardGrants, compat: boolean): void; (e: "dismiss"): void}>();

const text = useRoleplayText();
/** 首次开启时只替用户勾上收得回的几项；会花钱、会替人说话的要自己打开。刚点出来的那一次，用户就是为它来的，勾上。 */
const suggest = (): CardGrants => Object.fromEntries(props.asks.map((grant) => [grant, props.again || CARD_GRANT_LEVEL[grant] === 1]));
const chosen = ref<CardGrants>(suggest());
const useCompat = ref(props.compat);
watch(() => props.asks.join(), () => (chosen.value = suggest()));
const heading = computed(() => (props.again && props.asks[0] !== undefined ? text("card.askAgain", {title: props.title, what: text(`card.can.${props.asks[0]}`)}) : text("card.ask", {title: props.title})));
</script>

<template>
    <section class="rp-permit" :aria-label="heading" data-rp-card-permissions>
        <h3 class="rp-permit__title">{{ heading }}</h3>
        <CardGrantList :wants="asks" :grants="chosen" :slots="slots" @change="(grant, on) => (chosen = {...chosen, [grant]: on})" />
        <Switch v-if="tavern && !again" v-model="useCompat" size="sm" class="rp-permit__compat" label-position="start" :label="text('card.compat')" :description="text('card.compatNote')" data-rp-permit-compat />
        <div class="rp-permit__foot">
            <Button size="sm" variant="ghost" data-rp-permit-none @click="emit('dismiss')">{{ text(again ? "card.notNow" : "card.denyAll") }}</Button>
            <Button size="sm" variant="primary" data-rp-permit @click="emit('decide', chosen, useCompat)">{{ text("card.confirm") }}</Button>
        </div>
    </section>
</template>

<style scoped>
.rp-permit {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px 18px 16px;
}

.rp-permit__title {
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.rp-permit__compat {
    justify-content: space-between;
    width: 100%;
    padding-top: 12px;
    border-top: var(--border-w) solid var(--divider);
}

.rp-permit__foot {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
    /* 面板矮时上面那几项会滚：两个按钮始终看得见，下半截的项目不会被当成到底了。 */
    position: sticky;
    bottom: 0;
    margin: 0 -18px -16px;
    padding: 10px 18px 12px;
    border-top: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}
</style>
