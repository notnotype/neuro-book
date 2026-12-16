<script setup lang="ts">
/**
 * 一组短文字的输入（同名 .md）：加删与键盘由 reka-ui 的 TagsInput 承担，本组件管分隔符、去空白、去重与外观。
 * 给了候选时末尾的输入兼作 combobox：列表是 `SuggestionMenu`（不抢焦点），上下键、回车、Escape 由这里处理，写法同 `SearchSelect`。
 */
import {TagsInputInput, TagsInputItem, TagsInputItemDelete, TagsInputItemText, TagsInputRoot} from "reka-ui";
import type {AcceptableInputValue} from "reka-ui";
import {computed, nextTick, ref, useAttrs, useId, watch} from "vue";

import {useUiText} from "../../text-port";
import {categoryColorTokens} from "../../utils/category-color";
import {moveRoving, type RovingMove} from "../../utils/roving";
import SuggestionMenu from "../popup/SuggestionMenu.vue";
import {suggestionMenuOptions, suggestionOptionId, type SuggestionMenuGroup} from "../popup/suggestion-menu";
import type {ControlSize} from "../shared-types";
import {useFieldContext} from "./field-context";

export type TagInputSize = Extract<ControlSize, "sm" | "md">;
export type TagInputVariant = "default" | "bare";

const props = withDefaults(defineProps<{
    modelValue?: string[];
    id?: string;
    size?: TagInputSize;
    variant?: TagInputVariant;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    invalid?: boolean;
    removeLabel?: string;
    suggestions?: readonly string[];
    /** 项的分类色：项的文字到任意 CSS 颜色；没列到的项是缺省的灰（同名 .md）。 */
    itemColors?: Readonly<Record<string, string>>;
    listLabel?: string;
}>(), {
    modelValue: () => [],
    id: "",
    size: "md",
    variant: "default",
    placeholder: "",
    disabled: false,
    readonly: false,
    invalid: false,
    removeLabel: undefined,
    suggestions: () => [],
    itemColors: undefined,
    listLabel: undefined,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string[]): void;
}>();

defineOptions({inheritAttrs: false});

const attrs = useAttrs();
const field = useFieldContext();
const text = useUiText();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);

/** 半角逗号、全角逗号与顿号都分隔：中文作者打“青石镇、北山”与英文的 “a, b” 一样拆。 */
const DELIMITER = /[,，、]/u;

/**
 * 交给 reka 的值。reka 自己记一份（passive），加项时先把打的字原样放进去再通知：空白项、重复项要在这里清掉，
 * 并且换一个新数组交回，即使清完与原值相同，它才会丢掉自己记着的那一项。
 */
const items = ref<string[]>([...props.modelValue]);
watch(() => props.modelValue, (next) => {
    items.value = [...next];
});

function clean(values: ReadonlyArray<AcceptableInputValue>): string[] {
    const seen = new Set<string>();
    for (const value of values) {
        const item = String(value).trim();
        if (item !== "") seen.add(item);
    }
    return [...seen];
}

/** reka 加项、删项都走这里：打的字已经变成一项（或删了一项），候选列表收起；从候选里选的留着列表接着选。 */
function onUpdate(next: AcceptableInputValue[], keepOpen = false): void {
    const cleaned = clean(next);
    items.value = cleaned;
    if (cleaned.length !== props.modelValue.length || cleaned.some((item, index) => item !== props.modelValue[index])) emit("update:modelValue", cleaned);
    if (!keepOpen) open.value = false;
    // reka 加项后才清空输入框：下一轮再读，搜索词跟着输入框。
    void nextTick(() => {
        query.value = inputElement()?.value ?? "";
    });
}

const rootRef = ref<{$el: HTMLElement} | null>(null);
const inputRef = ref<{$el: HTMLInputElement} | null>(null);
const inputElement = (): HTMLInputElement | null => inputRef.value?.$el ?? null;
const menuId = `nb-tag-input-${useId()}-listbox`;
/** 列表开着（打字、下键、点箭头打开；失焦、Escape、打的字加成一项时收起）。没有可列的候选时即使开着也不显示。 */
const open = ref(false);
/** 末尾输入里还没加的字：按它过滤候选。 */
const query = ref("");
/** 键盘高亮的候选；打字时不默认高亮第一项，回车照旧把打的字加成一项，候选之外的名字也加得进去。 */
const activeId = ref<string | null>(null);
const composing = ref(false);

