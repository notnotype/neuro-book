<script setup lang="ts">
/**
 * w00039 t48 第 1 轮静态稿：人物页剧情块收拢（关系合并态度、知道什么去重复+就地轻编辑、经历合并情节+补前史、目标位置 A/B 对比）。
 */
import {computed, ref} from "vue";

import {Badge, Button, ChoiceGroup, FilterBar, Input} from "@notnotype/nb-ui/components";

import EntryPage from "nbook/plugins/canon/web/components/entry-page/EntryPage.vue";
import CharacterCard from "nbook/plugins/canon/web/components/groups/CharacterCard.vue";
import {CONDITION, FACTS} from "./person";

import {BEATS, XINGXIA_GOALS, XINGXIA_KNOWING, XINGXIA_RELATIONS} from "./samples";
import type {KnowingSample} from "./samples";

const props = withDefaults(defineProps<{
    initialTab?: "person" | "relations" | "knowing" | "goals" | "timeline";
    /** A: 目标收进人物首页中段（少一个分页）；B: 目标独立为一个分页。 */
    goalsPlace?: "inline" | "tab";
    /** 默认展开哪一条知情的就地编辑浮层（评审板静态演示用）。 */
    openKnowingId?: string;
}>(), {initialTab: "relations", goalsPlace: "inline", openKnowingId: ""});

const tab = ref<string>(props.initialTab);
const timelineFilter = ref<"all" | "backstory" | "written" | "planned">("all");
const editingKnow = ref<string>(props.openKnowingId);
const knowingList = ref<KnowingSample[]>([...XINGXIA_KNOWING]);

const tabs = computed(() => {
    const base: {value: string; label: string; iconClass: string; segment: "own" | "view"; removable?: boolean; count?: number}[] = [
        {value: "person", label: "人物", iconClass: "i-lucide-user-round", segment: "own", removable: true},
        {value: "relations", label: "关系", iconClass: "i-lucide-users", segment: "own", removable: true},
    ];
    if (props.goalsPlace === "tab") {
        base.push({value: "goals", label: "目标", iconClass: "i-lucide-target", segment: "own" as const, removable: true});
    }
    base.push(
        {value: "knowing", label: "知道什么", iconClass: "i-lucide-key-round", segment: "own" as const, removable: true},
        {value: "timeline", label: "经历", iconClass: "i-lucide-footprints", segment: "view" as const, count: 9},
    );
    return base;
});

const chapters = [
    {chapter: "1", index: 1, title: "好哥哥真难当", start: "1:start", end: "1:end"},
    {chapter: "2", index: 2, title: "用钱说话", start: "2:start", end: "2:end"},
    {chapter: "3", index: 3, title: "旧址的回声", start: "3:start", end: "3:end"},
];

const DEGREE_LABELS: Record<KnowingSample["degree"], string> = {
    knows: "知道",
    unaware: "不知道",
    misbelieves: "信错了",
    suspects: "怀疑",
    forgot: "忘了",
};

const GOAL_STATUS: Record<string, {label: string; tone: "accent" | "warning" | "success"}> = {
    active: {label: "进行中", tone: "accent"},
    blocked: {label: "受阻", tone: "warning"},
    achieved: {label: "已达成", tone: "success"},
};

const xingxiaBeats = computed(() => {
    const mine = BEATS.filter((b) => b.actors.includes("星瑕"));
    if (timelineFilter.value === "backstory") return mine.filter((b) => b.at === "backstory");
    if (timelineFilter.value === "written") return mine.filter((b) => b.at === "chapter" && b.status === "written");
    if (timelineFilter.value === "planned") return mine.filter((b) => b.status === "planned");
    return mine;
});

const setDegree = (id: string, degree: KnowingSample["degree"]): void => {
    knowingList.value = knowingList.value.map((k) => (k.id === id ? {...k, degree, when: degree === "unaware" ? "—" : k.when === "—" ? "最初" : k.when} : k));
};
</script>

