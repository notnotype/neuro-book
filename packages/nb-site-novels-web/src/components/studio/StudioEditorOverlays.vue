<script setup lang="ts">
/**
 * 写作台编辑器的全部非模态锚定浮层：
 * 1. 空段落行首的斜杠块插入菜单；
 * 2. 方言块编辑微条（提示块、双语对照、对齐块）；
 * 3. 注音微条；
 * 4. 私有批注读写卡（锁图标与“私有批注”标明可见性）；
 * 5. 链接读写卡（协议限定为 http、https、mailto，没写进文档时显示失败反馈）。
 * 它只画状态、发事件，不碰编辑器；状态与处理函数在 `use-editor-tools.ts`。
 */
import type {CommentInfo} from "@notnotype/nb-markdown/editor";
import {AnchoredPopover, Badge, Button, IconButton, Input, SegmentedControl, Select, Separator, SuggestionMenu, Textarea, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue, SelectOption, SuggestionMenuGroup} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {useNovelsText} from "../../text";
import type {VirtualAnchor} from "./editor-anchors";
import {isSiteAllowedHref} from "./editor-language";
import {isImeKeydown} from "./editor-model";
import {ALIGN_ITEMS, CALLOUT_KINDS} from "./editor-tools-model";
import type {ActiveDialectBlock, AlignOption, CalloutKind} from "./editor-tools-model";
import type {LinkCardFailure} from "./use-editor-tools";

const props = defineProps<{
    /** 触控布局：卡片居中、控件用触控尺寸（nb-ui 的输入没有触控档，用 `md`）。 */
    touch: boolean;
    readonly: boolean;
    /** 浮层最宽不超过稿面容器宽度减边；0 表示不限（容器还没量出来）。 */
    overlayCapPx: number;
    slashMenuId: string;
    slashGroups: readonly SuggestionMenuGroup[];
    slashActiveId: string | null;
    slashAnchor: VirtualAnchor | null;
    slashSide: "auto" | "top" | "bottom";
    dialectBlock: ActiveDialectBlock | null;
    dialectAnchor: VirtualAnchor | null;
    dialectFocusRequest: number;
    rubyOpen: boolean;
    rubyAnchor: VirtualAnchor | null;
    rubyInitial: string;
    rubyCanRemove: boolean;
    commentOpen: boolean;
    commentAnchor: VirtualAnchor | null;
    commentMode: "view" | "write";
    commentItems: readonly CommentInfo[];
    commentCursorIndex: number;
    commentIsNew: boolean;
    commentInitialBody: string;
    commentQuote: string;
    linkOpen: boolean;
    linkAnchor: VirtualAnchor | null;
    linkNeedLabel: boolean;
    linkInitialLabel: string;
    linkInitialHref: string;
    linkCanRemove: boolean;
    linkFailure: LinkCardFailure;
}>();

const emit = defineEmits<{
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
    (event: "link-input"): void;
    (event: "link-remove"): void;
    (event: "link-close"): void;
}>();

const t = useNovelsText();

type Containing = {contains: (node: Node | null) => boolean};
const slashRef = useTemplateRef<Containing>("slashRef");
const dialectRef = useTemplateRef<Containing>("dialectRef");
const rubyRef = useTemplateRef<Containing>("rubyRef");
const commentRef = useTemplateRef<Containing>("commentRef");
const linkRef = useTemplateRef<Containing>("linkRef");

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

const alignSegmentOptions = computed<SegmentedControlOption[]>(() =>
    ALIGN_ITEMS.map((item) => ({value: item.value, iconClass: item.iconClass, title: t(item.labelKey)})),
);
const calloutOptions = computed<SelectOption[]>(() => CALLOUT_KINDS.map((item) => ({value: item.value, label: t(item.labelKey)})));

