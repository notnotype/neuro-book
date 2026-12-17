<script setup lang="ts">
/**
 * w00053 t04 第 3 轮静态稿：官方站后台的结果页（同名 .md），给已发布与已关闭的问卷。
 * 注意力排序（Task 决定 8）：先份数与每题汇总，逐份答卷默认收起。一栏从上往下：页头、概览、每题一张汇总卡、逐份答卷。
 * 汇总条一律同一种颜色（看板里分布条的那种），不给选项分配不同颜色；数字都是等宽数字。
 */
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref, useTemplateRef} from "vue";

import SiteAdminFrameDraft from "./SiteAdminFrameDraft.vue";
import {RESPONSES, RESULTS, SURVEY, type SampleQuestion} from "./samples";

const props = withDefaults(defineProps<{
    /** 问卷状态：已发布可以改截止与上限、关闭；已关闭只能删除。 */
    state?: "published" | "closed";
    /** 逐份答卷：收起、展开、已按保留天数删除。 */
    responses?: "collapsed" | "open" | "purged";
}>(), {state: "published", responses: "collapsed"});

const open = ref(props.responses === "open");
const responsesCard = useTemplateRef<HTMLElement>("responsesCard");
// 展开的场景一打开就滚到逐份答卷，截图看得到它展开后的样子。
onMounted(() => {
    if (props.responses !== "collapsed") responsesCard.value?.scrollIntoView({block: "start"});
});
const page = ref(1);
const total = RESULTS.responses;
const fmt = (value: number) => value.toLocaleString("en-US");
const pct = (part: number, whole: number) => whole === 0 ? "0%" : `${(part / whole * 100).toFixed(1)}%`;

type Row = {label: string; count: number; end?: string};
/** 一道题的汇总行：单选、多选按选项顺序；评分从 5 到 1，两端带说明词。分母是答了这道题的份数。 */
function rows(question: SampleQuestion): {answered: number; rows: Row[]} {
    const counts = RESULTS.counts[question.id];
    if (typeof counts === "number" || counts === undefined) return {answered: typeof counts === "number" ? counts : 0, rows: []};
    if (question.kind === "rating") {
        const answered = Object.values(counts).reduce((sum, count) => sum + count, 0);
        return {answered, rows: [5, 4, 3, 2, 1].map((score) => ({
            label: String(score),
            count: counts[score] ?? 0,
            end: score === 5 ? question.highLabel : score === 1 ? question.lowLabel : undefined,
        }))};
    }
    const opts = question.kind === "single" || question.kind === "multi" ? question.options : [];
    const list = opts.map((option) => ({label: option.label, count: counts[option.id] ?? 0}));
    // 单选的份数是各项之和；多选一份可以选几项，份数另算（样本里取一个比最大项大的数）。
    const answered = question.kind === "single" ? list.reduce((sum, row) => sum + row.count, 0) : 398;
    return {answered, rows: list};
}

function average(question: SampleQuestion): string {
    const counts = RESULTS.counts[question.id];
    if (question.kind !== "rating" || typeof counts !== "object") return "";
    const n = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const sum = Object.entries(counts).reduce((acc, [score, count]) => acc + Number(score) * count, 0);
    return n === 0 ? "" : (sum / n).toFixed(1);
}

const KIND = {single: "单选", multi: "多选", rating: "评分", text: "文字"} as const;

function answerText(question: SampleQuestion, answer: string | string[] | number | undefined): string {
    if (answer === undefined) return "没答";
    if (question.kind === "single") return question.options.find((option) => option.id === answer)?.label ?? String(answer);
    if (question.kind === "multi") return (answer as string[]).map((id) => question.options.find((option) => option.id === id)?.label ?? id).join("、");
    if (question.kind === "rating") return `${answer} / 5`;
    return String(answer);
}

