<script setup lang="ts">
/** 设置窗口“作品”页里的“故事时间”（同名 .md）：历法、故事的第 1 天、模糊的词各算多久，都是这一本书自己的。 */
import {Button, FloatingWindow, Input} from "@notnotype/nb-ui/components";
import {computed, ref, shallowRef, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {shownIn} from "nbook/ui/settings/row-state";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {canonSettings} from "../../../shared/settings";
import type {CalendarWorld} from "../../calendar-world";
import {dayOneText, ownWords, readDayOne, storyCalendar} from "../../story-time";
import {useCanonText} from "../../text";
import CalendarEditor from "../calendar/CalendarEditor.vue";

defineOptions({name: "StoryTimePage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    /** 算改历法会影响哪几句；没有时照样能改。 */
    world?: CalendarWorld | null;
}>(), {world: null});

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

/** 改历法与改词都开同一个窗口：三项一起改、一起存（docs/specs/plot/timeline-worldlines-ui.md 输出 21）。 */
const open = ref(false);
const dirty = ref(false);
/** 刚存过的那一次怎样改回去；再存一次或改回去以后就没有了。 */
const undo = shallowRef<(() => Promise<string | null>) | null>(null);
const undone = ref("");
watch(layer, () => {
    open.value = false;
    undo.value = null;
});
const onSaved = (back: () => Promise<string | null>): void => {
    undo.value = back;
    undone.value = "";
    dirty.value = false;
    open.value = false;
};
async function goBack(): Promise<void> {
    const back = undo.value;
    undo.value = null;
    undone.value = (await back?.()) ?? "";
}
</script>

<template>
    <SettingsGroup data-story-time>
        <SettingsFieldRow :context="context" :settings="settings" :setting="calendarSetting">
            <template #default="{disabled, describedby}">
                <span class="story-time__value" :data-wrong="calendar.kind === 'broken' ? '' : undefined" data-story-calendar>{{ calendarLabel }}</span>
                <Button size="sm" variant="secondary" :disabled="disabled" :aria-describedby="describedby" data-story-calendar-edit @click="open = true">{{ text("storyTime.editCalendar") }}</Button>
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
            <template #default="{value, disabled, describedby}">
                <span class="story-time__value" data-story-words>{{ wordsLabel(value) }}</span>
                <Button size="sm" variant="secondary" :disabled="disabled" :aria-describedby="describedby" data-story-words-edit @click="open = true">{{ text("storyTime.editWords") }}</Button>
            </template>
        </SettingsFieldRow>
    </SettingsGroup>

    <p v-if="undo !== null || undone !== ''" class="story-time__undo" role="status" data-story-time-undo>
        {{ undone === "" ? text("storyTime.saved") : undone }}
        <Button v-if="undo !== null" size="xs" variant="ghost" @click="goBack">{{ text("storyTime.undo") }}</Button>
    </p>

    <FloatingWindow :open="open" :title="text('storyTime.edit.title')" closable width="1080px" height="760px" :dirty="dirty" flush body-class="story-time-window" data-story-time-window @update:open="(value: boolean) => (open = value)">
        <CalendarEditor v-if="open" :settings="settings" :world="world" @close="open = false" @saved="onSaved" @update:dirty="(value: boolean) => (dirty = value)" />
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

.story-time__undo {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 0 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

</style>

<!-- 窗口画在组件树之外，scoped 选不到它的正文 -->
<style>
.story-time-window {
    display: flex;
    flex-direction: column;
}

.story-time-window > .cal {
    flex: 1 1 0;
}
</style>
