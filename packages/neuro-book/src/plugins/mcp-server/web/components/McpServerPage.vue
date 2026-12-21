<script setup lang="ts">
/** 设置窗口的“外部 Agent”页（同名 .md；docs/specs/agent/mcp-server.md 输出 12）。 */
import {Button, SegmentedControl, Select} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {clientConfig} from "../client-configs";
import type {ClientId, Connection} from "../client-configs";
import {useMcpServerText} from "../text";

type Project = {readonly id: string; readonly title: string};

const props = defineProps<{
    access: "off" | "ask" | "allow-writes";
    origin: string;
    current: Project | null;
    loadProjects: () => Promise<ReadonlyArray<Project> | null>;
    copy: (text: string) => Promise<boolean>;
    /** 设置窗口给每页的上下文：这一页用不到，声明它免得落成根元素上的属性。 */
    context?: unknown;
}>();
const emit = defineEmits<{"change-access": []}>();

const text = useMcpServerText();

/** 空串是“不指定作品”。 */
const project = ref(props.current?.id ?? "");
const projects = ref<ReadonlyArray<Project>>(props.current === null ? [] : [props.current]);
const projectsFailed = ref(false);
onMounted(async () => {
    const loaded = await props.loadProjects();
    if (loaded === null) projectsFailed.value = true;
    else projects.value = loaded;
});
const projectOptions = computed(() => [{value: "", label: text("page.project.none")}, ...projects.value.map(({id, title}) => ({value: id, label: title}))]);

const connection = ref<Connection>("address");
const connectionOptions = computed(() => [
    {value: "address", label: text("page.connection.address")},
    {value: "command", label: text("page.connection.command")},
]);

const accessText = computed(() => text(`page.access.${props.access === "allow-writes" ? "allowWrites" : props.access}`));

const clients = computed(() => ([["codex", "codex"], ["claude-code", "claudeCode"]] as const).map(([client, key]) => ({
    client,
    title: text(`page.${key}.title`),
    where: text(`page.${key}.where`),
    config: clientConfig({client, connection: connection.value, origin: props.origin, project: project.value === "" ? null : project.value}),
})));

/** 最近一次复制：配置变了就不再算“已复制”。 */
const last = ref<{readonly client: ClientId; readonly config: string; readonly ok: boolean} | null>(null);
async function copyConfig(client: ClientId, config: string): Promise<void> {
    last.value = {client, config, ok: await props.copy(config)};
}
const outcome = (client: ClientId, config: string): "copied" | "failed" | null => {
    const value = last.value;
    if (value === null || value.client !== client || value.config !== config) return null;
    return value.ok ? "copied" : "failed";
};
</script>

<template>
    <div class="mcp-server-page" data-mcp-server-page>
        <section class="mcp-server-page__rows">
            <SettingsActionRow v-slot="action" :title="text('page.access.title')" :description="accessText" :data-mcp-access="access">
                <Button size="md" variant="secondary" :aria-describedby="action.describedby" data-mcp-change-access @click="emit('change-access')">{{ text("page.access.change") }}</Button>
            </SettingsActionRow>
            <SettingsActionRow v-slot="action" :title="text('page.project.title')" :status="projectsFailed ? text('page.project.failed') : null" tone="danger">
                <Select v-model="project" :options="projectOptions" :width="240" :aria-label="text('page.project.title')" :aria-describedby="action.describedby" data-mcp-project />
            </SettingsActionRow>
            <SettingsActionRow v-slot="action" :title="text('page.connection.title')">
                <SegmentedControl :model-value="connection" :options="connectionOptions" size="sm" :aria-label="text('page.connection.title')" :describedby="action.describedby" data-mcp-connection @update:model-value="(value) => connection = value as Connection" />
            </SettingsActionRow>
        </section>

        <section v-for="item in clients" :key="item.client" class="mcp-server-page__client" :data-mcp-config="item.client">
            <header class="mcp-server-page__head">
                <h3 class="mcp-server-page__title">{{ item.title }}</h3>
                <p class="mcp-server-page__where">{{ item.where }}</p>
                <Button size="sm" variant="secondary" class="mcp-server-page__copy" data-mcp-copy @click="copyConfig(item.client, item.config)">
                    <span class="mcp-server-page__swap">
                        <span :class="{'is-hidden': outcome(item.client, item.config) === 'copied'}">{{ text("page.copy") }}</span>
                        <span :class="{'is-hidden': outcome(item.client, item.config) !== 'copied'}" :aria-hidden="outcome(item.client, item.config) !== 'copied'">{{ text("page.copied") }}</span>
                    </span>
                </Button>
            </header>
            <pre class="mcp-server-page__code"><code>{{ item.config }}</code></pre>
            <p class="mcp-server-page__failure" role="status">{{ outcome(item.client, item.config) === "failed" ? text("page.copyFailed") : "" }}</p>
        </section>
    </div>
</template>

<style scoped>
.mcp-server-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.mcp-server-page__rows {
    display: flex;
    flex-direction: column;
}

/* 右边让出设置行控件右边那一格（`SettingsActionRow` 的 `__cell`，24px 加控件间距）：复制按钮与代码框的右缘对齐上面的控件。 */
.mcp-server-page__client {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-right: calc(24px + var(--space-3));
}

.mcp-server-page__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
}

.mcp-server-page__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.mcp-server-page__where {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    user-select: text;
}

.mcp-server-page__copy {
    margin-left: auto;
}

/* 两种字叠在同一格里，格宽取宽的那个：换字时按钮不变宽。 */
.mcp-server-page__swap {
    display: inline-grid;
}

.mcp-server-page__swap > span {
    grid-area: 1 / 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.mcp-server-page__swap > .is-hidden {
    opacity: 0;
}

/* 地址很长：任意处折行，用户看得到整段。 */
.mcp-server-page__code {
    margin: 0;
    padding: var(--space-4) var(--space-5);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.6;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    user-select: text;
}

.mcp-server-page__failure {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.mcp-server-page__failure:empty {
    display: none;
}
</style>
