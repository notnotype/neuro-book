<script setup lang="ts">
/**
 * 展示台的第一块：按钮的几种外观各三态，选择与输入类控件各五态，全部是真组件、可以直接点。
 *
 * 悬停、聚焦、按下是指针与键盘的伪类，真组件没法同屏钉住，所以这里的五列是属性能给出的五态（常态、已选、停用、只读、出错）；
 * 悬停、按下在任一格上直接试，聚焦用 Tab 走一遍（Lab 的 `lab:shot` 截不到伪类，验收键盘焦点按 UiKitShowcase.md 的做法）。
 * 宽度不够五列时每一行折成一块、各格自带列名（按容器宽度，不按视口：这块会被放进 Lab 的窄画布）。
 */
import {reactive} from "vue";
import {Button, Checkbox, ChoiceGroup, IconButton, Input, NumberInput, RadioGroup, Select, Slider, Switch} from "@notnotype/nb-ui/components";
import type {ButtonVariant, SelectOption} from "@notnotype/nb-ui/components";

const buttonColumns = ["常态", "进行中", "停用"] as const;
const buttonRows: ReadonlyArray<{variant: ButtonVariant; label: string; text: string}> = [
    {variant: "primary", label: "主按钮", text: "保存改动"},
    {variant: "secondary", label: "次按钮", text: "先不改"},
    {variant: "paper", label: "纸面次按钮", text: "上传封面…"},
    {variant: "subtle", label: "轻按钮", text: "整理"},
    {variant: "ghost", label: "文字按钮", text: "还原"},
    {variant: "accent", label: "强调文字", text: "关联伏笔"},
    {variant: "danger", label: "危险按钮", text: "删除"},
    {variant: "danger-ghost", label: "危险文字", text: "删掉"},
];

const stateColumns = ["常态", "已选", "停用", "只读", "出错"] as const;

const languages: SelectOption[] = [
    {label: "简体中文", value: "zh-CN"},
    {label: "繁體中文", value: "zh-TW"},
    {label: "English", value: "en"},
    {label: "日本語", value: "ja", disabled: true},
];
const layouts = [{label: "单栏", value: "single"}, {label: "双页", value: "spread"}];
const faces = [{label: "宋", value: "song"}, {label: "楷", value: "kai"}, {label: "黑", value: "hei"}];

/* 能拨动的格各自一份值：常态与出错两列跟着点击变，停用与只读两列是定值。 */
const value = reactive({
    switchRest: false, switchOn: true, switchInvalid: false,
    radioRest: "", radioOn: "single", radioInvalid: "",
    checkRest: false, checkOn: true, checkMixed: "indeterminate" as boolean | "indeterminate", checkInvalid: false,
    inputRest: "", inputOn: "钟楼未响", inputInvalid: "钟楼未响钟楼未响钟楼未响",
    selectRest: "", selectOn: "zh-CN", selectInvalid: "",
    choiceRest: "" as string | null, choiceOn: "kai", choiceInvalid: "hei",
    numberRest: "14", numberOn: "16", numberInvalid: "130",
    sliderRest: 18, sliderOn: 22,
});
</script>

