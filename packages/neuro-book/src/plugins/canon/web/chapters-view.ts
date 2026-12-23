/**
 * “章节”视图的宿主（同目录 `components/chapters/ChaptersView.md`）：把读取层读到的章表与活页夹的卷折成目录，把目录的事件翻成
 * 命令与字数读取。折叠了哪些卷记在窗口里（`ChaptersViewState`），视图卸载再挂上时还在。
 *
 * 读取：只有一个 `chapters` 读取，视图不可见时释放（同设定视图，docs/specs/canon/author-ui.md 输出 26），停放期间接着显示最后读到的。
 * 字数不是世界的数据，来自正文文件（`chapter-words.ts`）；卷头与底栏要合计，所以每一章都读，当前章与展开着的卷先读。微摘由剧情插件
 * 经 `chapter-digests.ts` 给。用渲染函数写，同设定视图的宿主。
 */

import {computed, defineComponent, h, shallowRef, watch} from "vue";
import type {Component, ShallowRef} from "vue";

import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";

import {buildOutline, chapterOfAddress, chaptersToRead} from "./components/chapters/chapters-outline";
import type {ChapterDigestRegistry} from "./chapter-digests";
import type {ChapterWords, WordCount} from "./chapter-words";
import {useCanonText} from "./text";
import {useKeptRead, useWorldRead} from "./use-reads";
import {unboundView, viewContextProp, viewVisible} from "./view-visible";
import type {CanonWorld} from "./world";

/** 随窗口的视图状态。 */
export interface ChaptersViewState {
    /** 收起的卷的键（`chapters-outline.ts` 的 `OutlineGroup.key`）；其余都展开。 */
    readonly collapsed: ShallowRef<readonly string[]>;
    /** 每章都带一行微摘；为假是紧凑的书目，只有当前章带。 */
    readonly outlined: ShallowRef<boolean>;
}

export function chaptersViewState(): ChaptersViewState {
    return {collapsed: shallowRef([]), outlined: shallowRef(false)};
}

export interface ChaptersViewHostOptions {
    /** 窗口没有绑定项目时为 null。 */
    readonly world: CanonWorld | null;
    readonly state: ChaptersViewState;
    /** 打开这一章的正文（`web/plugin.ts` 的 `openChapter`）；找不到正文文件时为 false。 */
    readonly open: (chapter: string) => Promise<boolean>;
    /** 字数服务；没有文件服务（没有工作台的窗口）时为 null，行尾一直是占位。 */
    readonly words: () => ChapterWords | null;
    /** 编辑器当前活动文档的地址（空串或 null 是没有）；读公开状态，跟着变。 */
    readonly activeAddress?: () => string | null;
    /** 各章的拍数与微摘；不给时目录只有章名与字数。 */
    readonly digests?: ChapterDigestRegistry;
    /** 今天的净增字数；null 是没有读数，底栏不写。 */
    readonly todayAdded?: () => number | null;
    /** 打不开：一条错误通知。不给时只丢掉。 */
    readonly failed?: (title: string, message: string) => void;
}

const NO_COUNTS: Readonly<Record<string, WordCount>> = {};

export function createChaptersViewHost(view: Component, options: ChaptersViewHostOptions): Component {
    return defineComponent({
        name: "ChaptersViewHost",
        props: viewContextProp,
        setup(props) {
            const text = useCanonText();
            const {world, state} = options;
            if (world === null) return () => unboundView(text);

            const visible = viewVisible(props);
            const live = useWorldRead(world, "chapters", () => (visible.value ? {} : null));
            const read = useKeptRead(() => live.value);
            const words = options.words();

            const outline = computed(() => {
                const data = read.value?.data;
                return data === undefined ? [] : buildOutline(data.items, data.groups);
            });
            // 读到了就按读到的显示（重读失败也留着旧的）；没读到过时，失败或世界已断开才是失败，其余是加载中。
            const status = computed<"loading" | "ready" | "empty" | "failed">(() => {
                const current = read.value;
                if (current?.data !== undefined) return current.data.items.length === 0 ? "empty" : "ready";
                if ((current !== null && current.error !== null) || world.connection.value === "ended") return "failed";
                return "loading";
            });
            const active = computed(() => {
                const address = options.activeAddress?.() ?? "";
                return address === "" ? null : chapterOfAddress(address);
            });

            // 目录、折叠或当前章变了就重新排一次先后；已经读到的不会再读。不可见时不发起读取。
            watch(() => (visible.value && status.value === "ready" ? chaptersToRead(outline.value, state.collapsed.value, active.value) : null), (chapters) => {
                if (chapters !== null) words?.want(chapters);
            }, {immediate: true});
            watch(visible, (now) => {
                if (now) options.digests?.want();
            }, {immediate: true});

            const head = props.context === undefined ? null : viewHeadOf(props.context);
            const headSlots = computed(() => {
                const slots = head?.slots.value ?? null;
                return slots !== null && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
            });

            const open = async (chapter: string): Promise<void> => {
                if (await options.open(chapter)) return;
                options.failed?.(text("chapterOutline.openFailed"), text("chapterOutline.openFailedHint"));
            };
            const retry = (): void => {
                words?.retry();
                void world.retry();
            };

            return () => h(view, {
                status: status.value,
                outline: outline.value,
                collapsed: state.collapsed.value,
                counts: words === null ? NO_COUNTS : Object.fromEntries(words.counts.value),
                digests: options.digests === undefined ? {} : Object.fromEntries(options.digests.digests.value),
                outlined: state.outlined.value,
                active: active.value,
                todayAdded: options.todayAdded?.() ?? null,
                headSlots: headSlots.value,
                // 世界断开但还有旧的可显示：目录照常，底部边缘叠一条“重试”；没有旧的则是失败状态自己带重试。
                disconnected: world.connection.value === "ended" && status.value !== "failed",
                "onUpdate:collapsed": (value: string[]) => {
                    state.collapsed.value = value;
                },
                onOpen: (chapter: string) => void open(chapter),
                "onUpdate:outlined": (value: boolean) => {
                    state.outlined.value = value;
                },
                onRetry: retry,
            });
        },
    });
}
