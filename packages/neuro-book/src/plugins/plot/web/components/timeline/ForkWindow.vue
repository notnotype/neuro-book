<script setup lang="ts">
/** 建分叉与改分叉（同名 .md）：从哪一拍分、是哪一种、回溯倒回多久与带着什么；建的时候挑父线上还没讲的拍抄成子线的设想。 */
import {computed, ref, shallowRef, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {GapSpec, GapUnit} from "@notnotype/nb-time";
import {Button, Checkbox, ChoiceGroup, Field, FloatingWindow, Input, NumberInput, SearchSelect, Select} from "@notnotype/nb-ui/components";

import type {CreateForkCommand, UpdateForkCommand} from "../../../core/beats/beats";
import type {WorldLineSummary} from "../../beats/canon-bridge";
import {useHubWindow} from "../../hub-pane";
import {useCarryFields} from "../../timeline/carry";
import {landingOf} from "../../timeline/day-layout";
import type {TimelineDesk} from "../../timeline/desk";
import {LINE_ICONS} from "../../timeline/line-look";
import {placedBound, sequenceOf} from "../../timeline/read";

const props = defineProps<{desk: TimelineDesk}>();
const {desk} = props;
const t = desk.text;

type LineType = WorldLineSummary["type"];
const NONE = "none";
const TYPES: readonly LineType[] = ["rollback", "branch", "dream", "if"];
const blank = () => ({name: "", type: "branch" as LineType, cut: "", trigger: "", word: NONE, min: "", max: "", unit: "day" as GapUnit, who: "", end: "continue" as "continue" | "return" | "stop", endAt: ""});
const form = ref(blank());
/** 打开时填好的样子；改的时候没动过的字段不写，别处同时改的留着。 */
const opened = shallowRef(blank());
const touched = (...keys: readonly (keyof ReturnType<typeof blank>)[]): boolean => keys.some((key) => form.value[key] !== opened.value[key]);
/** 作者挑的“带过去的值”；null 是照字段的声明。改分叉时一打开就是存着的那几样。 */
const carried = shallowRef<ReadonlySet<string> | null>(null);
const openedCarry = shallowRef<ReadonlySet<string> | null>(null);
const copied = shallowRef<ReadonlySet<string>>(new Set());
const saving = ref(false);
const tried = ref(false);
const error = ref("");

const target = computed(() => desk.fork.value);
const editing = computed(() => (target.value?.kind === "edit" ? desk.summaryOf(target.value.line) : null));
/** 建在哪条线上：打开时看的那条，中途换线不跟着变。 */
const parent = ref<string>(MAIN_LINE);

watch(target, (now) => {
    if (now === null) return;
    tried.value = false;
    error.value = "";
    copied.value = new Set();
    const line = editing.value;
    if (line === null) {
        parent.value = desk.line.value;
        const create = now.kind === "create" ? now : null;
        form.value = {...blank(), type: create?.trigger != null ? "rollback" : "branch", cut: create?.cut ?? "", trigger: create?.trigger ?? ""};
        carried.value = null;
        openedCarry.value = null;
    } else {
        parent.value = line.parent;
        const back = line.back;
        form.value = {
            name: line.name, type: line.type, cut: line.cut, trigger: line.trigger ?? "", who: line.who ?? "", end: line.end ?? "continue", endAt: line.endAt ?? "",
            word: back !== undefined && "word" in back ? back.word : NONE,
            min: back === undefined || "word" in back ? "" : String(back.min ?? 0),
            max: back === undefined || "word" in back || back.max === undefined ? "" : String(back.max),
            unit: back === undefined || "word" in back ? "day" : back.unit,
        };
        carried.value = new Set((line.carry ?? []).filter((address) => address.entry === line.who).map((address) => address.path));
        openedCarry.value = carried.value;
    }
    opened.value = {...form.value};
}, {immediate: true});

const texts = computed(() => new Map((desk.snapshot.value?.changes ?? []).map((change) => [change.id, change.text] as const)));
const optionsOf = (ids: readonly string[]) => ids.map((id) => ({value: id, label: texts.value.get(id) ?? id}));
const parentOrder = computed(() => (target.value === null ? [] : sequenceOf(desk.store, parent.value).map((change) => change.id)));
const cutOptions = computed(() => optionsOf(parentOrder.value));
const triggerOptions = computed(() => optionsOf(form.value.cut === "" ? parentOrder.value : parentOrder.value.slice(parentOrder.value.indexOf(form.value.cut) + 1)));
const endOptions = computed(() => (editing.value === null ? [] : optionsOf(sequenceOf(desk.store, editing.value.id).map((change) => change.id))));
const typeOptions = TYPES.map((value) => ({value, label: t(`time.fork.type.${value}`), iconClass: LINE_ICONS[value], testId: `tl-fork-${value}`}));
const people = computed(() => [{value: NONE, label: t("time.fork.nobody")}, ...desk.people.value.map((entry) => ({value: entry.id, label: entry.name}))]);
const calendar = computed(() => desk.snapshot.value!.calendar);
const UNITS: readonly GapUnit[] = ["minute", "hour", "day", "month", "year"];
const unitOptions = computed(() => UNITS.slice(calendar.value.unit === "minute" ? 0 : calendar.value.unit === "hour" ? 1 : 2).map((value) => ({value, label: t(`time.unitName.${value}`)})));
const wordOptions = computed(() => [{value: NONE, label: t("time.form.number")}, ...Object.keys(desk.snapshot.value!.fuzzy.words).map((word) => ({value: word, label: desk.frame.value?.words.gap({word}) ?? word}))]);
const endingOptions = (["continue", "return", "stop"] as const).map((value) => ({value, label: t(`time.fork.end.${value}`)}));

const rollback = computed(() => form.value.type === "rollback");
const back = computed<GapSpec | null | "wrong">(() => {
    const {word, min, max, unit} = form.value;
    if (!rollback.value) return null;
    // 存着的可以只有下限，两个数格写不全：没动过就用原来那一份
    if (editing.value !== null && !touched("word", "min", "max", "unit")) return editing.value.back ?? null;
    if (word !== NONE) return {word};
    if (min === "" && max === "") return null;
    const low = Number(min === "" ? max : min);
    const high = max === "" ? low : Number(max);
    return Number.isInteger(low) && Number.isInteger(high) && low >= 0 && high >= low ? {min: low, max: high, unit} : "wrong";
});

/* ---------- 带过去的值 ---------- */
const who = computed(() => (target.value !== null && rollback.value && form.value.who !== "" ? form.value.who : null));
const fields = useCarryFields(desk.reads, () => who.value);
const carry = computed<ReadonlySet<string>>(() => carried.value ?? new Set(fields.value.filter((field) => field.kept).map((field) => field.path)));
const toggle = (set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
};
const chooseWho = (value: string): void => {
    form.value.who = value === NONE ? "" : value;
    // 存着的里面有这个人的就接着用，没有的照字段的声明
    const saved = (editing.value?.carry ?? []).filter((address) => address.entry === form.value.who).map((address) => address.path);
    carried.value = editing.value === null || (saved.length === 0 && form.value.who !== opened.value.who) ? null : new Set(saved);
};
const sameSet = (a: ReadonlySet<string> | null, b: ReadonlySet<string> | null): boolean => a === b || (a !== null && b !== null && a.size === b.size && [...a].every((path) => b.has(path)));
const carryTouched = computed(() => !sameSet(carried.value, openedCarry.value));
/**
 * 改分叉时写哪些带过去的值。没动过是 `undefined`，内核里存着的不变；全部去掉是空列表，不能给 null：没有 `carry` 的分叉内核会照字段的
 * 声明再补上。窗口只列“谁”这个人的几样，别的条目的（Agent 写的）原样带回去。
 */
const carryToSave = (line: WorldLineSummary): UpdateForkCommand["carry"] => {
    if (!rollback.value) return line.type === "rollback" ? [] : undefined;
    if (!touched("who") && !carryTouched.value) return undefined;
    const others = (line.carry ?? []).filter((address) => address.entry !== line.who && address.entry !== who.value);
    if (who.value === null) return others;
    // 换了人、又没挑过：交给内核照声明补；有别的条目的要一起写时只能逐条写
    if (carried.value === null && others.length === 0) return null;
    return [...others, ...[...carry.value].map((path) => ({entry: who.value!, path}))];
};

/* ---------- 倒回到哪儿 ---------- */
const landing = computed(() => {
    const now = desk.frame.value;
    const rows = now?.read.lines[parent.value]?.rows;
    if (now === null || now === undefined || rows === undefined || !rollback.value || form.value.trigger === "" || back.value === null || back.value === "wrong") return null;
    const boundOf = (id: string) => placedBound(rows.find((row) => row.change === id)?.start);
    const at = landingOf(now.compiled, now.snapshot.fuzzy, boundOf(form.value.trigger), back.value);
    if (at === null) return {text: t("time.fork.landingUnknown"), late: false};
    const cut = boundOf(form.value.cut);
    const late = cut !== null && cut.lo > at.hi;
    const time = now.words.range(at.lo, at.hi, desk.naming.value);
    return {text: late ? t("time.fork.landingLate", {time, beat: now.words.beatName(form.value.cut, 14)}) : t("time.fork.landing", {time}), late};
});

/* ---------- 父线上还没讲的 ---------- */
const command = computed<Omit<CreateForkCommand, "copyBeatIds"> | null>(() => {
    const now = form.value;
    if (target.value?.kind !== "create" || now.cut === "" || back.value === "wrong" || (rollback.value && now.trigger === "")) return null;
    const name = now.name.trim() === "" ? t(`time.fork.type.${now.type}`) : now.name.trim();
    return {
        text: t("time.fork.text", {type: t(`time.fork.type.${now.type}`), name}), name, parent: parent.value, cut: now.cut, type: now.type,
        ...(rollback.value ? {trigger: now.trigger} : {}),
        ...(who.value === null ? {} : {who: who.value}),
        ...(back.value === null ? {} : {back: back.value as NonNullable<CreateForkCommand["back"]>}),
        ...(who.value === null || carried.value === null ? {} : {carry: [...carried.value].map((path) => ({entry: who.value!, path}))}),
    };
});
const untold = shallowRef<readonly string[]>([]);
const refused = ref(false);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
watch([() => (command.value === null ? "" : JSON.stringify([command.value.cut, command.value.type, command.value.trigger, command.value.back, command.value.who])), () => desk.snapshot.value?.version], ([key]) => {
    clearTimeout(timer);
    const mine = ++asked;
    if (key === "") {
        untold.value = [];
        refused.value = false;
        return;
    }
    timer = setTimeout(async () => {
        const result = await desk.untoldFor(command.value!);
        if (mine !== asked) return;
        untold.value = result.ok ? result.untold : [];
        refused.value = !result.ok;
        copied.value = new Set([...copied.value].filter((id) => untold.value.includes(id)));
    }, 200);
}, {immediate: true});

/** 从对账里来的只为改倒回多久：焦点直接落在那一格（输出 10）。写数的落在数上，用词的落在选词上。 */
const initialFocus = computed(() => (target.value?.kind === "edit" && target.value.focus === "back" ? `[data-tl-fork-back] ${opened.value.word === NONE ? "input" : "button"}` : undefined));

/* ---------- 写 ---------- */
const missing = computed(() => {
    const now = form.value;
    if (now.name.trim() === "") return "name";
    if (now.cut === "") return "cut";
    if (rollback.value && now.trigger === "") return "trigger";
    if (back.value === "wrong") return "back";
    return editing.value !== null && now.end !== "continue" && now.endAt === "" ? "endAt" : null;
});
const status = computed(() => (error.value !== "" ? error.value : tried.value && missing.value !== null ? t(`time.fork.missing.${missing.value}`) : ""));
const dirty = computed(() => target.value !== null && (JSON.stringify(form.value) !== JSON.stringify(opened.value) || carryTouched.value || copied.value.size > 0));
const shown = useHubWindow({tab: "timeline", open: () => target.value !== null, dirty: () => dirty.value || saving.value, close: () => (desk.fork.value = null)});
async function save(): Promise<void> {
    tried.value = true;
    error.value = "";
    if (missing.value !== null || saving.value || desk.blocked.value !== null) return;
    saving.value = true;
    const line = editing.value;
    const now = form.value;
    const outcome = line === null
        ? await desk.createFork({...command.value!, copyBeatIds: [...copied.value]})
        : await desk.updateFork(line.parent, {
            fork: line.fork, name: now.name.trim(), type: now.type,
            // 别的种类也可以有“谁”，这里不列出来就不动它；只有从回溯换走时，和触发处、带过去的值一起去掉
            who: rollback.value ? (touched("who") ? who.value : undefined) : line.type === "rollback" ? null : undefined,
            trigger: rollback.value ? now.trigger : null,
            back: rollback.value && line.type === "rollback" && !touched("word", "min", "max", "unit") ? undefined : back.value as never,
            carry: carryToSave(line),
            end: now.end, endAt: now.end === "continue" ? null : now.endAt,
        });
    saving.value = false;
    if (outcome.ok) desk.fork.value = null;
    else error.value = outcome.reason;
}
</script>

<template>
    <FloatingWindow :open="shown" :title="editing === null ? t('time.fork.create') : t('time.fork.edit')" :busy="saving" :dirty="dirty" :initial-focus="initialFocus" @update:open="(open: boolean) => { if (!open) desk.fork.value = null; }">
        <form v-if="target !== null" class="tlf" data-tl-fork @submit.prevent="save">
            <ChoiceGroup
                :model-value="form.type"
                :options="typeOptions"
                :aria-label="t('time.fork.kind')"
                full-width
                class="max-[420px]:grid-flow-row max-[420px]:grid-cols-2"
                item-class="px-2.5"
                :disabled="saving"
                @update:model-value="(value) => (form.type = value as LineType)"
            />
            <Field size="sm" :label="t('time.fork.name')" :error="tried && missing === 'name' ? t('time.fork.missing.name') : ''" required>
                <Input v-model="form.name" :autofocus="initialFocus === undefined" :disabled="saving" data-tl-fork-name />
            </Field>
            <Field size="sm" :label="t('time.fork.cut')" :error="tried && missing === 'cut' ? t('time.fork.missing.cut') : ''" :required="editing === null">
                <SearchSelect v-if="editing === null" v-model="form.cut" :options="cutOptions" :placeholder="t('time.form.of')" :empty-text="t('time.form.noBeat')" :disabled="saving" data-tl-fork-cut />
                <p v-else class="tlf-fixed">{{ texts.get(form.cut) }}</p>
            </Field>
            <template v-if="rollback">
                <Field size="sm" :label="t('time.fork.trigger')" :error="tried && missing === 'trigger' ? t('time.fork.missing.trigger') : ''" required>
                    <SearchSelect v-model="form.trigger" :options="triggerOptions" :placeholder="t('time.form.of')" :empty-text="t('time.form.noBeat')" :disabled="saving" data-tl-fork-trigger />
                </Field>
                <Field size="sm" group :label="t('time.fork.back')" :error="tried && missing === 'back' ? t('time.fork.missing.back') : ''">
                    <div class="tlf-back" data-tl-fork-back>
                        <Select v-model="form.word" :options="wordOptions" width="100%" :disabled="saving" :aria-label="t('time.form.word')" />
                        <template v-if="form.word === NONE">
                            <NumberInput v-model="form.min" min="0" :disabled="saving" :aria-label="t('time.form.min')" />
                            <span aria-hidden="true">–</span>
                            <NumberInput v-model="form.max" min="0" :placeholder="form.min" :disabled="saving" :aria-label="t('time.form.max')" />
                            <Select :model-value="form.unit" :options="unitOptions" :disabled="saving" :aria-label="t('time.form.unit')" @update:model-value="(value) => (form.unit = value as GapUnit)" />
                        </template>
                    </div>
                </Field>
                <p v-if="landing !== null" class="tlf-landing" :class="{'is-late': landing.late}" role="status" data-tl-fork-landing>{{ landing.text }}</p>
                <Field size="sm" :label="t('time.fork.who')">
                    <SearchSelect :model-value="form.who === '' ? NONE : form.who" :options="people" :empty-text="t('time.ages.none')" :disabled="saving" data-tl-fork-who @update:model-value="(value) => chooseWho(value as string)" />
                </Field>
                <fieldset v-if="who !== null && fields.length > 0" class="tlf-set" data-tl-fork-carry>
                    <legend>{{ t("time.fork.carry") }}</legend>
                    <div class="tlf-carry"><Checkbox v-for="field in fields" :key="field.path" size="sm" :label="field.label" :model-value="carry.has(field.path)" :disabled="saving" @update:model-value="(on: boolean) => (carried = toggle(carry, field.path, on))" /></div>
                </fieldset>
            </template>

            <template v-if="editing !== null">
                <Field size="sm" group :label="t('time.fork.ending')">
                    <ChoiceGroup
                        :model-value="form.end"
                        :options="endingOptions"
                        full-width
                        item-class="px-2.5"
                        :disabled="saving"
                        data-tl-fork-end
                        @update:model-value="(value) => (form.end = value as typeof form.end)"
                    />
                </Field>
                <Field v-if="form.end !== 'continue'" size="sm" :label="t('time.fork.endAt')" :error="tried && missing === 'endAt' ? t('time.fork.missing.endAt') : ''" required>
                    <SearchSelect v-model="form.endAt" :options="endOptions" :placeholder="t('time.form.of')" :empty-text="t('time.form.noBeat')" :disabled="saving" data-tl-fork-end-at />
                </Field>
            </template>
            <fieldset v-else-if="untold.length > 0" class="tlf-set" data-tl-fork-untold>
                <legend>{{ t("time.fork.untold", {count: untold.length}) }}</legend>
                <div class="tlf-untold"><Checkbox v-for="id in untold" :key="id" size="sm" :label="texts.get(id) ?? id" :model-value="copied.has(id)" :disabled="saving" :data-tl-fork-copy="id" @update:model-value="(on: boolean) => (copied = toggle(copied, id, on))" /></div>
            </fieldset>
            <p v-if="refused && editing === null" class="tlf-landing is-late" role="status">{{ t("time.fork.refused") }}</p>
        </form>
        <template #status><span class="tlf-status" role="alert">{{ status }}</span></template>
        <template #footer="{cancel, fillsRow}">
            <Button variant="ghost" :class="{'flex-1': fillsRow}" :disabled="saving" @click="cancel()">{{ t("time.cancel") }}</Button>
            <Button variant="primary" :class="{'flex-1': fillsRow}" :loading="saving" :disabled="desk.blocked.value !== null" data-tl-fork-save @click="save">{{ editing === null ? t("time.fork.submit") : t("time.fork.save") }}</Button>
        </template>
    </FloatingWindow>
</template>

<!-- 窗口画在组件树之外，scoped 选不到里面 -->
<style>
.tlf {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
}

.tlf-fixed,
.tlf-landing {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 20px;
}

.tlf-landing {
    margin-top: -8px;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.tlf-landing.is-late {
    color: var(--status-warning);
}

.tlf-back {
    display: grid;
    /* 数字格两边各有一个加减按钮，和选词的那一格挤在一行就写不下数 */
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) minmax(5.5em, auto);
    align-items: center;
    gap: 6px;
}

.tlf-back > :first-child {
    grid-column: 1 / -1;
}

.tlf-set {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
}

.tlf-set legend {
    margin-bottom: 4px;
    padding: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
}

.tlf-carry {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
}

.tlf-untold {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    max-height: 180px;
    overflow-y: auto;
}

.tlf-status {
    color: var(--status-danger);
    font-size: var(--text-xs);
}
</style>
