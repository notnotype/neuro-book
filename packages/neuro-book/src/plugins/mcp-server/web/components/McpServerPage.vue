<script setup lang="ts">
/** 设置窗口“外部 Agent → 接入配置”独立子页（同名 .md；docs/specs/agent/mcp-server.md 输出 12）。 */
import {Button, ChoiceGroup, Collapsible, Select} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref, watch} from "vue";

import ProviderLogo from "nbook/ui/provider-icons/ProviderLogo.vue";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {clientConfig} from "../client-configs";
import type {ClientId, Connection} from "../client-configs";
import {useMcpServerText} from "../text";

type Project = {readonly id: string; readonly title: string};

const props = withDefaults(defineProps<{
    enabled: boolean;
    origin: string;
    current: Project | null;
    loadProjects: () => Promise<ReadonlyArray<Project> | null>;
    copy: (text: string) => Promise<boolean>;
    preferCommand?: boolean;
    portShifted?: boolean;
    serviceLabel?: string | null;
    /** 当前服务是否使用平台缺省状态根；为假时命令方式需附带 `--state-root`。 */
    defaultStateRoot?: boolean;
    /** 已解析出的非缺省状态根路径（测试与夹具可直接传入）；未传时在切换到命令方式时经 `loadCommandTarget` 按需读取。 */
    commandStateRoot?: string | null;
    loadCommandTarget?: () => Promise<string | null>;
    /** 外部总开关关闭时的一键开启入口。 */
    onEnable?: () => Promise<void> | void;
    /** 设置窗口给每页的上下文：这一页用不到，声明它免得落成根元素上的属性。 */
    context?: unknown;
}>(), {
    preferCommand: false,
    portShifted: false,
    serviceLabel: null,
    defaultStateRoot: true,
    commandStateRoot: null,
    loadCommandTarget: undefined,
    onEnable: undefined,
    context: undefined,
});

const text = useMcpServerText();
const enabling = ref(false);

async function handleEnable(): Promise<void> {
    if (props.onEnable === undefined || enabling.value) return;
    enabling.value = true;
    try {
        await props.onEnable();
    } finally {
        enabling.value = false;
    }
}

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

const fetchedStateRoot = ref<string | null>(null);
const targetFailed = ref(false);
let selectSeq = 0;

/**
 * 空串表示已确认为平台缺省状态根（命令无需 `--state-root`）；非空字符串表示需附带的状态根路径；
 * `null` 表示非缺省状态根尚未取得路径，此时绝不渲染裸命令。
 */
const effectiveCommandRoot = computed((): string | null => {
    if (props.defaultStateRoot) return "";
    if (props.commandStateRoot !== null && props.commandStateRoot !== "") return props.commandStateRoot;
    return fetchedStateRoot.value;
});

watch(() => props.origin, () => {
    fetchedStateRoot.value = null;
    targetFailed.value = false;
});

const connection = ref<Connection>(props.preferCommand && effectiveCommandRoot.value !== null ? "command" : "address");
const userPickedConnection = ref(false);
watch([() => props.preferCommand, () => props.defaultStateRoot], ([preferred]) => {
    if (props.defaultStateRoot) targetFailed.value = false;
    if (!userPickedConnection.value) {
        connection.value = preferred && effectiveCommandRoot.value !== null ? "command" : "address";
    }
});

const activeConnection = computed((): Connection =>
    connection.value === "command" && effectiveCommandRoot.value !== null ? "command" : "address",
);

async function selectConnection(next: Connection): Promise<void> {
    const seq = ++selectSeq;
    userPickedConnection.value = true;
    targetFailed.value = false;
    if (next === "address") {
        connection.value = "address";
        return;
    }
    if (effectiveCommandRoot.value !== null) {
        connection.value = "command";
        return;
    }
    if (props.loadCommandTarget === undefined) {
        targetFailed.value = true;
        connection.value = "address";
        return;
    }
    const loaded = await props.loadCommandTarget();
    if (seq !== selectSeq) return;
    if (loaded === null) {
        targetFailed.value = true;
        connection.value = "address";
        return;
    }
    fetchedStateRoot.value = loaded;
    connection.value = "command";
}

const connectionOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "address", label: text("page.connection.address"), iconClass: "i-lucide-link-2"},
    {value: "command", label: text("page.connection.command"), iconClass: "i-lucide-terminal"},
]);

