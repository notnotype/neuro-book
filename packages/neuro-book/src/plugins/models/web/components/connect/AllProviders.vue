<script setup lang="ts">
import {computed, ref} from "vue";

import type {Template} from "@notnotype/nb-models/contract";

import {guideOf} from "../../../shared/contracts";
import type {ExternalAgentRow} from "../../../shared/contracts";
import ProviderIcon from "../ProviderIcon.vue";
import {useModelsText} from "../../text";
import {CHATGPT_TARGET, EXTERNAL_TARGET, LOCAL_TARGET, RELAY_TARGET} from "../../connect/panel-state";

/**
 * 别的接法（同名 .md，connect.md 输出 3、18）：宿主给了外部 Agent 时它们单独一组排最前；接进 NeuroBook 的里，自己填的三种在上，其余模板按分组列，能用的在前，不能添加的停用并写原因。搜索按显示名、
 * 别名、模板名与 id 匹配。
 */
const props = withDefaults(defineProps<{
    templates: readonly Template[];
    /** ChatGPT 账号那一行：宿主能带用户去登录时给，`added` 是已经添加过；为 null 时停用，写“还没做好”。 */
    chatgpt?: {readonly added: boolean} | null;
    /** 本机的外部 Agent；宿主不管它们时为空，不分组。 */
    external?: readonly ExternalAgentRow[];
}>(), {chatgpt: null, external: () => []});
const emit = defineEmits<{(e: "choose", target: string): void}>();
const text = useModelsText();
const query = ref("");

const GROUPS = ["china", "international", "gateway", "other"] as const;
/** ChatGPT 账号只在上面出现一次，分组里不再列；`chatgpt` 模板要登录、不收密钥，填密钥页接不了它，由宿主处理（`ConnectPanel` 的 `sign-in`）。 */
const HIDDEN = new Set([CHATGPT_TARGET, "chatgpt"]);
const nameOf = (template: Template): string => guideOf(template.id)?.name ?? template.name;
const needle = computed(() => query.value.trim().toLowerCase());
const hit = (words: string): boolean => needle.value === "" || words.toLowerCase().includes(needle.value);

const agents = computed(() => props.external
    .map((row) => ({...row, end: row.state === "ready" ? text("connect.all.externalReady") : text("connect.all.externalHint")}))
    .filter((row) => hit(`${row.name} ${row.id} ${text("connect.all.externalGroup")} external agent google openai`)));
const own = computed(() => [
    {id: LOCAL_TARGET, name: text("connect.all.local"), end: text("connect.all.localHint"), words: `${text("connect.all.local")} ollama lm studio vllm 本机 电脑 local`, disabled: false},
    {id: RELAY_TARGET, name: text("connect.all.relay"), end: "", words: `${text("connect.all.relay")} 中转站 地址 relay proxy openai compatible`, disabled: false},
    {id: CHATGPT_TARGET, name: text("connect.all.chatgpt"), end: text(props.chatgpt === null ? "connect.all.notReady" : props.chatgpt.added ? "connect.all.added" : "connect.all.chatgptHint"), words: `${text("connect.all.chatgpt")} chatgpt 账号 plus pro openai`, disabled: props.chatgpt === null},
].filter((row) => hit(row.words)));

const groups = computed(() => GROUPS.map((group) => ({
    group,
    rows: props.templates
        .filter((template) => template.group === group && !HIDDEN.has(template.id) && hit(`${nameOf(template)} ${template.name} ${template.id} ${(guideOf(template.id)?.aliases ?? []).join(" ")}`))
        .sort((a, b) => Number(!a.addable) - Number(!b.addable)),
})).filter((entry) => entry.rows.length > 0));
const empty = computed(() => agents.value.length === 0 && own.value.length === 0 && groups.value.length === 0);
</script>

<template>
    <div class="all">
        <label class="all__find">
            <span class="i-lucide-search size-3.5" aria-hidden="true" />
            <input v-model="query" :placeholder="text('connect.all.search')" :aria-label="text('connect.all.search')" autocomplete="off" spellcheck="false" data-connect-search>
        </label>
        <template v-if="agents.length > 0">
            <div class="all__group all__group--first">{{ text("connect.all.externalGroup") }}</div>
            <div class="all__rows">
                <button v-for="row in agents" :key="row.id" type="button" class="connect-row nb-focus-ring" :data-connect-provider="`${EXTERNAL_TARGET}${row.id}`" @click="emit('choose', `${EXTERNAL_TARGET}${row.id}`)">
                    <ProviderIcon :template="row.template" :name="row.name" :size="20" />
                    <span class="connect-row__name">{{ row.name }}</span>
                    <span class="connect-row__end">{{ row.end }}</span>
                </button>
            </div>
        </template>
        <div v-if="props.external.length > 0 && own.length > 0" class="all__group">{{ text("connect.all.builtinGroup") }}</div>
        <div v-if="own.length > 0" class="all__rows">
            <button v-for="row in own" :key="row.id" type="button" class="connect-row nb-focus-ring" :disabled="row.disabled" :data-connect-provider="row.id" @click="emit('choose', row.id)">
                <ProviderIcon :template="row.id === LOCAL_TARGET ? 'ollama' : row.id === RELAY_TARGET ? 'blank-openai' : 'openai'" :name="row.name" :size="20" />
                <span class="connect-row__name">{{ row.name }}</span>
                <span v-if="row.end !== ''" class="connect-row__end">{{ row.end }}</span>
            </button>
        </div>
        <template v-for="entry in groups" :key="entry.group">
            <div class="all__group">{{ text(`connect.all.groups.${entry.group}`) }}</div>
            <div class="all__rows">
                <button v-for="template in entry.rows" :key="template.id" type="button" class="connect-row nb-focus-ring" :disabled="!template.addable" :data-connect-provider="template.id" @click="emit('choose', template.id)">
                    <ProviderIcon :template="template.id" :name="nameOf(template)" :size="20" />
                    <span class="connect-row__name">{{ nameOf(template) }}</span>
                    <span v-if="template.reason !== null" class="connect-row__end">{{ text(`connect.all.why.${template.reason}`) }}</span>
                </button>
            </div>
        </template>
        <template v-if="empty">
            <p class="all__none">{{ text("connect.all.none", {query: query.trim()}) }}</p>
            <div class="all__rows">
                <button type="button" class="connect-row nb-focus-ring" :data-connect-provider="RELAY_TARGET" @click="emit('choose', RELAY_TARGET)">
                    <ProviderIcon template="blank-openai" :name="text('connect.all.relay')" :size="20" />
                    <span class="connect-row__name">{{ text("connect.all.relay") }}</span>
                </button>
            </div>
        </template>
    </div>
</template>

<style scoped>
.all__find {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    margin-bottom: 4px;
    padding: 0 11px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-muted);
}
.all__find:focus-within {
    box-shadow: inset 0 0 0 1.5px var(--accent-main);
}
.all__find input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--text-main);
}
.all__rows {
    margin: 0 -10px;
}
.all__group {
    display: flex;
    align-items: center;
    height: 28px;
    margin: 11px 0 1px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.all__group--first {
    margin-top: 4px;
}
.all__none {
    padding: 12px 0 8px;
    color: var(--text-muted);
}
</style>
