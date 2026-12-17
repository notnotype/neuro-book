<script setup lang="ts">
/**
 * 编辑器全部非模态锚定浮层：
 * 1. 候选 B 选区浮动菜单（AnchoredPopover + Toolbar）
 * 2. 候选 B 斜杠块插入菜单（SuggestionMenu）
 * 3. 方言块编辑微条（提示块 / 双语对照 / 对齐 / 注音）
 * 4. 私有批注读写卡片（带锁图标与状态，不写解释性文字）
 * 5. 链接读写卡片（协议限定为 http / https / mailto）
 */
import type {CommentInfo} from "@notnotype/nb-markdown/editor";
import {
    AnchoredPopover,
    Badge,
    Button,
    DropdownMenu,
    IconButton,
    Input,
    SegmentedControl,
    Select,
    Separator,
    SuggestionMenu,
    Textarea,
    Tooltip,
} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, SegmentedControlOption, SegmentedControlValue, SuggestionMenuGroup} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";

import type {VirtualAnchor} from "./editor-helpers";
import {ALIGN_ITEMS, CALLOUT_KIND_OPTIONS, HEADING_ITEMS, isSiteAllowedHref, READONLY_REASON} from "./model";
import type {ActiveDialectBlock, AlignOption, CalloutKind, PaletteSwatch} from "./model";
import StudioEditorColorPopover from "./StudioEditorColorPopover.vue";
import type {EditorToolbarSnapshot} from "./StudioEditorFixedToolbar.vue";

const props = defineProps<{
    compact: boolean;
    touchMode: boolean;
    slashSide: "auto" | "top" | "bottom";
    overlayCapPx: number;
    readonly: boolean;
    snapshot: EditorToolbarSnapshot;
    textColors: readonly PaletteSwatch[];
    highlightColors: readonly PaletteSwatch[];
    // 候选 B 选区菜单
    selectionOpen: boolean;
    selectionAnchor: VirtualAnchor | null;
    // 候选 B 斜杠菜单
    slashMenuId: string;
    slashGroups: readonly SuggestionMenuGroup[];
    slashActiveId: string | null;
    slashAnchor: VirtualAnchor | null;
    // 方言块编辑微条（callout / bilingual / align）
    dialectBlock: ActiveDialectBlock | null;
    dialectAnchor: VirtualAnchor | null;
    dialectFocusRequest: number;
    // 注音小卡
    rubyOpen: boolean;
    rubyAnchor: VirtualAnchor | null;
    rubyInitial: string;
    rubyCanRemove: boolean;
    // 批注卡片
    commentOpen: boolean;
    commentAnchor: VirtualAnchor | null;
    commentMode: "view" | "write";
    commentItems: readonly CommentInfo[];
    commentCursorIndex: number;
    commentIsNew: boolean;
    commentInitialBody: string;
    commentQuote: string;
    // 链接卡片
    linkOpen: boolean;
    linkAnchor: VirtualAnchor | null;
    linkNeedLabel: boolean;
    linkInitialLabel: string;
    linkInitialHref: string;
    linkCanRemove: boolean;
}>();

const emit = defineEmits<{
    (event: "action", id: string): void;
    (event: "pick-text-color", color: string | null): void;
    (event: "pick-highlight-color", color: string | null): void;
    (event: "slash-select", id: string): void;
    (event: "slash-highlight", id: string): void;
    (event: "update-callout", payload: {type: CalloutKind; title: string}): void;
    (event: "update-bilingual", text: string): void;
    (event: "update-align", value: AlignOption): void;
    (event: "unwrap-dialect"): void;
    (event: "dialect-focus", active: boolean): void;
    (event: "focus-editor"): void;
    (event: "ruby-save", text: string): void;
    (event: "ruby-remove"): void;
    (event: "ruby-close"): void;
    (event: "comment-step", delta: -1 | 1): void;
    (event: "comment-start-edit"): void;
    (event: "comment-save", body: string): void;
    (event: "comment-delete"): void;
    (event: "comment-close"): void;
    (event: "link-save", payload: {href: string; label: string}): void;
    (event: "link-remove"): void;
    (event: "link-close"): void;
}>();

