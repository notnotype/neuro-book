<script setup lang="ts">
/** 写一条时间说法（同名 .md）：打一句中文选读法，或切到表单逐格填；写进去之前先看会落在哪。 */
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import type {PreviewWhen} from "@notnotype/nb-canon/schema";
import type {GapUnit, Statement} from "@notnotype/nb-time";
import {Button, Checkbox, Input, NumberInput, SearchSelect, Select, ViewSwitch} from "@notnotype/nb-ui/components";

import type {TimelineDesk} from "../../timeline/desk";
import type {WhenEdit} from "../../timeline/when-edit";
import {fromForm, toForm, WHEN_KINDS} from "../../timeline/when-form";
import type {WhenForm, WhenKind} from "../../timeline/when-form";

const props = defineProps<{
    desk: TimelineDesk;
    beat: string;
    /** 要改的那一条；null 是加一条。 */
    from: Statement | null;
    /** 要改的那一条已经被别处改掉或去掉：没有东西可换，写上就是另加一句。 */
    gone?: boolean;
}>();
const emit = defineEmits<{(event: "close"): void}>();

const {desk} = props;
const t = desk.text;
const frame = computed(() => desk.frame.value!);

/* ---------- 打字 ---------- */
const typed = ref(props.from?.quote ?? "");
const mode = ref<"text" | "form">(props.from !== null && props.from.quote === undefined ? "form" : "text");
const picked = ref(0);
const readings = computed<readonly Statement[]>(() => (typed.value.trim() === "" ? [] : desk.readWhen(props.beat, typed.value)));
watch(typed, () => (picked.value = 0));
const basis = computed<Statement["basis"]>(() => props.from?.basis ?? {kind: "author"});
/** 读出来的话留着原文；改已有的一条时依据照旧。 */
const fromText = computed<Statement | null>(() => {
    const found = readings.value[picked.value];
    return found === undefined ? null : {...found, quote: found.quote ?? typed.value.trim(), basis: basis.value};
});

/* ---------- 表单 ---------- */
const lastYear = computed(() => {
    const first = frame.value.snapshot.dayOne;
    return first === undefined ? {} : {era: first.era ?? "", year: String(first.year)};
});
const form = ref<WhenForm>(toForm(props.from, frame.value.compiled, {...lastYear.value, of: desk.referenceFor(props.beat) ?? ""}));
const fromFields = computed(() => fromForm(form.value, frame.value.compiled, basis.value));
const setMode = (next: "text" | "form"): void => {
    // 已经读出来的内容带过去
    if (next === "form" && fromText.value !== null) form.value = toForm(fromText.value, frame.value.compiled, {...lastYear.value, of: desk.referenceFor(props.beat) ?? ""});
    mode.value = next;
};
const calendar = computed(() => frame.value.snapshot.calendar);
const NONE = "none";
const some = (value: string): string => (value === "" ? NONE : value);
const pick = (value: string): string => (value === NONE ? "" : value);
const none = computed(() => ({value: NONE, label: t("time.form.none")}));
const kindOptions = WHEN_KINDS.map((value) => ({value, label: t(`time.kind.${value}`)}));
const eraOptions = computed(() => [...(calendar.value.eras ?? []).map((era) => ({value: era.id, label: era.name})), {value: NONE, label: t("time.form.noEra")}]);
const monthOptions = computed(() => [none.value, ...calendar.value.months.map((month) => ({value: month.id, label: month.name}))]);
const periodOptions = computed(() => [none.value, ...(calendar.value.periods ?? []).map((period) => ({value: period.id, label: period.name}))]);
const UNITS: readonly GapUnit[] = ["minute", "hour", "day", "month", "year"];
const unitOptions = computed(() => UNITS.slice(calendar.value.unit === "minute" ? 0 : calendar.value.unit === "hour" ? 1 : 2).map((value) => ({value, label: t(`time.unitName.${value}`)})));
const wordOptions = computed(() => [{value: NONE, label: t("time.form.number")}, ...Object.keys(frame.value.snapshot.fuzzy.words).map((word) => ({value: word, label: frame.value.words.gap({word})}))]);
const beatOptions = computed(() => frame.value.model.sequence.filter((id) => id !== props.beat).map((id) => ({value: id, label: frame.value.snapshot.changes.find((change) => change.id === id)?.text ?? id})));
const personOptions = computed(() => desk.people.value.map((entry) => ({value: entry.id, label: entry.name})));
const edgeOptions = computed(() => [{value: "start", label: t("time.form.edgeStart")}, {value: "end", label: t("time.form.edgeEnd")}]);

