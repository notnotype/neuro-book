<script setup lang="ts">
/**
 * w00039 t48 第 1 轮静态稿：总览表就地轻编辑（伏笔账本 + 谁知道什么矩阵 + 待定与约束极简清单）。
 * 所有就地编辑均采用就近锚定 Popover，不盲点切换、不撑开列表行高。
 */
import {ref} from "vue";

import {Badge, Button, ChoiceGroup, FilterBar, Input} from "@notnotype/nb-ui/components";

import {DECISIONS, LEDGER_ROWS, SECRET_MATRIX} from "./samples";

const props = withDefaults(defineProps<{
    table?: "ledger" | "secrets" | "decisions";
    /** 预设打开的就地编辑浮层（评审板静态演示用）。 */
    openTarget?: string;
}>(), {table: "ledger", openTarget: ""});

const ledgerSeg = ref("active");
const secretSeg = ref("all");
const activePop = ref(props.openTarget);
const nodeRole = ref("payoff");
const knowDegree = ref("misbelieves");

const ROLE_SHORT: Record<string, string> = {
    plant: "埋",
    echo: "应",
    mislead: "误",
    partial: "半",
    payoff: "收",
};

const IMP_LABEL: Record<string, string> = {main: "主线", side: "支线", minor: "次要"};
const DEGREE_LABEL: Record<string, string> = {knows: "知道", unaware: "不知道", misbelieves: "信错了", suspects: "怀疑", forgot: "忘了"};
const PEOPLE = ["彗", "星瑕", "星瑾"] as const;
</script>

