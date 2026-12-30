/**
 * “章节”视图的宿主（同目录 `components/chapters/ChaptersView.md`）：把读取层读到的章表与活页夹的卷折成目录，把目录的事件翻成
 * 命令与字数读取。折叠了哪些卷记在窗口里（`ChaptersViewState`），视图卸载再挂上时还在。
 *
 * 读取：只有一个 `chapters` 读取，视图不可见时释放（同设定视图，docs/specs/canon/author-ui.md 输出 26），停放期间接着显示最后读到的。
 * 改章与卷交给剧情插件登记的来源（`chapter-edits.ts`），没有来源时目录只读；改名、删除会动编辑器里开着的那一份，先与编辑器的文档
 * 协调器商量好再写（`DocumentCoordinator`），不然编辑器看见的是“文件没了”，下一次保存又把旧文件建回来。
 *
 * 字数不是世界的数据，来自正文文件（`chapter-words.ts`）；卷头与底栏要合计，所以每一章都读，当前章与展开着的卷先读。拍点与微摘由剧情
 * 插件经 `chapter-digests.ts` 给。用渲染函数写，同设定视图的宿主。
 */

import {computed, defineComponent, h, onScopeDispose, shallowRef, watch} from "vue";
import type {Component, ShallowRef} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";

import type {ChapterBeat, ChapterDigest, ChapterEditOutcome} from "../shared/contracts";
import type {ChapterEditRegistry} from "./chapter-edits";
import type {ChaptersEditor} from "./components/chapters/chapters-edit";
import {buildOutline, chapterOfAddress, chaptersToRead} from "./components/chapters/chapters-outline";
import type {ChaptersTools} from "./components/chapters/chapters-tools";
import type {ChaptersDensity} from "./components/chapters/chapters-tree";
import type {ChapterDigestRegistry} from "./chapter-digests";
import type {ChapterWords, WordCount} from "./chapter-words";
import {useCanonText} from "./text";
import {useKeptRead, useWorldRead} from "./use-reads";
import {unboundView, viewContextProp, viewVisible} from "./view-visible";
import type {CanonWorld} from "./world";
import {writeBlocked} from "./writable";

/** 随窗口的视图状态。 */
export interface ChaptersViewState {
    /** 收起的卷的键（`chapters-outline.ts` 的 `OutlineGroup.key`）；其余都展开。 */
    readonly collapsed: ShallowRef<readonly string[]>;
    readonly density: ShallowRef<ChaptersDensity>;
}

export function chaptersViewState(): ChaptersViewState {
    return {collapsed: shallowRef([]), density: shallowRef("beats")};
}