/* ---------- 写进去会怎样 ---------- */
const statement = computed<Statement | null>(() => (mode.value === "text" ? fromText.value : fromFields.value.ok ? fromFields.value.statement : null));
const editsFor = (value: Statement): readonly WhenEdit[] => [props.from === null || props.gone === true ? {kind: "add", statement: value} : {kind: "replace", from: props.from, to: value}];
const preview = shallowRef<PreviewWhen | null>(null);
const asking = ref(false);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** 只认最后一次问的；换了说法旧的就作废。 */
watch([statement, () => frame.value.snapshot.version, () => props.gone], ([value]) => {
    clearTimeout(timer);
    const mine = ++asked;
    preview.value = null;
    asking.value = value !== null;
    if (value === null) return;
    timer = setTimeout(() => void desk.previewWhen(props.beat, editsFor(value)).then((result) => {
        if (mine !== asked) return;
        preview.value = result;
        asking.value = false;
    }), 160);
}, {immediate: true});
onBeforeUnmount(() => {
    clearTimeout(timer);
    asked += 1;
});
const landing = computed(() => {
    const result = preview.value;
    if (result === null) return null;
    if (!result.ok) return {text: t("time.preview.wrong"), wrong: true};
    const {words} = frame.value;
    const start = words.bound(result.start, desk.naming.value, props.beat);
    const parts = [result.end === undefined ? start : t("time.preview.until", {start, end: words.bound(result.end, desk.naming.value, props.beat)})];
    if (result.added.items.length > 0) parts.push(t("time.preview.added", {count: result.added.items.length}));
    if (result.removed.items.length > 0) parts.push(t("time.preview.removed", {count: result.removed.items.length}));
    return {text: parts.join(t("time.comma")), wrong: result.added.items.length > 0};
});

const root = useTemplateRef<HTMLElement>("root");
/** 窄版的右栏只有几行高：打开、换写法、列出读法以后，把整张小表单露出来。 */
watch([root, mode, () => readings.value.length], () => root.value?.scrollIntoView?.({block: "nearest"}), {flush: "post"});

const saving = ref(false);
async function save(value: Statement | null): Promise<void> {
    if (value === null || saving.value || desk.blocked.value !== null) return;
    saving.value = true;
    const outcome = await desk.editWhen(props.beat, editsFor(value));
    saving.value = false;
    // 没写进去：打过的字留着
    if (outcome.ok) emit("close");
}
const saveQuote = (): Promise<void> => save({kind: "quote", quote: typed.value.trim(), basis: basis.value});
const onEnter = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    event.preventDefault();
    void save(statement.value);
};
const walk = (by: 1 | -1): void => {
    if (readings.value.length > 0) picked.value = (picked.value + by + readings.value.length) % readings.value.length;
};

onMounted(() => root.value?.querySelector<HTMLElement>("input, button[role='combobox']")?.focus({preventScroll: true}));
</script>