<template>
    <div class="tb-root" data-t48-tables-draft>
        <!-- 伏笔账本（统一口径 + 等高 + 行尾 + 节点就地编辑） -->
        <template v-if="props.table === 'ledger'">
            <header class="tb-head">
                <h1 class="tb-title">伏笔账本</h1>
                <Button size="sm" variant="primary">+ 新建伏笔</Button>
            </header>
            <div class="tb-body">
                <div class="tb-filters">
                    <div class="min-w-0 flex-1">
                        <FilterBar
                            size="sm"
                            aria-label="伏笔状态"
                            :model-value="ledgerSeg"
                            :options="[
                                {value: 'active', label: '进行中', count: 4, iconClass: 'i-lucide-flame'},
                                {value: 'attention', label: '需关注', count: 2, iconClass: 'i-lucide-alert-circle'},
                                {value: 'dropped', label: '已放弃', count: 1, iconClass: 'i-lucide-archive'},
                                {value: 'all', label: '全部', count: 6, iconClass: 'i-lucide-layers'},
                            ]"
                            @update:model-value="(v) => (ledgerSeg = String(v))"
                        />
                    </div>
                </div>
                <div class="tb-ledger">
                    <div class="tb-ledger__head">
                        <span>伏笔</span>
                        <span>到哪一步</span>
                        <span>上次提到</span>
                        <span>接下来</span>
                        <span>关联与节点</span>
                    </div>
                    <div v-for="row in LEDGER_ROWS" :key="row.id" class="tb-ledger__row">
                        <div class="tb-name-cell">
                            <button type="button" class="tb-link">{{ row.name }}</button>
                            <span class="tb-muted">{{ IMP_LABEL[row.importance] }}</span>
                        </div>
                        <span class="tb-cell">{{ row.stage }}</span>
                        <div class="tb-cell">
                            <span>{{ row.last }}</span>
                            <span v-if="row.silent" class="tb-warn ml-1.5">{{ row.silent }}</span>
                        </div>
                        <span class="tb-cell" :class="{'tb-warn': row.nextWarning}">{{ row.next }}</span>
                        <div class="tb-nodes-cell">
                            <span
                                v-for="(node, idx) in row.nodes"
                                :key="idx"
                                class="tb-node"
                                :class="node.written ? 'tb-node--written' : 'tb-node--planned'"
                                :title="node.summary"
                            >
                                {{ ROLE_SHORT[node.role] }}{{ node.chapter ?? "未" }}
                            </span>
                            <div class="tb-pop-anchor">
                                <button type="button" class="tb-add-node" @click="activePop = activePop === row.id ? '' : row.id">+ 节点</button>
                                <div v-if="activePop === row.id" class="tb-popover nb-ui-popover-surface">
                                    <div class="tb-pop-title">安排节点 · {{ row.name }}</div>
                                    <div class="tb-pop-meta">
                                        <span>关联：{{ row.linkedRefs.join("、") }}</span>
                                        <span v-if="row.monitoredObjects.length"> · 敏感物件：{{ row.monitoredObjects.join("、") }}</span>
                                    </div>
                                    <ChoiceGroup
                                        size="sm"
                                        aria-label="节点角色"
                                        :model-value="nodeRole"
                                        :options="[{value: 'plant', label: '埋'}, {value: 'echo', label: '呼应'}, {value: 'mislead', label: '误导'}, {value: 'payoff', label: '收'}]"
                                        @update:model-value="(v) => (nodeRole = String(v))"
                                    />
                                    <div class="tb-pop-grid">
                                        <Input size="sm" model-value="第 4 章（或留空入未排章）" />
                                        <Input size="sm" :model-value="row.id === 'f1' ? '星瑾悄悄拿卡替同学垫付医药费' : '星瑾再次看到煎蛋，想起母亲临走前的早上'" />
                                    </div>
                                    <div class="tb-pop-foot">
                                        <Button size="sm" variant="ghost" @click="activePop = ''">取消</Button>
                                        <Button size="sm" variant="primary" @click="activePop = ''">加入计划</Button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </template>

        <!-- 谁知道什么（点单元格浮出就地编辑 Popover） -->
        <template v-else-if="props.table === 'secrets'">
            <header class="tb-head">
                <h1 class="tb-title">谁知道什么</h1>
                <Button size="sm" variant="primary">+ 新建秘密</Button>
            </header>
            <div class="tb-body">
                <div class="tb-filters">
                    <div class="min-w-0 flex-1">
                        <FilterBar
                            size="sm"
                            aria-label="秘密筛选"
                            :model-value="secretSeg"
                            :options="[
                                {value: 'all', label: '全部', count: 4, iconClass: 'i-lucide-layers'},
                                {value: 'readerOnly', label: '只有读者知道', count: 0, iconClass: 'i-lucide-eye'},
                                {value: 'readerUnaware', label: '读者还不知道', count: 2, iconClass: 'i-lucide-eye-off'},
                                {value: 'unplanned', label: '没排怎么揭', count: 1, iconClass: 'i-lucide-help-circle'},
                            ]"
                            @update:model-value="(v) => (secretSeg = String(v))"
                        />
                    </div>
                    <Button size="sm" variant="ghost">选要看的人 (3/5)</Button>
                </div>
                <div class="tb-matrix">
                    <div class="tb-matrix__head">
                        <span>秘密</span>
                        <span v-for="p in PEOPLE" :key="p" class="tb-link">{{ p }}</span>
                        <span>读者</span>
                        <span>打算怎么揭</span>
                    </div>
                    <div v-for="row in SECRET_MATRIX" :key="row.id" class="tb-matrix__row">
                        <div class="tb-secret-name">
                            <button type="button" class="tb-link">{{ row.name }}</button>
                            <Badge size="sm" variant="soft" :tone="row.secrecy === 'topSecret' ? 'warning' : 'neutral'">{{ row.secrecy === "topSecret" ? "绝密" : "保密" }}</Badge>
                        </div>
                        <div v-for="p in PEOPLE" :key="p" class="tb-matrix__cell">
                            <button
                                type="button"
                                class="tb-cell-btn"
                                :data-degree="row.cells[p]?.degree"
                                @click="activePop = activePop === `${row.id}:${p}` ? '' : `${row.id}:${p}`"
                            >
                                <span>{{ DEGREE_LABEL[row.cells[p]?.degree ?? "unaware"] }}</span>
                                <span v-if="row.cells[p]?.detail" class="tb-cell-sub">{{ row.cells[p]?.detail }}</span>
                            </button>
                            <div v-if="activePop === `${row.id}:${p}`" class="tb-popover tb-popover--left nb-ui-popover-surface">
                                <div class="tb-pop-title">{{ p }} × {{ row.name }}</div>
                                <ChoiceGroup
                                    size="sm"
                                    aria-label="知情程度"
                                    :model-value="knowDegree"
                                    :options="[{value: 'knows', label: '知道'}, {value: 'unaware', label: '不知道'}, {value: 'misbelieves', label: '信错了'}, {value: 'suspects', label: '怀疑'}]"
                                    @update:model-value="(v) => (knowDegree = String(v))"
                                />
                                <Input size="sm" :model-value="row.cells[p]?.detail ?? '哥哥只是普通上班族，从没提过过去'" />
                                <div class="tb-pop-foot">
                                    <span class="tb-muted">时机：最初</span>
                                    <Button size="sm" variant="primary" @click="activePop = ''">保存</Button>
                                </div>
                            </div>
                        </div>
                        <span class="tb-cell tb-muted">{{ row.reader }}</span>
                        <span class="tb-cell" :class="{'tb-warn': row.planWarning}">{{ row.plan }}</span>
                    </div>
                </div>
            </div>
        </template>

        <!-- 待定与约束（极简两段式清单） -->
        <template v-else>
            <header class="tb-head">
                <h1 class="tb-title">待定与约束</h1>
                <div class="tb-head__actions">
                    <Button size="sm" variant="ghost">+ 记约束</Button>
                    <Button size="sm" variant="primary">+ 记待定问题</Button>
                </div>
            </header>
            <div class="tb-body tb-body--narrow">
                <section class="tb-dec-sec">
                    <h2 class="tb-sec-title">待定问题 <span class="tb-num">3</span></h2>
                    <ul class="tb-dec-list">
                        <li v-for="item in DECISIONS.filter((d) => d.kind === 'open')" :key="item.id" class="tb-dec-row">
                            <div class="tb-dec-main">
                                <span class="tb-dec-title">{{ item.title }}</span>
                                <span class="tb-dec-meta">{{ item.linked }} · {{ item.note }}</span>
                            </div>
                            <span class="tb-dec-due tb-num" :class="{'tb-warn': item.overdue}">{{ item.due }}</span>
                            <Button size="sm" variant="ghost">定下来</Button>
                        </li>
                    </ul>
                </section>
                <section class="tb-dec-sec">
                    <h2 class="tb-sec-title">已定约束 <span class="tb-num">2</span></h2>
                    <ul class="tb-dec-list">
                        <li v-for="item in DECISIONS.filter((d) => d.kind === 'constraint')" :key="item.id" class="tb-dec-row">
                            <div class="tb-dec-main">
                                <span class="tb-dec-title">{{ item.title }}</span>
                                <span class="tb-dec-meta">{{ item.linked }} · {{ item.note }}</span>
                            </div>
                            <span class="tb-dec-due">已定</span>
                            <Button size="sm" variant="ghost">改</Button>
                        </li>
                    </ul>
                </section>
            </div>
        </template>
    </div>