export interface ChaptersViewHostOptions {
    /** 窗口没有绑定项目时为 null。 */
    readonly world: CanonWorld | null;
    readonly state: ChaptersViewState;
    /** 打开这一章的正文（`web/plugin.ts` 的 `openChapter`）；`focus` 缺省为真，正文读出来后焦点交过去。找不到正文文件时为 false。 */
    readonly open: (chapter: string, aside?: boolean, focus?: boolean, mode?: "preview" | "permanent") => Promise<boolean>;
    /** 打开这一章并跳到一拍：已写的定位到正文里的原句，没写的把光标放到末尾。不给时只打开这一章。 */
    readonly openBeat?: (chapter: string, beat: ChapterBeat) => Promise<boolean>;
    /** 全书查找、导出、浮动与最大化；在渲染里调，读公开状态会自动重算。 */
    readonly tools?: () => ChaptersTools | null;
    /** 这一章的正文文件的地址；没有文件时为 null。 */
    readonly addressOf?: (chapter: string) => Promise<string | null>;
    /** 打开这份正文的版本历史；不给时章的菜单里没有这一项。 */
    readonly versions?: (address: string) => void;
    /** 改章与卷的来源；不给时目录只读。 */
    readonly edits?: ChapterEditRegistry;
    /** 编辑器的文档协调器；没有编辑器的窗口为 null。 */
    readonly documents?: DocumentCoordinator | null;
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

export function createChaptersViewHost(view: Component, options: ChaptersViewHostOptions): Component {
    return defineComponent({
        name: "ChaptersViewHost",
        props: viewContextProp,
        setup(props) {
            const text = useCanonText();
            const port = useText();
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
                if (current?.data !== undefined) return current.data.items.length === 0 && current.data.groups.length === 0 ? "empty" : "ready";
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

            // 停放期间（切到“设定”）不跟着变，留着上一份：这棵树还挂着，字数一直在读，跟着重画的是看不见的东西。
            const counts = computed<Readonly<Record<string, WordCount>>>((shown) => (visible.value || shown === undefined ? Object.fromEntries(words?.counts.value ?? []) : shown));
            const digests = computed<Readonly<Record<string, ChapterDigest>>>((shown) => (visible.value || shown === undefined ? Object.fromEntries(options.digests?.digests.value ?? []) : shown));

            // 面板头的标题按钮是工作台的：有几卷可选时告诉它点了会弹东西，点下去它来通知，菜单由目录画（贴着这枚按钮）。
            const head = props.context === undefined ? null : viewHeadOf(props.context);
            const picking = shallowRef(false);
            if (head !== null) {
                const pickable = computed(() => status.value === "ready" && outline.value.filter((node) => node.kind === "group").length > 1);
                watch([pickable, picking], ([can, expanded]) => {
                    head.titlePopup.value = can ? {expanded} : null;
                }, {immediate: true});
                const stop = head.onTitlePress(() => {
                    if (pickable.value) picking.value = !picking.value;
                });
                onScopeDispose(() => {
                    stop();
                    head.titlePopup.value = null;
                });
            }

            // 点一章就是要写它，焦点去正文；点的已经是当前章时没有东西要打开，焦点留在目录（接着按 F2 改名、Delete 删除）。
            const open = async (chapter: string, aside = false, focus = aside || chapter !== active.value, mode: "preview" | "permanent" = "permanent"): Promise<void> => {
                if (await options.open(chapter, aside, focus, mode)) return;
                options.failed?.(text("chapterOutline.openFailed"), text("chapterOutline.openFailedHint"));
            };

            const openBeat = async (chapter: string, beat: ChapterBeat): Promise<void> => {
                if (options.openBeat === undefined) return open(chapter, false, true, "preview");
                if (await options.openBeat(chapter, beat)) return;
                options.failed?.(text("chapterOutline.openFailed"), text("chapterOutline.openFailedHint"));
            };

            const versions = async (chapter: string): Promise<void> => {
                const address = await addressOf(chapter);
                if (address === null) options.failed?.(text("chapterOutline.openFailed"), text("chapterOutline.openFailedHint"));
                else options.versions?.(address);
            };

            const addressOf = async (chapter: string): Promise<string | null> => (await options.addressOf?.(chapter)) ?? null;
            /**
             * 在编辑器让开这一章的期间写：先结算它开着的那一份（没保存的字先存进旧文件），写完再把标签带到新文件上。有解决不了的
             * 输入或磁盘冲突时不写，说明原因。
             */
            const withDocument = async (from: string | null, work: () => Promise<ChapterEditOutcome>, after: () => Promise<string | null>): Promise<ChapterEditOutcome> => {
                const {documents} = options;
                if (from === null || documents == null) return work();
                const unsettled = {ok: false as const, reason: text("chapterOutline.unsettled")};
                if ((await documents.save([from])).some((result) => !result.ok)) return unsettled;
                const begun = await documents.begin([from]);
                if (!begun.ok) return unsettled;
                let to: string | null = null;
                try {
                    const result = await work();
                    if (result.ok) to = await after();
                    return result;
                } finally {
                    begun.lease.end({kind: "done", moved: to === null || to === from ? [] : [{from, to}]});
                }
            };
            /** 删掉的章正开着时换到相邻的一章；没有别的章就只关掉它，编辑区自己回到空着的样子。 */
            const deleteChapter = async (source: ChaptersEditor, chapter: string): Promise<ChapterEditOutcome> => {
                const from = await addressOf(chapter);
                const wasActive = active.value === chapter;
                const order = chaptersToRead(outline.value, [], null);
                const at = order.indexOf(chapter);
                const neighbour = order[at + 1] ?? order[at - 1];
                const result = await withDocument(from, () => source.deleteChapter(chapter), () => Promise.resolve(null));
                if (!result.ok) return result;
                if (from !== null) options.documents?.close([from]);
                // 焦点留在目录：连着按 Delete 时不能落进换上来的那一章的正文里。
                if (wasActive && neighbour !== undefined) void open(neighbour, false, false, "preview");
                return result;
            };
            const editor = computed<ChaptersEditor | null>(() => {
                const source = options.edits?.source.value ?? null;
                if (source === null) return null;
                const blocked = writeBlocked(world);
                const base: ChaptersEditor = {...source, blocked: blocked === null ? null : port.t(blocked)};
                return {
                    ...base,
                    createChapter: async (title, place) => {
                        const result = await source.createChapter(title, place);
                        if (result.ok && result.chapter !== undefined) void open(result.chapter);
                        return result;
                    },
                    renameChapter: async (chapter, title) => withDocument(await addressOf(chapter), () => source.renameChapter(chapter, title), () => addressOf(chapter)),
                    deleteChapter: (chapter) => deleteChapter(base, chapter),
                };
            });
            const retry = (): void => {
                words?.retry();
                void world.retry();
            };

            return () => h(view, {
                status: status.value,
                outline: outline.value,
                collapsed: state.collapsed.value,
                counts: counts.value,
                digests: digests.value,
                density: state.density.value,
                tools: options.tools?.() ?? null,
                active: active.value,
                todayAdded: options.todayAdded?.() ?? null,
                headSlots: head?.slots.value ?? null,
                picking: picking.value,
                "onUpdate:picking": (value: boolean) => {
                    picking.value = value;
                },
                // 世界断开但还有旧的可显示：目录照常，底部边缘叠一条“重试”；没有旧的则是失败状态自己带重试。
                disconnected: world.connection.value === "ended" && status.value !== "failed",
                "onUpdate:collapsed": (value: string[]) => {
                    state.collapsed.value = value;
                },
                editor: editor.value,
                onOpen: (chapter: string) => void open(chapter, false, chapter !== active.value, "preview"),
                // 留下一章就是要接着写它：点的已经是当前章（双击的第二下）也把焦点交给正文。
                onKeep: (chapter: string) => void open(chapter, false, true),
                onOpenAside: (chapter: string) => void open(chapter, true),
                versions: options.versions !== undefined,
                onVersions: (chapter: string) => void versions(chapter),
                onRefused: (title: string, message: string) => options.failed?.(title, message),
                onBeat: (chapter: string, beat: ChapterBeat) => void openBeat(chapter, beat),
                "onUpdate:density": (value: ChaptersDensity) => {
                    state.density.value = value;
                },
                onRetry: retry,
            });
        },
    });
}