<template>
    <EntryPage
        status="normal"
        name="星瑕"
        summary="前蓝星最强的魔法少女，隐退后以哥哥的样子把妹妹接回家住"
        :chapters="chapters"
        :tabs="tabs"
        :tab="tab"
        kind="人物"
        appears="一开始就在"
        position="3:end"
        :editable="true"
        data-t48-character-draft
        @update:tab="(v) => (tab = v)"
    >
        <!-- 人物首页（演示目标嵌进人物页中段 vs 独立分页） -->
        <div v-if="tab === 'person'" class="cp-stack">
            <CharacterCard :facts="FACTS" :condition="CONDITION" />

            <section v-if="props.goalsPlace === 'inline'" class="cp-section">
                <div class="cp-sec-head">
                    <h3 class="cp-sec-title">目标</h3>
                    <Button size="sm" variant="ghost">+ 添加目标</Button>
                </div>
                <ul class="cp-goal-list">
                    <li v-for="goal in XINGXIA_GOALS" :key="goal.id" class="cp-goal-row">
                        <div class="cp-goal-top">
                            <span class="cp-goal-title">{{ goal.title }}</span>
                            <div class="cp-goal-badges">
                                <Badge size="sm" variant="soft" :tone="GOAL_STATUS[goal.status]!.tone">{{ GOAL_STATUS[goal.status]!.label }}</Badge>
                                <span class="cp-meta">{{ goal.weight === "major" ? "主要" : "次要" }} · {{ goal.layer === "want" ? "表层欲求" : "深层需要" }}</span>
                            </div>
                        </div>
                        <p class="cp-goal-why">{{ goal.why }}</p>
                        <div v-if="goal.conflict || goal.hiddenSecret" class="cp-goal-links">
                            <span v-if="goal.conflict" class="cp-conflict">冲突：{{ goal.conflict }}</span>
                            <span v-if="goal.hiddenSecret" class="cp-secret-link">隐秘绑定：{{ goal.hiddenSecret }}</span>
                        </div>
                    </li>
                </ul>
            </section>

            <section class="cp-section">
                <div class="cp-sec-head">
                    <h3 class="cp-sec-title">特征与挂钩</h3>
                    <Button size="sm" variant="ghost">+ 挂构思伏笔</Button>
                </div>
                <div class="cp-trait-row">
                    <span class="cp-trait-label">发色</span>
                    <span class="cp-trait-val">淡金色长发，出门拢进帽子伪装</span>
                    <button type="button" class="cp-link-chip">已关联伏笔：淡金色的头发</button>
                </div>
                <div class="cp-trait-row">
                    <span class="cp-trait-label">左颊泪痣</span>
                    <span class="cp-trait-val">淡褐色小痣，旧伤留下的痕迹</span>
                    <button type="button" class="cp-subtle-action">关联伏笔 / 补前史</button>
                </div>
            </section>
        </div>

        <!-- 合并后的「关系」（原关系 + 原态度，严格共轨对齐 + 关系图入口位） -->
        <div v-else-if="tab === 'relations'" class="cp-stack">
            <div class="cp-bar">
                <span class="cp-bar__summary">共 {{ XINGXIA_RELATIONS.length }} 条关系</span>
                <div class="cp-bar__actions">
                    <Button size="sm" variant="ghost" disabled title="后续关系网络图视图位">
                        <span class="i-lucide-network mr-1 size-3.5" aria-hidden="true" />
                        关系图
                    </Button>
                    <Button size="sm" variant="secondary">+ 添加关系</Button>
                </div>
            </div>
            <div class="cp-rel-table">
                <div class="cp-rel-head">
                    <span>对象</span>
                    <span>关系</span>
                    <span>态度与称呼</span>
                    <span>起因 / 备注</span>
                </div>
                <div v-for="rel in XINGXIA_RELATIONS" :key="rel.id" class="cp-rel-row">
                    <button type="button" class="cp-entry-link">{{ rel.target }}</button>
                    <span class="cp-rel-kind">{{ rel.relation }}</span>
                    <div class="cp-rel-att">
                        <span class="cp-rel-att__main">{{ rel.attitude }}</span>
                        <span v-if="rel.address" class="cp-rel-att__addr">称「{{ rel.address }}」</span>
                    </div>
                    <div class="cp-rel-note">
                        <span v-if="rel.cause" class="cp-cause-tag">因：{{ rel.cause }}</span>
                        <span class="cp-rel-note__text">{{ rel.note }}</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- 独立的「目标」分页（候选 B） -->
        <div v-else-if="tab === 'goals'" class="cp-stack">
            <div class="cp-bar">
                <span class="cp-bar__summary">共 {{ XINGXIA_GOALS.length }} 条目标</span>
                <Button size="sm" variant="secondary">+ 添加目标</Button>
            </div>
            <ul class="cp-goal-list">
                <li v-for="goal in XINGXIA_GOALS" :key="goal.id" class="cp-goal-row">
                    <div class="cp-goal-top">
                        <span class="cp-goal-title">{{ goal.title }}</span>
                        <div class="cp-goal-badges">
                            <Badge size="sm" variant="soft" :tone="GOAL_STATUS[goal.status]!.tone">{{ GOAL_STATUS[goal.status]!.label }}</Badge>
                            <span class="cp-meta">{{ goal.weight === "major" ? "主要" : "次要" }} · {{ goal.layer === "want" ? "表层欲求" : "深层需要" }}</span>
                        </div>
                    </div>
                    <p class="cp-goal-why">{{ goal.why }}</p>
                    <div v-if="goal.conflict || goal.hiddenSecret" class="cp-goal-links">
                        <span v-if="goal.conflict" class="cp-conflict">冲突：{{ goal.conflict }}</span>
                        <span v-if="goal.hiddenSecret" class="cp-secret-link">隐秘绑定：{{ goal.hiddenSecret }}</span>
                    </div>
                </li>
            </ul>
        </div>

        <!-- 清理后的「知道什么」（删掉下方重复裸字段表，点状态弹出就地编辑浮层） -->
        <div v-else-if="tab === 'knowing'" class="cp-stack">
            <div class="cp-bar">
                <span class="cp-bar__summary">共 {{ knowingList.length }} 项秘密</span>
                <Button size="sm" variant="ghost">+ 新建秘密</Button>
            </div>
            <ul class="cp-know-list">
                <li v-for="item in knowingList" :key="item.id" class="cp-know-row">
                    <div class="cp-know-degree-wrap">
                        <button
                            type="button"
                            class="cp-degree-btn"
                            :data-degree="item.degree"
                            @click="editingKnow = editingKnow === item.id ? '' : item.id"
                        >
                            {{ DEGREE_LABELS[item.degree] }}
                        </button>
                        <div v-if="editingKnow === item.id" class="cp-popover nb-ui-popover-surface">
                            <div class="cp-pop-title">修改知情 · {{ item.secret }}</div>
                            <ChoiceGroup
                                size="sm"
                                aria-label="知情程度"
                                :model-value="item.degree"
                                :options="[{value: 'knows', label: '知道'}, {value: 'unaware', label: '不知道'}, {value: 'misbelieves', label: '信错了'}, {value: 'suspects', label: '怀疑'}]"
                                @update:model-value="(v) => setDegree(item.id, v as KnowingSample['degree'])"
                            />
                            <div class="cp-pop-field">
                                <span class="cp-pop-label">何时生效</span>
                                <ChoiceGroup size="sm" :model-value="item.when === '前史' ? 'backstory' : 'initial'" :options="[{value: 'initial', label: '最初'}, {value: 'backstory', label: '前史'}, {value: 'ch', label: '第 3 章'}]" aria-label="生效时机" />
                            </div>
                            <div v-if="item.degree === 'misbelieves'" class="cp-pop-field">
                                <span class="cp-pop-label">她以为的</span>
                                <Input size="sm" model-value="父母当年在意外中失踪了" />
                            </div>
                            <div class="cp-pop-foot">
                                <Button size="sm" variant="ghost" @click="editingKnow = ''">关闭</Button>
                                <Button size="sm" variant="primary" @click="editingKnow = ''">保存</Button>
                            </div>
                        </div>
                    </div>
                    <button type="button" class="cp-entry-link">{{ item.secret }}</button>
                    <span class="cp-know-how">{{ item.how ?? "" }}</span>
                    <span class="cp-know-when">{{ item.when }}</span>
                </li>
            </ul>
        </div>

        <!-- 合并后的「经历」（合入原情节 + 前史/正文/计划筛选 + 一键补前史） -->
        <div v-else class="cp-stack">
            <div class="cp-bar">
                <div class="min-w-0 flex-1">
                    <FilterBar
                        size="sm"
                        aria-label="筛选经历"
                        :model-value="timelineFilter"
                        :options="[
                            {value: 'all', label: '全部', iconClass: 'i-lucide-layers'},
                            {value: 'backstory', label: '前史', iconClass: 'i-lucide-history'},
                            {value: 'written', label: '已写', iconClass: 'i-lucide-check-circle-2'},
                            {value: 'planned', label: '计划', iconClass: 'i-lucide-calendar-clock'},
                        ]"
                        @update:model-value="(v) => (timelineFilter = v as 'all' | 'backstory' | 'written' | 'planned')"
                    />
                </div>
                <div class="cp-bar__actions">
                    <Button size="sm" variant="secondary">+ 补前史</Button>
                    <Button size="sm" variant="ghost">+ 记事件</Button>
                </div>
            </div>
            <ol class="cp-timeline">
                <li v-for="beat in xingxiaBeats" :key="beat.id" class="cp-tl-row">
                    <span class="cp-tl-where">{{ beat.at === "backstory" ? "前史" : `第 ${beat.chapter} 章` }}</span>
                    <span class="cp-tl-dot" :data-status="beat.status" />
                    <div class="cp-tl-main">
                        <span class="cp-tl-summary">{{ beat.summary }}</span>
                        <span v-if="beat.tags?.length" class="cp-tl-tags">{{ beat.tags.join(" · ") }}</span>
                    </div>
                    <span class="cp-tl-line">{{ beat.lines[0] }}</span>
                </li>
            </ol>
        </div>
    </EntryPage>
