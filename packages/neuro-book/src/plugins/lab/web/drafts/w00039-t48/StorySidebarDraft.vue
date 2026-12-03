<script setup lang="ts">
/**
 * w00039 t48 第 1 轮静态稿：侧栏合一方案对比（A 单一「故事」侧栏 vs B 保留「设定」「剧情」双侧栏）。
 */
import {computed, ref} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

const props = withDefaults(defineProps<{
    mode?: "unified" | "split";
    activeNav?: string;
}>(), {mode: "unified", activeNav: "outline"});

const selected = ref(props.activeNav);
const expanded = ref<Record<string, boolean>>({
    人物: true,
    剧情线: true,
    伏笔: false,
    组织: false,
    地点: false,
    物品与概念: false,
});

const toggle = (key: string): void => {
    expanded.value = {...expanded.value, [key]: !expanded.value[key]};
};

const overviewItems = [
    {id: "outline", label: "故事编排", icon: "i-lucide-list-tree", count: ""},
    {id: "ledger", label: "伏笔账本", icon: "i-lucide-bookmark", count: "4"},
    {id: "secrets", label: "谁知道什么", icon: "i-lucide-eye", count: ""},
    {id: "decisions", label: "待定与约束", icon: "i-lucide-compass", count: "2"},
] as const;

const treeGroups = [
    {
        key: "人物",
        count: 6,
        note: "目标收进人物页",
        items: ["星瑕", "星瑾", "彗", "父母", "刻薄的亲戚", "魔法精灵（名字未定）"],
    },
    {
        key: "剧情线",
        count: 4,
        items: ["做个好哥哥", "兄妹的心结", "官方的腐败", "双王"],
    },
    {
        key: "伏笔",
        count: 6,
        items: ["那张卡", "彗做的魔偶", "淡金色的头发", "星瑾不吃煎蛋"],
    },
    {key: "组织", count: 2, items: ["魔法少女部（暂名）", "蓝星议会"]},
    {key: "地点", count: 3, items: ["旧公寓", "软禁旧址", "街角蛋糕店"]},
    {key: "物品与概念", count: 4, items: ["两万联邦币银行卡", "替身魔偶"]},
] as const;

const splitTab = ref<"canon" | "plot">("plot");
const splitOverview = [
    {id: "outline", label: "故事编排", icon: "i-lucide-list-tree"},
    {id: "ledger", label: "伏笔账本", icon: "i-lucide-bookmark"},
    {id: "secrets", label: "谁知道什么", icon: "i-lucide-eye"},
    {id: "goals", label: "目标表", icon: "i-lucide-target"},
    {id: "decisions", label: "待定与约束", icon: "i-lucide-compass"},
] as const;

const canonOnlyGroups = computed(() => treeGroups.filter((g) => g.key !== "剧情线" && g.key !== "伏笔"));
</script>