const meta = computed(() => props.state === "published"
    ? {label: "截止", value: "2026-12-31 23:59", sub: "还剩 31 天"}
    : {label: "结束", value: "2026-12-10 23:59", sub: "到了截止时刻"});
</script>

<template>
    <SiteAdminFrameDraft>
        <div class="site-results-draft" data-site-survey-results :data-state="state">
            <header class="site-results-draft__head">
                <a href="#" class="site-results-draft__back" @click.prevent><span class="i-lucide-chevron-left" aria-hidden="true" />问卷</a>
                <h1>{{ SURVEY.title }}</h1>
                <span class="site-results-draft__state" :data-state="state"><span aria-hidden="true" />{{ state === 'published' ? '已发布' : '已关闭' }}</span>
                <span class="site-results-draft__actions">
                    <template v-if="state === 'published'">
                        <Button variant="secondary" size="sm">改截止与上限</Button>
                        <Button variant="secondary" size="sm">关闭问卷</Button>
                    </template>
                    <IconButton icon-class="i-lucide-ellipsis" aria-label="更多" title="更多" />
                </span>
            </header>

            <div class="site-results-draft__scroll">
                <div class="site-results-draft__column">
                    <!-- 概览：同看板顶上那张卡，细竖线分格；只放接口真有的三样。 -->
                    <section class="site-results-draft__card site-results-draft__overview">
                        <div class="site-results-draft__cell is-wide">
                            <span class="site-results-draft__label">答卷</span>
                            <span class="site-results-draft__big"><b>{{ fmt(total) }}</b><i>/ {{ fmt(RESULTS.max) }}</i></span>
                            <span class="site-results-draft__meter"><span :style="{width: `${total / RESULTS.max * 100}%`}" /></span>
                        </div>
                        <div class="site-results-draft__cell">
                            <span class="site-results-draft__label">{{ meta.label }}</span>
                            <span class="site-results-draft__mid">{{ meta.value }}</span>
                            <span class="site-results-draft__sub">{{ meta.sub }}</span>
                        </div>
                        <div class="site-results-draft__cell">
                            <span class="site-results-draft__label">逐份答卷</span>
                            <span class="site-results-draft__mid">{{ responses === 'purged' ? '已删除' : state === 'published' ? '结束后留 180 天' : '2027-06-08 删除' }}</span>
                            <span class="site-results-draft__sub">汇总一直留着</span>
                        </div>
                    </section>

                    <section v-for="(question, index) in SURVEY.questions" :key="question.id" class="site-results-draft__card site-results-draft__q" :data-kind="question.kind">
                        <header class="site-results-draft__qhead">
                            <span class="site-results-draft__index">{{ index + 1 }}</span>
                            <h2>{{ question.prompt }}</h2>
                            <span class="site-results-draft__kind">{{ KIND[question.kind] }}{{ question.required ? '' : '，选答' }}</span>
                            <span class="site-results-draft__qmeta">
                                <template v-if="question.kind === 'rating'">均分 <b>{{ average(question) }}</b>，</template>{{ fmt(rows(question).answered) }} 份作答
                            </span>
                        </header>
                        <template v-if="question.kind === 'text'">
                            <div class="site-results-draft__text">
                                <span>原文在逐份答卷里</span>
                                <Button v-if="responses !== 'purged'" variant="ghost" size="sm" @click="open = true">看逐份答卷</Button>
                            </div>
                        </template>
                        <dl v-else class="site-results-draft__bars">
                            <div v-for="row in rows(question).rows" :key="row.label" class="site-results-draft__bar">
                                <dt><span>{{ row.label }}</span><i v-if="row.end">{{ row.end }}</i></dt>
                                <dd class="site-results-draft__track"><span :style="{width: pct(row.count, rows(question).answered)}" /></dd>
                                <dd class="site-results-draft__count">{{ fmt(row.count) }}</dd>
                                <dd class="site-results-draft__pct">{{ pct(row.count, rows(question).answered) }}</dd>
                            </div>
                        </dl>
                    </section>

                    <!-- 逐份答卷：默认收起成一行；展开后一份一块、细线隔开，底下翻页。 -->
                    <section ref="responsesCard" class="site-results-draft__card site-results-draft__responses" :class="{'is-open': open}">
                        <button v-if="responses !== 'purged'" type="button" class="site-results-draft__rhead" :aria-expanded="open" @click="open = !open">
                            <span class="i-lucide-chevron-right site-results-draft__chevron" aria-hidden="true" />
                            <b>逐份答卷</b>
                            <span class="site-results-draft__sub">共 {{ fmt(total) }} 份</span>
                        </button>
                        <div v-else class="site-results-draft__rhead is-static">
                            <b>逐份答卷</b>
                            <span class="site-results-draft__sub">2027-06-08 已按保留天数删除</span>
                        </div>
                        <div class="site-results-draft__reveal">
                            <div class="site-results-draft__rlist">
                                <article v-for="response in RESPONSES" :key="response.id" class="site-results-draft__response">
                                    <header>
                                        <span class="site-results-draft__day">{{ response.day }}</span>
                                        <span v-if="response.environment" class="site-results-draft__env">
                                            <span v-for="value in Object.values(response.environment)" :key="value">{{ value }}</span>
                                        </span>
                                        <span v-else class="site-results-draft__env is-none">没附环境</span>
                                        <IconButton icon-class="i-lucide-ellipsis" aria-label="这份答卷的更多操作" title="更多" size="sm" />
                                    </header>
                                    <dl>
                                        <div v-for="(question, index) in SURVEY.questions" :key="question.id">
                                            <dt>{{ index + 1 }}&nbsp;&nbsp;{{ question.prompt }}</dt>
                                            <dd :class="{'is-empty': response.answers[question.id] === undefined}">{{ answerText(question, response.answers[question.id]) }}</dd>
                                        </div>
                                    </dl>
                                </article>
                                <footer class="site-results-draft__rfoot">
                                    <span>第 1 到 20 份，共 {{ fmt(total) }} 份</span>
                                    <nav aria-label="逐份答卷分页" class="inline-flex items-center gap-1">
                                        <IconButton size="sm" icon-class="i-lucide-chevron-left" title="上一页" :disabled="page <= 1" @click="page = Math.max(1, page - 1)" />
                                        <span class="px-2 tabular-nums">{{ page }} / {{ Math.ceil(total / 20) }}</span>
                                        <IconButton size="sm" icon-class="i-lucide-chevron-right" title="下一页" :disabled="page >= Math.ceil(total / 20)" @click="page = Math.min(Math.ceil(total / 20), page + 1)" />
                                    </nav>
                                </footer>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    </SiteAdminFrameDraft>
