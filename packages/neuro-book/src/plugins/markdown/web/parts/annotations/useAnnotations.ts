/**
 * 把标记调度接到 `MarkdownControl` 上：哪几类此刻该画（设置、这个标签页的随手开关、只读、看不看得见），控件换文档时接上与放开，
 * 以及交给编辑组头的标题按钮。
 */

import {computed, defineComponent, h, inject, markRaw, onBeforeUnmount, ref, watch} from "vue";
import type {Component, ComputedRef, Ref, ShallowRef} from "vue";

import type {Editor} from "@tiptap/core";
import type {Transaction} from "@tiptap/pm/state";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import type {LineChars} from "nbook/shared/line-chars";

import AnnotationsMenu from "../../components/annotations/AnnotationsMenu.vue";
import ZenMarksMenu from "../../components/annotations/ZenMarksMenu.vue";
import {annotationHostKey} from "./catalog";
import type {ActiveAnnotation} from "./catalog";
import {AnnotationSession, INPUT_IDLE_MS} from "./session";
import type {AnnotationStatus} from "./session";
import type {CardPlace} from "./card-place";
import type {LookChange} from "./look-port";
import {HoverCard} from "./hover-card";
import type {PaintedNote} from "./paint";

/** 随手开关：只管这个标签页，关掉标签就没了。和编辑器实例放在一起，拆分、移动标签时跟着走。 */
export interface AnnotationTabState {
    readonly shown: boolean;
    readonly hidden: ReadonlySet<string>;
}

export const freshTabState = (): AnnotationTabState => ({shown: true, hidden: new Set()});

/** 随手开关里的一行。 */
export interface AnnotationRow {
    readonly id: string;
    readonly declaration: ActiveAnnotation["declaration"];
    /** 设置里打开了没有。 */
    readonly enabled: boolean;
    readonly hidden: boolean;
    readonly status: AnnotationStatus;
    readonly count: number;
}

export interface AnnotationControls {
    readonly session: AnnotationSession;
    /** 停在标记上出的小卡片；由 `AnnotationCardLayer` 摆出来。 */
    readonly hover: HoverCard;
    readonly cardPlace: ComputedRef<CardPlace>;
    execute(command: string, args?: Record<string, unknown>): void;
    attach(editor: Editor, binding: string, address: string): void;
    detach(): void;
    /** `covering`：画着的整章稿藏起了正文里的一段。 */
    transaction(transaction: Transaction, covering: boolean): void;
    compositionEnd(): void;
    /** 行下的小字要重摆一次就加一：画着的标记、正文、光标所在的段变了。 */
    readonly noteVersion: Readonly<Ref<number>>;
    /** 正文上画不画批注（设置）。 */
    readonly commentsShown: ComputedRef<boolean>;
    /** 编辑组头上的按钮与它的弹层；禅模式的顶条也画它（控件合同的 `titleTool`）。 */
    readonly titleTool: Component;
}

/** 行下那一层交出来的；还没挂上时为 null。 */
export interface NoteLayerHandle {
    noteAt(node: Element): PaintedNote | null;
    topics(): ReadonlySet<string>;
}