</template>

<style scoped>
.cp-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    font-family: var(--font-ui);
}
.cp-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-2);
    border-top: var(--border-w) solid var(--divider);
}
.cp-sec-head,
.cp-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
}
.cp-sec-title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}
.cp-bar__summary {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.cp-bar__actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}
.cp-goal-list,
.cp-know-list,
.cp-timeline {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: var(--border-w) solid var(--divider);
}
.cp-goal-row {
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.cp-goal-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
}
.cp-goal-title {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
}
.cp-goal-badges {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}
.cp-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.cp-goal-why {
    margin: var(--space-1) 0 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}
.cp-goal-links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-1);
    font-size: var(--text-xs);
}
.cp-conflict {
    color: var(--status-warning);
}
.cp-secret-link {
    color: var(--status-info);
}
.cp-trait-row {
    display: grid;
    grid-template-columns: 80px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    min-height: 36px;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.cp-trait-label {
    color: var(--text-muted);
}
.cp-trait-val {
    color: var(--text-main);
}
.cp-link-chip {
    border: 0;
    padding: 2px 8px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    color: var(--accent-main);
    font-size: var(--text-xs);
    cursor: pointer;
}
.cp-subtle-action {
    border: 0;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}
.cp-subtle-action:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.cp-rel-table {
    border-top: var(--border-w) solid var(--divider);
}
.cp-rel-head,
.cp-rel-row {
    display: grid;
    grid-template-columns: 152px 88px 168px minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.cp-rel-head {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.cp-entry-link {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--accent-main);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
}
.cp-entry-link:hover {
    text-decoration: underline;
}
.cp-rel-kind {
    color: var(--text-secondary);
}
.cp-rel-att {
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.cp-rel-att__main {
    color: var(--text-main);
}
.cp-rel-att__addr {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.cp-rel-note {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}
.cp-cause-tag {
    font-size: var(--text-xs);
    color: var(--status-info);
}
.cp-rel-note__text {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.cp-know-row {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr) 120px 56px;
    align-items: center;
    gap: var(--space-3);
    min-height: 40px;
    padding: var(--space-1) 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.cp-know-degree-wrap {
    position: relative;
}
.cp-degree-btn {
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    padding: 2px 8px;
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: var(--text-xs);
    cursor: pointer;
}
.cp-degree-btn[data-degree="unaware"] {
    color: var(--text-muted);
}
.cp-degree-btn[data-degree="misbelieves"] {
    color: var(--status-warning);
}
.cp-popover {
    position: absolute;
    left: 0;
    top: calc(100% + 6px);
    z-index: 30;
    width: 288px;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}
.cp-pop-title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
}
.cp-pop-pills {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-1);
}
.cp-pop-opt {
    height: 26px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    cursor: pointer;
}
.cp-pop-opt--active {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
    color: var(--accent-main);
    font-weight: 500;
}
.cp-pop-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}
.cp-pop-label {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.cp-pop-foot {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
}
.cp-know-how,
.cp-know-when {
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-align: right;
}
.cp-tl-row {
    display: grid;
    grid-template-columns: 60px 10px minmax(0, 1fr) 96px;
    align-items: center;
    gap: var(--space-3);
    min-height: 40px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.cp-tl-where {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}
.cp-tl-dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-pill);
    background: var(--text-main);
}
.cp-tl-dot[data-status="planned"] {
    background: transparent;
    border: 1.5px dashed var(--text-secondary);
}
.cp-tl-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}
.cp-tl-summary {
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.cp-tl-tags {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.cp-tl-line {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    text-align: right;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
