<script setup lang="ts">
import {seriesOf} from "@notnotype/nb-models/config";
import {Badge, Button, FloatingWindow, IconButton, Input, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {useModelsText} from "../text";
import CapabilityIcons from "./CapabilityIcons.vue";

/**
 * “管理模型”窗口（docs/specs/models/settings-pages.md 输出 10）：列这家来源里的全部模型（服务商的列表，没有列表时是内置目录），
 * 类型不明的单独一组放在最后。每行“加入列表”或“从列表移出”，改动留在窗口里，“完成”时一次交出。移出被角色用着的模型先在行内确认。
 * 窗口不挡页面：加模型时可以对照模型列表；有没提交的加减时关窗先问（`dirty`）。
 */
export interface ModelCandidate {
    readonly id: string;
    readonly name: string;
    readonly vision: boolean;
    readonly reasoning: boolean;
    /** 加入后要补字段（来源没给上下文窗口时）。 */
    readonly incomplete: boolean;
    /** 服务商没说明是不是对话模型、目录里也没有（单独一组，确认是再加）。 */
    readonly unknown: boolean;
}

const props = withDefaults(defineProps<{
    open: boolean;
    providerName: string;
    /** 候选；null 是还在读。 */
    candidates: readonly ModelCandidate[] | null;
    /** 列表里已有的模型 id。 */
    current: readonly string[];
    /** 模型 id → 绑着它的角色名。 */
    roleUsage?: ReadonlyMap<string, readonly string[]>;
    /** 读候选或写入失败的原因。 */
    error?: string;
    busy?: boolean;
}>(), {roleUsage: () => new Map(), error: "", busy: false});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    /** 与打开时相比加入的候选与移出的 id；都没有时直接关掉，不发。 */
    (e: "done", change: {add: ModelCandidate[]; remove: string[]}): void;
}>();

const text = useModelsText();
const query = ref("");
const added = ref(new Set<string>());
/** 打开时的那一份：有没提交的加减看 `added` 与它是否相同；`current` 之后换了（列表读回来）不算用户改动。 */
const baseline = ref(new Set<string>());
const confirming = ref<string | null>(null);

watch(() => props.open, (open) => {
    if (!open) return;
    query.value = "";
    confirming.value = null;
    baseline.value = new Set(props.current);
    added.value = new Set(props.current);
}, {immediate: true});

const dirty = computed(() => added.value.size !== baseline.value.size || [...added.value].some((id) => !baseline.value.has(id)));

const frame = ref<InstanceType<typeof FloatingWindow> | null>(null);
/** 宿主在同一家再点“管理”时把已开着的窗口提到最上；`dirty` 给宿主判断换服务商前要不要先问。 */
defineExpose({raise: () => frame.value?.raise(), confirmDiscard: (): Promise<boolean> => frame.value?.confirmDiscard() ?? Promise.resolve(true), dirty});

/** 类型不明那一组的键：系列名来自模型 id，不会以 NUL 开头，不会撞。 */
const UNKNOWN_KEY = "\u0000unknown";
/** 一次最多画这么多行（几百个模型的服务商不能整份渲染）：多出来的写“还有 N 条，缩小搜索词”。 */
const LIMIT = 200;
const shown = computed(() => {
    const needle = query.value.trim().toLowerCase();
    const byGroup = new Map<string, ModelCandidate[]>();
    const unknown: ModelCandidate[] = [];
    // 类型不明的一组单独算预算：它排在最后，与别的组共用预算时最先被截掉，而这一组往往是加它们的唯一入口。
    const budget = {known: LIMIT, unknown: LIMIT};
    let skipped = 0;
    for (const item of props.candidates ?? []) {
        if (needle !== "" && !item.name.toLowerCase().includes(needle) && !item.id.toLowerCase().includes(needle)) continue;
        const pool = item.unknown ? "unknown" : "known";
        if (budget[pool] <= 0) {
            skipped += 1;
            continue;
        }
        budget[pool] -= 1;
        if (item.unknown) {
            unknown.push(item);
            continue;
        }
        const group = seriesOf(item.id);
        byGroup.set(group, [...(byGroup.get(group) ?? []), item]);
    }
    const groups = [...byGroup].map(([group, items]) => ({key: group, title: group, hint: "", items}));
    if (unknown.length > 0) groups.push({key: UNKNOWN_KEY, title: text("manage.unknown"), hint: text("manage.unknownHint"), items: unknown});
    return {groups, hidden: skipped};
});
const groups = computed(() => shown.value.groups);
const hidden = computed(() => shown.value.hidden);

const list = ref<HTMLElement | null>(null);

async function toggle(item: ModelCandidate): Promise<void> {
    const next = new Set(added.value);
    const confirmed = confirming.value === item.id;
    if (next.has(item.id)) {
        if ((props.roleUsage.get(item.id) ?? []).length > 0 && !confirmed) {
            confirming.value = item.id;
            return;
        }
        next.delete(item.id);
    } else next.add(item.id);
    confirming.value = null;
    added.value = next;
    // 从确认条里移出：确认条随之消失，焦点回到这一行的加入/移出按钮，不掉到对话框面板上。
    if (!confirmed) return;
    await nextTick();
    list.value?.querySelector<HTMLElement>(`[data-manage-item="${CSS.escape(item.id)}"] [data-manage-toggle]`)?.focus();
}