const connectionStatus = computed((): {readonly text: string | null; readonly tone: "info" | "muted" | "danger"} => {
    if (targetFailed.value) {
        return {text: text("page.connection.customStateRootFailed"), tone: "danger"};
    }
    if (activeConnection.value === "command") {
        if (!props.defaultStateRoot && effectiveCommandRoot.value !== null && effectiveCommandRoot.value !== "") {
            return {text: text("page.connection.customStateRoot"), tone: "info"};
        }
        return {text: null, tone: "muted"};
    }
    if (props.portShifted) {
        return {
            text: text(props.defaultStateRoot ? "page.connection.portShifted" : "page.connection.portShiftedCustomRoot", {origin: props.origin}),
            tone: "info",
        };
    }
    if (props.serviceLabel !== null && props.serviceLabel !== "") {
        return {text: text("page.connection.target", {service: props.serviceLabel}), tone: "muted"};
    }
    return {text: null, tone: "muted"};
});

const CLIENT_ICONS: Readonly<Record<ClientId, string>> = {
    "codex": "openai-codex",
    "antigravity": "google-antigravity",
    "claude-code": "anthropic",
};

const clients = computed(() => ([["codex", "codex"], ["antigravity", "antigravity"], ["claude-code", "claudeCode"]] as const).map(([client, key]) => ({
    client,
    iconId: CLIENT_ICONS[client],
    title: text(`page.${key}.title`),
    where: text(`page.${key}.where`),
    config: clientConfig({
        client,
        connection: activeConnection.value,
        origin: props.origin,
        project: project.value === "" ? null : project.value,
        stateRoot: effectiveCommandRoot.value === "" ? null : effectiveCommandRoot.value,
    }),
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
        <div v-if="!enabled" class="mcp-server-page__disabled" role="status" data-mcp-disabled-notice>
            <span class="mcp-server-page__disabled-text">{{ text("page.disabledNotice") }}</span>
            <Button
                v-if="onEnable !== undefined"
                size="sm"
                variant="primary"
                :loading="enabling"
                data-mcp-enable
                @click="handleEnable"
            >
                {{ text("page.enableAction") }}
            </Button>
        </div>

        <Collapsible :open="enabled">
            <SettingsGroup :title="text('page.title')">
                <SettingsActionRow v-slot="action" :title="text('page.project.title')" :status="projectsFailed ? text('page.project.failed') : null" tone="danger">
                    <Select v-model="project" :options="projectOptions" :width="240" :aria-label="text('page.project.title')" :aria-describedby="action.describedby" data-mcp-project />
                </SettingsActionRow>
                <SettingsActionRow v-slot="action" :title="text('page.connection.title')" :status="connectionStatus.text" :tone="connectionStatus.tone">
                    <ChoiceGroup
                        :model-value="activeConnection"
                        :options="connectionOptions"
                        size="sm"
                        :aria-label="text('page.connection.title')"
                        :describedby="action.describedby"
                        data-mcp-connection
                        @update:model-value="(value) => void selectConnection(value as Connection)"
                    />
                </SettingsActionRow>
            </SettingsGroup>

            <div class="mcp-server-page__clients">
                <SettingsGroup v-for="item in clients" :key="item.client" bare :data-mcp-config="item.client">
                    <template #title>
                        <span class="mcp-server-page__client-head">
                            <ProviderLogo :id="item.iconId" :name="item.title" :size="16" />
                            <span>{{ item.title }}</span>
                        </span>
                    </template>
                    <template #actions>
                        <span class="mcp-server-page__where">{{ item.where }}</span>
                        <Button size="sm" variant="secondary" data-mcp-copy @click="copyConfig(item.client, item.config)">
                            <span class="mcp-server-page__swap">
                                <span :class="{'is-hidden': outcome(item.client, item.config) === 'copied'}">{{ text("page.copy") }}</span>
                                <span :class="{'is-hidden': outcome(item.client, item.config) !== 'copied'}" :aria-hidden="outcome(item.client, item.config) !== 'copied'">{{ text("page.copied") }}</span>
                            </span>
                        </Button>
                    </template>
                    <pre class="mcp-server-page__code"><code>{{ item.config }}</code></pre>
                    <p class="mcp-server-page__failure" role="status">{{ outcome(item.client, item.config) === "failed" ? text("page.copyFailed") : "" }}</p>
                </SettingsGroup>
            </div>
        </Collapsible>
    </div>
</template>

<style scoped>
.mcp-server-page__disabled {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-5);
    padding: 14px 16px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.mcp-server-page__disabled-text {
    font-size: var(--text-sm);
    line-height: 20px;
    color: var(--text-secondary);
}

.mcp-server-page__clients {
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin-top: 24px;
}

.mcp-server-page__client-head {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.mcp-server-page__where {
    color: var(--text-muted);
    font-size: var(--text-xs);
    user-select: text;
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
    padding: var(--space-5) var(--space-6);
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
    padding: 0 var(--space-6) var(--space-5);
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.mcp-server-page__failure:empty {
    display: none;
}
</style>
