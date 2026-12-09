<script setup lang="ts">
/**
 * 统一插件安装 / 升级 / 降级 / 更换来源确认框（w00038 t03 + t04 第 1 轮原型内部零件）。
 * 关闭期间保留上一次的预览对象，避免淡出动画里正文先变空（沿用 PluginsPage.md 约定）。
 */
import {Badge, Button, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {
    collectPreviewWarnings,
    formatBlockedLine,
    formatContributes,
    formatOriginConfirm,
    formatRepositoryDisplay,
} from "./model";
import type {InstallPreview, InstallRelation, MarketSource} from "./model";

const props = withDefaults(defineProps<{
    open: boolean;
    preview: InstallPreview | null;
    markets: readonly MarketSource[];
    busy?: boolean;
    error?: string;
    pauseNote?: string;
}>(), {
    busy: false,
    error: "",
    pauseNote: "",
});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "confirm"): void;
    (event: "closed"): void;
}>();

const RELATION_COPY: Record<InstallRelation, {readonly title: string; readonly confirm: string; readonly busy: string}> = {
    install: {title: "安装插件", confirm: "安装", busy: "正在安装…"},
    upgrade: {title: "升级插件", confirm: "升级", busy: "正在升级…"},
    downgrade: {title: "降级插件", confirm: "降级", busy: "正在降级…"},
    "same-content": {title: "更换插件来源", confirm: "更换来源", busy: "正在更新…"},
};

const cachedPreview = ref<InstallPreview | null>(props.preview);
watch(
    () => props.preview,
    (next) => {
        if (next !== null) cachedPreview.value = next;
    },
    {immediate: true},
);

const shown = computed(() => props.preview ?? cachedPreview.value);
const copy = computed(() => (shown.value ? RELATION_COPY[shown.value.relation] : RELATION_COPY.install));
const warnings = computed(() => (shown.value ? collectPreviewWarnings(shown.value, props.markets) : []));
const hasWarnings = computed(() => warnings.value.length > 0 || (shown.value?.blocked.length ?? 0) > 0);
const versionLabel = computed(() => {
    const item = shown.value;
    if (!item) return "";
    if (item.installed === null || item.relation === "same-content") return item.version;
    return `${item.installed} → ${item.version}`;
});

function handleUpdateOpen(value: boolean): void {
    if (props.busy) return;
    emit("update:open", value);
}

function warningAttr(kind: string): Record<string, string> {
    if (kind === "origin-changed") return {"data-plugin-confirm-origin-changed": ""};
    if (kind === "modified") return {"data-plugin-confirm-modified": ""};
    if (kind === "repo-changed") return {"data-plugin-confirm-repo-changed": ""};
    if (kind === "added") return {"data-plugin-confirm-added": ""};
    return {"data-plugin-confirm-downgrade": ""};
}
</script>

