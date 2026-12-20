<script setup lang="ts">
/**
 * 条目文字的夹具：注入 canon 的翻译端口（`canon-text.ts`），`value`、`close`、`entry`、`edit` 记成事件；开着的那一处的浮层里放一句占位的来历。
 *
 * 场景 id 以 `layout-` 开头的是模块分页里的版式（`EntryText.md` 的视图标签与就地改的值）：夹具另给登记的标签（只有 `PersonFacts`
 * 一个视图标签）与人物模块的读写入口。Lab 里没有世界，入口只放版式用到的几项：字段声明、`edit`（记成“改了哪个字段”的一行）与
 * 兜底用的通用字段表；视图标签的界面是一张样本卡，不读入口。哪种情形由场景 id 定（见 `LAYOUT_MODES`）。
 */
import {computed, defineComponent, h, shallowRef} from "vue";

import FieldTable from "nbook/plugins/canon/web/components/groups/FieldTable.vue";
import EntryText from "nbook/plugins/canon/web/components/text/EntryText.vue";
import type {ComponentViewContext} from "nbook/plugins/canon/web/component-views";
import {TAG_VIEW_PROPS} from "nbook/plugins/canon/web/tag-kit";
import type {TagKit, TagViewSlot} from "nbook/plugins/canon/web/tag-kit";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof EntryText>(() => props.input, ["value", "close", "entry", "edit"]);

/** 版式场景的几种情形：视图标签的界面交没交、登记表读没读到、条目上有没有这个模块、能不能写。 */
const LAYOUT_MODES: Readonly<Record<string, {readonly view: TagViewSlot["status"]; readonly loaded: boolean; readonly module: boolean; readonly blocked: string | null}>> = {
    "layout-person": {view: "ready", loaded: true, module: true, blocked: null},
    "layout-person-english": {view: "ready", loaded: true, module: true, blocked: null},
    "layout-fallback": {view: "none", loaded: true, module: true, blocked: null},
    "layout-pending": {view: "loading", loaded: false, module: true, blocked: null},
    "layout-no-module": {view: "ready", loaded: true, module: false, blocked: null},
    "layout-blocked": {view: "ready", loaded: true, module: true, blocked: "先不算还没发生的情节"},
};
const mode = computed(() => LAYOUT_MODES[props.scene] ?? null);

/** 样本里插件交来的人物资料卡：只画几行固定的资料，不读入口。 */
const SampleFacts = defineComponent({
    name: "SampleFacts",
    // 照插件界面的写法声明收到的属性（`TagViewProps`），不让它们落到根元素上。
    props: TAG_VIEW_PROPS,
    setup: () => () => h("dl", {class: "m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-[var(--radius-control)] border border-[var(--border-color)] p-3 text-[length:var(--text-sm)]"}, [
        ["性别", "女"], ["年龄", "17 岁"], ["身份", "隐退的魔法少女"],
    ].flatMap(([label, value]) => [h("dt", {class: "text-[var(--text-muted)]"}, label), h("dd", {class: "m-0"}, value)])),
});
const row = (path: string, label: string, display: string) => ({path, label, display, unknown: false, incomplete: false, mark: null});
const SampleFieldTable = defineComponent({
    name: "SampleFieldTable",
    setup: () => () => h(FieldTable, {rows: [row("character.性别", "性别", "女"), row("character.年龄", "年龄", "17 岁"), row("character.身份", "身份", "隐退的魔法少女")], editing: true}),
});

const PERSON_TYPE = "nbook.canon.person";
const tags = computed((): TagKit | null => {
    const now = mode.value;
    if (now === null) return null;
    const declaration = {title: {"zh-CN": "人物资料", "en-US": "Person facts"}, display: "block" as const, component: PERSON_TYPE, usage: "资料卡。", looks: "性别、年龄、身份。", example: "<PersonFacts />"};
    const slot: TagViewSlot = now.view === "ready" ? {status: "ready", component: SampleFacts} : now.view === "failed" ? {status: "failed", reason: "加载失败"} : {status: now.view};
    return {
        registry: () => (now.loaded ? ({} as ReturnType<TagKit["registry"]>) : null),
        tag: (name) => (name === "PersonFacts" ? {id: "nbook.canon.PersonFacts", plugin: "nbook.canon", name, declaration: declaration as never} : undefined),
        view: () => slot,
        names: (name) => ({title: name === "PersonFacts" ? declaration.title : name, attribute: (attribute) => attribute}),
    };
});
/** 点了就地改的值以后入口收到的调用；Lab 里没有编辑器，写在卡片下面一行。 */
const edited = shallowRef("");
const viewContext = computed(() => {
    const now = mode.value;
    if (now === null) return null;
    const context = {
        entry: "xingxia",
        namespace: "character",
        blocked: now.blocked,
        declarations: [
            {id: "性格", label: "性格", kind: "text", hint: "遇事怎么反应，最在意什么"},
            {id: "说话方式", label: "说话方式", kind: "text", hint: "口头禅、语气、对不同的人怎么称呼"},
        ],
        edit: (path: string) => {
            edited.value = path;
        },
        FieldTable: SampleFieldTable,
    } as unknown as ComponentViewContext;
    return (type: string): ComponentViewContext | null => (now.module && type === PERSON_TYPE ? context : null);
});
const layoutProps = computed(() => (mode.value === null ? {} : {tags: tags.value, viewContext: viewContext.value, module: mode.value.module ? PERSON_TYPE : null}));
</script>

<template>
    <div class="w-full px-3">
        <EntryText data-lab-subject class="w-full" v-bind="{...subject.bindings.value, ...layoutProps}">
            <template #origin="{address}"><p class="text-[length:var(--text-sm)] text-[var(--text-muted)]">（{{ address.path }} 的来历由 OriginList 画，见它的场景）</p></template>
        </EntryText>
        <p v-if="edited !== ''" class="mt-3 text-[length:var(--text-xs)] text-[var(--text-muted)]">（改 {{ edited }}：编辑器由条目页的入口给，Lab 里没有）</p>
    </div>
</template>
