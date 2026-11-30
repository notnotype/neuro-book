<script setup lang="ts">
/**
 * w00053 t04 第 3 轮静态稿：官方站后台的问卷列表（同名 .md）。用 nb-ui 的 `DataTable`（管理面板四个列表页的同一种表格）：
 * 工具条左边是“已发布 n / 5”（同时最多 5 份已发布且没结束的问卷，`site.feedback` 输出 2），右边是主操作“新建问卷”。
 * 点草稿进出题页，点已发布、已关闭的进结果页。
 */
import {Button, DataTable, IconButton} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import SiteAdminFrameDraft from "./SiteAdminFrameDraft.vue";
import {ADMIN_LIST} from "./samples";

const props = withDefaults(defineProps<{
    /** 列表的样子：几份问卷，或一份都没有。 */
    list?: "some" | "empty";
}>(), {list: "some"});

type Row = (typeof ADMIN_LIST)[number];
const rows = computed<Row[]>(() => props.list === "empty" ? [] : ADMIN_LIST);
const page = ref(1);
const published = computed(() => rows.value.filter((row) => row.state === "published").length);
const STATE = {draft: "草稿", published: "已发布", closed: "已关闭"} as const;
const columns = [
    {key: "title", label: "标题"},
    {key: "state", label: "状态", width: "96px"},
    {key: "responses", label: "答卷", width: "128px", align: "right"},
    {key: "closes", label: "截止", width: "88px"},
    {key: "published", label: "发布", width: "88px"},
    {key: "id", label: "", width: "48px"},
] as const;
</script>

<template>
    <SiteAdminFrameDraft>
        <div class="site-list-draft" data-site-survey-list>
            <header class="site-list-draft__head">
                <h1>问卷</h1>
            </header>
            <div class="site-list-draft__table">
                <DataTable v-model:page="page" :columns="[...columns]" :rows="rows" row-key="id" :total="rows.length" :page-size="20" empty-text="还没有问卷">
                    <template #filters>
                        <span class="site-list-draft__quota" :class="{'is-full': published >= 5}">已发布 {{ published }} / 5</span>
                    </template>
                    <template #actions>
                        <Button variant="primary" size="sm">新建问卷</Button>
                    </template>
                    <template #cell-title="{row}">
                        <span class="site-list-draft__title">{{ (row as Row).title }}</span>
                    </template>
                    <template #cell-state="{row}">
                        <span class="site-list-draft__state" :data-state="(row as Row).state">
                            <span class="site-list-draft__dot" aria-hidden="true" />{{ STATE[(row as Row).state] }}
                        </span>
                    </template>
                    <template #cell-responses="{row}">
                        <span class="site-list-draft__num" :class="{'is-full': (row as Row).responses >= (row as Row).max}">
                            {{ (row as Row).state === 'draft' ? '' : `${(row as Row).responses.toLocaleString('en-US')} / ${(row as Row).max.toLocaleString('en-US')}` }}
                        </span>
                    </template>
                    <template #cell-closes="{row}">
                        <span class="site-list-draft__num">{{ (row as Row).closes || '没定' }}</span>
                    </template>
                    <template #cell-published="{row}">
                        <span class="site-list-draft__num">{{ (row as Row).published }}</span>
                    </template>
                    <template #cell-id>
                        <IconButton icon-class="i-lucide-ellipsis" aria-label="更多" title="更多" size="sm" />
                    </template>
                </DataTable>
            </div>
        </div>
    </SiteAdminFrameDraft>
</template>

<style scoped>
.site-list-draft {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
}

.site-list-draft__head {
    display: flex;
    align-items: center;
    height: 36px;
    padding-left: 4px;
}

.site-list-draft__head h1 {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
}

.site-list-draft__table {
    flex: 1;
    min-height: 0;
}

.site-list-draft__quota {
    padding-left: var(--space-2);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

/* 满 5 份时“新建”照样能用（新建的是草稿），发布时才会被拒；这里只把计数换成警告色。 */
.site-list-draft__quota.is-full {
    color: var(--status-warning);
}

.site-list-draft__title {
    font-weight: var(--weight-medium);
}

.site-list-draft__state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.site-list-draft__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-muted);
}

.site-list-draft__state[data-state="published"] .site-list-draft__dot {
    background: var(--status-success);
}

.site-list-draft__state[data-state="draft"],
.site-list-draft__state[data-state="closed"] {
    color: var(--text-muted);
}

.site-list-draft__num {
    font-variant-numeric: tabular-nums;
}

.site-list-draft__num.is-full {
    color: var(--status-warning);
}
</style>
