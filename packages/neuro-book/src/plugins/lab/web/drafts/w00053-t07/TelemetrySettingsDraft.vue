<script setup lang="ts">
/**
 * w00053 t07 第 1 轮静态稿：设置窗口里 `nbook.telemetry` 的页面（同名 .md）。只画页面内容区：标题、一组“发送”（三个开关与最近一次发送）、
 * 一组“下一份”（点开看全文）。设置窗口的导航轨与标题栏不画。行用 `SettingsActionRow` 摆出与设置行相同的版式（真实页面用 `SettingsRow`）。
 */
import {Button, CodeBlock, Collapsible, CopyButton, Switch} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {NOTICE, sampleReport} from "./copy";

const props = withDefaults(defineProps<{
    anonymous?: boolean;
    heartbeat?: boolean;
    usage?: boolean;
    /** 非发行构建：开关照常可改，最近一次发送那一行写“此构建不发送”。 */
    build?: "release" | "dev";
    /** 下一份的状态：有待发的、今天已发送、还没有内容（告知刚显示、下次启动才发）。 */
    next?: "pending" | "sent" | "none";
    /** “下一份”展开着。 */
    expanded?: boolean;
}>(), {anonymous: true, heartbeat: true, usage: false, build: "release", next: "pending", expanded: false});

const anonymousOn = ref(props.anonymous);
const heartbeatOn = ref(props.heartbeat);
const usageOn = ref(props.usage);
const open = ref(props.expanded);
watch(() => [props.anonymous, props.heartbeat, props.usage, props.expanded] as const, ([a, h, u, e]) => {
    anonymousOn.value = a;
    heartbeatOn.value = h;
    usageOn.value = u;
    open.value = e;
});

const lastSent = computed(() => props.build === "dev" ? "此构建不发送" : !anonymousOn.value ? "已关闭" : "2026-11-28");
const lines = computed(() => sampleReport(usageOn.value).split("\n").map((text) => ({text})));
const nextStatus = computed(() => !anonymousOn.value ? "已关闭，不会发送" : props.build === "dev" ? "此构建不发送"
    : props.next === "sent" ? "今天已发送" : props.next === "none" ? "下次启动后才有" : "今天还没发送");
const canView = computed(() => anonymousOn.value && props.build === "release" && props.next === "pending");
</script>

<template>
    <div class="telemetry-settings-draft" data-telemetry-settings-draft>
        <header class="telemetry-settings-draft__head">
            <h2>隐私</h2>
            <span>发给 NeuroBook 的统计</span>
        </header>

        <section class="telemetry-settings-draft__group" aria-labelledby="telemetry-draft-send">
            <h3 id="telemetry-draft-send" class="telemetry-settings-draft__title">数据发送</h3>
            <SettingsActionRow :title="NOTICE.anonymous.title" :description="NOTICE.anonymous.detail">
                <Switch v-model="anonymousOn" :aria-label="NOTICE.anonymous.title" />
            </SettingsActionRow>
            <SettingsActionRow :title="NOTICE.heartbeat.title" :description="NOTICE.heartbeat.detail" class="telemetry-settings-draft__sub" :class="{'is-off': !anonymousOn}">
                <Switch v-model="heartbeatOn" :disabled="!anonymousOn" :aria-label="NOTICE.heartbeat.title" />
            </SettingsActionRow>
            <SettingsActionRow :title="NOTICE.usage.title" :description="NOTICE.usage.detail" class="telemetry-settings-draft__sub" :class="{'is-off': !anonymousOn}">
                <Switch v-model="usageOn" :disabled="!anonymousOn" :aria-label="NOTICE.usage.title" />
            </SettingsActionRow>
            <SettingsActionRow title="最近一次发送">
                <span class="telemetry-settings-draft__fact" :class="{'is-muted': build === 'dev' || !anonymousOn}">{{ lastSent }}</span>
            </SettingsActionRow>
        </section>

        <section class="telemetry-settings-draft__group" aria-labelledby="telemetry-draft-next">
            <h3 id="telemetry-draft-next" class="telemetry-settings-draft__title">发送内容</h3>
            <SettingsActionRow title="下一份将要发送的内容" :description="nextStatus">
                <Button variant="secondary" size="md" :disabled="!canView" @click="open = !open">{{ open ? "收起" : "查看" }}</Button>
            </SettingsActionRow>
            <Collapsible :open="open && canView">
                <div class="telemetry-settings-draft__code">
                    <CodeBlock :lines="lines" label="POST /v1/daily" />
                    <CopyButton :text="lines.map((line) => line.text).join('\n')" icon-only label="复制" class="telemetry-settings-draft__copy" />
                </div>
            </Collapsible>
            <div class="telemetry-settings-draft__links">
                <Button variant="ghost" size="sm">查看完整说明</Button>
                <Button variant="ghost" size="sm">隐私政策</Button>
            </div>
        </section>
    </div>
</template>

<style scoped>
.telemetry-settings-draft {
    box-sizing: border-box;
    width: 100%;
    max-width: 720px;
    padding: var(--space-7) var(--space-6);
    color: var(--text-main);
}

.telemetry-settings-draft__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-5);
    margin-bottom: var(--space-7);
}

.telemetry-settings-draft__head h2 {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
}

.telemetry-settings-draft__head span {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.telemetry-settings-draft__group {
    display: flex;
    flex-direction: column;
}

.telemetry-settings-draft__group + .telemetry-settings-draft__group {
    margin-top: var(--space-7);
}

/* 同网络页的小组标题：带分隔线的小号粗体。 */
.telemetry-settings-draft__title {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

/* 只读的值：等宽数字，关着或开发构建时淡色。 */
.telemetry-settings-draft__fact {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.telemetry-settings-draft__fact.is-muted {
    color: var(--text-muted);
}

.telemetry-settings-draft__code {
    position: relative;
    margin-top: var(--space-2);
}

.telemetry-settings-draft__copy {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
}

/*
 * 从属于“基础统计”的两行缩进一格。总开关关时只停用开关、文字淡下去，不加行下的原因（会把下面的行推下去）；真实页面把原因放进
 * `SettingsRow` 标题后的状态图标（`reasons`），草稿不画。
 */
.telemetry-settings-draft__sub {
    padding-left: var(--space-6);
    transition: opacity var(--motion-fast);
}

.telemetry-settings-draft__sub.is-off {
    opacity: 0.55;
}

.telemetry-settings-draft__links {
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-4);
    margin-left: calc(-1 * var(--space-3));
}
</style>
