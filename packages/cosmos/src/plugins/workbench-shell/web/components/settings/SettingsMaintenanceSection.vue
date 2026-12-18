<script setup lang="ts">
import {computed, onMounted} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
    now: number;
}>();

const text = useCosmosText();
const overview = computed(() => props.workbench.maintenance.value);
const lastPrune = computed(() => props.workbench.lastPruneResult.value);

onMounted(() => {
    void props.workbench.loadMaintenance();
});

function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${String(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function triggerDownload(format: "json" | "markdown"): void {
    const url = props.workbench.memoryBackupUrl(format);
    if (url === null) return;
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `cosmos-memory-backup.${format === "markdown" ? "md" : "json"}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
}
</script>

<template>
    <section class="flex flex-col gap-5" data-cosmos-settings-section="maintenance">
        <!-- 1. 本机数据目录、SQLite 体积与媒体缓存清理 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.maintenance.storageTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.maintenance.storageSubtitle") }}
                    </p>
                </div>
                <Button
                    size="xs"
                    variant="subtle"
                    icon-class="i-lucide-refresh-cw"
                    :loading="props.workbench.maintenanceLoading.value"
                    data-cosmos-maintenance-refresh
                    @click="void props.workbench.loadMaintenance()"
                >
                    {{ text.t("settings.maintenance.refreshBtn") }}
                </Button>
            </div>

            <div class="cosmos-settings-well flex flex-col gap-1">
                <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                    {{ text.t("settings.maintenance.stateRootLabel") }}
                </span>
                <code class="break-all font-[family-name:var(--font-mono)] text-[length:var(--cosmos-body-sm)]" style="color: var(--text-main);" data-cosmos-maintenance-root>
                    {{ overview?.stateRoot ?? "—" }}
                </code>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div class="cosmos-settings-well flex flex-col gap-1" data-cosmos-maintenance-db>
                    <span class="text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                        {{ text.t("settings.maintenance.sqliteLabel") }}
                    </span>
                    <span class="text-[20px] font-bold tabular-nums" style="color: var(--text-main);">
                        {{ formatBytes((overview?.database.byteSize ?? 0) + (overview?.database.walByteSize ?? 0)) }}
                    </span>
                    <span class="text-[length:var(--text-xs)] tabular-nums" style="color: var(--text-secondary);">
                        {{ text.t("settings.maintenance.sqliteDetail", {items: overview?.database.counts.items ?? 0, sources: overview?.database.counts.sources ?? 0}) }}
                    </span>
                </div>

                <div class="cosmos-settings-well flex flex-col gap-1" data-cosmos-maintenance-media>
                    <span class="text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                        {{ text.t("settings.maintenance.mediaLabel") }}
                    </span>
                    <span class="text-[20px] font-bold tabular-nums" style="color: var(--text-main);">
                        {{ formatBytes(overview?.media.diskBytes ?? 0) }}
                    </span>
                    <span class="text-[length:var(--text-xs)] tabular-nums" style="color: var(--text-secondary);">
                        {{ text.t("settings.maintenance.mediaDetail", {entries: overview?.media.entryCount ?? 0, files: overview?.media.diskFileCount ?? 0}) }}
                    </span>
                </div>

                <div class="cosmos-settings-well flex flex-col gap-1">
                    <span class="text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                        {{ text.t("settings.maintenance.recordsLabel") }}
                    </span>
                    <span class="text-[20px] font-bold tabular-nums" style="color: var(--text-main);">
                        {{ overview?.database.counts.ingestRuns ?? 0 }}
                    </span>
                    <span class="text-[length:var(--text-xs)] tabular-nums" style="color: var(--text-secondary);">
                        {{ text.t("settings.maintenance.recordsDetail", {stories: overview?.database.counts.stories ?? 0, briefs: overview?.database.counts.briefs ?? 0}) }}
                    </span>
                </div>
            </div>

            <!-- 一键清理过期图片缓存 -->
            <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div class="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="subtle"
                        icon-class="i-lucide-trash-2"
                        :loading="props.workbench.pruneBusy.value"
                        data-cosmos-maintenance-prune-expired
                        @click="void props.workbench.pruneMediaCache(30)"
                    >
                        {{ text.t("settings.maintenance.pruneExpiredBtn") }}
                    </Button>
                    <Button
                        size="xs"
                        variant="ghost"
                        :loading="props.workbench.pruneBusy.value"
                        data-cosmos-maintenance-prune-all
                        @click="void props.workbench.pruneMediaCache(0)"
                    >
                        {{ text.t("settings.maintenance.pruneAllBtn") }}
                    </Button>
                </div>

                <span
                    v-if="lastPrune !== null"
                    class="cosmos-pill cosmos-pill-pine tabular-nums"
                    data-cosmos-maintenance-prune-result
                >
                    {{ text.t("settings.maintenance.pruneSummary", {files: lastPrune.removedFiles, freed: formatBytes(lastPrune.freedBytes)}) }}
                </span>
            </div>
        </article>

        <!-- 2. 一键全渠道同步与近期同步历史 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.maintenance.syncTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.maintenance.syncSubtitle") }}
                    </p>
                </div>

                <Button
                    size="sm"
                    variant="primary"
                    icon-class="i-lucide-refresh-cw"
                    :loading="props.workbench.syncing.value"
                    data-cosmos-maintenance-sync-all
                    @click="void props.workbench.sync()"
                >
                    {{ text.t("settings.syncAll") }}
                </Button>
            </div>

            <div v-if="(overview?.recentRuns.length ?? 0) === 0" class="cosmos-settings-well text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                {{ text.t("settings.maintenance.noRuns") }}
            </div>

            <div v-else class="flex flex-col gap-2" data-cosmos-maintenance-runs>
                <div
                    v-for="run in overview?.recentRuns ?? []"
                    :key="run.id"
                    class="cosmos-settings-well flex flex-wrap items-center justify-between gap-2.5 !py-2.5"
                >
                    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="truncate text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                                {{ run.sourceName }}
                            </span>
                            <span class="cosmos-pill !py-0.5 text-[11px] uppercase">{{ run.sourceKind }}</span>
                            <span
                                class="cosmos-pill !py-0.5 text-[11px]"
                                :class="run.status === 'succeeded' ? 'cosmos-pill-pine' : run.status === 'failed' ? 'cosmos-pill-clay' : ''"
                            >
                                {{ text.t(`settings.maintenance.runStatus.${run.status === 'succeeded' || run.status === 'failed' ? run.status : 'running'}`) }}
                            </span>
                        </div>
                        <p v-if="run.errorSummary" class="truncate text-[length:var(--text-xs)]" style="color: var(--cosmos-clay);">
                            {{ run.errorSummary }}
                        </p>
                    </div>

                    <div class="flex shrink-0 items-center gap-3 text-[length:var(--text-xs)] tabular-nums" style="color: var(--text-muted);">
                        <span>{{ text.t("settings.maintenance.runCounts", {fetched: run.fetchedCount, created: run.createdCount}) }}</span>
                        <span>{{ text.ago(run.startedAt, props.now) }}</span>
                    </div>
                </div>
            </div>
        </article>

        <!-- 3. 记忆文档备份导出 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.maintenance.backupTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.maintenance.backupSubtitle") }}
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="primary"
                        icon-class="i-lucide-download"
                        data-cosmos-export-memory-json
                        @click="triggerDownload('json')"
                    >
                        {{ text.t("settings.maintenance.exportJsonBtn") }}
                    </Button>
                    <Button
                        size="sm"
                        variant="subtle"
                        icon-class="i-lucide-file-text"
                        data-cosmos-export-memory-md
                        @click="triggerDownload('markdown')"
                    >
                        {{ text.t("settings.maintenance.exportMdBtn") }}
                    </Button>
                </div>
            </div>

            <div v-if="(overview?.memory.files.length ?? 0) > 0" class="flex flex-wrap gap-2">
                <span
                    v-for="file in overview?.memory.files ?? []"
                    :key="file.path"
                    class="cosmos-pill font-[family-name:var(--font-mono)] tabular-nums"
                >
                    memory/{{ file.path }} · {{ formatBytes(file.byteSize) }}
                </span>
            </div>
            <p v-else class="cosmos-settings-well text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                {{ text.t("settings.maintenance.noMemoryFiles") }}
            </p>
        </article>
    </section>
</template>
