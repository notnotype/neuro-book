<script setup lang="ts">
import {Button, IconButton, Popover} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {CardAnswer, CardGrant, CardReport} from "../../shared/card-client";
import type {CardFrontendView, CardGrants} from "../../shared/contracts";
import type {CardPhase} from "../card-desk";
import {useRoleplayText} from "../text";
import CardAudit from "./CardAudit.vue";
import CardPermissions from "./CardPermissions.vue";
import CardSandboxFrame from "./CardSandboxFrame.vue";
import "../roleplay.css";

/** 舞台上的卡片互动面板（同名 .md）。 */
const props = withDefaults(defineProps<{
    view: CardFrontendView;
    phase: CardPhase;
    html?: string;
    compat?: string;
    seed?: unknown;
    /** 换一个就从头开始。 */
    run?: number;
    revision?: string;
    asking?: readonly CardGrant[];
    expanded?: boolean;
    maxHeight?: number;
    call: (method: string, params: unknown, gesture: boolean) => Promise<CardAnswer>;
}>(), {html: "", compat: "", seed: undefined, run: 0, revision: "", asking: () => [], expanded: true, maxHeight: 420});
const emit = defineEmits<{
    (e: "open"): void;
    (e: "close"): void;
    (e: "update:expanded", value: boolean): void;
    (e: "decide", grants: CardGrants, compat: boolean): void;
    (e: "dismiss"): void;
    (e: "restart"): void;
    (e: "report", items: CardReport[]): void;
    (e: "stop"): void;
    (e: "manage"): void;
}>();

const text = useRoleplayText();
/** 首次开启：一项都还没决定过。这时先问，卡片还不运行。 */
const first = computed(() => props.asking.some((grant) => props.view.grants[grant] === undefined));
/** 还在问、已停下时不说“沙箱运行中”。 */
const running = computed(() => !first.value && props.phase === "running");
const blocked = computed(() => props.view.audit.blocked);
const status = computed(() => (blocked.value > 0 ? text("card.blocked", {count: blocked.value}) : text("card.safe")));
</script>

<template>
    <button v-if="!view.on" type="button" class="rp-cardbar nb-surface-glass-subtle nb-ui-focus-ring" data-rp-card-open @click="emit('open')">
        <span class="i-lucide-panels-top-left rp-cardbar__icon" aria-hidden="true" />
        <span class="rp-cardbar__name">{{ view.title }}</span>
        <span class="rp-cardbar__go">{{ text("card.open") }}</span>
    </button>
    <section v-else class="rp-cardpanel" :aria-label="view.title" data-rp-card-panel :data-phase="phase">
        <header class="rp-cardpanel__head">
            <button type="button" class="rp-cardpanel__name nb-ui-focus-ring" :aria-expanded="expanded" data-rp-card-toggle @click="emit('update:expanded', !expanded)">
                <span class="i-lucide-chevron-down rp-cardpanel__arrow" :class="{'is-closed': !expanded}" aria-hidden="true" />
                <span class="rp-cardpanel__title">{{ view.title }}</span>
            </button>
            <Popover v-if="blocked > 0 || running" side="top" align="end" :title="text('card.audit.title')" content-class="rp-audit-pop">
                <template #trigger>
                    <button type="button" class="rp-cardpanel__status nb-ui-focus-ring" :data-blocked="blocked" data-rp-card-status>
                        <span :class="blocked > 0 ? 'i-lucide-shield-alert' : 'i-lucide-shield-check'" aria-hidden="true" />{{ status }}
                    </button>
                </template>
                <CardAudit :audit="view.audit" :usage="view.usage" />
            </Popover>
            <IconButton size="xs" icon-class="i-lucide-sliders-horizontal" :title="text('card.manage')" data-rp-card-manage @click="emit('manage')" />
            <IconButton size="xs" icon-class="i-lucide-x" :title="text('card.close')" data-rp-card-close @click="emit('close')" />
        </header>
        <!-- 收起时只藏不拆：拆了卡片会从头开始，丢掉它自己记着的东西。 -->
        <div v-show="expanded" class="rp-cardpanel__body" :style="{maxHeight: `${maxHeight}px`}">
            <CardPermissions v-if="asking.length > 0" :title="view.title" :asks="asking" :again="!first" :slots="view.slots" :tavern="view.tavern" :compat="view.compat" @decide="(grants, on) => emit('decide', grants, on)" @dismiss="emit('dismiss')" />
            <template v-if="!first">
                <p v-if="phase === 'loading'" class="rp-cardpanel__note" role="status">{{ text("common.loading") }}</p>
                <div v-else-if="phase === 'failed' || phase === 'stopped'" class="rp-cardpanel__note" role="alert" data-rp-card-stopped>
                    <span>{{ text(phase === "failed" ? "card.failed" : "card.stopped") }}</span>
                    <Button size="xs" variant="secondary" data-rp-card-restart @click="emit('restart')">{{ text("card.restart") }}</Button>
                </div>
                <CardSandboxFrame
                    v-else
                    v-show="asking.length === 0"
                    :key="run"
                    :html="html"
                    :title="view.title"
                    :revision="revision"
                    :grants="JSON.stringify(view.grants)"
                    :max-height="maxHeight"
                    :compat="compat"
                    :seed="seed"
                    :call="call"
                    @report="(items) => emit('report', items)"
                    @stop="emit('stop')"
                />
            </template>
        </div>
    </section>
</template>

<style scoped>
.rp-cardbar {
    display: flex;
    gap: 8px;
    align-items: center;
    width: 100%;
    height: 34px;
    padding: 0 12px;
    border-radius: 12px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    text-align: left;
}

.rp-cardbar:hover .rp-cardbar__go {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.rp-cardbar__icon {
    flex: none;
    width: 13px;
    height: 13px;
}

.rp-cardbar__name {
    overflow: hidden;
    font-family: var(--rp-font-prose);
    font-size: 14px;
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-cardbar__go {
    flex: none;
    margin-left: auto;
    color: var(--accent-text);
}

.rp-cardpanel {
    overflow: hidden;
    border: var(--border-w) solid var(--border-color);
    border-radius: 14px;
    background: var(--bg-panel);
}

.rp-cardpanel__head {
    display: flex;
    gap: 2px;
    align-items: center;
    min-height: 36px;
    padding: 0 6px 0 8px;
}

.rp-cardpanel__name {
    display: flex;
    flex: 1;
    gap: 6px;
    align-items: center;
    min-width: 0;
    height: 28px;
    border-radius: var(--radius-inline);
    text-align: left;
}

.rp-cardpanel__title {
    overflow: hidden;
    font-family: var(--rp-font-prose);
    font-size: 14px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-cardpanel__arrow {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.rp-cardpanel__arrow.is-closed {
    transform: rotate(-90deg);
}

.rp-cardpanel__status {
    display: inline-flex;
    flex: none;
    gap: 5px;
    align-items: center;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-inline);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-cardpanel__status:hover {
    background: var(--bg-hover);
}

.rp-cardpanel__status > span {
    width: 13px;
    height: 13px;
}

.rp-cardpanel__status:not([data-blocked="0"]) {
    color: var(--status-warning);
}

.rp-cardpanel__body {
    overflow: hidden auto;
    border-top: var(--border-w) solid var(--divider);
}

.rp-cardpanel__note {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    margin: 0;
    padding: 16px 18px;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}
</style>

<style>
/* 浮层传送到 body：宽度写在没有作用域的样式里。 */
.rp-audit-pop {
    width: min(340px, calc(100vw - 24px));
    max-height: min(420px, 60vh);
}
</style>