const selectionRef = useTemplateRef<{contains: (node: Node | null) => boolean}>("selectionRef");
const slashRef = useTemplateRef<{contains: (node: Node | null) => boolean}>("slashRef");
const dialectRef = useTemplateRef<{contains: (node: Node | null) => boolean}>("dialectRef");
const rubyRef = useTemplateRef<{contains: (node: Node | null) => boolean}>("rubyRef");
const commentRef = useTemplateRef<{contains: (node: Node | null) => boolean}>("commentRef");
const linkRef = useTemplateRef<{contains: (node: Node | null) => boolean}>("linkRef");

const dialectBarEl = ref<HTMLElement | null>(null);
const rubyCardEl = ref<HTMLElement | null>(null);
const commentCardEl = ref<HTMLElement | null>(null);
const linkCardEl = ref<HTMLElement | null>(null);

const calloutTitleDraft = ref("");
const bilingualDraft = ref("");
const rubyDraft = ref("");
const commentDraft = ref("");
const linkHrefDraft = ref("");
const linkLabelDraft = ref("");

const keepEditorFocus = {
    onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
    },
};

const alignSegmentOptions: SegmentedControlOption[] = ALIGN_ITEMS.map((item) => ({
    value: item.value,
    iconClass: item.iconClass,
    title: item.label,
}));

const selectionMoreItems = computed<DropdownMenuItemData[]>(() => [
    ...HEADING_ITEMS.map((item) => ({
        id: item.id,
        label: item.label,
        type: "radio" as const,
        group: "sel-heading",
        checked: props.snapshot.headingId === item.id,
    })),
    {id: "sep-sel-1", label: "", separator: true},
    {id: "superscript", label: "上标", iconClass: "i-lucide-superscript"},
    {id: "subscript", label: "下标", iconClass: "i-lucide-subscript"},
    {id: "code", label: "行内代码", iconClass: "i-lucide-code"},
    {id: "sep-sel-2", label: "", separator: true},
    {id: "clear-format", label: "清除格式", iconClass: "i-lucide-remove-formatting"},
]);


const actionBtnSize = computed<"xs" | "touch">(() => (props.touchMode ? "touch" : "xs"));
const inputSize = computed<"sm" | "md">(() => (props.touchMode ? "md" : "sm"));
const activeComment = computed<CommentInfo | null>(() => props.commentItems[props.commentCursorIndex] ?? props.commentItems[0] ?? null);
const linkTrimmed = computed(() => linkHrefDraft.value.trim());
const linkInvalid = computed(() => linkTrimmed.value !== "" && !isSiteAllowedHref(linkTrimmed.value));
const linkCanSubmit = computed(() => linkTrimmed.value !== "" && isSiteAllowedHref(linkTrimmed.value));

function focusFirstInput(container: HTMLElement | null): void {
    nextTick(() => {
        const target = container?.querySelector<HTMLElement>("input, textarea");
        target?.focus();
    });
}

watch(
    () => [props.dialectBlock?.kind, props.dialectBlock?.pos, props.dialectBlock?.calloutTitle, props.dialectBlock?.bilingualText] as const,
    () => {
        const block = props.dialectBlock;
        if (block?.kind === "callout") {
            const next = block.calloutTitle ?? "";
            if (calloutTitleDraft.value !== next) calloutTitleDraft.value = next;
        } else if (block?.kind === "bilingual") {
            const next = block.bilingualText ?? "";
            if (bilingualDraft.value !== next) bilingualDraft.value = next;
        }
    },
    {immediate: true},
);

watch(
    () => props.dialectFocusRequest,
    (count) => {
        if (count > 0 && props.dialectBlock !== null) focusFirstInput(dialectBarEl.value);
    },
);

watch(
    () => [props.rubyOpen, props.rubyInitial] as const,
    ([open, initial]) => {
        if (!open) return;
        rubyDraft.value = initial;
        focusFirstInput(rubyCardEl.value);
    },
    {immediate: true},
);

watch(
    () => [props.commentOpen, props.commentMode, props.commentInitialBody] as const,
    ([open, mode, initial]) => {
        if (!open || mode !== "write") return;
        commentDraft.value = initial;
        focusFirstInput(commentCardEl.value);
    },
    {immediate: true},
);

