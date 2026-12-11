/**
 * 写作台工具条与浮层的控制器（行为合同：`docs/specs/site/novels.md` 输出 26b）。
 *
 * 工具条按钮要能打开链接卡与批注卡，斜杠菜单要能改文档、方言微条要读光标所在的块，这些界面状态必须有一个共同的主人：
 * 就是这里。它挂到编辑器实例上听事务，把编辑器的状态折成工具条的 `snapshot` 与各浮层的开合与数据；组件只吃这些状态、发出事件，
 * 事件再回到这里的处理函数。所有改文档的动作经 `markdownEditingActions`（`run`、`active`、`enabled`）与 nb-markdown 导出的
 * 批注、链接函数，不依赖应用包。
 *
 * 编辑器实例随切章重建：`editor` 变了就撤掉旧实例上的全部监听与卡片，对新实例重挂。
 */

import {
    activeSlash,
    blockAt,
    commentsAt,
    commentsAtPos,
    commentsEndingAt,
    dismissSlash,
    findComment,
    holdCaret,
    holdSelection,
    insertSlashBlock,
    isAllowedHref,
    linksTouching,
    listComments,
    markdownEditingActions,
    markShownComment,
    refOf,
    releaseSelection,
    removeSlashQuery,
    selectedRubyText,
    selectRubyAt,
    sharedHref,
} from "@notnotype/nb-markdown/editor";
import type {CommentInfo, CommentRef, SlashMatch} from "@notnotype/nb-markdown/editor";
import {suggestionMenuOptions, suggestionOptionId} from "@notnotype/nb-ui/components";
import type {SuggestionMenuGroup} from "@notnotype/nb-ui/components";
import {getMarkRange} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import {NodeSelection, TextSelection} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {useNovelsText} from "../../text";
import {createCommentLineAnchor, createCompactSelectionAnchor, createNodeTopAnchor, createPosAnchor} from "./editor-anchors";
import type {VirtualAnchor} from "./editor-anchors";
import {clearStudioKeyHandlers, setStudioKeyHandlers} from "./editor-keys";
import {isImeKeydown, RELOAD_TRANSACTION_META, trackComposition} from "./editor-model";
import {SITE_LINK_PROTOCOLS} from "./editor-language";
import {EMPTY_SNAPSHOT, filterSlashCommands, normalizeAlignOption, normalizeCalloutKind, SLASH_COMMANDS, SLASH_GROUPS} from "./editor-tools-model";
import type {ActiveDialectBlock, AlignOption, CalloutKind, EditorToolbarSnapshot, HeadingId, SlashGroupId} from "./editor-tools-model";

export interface EditorToolsOptions {
    /** 编辑器实例；`null` 时（挂载前、卸载后）全部状态回到初值。 */
    readonly editor: Readonly<Ref<Editor | null>>;
    /** 稿面滚动容器：浮层的碰撞边界（锚点夹进它的安全区）与宽度上限的参照。 */
    readonly scroller: Readonly<Ref<HTMLElement | null>>;
    readonly readonly: Readonly<Ref<boolean>>;
    /** 触控布局：工具条在稿面底部、按钮 44 像素，浮层居中。 */
    readonly touch: Readonly<Ref<boolean>>;
    /** 工具条与软键盘盖在稿面底部的高度（像素），浮层的锚点避开它。 */
    readonly bottomReserve: Readonly<Ref<number>>;
    /** 斜杠菜单列表的 DOM id（同一个 id 交给 `SuggestionMenu`）：稿面的 `aria-controls` 指向它。 */
    readonly slashMenuId: string;
    readonly t: ReturnType<typeof useNovelsText>;
}

/** 批注卡的状态：看（可在同一处的几条之间翻）或写（新建、改意见）。 */
interface CommentOverlayState {
    readonly mode: "view" | "write";
    readonly isNew: boolean;
    readonly pos: number;
    readonly ending: boolean;
    readonly ref: CommentRef | null;
    readonly quote: string;
    readonly initialBody: string;
    readonly cursorIndex: number;
}

export type LinkCardFailure = "rejected" | null;

function readHeadingId(editor: Editor): HeadingId {
    if (editor.isActive("heading", {level: 1})) return "heading-1";
    if (editor.isActive("heading", {level: 2})) return "heading-2";
    if (editor.isActive("heading", {level: 3})) return "heading-3";
    return "paragraph";
}

