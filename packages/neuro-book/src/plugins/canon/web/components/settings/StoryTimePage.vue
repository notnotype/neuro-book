<script setup lang="ts">
/** 设置窗口“作品”页里的“故事时间”（同名 .md）：历法、故事的第 1 天、模糊的词各算多久，都是这一本书自己的。 */
import {DEFAULT_FUZZY} from "@notnotype/nb-time";
import {Button, FloatingWindow, Input, Textarea} from "@notnotype/nb-ui/components";
import {computed, ref, shallowRef, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {shownIn} from "nbook/ui/settings/row-state";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {canonSettings} from "../../../shared/settings";
import {dayOneText, ownWords, readCalendarSource, readDayOne, readWordsSource, storyCalendar} from "../../story-time";
import type {SourceReading} from "../../story-time";
import {useCanonText} from "../../text";

defineOptions({name: "StoryTimePage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const text = useCanonText();
const {calendar: calendarSetting, dayOne: dayOneSetting, fuzzyWords: wordsSetting} = canonSettings.settings;

const layer = computed(() => props.context.layer.value);
const calendar = computed(() => storyCalendar(shownIn(props.settings, calendarSetting, layer.value)));
const calendarLabel = computed(() => {
    const shown = calendar.value;
    if (shown.kind === "broken") return text("storyTime.calendarBroken");
    return shown.kind === "gregorian" ? text("storyTime.gregorian") : text("storyTime.ownCalendar", {months: shown.calendar.months.length});
});
const wordsLabel = (value: unknown): string => {
    const count = ownWords(value);
    return count === 0 ? text("storyTime.builtinWords") : text("storyTime.ownWords", {words: count});
};

/** 第 1 天：写的字先留在草稿里，离开输入框时读得出才存；读不出就留着字、标出来。 */
const storedDay = computed(() => shownIn(props.settings, dayOneSetting, layer.value) as unknown);
const day = ref("");
const dayWrong = ref(false);
watch([storedDay, () => calendar.value.calendar], () => {
    day.value = dayOneText(storedDay.value, calendar.value.calendar);
    // 换了历法以后，原来那一天可能已经不在历法里。
    dayWrong.value = storedDay.value !== null && day.value === "";
}, {immediate: true});

async function commitDay(write: (value: Record<string, unknown> | null) => Promise<boolean>): Promise<void> {
    if (day.value.trim() === dayOneText(storedDay.value, calendar.value.calendar)) {
        if (day.value.trim() !== "") dayWrong.value = false;
        return;
    }
    const read = readDayOne(day.value, calendar.value.calendar);
    dayWrong.value = read === undefined;
    if (read === undefined) return;
    if (!await write(read)) day.value = dayOneText(storedDay.value, calendar.value.calendar);
}

/** 改历法、改词表共用的窗口：里面是这一项存着的原文，合法才存。 */
interface Editing {
    readonly subject: "calendar" | "words";
    readonly initial: string;
    readonly read: (source: string) => SourceReading;
    readonly write: (value: Record<string, unknown>) => Promise<boolean>;
}
const editing = shallowRef<Editing | null>(null);
/** 退场时窗口里的标题还要在，所以开合另记，内容留到下次打开再换。 */
const open = ref(false);
const source = ref("");
const problem = ref("");
const saving = ref(false);
watch(source, () => {
    problem.value = "";
});
watch(layer, () => {
    open.value = false;
});

function edit(subject: Editing["subject"], value: unknown, write: Editing["write"]): void {
    const initial = JSON.stringify(value ?? (subject === "calendar" ? calendar.value.calendar : DEFAULT_FUZZY), null, 2);
    editing.value = {subject, initial, write, read: subject === "calendar" ? readCalendarSource : (written) => readWordsSource(written, calendar.value.calendar)};
    source.value = initial;
    problem.value = "";
    open.value = true;
}

async function save(): Promise<void> {
    const current = editing.value;
    if (current === null || saving.value) return;
    const read = current.read(source.value);
    if (!read.ok) {
        problem.value = text("storyTime.wrong", {problem: read.problem});
        return;
    }
    saving.value = true;
    const saved = await current.write(read.value);
    saving.value = false;
    if (saved) open.value = false;
}
</script>

<template>
    <SettingsGroup data-story-time>
        <SettingsFieldRow :context="context" :settings="settings" :setting="calendarSetting">
            <template #default="{value, write, disabled, describedby}">
                <span class="story-time__value" :data-wrong="calendar.kind === 'broken' ? '' : undefined" data-story-calendar>{{ calendarLabel }}</span>
                <Button size="sm" variant="secondary" :disabled="disabled" :aria-describedby="describedby" data-story-calendar-edit @click="edit('calendar', value, write)">{{ text("storyTime.editCalendar") }}</Button>
            </template>
            <template v-if="calendar.kind === 'broken'" #below><p class="story-time__problem" data-story-calendar-problem>{{ calendar.problem }}</p></template>
        </SettingsFieldRow>
        <SettingsFieldRow :context="context" :settings="settings" :setting="dayOneSetting">
            <template #default="{id, write, disabled, labelId, describedby}">
                <Input
                    :id="id"
                    v-model="day"
                    size="sm"
                    class="story-time__day"
                    :placeholder="text('storyTime.dayPlaceholder')"
                    :disabled="disabled"
                    :invalid="dayWrong"
                    :aria-labelledby="labelId"
                    :aria-describedby="describedby"
                    data-story-day-one
                    @blur="commitDay(write)"
                    @keydown.enter="(event: KeyboardEvent) => { if (!event.isComposing) void commitDay(write); }"
                />
            </template>
            <template v-if="dayWrong" #below><p class="story-time__problem" role="status" data-story-day-one-problem>{{ text("storyTime.dayWrong") }}</p></template>
        </SettingsFieldRow>
        <SettingsFieldRow :context="context" :settings="settings" :setting="wordsSetting">
            <template #default="{value, write, disabled, describedby}">
                <span class="story-time__value" data-story-words>{{ wordsLabel(value) }}</span>
                <Button size="sm" variant="secondary" :disabled="disabled" :aria-describedby="describedby" data-story-words-edit @click="edit('words', value, write)">{{ text("storyTime.editWords") }}</Button>
            </template>
        </SettingsFieldRow>
    </SettingsGroup>

    <FloatingWindow
        :open="open"
        size="md"
        :title="editing?.subject === 'words' ? text('storyTime.wordsTitle') : text('storyTime.calendarTitle')"
        closable
        show-cancel
        :cancel-label="text('storyTime.cancel')"
        :confirm-label="text('storyTime.save')"
        :dirty="editing !== null && source !== editing.initial"
        :busy="saving"
        :status="problem"
        data-story-time-window
        @update:open="(value: boolean) => (open = value)"
        @confirm="save"
    >
        <Textarea v-model="source" class="story-time__source" :rows="18" :invalid="problem !== ''" spellcheck="false" autofocus :aria-label="editing?.subject === 'words' ? text('storyTime.wordsTitle') : text('storyTime.calendarTitle')" data-story-time-source />
    </FloatingWindow>
</template>

<style scoped>
.story-time__value {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.story-time__value[data-wrong] {
    color: var(--status-danger);
}

.story-time__day {
    width: 180px;
}

.story-time__problem {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
    overflow-wrap: anywhere;
}

.story-time__source :deep(textarea) {
    font-family: var(--font-mono);
}
</style>
