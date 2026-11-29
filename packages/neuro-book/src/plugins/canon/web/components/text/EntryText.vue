<script setup lang="ts">
/**
 * 条目的文字分页（docs/specs/canon/author-ui.md 输出 10）。块是世界服务给作者的渲染（canon.rendering 输出 7）：源文加值表。这里对源文
 * 跑与内核同一份条目文法，按词法单元画，活的标签换成值表里对应的那一项；对不上的块整块按出错显示。条件只画生效的那一支，判断
 * 未知时写“未知”。页面的 h1 是条目名，文字里的标题降一级（`#` 画成 h2）。
 */
import {computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import type {PropType, VNodeChild} from "vue";
import {decodeHTMLStrict} from "entities";

import "@notnotype/nb-markdown/markdown.css";

import {Button, Popover} from "@notnotype/nb-ui/components";

import type {EntryTextBlock, EntryTextToken, EntryTextValue, LaidOutBlock, TextAddress} from "./entry-text";
import {layoutBlock, placeAddress, placeKey} from "./entry-text";
import {useCanonText} from "../../text";
import type {TagKit} from "../../tag-kit";
import {TagViewGuard} from "../../tag-mount";
import {useTagWords} from "../../tag-words";

const props = withDefaults(defineProps<{
    blocks: readonly EntryTextBlock[];
    /** 这个条目的 id：值节点不写条目时指它自己。 */
    self: string;
    /** 这个条目各字段的“改过”标记，按路径（输出 10）。 */
    marks?: Readonly<Record<string, string>>;
    /** 开着来历的那一处（`placeKey`）；没有时不写。 */
    open?: string;
    /** 右上出“编辑”（没有主文字时是一行“写点什么…”）：进整篇的编辑（输出 39）。 */
    editable?: boolean;
    /** 不能进编辑的原因：非空时那个按钮不可用，悬停写原因。 */
    editReason?: string;
    /** 登记的标签（tags.md）：插件的界面与标题；没有时登记的标签写描述。 */
    tags?: TagKit | null;
}>(), {marks: () => ({}), open: undefined, editable: false, editReason: "", tags: null});

const emit = defineEmits<{
    /** 点了一个值：打开或关上它的来历。`place` 是这一处（`placeKey`）。 */
    (event: "value", place: string): void;
    /** 来历的浮层在页面里被关上（Esc、点页面里别处），或开着的那一处已经不在了：清掉记下的那一处。 */
    (event: "close"): void;
    /** 点了一个条目引用。 */
    (event: "entry", id: string): void;
    /** 点了“编辑”或空态那一行。 */
    (event: "edit"): void;
}>();

defineSlots<{
    /** 开着的那一处的来历，画在贴着它的浮层里。 */
    origin?(props: {address: TextAddress}): unknown;
}>();

const text = useCanonText();
const tagWords = useTagWords(() => props.tags);

const HEADINGS = ["h2", "h3", "h4", "h5", "h5", "h5"] as const;

/** HTML 形式的强调（核心语法的 `htmlMark`，标签名小写）画成的元素。 */
const HTML_MARKS: Readonly<Record<string, string>> = {strong: "strong", b: "strong", em: "em", i: "em", del: "del", s: "del"};

type VValue = Extract<EntryTextValue, {tag: "V"}>;

/** 正在画的那一块的 id（`Block` 的渲染函数里设）。 */
let renderingBlock = "";

const blockList = (layout: LaidOutBlock, list: readonly EntryTextToken[] | undefined): VNodeChild[] => (list ?? []).map((token) => blockToken(layout, token));
const inlineList = (layout: LaidOutBlock, list: readonly EntryTextToken[] | undefined): VNodeChild[] => (list ?? []).map((token) => inlineToken(layout, token));

function blockToken(layout: LaidOutBlock, token: EntryTextToken): VNodeChild {
    switch (token.type) {
        case "space":
        case "def":
        case "checkbox":
            return null;
        // 段落、标题、列表、引用、代码、表格、分隔线的样子来自章节的正文样式（块的根上的 `.nb-markdown`），这里不另写。
        case "paragraph": return h("p", inlineList(layout, token.tokens));
        case "heading": return h(HEADINGS[Math.min(Math.max((token.depth ?? 1) - 1, 0), 5)]!, inlineList(layout, token.tokens));
        case "list": return h(token.ordered === true ? "ol" : "ul", (token.items ?? []).map((item) => h("li", blockList(layout, item.tokens))));
        case "blockquote": return h("blockquote", blockList(layout, token.tokens));
        case "code": return h("pre", h("code", token.text ?? ""));
        case "hr": return h("hr");
        // 表格比内容列宽时在自己的框里横向滚动，不把页面撑出横向滚动条。
        case "table": return h("div", {class: "overflow-x-auto"}, h("table", h("tbody", [token.header ?? [], ...(token.rows ?? [])].map((row) => h("tr", row.map((cell) => h("td", inlineList(layout, cell.tokens))))))));
        default: return inlineToken(layout, token);
    }
}

function inlineToken(layout: LaidOutBlock, token: EntryTextToken): VNodeChild {
    switch (token.type) {
        // 正文里的实体（`&lt;`）在词法单元里还是原文，画成它表示的字；转义的字已经是那个字。
        case "text": return token.tokens !== undefined ? inlineList(layout, token.tokens) : decodeHTMLStrict(token.text ?? token.raw);
        case "escape": return token.text ?? "";
        case "strong": return h("strong", inlineList(layout, token.tokens));
        case "em": return h("em", inlineList(layout, token.tokens));
        case "del": return h("del", inlineList(layout, token.tokens));
        // HTML 形式的强调（`<strong>…</strong>` 等，编辑器写回读不回来的强调时用它）：与 Markdown 的写法画成同样的元素。
        case "htmlMark": return h(HTML_MARKS[String(token.tag)] ?? "span", inlineList(layout, token.tokens));
        case "codespan": return h("code", token.text ?? "");
        case "br":
        case "htmlBreak":
        case "html":
            return h("br");
        // 链接只显示文字，图片写说明。
        case "link": return inlineList(layout, token.tokens);
        case "image": return decodeHTMLStrict(token.text ?? "");
        case "entryTag": return tagNode(layout, typeof token.tag === "number" ? token.tag : -1);
        case "entryIf": return conditionNode(layout, token);
        default: return token.tokens !== undefined ? inlineList(layout, token.tokens) : token.raw;
    }
}

const muted = (content: string): VNodeChild => h("span", {class: "text-[var(--text-muted)]"}, content);

function tagNode(layout: LaidOutBlock, tag: number): VNodeChild {
    const value = layout.valueOf(tag);
    if (value === undefined) return null;
    if ("needsPlugin" in value || "invalid" in value || "registered" in value) return pluginTagNode(value);
    switch (value.tag) {
        case "V": return valueNode(value as VValue);
        case "Ref": {
            const ref = value as Extract<EntryTextValue, {tag: "Ref"}>;
            return refNode(ref.id, ref.name, ref.deleted);
        }
        case "Image": return muted((value as Extract<EntryTextValue, {tag: "Image"}>).caption);
        default: return null;
    }
}

type PluginValue = Extract<EntryTextValue, {needsPlugin: true} | {invalid: unknown} | {registered: true}>;

/**
 * 画的时候出过错的插件组件，按这一处（块 id 与标签起点）记组件与值：同一个组件拿同一组值不再挂，写“没有界面”；组件重新交付或值换了
 * 再试一次（同富文本的小块）。
 */
const brokenViews = shallowRef<ReadonlyMap<string, {readonly component: unknown; readonly values: unknown}>>(new Map());
type RegisteredValue = Extract<EntryTextValue, {registered: true}>;

/**
 * 插件的标签（author-ui.md 输出 48）：没登记的写“需要插件”，写法对不上的写标题（警示的下划线，悬停写第一个问题），登记了的画插件的
 * 界面（没有界面时写描述，悬停写原因；登记表还没读到、界面还在加载时照等值）。登记了的整个是按钮，点开浮层列出它读的字段，每个值
 * 同值按钮（点了看来历）。阅读视图里一律照行内画（块级只在富文本里判，author-ui.md 输出 48）。
 */
function pluginTagNode(value: PluginValue): VNodeChild {
    if ("needsPlugin" in value) return h("span", {"class": "canon-tag canon-tag--needs-plugin", "data-chip-tag": value.tag, "data-chip-state": "needs-plugin", "title": `<${value.tag} />`}, text("value.needsPlugin"));
    const title = tagWords.title(value.tag);
    if ("invalid" in value) return h("span", {"class": "canon-tag canon-tag--invalid", "data-chip-tag": value.tag, "data-chip-state": "invalid", "title": tagWords.mismatch(value.tag, value.invalid)}, title);
    const loaded = (props.tags?.registry() ?? null) !== null;
    const slot = props.tags?.view(value.tag) ?? {status: "none" as const};
    const block = renderingBlock;
    const key = `${block}:${String(value.start)}`;
    const broke = slot.status === "ready" && brokenViews.value.get(key)?.component === slot.component && brokenViews.value.get(key)?.values === value.values;
    const state = slot.status === "ready" && !broke ? "value" : slot.status === "loading" || !loaded ? "pending" : "view-missing";
    const open = tagOpen.value?.key === key;
    const face = state === "value" && slot.status === "ready"
        ? h(TagViewGuard, {
            view: slot.component,
            viewProps: {attributes: value.attributes, values: value.values, description: value.description, display: "inline", state: "value"},
            fallback: value.description,
            onFailed: () => {
                brokenViews.value = new Map(brokenViews.value).set(key, {component: slot.component, values: value.values});
            },
        })
        : value.description;
    return h("button", {
        "type": "button",
        "class": ["canon-tag", open ? "canon-tag--open" : ""],
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        "aria-label": value.description,
        "title": state === "view-missing" ? text(slot.status === "none" ? "chipEdit.noViewReason" : "chipEdit.viewFailedReason") : undefined,
        "data-chip-tag": value.tag,
        "data-chip-state": state,
        "data-tag-key": key,
        "onClick": (event: MouseEvent) => toggleTag({key, name: value.tag, block, start: value.start}, event.currentTarget as HTMLElement),
    }, face);
}

function refNode(id: string, name: string, deleted: boolean): VNodeChild {
    if (deleted) return muted(name !== "" ? name : text("value.deletedRef"));
    return h("button", {type: "button", class: "text-[var(--accent-main)] hover:underline", onClick: () => emit("entry", id)}, name);
}

/** 条件：画生效的那一支；没有生效的支时，有判断未知就写“未知”（警告色），都不成立就什么都不画。 */
function conditionNode(layout: LaidOutBlock, token: EntryTextToken): VNodeChild {
    const branches = token.branches ?? [];
    const head = layout.valueOf(branches[0]?.head ?? -1) as Extract<EntryTextValue, {result: unknown}> | undefined;
    const taken = head?.taken ?? null;
    if (taken !== null) return inlineList(layout, branches[taken]?.tokens);
    const unknown = branches.some((branch) => {
        const value = layout.valueOf(branch.head);
        return value !== undefined && "result" in value && value.result === null;
    });
    return unknown ? h("span", {class: "text-[var(--status-warning)]"}, text("value.unknown")) : null;
}

function valueNode(node: VValue): VNodeChild {
    // 读不到的值：带说明的一句（canon.rendering 输出 6）；算出来的值不可点，悬停是式子原文；图片写说明；值是引用的同条目引用。
    if (node.unavailable !== undefined) return muted(node.unavailable);
    if (node.expr !== undefined) return h("span", {class: "text-[var(--text-secondary)]", title: node.expr}, node.unknown === true ? text("value.unknown") : node.display);
    if (node.image !== undefined) return muted(node.image.caption);
    const address: TextAddress = {entry: node.entry ?? props.self, path: node.path ?? ""};
    const place = placeKey(renderingBlock, node.start, address);
    // 收起期间（点到了页外）按钮不算展开：再点它只是重新展开，不发 `value`（发了宿主会当作再点一下关上）。
    const open = props.open === place && !collapsed.value;
    const shown = node.unknown === true ? text("value.unknown") : node.display;
    const mark = address.entry === props.self ? props.marks[address.path] : undefined;
    const warn = node.unknown === true || node.incomplete !== undefined;
    return [
        h("button", {
            "type": "button",
            "class": ["canon-value", warn ? "text-[var(--status-warning)]" : "", open ? "canon-value-open" : ""],
            "aria-haspopup": "dialog",
            "aria-expanded": open,
            "aria-label": text("value.label", {label: node.label ?? address.path, value: shown}),
            "data-value": `${address.entry}|${address.path}`,
            "data-place": place,
            "data-label": node.label ?? address.path,
            "onClick": () => {
                if (collapsed.value && props.open === place) collapsed.value = false;
                else emit("value", place);
            },
        }, shown),
        node.incomplete === undefined ? null : h("span", {class: "ml-1 text-[length:var(--text-xs)] text-[var(--status-warning)]"}, text("value.incomplete")),
        mark === undefined ? null : h("span", {class: "ml-1 text-[length:var(--text-xs)] text-[var(--text-muted)]"}, mark),
    ];
}

/**
 * 每块读好、对好的结果，按块对象留着：块的数据不变（换了内容的块是新对象），父组件为了别的 prop 重画、或找来历画在哪块时不重新分词。
 */
type SourceBlock = Extract<EntryTextBlock, {source: string}>;
const layouts = new WeakMap<SourceBlock, ReturnType<typeof layoutBlock>>();
function layoutOf(block: SourceBlock): ReturnType<typeof layoutBlock> {
    let laid = layouts.get(block);
    if (laid === undefined) {
        laid = layoutBlock(block.source, block.values);
        layouts.set(block, laid);
    }
    return laid;
}

const failedBlock = (body: string, reason: string): VNodeChild => h("div", {"class": "my-2", "data-block-error": ""}, [
    h("p", {class: "whitespace-pre-wrap"}, body),
    h("p", {class: "text-[length:var(--text-xs)] text-[var(--status-danger)]"}, text("value.blockFailed", {reason})),
]);

const Block = defineComponent({
    name: "EntryTextBlock",
    props: {block: {type: Object as PropType<EntryTextBlock>, required: true}},
    setup(blockProps) {
        return () => {
            const block = blockProps.block;
            if ("error" in block) return failedBlock(block.text, block.error.message);
            const laid = layoutOf(block);
            // 值表与源文对不上（前后端的文法不是同一版这类）：整块按出错显示，不按位置猜。
            if ("mismatch" in laid) return failedBlock(block.source, laid.mismatch);
            // 值按钮要知道自己在哪一块（“哪一处”的键）：渲染函数同步执行，画这一块期间记在模块里。
            renderingBlock = block.id;
            try {
                return h("div", {"class": "nb-markdown", "data-block": block.id}, blockList(laid, laid.tokens));
            } finally {
                renderingBlock = "";
            }
        };
    },
});

/* ---------- 插件标签的浮层：它读的字段（author-ui.md 输出 10、48） ---------- */

/** 开着浮层的那个标签：哪一块、起点与标签名。内容不存快照，按它从此刻的块里现取。 */
interface OpenTag {
    readonly key: string;
    readonly name: string;
    readonly block: string;
    readonly start: number;
}
const tagOpen = shallowRef<OpenTag | null>(null);
/** 浮层贴着的按钮：关上以后留着，内容随浮层一起淡出。 */
const tagAnchor = shallowRef<HTMLElement | null>(null);
const tagShown = shallowRef<OpenTag | null>(null);
const toggleTag = (tag: OpenTag, button: HTMLElement): void => {
    if (tagOpen.value?.key === tag.key) {
        closeTag();
        return;
    }
    tagAnchor.value = button;
    tagShown.value = tag;
    tagOpen.value = tag;
};
/** 浮层画的那个标签此刻的值项：块换了、值变了跟着变；那个标签已经不在了为 null。 */
const tagValue = computed((): RegisteredValue | null => {
    const tag = tagShown.value;
    if (tag === null) return null;
    const block = props.blocks.find((item) => item.id === tag.block);
    if (block === undefined || !("values" in block)) return null;
    const found = block.values.find((item) => item.start === tag.start && item.tag === tag.name && "registered" in item);
    return (found as RegisteredValue | undefined) ?? null;
});
/** 浮层里的各个字段：地址、哪一处（同值按钮的 `placeKey`）、显示名与值。 */
const tagFields = computed(() => {
    const tag = tagShown.value;
    const value = tagValue.value;
    if (tag === null || value === null) return [];
    return Object.values(value.values).map((value) => {
        const address: TextAddress = {entry: value.entry ?? props.self, path: value.path ?? ""};
        return {address, place: placeKey(tag.block, tag.start, address), label: value.label ?? address.path, shown: value.unknown === true ? text("value.unknown") : value.display, warn: value.unknown === true || value.incomplete !== undefined};
    });
});
/** 开着的来历是这个浮层里的一处：来历画在浮层里，不另开来历的浮层。 */
const inTagPopover = (place: string | undefined): boolean => place !== undefined && tagFields.value.some((field) => field.place === place);
function closeTag(): void {
    if (inTagPopover(props.open)) emit("close");
    tagOpen.value = null;
}
/** 浮层上一次的字段（哪几处）：标签不在了时据此判断开着的来历是不是浮层里的。 */
let fieldsBefore: string[] = [];
watch(tagFields, (fields) => {
    if (fields.length > 0) fieldsBefore = fields.map((field) => field.place);
}, {flush: "sync"});
// 块变了：浮层跟着重新贴到这个标签的按钮上；标签已经不在了就关上，浮层里开着的来历一起清掉（字段按变之前的算）。
watch(() => props.blocks, () => {
    const open = tagOpen.value;
    if (open === null) return;
    if (tagValue.value === null) {
        const before = new Set(fieldsBefore);
        if (props.open !== undefined && before.has(props.open)) emit("close");
        tagOpen.value = null;
        return;
    }
    void nextTick(() => {
        const button = root.value?.querySelector<HTMLElement>(`[data-tag-key="${CSS.escape(open.key)}"]`) ?? null;
        if (tagOpen.value === open && button !== null) tagAnchor.value = button;
    });
});

/* ---------- 来历的浮层（输出 11） ---------- */

const root = ref<HTMLElement | null>(null);
/** 开着的那一处的值按钮：浮层锚在它上面。画完才找得到（块是渲染函数画的）。 */
const anchor = shallowRef<HTMLElement | null>(null);
/**
 * 交给浮层的锚点：关上以后还留着上一个。按 Esc 关上时宿主马上清掉记下的那一处（`anchor` 随之为空），原语却要等浮层卸下才把
 * 焦点还给锚点，那时它得还在。
 */
const held = shallowRef<HTMLElement | null>(null);
watch(anchor, (now) => {
    if (now !== null) held.value = now;
});
/**
 * 作者点到条目页外面（标签条、设定树）时浮层只收起，记下的那一处留着：切到别的标签再回来（重新挂上）时照它打开。
 * 页面里点别处、按 Esc 才清掉（发 `close`）。
 */
const collapsed = ref(false);
/** 最近一次按下落在哪：浮层关上时据此分辨点的是页面里还是页面外。 */
let pressed: EventTarget | null = null;
let escaped = false;
const press = (event: PointerEvent): void => {
    pressed = event.target;
};
onMounted(() => document.addEventListener("pointerdown", press, true));
onBeforeUnmount(() => document.removeEventListener("pointerdown", press, true));

const findAnchor = (): void => {
    const place = props.open;
    if (tagOpen.value !== null && inTagPopover(place)) {
        anchor.value = null;
        return;
    }
    anchor.value = place === undefined ? null : (root.value?.querySelector<HTMLElement>(`[data-place="${CSS.escape(place)}"]`) ?? null);
    // 记着的那一处已经不在了（块改了、值换了）：清掉。块还没读到（空的）时不算。
    if (place !== undefined && anchor.value === null && props.blocks.length > 0) emit("close");
};
// 换了开着的那一处：先前收起的作废。块变了（重读、世界变了）：重新找按钮，找不到就清掉。
watch(() => props.open, () => {
    collapsed.value = false;
});
watch(() => [props.open, props.blocks], () => void nextTick(findAnchor), {immediate: true});

/** 浮层里画的那一处：同 `held`，关上以后留着，内容随浮层一起淡出，不先变空。 */
const heldAddress = shallowRef<TextAddress | null>(null);
watch(() => props.open, (now) => {
    if (now !== undefined) heldAddress.value = placeAddress(now);
}, {immediate: true, flush: "sync"});

/**
 * 浮层的边在打开时按值按钮上下哪边地方大选定，之后内容变高（再显示更早的、重读）不换边：避让只在这一边上挪，免得读回来时整个翻过去。
 */
const side = shallowRef<"bottom" | "top">("bottom");
watch(anchor, (now) => {
    if (now === null) return;
    const rect = now.getBoundingClientRect();
    side.value = window.innerHeight - rect.bottom >= rect.top || window.innerHeight - rect.bottom >= window.innerHeight * 0.6 ? "bottom" : "top";
});

const onPopover = (open: boolean): void => {
    if (open) return;
    const page = root.value?.closest("[data-entry-page]") ?? root.value;
    const inPage = escaped || (pressed instanceof Node && page !== null && page !== undefined && page.contains(pressed));
    escaped = false;
    if (inPage) emit("close");
    else collapsed.value = true;
};
const markEscape = (): void => {
    escaped = true;
};
</script>

<template>
    <div ref="root" class="entry-text min-w-0 text-[var(--text-main)]" data-entry-text>
        <!--
            根上只能有这一个元素，注释也要写在它里面：开发构建保留模板里的注释，根上多一条注释，组件的根就成了片段。条目页把本
            组件直接放在先出后进的 `Transition` 里，根是片段时退场收不了尾，换上来的编辑视图一直不出现（生产构建剥掉注释，看不出来）。
        -->
        <!-- 能点的是阅读视图（`data-entry-text`）；不能点的是编辑时的预览，另一个标记：找“回到阅读视图了没有”的地方不该认到它。 -->
        <!--
            没有主文字（输出 39）：能写时是整行可点的一行淡字“写点什么…”（读屏名“开始写”），点了进编辑，不放一颗主按钮把空页衬得更空；
            写不了时这一行不能点、悬停写原因；不能写的读者只看到“还没有主文字”。
        -->
        <div v-if="props.blocks.length === 0" class="my-2">
            <button
                v-if="props.editable"
                type="button"
                class="entry-text__empty"
                :disabled="props.editReason !== ''"
                :title="props.editReason !== '' ? props.editReason : undefined"
                :aria-label="text('textEdit.start')"
                data-text-empty
                data-text-edit
                @click="emit('edit')"
            >
                <span class="i-lucide-pencil-line size-4 shrink-0" aria-hidden="true" />{{ text("textEdit.prompt") }}
            </button>
            <p v-else class="text-[var(--text-muted)]" data-text-empty>{{ text("block.empty") }}</p>
        </div>
        <div v-else-if="props.editable" class="flex justify-end">
            <Button size="sm" variant="ghost" :disabled="props.editReason !== ''" :title="props.editReason !== '' ? props.editReason : undefined" data-text-edit @click="emit('edit')">
                <span class="i-lucide-pencil-line mr-1 size-3.5" aria-hidden="true" />{{ text("textEdit.edit") }}
            </Button>
        </div>
        <section v-for="block in props.blocks" :key="block.id" class="entry-text__block">
            <Block :block="block" />
        </section>
        <Popover
            :open="anchor !== null && !collapsed"
            :anchor="held"
            :side="side"
            align="start"
            :label="held === null ? undefined : text('origin.dialog', {label: held.dataset.label ?? ''})"
            @update:open="onPopover"
        >
            <section
                v-if="held !== null && heldAddress !== null"
                class="entry-text__origin"
                tabindex="0"
                data-origin-popover
                @keydown.esc="markEscape"
            >
                <slot name="origin" :address="heldAddress" />
            </section>
        </Popover>
        <Popover :open="tagOpen !== null" :anchor="tagAnchor" align="start" :label="tagShown === null ? undefined : tagWords.title(tagShown.name)" @update:open="(open: boolean) => { if (!open) closeTag(); }">
            <section v-if="tagShown !== null" class="entry-text__tag" data-chip-popover="tag" tabindex="0">
                <p class="entry-text__tag-title">{{ tagWords.title(tagShown.name) }}</p>
                <div v-for="field in tagFields" :key="field.place" class="entry-text__tag-row">
                    <div class="flex items-baseline justify-between gap-3">
                        <span class="text-[var(--text-secondary)]">{{ field.label }}</span>
                        <button
                            type="button"
                            class="canon-value"
                            :class="[field.warn ? 'text-[var(--status-warning)]' : '', props.open === field.place ? 'canon-value-open' : '']"
                            :aria-expanded="props.open === field.place"
                            :aria-label="text('value.label', {label: field.label, value: field.shown})"
                            :data-value="`${field.address.entry}|${field.address.path}`"
                            :data-place="field.place"
                            :data-label="field.label"
                            @click="emit('value', field.place)"
                        >{{ field.shown }}</button>
                    </div>
                    <section v-if="props.open === field.place" class="entry-text__origin entry-text__origin--inline" data-origin-popover>
                        <slot name="origin" :address="field.address" />
                    </section>
                </div>
            </section>
        </Popover>
    </div>
</template>

<style scoped>
.entry-text__empty {
    display: flex;
    width: calc(100% + 1rem);
    align-items: center;
    gap: 0.5rem;
    margin-inline: -0.5rem;
    padding: 0.5rem;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.entry-text__empty:hover:not(:disabled),
.entry-text__empty:focus-visible {
    background: var(--bg-hover);
    color: var(--text-secondary);
}
.entry-text__empty:disabled {
    cursor: not-allowed;
}
/*
 * 正文的样子与章节一致（`@notnotype/nb-markdown/markdown.css`）：字号、行距、段距取章节纸面的缺省值（不跟“Markdown 正文”
 * 的设置：那是编辑器插件给章节控件的）。块与块之间同样隔一个段距：段距在块里按正文的字号算，这里照同一个字号算。
 */
.entry-text {
    --markdown-font-size: 17px;
    --markdown-line-height: 1.95;
    --markdown-block-gap: 1.1em;
}
.entry-text__block + .entry-text__block {
    margin-top: calc(var(--markdown-font-size) * 1.1);
}
:deep(.canon-value) {
    border-bottom: 1px dotted var(--accent-main);
    padding: 0 1px;
    cursor: pointer;
}
:deep(.canon-value:hover),
:deep(.canon-value-open) {
    background: var(--bg-hover);
    border-radius: 3px;
}
/* 插件的标签：按钮本身不画常驻的框，悬停才显出可点（设计顾问 11-29）。 */
:deep(.canon-tag) {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    vertical-align: middle;
    padding: 0 2px;
    border-radius: 4px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
:deep(button.canon-tag:hover),
:deep(.canon-tag--open) {
    background: var(--bg-hover);
}
:deep(.canon-tag--needs-plugin) {
    cursor: default;
    color: var(--text-muted);
}
:deep(.canon-tag--invalid) {
    cursor: default;
    text-decoration: underline wavy var(--status-warning);
}
:deep(.canon-tag:focus-visible) {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
}
.entry-text__tag {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: min(360px, calc(100vw - 56px));
    max-height: 60vh;
    overflow-y: auto;
    outline: none;
}
.entry-text__tag-title {
    font-weight: 600;
}
.entry-text__origin--inline {
    width: auto;
}
.entry-text__origin {
    width: min(416px, calc(100vw - 56px));
    max-height: 60vh;
    overflow-y: auto;
    /* 来历读取期间先占三行的高度，读回来时浮层不跳。 */
    min-height: 5.5rem;
    line-height: 1.5rem;
    user-select: text;
    border-radius: 4px;
    outline: none;
}
/* 打开时焦点先落在浮层这一块上（读屏读出“某某的来历”）：用键盘时看得到焦点在哪。 */
.entry-text__origin:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
}
:deep(.canon-value:focus-visible) {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
}
</style>