function done(): void {
    const before = new Set(props.current);
    const add = (props.candidates ?? []).filter((item) => added.value.has(item.id) && !before.has(item.id));
    const remove = props.current.filter((id) => !added.value.has(id));
    if (add.length === 0 && remove.length === 0) {
        emit("update:open", false);
        return;
    }
    emit("done", {add, remove});
}
</script>

<template>
    <FloatingWindow
        ref="frame"
        :open="open"
        size="md"
        :title="text('manage.title', {name: providerName})"
        closable
        :confirm-label="text('manage.done')"
        :dirty="dirty"
        :busy="busy"
        :status="candidates === null ? '' : error"
        data-manage-models-dialog
        @update:open="(value: boolean) => emit('update:open', value)"
        @confirm="done"
    >
        <div class="manage-models">
            <div class="manage-models__bar">
                <Input v-model="query" size="sm" icon-class="i-lucide-search" :placeholder="text('manage.search')" :aria-label="text('manage.search')" />
            </div>
            <p v-if="candidates === null && error !== ''" class="manage-models__error" role="alert" data-manage-error>{{ error }}</p>
            <p v-else-if="candidates === null" class="manage-models__muted">{{ text("manage.loading") }}</p>
            <p v-else-if="candidates.length === 0" class="manage-models__muted">{{ text("manage.empty") }}</p>
            <p v-else-if="groups.length === 0" class="manage-models__muted">{{ text("manage.noMatch") }}</p>
            <div v-else ref="list" class="manage-models__list">
                <section v-for="group in groups" :key="group.key" class="manage-models__group" :data-manage-group="group.key === UNKNOWN_KEY ? 'unknown' : undefined">
                    <h4 class="manage-models__group-title">{{ group.title }}<span>{{ group.items.length }}</span></h4>
                    <p v-if="group.hint !== ''" class="manage-models__muted">{{ group.hint }}</p>
                    <ul>
                        <li v-for="item in group.items" :key="item.id" class="manage-models__item" :data-manage-item="item.id">
                            <div class="manage-models__row">
                                <span class="manage-models__name">{{ item.name }}<span v-if="item.name !== item.id" class="manage-models__id">{{ item.id }}</span></span>
                                <Badge v-if="item.incomplete" size="sm" variant="soft" tone="warning">{{ text("manage.incomplete") }}</Badge>
                                <CapabilityIcons :vision="item.vision" :reasoning="item.reasoning" />
                                <Tooltip :text="added.has(item.id) ? text('manage.removeTip') : text('manage.addTip')">
                                    <IconButton
                                        size="xs"
                                        :icon-class="added.has(item.id) ? 'i-lucide-minus' : 'i-lucide-plus'"
                                        :aria-label="added.has(item.id) ? text('manage.remove', {name: item.name}) : text('manage.add', {name: item.name})"
                                        :disabled="busy"
                                        data-manage-toggle
                                        @click="toggle(item)"
                                    />
                                </Tooltip>
                            </div>
                            <p v-if="confirming === item.id" class="manage-models__confirm" role="alert">
                                {{ text("manage.confirmRemove", {roles: (roleUsage.get(item.id) ?? []).join("、")}) }}
                                <Button size="sm" variant="danger" @click="toggle(item)">{{ text("manage.removeTip") }}</Button>
                            </p>
                        </li>
                    </ul>
                </section>
            </div>
            <p v-if="hidden > 0" class="manage-models__muted" data-manage-more>{{ text("models.more", {count: hidden}) }}</p>
        </div>
    </FloatingWindow>
</template>

<style scoped>
.manage-models {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.manage-models__bar {
    display: flex;
    gap: var(--space-2);
}

.manage-models__bar > :first-child {
    flex: 1;
}

.manage-models__muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.manage-models__error {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--status-danger);
}

.manage-models__list {
    max-height: 420px;
    /* 自己滚动：两侧留一点内边距，行尾按钮的焦点环不被裁掉。 */
    padding-inline: var(--space-2);
    overflow-y: auto;
}

.manage-models__group-title {
    display: flex;
    gap: var(--space-2);
    margin: var(--space-3) 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

.manage-models__group-title span {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.manage-models__group ul {
    margin: 0;
    padding: 0;
    list-style: none;
}

.manage-models__item {
    border-bottom: var(--border-w) solid var(--divider);
}

.manage-models__row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding-block: var(--space-2);
}

.manage-models__name {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: baseline;
    gap: var(--space-2);
    overflow: hidden;
    font-size: var(--text-sm);
    white-space: nowrap;
    text-overflow: ellipsis;
}

.manage-models__id {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.manage-models__confirm {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0 0 var(--space-2);
    font-size: var(--text-xs);
    color: var(--status-warning);
}
</style>
