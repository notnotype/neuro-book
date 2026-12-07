<script setup lang="ts">
/**
 * 剧情线模块卡（docs/specs/canon/author-ui.md 输出 58）：`<PlotlineCard />`。
 * 展示主/支线圆点、层级、状态、主题、核心人物列表（含角色）、语义简介与跳转到故事编排工作台按钮。
 */
import {computed, reactive} from "vue";

import {Badge, Button, DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {ComponentViewContext} from "../../component-views";
import {useCanonText} from "../../text";

const props = defineProps<{
    context: ComponentViewContext;
    /** 若剧情插件已登记工作台命令，跳转到按该剧情线筛选的单例故事编排页。 */
    openInWorkshop?: (lineId: string) => void;
}>();

const text = useCanonText();
const port = useText();
const context = props.context;

const LEVEL_KEYS = {
    main: "plotline.level.main",
    side: "plotline.level.side",
} as const;
const STATUS_KEYS = {
    active: "plotline.status.active",
    paused: "plotline.status.paused",
    resolved: "plotline.status.resolved",
    abandoned: "plotline.status.abandoned",
} as const;
type PlotlineLevel = keyof typeof LEVEL_KEYS;
type PlotlineStatus = keyof typeof STATUS_KEYS;

const anchors = reactive<Record<string, HTMLElement | null>>({});
const keep = (key: string) => (el: unknown): void => {
    anchors[key] = el instanceof HTMLElement ? el : null;
};

const blocked = computed(() => context.blocked !== null);
const blockedTitle = computed(() => (context.blocked === null ? undefined : port.t(context.blocked)));

const rawLevel = computed<PlotlineLevel | null>(() => {
    const value = context.fields["层级"]?.value;
    return typeof value === "string" && value in LEVEL_KEYS ? (value as PlotlineLevel) : null;
});
const rawStatus = computed<PlotlineStatus | null>(() => {
    const value = context.fields["状态"]?.value;
    return typeof value === "string" && value in STATUS_KEYS ? (value as PlotlineStatus) : null;
});
const theme = computed(() => {
    const value = context.fields["主题"]?.value;
    return typeof value === "string" && value.trim() !== "" ? value : null;
});
const summaryState = computed(() => context.fields["简介"]);
const summary = computed(() => {
    const value = summaryState.value?.value;
    return typeof value === "string" && value.trim() !== "" ? value : null;
});
const summaryNotReduced = computed(() => summaryState.value?.notReduced === true);

interface CorePersonRow {
    readonly id: string;
    readonly name: string;
    readonly role: string | null;
}

const corePeople = computed<readonly CorePersonRow[]>(() => {
    const value = context.fields["核心人物"]?.value;
    if (!Array.isArray(value)) return [];
    return value.map((item) => {
        const rec = item as Record<string, unknown>;
        const id = String(rec.id ?? "");
        const name = typeof rec.label === "string" && rec.label !== "" ? rec.label : (context.refNames?.[id] ?? id);
        const role = typeof rec["角色"] === "string" && rec["角色"].trim() !== "" ? rec["角色"].trim() : null;
        return {id, name, role};
    });
});

const statusTone = computed<"accent" | "warning" | "success" | "neutral">(() => {
    if (rawStatus.value === "active") return "accent";
    if (rawStatus.value === "paused") return "warning";
    if (rawStatus.value === "resolved") return "success";
    return "neutral";
});

const personMenu = computed(() => [
    {id: "edit", label: port.t(text("moduleList.edit"))},
    {id: "remove", label: port.t(text("moduleList.remove")), danger: true},
]);

const editField = (field: string): void => {
    if (blocked.value) return;
    context.edit(field, {inline: true});
};
</script>

<template>
    <div class="flex min-w-0 flex-col gap-5 text-[length:var(--text-sm)]" data-plotline-card>
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] pb-3">
            <div class="flex flex-wrap items-center gap-3">
                <button
                    :ref="keep('层级')"
                    type="button"
                    class="inline-flex items-center gap-2 rounded-[var(--radius-control)] px-2 py-1 text-[var(--text-main)] transition-colors hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-60 nb-ui-focus-ring"
                    :disabled="blocked"
                    :title="blockedTitle"
                    data-plotline-level
                    @click="editField('层级')"
                >
                    <span
                        class="size-2.5 shrink-0 rounded-full"
                        :class="rawLevel === 'main' ? 'bg-[var(--accent-main)]' : 'bg-[var(--text-muted)]'"
                        aria-hidden="true"
                    />
                    <span class="font-medium">{{ rawLevel === null ? text("plotline.level.unset") : text(LEVEL_KEYS[rawLevel]) }}</span>
                </button>
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" path="层级" :anchor="anchors['层级'] ?? null" />

                <button
                    :ref="keep('状态')"
                    type="button"
                    class="inline-flex items-center rounded-[var(--radius-control)] transition-opacity hover:opacity-85 disabled:pointer-events-none disabled:opacity-60 nb-ui-focus-ring"
                    :disabled="blocked"
                    :title="blockedTitle"
                    data-plotline-status
                    @click="editField('状态')"
                >
                    <Badge size="sm" :tone="statusTone">
                        {{ rawStatus === null ? text("plotline.status.unset") : text(STATUS_KEYS[rawStatus]) }}
                    </Badge>
                </button>
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" path="状态" :anchor="anchors['状态'] ?? null" />
            </div>

            <Button
                v-if="props.openInWorkshop !== undefined"
                size="sm"
                variant="secondary"
                data-plotline-open-workshop
                @click="props.openInWorkshop(context.entry)"
            >
                <span class="i-lucide-git-branch size-3.5" aria-hidden="true" />
                {{ text("plotline.openInWorkshop") }}
            </Button>
        </div>

        <section class="grid grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5">
            <span class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("plotline.themeLabel") }}</span>
            <div class="min-w-0">
                <button
                    :ref="keep('主题')"
                    type="button"
                    class="max-w-full rounded-[var(--radius-control)] px-1.5 py-0.5 text-left transition-colors hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-60 nb-ui-focus-ring"
                    :class="theme === null ? 'text-[var(--text-muted)]' : 'text-[var(--text-main)]'"
                    :disabled="blocked"
                    :title="blockedTitle"
                    data-plotline-theme
                    @click="editField('主题')"
                >{{ theme ?? text("plotline.fillPlaceholder") }}</button>
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" path="主题" :anchor="anchors['主题'] ?? null" />
            </div>

            <span class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("plotline.summaryLabel") }}</span>
            <div class="min-w-0">
                <button
                    :ref="keep('简介')"
                    type="button"
                    class="w-full whitespace-pre-wrap rounded-[var(--radius-control)] px-1.5 py-1 text-left leading-relaxed transition-colors hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-60 nb-ui-focus-ring"
                    :class="summary === null ? 'text-[var(--text-muted)]' : 'text-[var(--text-main)]'"
                    :disabled="blocked"
                    :title="blockedTitle"
                    data-plotline-summary
                    @click="editField('简介')"
                >{{ summary ?? text("plotline.summaryEmpty") }}</button>
                <p v-if="summaryNotReduced" class="mt-0.5 px-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("moduleList.notReduced") }}</p>
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" path="简介" layout="block" :anchor="anchors['简介'] ?? null" />
            </div>
        </section>

        <section class="flex flex-col gap-2">
            <h3 class="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">{{ text("plotline.corePeopleLabel") }}</h3>
            <p v-if="corePeople.length === 0" class="text-[var(--text-muted)]" data-plotline-people-empty>{{ text("plotline.corePeopleEmpty") }}</p>
            <ul v-else class="divide-y divide-[var(--divider)] border-y border-[var(--divider)]">
                <li v-for="person in corePeople" :key="person.id" class="flex min-h-9 items-center gap-3 py-1.5" :data-plotline-person="person.id">
                    <button
                        type="button"
                        class="min-w-0 shrink-0 truncate font-medium text-[var(--accent-main)] hover:underline nb-ui-focus-ring"
                        @click="context.open({kind: 'entry', id: person.id})"
                    >{{ person.name }}</button>
                    <button
                        type="button"
                        class="min-w-0 flex-1 truncate text-left nb-ui-focus-ring"
                        :class="person.role === null ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'"
                        :disabled="blocked"
                        :title="blockedTitle"
                        @click="context.listEdit?.('核心人物', person.id)"
                    >{{ person.role ?? text("plotline.roleEmpty") }}</button>
                    <DropdownMenu
                        v-if="context.listEdit !== undefined"
                        :items="personMenu"
                        :disabled="blocked"
                        @select="(action: string) => (action === 'edit' ? context.listEdit?.('核心人物', person.id) : context.listRemove?.('核心人物', person.id))"
                    >
                        <IconButton size="sm" icon-class="i-lucide-ellipsis" :title="blockedTitle" :aria-label="text('moduleList.more', {name: person.name})" />
                    </DropdownMenu>
                </li>
            </ul>
            <div>
                <Button
                    v-if="context.listAdd !== undefined"
                    size="sm"
                    variant="ghost"
                    :disabled="blocked"
                    :title="blockedTitle"
                    data-plotline-add-person
                    @click="context.listAdd('核心人物')"
                >
                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                    {{ text("plotline.addPerson") }}
                </Button>
            </div>
        </section>
    </div>
</template>
