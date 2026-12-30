<script setup lang="ts">
import {Button, Checkbox, ChoiceGroup, Collapsible, Field, FloatingWindow, IconButton, Input, Switch, Textarea} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {computed, ref, shallowRef, useId, useTemplateRef, watch} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";
import type {GameView, RuleTrial} from "../../shared/contracts";
import {ALIASES_MAX, PATTERN_MAX, PRESETS, REPLACE_MAX, RULES_MAX, SAMPLE_MAX} from "../../shared/rules";
import type {CustomRule, PresetId, Rules, RuleStage} from "../../shared/rules";
import {useRoleplayText} from "../text";

/** 清洗与排版规则（同名 .md）。 */
const props = withDefaults(defineProps<{
    open: boolean;
    rules: Rules;
    save: (rules: Rules) => Promise<boolean>;
    attempt: (rule: Pick<CustomRule, "pattern" | "replace" | "ignoreCase">, sample: string) => Promise<RuleTrial | null>;
    /** 试一试的样文初值，通常是最近一段主持的话。 */
    sample?: string;
    newId?: () => string;
    /** 别的插件带来的规则包。 */
    packs?: GameView["packs"];
}>(), {packs: () => [], sample: "", newId: () => crypto.randomUUID()});
const emit = defineEmits<{(e: "update:open", value: boolean): void}>();

const text = useRoleplayText();
const port = useText();
/** 各预设认的写法。写在这里不进文案目录：`{{user}}` 在目录里会被当成要填的占位。 */
const EXAMPLES: Readonly<Record<Exclude<PresetId, "tail">, string>> = {think: "<think>…</think>", ooc: "((…))　[OOC: …]", status: "<status>…</status>", layout: "“…”　*…*　【…】", names: "{{user}}　{{char}}", spoiler: "||…||　<secret>…</secret>", dice: "/r 2d6+3"};
/** 先换上再存：连着拨两个开关时，后一个建立在前一个之上。 */
const now = shallowRef<Rules>(props.rules);
watch(() => props.rules, (rules) => (now.value = rules));
async function commit(rules: Rules): Promise<boolean> {
    now.value = rules;
    const ok = await props.save(rules);
    if (!ok && now.value === rules) now.value = props.rules;
    return ok;
}

const setPreset = (id: PresetId, on: boolean): void => void commit({...now.value, off: on ? now.value.off.filter((item) => item !== id) : [...now.value.off.filter((item) => item !== id), id]});

const packOn = (id: string): boolean => now.value.offPacks?.includes(id) !== true;
const setPack = (id: string, on: boolean): void => {
    const rest = (now.value.offPacks ?? []).filter((item) => item !== id);
    void commit({...now.value, offPacks: on ? rest : [...rest, id]});
};

const from = ref("");
const to = ref("");
function addAlias(): void {
    const name = from.value.trim();
    if (name === "" || now.value.aliases.length >= ALIASES_MAX) return;
    void commit({...now.value, aliases: [...now.value.aliases.filter((item) => item.from !== name), {from: name, to: to.value.trim()}]});
    from.value = "";
    to.value = "";
}

const editing = ref<CustomRule | null>(null);
const original = shallowRef<CustomRule | null>(null);
const sampleText = ref("");
const trial = shallowRef<RuleTrial | null>(null);
const saving = ref(false);
const editor = useTemplateRef<HTMLFormElement>("editor");
/** 保存按钮在窗口页脚里、表单外面，靠它提交这张表单。 */
const formId = useId();
const dirty = computed(() => editing.value !== null && JSON.stringify(editing.value) !== JSON.stringify(original.value));
const stages = computed<ChoiceGroupOption[]>(() => (["reply", "input", "display"] as const).map((value) => ({value, label: text(`rules.stage.${value}`)})));
const problem = computed(() => (trial.value?.problem ?? null) === null ? "" : text(`rules.problem.${trial.value!.problem!}`));
const ready = computed(() => editing.value !== null && editing.value.name.trim() !== "" && editing.value.pattern !== "" && problem.value === "" && !saving.value);

