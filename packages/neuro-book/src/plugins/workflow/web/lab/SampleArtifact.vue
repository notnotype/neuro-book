<script setup lang="ts">
/** 三次样本运行的产物：稿纸对照、冲突矩阵、两条 IF 线。产品里这一块归流程的主人；这里照评审定案画一份，好看整张视图的比例。 */
import {ref} from "vue";

import {ViewSwitch} from "@notnotype/nb-ui/components";

import type {WorkflowRunHandle} from "../../shared/contracts";

defineProps<{handle: WorkflowRunHandle}>();

const version = ref("v1");
const VERSIONS = [
    {value: "v0", label: "v0 初稿", iconClass: "i-lucide-file-text"},
    {value: "v1", label: "v1 精修", iconClass: "i-lucide-file-pen-line"},
    {value: "v2", label: "v2 备选", iconClass: "i-lucide-files"},
];
type Piece = readonly [mark: "" | "keep" | "del" | "add", text: string];
const PARAGRAPHS: readonly (readonly Piece[])[] = [
    [["keep", "雪是在二更前停的，檐冰化水滴在青石阶上，像谁隔着院墙叩门。"], ["", "星瑕停在"], ["del", "廊柱旁，她的心中涌起一阵莫名的寒意。"], ["add", "北廊风口，湿冷的松烟味顺着袖口钻进来，正好遮住怀里那枚新油纸。"]],
    [["", "远处的红灯笼被风拽偏半寸，"], ["del", "仿佛在诉说着某种不可言说的秘密。"], ["add", "檐下铁钩吱呀一声，压过了石阶尽头极轻的一步。"], ["keep", "她没有点灯，只把袖口那截冷掉的炭条按进掌心。"]],
];
const MATRIX = [
    ["离线补写冲突", "反方质疑 · 事实核验", "写入携带递增版本号，冲突时挂起人工合并", "按服务端到达时间戳覆盖，保留审计回滚记录"],
    ["下游 CLI 协议", "依赖影响代理", "保留旧参数解析 1 个发布周期并打印迁移告警", "本周期同步升级 CLI 参数，移除旧协议分支"],
] as const;
const BRANCHES = [
    {title: "IF 线 A · 北桥提前照面", odds: "64%", text: "糖画摊老周闻二更梆声提前让道，林澈按时抵达北桥石阶，在星瑕触及红灯穗前截住视线。", points: ["星瑕：密符未换出，被迫以买炭为由正面周旋", "林澈：首次确认星瑕与南巷密信存在直接关联", "世态推进：第 15 章提前触发双人审讯戏码"]},
    {title: "IF 线 B · 符纸易手暗渡", odds: "36%", text: "糖画推车卡住石阶 35 秒，星瑕顺利换出密符；但染坊学徒阿七提前落锁后窗，迫使其改走河埠。", points: ["星瑕：成功取得真符，但河埠雪地留下半枚湿鞋印", "林澈：扑空南巷，从老周口中问出炭铺去向", "世态推进：暗线张力延长至 Tick 3 码头追迹"]},
] as const;
</script>

<template>
    <div v-if="handle.run === 'run-writing'" class="sample">
        <header class="sample__head"><h4>稿纸局部修订对照</h4><ViewSwitch v-model="version" size="sm" :options="VERSIONS" aria-label="版本" /></header>
        <div class="sample__draft">
            <p v-for="(line, row) in PARAGRAPHS" :key="row">
                <template v-for="([mark, words], index) in line" :key="index">
                    <template v-if="mark === 'keep'"><span class="sample__keep">{{ words }}</span><small>护体句</small></template>
                    <del v-else-if="mark === 'del'">{{ words }}</del>
                    <ins v-else-if="mark === 'add'">{{ words }}</ins>
                    <template v-else>{{ words }}</template>
                </template>
            </p>
        </div>
    </div>
    <div v-else-if="handle.run === 'run-agents'" class="sample">
        <header class="sample__head"><h4>冲突矩阵与人工检查点</h4></header>
        <div class="sample__scroll">
            <table>
                <thead><tr><th>分歧议题</th><th>来源代理</th><th>方案 A（稳健兼容）</th><th>方案 B（直接收敛）</th></tr></thead>
                <tbody><tr v-for="row in MATRIX" :key="row[0]"><td v-for="cell in row" :key="cell">{{ cell }}</td></tr></tbody>
            </table>
        </div>
    </div>
    <div v-else class="sample">
        <header class="sample__head"><h4>IF 世界线分支对照</h4></header>
        <div class="sample__branches">
            <section v-for="branch in BRANCHES" :key="branch.title">
                <h5>{{ branch.title }}<span>置信 {{ branch.odds }}</span></h5>
                <p>{{ branch.text }}</p>
                <ul><li v-for="point in branch.points" :key="point">{{ point }}</li></ul>
            </section>
        </div>
    </div>
</template>

<style scoped>
.sample__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 28px;
    margin-bottom: var(--space-5);
}

.sample h4,
.sample h5 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.sample__draft {
    padding: var(--space-5) var(--space-6);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--bg-panel) 72%, var(--bg-subtle));
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.85;
}

.sample__draft p {
    margin: 0;
}

.sample__draft p + p {
    margin-top: var(--space-3);
}

.sample__draft :is(del, ins, .sample__keep) {
    padding-inline: 3px;
    border-radius: var(--radius-inline);
    box-decoration-break: clone;
}

.sample__draft del {
    background: var(--diff-del-bg);
    color: var(--status-danger);
    text-decoration: line-through;
}

.sample__draft ins {
    background: var(--diff-add-bg);
    color: var(--status-success);
    text-decoration: none;
}

.sample__keep {
    border-bottom: 1px solid color-mix(in srgb, var(--status-warning) 45%, transparent);
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
}

.sample__draft small {
    margin-inline: var(--space-2);
    color: var(--status-warning);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
}

.sample__scroll {
    overflow-x: auto;
}

.sample table {
    width: 100%;
    min-width: 560px;
    border-collapse: collapse;
    line-height: 1.5;
}

.sample :is(th, td) {
    padding: var(--space-4) var(--space-4);
    border-bottom: 1px solid color-mix(in srgb, var(--border-color) 70%, transparent);
    text-align: start;
    vertical-align: top;
}

.sample tr > :first-child {
    font-weight: var(--weight-strong);
    white-space: nowrap;
}

.sample th {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.sample tbody tr:last-child td {
    border-bottom: 0;
}

.sample__branches {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: var(--space-5) var(--space-7);
}

.sample h5 {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
}

.sample h5 span {
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
}

.sample__branches p {
    margin: var(--space-3) 0;
    line-height: 1.6;
}

.sample__branches ul {
    margin: 0;
    padding-inline-start: 1.1em;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.8;
    list-style: disc;
}
</style>