watch(
    () => [props.linkOpen, props.linkInitialHref, props.linkInitialLabel] as const,
    ([open, href, label]) => {
        if (!open) return;
        linkHrefDraft.value = href;
        linkLabelDraft.value = label;
        focusFirstInput(linkCardEl.value);
    },
    {immediate: true},
);

function handleCalloutTypeChange(value: string): void {
    emit("update-callout", {type: value as CalloutKind, title: calloutTitleDraft.value});
}

function handleCalloutTitleInput(value: string): void {
    calloutTitleDraft.value = value;
    emit("update-callout", {type: props.dialectBlock?.calloutType ?? "NOTE", title: value});
}

function handleBilingualInput(value: string): void {
    bilingualDraft.value = value;
    emit("update-bilingual", value);
}

function handleAlignSegment(value: SegmentedControlValue): void {
    if (typeof value === "string") emit("update-align", value as AlignOption);
}

function handleDialectKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        emit("focus-editor");
    }
}

function submitRuby(): void {
    const trimmed = rubyDraft.value.trim();
    if (trimmed === "") {
        if (props.rubyCanRemove) emit("ruby-remove");
        return;
    }
    emit("ruby-save", trimmed);
}

function handleRubyKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter") {
        event.preventDefault();
        submitRuby();
    } else if (event.key === "Escape") {
        event.preventDefault();
        emit("ruby-close");
    }
}

function submitComment(): void {
    const trimmed = commentDraft.value.trim();
    if (trimmed === "") return;
    emit("comment-save", trimmed);
}

function handleCommentKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") {
        event.preventDefault();
        emit("comment-close");
    } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        submitComment();
    }
}

function submitLink(): void {
    if (!linkCanSubmit.value) return;
    emit("link-save", {href: linkTrimmed.value, label: linkLabelDraft.value.trim()});
}

function handleLinkKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter") {
        event.preventDefault();
        submitLink();
    } else if (event.key === "Escape") {
        event.preventDefault();
        emit("link-close");
    }
}

function contains(node: Node | null): boolean {
    if (node === null) return false;
    if (
        selectionRef.value?.contains(node) ||
        slashRef.value?.contains(node) ||
        dialectRef.value?.contains(node) ||
        rubyRef.value?.contains(node) ||
        commentRef.value?.contains(node) ||
        linkRef.value?.contains(node)
    ) {
        return true;
    }
    // 浮层内部再打开的 Select / DropdownMenu / Popover 也会传送到 body。
    return node instanceof Element && node.closest("[data-reka-popper-content-wrapper]") !== null;
}

defineExpose({contains});
</script>