const actionBtnSize = computed<"xs" | "touch">(() => (props.touch ? "touch" : "xs"));
const inputSize = computed<"sm" | "md">(() => (props.touch ? "md" : "sm"));
const activeComment = computed<CommentInfo | null>(() => props.commentItems[props.commentCursorIndex] ?? props.commentItems[0] ?? null);
const capStyle = computed(() => (props.overlayCapPx > 0 ? {maxWidth: `${props.overlayCapPx}px`} : undefined));
const linkTrimmed = computed(() => linkHrefDraft.value.trim());
const linkInvalid = computed(() => linkTrimmed.value !== "" && !isSiteAllowedHref(linkTrimmed.value));
const linkCanSubmit = computed(() => linkTrimmed.value !== "" && isSiteAllowedHref(linkTrimmed.value));
const linkErrorText = computed(() => {
    if (linkInvalid.value) return t("studio.editor.tools.linkCard.protocolError");
    return props.linkFailure === "rejected" ? t("studio.editor.tools.linkCard.rejected") : "";
});

/**
 * 浮层打开后把焦点交给卡里的第一个输入框。
 * 卡片内容在 `open` 变真之后的那次渲染才挂载（`AnchoredPopover` 的内容经 Portal 与 Presence），所以触发的那一刻读不到元素：
 * 触发时只记下“要聚焦”，元素出现（或下一个渲染周期里它已在）时再聚焦并清掉记号。`AnchoredPopover` 自己不移焦点。
 * 元素已挂着的情况（批注卡从查看切到写、卡片收起又在同一渲染周期里重开）靠 `trigger` 变化后的 `nextTick` 再试一次。
 */
function focusOnMount(el: Readonly<Ref<HTMLElement | null>>, trigger: () => unknown, wanted: () => boolean): void {
    let pending = false;
    const attempt = (): void => {
        if (!pending || el.value === null) return;
        const input = el.value.querySelector<HTMLElement>("input, textarea");
        if (input === null) return;
        pending = false;
        input.focus();
    };
    watch(
        trigger,
        () => {
            pending = wanted();
            if (pending) void nextTick(attempt);
        },
        {immediate: true},
    );
    watch(el, attempt, {flush: "post"});
}

watch(
    () => [props.dialectBlock?.kind, props.dialectBlock?.pos, props.dialectBlock?.calloutTitle, props.dialectBlock?.bilingualText] as const,
    () => {
        const block = props.dialectBlock;
        if (block?.kind === "callout") {
            // 文档里的标题是去掉首尾空白的（`handleUpdateCallout`）：草稿只差空白时是作者刚敲的，不回填。
            const next = block.calloutTitle ?? "";
            if (calloutTitleDraft.value.trim() !== next) calloutTitleDraft.value = next;
        } else if (block?.kind === "bilingual") {
            const next = block.bilingualText ?? "";
            if (bilingualDraft.value !== next) bilingualDraft.value = next;
        }
    },
    {immediate: true},
);

// 方言微条只在“刚插入双语对照”那一次聚焦（`dialectFocusRequest` 递增）；平时光标移进块里不抢焦点。
focusOnMount(
    dialectBarEl,
    () => props.dialectFocusRequest,
    () => props.dialectFocusRequest > 0 && props.dialectBlock !== null,
);

watch(
    () => [props.rubyOpen, props.rubyInitial] as const,
    ([open, initial]) => {
        if (open) rubyDraft.value = initial;
    },
    {immediate: true},
);
focusOnMount(
    rubyCardEl,
    () => [props.rubyOpen, props.rubyInitial] as const,
    () => props.rubyOpen,
);

watch(
    () => [props.commentOpen, props.commentMode, props.commentInitialBody] as const,
    ([open, mode, initial]) => {
        if (open && mode === "write") commentDraft.value = initial;
    },
    {immediate: true},
);
// 查看模式里没有输入框；切到写模式时卡片不重新挂载，靠 `commentMode` 变化再聚焦。
focusOnMount(
    commentCardEl,
    () => [props.commentOpen, props.commentMode, props.commentInitialBody] as const,
    () => props.commentOpen && props.commentMode === "write",
);

watch(
    () => [props.linkOpen, props.linkInitialHref, props.linkInitialLabel] as const,
    ([open, href, label]) => {
        if (!open) return;
        linkHrefDraft.value = href;
        linkLabelDraft.value = label;
    },
    {immediate: true},
);
focusOnMount(
    linkCardEl,
    () => [props.linkOpen, props.linkInitialHref, props.linkInitialLabel] as const,
    () => props.linkOpen,
);

