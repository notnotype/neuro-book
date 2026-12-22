<script setup lang="ts">
/**
 * 展示台的第三块：浮层与确认。菜单、带小表单的气泡、悬停提示、挡页面的确认框，加一条原地展开的确认条（剧情设定页的
 * 改动确认是这种画法）。确认条常驻一格固定高度，出现与收起只换透明度，下面的内容不跳（开发规范第 3 节第 4 条）。
 */
import {ref} from "vue";
import {AlertDialog, Button, DropdownMenu, IconButton, Input, Popover, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

const menuItems: DropdownMenuItemData[] = [
    {id: "rename", label: "重命名", iconClass: "i-lucide-pencil", shortcut: "F2"},
    {id: "duplicate", label: "复制一份", iconClass: "i-lucide-copy"},
    {id: "move", label: "移到", iconClass: "i-lucide-folder-input", children: [
        {id: "move-v1", label: "卷一 · 雾港"},
        {id: "move-v2", label: "卷二 · 钟楼未响"},
        {id: "move-v3", label: "卷三 · 长夜"},
    ]},
    {id: "sep-1", label: "", separator: true},
    {id: "delete", label: "删除", iconClass: "i-lucide-trash-2", tone: "danger"},
];

const lastAction = ref("");
const title = ref("钟楼的第十三声");
const renameDraft = ref(title.value);
const renameOpen = ref(false);
function openRename(open: boolean): void {
    renameOpen.value = open;
    if (open) renameDraft.value = title.value;
}
function applyRename(): void {
    title.value = renameDraft.value.trim() || title.value;
    renameOpen.value = false;
}

/* 打开状态与目标分开存（开发规范自检“AlertDialog 的开关布尔值与目标 ref 分离”）。 */
const deleteOpen = ref(false);
const deleted = ref(false);

const confirming = ref(false);
const reverted = ref(false);
</script>

<template>
    <div class="kit-overlays">
        <div class="kit-overlays__row">
            <DropdownMenu :items="menuItems" align="start" @select="lastAction = $event">
                <Button icon-class="i-lucide-ellipsis">更多操作</Button>
            </DropdownMenu>

            <Popover :open="renameOpen" title="重命名伏笔" align="start" @update:open="openRename">
                <template #trigger>
                    <Button icon-class="i-lucide-pencil">{{ title }}</Button>
                </template>
                <Input v-model="renameDraft" aria-label="伏笔名" @keydown.enter.prevent="applyRename" />
                <template #footer>
                    <Button size="sm" @click="renameOpen = false">取消</Button>
                    <Button size="sm" variant="primary" :disabled="renameDraft.trim() === ''" @click="applyRename">重命名</Button>
                </template>
            </Popover>

            <Tooltip text="按卷重新排一遍伏笔">
                <IconButton title="重新排序" icon-class="i-lucide-arrow-down-up" />
            </Tooltip>

            <Button variant="danger-ghost" icon-class="i-lucide-trash-2" :disabled="deleted" @click="deleteOpen = true">
                {{ deleted ? "已删除" : "删除这条伏笔" }}
            </Button>

            <span class="kit-overlays__status" role="status">{{ lastAction === "" ? "" : `选了：${lastAction}` }}</span>
        </div>

        <div class="kit-overlays__confirm-host">
            <div class="kit-overlays__line">
                <span class="kit-overlays__text">第 42 章：沈知微第一次听见第十三声钟响</span>
                <Button size="sm" variant="ghost" :disabled="confirming || reverted" @click="confirming = true">
                    {{ reverted ? "已撤回" : "撤回这一步" }}
                </Button>
            </div>
            <div class="kit-overlays__bar" :data-open="confirming ? '' : undefined" :inert="!confirming" role="group" aria-label="确认撤回">
                <span class="kit-overlays__bar-text">撤回第 42 章的这一处改动？</span>
                <Button size="sm" @click="confirming = false">取消</Button>
                <Button size="sm" variant="danger" @click="reverted = true; confirming = false">撤回</Button>
            </div>
        </div>

        <AlertDialog
            v-model:open="deleteOpen"
            tone="danger"
            :title="`删除伏笔“${title}”？`"
            description="它在 4 个章节里的标记会一起去掉。"
            confirm-label="删除伏笔"
            @confirm="deleted = true"
        />
    </div>
</template>

<style scoped>
.kit-overlays {
    display: flex;
    flex-direction: column;
    gap: 24px;
}

.kit-overlays__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
}

.kit-overlays__status {
    min-width: 8rem;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 一行加一格常驻的确认条：条的位置一直留着，出现只淡入，下面的东西不动。 */
.kit-overlays__confirm-host {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 36rem;
}

.kit-overlays__line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: var(--control-h-sm);
}

.kit-overlays__text {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-sm);
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.kit-overlays__bar {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: calc(var(--control-h-sm) + 12px);
    padding: 6px 6px 6px 14px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-danger) 8%, var(--bg-panel));
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.kit-overlays__bar[data-open] {
    opacity: 1;
}

.kit-overlays__bar-text {
    flex: 1 1 0;
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--text-main);
}
</style>
