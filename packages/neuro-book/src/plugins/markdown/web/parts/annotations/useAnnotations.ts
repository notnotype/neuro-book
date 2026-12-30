/**
 * 把标记调度接到 `MarkdownControl` 上：哪几类此刻该画（设置、这个标签页的随手开关、只读、看不看得见），控件换文档时接上与放开，
 * 以及交给编辑组头的标题按钮。
 */

import {computed, defineComponent, h, inject, markRaw, onBeforeUnmount, ref, watch} from "vue";
import type {Component, ComputedRef, ShallowRef} from "vue";

import type {Editor} from "@tiptap/core";
import type {Transaction} from "@tiptap/pm/state";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import AnnotationsMenu from "../../components/annotations/AnnotationsMenu.vue";
import {annotationHostKey} from "./catalog";
import type {ActiveAnnotation} from "./catalog";
import {AnnotationSession} from "./session";
import type {AnnotationStatus} from "./session";

/** 随手开关：只管这个标签页，关掉标签就没了。和编辑器实例放在一起，拆分、移动标签时跟着走。 */
export interface AnnotationTabState {
    readonly shown: boolean;
    readonly hidden: ReadonlySet<string>;
}

export const freshTabState = (): AnnotationTabState => ({shown: true, hidden: new Set()});

/** 随手开关里的一行。 */
export interface AnnotationRow {
    readonly kind: ActiveAnnotation;
    /** 设置里打开了没有。 */
    readonly enabled: boolean;
    readonly hidden: boolean;
    readonly status: AnnotationStatus;
    readonly count: number;
}

export interface AnnotationControls {
    readonly session: AnnotationSession;
    attach(editor: Editor, binding: string, address: string): void;
    detach(): void;
    transaction(transaction: Transaction): void;
    /** 写在控件根上：底色与字色的深浅。 */
    readonly style: ComputedRef<Record<string, string> | undefined>;
    /** 编辑组头上的按钮与它的弹层。 */
    readonly titleTool: Component;
}

export function useAnnotations(options: {readonly state: ShallowRef<AnnotationTabState>; readonly readonly: () => boolean; readonly visible: () => boolean; readonly viewport: () => number | null}): AnnotationControls | null {
    const host = inject(annotationHostKey, null);
    if (host === null) return null;
    const version = ref(0);
    const attached = ref(false);
    const session = new AnnotationSession({clock: systemClock, report: host.report, viewport: options.viewport, changed: () => {
        version.value += 1;
    }});
    /** 只读的正文不标：只读多半是给别人看的样子，也免得把正文交给没必要看它的插件。 */
    const wanted = computed(() => (host.enabled() && options.state.value.shown && !options.readonly() && options.visible()
        ? host.kinds.value.filter((kind) => host.kindEnabled(kind) && !options.state.value.hidden.has(kind.id))
        : []));
    // `sync`：插件停用的那一刻就撤掉，不等下一轮。
    watch(wanted, (kinds) => session.use(kinds), {flush: "sync"});
    onBeforeUnmount(() => session.detach());

    const rows = computed((): ReadonlyArray<AnnotationRow> => {
        void version.value;
        return host.kinds.value.map((kind) => ({kind, enabled: host.enabled() && host.kindEnabled(kind), hidden: options.state.value.hidden.has(kind.id), status: session.status(kind.id), count: session.count(kind.id)}));
    });
    return {
        session,
        attach: (editor, binding, address) => {
            attached.value = true;
            session.attach(editor, binding, address, wanted.value);
        },
        detach: () => {
            attached.value = false;
            session.detach();
        },
        transaction: (transaction) => session.transaction(transaction),
        style: computed(() => ({"--nb-mark-wash-level": host.washLevel() === "light" ? "0.72" : "1", "--nb-mark-ink-mix": host.inkLevel() === "light" ? "78%" : "100%"})),
        titleTool: markRaw(defineComponent({
            name: "AnnotationsTitleTool",
            setup: () => () => (host.kinds.value.length === 0 || options.readonly() || !attached.value ? null : h(AnnotationsMenu, {
                rows: rows.value,
                shown: options.state.value.shown,
                enabled: host.enabled(),
                enableKind: host.enableKind,
                onUpdate: (next: AnnotationTabState) => {
                    options.state.value = next;
                },
                onSettings: host.openSettings,
                onExecute: host.execute,
            })),
        })),
    };
}