<template>
    <!-- 模态：确认安装或升级完全受信任的第三方插件（可执行任意本机代码），需阻断页面完成确认并等待提交结果。 -->
    <ModalDialog :dirty="false"
        :open="open"
        size="md"
        :title="copy.title"
        :busy="busy"
        :status="error"
        initial-focus="[data-plugin-install-cancel]"
        :close-on-overlay="false"
        @update:open="handleUpdateOpen"
        @closed="emit('closed')"
    >
        <div v-if="shown !== null" class="confirm-body">
            <div class="confirm-identity" data-plugin-confirm-publisher>
                <div class="confirm-identity__main">
                    <span class="confirm-identity__name">{{ shown.displayName ?? shown.id }}</span>
                    <span class="confirm-identity__version">{{ versionLabel }}</span>
                </div>
                <p class="confirm-identity__sub">
                    <span class="confirm-identity__id">{{ shown.id }}</span>
                    <span class="confirm-sep" aria-hidden="true">·</span>
                    <span>发布者 {{ shown.publisher }}</span>
                    <template v-if="shown.marketPublisher && shown.marketPublisher !== shown.publisher">
                        <span class="confirm-sep" aria-hidden="true">·</span>
                        <span class="confirm-identity__mismatch">市场写的发布者：{{ shown.marketPublisher }}</span>
                    </template>
                </p>
            </div>

            <dl class="confirm-meta">
                <div class="confirm-meta__row" data-plugin-confirm-origin>
                    <dt class="confirm-meta__label">来源</dt>
                    <dd class="confirm-meta__value confirm-meta__value--inline">
                        <span class="select-text">{{ formatOriginConfirm(shown.origin, markets) }}</span>
                        <Badge v-if="shown.autoPinned" size="sm" variant="soft" tone="neutral">自动固定</Badge>
                    </dd>
                </div>

                <div v-if="shown.repository" class="confirm-meta__row" data-plugin-confirm-repository>
                    <dt class="confirm-meta__label">代码仓库</dt>
                    <dd class="confirm-meta__value">
                        <a
                            class="confirm-link select-text"
                            :href="shown.repository"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <span>{{ formatRepositoryDisplay(shown.repository) }}</span>
                            <span class="i-lucide-external-link confirm-link__icon" aria-hidden="true" />
                        </a>
                    </dd>
                </div>

                <div class="confirm-meta__row" data-plugin-confirm-contributes>
                    <dt class="confirm-meta__label">贡献</dt>
                    <dd class="confirm-meta__value">{{ formatContributes(shown.contributes) }}</dd>
                </div>
            </dl>

            <p v-if="shown.relation === 'same-content'" class="confirm-note">
                暂存内容与已安装目录完全相同，确认后只更新来源记录与固定状态，不复制文件。
            </p>

            <div v-if="hasWarnings" class="confirm-warnings" role="region" aria-label="需要注意的变化">
                <p
                    v-for="item in warnings"
                    :key="item.key"
                    class="confirm-warning-line"
                    v-bind="warningAttr(item.kind)"
                >
                    <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                    <span class="select-text">{{ item.text }}</span>
                </p>

                <div v-if="shown.blocked.length > 0" class="confirm-blocked" data-plugin-preview-blocked>
                    <p class="confirm-warning-line">
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span>重启后这些插件的部分功能将不可用：</span>
                    </p>
                    <ul class="confirm-blocked__list">
                        <li
                            v-for="item in shown.blocked"
                            :key="`${item.plugin}:${item.reason}:${item.range ?? item.service ?? ''}`"
                            :data-plugin-preview-blocked-item="item.plugin"
                        >
                            {{ formatBlockedLine(item) }}
                        </li>
                    </ul>
                </div>
            </div>

            <p class="confirm-trust">
                <span class="i-lucide-shield-alert confirm-trust__icon" aria-hidden="true" />
                <span>插件能访问你的全部作品和这台电脑。只安装你信任的来源。</span>
            </p>
        </div>

        <template #status>
            <span v-if="pauseNote">{{ pauseNote }}</span>
        </template>

        <template #footer="{cancel}">
            <Button variant="secondary" :disabled="busy" data-plugin-install-cancel @click="cancel">取消</Button>
            <Button
                class="confirm-submit"
                variant="primary"
                :loading="busy"
                data-plugin-install-confirm
                @click="emit('confirm')"
            >
                {{ busy ? copy.busy : copy.confirm }}
            </Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
.confirm-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 34em;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
}

.confirm-identity {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.confirm-identity__main {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
}

.confirm-identity__name {
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.confirm-identity__version {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.confirm-identity__sub {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.confirm-identity__id {
    user-select: text;
    font-family: var(--font-mono);
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.confirm-identity__mismatch {
    color: var(--status-warning);
}

.confirm-sep {
    color: var(--text-muted);
}

.confirm-meta {
    display: flex;
    flex-direction: column;
    margin: 0;
    border-top: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
}

.confirm-meta__row {
    display: grid;
    grid-template-columns: 5.5em minmax(0, 1fr);
    gap: var(--space-3);
    align-items: baseline;
    padding: var(--space-3) 0;
}

.confirm-meta__row + .confirm-meta__row {
    border-top: var(--border-w) solid var(--divider);
}

.confirm-meta__label {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    user-select: none;
}

.confirm-meta__value {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.confirm-meta__value--inline {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
}

.confirm-link {
    display: inline-flex;
    gap: var(--space-1);
    align-items: center;
    max-width: 100%;
    color: var(--accent-text);
    text-decoration: none;
    border-radius: 3px;
    transition: color var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.confirm-link:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
}

.confirm-link:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
}

.confirm-link__icon {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    opacity: 0.8;
}

.confirm-note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.confirm-warnings {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
}

.confirm-warning-line {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-warning);
    overflow-wrap: anywhere;
}

.confirm-warning-line__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
}

.confirm-blocked {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.confirm-blocked__list {
    margin: 0;
    padding-left: var(--space-6);
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.confirm-trust {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.confirm-trust__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
    color: var(--text-muted);
}

.confirm-submit {
    min-width: 6.5em;
}
</style>