</template>

<style scoped>
.site-results-draft {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
}

.site-results-draft__head {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    padding-left: 4px;
}

.site-results-draft__back {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--text-secondary);
    text-decoration: none;
}

.site-results-draft__back span {
    width: 16px;
    height: 16px;
}

.site-results-draft__head h1 {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
    white-space: nowrap;
}

.site-results-draft__state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.site-results-draft__state > span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-muted);
}

.site-results-draft__state[data-state="published"] > span {
    background: var(--status-success);
}

.site-results-draft__actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
}

.site-results-draft__scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
}

/* 一栏封顶，宽屏不拉满。 */
.site-results-draft__column {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 960px;
    padding-bottom: 24px;
}

.site-results-draft__card {
    padding: 16px 20px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.site-results-draft__overview {
    display: grid;
    grid-template-columns: 2fr 1fr 1fr;
}

.site-results-draft__cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 20px;
}

.site-results-draft__cell:first-child {
    padding-left: 0;
}

.site-results-draft__cell + .site-results-draft__cell {
    border-left: var(--border-w) solid var(--divider);
}

.site-results-draft__label {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.site-results-draft__big {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-variant-numeric: tabular-nums;
}

.site-results-draft__big b {
    font-size: 30px;
    font-weight: 600;
    line-height: 1.2;
}

.site-results-draft__big i {
    font-style: normal;
    color: var(--text-muted);
}

.site-results-draft__meter {
    height: 6px;
    margin-top: 4px;
    border-radius: 3px;
    background: var(--bg-subtle);
    overflow: hidden;
}

.site-results-draft__meter span {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-main);
}