/**
 * e2e 约定的 `data-studio-slash`（`plan.md`）要落在斜杠菜单的外框上，而 `SuggestionMenu` 不转发属性、外框又传送到了 body：
 * 菜单打开后按列表的 id 找到外框补上。外框随菜单关闭卸载，不用清。nb-ui 的缺口：`SuggestionMenu` 转发属性后可删。
 */
watch(
    () => props.slashAnchor,
    (anchor) => {
        if (anchor === null) return;
        void nextTick(() => document.getElementById(props.slashMenuId)?.closest("[data-suggestion-menu]")?.setAttribute("data-studio-slash", ""));
    },
    {flush: "post"},
);

function handleCalloutTypeChange(value: string | number): void {
    emit("update-callout", {type: String(value) as CalloutKind, title: calloutTitleDraft.value});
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
    if (isImeKeydown(event)) return;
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
    if (isImeKeydown(event)) return;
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
    if (isImeKeydown(event)) return;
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

function handleLinkHrefInput(value: string): void {
    linkHrefDraft.value = value;
    emit("link-input");
}

function handleLinkKeydown(event: KeyboardEvent): void {
    if (isImeKeydown(event)) return;
    if (event.key === "Enter") {
        event.preventDefault();
        submitLink();
    } else if (event.key === "Escape") {
        event.preventDefault();
        emit("link-close");
    }
}

/** 点在浮层里面（含浮层里再打开的下拉，它们传送到 body）算“在里面”，控制器据此决定要不要收卡片。 */
function contains(node: Node | null): boolean {
    if (node === null) return false;
    if (
        slashRef.value?.contains(node) ||
        dialectRef.value?.contains(node) ||
        rubyRef.value?.contains(node) ||
        commentRef.value?.contains(node) ||
        linkRef.value?.contains(node)
    ) {
        return true;
    }
    return node instanceof Element && node.closest("[data-reka-popper-content-wrapper]") !== null;
}

defineExpose({contains});
</script>

<template>
    <!-- 空段落行首斜杠块插入菜单 -->
    <SuggestionMenu
        ref="slashRef"
        :id="slashMenuId"
        :groups="slashGroups"
        :active-id="slashActiveId"
        :anchor="slashAnchor"
        :side="slashSide"
        :label="t('studio.editor.tools.slash.label')"
        :empty-text="t('studio.editor.tools.slash.empty')"
        :side-offset="6"
        @highlight="emit('slash-highlight', $event)"
        @select="emit('slash-select', $event)"
    />

    <!-- 方言块编辑微条（提示块、双语对照、对齐块） -->
    <AnchoredPopover ref="dialectRef" :open="dialectBlock !== null && !readonly" :anchor="dialectAnchor" side="top" :align="touch ? 'center' : 'start'" :side-offset="6">
        <div
            v-if="dialectBlock !== null"
            ref="dialectBarEl"
            class="set-dialect-bar"
            :class="{'set-dialect-bar--touch': touch}"
            :style="capStyle"
            data-studio-dialect-bar
            @focusin="emit('dialect-focus', true)"
            @focusout="emit('dialect-focus', contains($event.relatedTarget as Node | null))"
        >
            <template v-if="dialectBlock.kind === 'callout'">
                <Select
                    :model-value="dialectBlock.calloutType ?? 'NOTE'"
                    :options="calloutOptions"
                    :size="inputSize"
                    class="set-dialect-select"
                    :aria-label="t('studio.editor.tools.calloutCard.type')"
                    data-dialect-callout-type
                    @update:model-value="handleCalloutTypeChange"
                />
                <Separator orientation="vertical" class="set-float-sep" />
                <Input
                    :model-value="calloutTitleDraft"
                    variant="bare"
                    :size="inputSize"
                    :placeholder="t('studio.editor.tools.calloutCard.titlePlaceholder')"
                    class="set-dialect-input"
                    :aria-label="t('studio.editor.tools.calloutCard.title')"
                    data-dialect-callout-title
                    @update:model-value="handleCalloutTitleInput"
                    @keydown="handleDialectKeydown"
                />
                <Tooltip :text="t('studio.editor.tools.calloutCard.unwrap')">
                    <IconButton
                        icon-class="i-lucide-ungroup"
                        :size="actionBtnSize"
                        :aria-label="t('studio.editor.tools.calloutCard.unwrap')"
                        data-dialect-unwrap
                        @click="emit('unwrap-dialect')"
                    />
                </Tooltip>
            </template>

            <template v-else-if="dialectBlock.kind === 'bilingual'">
                <span class="i-lucide-languages set-dialect-icon" aria-hidden="true" />
                <Input
                    :model-value="bilingualDraft"
                    variant="bare"
                    :size="inputSize"
                    :placeholder="t('studio.editor.tools.bilingualCard.placeholder')"
                    class="set-dialect-input set-dialect-input--wide"
                    :aria-label="t('studio.editor.tools.bilingualCard.text')"
                    data-dialect-bilingual-text
                    @update:model-value="handleBilingualInput"
                    @keydown="handleDialectKeydown"
                />
                <Tooltip :text="t('studio.editor.tools.bilingualCard.unwrap')">
                    <IconButton
                        icon-class="i-lucide-ungroup"
                        :size="actionBtnSize"
                        :aria-label="t('studio.editor.tools.bilingualCard.unwrap')"
                        data-dialect-unwrap
                        @click="emit('unwrap-dialect')"
                    />
                </Tooltip>
            </template>

            <template v-else-if="dialectBlock.kind === 'align'">
                <!-- SegmentedControl 没有触控档：触控布局改用四个 touch 档图标按钮。 -->
                <div v-if="touch" class="set-dialect-align-touch" role="group" :aria-label="t('studio.editor.tools.alignMenu')" data-dialect-align-control>
                    <IconButton
                        v-for="item in ALIGN_ITEMS"
                        :key="item.value"
                        :icon-class="item.iconClass"
                        size="touch"
                        :variant="(dialectBlock.alignValue ?? 'left') === item.value ? 'accent' : 'default'"
                        :aria-label="t(item.labelKey)"
                        :aria-pressed="(dialectBlock.alignValue ?? 'left') === item.value"
                        @click="emit('update-align', item.value)"
                    />
                </div>
                <SegmentedControl
                    v-else
                    :model-value="dialectBlock.alignValue ?? 'left'"
                    :options="alignSegmentOptions"
                    size="xs"
                    variant="raised"
                    :aria-label="t('studio.editor.tools.alignMenu')"
                    data-dialect-align-control
                    @update:model-value="handleAlignSegment"
                />
            </template>
        </div>
    </AnchoredPopover>

    <!-- 注音微条 -->
    <AnchoredPopover ref="rubyRef" :open="rubyOpen && !readonly" :anchor="rubyAnchor" side="top" align="center" :side-offset="8">
        <div ref="rubyCardEl" class="set-dialect-bar" :class="{'set-dialect-bar--touch': touch}" :style="capStyle" data-dialect-editor="ruby">
            <span class="i-lucide-spell-check set-dialect-icon" aria-hidden="true" />
            <Input
                v-model="rubyDraft"
                variant="bare"
                :size="inputSize"
                :placeholder="t('studio.editor.tools.rubyCard.placeholder')"
                class="set-dialect-input"
                :aria-label="t('studio.editor.tools.rubyCard.input')"
                data-ruby-input
                @keydown="handleRubyKeydown"
            />
            <Tooltip :text="t('studio.editor.tools.rubyCard.apply')">
                <IconButton
                    icon-class="i-lucide-check"
                    :size="actionBtnSize"
                    variant="accent"
                    :aria-label="t('studio.editor.tools.rubyCard.apply')"
                    data-ruby-save
                    @click="submitRuby"
                />
            </Tooltip>
            <Tooltip v-if="rubyCanRemove" :text="t('studio.editor.tools.rubyCard.remove')">
                <IconButton
                    icon-class="i-lucide-trash-2"
                    :size="actionBtnSize"
                    variant="danger"
                    :aria-label="t('studio.editor.tools.rubyCard.remove')"
                    data-ruby-remove
                    @click="emit('ruby-remove')"
                />
            </Tooltip>
        </div>
    </AnchoredPopover>

    <!-- 私有批注读写卡：用锁图标与“私有批注”标明可见性 -->
    <AnchoredPopover ref="commentRef" :open="commentOpen" :anchor="commentAnchor" :side="touch ? 'top' : 'bottom'" :align="touch ? 'center' : 'start'" :side-offset="8">
        <div
            ref="commentCardEl"
            class="set-card"
            :class="{'set-card--touch': touch}"
            :style="capStyle"
            role="dialog"
            :aria-label="t('studio.editor.tools.commentCard.title')"
            data-editor-comment-card
        >
            <div class="set-card__head">
                <div class="set-card__title-group">
                    <Badge tone="warning" variant="soft" size="sm" icon-class="i-lucide-lock">
                        {{ t("studio.editor.tools.commentCard.title") }}
                    </Badge>
                    <span v-if="commentMode === 'view' && commentItems.length > 1" class="set-card__counter" data-comment-counter>
                        {{ commentCursorIndex + 1 }} / {{ commentItems.length }}
                    </span>
                </div>
                <div class="set-card__actions">
                    <template v-if="commentMode === 'view'">
                        <template v-if="commentItems.length > 1">
                            <IconButton icon-class="i-lucide-chevron-up" :size="actionBtnSize" :aria-label="t('studio.editor.tools.commentCard.prev')" data-comment-prev @click="emit('comment-step', -1)" />
                            <IconButton icon-class="i-lucide-chevron-down" :size="actionBtnSize" :aria-label="t('studio.editor.tools.commentCard.next')" data-comment-next @click="emit('comment-step', 1)" />
                        </template>
                        <Tooltip :text="readonly ? t('studio.editor.tools.readonlyReason') : t('studio.editor.tools.commentCard.edit')">
                            <span class="set-tip-host">
                                <IconButton
                                    icon-class="i-lucide-pencil"
                                    :size="actionBtnSize"
                                    :disabled="readonly"
                                    :aria-label="t('studio.editor.tools.commentCard.edit')"
                                    data-comment-edit
                                    @click="emit('comment-start-edit')"
                                />
                            </span>
                        </Tooltip>
                        <Tooltip :text="readonly ? t('studio.editor.tools.readonlyReason') : t('studio.editor.tools.commentCard.delete')">
                            <span class="set-tip-host">
                                <IconButton
                                    icon-class="i-lucide-trash-2"
                                    :size="actionBtnSize"
                                    variant="danger"
                                    :disabled="readonly"
                                    :aria-label="t('studio.editor.tools.commentCard.delete')"
                                    data-comment-delete
                                    @click="emit('comment-delete')"
                                />
                            </span>
                        </Tooltip>
                    </template>
                    <IconButton icon-class="i-lucide-x" :size="actionBtnSize" :aria-label="t('studio.editor.tools.commentCard.close')" data-comment-close @click="emit('comment-close')" />
                </div>
            </div>

            <Separator />

            <p v-if="commentQuote" class="set-card__quote">
                {{ commentQuote }}
            </p>

            <p v-if="commentMode === 'view' && activeComment !== null" class="set-card__body" data-comment-body>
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
                    :placeholder="t('studio.editor.tools.commentCard.placeholder')"
                    :aria-label="t('studio.editor.tools.commentCard.input')"
                    data-comment-input
                    @keydown="handleCommentKeydown"
                />
                <div class="set-card__foot">
                    <Button variant="ghost" :size="actionBtnSize" data-comment-cancel @click="emit('comment-close')">
                        {{ t("studio.editor.tools.commentCard.cancel") }}
                    </Button>
                    <Button variant="primary" :size="actionBtnSize" :disabled="commentDraft.trim() === ''" data-comment-save @click="submitComment">
                        {{ commentIsNew ? t("studio.editor.tools.commentCard.add") : t("studio.editor.tools.commentCard.save") }}
                    </Button>
                </div>
            </template>
        </div>
    </AnchoredPopover>

    <!-- 链接读写卡（只放行 http、https、mailto） -->
    <AnchoredPopover ref="linkRef" :open="linkOpen && !readonly" :anchor="linkAnchor" :side="touch ? 'top' : 'bottom'" :align="touch ? 'center' : 'start'" :side-offset="8">
        <div
            ref="linkCardEl"
            class="set-card"
            :class="{'set-card--touch': touch}"
            :style="capStyle"
            role="dialog"
            :aria-label="t('studio.editor.tools.linkCard.aria')"
            data-editor-link-card
        >
            <div class="set-card__head">
                <span class="set-card__heading">{{ t("studio.editor.tools.linkCard.heading") }}</span>
                <IconButton icon-class="i-lucide-x" :size="actionBtnSize" :aria-label="t('studio.editor.tools.linkCard.close')" data-link-close @click="emit('link-close')" />
            </div>
            <Input
                v-if="linkNeedLabel"
                v-model="linkLabelDraft"
                :size="inputSize"
                :placeholder="t('studio.editor.tools.linkCard.labelInput')"
                :aria-label="t('studio.editor.tools.linkCard.labelInput')"
                data-link-label-input
                @keydown="handleLinkKeydown"
            />
            <Input
                :model-value="linkHrefDraft"
                :size="inputSize"
                inputmode="url"
                :placeholder="t('studio.editor.tools.linkCard.hrefPlaceholder')"
                :invalid="linkInvalid || linkFailure !== null"
                :aria-label="t('studio.editor.tools.linkCard.hrefInput')"
                data-link-href-input
                @update:model-value="handleLinkHrefInput"
                @keydown="handleLinkKeydown"
            />
            <div class="set-card__foot set-card__foot--split">
                <span class="set-card__error" role="alert" data-link-error>{{ linkErrorText }}</span>
                <div class="set-card__foot-btns">
                    <Button v-if="linkCanRemove" variant="danger-ghost" :size="actionBtnSize" data-link-remove @click="emit('link-remove')">
                        {{ t("studio.editor.tools.linkCard.remove") }}
                    </Button>
                    <Button variant="primary" :size="actionBtnSize" :disabled="!linkCanSubmit" data-link-save @click="submitLink">
                        {{ t("studio.editor.tools.linkCard.apply") }}
                    </Button>
                </div>
            </div>
        </div>
    </AnchoredPopover>
</template>

<style scoped>
.set-float-sep {
    height: 16px;
    margin-inline: var(--space-1);
}

.set-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.set-dialect-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    max-width: min(440px, calc(100vw - var(--space-6)));
    user-select: none;
}