const hasSuggestions = computed(() => props.suggestions.length > 0 && !props.readonly && !props.disabled);
/** 还能加的候选：去空白、去重，已经加了的不列，顺序照宿主给的。都加完了末尾的箭头就不显示，不留一个点了没反应的按钮。 */
const remaining = computed(() => {
    const taken = new Set(items.value);
    return [...new Set(props.suggestions.map((value) => value.trim()))].filter((value) => value !== "" && !taken.has(value));
});
/** 列表里的候选：还能加的里面按包含打的字（不分大小写）过滤。项的 id 就是文字。 */
const groups = computed((): SuggestionMenuGroup[] => {
    const needle = query.value.trim().toLocaleLowerCase();
    const candidates = remaining.value.filter((value) => needle === "" || value.toLocaleLowerCase().includes(needle));
    return [{id: "suggestions", items: candidates.map((value) => ({id: value, label: value}))}];
});
const choosable = computed(() => suggestionMenuOptions(groups.value));
const menuShown = computed(() => hasSuggestions.value && open.value && choosable.value.length > 0);
const activeDescendant = computed(() => {
    const index = choosable.value.findIndex((item) => item.id === activeId.value);
    return menuShown.value && index >= 0 ? suggestionOptionId(menuId, index) : undefined;
});
watch(choosable, (list) => {
    if (!list.some((item) => item.id === activeId.value)) activeId.value = null;
});
/** 列表的名字：给了 `listLabel` 用它，否则指向字段的标签。 */
const listLabelledby = computed(() => (props.listLabel === undefined ? field?.labelId.value : undefined));

function openMenu(): void {
    if (!hasSuggestions.value || open.value) return;
    open.value = true;
    activeId.value = null;
}

function closeMenu(): void {
    open.value = false;
    activeId.value = null;
}

function choose(value: string): void {
    const input = inputElement();
    if (input !== null) input.value = "";
    query.value = "";
    activeId.value = null;
    onUpdate([...items.value, value], true);
}

function move(action: RovingMove): void {
    const list = choosable.value;
    const next = moveRoving(list, list.findIndex((item) => item.id === activeId.value), action, (item) => item.disabled === true);
    activeId.value = next < 0 ? null : list[next]!.id;
}

function onInput(event: Event): void {
    if (composing.value) return;
    query.value = (event.target as HTMLInputElement).value;
    openMenu();
}

function onCompositionEnd(event: CompositionEvent): void {
    composing.value = false;
    onInput(event);
}

/**
 * 在根上按捕获阶段先拿到末尾输入的按键，处理过的不再往下（reka）也不往外冒：选候选的回车不该被外面的表单或窗口当成提交，
 * 收列表的 Escape 不该关掉外面的窗口。回车选候选时 `choose` 先清空输入框，reka 即使收到也读到空串、不会再把打的字加成一项。
 * 组字中的回车与方向键归输入法（Chrome 给的 keyCode 是 229），同 `SearchSelect`。
 */
function onKeydownCapture(event: KeyboardEvent): void {
    if (!hasSuggestions.value || event.target !== inputElement() || event.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        openMenu();
        move(event.key === "ArrowDown" ? "next" : "prev");
    } else if (event.key === "Enter" && menuShown.value && activeId.value !== null) {
        event.preventDefault();
        event.stopPropagation();
        choose(activeId.value);
    } else if (event.key === "Escape" && menuShown.value) {
        // 收起列表就是这次 Escape 的全部：不冒到外面的窗口、对话框去关它们。
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
    }
}

/** 末尾输入上的监听：reka 的 `TagsInputInput` 不声明这些事件，经属性对象落到 input 上。 */
const inputListeners = {
    onInput,
    onCompositionstart: () => {
        composing.value = true;
    },
    onCompositionend: onCompositionEnd,
    onBlur: closeMenu,
};

/** 末尾的箭头：按下不让输入失焦，开合整张候选列表。 */
function onToggleMousedown(event: MouseEvent): void {
    event.preventDefault();
    inputElement()?.focus();
    if (menuShown.value) closeMenu();
    else openMenu();
}

function removeText(item: string): string {
    return props.removeLabel === undefined ? text("tagInput.remove", {item}) : props.removeLabel.replaceAll("{{item}}", item);
}