<template>
    <div class="kit-matrices">
        <div class="kit-matrix" :style="{'--kit-cols': buttonColumns.length}" data-kit-matrix="buttons">
            <div class="kit-row kit-row--head" aria-hidden="true">
                <span />
                <span v-for="column in buttonColumns" :key="column" class="kit-head">{{ column }}</span>
            </div>
            <div v-for="row in buttonRows" :key="row.variant" class="kit-row" :data-kit-row="row.variant">
                <span class="kit-label">{{ row.label }}</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><Button :variant="row.variant">{{ row.text }}</Button></div>
                <div class="kit-cell"><span class="kit-cap">进行中</span><Button :variant="row.variant" loading>{{ row.text }}</Button></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><Button :variant="row.variant" disabled>{{ row.text }}</Button></div>
            </div>
            <div class="kit-row" data-kit-row="icon">
                <span class="kit-label">图标按钮</span>
                <div class="kit-cell kit-cell--inline">
                    <span class="kit-cap">常态</span>
                    <IconButton title="刷新" icon-class="i-lucide-refresh-cw" />
                    <IconButton title="新建伏笔" variant="primary" icon-class="i-lucide-plus" />
                    <IconButton title="删除" variant="danger" icon-class="i-lucide-trash-2" />
                </div>
                <div class="kit-cell kit-cell--inline">
                    <span class="kit-cap">进行中</span>
                    <IconButton title="同步中" icon-class="i-lucide-loader-2 animate-spin" aria-busy="true" />
                </div>
                <div class="kit-cell kit-cell--inline">
                    <span class="kit-cap">停用</span>
                    <IconButton title="刷新" icon-class="i-lucide-refresh-cw" disabled />
                    <IconButton title="新建伏笔" variant="primary" icon-class="i-lucide-plus" disabled />
                </div>
            </div>
        </div>

        <div class="kit-matrix" :style="{'--kit-cols': stateColumns.length}" data-kit-matrix="states">
            <div class="kit-row kit-row--head" aria-hidden="true">
                <span />
                <span v-for="column in stateColumns" :key="column" class="kit-head">{{ column }}</span>
            </div>

            <div class="kit-row" data-kit-row="switch">
                <span class="kit-label">开关</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><Switch v-model="value.switchRest" aria-label="开关常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><Switch v-model="value.switchOn" aria-label="开关已选" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><Switch :model-value="true" disabled aria-label="开关停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><Switch :model-value="true" readonly aria-label="开关只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><Switch v-model="value.switchInvalid" invalid aria-label="开关出错" /></div>
            </div>

            <div class="kit-row" data-kit-row="radio">
                <span class="kit-label">单选</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><RadioGroup v-model="value.radioRest" :options="layouts" orientation="horizontal" aria-label="单选常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><RadioGroup v-model="value.radioOn" :options="layouts" orientation="horizontal" aria-label="单选已选" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><RadioGroup model-value="single" :options="layouts" orientation="horizontal" disabled aria-label="单选停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><RadioGroup model-value="single" :options="layouts" orientation="horizontal" readonly aria-label="单选只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><RadioGroup v-model="value.radioInvalid" :options="layouts" orientation="horizontal" invalid aria-label="单选出错" /></div>
            </div>

            <div class="kit-row" data-kit-row="checkbox">
                <span class="kit-label">复选</span>
                <div class="kit-cell kit-cell--inline"><span class="kit-cap">常态</span><Checkbox v-model="value.checkRest" label="未选" /><Checkbox v-model="value.checkMixed" label="半选" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><Checkbox v-model="value.checkOn" label="已选" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><Checkbox :model-value="true" disabled label="停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><Checkbox :model-value="true" readonly label="只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><Checkbox v-model="value.checkInvalid" invalid label="必选" /></div>
            </div>

            <div class="kit-row" data-kit-row="input">
                <span class="kit-label">输入框</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><Input v-model="value.inputRest" placeholder="卷名" aria-label="输入框常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><Input v-model="value.inputOn" aria-label="输入框已填" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><Input model-value="钟楼未响" disabled aria-label="输入框停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><Input model-value="钟楼未响" readonly aria-label="输入框只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><Input v-model="value.inputInvalid" invalid aria-label="输入框出错" /></div>
            </div>

            <div class="kit-row" data-kit-row="select">
                <span class="kit-label">下拉</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><Select v-model="value.selectRest" :options="languages" placeholder="界面语言" aria-label="下拉常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><Select v-model="value.selectOn" :options="languages" aria-label="下拉已选" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><Select model-value="zh-CN" :options="languages" disabled aria-label="下拉停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><Select model-value="zh-CN" :options="languages" readonly aria-label="下拉只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><Select v-model="value.selectInvalid" :options="languages" placeholder="界面语言" invalid aria-label="下拉出错" /></div>
            </div>

            <div class="kit-row" data-kit-row="choice">
                <span class="kit-label">选块</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><ChoiceGroup v-model="value.choiceRest" :options="faces" size="md" aria-label="选块常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><ChoiceGroup v-model="value.choiceOn" :options="faces" size="md" aria-label="选块已选" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><ChoiceGroup model-value="song" :options="faces" size="md" disabled aria-label="选块停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><ChoiceGroup model-value="song" :options="faces" size="md" readonly aria-label="选块只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><ChoiceGroup v-model="value.choiceInvalid" :options="faces" size="md" invalid aria-label="选块出错" /></div>
            </div>

            <div class="kit-row" data-kit-row="number">
                <span class="kit-label">数字</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><NumberInput v-model="value.numberRest" min="12" max="24" aria-label="数字常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><NumberInput v-model="value.numberOn" min="12" max="24" aria-label="数字已改" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><NumberInput model-value="14" disabled aria-label="数字停用" /></div>
                <div class="kit-cell"><span class="kit-cap">只读</span><NumberInput model-value="14" readonly aria-label="数字只读" /></div>
                <div class="kit-cell"><span class="kit-cap">出错</span><NumberInput v-model="value.numberInvalid" invalid aria-label="数字出错" /></div>
            </div>

            <div class="kit-row" data-kit-row="slider">
                <span class="kit-label">滑块</span>
                <div class="kit-cell"><span class="kit-cap">常态</span><Slider v-model="value.sliderRest" :min="12" :max="24" :marks="[17]" aria-label="滑块常态" /></div>
                <div class="kit-cell"><span class="kit-cap">已选</span><Slider v-model="value.sliderOn" :min="12" :max="24" :marks="[17]" aria-label="滑块已改" /></div>
                <div class="kit-cell"><span class="kit-cap">停用</span><Slider :model-value="18" :min="12" :max="24" :marks="[17]" disabled aria-label="滑块停用" /></div>
                <div class="kit-cell kit-cell--none" aria-hidden="true" />
                <div class="kit-cell kit-cell--none" aria-hidden="true" />
            </div>
        </div>
    </div>