.set-dialect-bar--touch {
    width: min(360px, calc(100vw - var(--space-6)));
}

.set-dialect-bar--touch .set-dialect-input,
.set-dialect-bar--touch .set-dialect-input--wide {
    flex: 1;
    width: auto;
}

.set-dialect-align-touch {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    gap: var(--space-2);
}

.set-dialect-select {
    flex: 0 0 92px;
    width: 92px;
}

.set-dialect-icon {
    font-size: var(--text-sm);
    color: var(--text-muted);
    flex-shrink: 0;
}

.set-dialect-input {
    width: 156px;
    min-width: 0;
}

.set-dialect-input--wide {
    width: min(280px, calc(100vw - 120px));
}

.set-card {
    width: min(320px, calc(100vw - var(--space-6)));
    padding: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.set-card--touch {
    width: min(358px, calc(100vw - var(--space-6)));
    padding: var(--space-4) var(--space-5);
    gap: var(--space-3);
}

.set-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 24px;
}

.set-card__title-group {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.set-card__heading {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.set-card__counter {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.set-card__actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
}

.set-card__quote {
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

.set-card__body {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    color: var(--text-main);
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    user-select: text;
}

.set-card__foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
}

.set-card__foot--split {
    justify-content: space-between;
    min-height: 24px;
}

.set-card__foot-btns {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    flex-shrink: 0;
}

.set-card__error {
    font-size: var(--text-2xs);
    color: var(--status-danger);
    line-height: 1.3;
    min-height: 1em;
}
</style>