const frameClass = computed(() => {
    const size = props.size === "sm" ? "min-h-[var(--control-h-sm)] text-[length:var(--text-xs)]" : "min-h-[var(--control-h-md)] text-[length:var(--text-sm)]";
    if (props.variant === "bare") return [size, "bg-transparent"];
    return [size, "nb-ui-control px-[calc(var(--control-px)*0.5)] py-[3px] rounded-[var(--radius-control)] border bg-[var(--control-surface)]", isInvalid.value ? "nb-ui-control-invalid" : ""];
});
/** 给了分类色的项：底与字色按分类色的配方写进两个变量（项的类名读它们、缺省是灰）；无效的颜色字符串让变量失效，项回到缺省的灰。 */
function itemStyle(item: string): Record<string, string> | undefined {
    const color = props.itemColors?.[item];
    if (color === undefined) return undefined;
    const tokens = categoryColorTokens(color);
    return {"--nb-tag-bg": tokens.bg, "--nb-tag-fg": tokens.fg};
}
const chipClass = computed(() => (props.size === "sm" ? "h-5 px-[5px]" : "h-[22px] px-[7px]"));
const toggleClass = computed(() => (props.size === "sm" ? "h-5 w-5" : "h-6 w-6"));

/** 给了候选时末尾的输入是 combobox；调用方自己写的 `aria-*` 在后面，盖得过这里。 */
const comboboxAttrs = computed((): Record<string, unknown> => (hasSuggestions.value
    ? {
        "role": "combobox",
        "aria-autocomplete": "list",
        "aria-expanded": menuShown.value ? "true" : "false",
        "aria-controls": menuShown.value ? menuId : undefined,
        "aria-activedescendant": activeDescendant.value,
    }
    : {}));

/** 读屏属性落在末尾的输入上（名字写在外层读屏读不到），其余落在根上；只读时没有输入，全部落在根上。 */
const splitAttrs = computed(() => {
    const aria: Record<string, unknown> = {};
    const root: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) (!props.readonly && (key.startsWith("aria-") || key === "role") ? aria : root)[key] = value;
    return {aria, root};
});
</script>

<template>
    <TagsInputRoot
        ref="rootRef"
        v-bind="{...splitAttrs.root, onKeydownCapture}"
        :model-value="items"
        :delimiter="DELIMITER"
        add-on-paste
        add-on-blur
        :disabled="props.disabled"
        class="flex w-full flex-wrap items-center gap-[4px] text-[var(--text-main)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60"
        :class="frameClass"
        @update:model-value="onUpdate"
    >
        <TagsInputItem
            v-for="item in items"
            :key="item"
            :value="item"
            class="inline-flex max-w-full items-center gap-[2px] rounded-[max(2px,calc(var(--radius-control)-4px))] bg-[var(--nb-tag-bg,color-mix(in_srgb,var(--text-main)_8%,transparent))] text-[var(--nb-tag-fg,inherit)] outline-none data-[state=active]:shadow-[0_0_0_1px_var(--accent-main)]"
            :class="chipClass"
            :style="itemStyle(item)"
        >
            <TagsInputItemText class="min-w-0 break-all" />
            <TagsInputItemDelete
                v-if="!props.readonly"
                class="inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[2px] text-[var(--text-muted)] hover:text-[var(--text-main)] focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none"
                v-bind="{title: removeText(item)}"
                :aria-label="removeText(item)"
            >
                <span class="i-lucide-x h-3 w-3" aria-hidden="true" />
            </TagsInputItemDelete>
        </TagsInputItem>
        <TagsInputInput
            v-if="!props.readonly"
            ref="inputRef"
            v-bind="{...comboboxAttrs, ...splitAttrs.aria, ...inputListeners, id: props.id || field?.inputId.value || undefined}"
            :placeholder="items.length === 0 ? props.placeholder : ''"
            :aria-invalid="isInvalid || undefined"
            :aria-describedby="field?.ariaDescribedby.value"
            class="nb-ui-native-input min-w-[4em] flex-1 bg-transparent text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)]"
        />
        <!-- 不进 Tab 顺序：键盘用下键打开，同 `SearchSelect` 的箭头。 -->
        <span
            v-if="hasSuggestions && remaining.length > 0"
            class="ml-auto inline-flex shrink-0 cursor-pointer items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
            :class="toggleClass"
            aria-hidden="true"
            data-nb-tag-input-toggle
            @mousedown="onToggleMousedown"
        >
            <span
                class="i-lucide-chevron-down h-3.5 w-3.5 transition-transform [transition-duration:var(--motion-move)] [transition-timing-function:var(--ease-layout)]"
                :class="menuShown ? 'rotate-180' : ''"
            />
        </span>
    </TagsInputRoot>
    <SuggestionMenu
        v-if="hasSuggestions"
        :id="menuId"
        :groups="groups"
        :active-id="activeId"
        :anchor="menuShown ? rootRef?.$el ?? null : null"
        :label="props.listLabel"
        :labelledby="listLabelledby"
        match-anchor-width
        @highlight="(id: string) => (activeId = id)"
        @select="choose"
    />
</template>
