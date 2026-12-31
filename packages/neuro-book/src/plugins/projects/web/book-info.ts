/**
 * 书籍信息窗口的模型（docs/specs/workbench/bookshelf.md 的“书籍信息窗口”）：开合、当前分区与二级页、书名这类逐项保存的信息、没保存时的
 * 护栏。`BookInfoDialog.vue` 只呈现这里的状态、把动作交回来；标题栏的书名按钮与命令也读写这里。随作品插件的浏览器入口释放。
 *
 * 离开的先后：先把书名、简介里没提交的字存掉（它们本来就是边改边存），再看页面登记的 `draft`；有就停在原处画护栏，用户选了以后
 * 才做等着的那件事。所以没保存的改动只有“存了”“用户放弃了”两种去向。
 */

import {computed, ref, shallowRef} from "@vue/reactivity";
import type {ComputedRef, Ref, ShallowRef} from "@vue/reactivity";

import type {ContributionDeclarations, ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {TextResolver} from "nbook/shared/localized-text";

import {PROJECTS_BOOK_PAGES_POINT} from "../shared/book-pages";
import type {BookPageDeclaration, BookPageDraft, BookPageImplementation} from "../shared/book-pages";
import {projectsRemoteContract} from "../shared/contracts";
import {projectDisplayName} from "../shared/shelf";
import type {ShelfItem} from "../shared/shelf";
import {projectsText} from "../shared/text";
import {coverFileProblem} from "./cover-file";
import {failureReason, metadataRule} from "./failure-text";
import {autoBookColor} from "./shelf-format";
import type {CoverTransport} from "./shelf-page";

/** 窗口自己画的几页；别的分区是贡献，id 带点。 */
export const INFO_PAGE = "info";
export const FILES_PAGE = "files";
export const NEW_BOOK_PAGE = "new-book";

export type BookField = "title" | "description";

export interface BookPageEntry {
    readonly id: string;
    readonly declaration: BookPageDeclaration;
    readonly handle: ContributionHandle<unknown, BookPageImplementation>;
}

export interface BookInfoOptions {
    readonly project: {readonly id: string; readonly title: string};
    readonly remote: Pick<RemoteClient<typeof projectsRemoteContract>, "shelf" | "update">;
    readonly cover: CoverTransport;
    readonly text: TextResolver;
    readonly report: (event: string, message: string) => void;
}

export interface BookInfo {
    readonly projectId: string;
    readonly open: Readonly<Ref<boolean>>;
    /** 书从标题栏取出去了：打开那一刻起，到窗口收完为止。 */
    readonly out: Readonly<Ref<boolean>>;
    /** 书架上的这一条；还没取到、或取失败时为 null。 */
    readonly item: Readonly<ShallowRef<ShelfItem | null>>;
    readonly title: ComputedRef<string>;
    /** 存着的简介；没有为空串。 */
    readonly description: ComputedRef<string>;
    readonly color: ComputedRef<string>;
    /** 贡献进来的分区，排好序。 */
    readonly pages: ComputedRef<ReadonlyArray<BookPageEntry>>;
    readonly page: Readonly<Ref<string>>;
    readonly sub: Readonly<ShallowRef<{readonly id: string; readonly title: string} | null>>;
    /** 输入框里的字；没在改时跟着存着的值。 */
    readonly fields: Readonly<Record<BookField, Ref<string>>>;
    /** 书名、简介、颜色、封面没存上的原因；没有为空串。 */
    readonly problem: Readonly<Ref<string>>;
    readonly busy: Readonly<Ref<boolean>>;
    /** 每存好一次加一。 */
    readonly savedCount: Readonly<Ref<number>>;
    readonly guard: Readonly<ShallowRef<{readonly label: string; readonly canSave: boolean; readonly busy: boolean} | null>>;
    /** 有没保存的东西：关页面之前浏览器要问。 */
    readonly unsaved: ComputedRef<boolean>;
    /** 打开（已开着时是请求关闭）。 */
    toggle(): void;
    show(page?: string): void;
    requestClose(): void;
    /** 窗口收完了。 */
    closed(): void;
    select(page: string): void;
    openSub(id: string, title: string): void;
    closeSub(): void;
    leave(run: () => void): void;
    /** 不离开这一页，先处理掉没保存的改动再做 `run`。 */
    settle(run: () => void): void;
    draft(value: BookPageDraft | null): void;
    flashSaved(): void;
    commit(field: BookField): Promise<boolean>;
    setColor(color: string | null): Promise<void>;
    setCover(file: File): Promise<void>;
    removeCover(): Promise<void>;
    guardSave(): Promise<void>;
    guardDiscard(): void;
    guardStay(): void;
    /** 取一次书架上的这一条。 */
    refresh(): Promise<void>;
    receiver(declarations: ContributionDeclarations): ContributionReceiver<unknown, BookPageImplementation>;
}

export function createBookInfo(options: BookInfoOptions): BookInfo {
    const {project, remote, text} = options;
    const open = ref(false);
    const out = ref(false);
    const item = shallowRef<ShelfItem | null>(null);
    const entries = shallowRef<ReadonlyArray<BookPageEntry>>([]);
    const page = ref(INFO_PAGE);
    const sub = shallowRef<{readonly id: string; readonly title: string} | null>(null);
    const fields = {title: ref(project.title), description: ref("")};
    const problem = ref("");
    const working = ref(0);
    const savedCount = ref(0);
    const draft = shallowRef<BookPageDraft | null>(null);
    const guard = shallowRef<{readonly label: string; readonly canSave: boolean; readonly busy: boolean} | null>(null);
    /** 护栏等着做的那件事。 */
    let waiting: (() => void) | null = null;
    /** 窗口收完再做的那件事：收起时焦点会还给书名按钮，早一步打开的窗口会被它抢走焦点。 */
    let afterClose: (() => void) | null = null;

    const title = computed(() => (item.value === null ? project.title : projectDisplayName(item.value)));
    const stored = (field: BookField): string => (field === "title" ? title.value : item.value?.description ?? "");
    const edited = (field: BookField): boolean => fields[field].value.trim() !== stored(field).trim();

    /** 换上新取到的一条；正在改的字段不动。 */
    const accept = (next: ShelfItem): void => {
        const kept = {title: edited("title"), description: edited("description")};
        item.value = next;
        if (!kept.title) fields.title.value = stored("title");
        if (!kept.description) fields.description.value = stored("description");
    };

    let reads = 0;
    const refresh = async (): Promise<void> => {
        reads += 1;
        const mine = reads;
        const result = await remote.shelf({});
        // 后发的那次已经回来：这份更旧。
        if (mine !== reads) return;
        if (!result.ok) {
            options.report("projects.book-info-failed", `Reading the book failed: ${result.code}`);
            if (item.value === null) problem.value = text.t(projectsText("bookInfo.loadFailed", {reason: failureReason(text, result.code)}));
            return;
        }
        const found = result.value.find((entry) => entry.id === project.id);
        if (found !== undefined) accept(found);
    };

    /** 写入排队：连着点几个颜色、改完书名立刻换封面，按点的先后落盘。 */
    let queue: Promise<unknown> = Promise.resolve();
    const write = (run: () => Promise<string | null>): Promise<boolean> => {
        working.value += 1;
        const mine = queue.then(run).then((failure) => {
            problem.value = failure ?? "";
            if (failure === null) savedCount.value += 1;
            return failure === null;
        }, (error: unknown) => {
            options.report("projects.book-info-not-saved", error instanceof Error ? error.message : String(error));
            problem.value = text.t(projectsText("bookInfo.notSaved", {reason: failureReason(text, "network")}));
            return false;
        }).finally(() => {
            working.value -= 1;
        });
        queue = mine;
        return mine;
    };

    const update = (patch: {readonly title?: string | null; readonly description?: string | null; readonly color?: string | null}): Promise<boolean> => write(async () => {
        const result = await remote.update({id: project.id, ...patch});
        if (result.ok) {
            const {title: savedTitle, description, color} = result.value;
            if (item.value === null) await refresh();
            else accept({...item.value, title: savedTitle, description, color});
            return null;
        }
        options.report("projects.book-info-not-saved", `Saving the book info failed: ${result.code}`);
        if (result.code === "invalid-metadata") {
            const field = (result.detail as {readonly field?: string} | undefined)?.field ?? "";
            return metadataRule(text, field);
        }
        return text.t(projectsText("bookInfo.notSaved", {reason: failureReason(text, result.code)}));
    });

    const commit = async (field: BookField): Promise<boolean> => {
        const written = fields[field].value.trim();
        // 书名不能空着：清空后离开就是没改。
        if (!edited(field) || (field === "title" && written === "")) {
            fields[field].value = stored(field);
            return true;
        }
        return update({[field]: written === "" ? null : written});
    };

    const later = (run: () => void): void => {
        waiting = null;
        guard.value = null;
        run();
    };

    /** 能离开眼前这一处时做 `run`；有存不掉的改动时画护栏。 */
    const guarded = async (run: () => void): Promise<void> => {
        for (const field of ["title", "description"] as const) {
            if (await commit(field)) continue;
            waiting = run;
            guard.value = {label: text.t(projectsText(`shelf.fields.${field}`)), canSave: true, busy: false};
            return;
        }
        const pending = draft.value;
        if (pending === null) {
            later(run);
            return;
        }
        if (pending.auto === true && await pending.save?.() === true) {
            draft.value = null;
            later(run);
            return;
        }
        waiting = run;
        guard.value = {label: pending.label, canSave: pending.auto !== true && pending.save !== undefined, busy: false};
    };

    const shut = (): void => {
        open.value = false;
    };
    const go = (next: string): void => {
        page.value = next;
        sub.value = null;
    };
    const show = (next?: string): void => {
        if (next !== undefined) go(next);
        if (open.value) return;
        problem.value = "";
        afterClose = null;
        open.value = true;
        out.value = true;
        void refresh();
    };

    return {
        projectId: project.id,
        open,
        out,
        item,
        title,
        description: computed(() => stored("description")),
        color: computed(() => item.value?.color ?? autoBookColor(project.id)),
        pages: computed(() => entries.value),
        page,
        sub,
        fields,
        problem,
        busy: computed(() => working.value > 0),
        savedCount,
        guard,
        unsaved: computed(() => open.value && (draft.value !== null || edited("title") || edited("description"))),
        toggle: () => {
            if (open.value) void guarded(shut);
            else show();
        },
        show,
        requestClose: () => {
            if (guard.value === null) void guarded(shut);
        },
        closed: () => {
            if (open.value) return;
            out.value = false;
            // 下次从头打开；分区留着上次的，二级页不留。
            sub.value = null;
            draft.value = null;
            const run = afterClose;
            afterClose = null;
            run?.();
        },
        select: (next) => {
            if (next !== page.value || sub.value !== null) void guarded(() => go(next));
        },
        openSub: (id, subTitle) => {
            void guarded(() => {
                sub.value = {id, title: subTitle};
            });
        },
        closeSub: () => {
            void guarded(() => {
                sub.value = null;
            });
        },
        leave: (run) => {
            void guarded(() => {
                afterClose = run;
                shut();
            });
        },
        settle: (run) => {
            void guarded(run);
        },
        draft: (value) => {
            draft.value = value;
        },
        flashSaved: () => {
            savedCount.value += 1;
        },
        commit,
        setColor: async (color) => {
            await update({color});
        },
        setCover: async (file) => {
            const wrong = coverFileProblem(file);
            if (wrong !== null) {
                problem.value = text.t(projectsText(wrong === "type" ? "projectInfo.coverType" : "projectInfo.coverTooLarge"));
                return;
            }
            await write(async () => {
                const result = await options.cover.upload(project.id, file);
                if (!result.ok) return text.t(projectsText("bookInfo.notSaved", {reason: failureReason(text, result.code)}));
                await refresh();
                return null;
            });
        },
        removeCover: async () => {
            await write(async () => {
                const result = await options.cover.remove(project.id);
                if (!result.ok) return text.t(projectsText("bookInfo.notSaved", {reason: failureReason(text, result.code)}));
                await refresh();
                return null;
            });
        },
        guardSave: async () => {
            const [now, run] = [guard.value, waiting];
            if (now === null || run === null || now.busy) return;
            guard.value = {...now, busy: true};
            const pending = draft.value;
            const fieldsSaved = await commit("title") && await commit("description");
            const ok = fieldsSaved && (pending?.save === undefined || await pending.save());
            // 没存上：收起护栏，让用户看到页面里写的原因。
            if (!ok) {
                waiting = null;
                guard.value = null;
                return;
            }
            draft.value = null;
            later(run);
        },
        guardDiscard: () => {
            const run = waiting;
            if (run === null) return;
            fields.title.value = stored("title");
            fields.description.value = stored("description");
            problem.value = "";
            draft.value?.discard();
            draft.value = null;
            later(run);
        },
        guardStay: () => {
            waiting = null;
            guard.value = null;
        },
        refresh,
        receiver: (declarations) => ({
            published: (handle) => {
                const declared = declarations.get<BookPageDeclaration>(PROJECTS_BOOK_PAGES_POINT, handle.id);
                if (declared === null) return;
                entries.value = [...entries.value, {id: handle.id, declaration: declared.declaration, handle}]
                    .sort((left, right) => left.declaration.order - right.declaration.order || (left.id < right.id ? -1 : 1));
            },
            revoke: (handle) => {
                entries.value = entries.value.filter((entry) => entry.handle !== handle);
                if (page.value === handle.id) go(INFO_PAGE);
            },
        }),
    };
}
