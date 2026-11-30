<script setup lang="ts">
/**
 * w00053 t04 第 3 轮静态稿：官方站后台的出题页（同名 .md），只给草稿。
 * 左边编辑（问卷信息、邀请条件、题目），右边是它在应用里的样子（第 2 轮定稿的作答对话框，`SurveyR2Body`），随左边实时变。
 * 自动保存，页头一格常驻保存状态；发布前的校验与“别人改过这份草稿”（`stale_revision`）也写在这一格里，原地换文字，不在左栏顶上加横幅推动内容。
 * 题目卡片的错误写在卡片底栏预留的位置上，同样不推动卡片高度。
 */
import {Button, Checkbox, IconButton, Input, NumberInput, SegmentedControl, Select, Textarea} from "@notnotype/nb-ui/components";
import {computed, reactive, ref} from "vue";

import SiteAdminFrameDraft from "./SiteAdminFrameDraft.vue";
import SurveyR2Body from "./SurveyR2Body.vue";
import {SURVEY, type SampleQuestion, type SampleSurvey} from "./samples";

const props = withDefaults(defineProps<{
    /** 页面的样子：平常、点了发布但有没填好的、草稿被别人改过、已发布满 5 份。 */
    state?: "editing" | "invalid" | "stale" | "full";
    /** 邀请条件那一块是否展开。 */
    audienceOpen?: boolean;
}>(), {state: "editing", audienceOpen: false});

const survey = reactive<SampleSurvey>(structuredClone(SURVEY));
if (props.state === "invalid") {
    const genre = survey.questions[0];
    if (genre?.kind === "single") genre.options[3] = {id: "other", label: ""};
}
const closesAt = ref(props.state === "invalid" ? "" : "2026-12-31 23:59");
const maxResponses = ref("5000");
const audienceOpen = ref(props.audienceOpen);
const preview = ref<"answer" | "preview">("answer");
const focused = ref(1);

const KINDS = [
    {value: "single", label: "单选"},
    {value: "multi", label: "多选"},
    {value: "rating", label: "1 到 5 分"},
    {value: "text", label: "文字"},
];
const textBudget = computed(() => survey.questions.reduce((sum, question) => sum + (question.kind === "text" ? question.maxLength : 0), 0));

/** 出错的题：只有点过发布以后才标（`invalid` 场景里第 1 题有一个空选项）。 */
function questionError(index: number): string {
    return props.state === "invalid" && index === 0 ? "第 4 个选项没写" : "";
}

const status = computed(() => {
    if (props.state === "invalid") return {tone: "danger", text: "还有 2 处要改才能发布"};
    if (props.state === "stale") return {tone: "danger", text: "别人改过这份草稿，这里的改动没存上"};
    return {tone: "muted", text: "14:32 已保存"};
});

function options(question: SampleQuestion): {id: string; label: string}[] {
    return question.kind === "single" || question.kind === "multi" ? question.options : [];
}
</script>