<template>
    <!-- 候选 B：选区浮动菜单（窄屏落到选区下方，避开移动浏览器系统剪贴板条） -->
    <AnchoredPopover
        ref="selectionRef"
        :open="selectionOpen"
        :anchor="selectionAnchor"
        :side="compact ? 'bottom' : 'top'"
        align="center"
        :side-offset="8"
    >
        <div class="nse-selection-menu" :class="{'nse-selection-menu--compact': compact}" :style="{maxWidth: `${overlayCapPx}px`}" data-editor-selection-menu>
            <div role="toolbar" aria-orientation="horizontal" aria-label="选区格式菜单" class="nse-selection-menu__bar flex min-w-0 flex-row items-center gap-0.5">
                <Tooltip text="粗体（Ctrl+B）">
                    <IconButton
                        icon-class="i-lucide-bold"
                        size="sm"
                        :variant="snapshot.bold ? 'accent' : 'default'"
                        aria-label="粗体"
                        :aria-pressed="snapshot.bold"
                        data-selection-action="bold"
                        @click="emit('action', 'bold')"
                    />
                </Tooltip>
                <Tooltip text="斜体 / 楷体强调（Ctrl+I）">
                    <IconButton
                        icon-class="i-lucide-italic"
                        size="sm"
                        :variant="snapshot.italic ? 'accent' : 'default'"
                        aria-label="斜体"
                        :aria-pressed="snapshot.italic"
                        data-selection-action="italic"
                        @click="emit('action', 'italic')"
                    />
                </Tooltip>
                <Tooltip text="删除线（Ctrl+Shift+S）">
                    <IconButton
                        icon-class="i-lucide-strikethrough"
                        size="sm"
                        :variant="snapshot.strike ? 'accent' : 'default'"
                        aria-label="删除线"
                        :aria-pressed="snapshot.strike"
                        data-selection-action="strike"
                        @click="emit('action', 'strike')"
                    />
                </Tooltip>
                <Tooltip text="高亮">
                    <IconButton
                        icon-class="i-lucide-highlighter"
                        size="sm"
                        :variant="snapshot.highlight ? 'accent' : 'default'"
                        aria-label="高亮"
                        :aria-pressed="snapshot.highlight"
                        data-selection-action="highlight-toggle"
                        @click="emit('action', 'highlight-toggle')"
                    />
                </Tooltip>
                <StudioEditorColorPopover
                    :text-colors="textColors"
                    :highlight-colors="highlightColors"
                    :current-text-color="snapshot.textColor"
                    :current-highlight-color="snapshot.highlightColor"
                    button-size="sm"
                    :side="compact ? 'bottom' : 'top'"
                    test-id-prefix="selection"
                    @pick-text="emit('pick-text-color', $event)"
                    @pick-highlight="emit('pick-highlight-color', $event)"
                />
                <Separator orientation="vertical" class="nse-float-sep" />
                <Tooltip text="注音">
                    <IconButton
                        icon-class="i-lucide-spell-check"
                        size="sm"
                        :variant="snapshot.ruby ? 'accent' : 'default'"
                        :disabled="!snapshot.canRuby && !snapshot.ruby"
                        aria-label="注音"
                        :aria-pressed="snapshot.ruby"
                        data-selection-action="ruby"
                        @click="emit('action', 'ruby')"
                    />
                </Tooltip>
                <Tooltip text="链接（Ctrl+K）">
                    <IconButton
                        icon-class="i-lucide-link"
                        size="sm"
                        :variant="snapshot.link ? 'accent' : 'default'"
                        :disabled="!snapshot.canLink"
                        aria-label="链接"
                        :aria-pressed="snapshot.link"
                        data-selection-action="link"
                        @click="emit('action', 'link')"
                    />
                </Tooltip>
                <Tooltip text="私有批注（Ctrl+Alt+M）">
                    <IconButton
                        icon-class="i-lucide-message-square-plus"
                        size="sm"
                        :variant="snapshot.inComment ? 'accent' : 'default'"
                        :disabled="!snapshot.canComment && !snapshot.inComment"
                        aria-label="私有批注"
                        data-selection-action="comment"
                        @click="emit('action', 'comment')"
                    />
                </Tooltip>
                <DropdownMenu
                    :items="selectionMoreItems"
                    align="end"
                    :side="compact ? 'bottom' : 'top'"
                    :content-props="keepEditorFocus"
                    @select="emit('action', $event)"
                >
                    <Tooltip text="更多格式">
                        <IconButton
                            icon-class="i-lucide-ellipsis"
                            size="sm"
                            aria-label="更多格式"
                            data-selection-action="more-menu"
                        />
                    </Tooltip>
                </DropdownMenu>
            </div>
        </div>
    </AnchoredPopover>

    <!-- 候选 B：空段落行首斜杠块插入菜单 -->
    <SuggestionMenu
        ref="slashRef"
        :id="slashMenuId"
        :groups="slashGroups"
        :active-id="slashActiveId"
        :anchor="slashAnchor"
        :side="slashSide"
        label="插入块"
        empty-text="无匹配块"
        :side-offset="6"
        @highlight="emit('slash-highlight', $event)"
    />

    <!-- 方言块编辑微条（提示块 / 双语对照 / 对齐） -->
    <AnchoredPopover
        ref="dialectRef"
        :open="dialectBlock !== null && !readonly"
        :anchor="dialectAnchor"
        side="top"
        :align="compact ? 'center' : 'start'"
        :side-offset="6"
    >
        <div
            v-if="dialectBlock !== null"
            ref="dialectBarEl"
            class="nse-dialect-bar"
            :class="{'nse-dialect-bar--touch': touchMode}"
            :style="{maxWidth: `${overlayCapPx}px`}"
            @focusin="emit('dialect-focus', true)"
            @focusout="emit('dialect-focus', contains($event.relatedTarget as Node | null))"
        >
            <template v-if="dialectBlock.kind === 'callout'">
                <Select
                    :model-value="dialectBlock.calloutType ?? 'NOTE'"
                    :options="CALLOUT_KIND_OPTIONS"
                    :size="inputSize"
                    class="w-[92px] shrink-0 nse-dialect-select"
                    aria-label="提示块类型"
                    data-dialect-callout-type
                    @update:model-value="handleCalloutTypeChange"
                />
                <Separator orientation="vertical" class="nse-float-sep" />
                <Input
                    :model-value="calloutTitleDraft"
                    variant="bare"
                    :size="inputSize"
                    placeholder="提示块标题…"
                    class="nse-dialect-input"
                    aria-label="提示块标题"
                    data-dialect-callout-title
                    @update:model-value="handleCalloutTitleInput"
                    @keydown="handleDialectKeydown"
                />
                <Tooltip text="转为正文">
                    <IconButton
                        icon-class="i-lucide-ungroup"
                        :size="actionBtnSize"
                        aria-label="转为正文"
                        data-dialect-unwrap
                        @click="emit('unwrap-dialect')"
                    />
                </Tooltip>
            </template>

            <template v-else-if="dialectBlock.kind === 'bilingual'">
                <span class="i-lucide-languages nse-dialect-icon" aria-hidden="true" />
                <Input
                    :model-value="bilingualDraft"
                    variant="bare"
                    :size="inputSize"
                    placeholder="输入对照译文…"
                    class="nse-dialect-input nse-dialect-input--wide"
                    aria-label="对照译文"
                    data-dialect-bilingual-text
                    @update:model-value="handleBilingualInput"
                    @keydown="handleDialectKeydown"
                />
                <Tooltip text="取消双语对照">
                    <IconButton
                        icon-class="i-lucide-ungroup"
                        :size="actionBtnSize"
                        aria-label="取消双语对照"
                        data-dialect-unwrap
                        @click="emit('unwrap-dialect')"
                    />
                </Tooltip>
            </template>

            <template v-else-if="dialectBlock.kind === 'align'">
                <template v-if="touchMode">
                    <div class="nse-dialect-align-touch" role="group" aria-label="对齐方式" data-dialect-align-control>
                        <IconButton
                            v-for="item in ALIGN_ITEMS"
                            :key="item.value"
                            :icon-class="item.iconClass"
                            size="touch"
                            :variant="(dialectBlock.alignValue ?? 'left') === item.value ? 'accent' : 'default'"
                            :aria-label="item.label"
                            :aria-pressed="(dialectBlock.alignValue ?? 'left') === item.value"
                            @click="emit('update-align', item.value)"
                        />
                    </div>
                </template>
                <SegmentedControl
                    v-else
                    :model-value="dialectBlock.alignValue ?? 'left'"
                    :options="alignSegmentOptions"
                    size="xs"
                    variant="raised"
                    aria-label="对齐方式"
                    data-dialect-align-control
                    @update:model-value="handleAlignSegment"
                />
            </template>
        </div>
    </AnchoredPopover>

    <!-- 注音编辑微条 -->
    <AnchoredPopover
        ref="rubyRef"
        :open="rubyOpen && !readonly"
        :anchor="rubyAnchor"
        side="top"
        align="center"
        :side-offset="8"
    >
        <div ref="rubyCardEl" class="nse-dialect-bar" :class="{'nse-dialect-bar--touch': touchMode}" :style="{maxWidth: `${overlayCapPx}px`}" data-dialect-editor="ruby">
            <span class="i-lucide-spell-check nse-dialect-icon" aria-hidden="true" />
            <Input
                v-model="rubyDraft"
                variant="bare"
                :size="inputSize"
                placeholder="输入读音…"
                class="nse-dialect-input"
                aria-label="注音读音"
                data-ruby-input
                @keydown="handleRubyKeydown"
            />
            <Tooltip text="应用注音">
                <IconButton
                    icon-class="i-lucide-check"
                    :size="actionBtnSize"
                    variant="accent"
                    aria-label="应用注音"
                    data-ruby-save
                    @click="submitRuby"
                />
            </Tooltip>
            <Tooltip v-if="rubyCanRemove" text="移除注音">
                <IconButton
                    icon-class="i-lucide-trash-2"
                    :size="actionBtnSize"
                    variant="danger"
                    aria-label="移除注音"
                    data-ruby-remove
                    @click="emit('ruby-remove')"
                />
            </Tooltip>
        </div>
    </AnchoredPopover>

    <!-- 私有批注读写卡片：用锁图标与“私有批注”状态标识可见性，不加解释段落 -->
    <AnchoredPopover
        ref="commentRef"
        :open="commentOpen"
        :anchor="commentAnchor"
        :side="touchMode ? 'top' : 'bottom'"
        :align="compact ? 'center' : 'start'"
        :side-offset="8"
    >
        <div ref="commentCardEl" class="nse-card" :class="{'nse-card--touch': touchMode}" :style="{maxWidth: `${overlayCapPx}px`}" role="dialog" aria-label="私有批注" data-editor-comment-card>
            <div class="nse-card__head">
                <div class="nse-card__title-group">
                    <Badge tone="warning" variant="soft" size="sm" icon-class="i-lucide-lock">
                        私有批注
                    </Badge>
                    <span v-if="commentMode === 'view' && commentItems.length > 1" class="nse-card__counter" data-comment-counter>
                        {{ commentCursorIndex + 1 }} / {{ commentItems.length }}
                    </span>
                </div>
                <div class="nse-card__actions">
                    <template v-if="commentMode === 'view'">
                        <template v-if="commentItems.length > 1">
                            <IconButton
                                icon-class="i-lucide-chevron-up"
                                :size="actionBtnSize"
                                aria-label="上一条批注"
                                data-comment-prev
                                @click="emit('comment-step', -1)"
                            />
                            <IconButton
                                icon-class="i-lucide-chevron-down"
                                :size="actionBtnSize"
                                aria-label="下一条批注"
                                data-comment-next
                                @click="emit('comment-step', 1)"
                            />
                        </template>
                        <Tooltip :text="readonly ? READONLY_REASON : '编辑批注'">
                            <span class="nse-tip-host">
                                <IconButton
                                    icon-class="i-lucide-pencil"
                                    :size="actionBtnSize"
                                    :disabled="readonly"
                                    aria-label="编辑批注"
                                    data-comment-edit
                                    @click="emit('comment-start-edit')"
                                />
                            </span>
                        </Tooltip>
                        <Tooltip :text="readonly ? READONLY_REASON : '删除批注'">
                            <span class="nse-tip-host">
                                <IconButton
                                    icon-class="i-lucide-trash-2"
                                    :size="actionBtnSize"
                                    variant="danger"
                                    :disabled="readonly"
                                    aria-label="删除批注"
                                    data-comment-delete
                                    @click="emit('comment-delete')"
                                />
                            </span>
                        </Tooltip>
                    </template>
                    <IconButton
                        icon-class="i-lucide-x"
                        :size="actionBtnSize"
                        aria-label="关闭批注卡片"
                        data-comment-close
                        @click="emit('comment-close')"
                    />
                </div>
            </div>

            <Separator />

            <p v-if="commentQuote" class="nse-card__quote">
                {{ commentQuote }}
            </p>

            <p v-if="commentMode === 'view' && activeComment !== null" class="nse-card__body" data-comment-body>
                {{ activeComment.body }}
            </p>

            <template v-else-if="commentMode === 'write'">
                <Textarea
                    v-model="commentDraft"
                    variant="bare"
                    :size="inputSize"
                    autosize
                    :min-rows="2"
                    :max-rows="6"
                    line-height="1.65"
                    placeholder="写下批注意见…"
                    aria-label="批注意见"
                    data-comment-input
                    @keydown="handleCommentKeydown"
                />
                <div class="nse-card__foot">
                    <Button variant="ghost" :size="actionBtnSize" data-comment-cancel @click="emit('comment-close')">
                        取消
                    </Button>
                    <Button
                        variant="primary"
                        :size="actionBtnSize"
                        :disabled="commentDraft.trim() === ''"
                        data-comment-save
                        @click="submitComment"
                    >
                        {{ commentIsNew ? "添加" : "保存" }}
                    </Button>
                </div>
            </template>
        </div>
    </AnchoredPopover>

    <!-- 链接读写卡片（仅放行 http / https / mailto） -->
    <AnchoredPopover
        ref="linkRef"
        :open="linkOpen && !readonly"
        :anchor="linkAnchor"
        :side="touchMode ? 'top' : 'bottom'"
        :align="compact ? 'center' : 'start'"
        :side-offset="8"
    >
        <div ref="linkCardEl" class="nse-card" :class="{'nse-card--touch': touchMode}" :style="{maxWidth: `${overlayCapPx}px`}" role="dialog" aria-label="编辑链接" data-editor-link-card>
            <div class="nse-card__head">
                <span class="nse-card__heading">链接</span>
                <IconButton
                    icon-class="i-lucide-x"
                    :size="actionBtnSize"
                    aria-label="关闭链接卡片"
                    data-link-close
                    @click="emit('link-close')"
                />
            </div>
            <Input
                v-if="linkNeedLabel"
                v-model="linkLabelDraft"
                :size="inputSize"
                placeholder="显示文字"
                aria-label="显示文字"
                data-link-label-input
                @keydown="handleLinkKeydown"
            />
            <Input
                v-model="linkHrefDraft"
                :size="inputSize"
                inputmode="url"
                placeholder="https://…"
                :invalid="linkInvalid"
                aria-label="链接地址"
                data-link-href-input
                @keydown="handleLinkKeydown"
            />
            <div class="nse-card__foot nse-card__foot--split">
                <span class="nse-card__error" role="alert" data-link-error>
                    {{ linkInvalid ? "仅支持 http / https / mailto" : "" }}
                </span>
                <div class="nse-card__foot-btns">
                    <Button
                        v-if="linkCanRemove"
                        variant="danger-ghost"
                        :size="actionBtnSize"
                        data-link-remove
                        @click="emit('link-remove')"
                    >
                        移除
                    </Button>
                    <Button
                        variant="primary"
                        :size="actionBtnSize"
                        :disabled="!linkCanSubmit"
                        data-link-save
                        @click="submitLink"
                    >
                        应用
                    </Button>
                </div>
            </div>
        </div>
    </AnchoredPopover>