.site-results-draft__mid {
    margin-top: 6px;
    font-size: var(--text-base);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.site-results-draft__sub {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.site-results-draft__qhead {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin-bottom: 12px;
}

.site-results-draft__index {
    width: 1.5em;
    flex: none;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.site-results-draft__qhead h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
}

.site-results-draft__kind {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-results-draft__qmeta {
    margin-left: auto;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.site-results-draft__qmeta b {
    color: var(--text-main);
}

/* 分布条：标签、轨道、次数、占比四列；轨道满格是答了这道题的份数。 */
.site-results-draft__bars {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding-left: calc(1.5em + var(--space-2));
}

.site-results-draft__bar {
    display: grid;
    grid-template-columns: minmax(0, 200px) minmax(0, 1fr) 56px 56px;
    align-items: center;
    gap: 12px;
}

.site-results-draft__bar dt {
    display: flex;
    gap: var(--space-2);
    overflow: hidden;
    white-space: nowrap;
}

.site-results-draft__q[data-kind="rating"] .site-results-draft__bar dt > span {
    width: 1em;
    font-variant-numeric: tabular-nums;
}

.site-results-draft__bar dt i {
    font-style: normal;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-results-draft__bar dd {
    margin: 0;
}

.site-results-draft__track {
    height: 8px;
    border-radius: 4px;
    background: var(--bg-subtle);
    overflow: hidden;
}

.site-results-draft__track span {
    display: block;
    height: 100%;
    border-radius: 4px;
    background: var(--accent-main);
}

.site-results-draft__count,
.site-results-draft__pct {
    text-align: right;
    font-variant-numeric: tabular-nums;
}

.site-results-draft__pct {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-results-draft__text {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-left: calc(1.5em + var(--space-2));
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 逐份答卷 */
.site-results-draft__responses {
    margin-top: 12px;
    padding: 0;
}

.site-results-draft__rhead {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    width: 100%;
    padding: 16px 20px;
    border: none;
    border-radius: var(--radius-panel);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.site-results-draft__rhead.is-static {
    cursor: default;
}

.site-results-draft__chevron {
    width: 16px;
    height: 16px;
    align-self: center;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.site-results-draft__responses.is-open .site-results-draft__chevron {
    transform: rotate(90deg);
}

.site-results-draft__reveal {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--motion-base) var(--ease-layout);
}

.site-results-draft__responses.is-open .site-results-draft__reveal {
    grid-template-rows: 1fr;
}

.site-results-draft__rlist {
    min-height: 0;
    overflow: hidden;
}

.site-results-draft__response {
    padding: 14px 20px;
    border-top: var(--border-w) solid var(--divider);
}

.site-results-draft__response header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 8px;
}

.site-results-draft__day {
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.site-results-draft__env {
    display: flex;
    gap: 12px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-results-draft__env.is-none {
    font-style: normal;
}

.site-results-draft__response header > :last-child {
    margin-left: auto;
}

.site-results-draft__response dl {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
}

.site-results-draft__response dl > div {
    display: grid;
    grid-template-columns: minmax(0, 32%) minmax(0, 1fr);
    gap: 16px;
}

.site-results-draft__response dt {
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.site-results-draft__response dd {
    margin: 0;
}

.site-results-draft__response dd.is-empty {
    color: var(--text-muted);
}

.site-results-draft__rfoot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 20px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}
</style>