function edit(rule: CustomRule | null): void {
    original.value = rule ?? {id: props.newId(), name: "", pattern: "", replace: "", ignoreCase: false, stage: "reply", on: true};
    editing.value = {...original.value};
    if (sampleText.value === "") sampleText.value = props.sample.slice(0, SAMPLE_MAX);
}
/** 折叠区比 `editing` 晚一拍才挂上表单，所以跟着表单出现，不数拍子。 */
watch(editor, (form) => {
    if (form === null) return;
    form.querySelector("input")?.focus({preventScroll: true});
    showEditor();
}, {flush: "post"});
/** 编辑区在列表最下面：展开以后滚到看得见，不用作者自己往下找。展开的动画走完还要再滚一次，那时才有完整的高度。 */
function showEditor(): void {
    if (editing.value === null) return;
    editor.value?.scrollIntoView({block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
}
async function keep(): Promise<void> {
    const rule = editing.value;
    if (rule === null || !ready.value) return;
    const kept = {...rule, name: rule.name.trim()};
    saving.value = true;
    const known = now.value.custom.some((item) => item.id === kept.id);
    const ok = await commit({...now.value, custom: known ? now.value.custom.map((item) => (item.id === kept.id ? kept : item)) : [...now.value.custom, kept]});
    saving.value = false;
    if (ok && editing.value === rule) editing.value = null;
}
const patch = (rule: CustomRule, change: Partial<CustomRule>): void => void commit({...now.value, custom: now.value.custom.map((item) => (item.id === rule.id ? {...item, ...change} : item))});
function remove(rule: CustomRule): void {
    if (editing.value?.id === rule.id) editing.value = null;
    void commit({...now.value, custom: now.value.custom.filter((item) => item.id !== rule.id)});
}

let turn = 0;
watch(() => [editing.value?.pattern, editing.value?.replace, editing.value?.ignoreCase, sampleText.value], async () => {
    const rule = editing.value;
    const mine = (turn += 1);
    if (rule === null || rule.pattern === "") {
        trial.value = null;
        return;
    }
    const got = await props.attempt({pattern: rule.pattern, replace: rule.replace, ignoreCase: rule.ignoreCase}, sampleText.value);
    if (mine === turn) trial.value = got;
});
watch(() => props.open, (open) => {
    if (!open) editing.value = null;
});
</script>

<template>
    <FloatingWindow :open="open" size="lg" :title="text('rules.title')" closable :dirty="dirty" @update:open="(value: boolean) => emit('update:open', value)">
        <div class="rp-rules" data-rp-rules>
            <section>
                <h3>{{ text("rules.presets") }}</h3>
                <ul class="rp-rules__presets">
                    <li v-for="id in PRESETS" :key="id" :data-rp-preset="id">
                        <div class="rp-rules__what"><span>{{ text(`rules.preset.${id}`) }}</span><code>{{ id === "tail" ? text("rules.tailExample") : EXAMPLES[id] }}</code></div>
                        <Switch size="sm" :model-value="!now.off.includes(id)" :aria-label="text(`rules.preset.${id}`)" @update:model-value="(on: boolean) => setPreset(id, on)" />
                    </li>
                </ul>
            </section>
            <section v-if="packs.length > 0">
                <h3>{{ text("rules.packs") }}</h3>
                <ul class="rp-rules__presets">
                    <li v-for="pack in packs" :key="pack.id" :data-rp-pack="pack.id">
                        <div class="rp-rules__what"><span>{{ port.t(pack.title) }}<small>{{ text("rules.packCount", {count: pack.rules}) }}</small></span></div>
                        <Switch size="sm" :model-value="packOn(pack.id)" :aria-label="port.t(pack.title)" @update:model-value="(on: boolean) => setPack(pack.id, on)" />
                    </li>
                </ul>
            </section>
            <section>
                <h3>{{ text("rules.aliases") }}</h3>
                <ul v-if="now.aliases.length > 0" class="rp-rules__aliases">
                    <li v-for="alias in now.aliases" :key="alias.from" :data-rp-alias="alias.from"><span>{{ alias.from }}</span><span class="i-lucide-arrow-right" aria-hidden="true" /><span>{{ alias.to === "" ? text("rules.nothing") : alias.to }}</span><IconButton size="xs" icon-class="i-lucide-x" :title="text('rules.removeAlias', {name: alias.from})" @click="commit({...now, aliases: now.aliases.filter((item) => item.from !== alias.from)})" /></li>
                </ul>
                <form class="rp-rules__alias-form" @submit.prevent="addAlias">
                    <Input v-model="from" size="sm" :maxlength="40" :placeholder="text('rules.aliasFrom')" :aria-label="text('rules.aliasFrom')" data-rp-alias-from />
                    <Input v-model="to" size="sm" :maxlength="40" :placeholder="text('rules.aliasTo')" :aria-label="text('rules.aliasTo')" data-rp-alias-to />
                    <Button size="sm" variant="secondary" type="submit" :disabled="from.trim() === '' || now.aliases.length >= ALIASES_MAX" data-rp-alias-add>{{ text("rules.add") }}</Button>
                </form>
            </section>
            <section>
                <div class="rp-rules__bar"><h3>{{ text("rules.custom") }}</h3><Button size="xs" variant="ghost" icon-class="i-lucide-plus" :disabled="editing !== null || now.custom.length >= RULES_MAX" data-rp-rule-new @click="edit(null)">{{ text("rules.new") }}</Button></div>
                <p v-if="now.custom.length === 0 && editing === null" class="rp-rules__none">{{ text("rules.none") }}</p>
                <ul v-else class="rp-rules__list">
                    <li v-for="rule in now.custom" :key="rule.id" :data-rp-rule="rule.name">
                        <div class="rp-rules__what"><span>{{ rule.name }}<small>{{ text(`rules.stage.${rule.stage}`) }}</small></span><code>{{ rule.pattern }}</code></div>
                        <IconButton size="xs" icon-class="i-lucide-pencil" :title="text('rules.edit', {name: rule.name})" :disabled="editing !== null" data-rp-rule-edit @click="edit(rule)" />
                        <IconButton size="xs" icon-class="i-lucide-trash-2" :title="text('rules.remove', {name: rule.name})" @click="remove(rule)" />
                        <Switch size="sm" :model-value="rule.on" :aria-label="rule.name" @update:model-value="(on: boolean) => patch(rule, {on})" />
                    </li>
                </ul>
                <div @animationend="showEditor">
                    <Collapsible :open="editing !== null">
                        <form v-if="editing !== null" :id="formId" ref="editor" class="rp-rules__editor" data-rp-rule-editor @submit.prevent="keep">
                            <div class="rp-rules__pair">
                                <Field :label="text('rules.name')"><Input v-model="editing.name" size="sm" :maxlength="80" data-rp-rule-name /></Field>
                                <Field group :label="text('rules.when')"><ChoiceGroup :model-value="editing.stage" :options="stages" size="sm" :aria-label="text('rules.when')" @update:model-value="(value) => editing !== null && (editing.stage = value as RuleStage)" /></Field>
                            </div>
                            <div class="rp-rules__pair">
                                <Field :label="text('rules.pattern')" :error="problem"><Input v-model="editing.pattern" size="sm" class="rp-rules__code" :maxlength="PATTERN_MAX" spellcheck="false" data-rp-rule-pattern /></Field>
                                <Field :label="text('rules.replace')"><Input v-model="editing.replace" size="sm" class="rp-rules__code" :maxlength="REPLACE_MAX" spellcheck="false" data-rp-rule-replace /></Field>
                            </div>
                            <Checkbox v-model="editing.ignoreCase" :label="text('rules.ignoreCase')" />
                            <div class="rp-rules__pair">
                                <Field :label="text('rules.sample')"><Textarea v-model="sampleText" :rows="4" :maxlength="SAMPLE_MAX" data-rp-rule-sample /></Field>
                                <div class="rp-rules__result"><span>{{ text("rules.result", {count: trial?.hits ?? 0}) }}</span><p aria-live="polite" data-rp-rule-result>{{ trial === null ? sampleText : trial.text }}</p></div>
                            </div>
                        </form>
                    </Collapsible>
                </div>
            </section>
        </div>
        <!-- 页脚不随正文滚：编辑区再长、窗口再矮，保存与取消都在眼前。 -->
        <template v-if="editing !== null" #footer>
            <span v-if="problem !== ''" class="rp-rules__problem" data-rp-rule-problem>{{ problem }}</span>
            <Button variant="ghost" data-rp-rule-cancel @click="editing = null">{{ text("common.cancel") }}</Button>
            <Button variant="primary" type="submit" :form="formId" :disabled="!ready" data-rp-rule-save>{{ text("common.save") }}</Button>
        </template>
    </FloatingWindow>
</template>

<style scoped>
.rp-rules {
    container: rp-rules / inline-size;
    display: flex;
    flex-direction: column;
    gap: 26px;
    font-size: var(--text-sm);
}

.rp-rules ul {
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-rules h3 {
    margin: 0 0 8px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.rp-rules__presets {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 32px;
}

.rp-rules__presets li,
.rp-rules__list li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
}

.rp-rules__what {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
}

.rp-rules__what small {
    margin-left: 8px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.rp-rules__what code {
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 1.6;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

.rp-rules__aliases {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 20px;
    margin-bottom: 8px !important;
}

.rp-rules__aliases li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.rp-rules__aliases [class^="i-"] {
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.rp-rules__alias-form {
    display: flex;
    gap: 8px;
    max-width: 440px;
}

.rp-rules__alias-form > :not(:last-child) {
    flex: 1;
    min-width: 0;
}

.rp-rules__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.rp-rules__bar h3 {
    margin: 0;
}

.rp-rules__none {
    margin: 6px 0 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-rules__editor {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px 0 2px;
}

.rp-rules__pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px 20px;
}

.rp-rules__code :deep(input),
input.rp-rules__code {
    font-family: var(--font-mono);
}

.rp-rules__result {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.rp-rules__result p {
    overflow: hidden auto;
    flex: 1;
    max-height: 160px;
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--text-main);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.rp-rules__problem {
    margin-right: auto;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

@container rp-rules (max-width: 520px) {
    .rp-rules__presets,
    .rp-rules__pair {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
