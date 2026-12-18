<script setup lang="ts">
/**
 * 人物页的“经历”（docs/specs/plot/author-ui.md 输出 20）：canon 的附加分页。他在场的剧情变更从晚到早，按一拍的章分段；每条写文字与
 * 同时在场的人，“记得原线上的”另带标记；点一条打开变更详情页。数据来自 `experience` 外部列表（一页 50 条）。
 */
import {computed, shallowRef} from "vue";

import type {StoryChangeDraft} from "@notnotype/nb-canon/schema";
import {Button, Field, Input, Popover} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {EntryTabContext} from "nbook/plugins/canon/web/component-views";

import type {AuthorExperienceItem} from "../../core/author/experience";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {chapterIndex, chapterLabel, listOf} from "../labels";
import {pagedNames} from "../page-shell";
import {usePlotText} from "../text";
import ReadFailure from "./ReadFailure.vue";

const props = defineProps<{
    context: EntryTabContext;
    reads: CanonReads;
    client: PlotAuthorClient;
}>();

const text = usePlotText();
const port = useText();
const chaptersRead = props.reads.useRead("chapters", () => ({}));
type Page = AuthorOutputs["experience"];
const list = props.reads.useExternalList<{readonly person: string; readonly position: EntryTabContext["position"]; readonly mode: "actual" | "planned"}, Page>(
    "experience",
    () => ({person: props.context.entry, position: props.context.position, mode: props.context.mode}),
    (input, cursor, limit) => props.client.call("experience", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    50,
);
const chapters = computed(() => chapterIndex(chaptersRead.value?.data?.items));
const data = computed(() => list.state.value?.data);
const names = computed(() => pagedNames(list.state.value));
const nameOf = (id: string): string => names.value[id]?.name ?? id;
/** 同一章挨着的几条是一段（服务已经从晚到早排好）。 */
const sections = computed(() => {
    const result: {chapter: string | null; items: AuthorExperienceItem[]}[] = [];
    for (const item of list.state.value?.items ?? []) {
        const last = result.at(-1);
        if (last !== undefined && last.chapter === item.chapter) last.items.push(item);
        else result.push({chapter: item.chapter, items: [item]});
    }
    return result;
});
const cast = (item: AuthorExperienceItem): string => listOf(item.cast.map((member) => ("who" in member ? nameOf(member.who) : member.label)), text);

/* ---------- 添加暗线拍（没讲、定了、已记账、排在当前线最前，自动把该人物以 role: "present" 写入 cast） ---------- */

const blockedReason = computed(() => {
    if (props.context.mode === "planned") return port.t(text("charGoals.plannedReadOnly"));
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canAddDarkBeat = computed(() => blockedReason.value === "");
const dialogOpen = shallowRef(false);
const beatText = shallowRef("");
const saving = shallowRef(false);
const formError = shallowRef("");

/** 点触发按钮切换浮层；打开时清掉上次的文字与错误，保存进行中不因点外面而关。 */
const onPopoverOpen = (value: boolean): void => {
    if (value) {
        if (!canAddDarkBeat.value) return;
        beatText.value = "";
        formError.value = "";
    } else if (saving.value) {
        return;
    }
    dialogOpen.value = value;
};

const saveDarkBeat = async (): Promise<void> => {
    if (saving.value) return;
    const trimmed = beatText.value.trim();
    if (trimmed === "") {
        formError.value = port.t(text("experience.darkBeatRequired"));
        return;
    }
    saving.value = true;
    formError.value = "";
    try {
        const line = data.value?.line ?? props.context.position.line ?? MAIN_LINE;
        const change: StoryChangeDraft = {
            id: "tmp:dark",
            booked: true,
            text: trimmed,
            at: {edge: "start"},
            ...(line !== MAIN_LINE ? {line} : {}),
            told: [],
            involves: [props.context.entry],
            cast: [{who: props.context.entry, role: "present"}],
            patches: [],
            status: "active",
            by: {kind: "author"},
        };
        const res = await props.reads.write("publish", {
            request: {
                requestId: `exp-dark-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "creative",
                baseVersion: props.reads.version.value ?? props.context.version,
                title: port.t(text("experience.darkBeatCreated", {text: trimmed.slice(0, 24)})),
                puts: [{ref: {kind: "change", id: "tmp:dark"}, after: change}],
            },
        });
        if (!res.ok) {
            formError.value = typeof res.failure.detail === "string" ? res.failure.detail : res.failure.code;
            return;
        }
        dialogOpen.value = false;
    } finally {
        saving.value = false;
    }
};
</script>

<template>
    <div class="flex flex-col gap-4 text-[length:var(--text-sm)]" data-experience>
        <div class="flex items-center justify-end">
            <Popover
                :open="dialogOpen"
                side="bottom"
                align="end"
                :label="text('experience.darkBeatTitle')"
                content-class="w-80 select-text"
                @update:open="onPopoverOpen"
            >
                <template #trigger>
                    <Button size="sm" variant="ghost" :disabled="!canAddDarkBeat" :title="blockedReason || undefined" data-experience-add-prehistory>
                        <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                        {{ text("experience.addDarkBeat") }}
                    </Button>
                </template>
                <div class="flex flex-col gap-2 text-[length:var(--text-xs)]" data-experience-prehistory-dialog>
                    <Field :label="text('experience.darkBeatLabel')">
                        <Input
                            size="sm"
                            :model-value="beatText"
                            :disabled="saving"
                            :placeholder="text('experience.darkBeatPlaceholder')"
                            data-experience-prehistory-input
                            @update:model-value="(value: string) => (beatText = value)"
                        />
                    </Field>
                    <p v-if="formError !== ''" role="alert" class="text-[var(--status-danger)]">{{ formError }}</p>
                    <div class="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="ghost" :disabled="saving" @click="dialogOpen = false">{{ text("charGoals.cancel") }}</Button>
                        <Button size="sm" :disabled="saving" data-experience-prehistory-save @click="saveDarkBeat">{{ text("experience.darkBeatSave") }}</Button>
                    </div>
                </div>
            </Popover>
        </div>
        <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[var(--text-muted)]">{{ text("page.loading") }}</p>
        <template v-else-if="list.state.value.data !== undefined">
            <p v-if="sections.length === 0" class="text-[var(--text-muted)]">{{ text("experience.empty") }}</p>
            <section v-for="(section, index) in sections" :key="`${section.chapter ?? 'untold'}-${index}`">
                <h3 class="mb-1 text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">{{ chapterLabel(section.chapter, chapters, text) }}</h3>
                <ul class="divide-y divide-[var(--divider)]">
                    <li v-for="item in section.items" :key="item.change" class="py-1.5" data-experience-item>
                        <button type="button" class="text-left text-[var(--text-main)] hover:underline" @click="props.context.open({kind: 'change', id: item.change})">{{ item.text }}</button>
                        <span v-if="item.remembered" class="ml-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("experience.remembered") }}</span>
                        <p v-if="item.cast.length > 0" class="text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ text("experience.with", {names: cast(item)}) }}</p>
                    </li>
                </ul>
            </section>
            <Button v-if="list.state.value.more" size="sm" variant="ghost" @click="list.more()">{{ text("experience.earlier") }}</Button>
            <p v-if="(data?.uncast ?? 0) > 0" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("experience.uncast", {count: data?.uncast ?? 0}) }}</p>
        </template>
        <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
        <ReadFailure v-if="list.state.value?.error" :failure="list.state.value.error" @retry="props.reads.retry()" />
    </div>
</template>