<template>
    <div class="sb-shell" data-t48-sidebar-draft>
        <!-- 活动栏（窄竖条） -->
        <nav class="sb-rail" aria-label="活动栏">
            <button type="button" class="sb-rail__btn" title="文稿">
                <span class="i-lucide-file-text size-4" aria-hidden="true" />
            </button>
            <template v-if="props.mode === 'unified'">
                <button type="button" class="sb-rail__btn sb-rail__btn--active" title="故事" aria-current="page">
                    <span class="i-lucide-book-open size-4" aria-hidden="true" />
                </button>
            </template>
            <template v-else>
                <button type="button" class="sb-rail__btn" :class="{'sb-rail__btn--active': splitTab === 'canon'}" title="设定" @click="splitTab = 'canon'">
                    <span class="i-lucide-book size-4" aria-hidden="true" />
                </button>
                <button type="button" class="sb-rail__btn" :class="{'sb-rail__btn--active': splitTab === 'plot'}" title="剧情" @click="splitTab = 'plot'">
                    <span class="i-lucide-git-branch size-4" aria-hidden="true" />
                </button>
            </template>
        </nav>

        <!-- 侧栏内容 -->
        <aside class="sb-panel">
            <header class="sb-head">
                <h2 class="sb-head__title">
                    {{ props.mode === "unified" ? "故事" : splitTab === "plot" ? "剧情" : "设定" }}
                </h2>
                <div class="sb-head__actions">
                    <IconButton size="xs" aria-label="新建" title="新建条目或事件">
                        <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton size="xs" aria-label="全部收起" title="全部收起">
                        <span class="i-lucide-chevrons-down-up size-3.5" aria-hidden="true" />
                    </IconButton>
                </div>
            </header>

            <template v-if="props.mode === 'unified'">
                <div class="sb-section" aria-label="总览与编排">
                    <button
                        v-for="item in overviewItems"
                        :key="item.id"
                        type="button"
                        class="sb-row"
                        :class="{'sb-row--active': selected === item.id}"
                        @click="selected = item.id"
                    >
                        <span :class="[item.icon, 'sb-row__icon']" aria-hidden="true" />
                        <span class="sb-row__label">{{ item.label }}</span>
                        <span v-if="item.count" class="sb-row__count">{{ item.count }}</span>
                    </button>
                </div>

                <div class="sb-divider" role="separator" />

                <div class="sb-tree" role="tree" aria-label="故事档案">
                    <div v-for="group in treeGroups" :key="group.key" class="sb-group">
                        <button type="button" class="sb-group__head" :aria-expanded="expanded[group.key]" @click="toggle(group.key)">
                            <span class="sb-chevron" :class="expanded[group.key] ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                            <span class="sb-group__name">{{ group.key }}</span>
                            <span class="sb-row__count">{{ group.count }}</span>
                        </button>
                        <div v-if="expanded[group.key]" class="sb-group__list">
                            <button
                                v-for="name in group.items"
                                :key="name"
                                type="button"
                                class="sb-row sb-row--leaf"
                                :class="{'sb-row--active': selected === name}"
                                @click="selected = name"
                            >
                                <span class="sb-row__label">{{ name }}</span>
                            </button>
                        </div>
                    </div>
                </div>
            </template>

            <template v-else>
                <template v-if="splitTab === 'plot'">
                    <div class="sb-kicker">总览与编排</div>
                    <div class="sb-section">
                        <button
                            v-for="item in splitOverview"
                            :key="item.id"
                            type="button"
                            class="sb-row"
                            :class="{'sb-row--active': selected === item.id}"
                            @click="selected = item.id"
                        >
                            <span :class="[item.icon, 'sb-row__icon']" aria-hidden="true" />
                            <span class="sb-row__label">{{ item.label }}</span>
                        </button>
                    </div>
                    <div class="sb-divider" role="separator" />
                    <div class="sb-kicker">剧情线</div>
                    <div class="sb-section">
                        <button v-for="name in ['做个好哥哥', '兄妹的心结', '官方的腐败', '双王']" :key="name" type="button" class="sb-row sb-row--leaf" :class="{'sb-row--active': selected === name}" @click="selected = name">
                            <span class="sb-row__label">{{ name }}</span>
                        </button>
                    </div>
                </template>
                <template v-else>
                    <div class="sb-tree" role="tree" aria-label="设定档案">
                        <div v-for="group in canonOnlyGroups" :key="group.key" class="sb-group">
                            <button type="button" class="sb-group__head" :aria-expanded="expanded[group.key]" @click="toggle(group.key)">
                                <span class="sb-chevron" :class="expanded[group.key] ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                                <span class="sb-group__name">{{ group.key }}</span>
                                <span class="sb-row__count">{{ group.count }}</span>
                            </button>
                            <div v-if="expanded[group.key]" class="sb-group__list">
                                <button v-for="name in group.items" :key="name" type="button" class="sb-row sb-row--leaf" :class="{'sb-row--active': selected === name}" @click="selected = name">
                                    <span class="sb-row__label">{{ name }}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </template>
            </template>
        </aside>
    </div>
</template>

<style scoped>
.sb-shell {
    display: flex;
    width: 308px;
    height: 540px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    overflow: hidden;
    background: var(--bg-sidebar);
    color: var(--text-main);
    font-family: var(--font-ui);
    user-select: none;
}
.sb-rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    width: 44px;
    padding: var(--space-2) 0;
    border-right: var(--border-w) solid var(--divider);
    background: var(--bg-main);
}
.sb-rail__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
}
.sb-rail__btn:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.sb-rail__btn--active {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-main);
}
.sb-panel {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    padding: var(--space-2);
    overflow-y: auto;
}
.sb-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 var(--space-2) var(--space-2);
}
.sb-head__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}
.sb-head__actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
}
.sb-section {
    display: flex;
    flex-direction: column;
    gap: 1px;
}
.sb-divider {
    height: var(--border-w);
    margin: var(--space-2) var(--space-1);
    background: var(--divider);
}
.sb-kicker {
    padding: var(--space-1) var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.sb-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    height: 28px;
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
}
.sb-row:hover {
    background: var(--overlay-item-active);
}
.sb-row--active {
    background: var(--overlay-item-active);
    font-weight: 500;
}
.sb-row--leaf {
    padding-left: 26px;
}
.sb-row__icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
    color: var(--text-secondary);
}
.sb-row__label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.sb-row__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}
.sb-group {
    display: flex;
    flex-direction: column;
}
.sb-group__head {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    width: 100%;
    height: 28px;
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: 500;
    cursor: pointer;
}
.sb-group__head:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.sb-group__name {
    flex: 1;
    text-align: left;
}
.sb-chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}
.sb-group__list {
    display: flex;
    flex-direction: column;
    gap: 1px;
}
</style>
