<script setup lang="ts">
/**
 * 展示台的第二块：一张真实的设定表单（人物条目），把表单里会碰到的输入族放在一起：单行、标签、下拉、可搜索的选择、
 * 数字、分段、单选、日期、多行、开关与带半选的复选组。全部包在 `Field` 里，看标签、必填、错误与控件的对齐。
 *
 * 首次出场超过全书章数时出错，是为了让错误这一行有真实的触发条件，不是写死的红字。
 */
import {computed, reactive} from "vue";
import {Button, Checkbox, DateInput, Field, Input, NumberInput, RadioGroup, SearchSelect, SegmentedControl, Select, Switch, TagInput, Textarea} from "@notnotype/nb-ui/components";

const LAST_CHAPTER = 120;

const draft = reactive({
    name: "沈知微",
    aliases: ["知微", "沈三娘"],
    volume: "v2",
    firstChapter: "42",
    weight: "major",
    stance: "ally",
    birthday: "2026-04-12" as string | null,
    linked: "lin-yan",
    summary: "雾港码头的抄书人，替钟楼看守誊写每夜的报时簿，知道第十三声钟响的来历。",
    includeFuture: false,
    reminders: {interval: true, volumeEnd: true, abandoned: false},
});

const volumes = [
    {label: "卷一 · 雾港", value: "v1"},
    {label: "卷二 · 钟楼未响", value: "v2"},
    {label: "卷三 · 长夜", value: "v3"},
];
const weights = [{label: "主要", value: "major"}, {label: "次要", value: "minor"}, {label: "路人", value: "extra"}];
const stances = [{label: "站在主角一边", value: "ally"}, {label: "中立", value: "neutral"}, {label: "对立", value: "rival"}];
const people = [
    {label: "林砚", value: "lin-yan", description: "钟楼看守"},
    {label: "顾长风", value: "gu-changfeng", description: "雾港巡夜人"},
    {label: "温小满", value: "wen-xiaoman", description: "书铺学徒"},
    {label: "沈知白", value: "shen-zhibai", description: "沈知微的兄长"},
];

const chapterError = computed(() => {
    const chapter = Number.parseInt(draft.firstChapter, 10);
    return Number.isFinite(chapter) && chapter > LAST_CHAPTER ? `全书只写到第 ${LAST_CHAPTER} 章` : undefined;
});

/* 全选框：三项全勾是勾、全不勾是空、其余是半选；点它时半选与空都变成全勾。 */
const reminderKeys = ["interval", "volumeEnd", "abandoned"] as const;
const allReminders = computed<boolean | "indeterminate">(() => {
    const on = reminderKeys.filter((key) => draft.reminders[key]).length;
    return on === reminderKeys.length ? true : on === 0 ? false : "indeterminate";
});
function setAllReminders(value: boolean): void {
    for (const key of reminderKeys) draft.reminders[key] = value;
}
</script>

<template>
    <form class="kit-form" @submit.prevent>
        <div class="kit-form__grid">
            <Field label="名字" required>
                <Input v-model="draft.name" />
            </Field>
            <Field label="别名">
                <TagInput v-model="draft.aliases" :suggestions="['三娘', '抄书人']" placeholder="回车添加" />
            </Field>
            <Field label="所属卷">
                <Select v-model="draft.volume" :options="volumes" />
            </Field>
            <Field label="首次出场（章）" :error="chapterError">
                <NumberInput v-model="draft.firstChapter" min="1" />
            </Field>
            <Field label="重要程度" group>
                <SegmentedControl v-model="draft.weight" :options="weights" size="md" full-width />
            </Field>
            <Field label="生日">
                <DateInput v-model="draft.birthday" />
            </Field>
            <Field label="立场" group class="kit-form__wide">
                <RadioGroup v-model="draft.stance" :options="stances" orientation="horizontal" />
            </Field>
            <Field label="最常同场的人物" class="kit-form__wide">
                <SearchSelect v-model="draft.linked" :options="people" placeholder="搜索人物" clearable />
            </Field>
            <Field label="简介" class="kit-form__wide">
                <Textarea v-model="draft.summary" autosize :min-rows="2" :max-rows="6" />
            </Field>
        </div>

        <div class="kit-form__rule" />

        <div class="kit-form__toggles">
            <Switch v-model="draft.includeFuture" label="算上还没发生的情节" />
            <fieldset class="kit-form__checks">
                <legend class="sr-only">伏笔提醒</legend>
                <Checkbox :model-value="allReminders" label="伏笔提醒" @update:model-value="setAllReminders" />
                <div class="kit-form__check-items">
                    <Checkbox v-model="draft.reminders.interval" label="超过间隔提醒" />
                    <Checkbox v-model="draft.reminders.volumeEnd" label="卷末未收汇总" />
                    <Checkbox v-model="draft.reminders.abandoned" label="含已放弃的线索" />
                </div>
            </fieldset>
        </div>

        <div class="kit-form__actions">
            <Button>先不改</Button>
            <Button variant="primary" type="submit" :disabled="chapterError !== undefined">保存设定</Button>
        </div>
    </form>
</template>

<style scoped>
.kit-form {
    display: flex;
    flex-direction: column;
    gap: 24px;
    container-type: inline-size;
}

.kit-form__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px 28px;
}

.kit-form__wide {
    grid-column: 1 / -1;
}

.kit-form__rule {
    height: 1px;
    background: var(--divider);
}

.kit-form__toggles {
    display: flex;
    flex-wrap: wrap;
    gap: 20px 48px;
    align-items: flex-start;
}

.kit-form__checks {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
}

.kit-form__check-items {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 24px;
    padding-inline-start: 28px;
}

.kit-form__actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
}

@container (max-width: 36rem) {
    .kit-form__grid {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