<template>
    <SiteAdminFrameDraft>
        <div class="site-editor-draft" data-site-survey-editor :data-state="state">
            <header class="site-editor-draft__head">
                <a href="#" class="site-editor-draft__back" @click.prevent><span class="i-lucide-chevron-left" aria-hidden="true" />问卷</a>
                <h1>{{ survey.title || "未命名问卷" }}</h1>
                <span class="site-editor-draft__badge">草稿</span>
                <span class="site-editor-draft__status" :data-tone="status.tone" role="status">
                    <span>{{ status.text }}</span>
                    <Button v-if="state === 'stale'" variant="secondary" size="sm">重新读出</Button>
                </span>
                <span v-if="state === 'full'" class="site-editor-draft__quota">已发布 5 / 5，先关闭一份</span>
                <Button variant="primary" :disabled="state === 'stale' || state === 'full'">发布</Button>
                <IconButton icon-class="i-lucide-ellipsis" aria-label="更多" title="更多" />
            </header>

            <div class="site-editor-draft__split">
                <!-- 左：编辑，自己滚动。 -->
                <div class="site-editor-draft__edit">
                    <section class="site-editor-draft__card">
                        <label class="site-editor-draft__field">
                            <span>标题</span>
                            <Input v-model="survey.title" />
                        </label>
                        <label class="site-editor-draft__field">
                            <span>说明</span>
                            <Textarea v-model="survey.intro" :rows="2" autosize :max-rows="4" />
                        </label>
                        <div class="site-editor-draft__pair">
                            <label class="site-editor-draft__field">
                                <span>截止</span>
                                <Input v-model="closesAt" placeholder="发布时必填" :invalid="state === 'invalid'" />
                                <small :class="{'is-error': state === 'invalid'}">{{ state === 'invalid' ? '发布要有截止时刻' : '至多发布后 90 天' }}</small>
                            </label>
                            <label class="site-editor-draft__field">
                                <span>答卷上限</span>
                                <NumberInput v-model="maxResponses" min="1" />
                            </label>
                        </div>
                    </section>

                    <section class="site-editor-draft__card site-editor-draft__audience" :class="{'is-open': audienceOpen}">
                        <button type="button" class="site-editor-draft__audience-head" :aria-expanded="audienceOpen" @click="audienceOpen = !audienceOpen">
                            <span class="i-lucide-chevron-right site-editor-draft__chevron" aria-hidden="true" />
                            <span class="site-editor-draft__audience-title">邀请条件</span>
                            <span class="site-editor-draft__audience-sum">0.16.0 起，Windows、macOS，安装满 7 天</span>
                        </button>
                        <div class="site-editor-draft__reveal">
                            <div class="site-editor-draft__audience-grid">
                                <label class="site-editor-draft__field">
                                    <span>应用版本</span>
                                    <span class="site-editor-draft__range"><Input model-value="0.16.0" size="sm" /><i>到</i><Input placeholder="不限" size="sm" /></span>
                                </label>
                                <label class="site-editor-draft__field">
                                    <span>安装满</span>
                                    <span class="site-editor-draft__range"><NumberInput model-value="7" size="sm" /><i>天</i></span>
                                </label>
                                <div class="site-editor-draft__field">
                                    <span>系统</span>
                                    <span class="site-editor-draft__checks">
                                        <Checkbox :model-value="true">Windows</Checkbox>
                                        <Checkbox :model-value="true">macOS</Checkbox>
                                        <Checkbox :model-value="false">Linux</Checkbox>
                                    </span>
                                </div>
                                <label class="site-editor-draft__field">
                                    <span>界面语言</span>
                                    <Select :options="[{value: 'any', label: '不限'}, {value: 'zh-CN', label: '简体中文'}, {value: 'en-US', label: 'English'}]" model-value="any" size="sm" />
                                </label>
                                <label class="site-editor-draft__field">
                                    <span>发行渠道</span>
                                    <Select :options="[{value: 'any', label: '不限'}, {value: 'stable', label: '正式版'}, {value: 'beta', label: '测试版'}]" model-value="any" size="sm" />
                                </label>
                            </div>
                        </div>
                    </section>

                    <div class="site-editor-draft__qhead">
                        <h2>题目</h2>
                        <span class="site-editor-draft__num">{{ survey.questions.length }} / 20</span>
                        <span class="site-editor-draft__budget">文字题上限合计 <b class="site-editor-draft__num">{{ textBudget.toLocaleString("en-US") }} / 6,000</b></span>
                    </div>

                    <section
                        v-for="(question, index) in survey.questions"
                        :key="question.id"
                        class="site-editor-draft__card site-editor-draft__question"
                        :class="{'is-focused': focused === index, 'is-invalid': questionError(index) !== ''}"
                        @focusin="focused = index"
                    >
                        <div class="site-editor-draft__qrow">
                            <span class="site-editor-draft__index">{{ index + 1 }}</span>
                            <div class="site-editor-draft__prompt"><Input v-model="question.prompt" /></div>
                            <div class="site-editor-draft__kind"><Select :model-value="question.kind" :options="KINDS" /></div>
                            <IconButton icon-class="i-lucide-arrow-up" aria-label="上移" title="上移" size="sm" :disabled="index === 0" />
                            <IconButton icon-class="i-lucide-arrow-down" aria-label="下移" title="下移" size="sm" :disabled="index === survey.questions.length - 1" />
                            <IconButton icon-class="i-lucide-ellipsis" aria-label="更多" title="更多" size="sm" />
                        </div>

                        <div class="site-editor-draft__qbody">
                            <template v-if="question.kind === 'single' || question.kind === 'multi'">
                                <div v-for="option in options(question)" :key="option.id" class="site-editor-draft__option">
                                    <span class="site-editor-draft__mark" :class="question.kind === 'single' ? 'is-radio' : 'is-check'" aria-hidden="true" />
                                    <Input v-model="option.label" size="sm" :invalid="questionError(index) !== '' && option.label === ''" placeholder="选项" />
                                    <IconButton icon-class="i-lucide-x" aria-label="去掉这个选项" title="去掉这个选项" size="xs" />
                                </div>
                                <div class="site-editor-draft__option-foot">
                                    <Button variant="ghost" size="sm"><span class="i-lucide-plus" aria-hidden="true" />添加选项</Button>
                                    <span v-if="question.kind === 'multi'" class="site-editor-draft__range">最多选<NumberInput :model-value="String(question.maxChoices)" size="sm" class="site-editor-draft__short" @update:model-value="question.maxChoices = Number($event) || 1" /><i>项</i></span>
                                </div>
                            </template>
                            <div v-else-if="question.kind === 'rating'" class="site-editor-draft__ends">
                                <label class="site-editor-draft__field"><span>1 分</span><Input v-model="question.lowLabel" size="sm" /></label>
                                <label class="site-editor-draft__field"><span>5 分</span><Input v-model="question.highLabel" size="sm" /></label>
                            </div>
                            <span v-else class="site-editor-draft__range">最多<NumberInput :model-value="String(question.maxLength)" size="sm" class="site-editor-draft__short" @update:model-value="question.maxLength = Number($event) || 0" /><i>字</i></span>
                        </div>

                        <div class="site-editor-draft__qfoot">
                            <Checkbox v-model="question.required">必答</Checkbox>
                            <span class="site-editor-draft__qerror">{{ questionError(index) }}</span>
                        </div>
                    </section>

                    <Button variant="secondary" class="site-editor-draft__add"><span class="i-lucide-plus" aria-hidden="true" />添加题目</Button>
                </div>

                <!-- 右：应用里的样子，不随左边滚动。 -->
                <aside class="site-editor-draft__preview" aria-label="在应用里的样子">
                    <SegmentedControl v-model="preview" :options="[{value: 'answer', label: '作答'}, {value: 'preview', label: '发送一步'}]" size="sm" aria-label="预览哪一步" />
                    <div class="site-editor-draft__app">
                        <div class="site-editor-draft__app-head">
                            <b>{{ survey.title || "未命名问卷" }}</b>
                            <span>步骤 {{ preview === 'answer' ? 1 : 2 }} / 2</span>
                        </div>
                        <div class="site-editor-draft__app-body">
                            <SurveyR2Body :survey="survey" :step="preview" filled />
                        </div>
                        <div class="site-editor-draft__app-foot">
                            <span class="site-editor-draft__num">{{ preview === 'answer' ? `已答 4 / ${survey.questions.length}` : '' }}</span>
                            <Button variant="secondary" size="sm" tabindex="-1">{{ preview === 'answer' ? '关闭' : '上一步' }}</Button>
                            <Button variant="primary" size="sm" tabindex="-1">{{ preview === 'answer' ? '下一步' : '提交' }}</Button>
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    </SiteAdminFrameDraft>
</template>

