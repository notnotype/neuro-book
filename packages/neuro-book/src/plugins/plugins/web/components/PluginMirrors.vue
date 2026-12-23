<script setup lang="ts">
/**
 * “下载镜像”一组（同名 .md）：一条一行，原地址的开头换成镜像的地址。整张表是一个设置项，所以有一条没写完或写错时整张都先不写，
 * 改好再一起写。
 */
import {MAX_MIRROR_TEXT, MAX_MIRRORS, mirrorProblem} from "@notnotype/nb-plugin-format/marketplace";
import type {Mirror} from "@notnotype/nb-plugin-format/marketplace";
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, ref, watch} from "vue";

import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import {settingsRowState} from "nbook/ui/settings/row-state";
import {settingWriter} from "nbook/ui/settings/setting-write";
import type {SettingWriteContext} from "nbook/ui/settings/setting-write";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {mirrorsSetting} from "../../shared/settings";
import {usePluginsText} from "../text";

const props = defineProps<{
    context: SettingWriteContext;
    settings: SettingsService;
}>();

const text = usePluginsText();
const writer = settingWriter(props.context, props.settings, useText());

const state = computed(() => settingsRowState(props.settings.inspect(mirrorsSetting as SettingDefinition<unknown>), ["user"], props.context.layer.value));
const disabled = computed(() => state.value.kind !== "edit" || state.value.blocked);
const saved = computed(() => props.settings.get(mirrorsSetting) as ReadonlyArray<Mirror>);

interface Draft {
    readonly key: number;
    from: string;
    to: string;
}
let serial = 0;
const draftOf = (mirror: Mirror): Draft => ({key: (serial += 1), from: mirror.from, to: mirror.to});
const drafts = ref<Draft[]>(saved.value.map(draftOf));
/** 哪一条不对、为什么；只在离开这一条之后写，正在填时不催。 */
const problem = ref<{readonly key: number; readonly text: string} | null>(null);

const filled = (draft: Draft): Mirror => ({from: draft.from.trim(), to: draft.to.trim()});
const blank = (draft: Draft): boolean => draft.from.trim() === "" && draft.to.trim() === "";
const same = (a: ReadonlyArray<Mirror>, b: ReadonlyArray<Mirror>): boolean => a.length === b.length && a.every((mirror, index) => mirror.from === b[index]!.from && mirror.to === b[index]!.to);

// 存着的表从别处变了（另一个窗口、设置文件）：换成新的。自己写下的那一份内容相同，草稿与焦点不动。
watch(saved, (next) => {
    if (same(next, drafts.value.filter((draft) => !blank(draft)).map(filled))) return;
    drafts.value = next.map(draftOf);
    problem.value = null;
});

function problemOf(draft: Draft): string | null {
    const mirror = filled(draft);
    if (mirror.from === "" || mirror.to === "") return text("mirrors.incomplete");
    return mirrorProblem(mirror) === null ? null : text("mirrors.invalid");
}

async function commit(): Promise<void> {
    const rows = drafts.value.filter((draft) => !blank(draft));
    const bad = rows.find((draft) => problemOf(draft) !== null);
    problem.value = bad === undefined ? null : {key: bad.key, text: problemOf(bad)!};
    if (bad !== undefined || same(rows.map(filled), saved.value)) return;
    await writer.write(mirrorsSetting, rows.map(filled));
}

/** 焦点离开这一条才算写完：从左格到右格不算。 */
function onFocusOut(event: FocusEvent): void {
    if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    void commit();
}

const rows = ref<HTMLElement | null>(null);
async function add(): Promise<void> {
    drafts.value = [...drafts.value, draftOf({from: "", to: ""})];
    await nextTick();
    [...rows.value?.querySelectorAll<HTMLInputElement>("input[data-plugin-mirror-from], [data-plugin-mirror-from] input") ?? []].at(-1)?.focus();
}

function remove(key: number): void {
    drafts.value = drafts.value.filter((draft) => draft.key !== key);
    void commit();
}
</script>

<template>
    <SettingsGroup :title="text('mirrors.title')" :data-settings-item="mirrorsSetting.key" data-plugin-mirrors>
        <template #actions>
            <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="disabled || drafts.length >= MAX_MIRRORS" data-plugin-mirror-add @click="add">{{ text("mirrors.add") }}</Button>
        </template>
        <div ref="rows" class="plugin-mirrors">
            <div v-for="draft in drafts" :key="draft.key" class="plugin-mirrors__item" data-plugin-mirror @focusout="onFocusOut" @keydown.enter="commit">
                <div class="plugin-mirrors__row">
                    <Input v-model="draft.from" class="plugin-mirrors__box" :disabled="disabled" :maxlength="MAX_MIRROR_TEXT" placeholder="https://github.com/" :aria-label="text('settings.mirrors.fields.from')" data-plugin-mirror-from />
                    <span class="i-lucide-arrow-right plugin-mirrors__arrow" aria-hidden="true" />
                    <Input v-model="draft.to" class="plugin-mirrors__box" :disabled="disabled" :maxlength="MAX_MIRROR_TEXT" :invalid="problem?.key === draft.key" placeholder="https://" :aria-label="text('settings.mirrors.fields.to')" data-plugin-mirror-to />
                    <IconButton size="sm" icon-class="i-lucide-x" :disabled="disabled" :aria-label="text('mirrors.remove', {from: draft.from})" data-plugin-mirror-remove @click="remove(draft.key)" />
                </div>
                <p v-if="problem?.key === draft.key" class="plugin-mirrors__problem" role="alert">{{ problem.text }}</p>
            </div>
            <p class="plugin-mirrors__note">{{ text("mirrors.note") }}</p>
        </div>
    </SettingsGroup>
</template>

<style scoped>
.plugin-mirrors {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding-block: var(--space-5);
}

.plugin-mirrors__row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.plugin-mirrors__box {
    min-width: 0;
    flex: 1;
}

.plugin-mirrors__arrow {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
}

.plugin-mirrors__problem,
.plugin-mirrors__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.plugin-mirrors__problem {
    margin-top: var(--space-2);
    color: var(--status-danger);
}

@container (max-width: 480px) {
    .plugin-mirrors__row {
        flex-wrap: wrap;
    }

    .plugin-mirrors__box {
        flex: 1 0 100%;
    }

    .plugin-mirrors__arrow {
        rotate: 90deg;
    }
}
</style>