</template>

<style scoped>
.tb-root {
    width: 100%;
    min-height: 460px;
    background: var(--bg-panel);
    color: var(--text-main);
    font-family: var(--font-ui);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
}
.tb-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-4) var(--space-6);
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--panel-surface);
}
.tb-head__actions {
    display: flex;
    gap: var(--space-2);
}
.tb-title {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: 600;
}
.tb-body {
    max-width: 1080px;
    margin: 0 auto;
    padding: var(--space-5) var(--space-6) var(--space-7);
}
.tb-body--narrow {
    max-width: 820px;
}
.tb-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
}
.tb-ledger,
.tb-matrix {
    border-top: var(--border-w) solid var(--divider);
}
.tb-ledger__head,
.tb-ledger__row {
    display: grid;
    grid-template-columns: minmax(140px, 1.3fr) minmax(72px, 0.7fr) minmax(96px, 0.9fr) minmax(108px, 1fr) minmax(180px, 1.5fr);
    align-items: center;
    gap: var(--space-3);
    min-height: 44px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.tb-ledger__head,
.tb-matrix__head {
    min-height: 32px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.tb-matrix__head,
.tb-matrix__row {
    display: grid;
    grid-template-columns: minmax(156px, 1.4fr) 64px 64px minmax(112px, 1.1fr) minmax(116px, 1fr) minmax(136px, 1.3fr);
    align-items: center;
    gap: var(--space-3);
    min-height: 48px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.tb-name-cell,
.tb-secret-name {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}
.tb-link {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--accent-main);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.tb-link:hover {
    text-decoration: underline;
}
.tb-cell {
    font-size: var(--text-sm);
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.tb-muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.tb-warn {
    color: var(--status-warning);
}
.tb-nodes-cell {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.tb-node {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 34px;
    height: 24px;
    padding: 0 6px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}
.tb-node--written {
    background: var(--text-main);
    color: var(--bg-panel);
}
.tb-node--planned {
    border: var(--border-w) dashed var(--accent-main);
    color: var(--accent-main);
}
.tb-pop-anchor,
.tb-matrix__cell {
    position: relative;
}
.tb-add-node {
    border: 0;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}
.tb-add-node:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.tb-cell-btn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    border: 0;
    padding: 4px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
}
.tb-cell-btn:hover {
    background: var(--overlay-item-active);
}
.tb-cell-btn[data-degree="unaware"] {
    color: var(--text-muted);
}
.tb-cell-btn[data-degree="misbelieves"] {
    color: var(--status-warning);
}
.tb-cell-sub {
    max-width: 100%;
    font-size: var(--text-xs);
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.tb-popover {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 30;
    width: 300px;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.tb-popover--left {
    right: auto;
    left: -60px;
}
.tb-pop-title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
}
.tb-pop-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.tb-pop-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.tb-pop-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: var(--space-1);
}
.tb-dec-sec + .tb-dec-sec {
    margin-top: var(--space-6);
}
.tb-sec-title {
    margin: 0 0 var(--space-2);
    font-size: var(--text-sm);
    font-weight: 600;
}
.tb-dec-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: var(--border-w) solid var(--divider);
}
.tb-dec-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 92px auto;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.tb-dec-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}
.tb-dec-title {
    font-size: var(--text-sm);
    color: var(--text-main);
}
.tb-dec-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.tb-dec-due {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    text-align: right;
}
.tb-num {
    font-variant-numeric: tabular-nums;
}
</style>