</template>

<style scoped>
.kit-matrices {
    display: flex;
    flex-direction: column;
    gap: 40px;
    container-type: inline-size;
}

/* 宽时是一张表：标签列加 N 列等宽的格；行用 display: contents 让格直接进网格。 */
.kit-matrix {
    display: grid;
    grid-template-columns: 5.5rem repeat(var(--kit-cols), minmax(0, 1fr));
    column-gap: 20px;
    row-gap: 14px;
    align-items: center;
}

.kit-row {
    display: contents;
}

.kit-head {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.kit-label {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.kit-cell {
    display: flex;
    min-width: 0;
    align-items: center;
}

.kit-cell--inline {
    flex-wrap: wrap;
    gap: 8px 16px;
}

/* 列名只在折叠成块时出现：宽时表头就是列名。 */
.kit-cap {
    display: none;
}

@container (max-width: 46rem) {
    .kit-matrix {
        grid-template-columns: minmax(0, 1fr);
        row-gap: 24px;
    }

    /* 写成两个类：下面的 .kit-row 改成 flex，单类会被它盖掉。 */
    .kit-row.kit-row--head {
        display: none;
    }

    .kit-row {
        display: flex;
        flex-wrap: wrap;
        gap: 12px 20px;
        align-items: flex-end;
    }

    .kit-label {
        flex: 1 0 100%;
        color: var(--text-main);
        font-weight: var(--weight-medium);
    }

    .kit-cell {
        flex: 1 1 8.5rem;
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
    }

    .kit-cell--inline {
        flex-direction: row;
        align-items: center;
    }

    .kit-cell--none {
        display: none;
    }

    .kit-cap {
        display: block;
        flex-basis: 100%;
        font-size: var(--text-xs);
        color: var(--text-muted);
    }
}
</style>