function findActiveDialectBlock(editor: Editor): ActiveDialectBlock | null {
    const {$from} = editor.state.selection;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth);
        const name = node.type.name;
        if (name === "callout") {
            return {kind: "callout", pos: $from.before(depth), calloutType: normalizeCalloutKind(node.attrs.type), calloutTitle: typeof node.attrs.title === "string" ? node.attrs.title : ""};
        }
        if (name === "markdownBilingual") {
            return {kind: "bilingual", pos: $from.before(depth), bilingualText: typeof node.attrs.text === "string" ? node.attrs.text : ""};
        }
        if (name === "markdownAlign") {
            return {kind: "align", pos: $from.before(depth), alignValue: normalizeAlignOption(node.attrs.align)};
        }
    }
    return null;
}

/** 浮层最宽不超过稿面容器宽度减去两侧的边（容器比视口窄时，`100vw` 算出的上限太松）。 */
const OVERLAY_EDGE_PX = 16;
const OVERLAY_MIN_CAP_PX = 240;

export function useEditorTools(options: EditorToolsOptions) {
    const {editor, scroller, readonly, touch, bottomReserve, slashMenuId, t} = options;

    const snapshot = ref<EditorToolbarSnapshot>(EMPTY_SNAPSHOT);
    /** 文档每换一版加一：依赖文档内容的计算属性（批注卡里的条目）靠它重算。 */
    const docTick = ref(0);
    const editorFocused = ref(false);
    /** 输入法组字中：组字期间不刷新菜单与卡片（候选词会让文档反复变化）。 */
    const composing = ref(false);
    const overlayCapPx = ref(0);

    /** 给锚点用：软键盘弹出后高度才变，锚点每次量矩形时现读。 */
    const readBottomReserve = (): number => bottomReserve.value;

    let lastDocRef: Editor["state"]["doc"] | null = null;
    let highlightedDialectEl: Element | null = null;
    let lastShownCommentKey = "";

    // 斜杠菜单
    const slashMatch = shallowRef<SlashMatch | null>(null);
    const slashActiveId = ref<string | null>(null);
    const slashGroups = computed<SuggestionMenuGroup[]>(() => {
        const matched = filterSlashCommands(slashMatch.value?.query ?? "", (item) => t(item.labelKey));
        const byGroup = new Map<SlashGroupId, typeof matched>(SLASH_GROUPS.map((group) => [group.id, []]));
        for (const item of matched) byGroup.get(item.group)!.push(item);
        return SLASH_GROUPS.filter((group) => byGroup.get(group.id)!.length > 0).map((group) => ({
            id: group.id,
            label: t(group.labelKey),
            items: byGroup.get(group.id)!.map((item) => ({
                id: item.id,
                label: t(item.labelKey),
                iconClass: item.iconClass,
                hint: item.hintKey === undefined ? item.hint : t(item.hintKey),
            })),
        }));
    });
    const slashFlatOptions = computed(() => suggestionMenuOptions(slashGroups.value));
    const slashOpen = computed(() => slashMatch.value !== null && !composing.value && !readonly.value && slashFlatOptions.value.length > 0);
    const slashAnchor = computed<VirtualAnchor | null>(() => {
        const instance = editor.value;
        if (!slashOpen.value || instance === null || slashMatch.value === null) return null;
        const from = slashMatch.value.from;
        return createPosAnchor(instance, scroller.value, () => from, readBottomReserve);
    });
    /** 触控布局下，下方放不下 220 像素且上方更宽时翻到上面；别的布局交给菜单自己按空间选。 */
    const slashSide = computed<"auto" | "top" | "bottom">(() => {
        const container = scroller.value;
        const anchor = slashAnchor.value;
        if (!touch.value || container === null || anchor === null) return "auto";
        const bounds = container.getBoundingClientRect();
        const rect = anchor.getBoundingClientRect();
        const below = bounds.bottom - bottomReserve.value - rect.bottom;
        const above = rect.top - bounds.top;
        return below >= 220 || below >= above ? "bottom" : "top";
    });
    watch(
        slashFlatOptions,
        (list) => {
            if (!list.some((item) => item.id === slashActiveId.value)) slashActiveId.value = list[0]?.id ?? null;
        },
        {immediate: true},
    );

    // 注音卡
    const rubyOpen = ref(false);
    const rubyInitial = ref("");
    const rubyCanRemove = ref(false);
    const rubyAnchor = shallowRef<VirtualAnchor | null>(null);

    // 链接卡
    const linkOpen = ref(false);
    const linkNeedLabel = ref(false);
    const linkInitialLabel = ref("");
    const linkInitialHref = ref("");
    const linkCanRemove = ref(false);
    const linkAnchor = shallowRef<VirtualAnchor | null>(null);
    /** 链接没能写进文档（守卫拒收等）：卡里给作者看得见的失败反馈；作者改地址后清除。 */
    const linkFailure = ref<LinkCardFailure>(null);

    // 批注卡
    const commentState = shallowRef<CommentOverlayState | null>(null);
    const commentAnchor = shallowRef<VirtualAnchor | null>(null);
    const commentItems = computed<CommentInfo[]>(() => {
        void docTick.value;
        const instance = editor.value;
        const state = commentState.value;
        if (instance === null || state === null) return [];
        if (state.mode === "write") {
            if (state.ref === null) return [];
            const found = findComment(instance.state.doc, state.ref);
            return found === null ? [] : [found];
        }
        return state.ending ? commentsEndingAt(instance.state.doc, state.pos) : commentsAtPos(instance.state.doc, state.pos);
    });
    const commentOpen = computed(() => {
        const state = commentState.value;
        if (state === null) return false;
        return state.mode === "write" ? true : commentItems.value.length > 0;
    });
    const commentQuote = computed(() => {
        const state = commentState.value;
        if (state === null) return "";
        if (state.mode === "write") return state.quote;
        return (commentItems.value[state.cursorIndex] ?? commentItems.value[0])?.quote ?? state.quote;
    });

    function applyShownComment(instance: Editor, target: CommentRef | null): void {
        const nextKey = target === null ? "" : JSON.stringify(target);
        if (nextKey === lastShownCommentKey) return;
        lastShownCommentKey = nextKey;
        markShownComment(instance, target);
    }
    watch([commentOpen, commentItems, () => commentState.value?.cursorIndex], () => {
        const instance = editor.value;
        if (instance === null) return;
        const state = commentState.value;
        if (!commentOpen.value || state === null) {
            applyShownComment(instance, null);
            return;
        }
        if (state.mode === "write") {
            applyShownComment(instance, state.ref);
            return;
        }
        const active = commentItems.value[state.cursorIndex] ?? commentItems.value[0] ?? null;
        applyShownComment(instance, active === null ? null : refOf(active));
    });

    const anyCardOpen = computed(() => rubyOpen.value || linkOpen.value || commentOpen.value);

    // 方言块的编辑微条（提示块、双语对照、对齐块）
    const dialectBlock = shallowRef<ActiveDialectBlock | null>(null);
    const dialectFocusRequest = ref(0);
    /** 焦点进了微条里的输入框时编辑器失焦，微条靠这个保持显示。 */
    const dialectPinned = ref(false);
    const visibleDialectBlock = computed<ActiveDialectBlock | null>(() => {
        if (readonly.value || composing.value || slashOpen.value || anyCardOpen.value || (!editorFocused.value && !dialectPinned.value)) return null;
        return dialectBlock.value;
    });
    const dialectAnchor = computed<VirtualAnchor | null>(() => {
        const block = visibleDialectBlock.value;
        const instance = editor.value;
        if (block === null || instance === null) return null;
        const pos = block.pos;
        return createNodeTopAnchor(instance, scroller.value, () => pos, readBottomReserve);
    });
    /** 光标所在的方言块在稿面上标出虚线边界（样式在 `StudioEditor.vue`）：只在微条显示时标。 */
    watch(visibleDialectBlock, (block) => {
        const instance = editor.value;
        const target = block !== null && instance !== null && !readonly.value ? instance.view.nodeDOM(block.pos) : null;
        const resolved = target instanceof Element ? target : null;
        if (highlightedDialectEl === resolved) return;
        highlightedDialectEl?.removeAttribute("data-dialect-active");
        highlightedDialectEl = resolved;
        highlightedDialectEl?.setAttribute("data-dialect-active", "true");
    });

    function focusEditor(): void {
        editor.value?.commands.focus();
    }

    /** 把编辑器此刻的状态折进 `snapshot`、斜杠与方言块。每次事务（组字中除外）后调用。 */
    function syncEditorUi(): void {
        const instance = editor.value;
        if (instance === null) return;
        if (instance.state.doc !== lastDocRef) {
            lastDocRef = instance.state.doc;
            docTick.value += 1;
        }
        const {selection} = instance.state;
        const textColor = instance.getAttributes("markdownTextColor").color;
        const highlightColor = instance.getAttributes("markdownHighlight").color;
        const actions = markdownEditingActions;
        const active = (id: string): boolean => actions[id]!.active?.(instance) ?? false;
        snapshot.value = {
            canUndo: actions.undo!.enabled(instance, {}),
            canRedo: actions.redo!.enabled(instance, {}),
            headingId: readHeadingId(instance),
            bold: active("bold"),
            italic: active("italic"),
            strike: active("strike"),
            code: active("code"),
            highlight: instance.isActive("markdownHighlight"),
            superscript: active("superscript"),
            subscript: active("subscript"),
            bulletList: active("bullet-list"),
            orderedList: active("ordered-list"),
            taskList: active("task-list"),
            quote: active("quote"),
            callout: active("callout"),
            bilingual: active("bilingual"),
            codeBlock: instance.isActive("codeBlock"),
            align: instance.isActive("markdownAlign") ? normalizeAlignOption(instance.getAttributes("markdownAlign").align) : "left",
            link: active("link"),
            ruby: active("ruby"),
            canComment: actions.comment!.enabled(instance, {}),
            canRuby: actions.ruby!.enabled(instance, {}),
            canLink: actions.link!.enabled(instance, {}),
            inComment: commentsAt(instance.state).length > 0,
            textColor: typeof textColor === "string" && textColor !== "" ? textColor : null,
            highlightColor: typeof highlightColor === "string" && highlightColor !== "" ? highlightColor : null,
        };
        // 斜杠只在空段落里触发（段里只有 `/查询` 或 `、查询`）：正文中间与非空段落的行首打斜杠都不弹。
        const rawSlash = activeSlash(instance);
        const {parent} = selection.$from;
        slashMatch.value =
            rawSlash !== null && parent.type.name === "paragraph" && rawSlash.from === selection.$from.start() && parent.content.size === rawSlash.to - rawSlash.from ? rawSlash : null;
        dialectBlock.value = selection.empty ? findActiveDialectBlock(instance) : null;
    }

    function closeAllCards(restoreFocus: boolean): void {
        const instance = editor.value;
        const hadCard = rubyOpen.value || linkOpen.value || commentState.value !== null;
        rubyOpen.value = false;
        linkOpen.value = false;
        linkFailure.value = null;
        commentState.value = null;
        dialectPinned.value = false;
        if (instance !== null && hadCard) {
            releaseSelection(instance);
            applyShownComment(instance, null);
            if (restoreFocus && !readonly.value) instance.commands.focus();
        }
    }

    // 注音卡
    function openRubyCard(): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        closeAllCards(false);
        const {selection} = instance.state;
        const rubyType = instance.schema.marks.markdownRuby;
        if (selection.empty && rubyType !== undefined) {
            const range = getMarkRange(selection.$from, rubyType);
            if (range === undefined) return;
            instance.view.dispatch(instance.state.tr.setSelection(TextSelection.create(instance.state.doc, range.from, range.to)));
        }
        if (instance.state.selection.empty) return;
        rubyInitial.value = selectedRubyText(instance) ?? "";
        rubyCanRemove.value = markdownEditingActions["ruby-remove"]!.enabled(instance, {});
        rubyAnchor.value = createCompactSelectionAnchor(instance, scroller.value, readBottomReserve);
        holdSelection(instance);
        rubyOpen.value = true;
    }

    function handleRubySave(text: string): void {
        const instance = editor.value;
        if (instance === null) return;
        releaseSelection(instance);
        markdownEditingActions.ruby!.run(instance, {text});
        rubyOpen.value = false;
        syncEditorUi();
    }

    function handleRubyRemove(): void {
        const instance = editor.value;
        if (instance === null) return;
        releaseSelection(instance);
        markdownEditingActions["ruby-remove"]!.run(instance, {});
        rubyOpen.value = false;
        syncEditorUi();
    }

    // 链接卡
    function openLinkCard(): void {
        const instance = editor.value;
        if (instance === null || readonly.value || !markdownEditingActions.link!.enabled(instance, {})) return;
        closeAllCards(false);
        const touching = linksTouching(instance);
        const {selection} = instance.state;
        linkCanRemove.value = touching.length > 0;
        linkInitialHref.value = sharedHref(touching) ?? "";
        linkNeedLabel.value = touching.length === 0 && selection.empty;
        linkInitialLabel.value = "";
        linkAnchor.value = createCompactSelectionAnchor(instance, scroller.value, readBottomReserve);
        if (selection.empty) holdCaret(instance);
        else holdSelection(instance);
        linkOpen.value = true;
    }

    /**
     * 确认链接：地址不在站点的协议名单里不执行（卡里已按同一规则禁用确认），执行没成功时卡不关，显示失败反馈，作者改地址后清除。
     */
    function handleLinkSave(payload: {href: string; label: string}): void {
        const instance = editor.value;
        if (instance === null) return;
        if (!isAllowedHref(payload.href, SITE_LINK_PROTOCOLS)) {
            linkFailure.value = "rejected";
            return;
        }
        releaseSelection(instance);
        const ran = markdownEditingActions.link!.run(instance, {href: payload.href, label: payload.label || payload.href});
        if (!ran) {
            linkFailure.value = "rejected";
            return;
        }
        linkFailure.value = null;
        linkOpen.value = false;
        syncEditorUi();
    }

    function handleLinkRemove(): void {
        const instance = editor.value;
        if (instance === null) return;
        releaseSelection(instance);
        markdownEditingActions["link-remove"]!.run(instance, {});
        linkOpen.value = false;
        syncEditorUi();
    }

    // 批注卡
    function openCommentViewAt(pos: number, ending: boolean): void {
        const instance = editor.value;
        if (instance === null) return;
        const list = ending ? commentsEndingAt(instance.state.doc, pos) : commentsAtPos(instance.state.doc, pos);
        if (list.length === 0) return;
        const current = commentState.value;
        // 再点同一处：收起。
        if (current !== null && current.mode === "view" && current.ending === ending && current.pos === pos) {
            closeAllCards(false);
            return;
        }
        closeAllCards(false);
        const linePos = ending ? Math.max(0, pos - 1) : pos;
        const first = list[0]!;
        commentAnchor.value = createCommentLineAnchor(instance, scroller.value, () => linePos, () => list.flatMap((item) => item.segments), readBottomReserve);
        commentState.value = {mode: "view", isNew: false, pos, ending, ref: refOf(first), quote: first.quote, initialBody: first.body, cursorIndex: 0};
    }

    /** 工具条的批注按钮与 `Ctrl/⌘+Alt+M`：光标在批注里改它的意见，选着字就新建；只读时只能看。 */
    function openCommentAction(): void {
        const instance = editor.value;
        if (instance === null) return;
        const existing = commentsAt(instance.state);
        if (existing.length > 0 && instance.state.selection.empty) {
            const target = existing[0]!;
            if (readonly.value) {
                openCommentViewAt(target.start, false);
                return;
            }
            closeAllCards(false);
            commentAnchor.value = createCommentLineAnchor(instance, scroller.value, () => target.start, () => target.segments, readBottomReserve);
            commentState.value = {mode: "write", isNew: false, pos: target.start, ending: false, ref: refOf(target), quote: target.quote, initialBody: target.body, cursorIndex: 0};
            return;
        }
        if (readonly.value || !markdownEditingActions.comment!.enabled(instance, {})) return;
        closeAllCards(false);
        const {from, to} = instance.state.selection;
        const quote = instance.state.doc.textBetween(from, to, " ", " ").trim().slice(0, 40);
        commentAnchor.value = createCompactSelectionAnchor(instance, scroller.value, readBottomReserve);
        holdSelection(instance);
        commentState.value = {mode: "write", isNew: true, pos: from, ending: false, ref: null, quote, initialBody: "", cursorIndex: 0};
    }

    function handleCommentStep(delta: -1 | 1): void {
        const state = commentState.value;
        const total = commentItems.value.length;
        if (state === null || total <= 1) return;
        const nextIndex = (state.cursorIndex + delta + total) % total;
        const target = commentItems.value[nextIndex]!;
        commentState.value = {...state, cursorIndex: nextIndex, ref: refOf(target), quote: target.quote, initialBody: target.body};
    }

    function handleCommentStartEdit(): void {
        const state = commentState.value;
        if (state === null || readonly.value) return;
        const target = commentItems.value[state.cursorIndex] ?? commentItems.value[0];
        if (target === undefined) return;
        commentState.value = {...state, mode: "write", isNew: false, ref: refOf(target), quote: target.quote, initialBody: target.body};
    }

    function handleCommentSave(body: string): void {
        const instance = editor.value;
        const state = commentState.value;
        if (instance === null || state === null || readonly.value) return;
        releaseSelection(instance);
        if (state.isNew || state.ref === null) {
            if (!markdownEditingActions.comment!.run(instance, {text: body})) return;
            commentState.value = null;
            applyShownComment(instance, null);
        } else {
            if (!markdownEditingActions["comment-edit"]!.run(instance, {...state.ref, text: body})) return;
            const updated = commentsAtPos(instance.state.doc, Math.max(0, state.ending ? state.pos - 1 : state.pos));
            commentState.value =
                updated.length > 0
                    ? {mode: "view", isNew: false, pos: state.pos, ending: state.ending, ref: refOf(updated[0]!), quote: updated[0]!.quote, initialBody: updated[0]!.body, cursorIndex: 0}
                    : null;
        }
        syncEditorUi();
    }

    /** 删除批注：只去掉批注标记，被批注的文字留着。 */
    function handleCommentDelete(): void {
        const instance = editor.value;
        const state = commentState.value;
        if (instance === null || state === null || readonly.value) return;
        const target = commentItems.value[state.cursorIndex] ?? commentItems.value[0];
        if (target === undefined) return;
        markdownEditingActions["comment-delete"]!.run(instance, {...refOf(target)});
        commentState.value = null;
        applyShownComment(instance, null);
        syncEditorUi();
        instance.commands.focus();
    }

    // 工具条与菜单的动作
    function runAction(id: string): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        if (id === "comment") return openCommentAction();
        if (id === "link") return openLinkCard();
        if (id === "ruby") return openRubyCard();
        if (id === "bilingual") {
            // `bilingual` 动作不是开关：在双语对照里再执行会再包一层，取消要用专门的命令。
            if (instance.isActive("markdownBilingual")) {
                instance.chain().focus().unsetMarkdownBilingual().run();
            } else {
                markdownEditingActions.bilingual!.run(instance, {text: ""});
                // 插入后微条出现，焦点交给它的译文输入框。Tiptap 的 `focus()` 会在下一帧再把焦点抢回稿面，
                // 所以请求要等那一帧之后发（它的帧回调先登记、先执行）。
                void nextTick(() => {
                    syncEditorUi();
                    requestAnimationFrame(() => {
                        if (!instance.isDestroyed) dialectFocusRequest.value += 1;
                    });
                });
            }
            syncEditorUi();
            return;
        }
        if (id === "highlight-toggle") {
            const chain = instance.chain().focus();
            if (instance.isActive("markdownHighlight")) chain.unsetMark("markdownHighlight").run();
            else chain.setMark("markdownHighlight", {color: null}).run();
            syncEditorUi();
            return;
        }
        if (id.startsWith("align:")) return handleAlignChange(id.slice("align:".length) as AlignOption);
        const action = markdownEditingActions[id];
        if (action !== undefined) {
            action.run(instance, {});
            syncEditorUi();
        }
    }

    function handleAlignChange(value: AlignOption): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        markdownEditingActions.align!.run(instance, {value});
        syncEditorUi();
    }

    function handlePickTextColor(color: string | null): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        markdownEditingActions["text-color"]!.run(instance, {color});
        syncEditorUi();
    }

    function handlePickHighlightColor(color: string | null): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        markdownEditingActions.highlight!.run(instance, {color});
        syncEditorUi();
    }

    function handleSlashSelect(id: string): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        // 先删掉输入的 `/查询`，再执行块动作：撤销一步回到 `/查询`。
        removeSlashQuery(instance);
        slashMatch.value = null;
        runAction(id);
    }

    function handleUpdateCallout(payload: {type: CalloutKind; title: string}): void {
        const instance = editor.value;
        const block = dialectBlock.value;
        if (instance === null || block === null || block.kind !== "callout") return;
        const node = instance.state.doc.nodeAt(block.pos);
        if (node === null || node.type.name !== "callout") return;
        // 写进文档的标题去掉首尾空白：带首尾空格的标题写不出 Markdown，整页会进入“写不出”。作者敲的原串留在微条的输入框里。
        const title = payload.title.trim();
        instance.view.dispatch(instance.state.tr.setNodeMarkup(block.pos, undefined, {...node.attrs, type: payload.type, title: title === "" ? null : title}));
        syncEditorUi();
    }

    function handleUpdateBilingual(text: string): void {
        const instance = editor.value;
        const block = dialectBlock.value;
        if (instance === null || block === null || block.kind !== "bilingual") return;
        const node = instance.state.doc.nodeAt(block.pos);
        if (node === null || node.type.name !== "markdownBilingual") return;
        instance.view.dispatch(instance.state.tr.setNodeMarkup(block.pos, undefined, {...node.attrs, text}));
        syncEditorUi();
    }

    /** 微条上的“转为正文”：提示块解开、双语对照取消、对齐块改回左对齐。 */
    function handleUnwrapDialect(): void {
        const instance = editor.value;
        const block = dialectBlock.value;
        if (instance === null || block === null) return;
        if (block.kind === "bilingual") instance.chain().focus().unsetMarkdownBilingual().run();
        else if (block.kind === "callout") markdownEditingActions.callout!.run(instance, {});
        else markdownEditingActions.align!.run(instance, {value: "left"});
        syncEditorUi();
    }

    /** 手机上没有键盘的 `/`：给“快捷插入”的入口用（外壳决定放哪）；空段落里打出 `/`，别的块后面先插一个空段落。 */
    function openSlashMenu(): void {
        const instance = editor.value;
        if (instance === null || readonly.value) return;
        const target = blockAt(instance.state.doc, instance.state.selection.from);
        if (target === null) instance.chain().focus("end").insertContent("/").run();
        else if (target.node.type.name === "paragraph" && target.node.textContent === "") instance.chain().focus().insertContent("/").run();
        else {
            insertSlashBlock(instance, target, "after");
            instance.commands.focus();
        }
        syncEditorUi();
    }

    /**
     * 编辑器自己处理按键之前先看（`editor-keys.ts`）：斜杠菜单开着时上下移动、Enter 与 Tab 确认、Escape 收起；卡片开着时
     * Escape 关卡片。
     */
    function interceptKey(event: KeyboardEvent): boolean {
        const instance = editor.value;
        // 只看这一次按键本身：组字中的按键归输入法（WebKit 上确认候选词的那一下 Enter 的 `isComposing` 已为假，`keyCode` 是 229）。
        // 不看 `composing` 标志：漏发 `compositionend` 时它会卡住，而这里要的是“这一键是不是输入法的”。
        if (instance === null || isImeKeydown(event)) return false;
        if (slashOpen.value) {
            const list = slashFlatOptions.value;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const current = list.findIndex((item) => item.id === slashActiveId.value);
                const next = list[(current + (event.key === "ArrowDown" ? 1 : -1) + list.length) % list.length];
                if (next !== undefined) slashActiveId.value = next.id;
                return true;
            }
            if (event.key === "Enter" || event.key === "Tab") {
                const chosen = slashActiveId.value ?? list[0]?.id;
                if (chosen !== undefined) {
                    event.preventDefault();
                    handleSlashSelect(chosen);
                    return true;
                }
            }
            if (event.key === "Escape") {
                event.preventDefault();
                dismissSlash(instance);
                slashMatch.value = null;
                return true;
            }
        }
        if (event.key === "Escape" && anyCardOpen.value) {
            event.preventDefault();
            closeAllCards(true);
            return true;
        }
        return false;
    }

    /** 稿面里的点击：批注末尾的小符号、注音文字、`Ctrl/⌘` 加点击批注文字。 */
    function handleEditorClick(event: MouseEvent): void {
        const instance = editor.value;
        const target = event.target instanceof Element ? event.target : null;
        if (instance === null || target === null) return;
        const marker = target.closest("[data-comment-marker]");
        if (marker !== null && instance.view.dom.contains(marker)) {
            event.preventDefault();
            openCommentViewAt(instance.view.posAtDOM(marker, 0), true);
            return;
        }
        if (!readonly.value && selectRubyAt(instance, target)) {
            event.preventDefault();
            openRubyCard();
            return;
        }
        const commentEl = target.closest("comment, .nb-comment-block");
        if (commentEl !== null && instance.view.dom.contains(commentEl) && (event.ctrlKey || event.metaKey)) {
            if (target.closest("a[href]") !== null) return;
            event.preventDefault();
            const coordsPos = instance.view.posAtCoords({left: event.clientX, top: event.clientY})?.pos;
            openCommentViewAt(coordsPos !== undefined && commentsAtPos(instance.state.doc, coordsPos).length > 0 ? coordsPos : instance.view.posAtDOM(commentEl, 0), false);
        }
    }

    /** 浮层的节点（组件传回来的 `contains`）：点在它们里面不算点在外面。 */
    let insideOverlays: (node: Node | null) => boolean = () => false;
    function bindOverlayContains(contains: (node: Node | null) => boolean): void {
        insideOverlays = contains;
    }

    function handleDocumentPointerDown(event: PointerEvent): void {
        const target = event.target instanceof Node ? event.target : null;
        const instance = editor.value;
        if (dialectPinned.value && !insideOverlays(target) && !(instance?.view.dom.contains(target) ?? false)) dialectPinned.value = false;
        if (!anyCardOpen.value || insideOverlays(target)) return;
        if (target instanceof Element && target.closest("[data-comment-marker], [data-editor-comment-trigger]")) return;
        closeAllCards(false);
    }

    // 挂到编辑器实例：换实例时撤掉旧的、对新的重挂。同步执行，免得旧实例销毁后还有事务打到已撤的状态上。
    watch(
        editor,
        (instance, _previous, onCleanup) => {
            if (instance === null) return;
            const dom = instance.view.dom;
            // 组字状态只看自己的标志（含失焦与普通按键的兜底，同宿主）：ProseMirror 的 `view.composing` 同样靠 `compositionend` 复位，
            // 漏发时两者一起卡住，不能拿它兜底。
            const tracker = trackComposition(dom, {
                onStart: () => {
                    composing.value = true;
                },
                onEnd: () => {
                    composing.value = false;
                    queueMicrotask(syncEditorUi);
                },
            });
            const onTransaction = ({transaction}: {transaction: Transaction}): void => {
                // 页面换了整篇（`reload`）：卡片里的引用与选区在新文档里没有意义，全部收起；写模式里没存的批注意见随之丢弃。
                if (transaction.getMeta(RELOAD_TRANSACTION_META) === true) closeAllCards(false);
                if (!composing.value) syncEditorUi();
            };
            const onFocus = (): void => {
                editorFocused.value = true;
                syncEditorUi();
            };
            const onBlur = (): void => {
                editorFocused.value = false;
                tracker.endIfActive();
            };
            // 焦点留在稿面：读屏经 `aria-activedescendant` 知道斜杠菜单当前项（`SuggestionMenu.md`）。属性写在稿面的 DOM 上，菜单关了就拿掉。
            const announceSlash = (): void => {
                const index = slashFlatOptions.value.findIndex((item) => item.id === slashActiveId.value);
                if (slashOpen.value && index >= 0) {
                    dom.setAttribute("aria-controls", slashMenuId);
                    dom.setAttribute("aria-activedescendant", suggestionOptionId(slashMenuId, index));
                } else {
                    dom.removeAttribute("aria-controls");
                    dom.removeAttribute("aria-activedescendant");
                }
            };
            const stopAnnouncing = watch([slashOpen, slashActiveId, slashFlatOptions], announceSlash, {immediate: true, flush: "post"});
            instance.on("transaction", onTransaction);
            instance.on("focus", onFocus);
            instance.on("blur", onBlur);
            dom.addEventListener("click", handleEditorClick);
            const keyHandlers = {comment: openCommentAction, link: openLinkCard, intercept: interceptKey};
            setStudioKeyHandlers(instance, keyHandlers);
            syncEditorUi();
            onCleanup(() => {
                instance.off("transaction", onTransaction);
                instance.off("focus", onFocus);
                instance.off("blur", onBlur);
                tracker.stop();
                stopAnnouncing();
                // 实例可能已销毁：只动捕获下来的 DOM，不经 `instance.view`。
                dom.removeAttribute("aria-controls");
                dom.removeAttribute("aria-activedescendant");
                dom.removeEventListener("click", handleEditorClick);
                clearStudioKeyHandlers(instance, keyHandlers);
                highlightedDialectEl?.removeAttribute("data-dialect-active");
                highlightedDialectEl = null;
                lastDocRef = null;
                lastShownCommentKey = "";
                rubyOpen.value = false;
                linkOpen.value = false;
                commentState.value = null;
                slashMatch.value = null;
                dialectBlock.value = null;
                dialectPinned.value = false;
                editorFocused.value = false;
                composing.value = false;
                snapshot.value = EMPTY_SNAPSHOT;
            });
        },
        {immediate: true, flush: "sync"},
    );

    // 变成只读：卡片与斜杠菜单收起（只读时仍可看批注，卡片由 `openCommentAction` 重新打开）。
    watch(readonly, (value) => {
        if (value) {
            closeAllCards(false);
            slashMatch.value = null;
        }
        syncEditorUi();
    });

    document.addEventListener("pointerdown", handleDocumentPointerDown, true);
    onBeforeUnmount(() => {
        document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
    });

    // 浮层宽度上限跟着稿面容器走。
    let resizeObserver: ResizeObserver | null = null;
    watch(
        scroller,
        (element, _previous, onCleanup) => {
            if (element === null || typeof ResizeObserver === "undefined") return;
            const measure = (width: number): void => {
                overlayCapPx.value = width > 0 ? Math.max(OVERLAY_MIN_CAP_PX, Math.round(width - OVERLAY_EDGE_PX)) : 0;
            };
            measure(element.getBoundingClientRect().width);
            resizeObserver = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0));
            resizeObserver.observe(element);
            onCleanup(() => {
                resizeObserver?.disconnect();
                resizeObserver = null;
            });
        },
        {immediate: true, flush: "post"},
    );

    return {
        snapshot,
        overlayCapPx,
        slashMatch,
        slashActiveId,
        slashGroups,
        slashAnchor,
        slashSide,
        dialectBlock: visibleDialectBlock,
        dialectAnchor,
        dialectFocusRequest,
        dialectPinned,
        rubyOpen,
        rubyInitial,
        rubyCanRemove,
        rubyAnchor,
        linkOpen,
        linkNeedLabel,
        linkInitialLabel,
        linkInitialHref,
        linkCanRemove,
        linkAnchor,
        linkFailure,
        commentState,
        commentOpen,
        commentAnchor,
        commentItems,
        commentQuote,
        anyCardOpen,
        bindOverlayContains,
        closeAllCards,
        focusEditor,
        runAction,
        openSlashMenu,
        handleAlignChange,
        handlePickTextColor,
        handlePickHighlightColor,
        handleSlashSelect,
        handleUpdateCallout,
        handleUpdateBilingual,
        handleUnwrapDialect,
        handleRubySave,
        handleRubyRemove,
        handleCommentStep,
        handleCommentStartEdit,
        handleCommentSave,
        handleCommentDelete,
        handleLinkSave,
        handleLinkRemove,
        slashCommandCount: SLASH_COMMANDS.length,
    };
}

export type EditorTools = ReturnType<typeof useEditorTools>;

/** 供外壳与测试判断：选区是不是节点选区（块菜单的选中），工具条在这种选区下不显示行内状态。 */
export function isNodeSelection(editor: Editor): boolean {
    return editor.state.selection instanceof NodeSelection;
}
