/**
 * “本章剧情”的底栏此刻说哪一件事（docs/specs/plot/author-ui.md 输出 33）。拆粗纲、对上正文、写正文、粗纲存没存、刚改了什么都从这一行说，
 * 同一时间只有一件；谁先谁后只在 `dockTurn` 里定，别处不另判断。
 */

import {computed} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {WriteStatus} from "./chapter-write";
import {isNoModel} from "./chapter-split";
import type {ChapterPlot} from "./use-chapter-plot";

/** 有底栏的四张：粗纲、节拍、细纲、稿子；别的页为 null。 */
export type DockPage = "draft" | "items" | "outline" | "prose" | null;
/** 由谁来说：粗纲与拆分（`ChapterDraftDock`）、拆完那句、写正文与对上正文、刚改了什么、没拆成而说明在节拍页、节拍写了几条；“稿子”页整条归 `ChapterProseDock`。 */
export type DockTurn = "prose" | "draft" | "split" | "write" | "reply" | "elsewhere" | "count";

export interface DockInput {
    readonly page: DockPage;
    /** 粗纲没存上。 */
    readonly unsaved: boolean;
    /** 正在拆或正往节拍里写；没拆成、只回一半、没写进去；拆完了还没收起。 */
    readonly split: "busy" | "failed" | "done" | null;
    /** 写正文、对上正文的那句：正在做、没成、刚对完能撤回；别的是平常状态。 */
    readonly write: "busy" | "failed" | "done" | "plain" | null;
    /** 有一句“刚改了什么”，说在这一页该说的地方。 */
    readonly reply: boolean;
    /** 看着节拍，粗纲又有了新内容。 */
    readonly outdated: boolean;
    /** 没拆成，说明在作者此刻没看着的节拍页上。 */
    readonly elsewhere: boolean;
}

/** 正在做的、出错的、刚做完能撤回的、平常状态，依次先说。 */
export function dockTurn({page, unsaved, split, write, reply, outdated, elsewhere}: DockInput): DockTurn {
    if (page === "prose") return "prose";
    if (split === "busy") return "draft";
    if (write === "busy") return "write";
    if (unsaved && page !== null) return "draft";
    if (elsewhere) return write === "failed" ? "write" : reply ? "reply" : "elsewhere";
    if (unsaved || split === "failed") return "draft";
    // 粗纲那张只借去说“正在对”：没对成、对上几条会一直留着，挡住粗纲存没存、有没有新内容。
    const settled = page === "draft" ? null : write;
    if (settled === "failed") return "write";
    if (reply) return "reply";
    if (split === "done") return "split";
    if (settled === "done") return "write";
    if (page === "draft" || outdated) return "draft";
    return settled === null ? "count" : "write";
}

const FAILED: ReadonlySet<string> = new Set(["failed", "match-failed", "no-file", "undo-failed"]);
const stageOf = (status: WriteStatus | null): DockInput["write"] => (status === null ? null : status.tone === "busy" ? "busy" : FAILED.has(status.id) ? "failed" : status.id === "matched" || status.id === "used" ? "done" : "plain");

export interface Dock {
    readonly turn: ComputedRef<DockTurn>;
    /** 换一件事才淡一下，条数变了直接改。 */
    readonly key: ComputedRef<string>;
    /** 画着 `ChapterDraftDock`：粗纲那张一直画着它，左边由别人说时它只留右边那一步。 */
    readonly drafted: ComputedRef<boolean>;
    /** 右边那一步由 `ChapterDraftDock` 给，面板不再给。 */
    readonly leads: ComputedRef<boolean>;
    /** 节拍、细纲两页已有节拍且没接模型（未收起）时：左边留“未接模型”与收起，右边仍是写正文或对上正文。普通拆失败不再占用底栏。 */
    readonly stepless: ComputedRef<boolean>;
    /** 这一章要是现在对完，说得在这一行里。 */
    readonly speaks: () => boolean;
}

export function useDock({plot, page, detached, outdated, elsewhere, status, reply}: {
    readonly plot: ChapterPlot;
    readonly page: Readonly<Ref<DockPage>>;
    /** 粗纲单独摆着：粗纲与拆分的事由它那边说。 */
    readonly detached: Readonly<Ref<boolean>>;
    readonly outdated: Readonly<Ref<boolean>>;
    readonly elsewhere: Readonly<Ref<boolean>>;
    /** 这一页上写正文、对上正文要说的那句。 */
    readonly status: Readonly<Ref<WriteStatus | null>>;
    readonly reply: Readonly<Ref<{readonly text: string} | null>>;
}): Dock {
    const {split, live, slot} = plot;
    const input = computed((): DockInput => ({
        page: page.value,
        unsaved: !detached.value && slot.value?.saving === "failed",
        split: detached.value ? null : live.working.value ? "busy" : live.splitting.value ? "failed" : split.done.value !== null ? "done" : null,
        write: stageOf(status.value),
        reply: reply.value !== null,
        outdated: outdated.value,
        elsewhere: elsewhere.value,
    }));
    const turn = computed(() => dockTurn(input.value));
    const drafted = computed(() => turn.value === "draft" || ((page.value === "draft" || outdated.value) && turn.value !== "split"));
    const stepless = computed(() => (page.value === "items" || page.value === "outline") && split.state.value.kind === "failed" && isNoModel(split.state.value.code) && split.state.value.folded !== true && plot.items.value.length > 0);
    const written = computed(() => (slot.value?.draft.text.trim() ?? "") !== "");
    return {
        turn, drafted, stepless,
        key: computed(() => (drafted.value ? "draft" : turn.value === "reply" ? `reply:${reply.value?.text ?? ""}` : turn.value === "split" ? `split:${split.done.value?.revision ?? ""}` : turn.value === "write" ? `write:${status.value?.id ?? ""}` : turn.value)),
        leads: computed(() => split.available && drafted.value && !stepless.value && (live.splitting.value || outdated.value || (page.value === "draft" && (written.value || split.behind.value)))),
        speaks: () => (page.value === "items" || page.value === "outline") && dockTurn({...input.value, write: "done"}) === "write",
    };
}