export function useAnnotations(options: {readonly state: ShallowRef<AnnotationTabState>; readonly readonly: () => boolean; readonly visible: () => boolean; /** 宿主把全部标记暂时收着（禅模式）。 */ readonly suspended: () => boolean; /** 这一章有几条批注。 */ readonly comments: () => number; readonly viewport: () => number | null; readonly onTheWay: (point: {readonly x: number; readonly y: number}) => boolean; readonly notes: () => NoteLayerHandle | null; /** “正文标记”弹层里的“每行字数”那一行。 */ readonly measure: {readonly chars: () => LineChars; /** 编辑区此刻放得下几个字；量不出时为 null。 */ readonly fits: () => number | null; readonly set: (chars: LineChars) => void}}): AnnotationControls | null {
    const host = inject(annotationHostKey, null);
    if (host === null) return null;
    const version = ref(0);
    const noteVersion = ref(0);
    const attached = ref(false);
    const session = new AnnotationSession({clock: systemClock, report: host.report, viewport: options.viewport, changed: () => {
        version.value += 1;
        noteVersion.value += 1;
    }});
    /** 只读的正文不标：只读多半是给别人看的样子，也免得把正文交给没必要看它的插件。 */
    const wanted = computed(() => (host.enabled() && options.state.value.shown && !options.readonly() && options.visible() && !options.suspended()
        ? host.kinds.value.filter((kind) => host.kindEnabled(kind) && !options.state.value.hidden.has(kind.id))
        : []));
    const hover = new HoverCard({clock: systemClock, report: host.report, kinds: () => wanted.value, onTheWay: options.onTheWay, noteAt: (node) => options.notes()?.noteAt(node) ?? null, noted: () => options.notes()?.topics() ?? new Set()});
    // `sync`：插件停用的那一刻就撤掉，不等下一轮。
    watch(wanted, (kinds) => {
        session.use(kinds);
        const shown = hover.shown.value;
        if (shown !== null && !kinds.includes(shown.target.kind)) hover.close();
    }, {flush: "sync"});
    /** 光标所在的段从哪里起。 */
    let paragraph = -1;
    /** 上一次有没有藏着一段：放出来的那一次也要重摆。 */
    let covered = false;
    let cancelNotes: (() => void) | null = null;
    onBeforeUnmount(() => {
        cancelNotes?.();
        hover.detach();
        session.detach();
    });

    const rows = computed((): ReadonlyArray<AnnotationRow> => {
        void version.value;
        return host.kinds.value.map((kind) => ({id: kind.id, declaration: kind.declaration, enabled: host.enabled() && host.kindEnabled(kind), hidden: options.state.value.hidden.has(kind.id), status: session.status(kind.id), count: session.count(kind.id)}));
    });
    const enableFailed = ref(false);
    /** 打开一类；`null` 是总开关。写不进设置时弹层里写明，下一次操作再清掉。 */
    const enable = async (id: string | null): Promise<void> => {
        const kind = id === null ? null : host.kinds.value.find((item) => item.id === id);
        if (kind !== undefined) enableFailed.value = !(await host.enableKind(kind));
    };
    /**
     * 禅模式弹层里拨一个开关：和平时是同一份状态。开着的意思是“设置里打开了、这个标签页也没藏着”，打开就把两样都补上，关掉写设置；
     * 贡献方没给关掉的办法时退成只藏这个标签页。`ids` 是并成一个开关的几类。
     */
    const toggle = async (ids: ReadonlyArray<string>, on: boolean): Promise<void> => {
        enableFailed.value = false;
        for (const kind of host.kinds.value.filter((item) => ids.includes(item.id))) {
            const {hidden} = options.state.value;
            if (on) {
                options.state.value = {shown: true, hidden: new Set([...hidden].filter((id) => id !== kind.id))};
                if (!(host.enabled() && host.kindEnabled(kind))) await enable(kind.id);
                continue;
            }
            const written = await host.disableKind(kind);
            if (written === false) enableFailed.value = true;
            else if (written === null) options.state.value = {...options.state.value, hidden: new Set([...options.state.value.hidden, kind.id])};
        }
    };
    const writeLook = async (change: LookChange): Promise<void> => {
        enableFailed.value = !(await host.look.write(change)).ok;
    };
    const showComments = async (shown: boolean): Promise<void> => {
        enableFailed.value = !(await host.showComments(shown));
    };
    return {
        session,
        commentsShown: computed(() => host.comments()),
        hover,
        cardPlace: computed(() => host.cardPlace()),
        execute: host.execute,
        attach: (editor, binding, address) => {
            attached.value = true;
            session.attach(editor, binding, address, wanted.value);
            hover.attach(editor, binding, address);
        },
        detach: () => {
            attached.value = false;
            hover.detach();
            session.detach();
        },
        transaction: (transaction, covering) => {
            session.transaction(transaction);
            const {$head} = transaction.selection;
            const at = $head.depth === 0 ? $head.pos : $head.start();
            // 藏着一段、刚放出来时正文没变，字却挪了位：小字不重摆就压在别的字上。
            if (transaction.docChanged || at !== paragraph || covering || covered) noteVersion.value += 1;
            paragraph = at;
            covered = covering;
            // 作者一写就收；别处改了这份正文，卡片挨着的字也挪了位。
            hover.changed(transaction.docChanged);
        },
        compositionEnd: () => {
            session.compositionEnd();
            // 这一拍编辑器还当自己在选字，过一会儿再摆。
            cancelNotes?.();
            cancelNotes = systemClock.schedule(() => {
                noteVersion.value += 1;
            }, INPUT_IDLE_MS);
        },
        noteVersion,
        titleTool: markRaw(defineComponent({
            name: "AnnotationsTitleTool",
            props: {hidden: {type: Boolean, default: undefined}},
            emits: ["update:hidden", "update:open"],
            setup: (tool, {emit, slots}) => () => (tool.hidden !== undefined && !options.readonly() && attached.value ? h(ZenMarksMenu, {
                hidden: tool.hidden,
                rows: rows.value,
                shown: options.state.value.shown,
                commentsShown: host.comments(),
                comments: options.comments(),
                failed: enableFailed.value,
                "onUpdate:hidden": (hidden: boolean) => emit("update:hidden", hidden),
                onOpen: (open: boolean) => emit("update:open", open),
                onToggle: (ids: ReadonlyArray<string>, on: boolean) => void toggle(ids, on),
                onToggleComments: (on: boolean) => void showComments(on),
                onSettings: host.openSettings,
            }, slots) : host.kinds.value.length === 0 || options.readonly() || !attached.value ? (slots.trigger?.({menu: false}) ?? null) : h(AnnotationsMenu, {
                onOpen: (open: boolean) => emit("update:open", open),
                rows: rows.value,
                shown: options.state.value.shown,
                enabled: host.enabled(),
                enableFailed: enableFailed.value,
                onEnable: (id: string | null) => void enable(id),
                onUpdate: (next: AnnotationTabState) => {
                    enableFailed.value = false;
                    options.state.value = next;
                },
                look: host.look.current(),
                onLookPreview: host.look.preview,
                onLook: (change: LookChange) => void writeLook(change),
                onSettings: host.openPalette,
                onExecute: host.execute,
                chars: options.measure.chars(),
                fits: options.measure.fits(),
                onChars: options.measure.set,
            })),
        })),
    };
}