<style scoped>
.site-editor-draft {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
}

/* 页头：返回、标题、草稿徽标；右边一格常驻的保存状态，再是发布与更多。状态格定宽，文字换了按钮不挪。 */
.site-editor-draft__head {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    padding-left: 4px;
}

.site-editor-draft__back {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--text-secondary);
    text-decoration: none;
}

.site-editor-draft__back span {
    width: 16px;
    height: 16px;
}

.site-editor-draft__head h1 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-lg);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.site-editor-draft__badge {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.site-editor-draft__status {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    min-width: 240px;
    margin-left: auto;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.site-editor-draft__status[data-tone="danger"] {
    color: var(--status-danger);
}

.site-editor-draft__quota {
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.site-editor-draft__split {
    display: grid;
    grid-template-columns: minmax(480px, 1fr) minmax(440px, 540px);
    gap: 20px;
    flex: 1;
    min-height: 0;
}

.site-editor-draft__edit {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 4px 24px 2px;
}

.site-editor-draft__card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    transition: border-color var(--motion-fast) var(--ease-layout);
}

.site-editor-draft__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.site-editor-draft__field > span:first-child {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

/* 约束常驻在控件下面；出错时原地换成原因，高度不变。 */
.site-editor-draft__field small {
    min-height: 18px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-editor-draft__field small.is-error {
    color: var(--status-danger);
}

.site-editor-draft__pair {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 16px;
}

/* 邀请条件：收起时一行摘要；展开后两列。 */
.site-editor-draft__audience {
    gap: 0;
    padding: 0;
}

.site-editor-draft__audience-head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    padding: 14px 16px;
    border: none;
    border-radius: var(--radius-panel);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.site-editor-draft__chevron {
    width: 16px;
    height: 16px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.site-editor-draft__audience.is-open .site-editor-draft__chevron {
    transform: rotate(90deg);
}

.site-editor-draft__audience-title {
    font-weight: var(--weight-medium);
}

.site-editor-draft__audience-sum {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-editor-draft__reveal {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--motion-base) var(--ease-layout);
}

.site-editor-draft__audience.is-open .site-editor-draft__reveal {
    grid-template-rows: 1fr;
}

.site-editor-draft__audience-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 16px;
    min-height: 0;
    padding: 0 16px;
    overflow: hidden;
}

.site-editor-draft__audience.is-open .site-editor-draft__audience-grid {
    padding-bottom: 16px;
}

.site-editor-draft__range {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.site-editor-draft__range i {
    font-style: normal;
    color: var(--text-muted);
}

.site-editor-draft__checks {
    display: flex;
    gap: var(--space-4);
    min-height: var(--control-h-sm);
    align-items: center;
}

.site-editor-draft__qhead {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin-top: 8px;
    padding: 0 4px;
}

.site-editor-draft__qhead h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
}

.site-editor-draft__budget {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-editor-draft__budget b {
    font-weight: var(--weight-normal);
}

.site-editor-draft__num {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

/* 题目卡片：当前在改的那一题描一圈中性的深边；出错的描危险色。不贴色条、不染整卡。 */
.site-editor-draft__question.is-focused {
    border-color: color-mix(in srgb, var(--text-main) 22%, transparent);
}

.site-editor-draft__question.is-invalid {
    border-color: var(--status-danger);
}

.site-editor-draft__qrow {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.site-editor-draft__index {
    width: 1.5em;
    flex: none;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.site-editor-draft__prompt {
    flex: 1;
    min-width: 0;
}

.site-editor-draft__kind {
    flex: none;
    width: 112px;
}

.site-editor-draft__qbody {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-left: calc(1.5em + var(--space-2));
}

.site-editor-draft__option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.site-editor-draft__option > :nth-child(2) {
    flex: 1;
}

.site-editor-draft__mark {
    flex: none;
    width: 14px;
    height: 14px;
    border: 1.5px solid color-mix(in srgb, var(--text-main) 28%, transparent);
}

.site-editor-draft__mark.is-radio {
    border-radius: 50%;
}

.site-editor-draft__mark.is-check {
    border-radius: 4px;
}

.site-editor-draft__option-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.site-editor-draft__short {
    width: 88px;
}

.site-editor-draft__ends {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}

.site-editor-draft__qfoot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 24px;
    padding-top: 10px;
    border-top: var(--border-w) solid var(--divider);
}

.site-editor-draft__qerror {
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.site-editor-draft__add {
    align-self: flex-start;
}

/* 右栏：顶上切哪一步，下面是应用里那个对话框的样子（照第 2 轮定稿），自己滚动。 */
.site-editor-draft__preview {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    min-height: 0;
}

.site-editor-draft__app {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    flex: 1;
    max-height: 760px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-dialog, 12px);
    background: var(--dialog-surface, var(--bg-panel));
    box-shadow: var(--shadow-popover);
}

.site-editor-draft__app-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 18px 20px 12px;
}

.site-editor-draft__app-head span {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.site-editor-draft__app-body {
    flex: 1;
    min-height: 0;
    padding: 0 20px 16px;
    overflow-y: auto;
}

.site-editor-draft__app-foot {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 12px 20px;
    border-top: var(--border-w) solid var(--divider);
}

.site-editor-draft__app-foot > :first-child {
    flex: 1;
}
</style>