</template>

<style scoped>
.nse-selection-menu {
    padding: var(--space-2);
    max-width: calc(100vw - var(--space-6));
    user-select: none;
}

.nse-selection-menu--compact {
    overflow-x: auto;
    scrollbar-width: none;
}

.nse-selection-menu--compact::-webkit-scrollbar {
    display: none;
}

.nse-selection-menu__bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-wrap: nowrap;
}

.nse-float-sep {
    height: 16px;
    margin-inline: var(--space-1);
}

.nse-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.nse-dialect-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    max-width: min(440px, calc(100vw - var(--space-6)));
    user-select: none;
}

.nse-dialect-bar--touch {
    width: min(360px, calc(100vw - var(--space-6)));
    padding: var(--space-2) var(--space-3);
    gap: var(--space-2);
}

.nse-dialect-bar--touch .nse-dialect-input,
.nse-dialect-bar--touch .nse-dialect-input--wide {
    flex: 1;
    width: auto;
}

.nse-dialect-align-touch {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    gap: var(--space-2);
}

.nse-dialect-select {
    flex: 0 0 92px;
    width: 92px;
}

.nse-dialect-icon {
    font-size: var(--text-sm);
    color: var(--text-muted);
    flex-shrink: 0;
}

.nse-dialect-input {
    width: 156px;
    min-width: 0;
}

.nse-dialect-input--wide {
    width: min(280px, calc(100vw - 120px));
}

.nse-card {
    width: min(320px, calc(100vw - var(--space-6)));
    padding: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nse-card--touch {
    width: min(358px, calc(100vw - var(--space-6)));
    padding: var(--space-4) var(--space-5);
    gap: var(--space-3);
}

.nse-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 24px;
}

.nse-card__title-group {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.nse-card__heading {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.nse-card__counter {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nse-card__actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
}

.nse-card__quote {
    margin: 0;
    padding-left: var(--space-3);
    border-left: calc(var(--border-w) * 2) solid var(--divider);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-card__body {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    color: var(--text-main);
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    user-select: text;
}

.nse-card__foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
}

.nse-card__foot--split {
    justify-content: space-between;
    min-height: 24px;
}

.nse-card__foot-btns {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    flex-shrink: 0;
}

.nse-card__error {
    font-size: var(--text-2xs);
    color: var(--status-danger);
    line-height: 1.3;
    min-height: 1em;
}
</style>