<template>
    <div ref="root" class="tlw" data-tl-when @keydown.esc.stop="emit('close')">
        <ViewSwitch
            size="sm"
            :model-value="mode"
            :options="[
                {value: 'text', label: t('time.when.text'), iconClass: 'i-lucide-message-square-text', testId: 'tl-when-text'},
                {value: 'form', label: t('time.when.form'), iconClass: 'i-lucide-sliders-horizontal', testId: 'tl-when-form'},
            ]"
            :aria-label="t('time.when.mode')"
            full-width
            @update:model-value="(value) => setMode(value as 'text' | 'form')"
        />

        <template v-if="mode === 'text'">
            <Input v-model="typed" size="sm" :placeholder="t('time.when.placeholder')" :aria-label="t('time.when.label')" data-tl-when-input @keydown.enter="onEnter" @keydown.down.prevent="walk(1)" @keydown.up.prevent="walk(-1)" />
            <ul v-if="readings.length > 0" class="tlw-readings" role="radiogroup" :aria-label="t('time.when.readings')">
                <li v-for="(reading, index) in readings" :key="index">
                    <button type="button" role="radio" class="nb-ui-focus-ring-offset" :aria-checked="index === picked" :class="{'is-picked': index === picked}" data-tl-reading @click="picked = index">
                        <span :class="index === picked ? 'i-lucide-circle-dot' : 'i-lucide-circle'" aria-hidden="true" />
                        {{ frame.words.statement(reading) }}
                    </button>
                </li>
            </ul>
            <p v-else-if="typed.trim() !== ''" class="tlw-note" role="status" data-tl-unread>{{ t("time.when.unread") }}</p>
        </template>

        <div v-else class="tlw-form">
            <Select :model-value="form.kind" :options="kindOptions" size="sm" width="100%" :aria-label="t('time.form.kind')" data-tl-form-kind @update:model-value="(value) => (form.kind = value as WhenKind)" />
            <template v-if="form.kind === 'date'">
                <div class="tlw-pair">
                    <Select v-if="(calendar.eras ?? []).length > 0" :model-value="some(form.era)" :options="eraOptions" size="sm" width="100%" :aria-label="t('time.form.era')" @update:model-value="(value) => (form.era = pick(value))" />
                    <label><NumberInput v-model="form.year" size="sm" :aria-label="t('time.form.year')" data-tl-form-year /><span>{{ t("time.form.yearUnit") }}</span></label>
                </div>
                <div class="tlw-pair">
                    <Select :model-value="some(form.month)" :options="monthOptions" size="sm" width="100%" :aria-label="t('time.form.month')" data-tl-form-month @update:model-value="(value) => (form.month = pick(value))" />
                    <label><NumberInput v-model="form.day" size="sm" min="1" :disabled="form.month === ''" :aria-label="t('time.form.day')" data-tl-form-day /><span>{{ t("time.form.dayUnit") }}</span></label>
                </div>
                <div v-if="calendar.unit !== 'day' && form.day !== ''" class="tlw-pair">
                    <Select v-if="(calendar.periods ?? []).length > 0" :model-value="some(form.period)" :options="periodOptions" size="sm" width="100%" :aria-label="t('time.form.period')" data-tl-form-period @update:model-value="(value) => (form.period = pick(value))" />
                    <label v-if="form.period === ''"><NumberInput v-model="form.hour" size="sm" min="0" :max="String(calendar.hoursPerDay - 1)" :aria-label="t('time.form.hour')" /><span>{{ t("time.form.hourUnit") }}</span></label>
                </div>
                <div class="tlw-checks">
                    <Checkbox v-model="form.approx" size="sm" :label="t('time.form.approx')" />
                    <Checkbox v-model="form.uncertain" size="sm" :label="t('time.form.uncertain')" />
                </div>
            </template>
            <template v-if="form.kind === 'after' || form.kind === 'before' || form.kind === 'same'">
                <SearchSelect v-model="form.of" :options="beatOptions" size="sm" :placeholder="t('time.form.of')" :empty-text="t('time.form.noBeat')" :aria-label="t('time.form.of')" data-tl-form-of />
                <Select v-if="form.kind !== 'same'" :model-value="form.edge" :options="edgeOptions" size="sm" width="100%" :aria-label="t('time.form.edge')" @update:model-value="(value) => (form.edge = value as 'start' | 'end')" />
            </template>
            <template v-if="form.kind === 'after' || form.kind === 'before' || form.kind === 'lasts'">
                <Select :model-value="some(form.word)" :options="wordOptions" size="sm" width="100%" :aria-label="t('time.form.word')" @update:model-value="(value) => (form.word = pick(value))" />
                <div v-if="form.word === ''" class="tlw-range">
                    <NumberInput v-model="form.min" size="sm" min="0" :aria-label="t('time.form.min')" data-tl-form-min />
                    <span aria-hidden="true">–</span>
                    <NumberInput v-model="form.max" size="sm" min="0" :placeholder="t('time.form.open')" :aria-label="t('time.form.max')" data-tl-form-max />
                    <Select :model-value="form.unit" :options="unitOptions" size="sm" :aria-label="t('time.form.unit')" @update:model-value="(value) => (form.unit = value as GapUnit)" />
                </div>
            </template>
            <template v-if="form.kind === 'age' || form.kind === 'birth'">
                <SearchSelect v-model="form.who" :options="personOptions" size="sm" :placeholder="t('time.form.who')" :empty-text="t('time.ages.none')" :aria-label="t('time.form.who')" data-tl-form-who />
                <div v-if="form.kind === 'age'" class="tlw-range">
                    <NumberInput v-model="form.ageMin" size="sm" min="0" :aria-label="t('time.form.ageMin')" data-tl-form-age />
                    <span aria-hidden="true">–</span>
                    <NumberInput v-model="form.ageMax" size="sm" min="0" :placeholder="form.ageMin" :aria-label="t('time.form.ageMax')" />
                    <span>{{ t("time.form.ageUnit") }}</span>
                </div>
            </template>
            <Input v-model="form.quote" size="sm" class="tlw-quote" :placeholder="t('time.form.quote')" :aria-label="t('time.form.quote')" data-tl-form-quote />
        </div>

        <!-- 自己这一次写进去的一瞬间也会“不在了”，那不用说 -->
        <p v-if="gone && !saving" class="tlw-gone" role="status" data-tl-when-gone>{{ t("time.when.gone") }}</p>
        <p class="tlw-landing" :class="{'is-wrong': landing?.wrong === true}" role="status" :aria-busy="asking" data-tl-landing>
            <template v-if="landing !== null">{{ landing.text }}</template>
            <template v-else-if="mode === 'form' && !fromFields.ok">{{ t(`time.form.missing.${fromFields.field}`) }}</template>
        </p>
        <div class="tlw-actions">
            <Button size="sm" variant="ghost" @click="emit('close')">{{ t("time.cancel") }}</Button>
            <Button v-if="mode === 'text' && typed.trim() !== ''" size="sm" :variant="readings.length === 0 ? 'primary' : 'ghost'" :loading="saving && readings.length === 0" :disabled="desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" data-tl-save-quote @click="saveQuote">{{ t("time.when.quoteOnly") }}</Button>
            <Button v-if="mode === 'form' || readings.length > 0" size="sm" variant="primary" :loading="saving" :disabled="statement === null || desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" data-tl-save @click="save(statement)">{{ from === null || gone ? t("time.when.add") : t("time.when.change") }}</Button>
        </div>
    </div>
</template>

<style scoped>
.tlw {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 12px;
    border-radius: var(--radius-panel);
    background: var(--tl-paper);
}

.tlw-readings {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.tlw-readings button {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    width: 100%;
    margin: 0;
    padding: 5px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-secondary);
    font: 400 var(--text-sm) / 18px var(--font-ui);
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
}

.tlw-readings button > span {
    flex: none;
    width: 14px;
    height: 14px;
    margin-top: 2px;
}

.tlw-readings button:hover {
    background: var(--bg-hover);
}

.tlw-readings button.is-picked {
    color: var(--text-main);
}

.tlw-readings button.is-picked > span {
    color: var(--accent-main);
}

.tlw-form {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
}

.tlw-pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
    gap: 8px;
}

.tlw-pair label,
.tlw-range {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.tlw-pair label > :first-child,
.tlw-range > :deep(*:not(span)) {
    flex: 1 1 0;
    min-width: 0;
}

.tlw-checks {
    display: flex;
    gap: 16px;
}

.tlw-note,
.tlw-landing {
    min-height: 18px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    overflow-wrap: anywhere;
}

.tlw-gone {
    margin: 0;
    color: var(--status-warning);
    font-size: var(--text-xs);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.tlw-landing.is-wrong {
    color: var(--status-warning);
}

.tlw-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
}
</style>
