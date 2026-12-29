/**
 * 「编辑一拍」共用窗口宿主（docs/specs/plot/beat-editor.md 输出 5、6、8、13）：
 *
 * 供 `t59` 因果网图与 `t60` 章节编排共同复用。所有数据读取基于 `PlotBeatsSharedStore` 的真实世界快照，
 * 所有写入均通过 `plot/core/beats/` 组合函数生成 `WriteRequest` 并经 `sharedStore.runWorldWrite` 排队发布与入撤销栈。
 */

import {computed, ref, shallowRef, type ComputedRef, type Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {StoryChangeDraft} from "@notnotype/nb-canon/schema";

import {
    composeAddCause,
    composeCreateLabelAndAttach,
    composeRemoveCause,
    composeReorderBeat,
    composeSetBeatBooked,
    composeSetBeatCast,
    composeSetBeatCertainty,
    composeSetBeatDescription,
    composeSetBeatFlags,
    composeSetBeatLabels,
    composeSetBeatPlace,
    composeSetBeatText,
    composeSetBeatWhen,
    composeSetCauseNote,
    composeSetSimultaneous,
} from "../../core/beats/beats";
import {composeDeleteLabel, composeUpdateLabel} from "../../core/beats/catalog";
import {composeAddToScene, composeRemoveFromScene, previewRemoveFromScene} from "../../core/beats/scenes";
import {composeSetTellingPerspective, composeUntell} from "../../core/beats/tellings";
import type {BeatPlace, BeatStatement} from "../../core/beats/types";
import {ENTRY_TYPES} from "../../shared/declarations";
import type {EditPanel, EditTagChip, EditTelling, OrderAction} from "../components/beats/StoryBeatNetEdit.vue";
import type {TimePreview, TimeResult, TimeRow} from "../components/beats/StoryBeatNetTimeField.vue";
import {paletteHueOf} from "./canon-bridge";
import type {BeatSurfaceOrigin, PlotBeatsSharedStore} from "./shared-store";
import {
    BEAT_LOOK_LABEL,
    beatLook,
    buildBeatIndex,
    buildWorldView,
    compareBeatAt,
    isSimultaneityStatement,
    setBeatWhen,
    solveBeatTimes,
    tellingNote,
    tellingsOf,
    timeOrderIssues,
    type Beat,
    type BeatCertainty,
    type BeatIndex,
    type BeatState,
    type BeatTime,
    type BeatTimes,
    type BeatWorldView,
} from "./story-beat-model";
import {parseTimeInput, readTime, type TimeCandidate} from "./story-beat-time-input";
import {bt} from "./beat-text";

export interface RealBeatEditHostOptions {
    readonly store: PlotBeatsSharedStore;
    readonly origin: BeatSurfaceOrigin;
    /** 当前查看的世界线（因果网传其当前线；章节编排可传拍自身所属线）。 */
    readonly worldId: Readonly<Ref<string>>;
    /** 当前打开窗口编辑的拍 id（窗口关闭时可为 null）。 */
    readonly beatId: Readonly<Ref<string | null>>;
    /** 投影后的 `BeatState`、`BeatIndex`、`BeatWorldView`、`BeatTimes`（由宿主页面共享，避免重复计算）。 */
    readonly state: Readonly<Ref<BeatState | null>>;
    readonly idx: Readonly<Ref<BeatIndex | null>>;
    readonly view: Readonly<Ref<BeatWorldView | null>>;
    readonly times: Readonly<Ref<BeatTimes | null>>;
    /** 开始挑一拍（由因果网或章节编排按自己的挑拍框接管）。 */
    readonly onStartPick: (kind: "cause" | "effect" | "scene" | "after" | "before" | "same", beatId: string) => void;
    /** 跳转到另一拍（点前因/后果卡片时）。 */
    readonly onGoBeat: (beatId: string) => void;
    /** 写回原字段草稿（换拍或关窗时写入被拒，作者点状态行“回去”时恢复）。 */
    readonly onRestoreDraft?: (field: "text" | "description" | "place", value: string) => void;
    /** 章节编排扩展：“讲进…/再讲一次到…”按钮触发。 */
    readonly onTellingAdd?: (beatId: string) => void;
}

function toKernelStatement(t: BeatTime): BeatStatement {
    if (t.kind === "quote") return {kind: "quote", quote: t.quote, basis: {kind: "author"}};
    return t as unknown as BeatStatement;
}

export function useRealBeatEditHost(options: RealBeatEditHostOptions) {
    const fieldErrors = ref<Record<string, string>>({});

    const beat: ComputedRef<Beat | null> = computed(() => {
        const id = options.beatId.value;
        const idx = options.idx.value;
        if (!id || !idx) return null;
        return idx.beatById.get(id) ?? null;
    });

    function clearFieldError(field: string) {
        if (field in fieldErrors.value) {
            const copy = {...fieldErrors.value};
            delete copy[field];
            fieldErrors.value = copy;
        }
    }

    function setFieldError(field: string, reason: string) {
        fieldErrors.value = {...fieldErrors.value, [field]: reason};
    }

    const textOf = (id: string) => options.idx.value?.beatById.get(id)?.text ?? id;
    const sceneTitleOf = (b: Beat) => {
        const sc = b.sceneId ? options.idx.value?.sceneById.get(b.sceneId) : undefined;
        return sc ? [sc.title, sc.place].filter(Boolean).join(" · ") : "";
    };
    const timeLabelOf = (id: string) => options.times.value?.byBeat.get(id)?.label ?? null;

    function orderSummary(b: Beat): EditPanel["order"] {
        const V = options.view.value;
        if (!V) return {text: bt("noOrderYetDashedFrame"), placed: false, canFirst: false};
        if (b.at === null) return {text: bt("noOrderYetDashedFrame"), placed: false, canFirst: V.placed.length === 0};
        const same = b.when.find((t) => isSimultaneityStatement(t));
        const time = timeLabelOf(b.id);
        if (same && same.kind === "after") return {text: bt("startsTogetherWith", {textOf: textOf(same.of), value: time ? ` · ${time}` : ""}), placed: true, canFirst: false};
        const i = V.rank.get(b.id) ?? 0;
        const prev = V.placed[i - 1];
        const next = V.placed[i + 1];
        const where = prev ? bt("after", {text: prev.text}) : next ? bt("beforeFirstInLine", {text: next.text}) : bt("itIsTheOnlyBeatWith");
        return {text: `${where}${time ? ` · ${time}` : ""}`, placed: true, canFirst: false};
    }

    function takeOutLabel(beatId: string): string | null {
        const idx = options.idx.value;
        const b = idx?.beatById.get(beatId);
        const scene = b?.sceneId ? idx?.sceneById.get(b.sceneId) : undefined;
        if (!scene) return null;
        const canonView = options.store.canonView(options.worldId.value);
        if (canonView) {
            const plan = previewRemoveFromScene({view: canonView}, beatId);
            if (plan?.mode === "split") return bt("takenOutSplitsHere", {title: scene.title});
            if (plan?.mode === "after") return bt("takeItOutOfAndMove", {title: scene.title});
            if (plan?.mode === "before") return bt("takeItOutOfAndMove2", {title: scene.title});
        }
        return bt("takeItOutOf", {title: scene.title});
    }

    function timeIssueTexts(V: BeatWorldView, T: BeatTimes, beatId: string): string[] {
        const out = timeOrderIssues(V, T, beatId).map((x) => {
            const t = bt("quoted", {value: V.byId.get(x.otherId)?.text ?? x.otherId});
            if (x.relation === "cause") return bt("earlierThanItsCause", {t});
            if (x.relation === "effect") return bt("laterThanItsEffect", {t});
            if (x.relation === "earlier") return bt("placedAfterButItsTimeIs", {t});
            return bt("placedBeforeButItsTimeIs", {t});
        });
        for (const c of T.conflicts) {
            if (c.beatIds.includes(beatId)) {
                for (const other of c.beatIds) if (other !== beatId) out.push(bt("conflictsWith", {value: V.byId.get(other)?.text ?? other}));
            }
        }
        return [...new Set(out)];
    }

    const allPeople = computed(() => {
        const set = new Set<string>();
        const snap = options.store.snapshot.value;
        if (snap) {
            for (const e of snap.entries) {
                if (e.kind === ENTRY_TYPES.person || e.kind === "人物") set.add(e.name);
            }
        }
        for (const b of options.state.value?.beats ?? []) {
            for (const p of b.participants) set.add(p);
        }
        return [...set];
    });

    const allPlaces = computed(() => {
        const set = new Set<string>();
        const snap = options.store.snapshot.value;
        if (snap) {
            for (const e of snap.entries) {
                if (e.kind === "地点") set.add(e.name);
            }
        }
        for (const s of options.state.value?.scenes ?? []) if (s.place) set.add(s.place);
        for (const b of options.state.value?.beats ?? []) if (b.place) set.add(b.place);
        return [...set];
    });

    const panel = computed<EditPanel | null>(() => {
        const b = beat.value;
        const I = options.idx.value;
        const V = options.view.value;
        const T = options.times.value;
        const S = options.state.value;
        if (!b || !I || !V || !T || !S) return null;

        const scene = b.sceneId ? I.sceneById.get(b.sceneId) : undefined;
        const linkMeta = (x: Beat | undefined, cross: boolean) =>
            !x ? "" : cross ? bt("on", {value: I.worldById.get(x.worldId)?.name ?? x.worldId}) : [sceneTitleOf(x), timeLabelOf(x.id) ?? ""].filter(Boolean).join(" · ");
        const effects = S.beats.filter((x) => x.causes.some((c) => c.beatId === b.id));
        const snap = options.store.snapshot.value;
        const rawLabelById = new Map(
            (snap?.recordsByKind["nbook.plot.label"] ?? []).map((r) => [r.id, r] as const),
        );

        const tagChips: EditTagChip[] = b.tags.map((tagId) => {
            const t = I.tagById.get(tagId);
            const raw = rawLabelById.get(tagId)?.data as {readonly color?: string; readonly hidden?: boolean} | undefined;
            const color = raw?.color ?? "indigo";
            return {
                id: tagId,
                name: t?.name ?? tagId,
                color,
                hue: t?.hue ?? paletteHueOf(color),
                hidden: t?.hidden ?? Boolean(raw?.hidden),
            };
        });

        const timeInfo = T.byBeat.get(b.id);
        const timeResult: TimeResult = {
            label: timeInfo?.label ?? null,
            state: timeInfo?.state ?? "none",
            issues: timeIssueTexts(V, T, b.id),
        };

        return {
            beatId: b.id,
            text: b.text,
            description: b.description ?? "",
            certainty: b.certainty,
            booked: Boolean(b.booked),
            opening: Boolean(b.opening),
            ending: Boolean(b.ending),
            standalone: Boolean(b.standalone),
            status: [BEAT_LOOK_LABEL[beatLook(I, b)], tellingNote(I, b.id) || bt("toldOnce")].join(" · "),
            order: orderSummary(b),
            scene: {title: scene ? [scene.title, scene.place].filter(Boolean).join(" · ") : null, takeOut: scene ? takeOutLabel(b.id) : null},
            timeRows: b.when.flatMap((w, i): TimeRow[] =>
                isSimultaneityStatement(w) ? [] : [{index: i, reading: readTime(I, w), quote: w.kind === "quote" ? null : (w.quote ?? null), edge: w.kind === "after" || w.kind === "before" ? (w.edge ?? "start") : null}],
            ),
            timeResult,
            participants: b.participants,
            people: allPeople.value,
            place: b.place ?? "",
            placeHint: scene?.place ?? "",
            places: allPlaces.value,
            tags: tagChips.map((c) => c.name),
            tagChips,
            tagNames: S.tags.map((t) => t.name),
            canon: b.canonChanges,
            causes: b.causes.map((c) => ({beatId: c.beatId, text: textOf(c.beatId), why: c.note ?? "", meta: linkMeta(I.beatById.get(c.beatId), Boolean(c.crossWorld)), cross: Boolean(c.crossWorld)})),
            effects: effects.map((e) => {
                const c = e.causes.find((x) => x.beatId === b.id)!;
                return {beatId: e.id, text: e.text, why: c.note ?? "", meta: linkMeta(e, Boolean(c.crossWorld)), cross: Boolean(c.crossWorld)};
            }),
        };
    });

    const tellings = computed<readonly EditTelling[]>(() => {
        const b = beat.value;
        const I = options.idx.value;
        if (!b || !I) return [];
        const curTelling = options.store.selection.value.beatId === b.id ? options.store.selection.value.tellingId : null;
        return tellingsOf(I, b.id).map((t) => {
            const ch = I.chapterById.get(t.chapterId);
            return {
                id: t.id,
                chapter: ch?.label ?? t.chapterId,
                title: ch?.title ?? "",
                perspectiveId: t.perspectiveId,
                written: t.written,
                writtenEffective: t.writtenEffective === true,
                flashback: Boolean(t.flashback),
                current: t.id === curTelling,
            };
        });
    });

    const perspectives = computed(() => (options.state.value?.perspectives ?? []).map((p) => ({id: p.id, name: p.name})));

    function parse(input: string): readonly TimeCandidate[] {
        const b = beat.value;
        const I = options.idx.value;
        const V = options.view.value;
        if (!b || !I || !V) return [];
        let refBeat: Beat | null = null;
        for (const c of b.causes) {
            const src = V.byId.get(c.beatId);
            if (src && (!refBeat || compareBeatAt(src, refBeat) > 0)) refBeat = src;
        }
        const prev = V.placed[(V.rank.get(b.id) ?? 0) - 1];
        return parseTimeInput(input, {
            idx: I,
            selfId: b.id,
            beats: [...V.placed, ...V.unplaced],
            defaultRef: refBeat?.id ?? prev?.id ?? null,
            people: castIds(b.id),
            peopleNamed: (name) => people.value.filter((entry) => entry.name === name || entry.aliases.includes(name)).map((entry) => entry.id),
        });
    }

    /** 年龄说法要记在条目上：人物条目，按快照的先后。 */
    const people = computed(() => (options.store.snapshot.value?.entries ?? []).filter((entry) => entry.kind === ENTRY_TYPES.person || entry.kind === "人物"));

    /** 这一拍里有条目的参与者；只写了名字、没有条目的人算不了年龄。 */
    function castIds(beatId: string): readonly string[] {
        const change = options.store.snapshot.value?.changes.find((item) => item.id === beatId);
        return [...new Set((change?.cast ?? []).flatMap((member) => member.who ?? []))];
    }

    const previewMemo = shallowRef<{readonly state: BeatState; readonly id: string; readonly map: Map<string, TimePreview>} | null>(null);
    function preview(statement: BeatTime): TimePreview {
        const b = beat.value;
        const S = options.state.value;
        if (!b || !S) return {label: null, issues: [], error: null};
        if (!previewMemo.value || previewMemo.value.state !== S || previewMemo.value.id !== b.id) {
            previewMemo.value = {state: S, id: b.id, map: new Map()};
        }
        const key = JSON.stringify(statement);
        const memo = previewMemo.value.map.get(key);
        if (memo) return memo;
        const own = b.when.filter((t) => !isSimultaneityStatement(t));
        const res = setBeatWhen(S, b.id, [...own, statement]);
        let out: TimePreview;
        if (!res.ok) out = {label: null, issues: [], error: res.reason};
        else {
            const I2 = buildBeatIndex(res.state);
            const V2 = buildWorldView(I2, options.worldId.value);
            const T2 = solveBeatTimes(I2, V2);
            const info = T2.byBeat.get(b.id);
            out = {
                label: info?.state === "conflict" ? bt("timeConflictYouWrote", {label: info.label ?? bt("asWritten")}) : (info?.label ?? null),
                issues: timeIssueTexts(V2, T2, b.id),
                error: null,
            };
        }
        previewMemo.value.map.set(key, out);
        return out;
    }

    async function runFieldWrite(
        field: string,
        label: string,
        targetBeatId: string,
        shapeSafe: boolean,
        compose: Parameters<PlotBeatsSharedStore["runWorldWrite"]>[0]["compose"],
        fallbackDraft?: {readonly field: "text" | "description" | "place"; readonly value: string},
    ) {
        clearFieldError(field);
        const outcome = await options.store.runWorldWrite({
            label,
            origin: options.origin,
            line: options.worldId.value || MAIN_LINE,
            shapeSafe,
            detail: {worldId: options.worldId.value || MAIN_LINE, selectedId: targetBeatId},
            compose,
        });
        if (!outcome.ok) {
            // 若用户已经切走或关窗，按 plot.beat-editor 输出 6 在状态行发带“回去”操作的提示
            const stillSameBeat = options.beatId.value === targetBeatId && options.store.editWindow.value.open;
            if (stillSameBeat) {
                setFieldError(field, outcome.reason);
            } else if (fallbackDraft) {
                const title = textOf(targetBeatId);
                const fieldCn = fallbackDraft.field === "text" ? bt("sentence") : fallbackDraft.field === "description" ? bt("description") : bt("place");
                options.store.showNotice(bt("wasNotSaved", {title, fieldCn, reason: outcome.reason}), {
                    tone: "warn",
                    action: {
                        label: bt("goBack"),
                        run: () => {
                            options.store.openBeatEditor(options.origin, targetBeatId, "text");
                            options.onRestoreDraft?.(fallbackDraft.field, fallbackDraft.value);
                        },
                    },
                });
            } else {
                options.store.showNotice(outcome.reason, {tone: "warn"});
            }
        }
        return outcome;
    }

    function resolvePlaceInput(raw: string): BeatPlace | null {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const snap = options.store.snapshot.value;
        const matched = snap?.entries.find((e) => e.name === trimmed && (e.kind === "地点" || e.kind === "place"));
        return matched ? {entry: matched.id} : {label: trimmed};
    }

    /**
     * 把编辑窗里的在场人物名列表合成 `StoryChangeDraft["cast"]`：
     * - 留在列表里的既有 `present` 成员原样保留（同时认本体名与马甲 `as` 名，同名不同 id 条目全部保住）；
     * - 既有 `mentioned` 成员被加入在场栏时，晋升为 `role: "present"` 并保留原 `who` 与 `as`，不再重复留在 `mentioned`；
     * - 新增命中马甲条目（`sameAs`）时归一到本体 `who` 并把该马甲写入 `as`，再按本体 `who`/无 `who` 时的 `label` 去重合并 `as`；
     * - 其余未晋升且本体未出现在在场栏的 `mentioned` 成员原样附回，避免 UI 编辑在场人物时静默丢失或产生同本体重复项。
     */
    function resolveCastInput(beatId: string, names: readonly string[]): NonNullable<StoryChangeDraft["cast"]> {
        type CastMember = NonNullable<StoryChangeDraft["cast"]>[number];
        const snap = options.store.snapshot.value;
        const existing = snap?.changes.find((item) => item.id === beatId)?.cast ?? [];
        const bodyOf = (id: string): string => snap?.entryById.get(id)?.sameAs ?? id;
        const matchesName = (member: CastMember, name: string): boolean => {
            if (member.who !== undefined) {
                const whoName = snap?.entryById.get(member.who)?.name ?? member.who;
                if (whoName === name) return true;
                if (member.as !== undefined) {
                    const aliasName = snap?.entryById.get(member.as)?.name ?? member.as;
                    if (aliasName === name) return true;
                }
                return false;
            }
            return member.label === name;
        };
        const normalizePresent = (member: CastMember): CastMember => {
            if (member.who === undefined) return {...member, role: "present" as const};
            const body = bodyOf(member.who);
            if (body !== member.who) {
                return {...member, who: body, as: member.as ?? member.who, role: "present" as const};
            }
            return {...member, role: "present" as const};
        };
        const keyOf = (member: CastMember): string =>
            member.who !== undefined ? `who:${bodyOf(member.who)}` : `label:${member.label ?? ""}`;

        const existingPresent = existing.filter((member) => member.role !== "mentioned");
        const existingMentioned = existing.filter((member) => member.role === "mentioned");
        const usedPresent = new Set<number>();
        const usedMentioned = new Set<number>();
        const rawPresent: CastMember[] = [];

        for (const name of names) {
            let matchedAny = false;
            // 1. 先匹配所有未消费的既有 present（含同名不同 id 全部保留）
            for (let idx = 0; idx < existingPresent.length; idx += 1) {
                if (usedPresent.has(idx)) continue;
                const member = existingPresent[idx]!;
                if (matchesName(member, name)) {
                    usedPresent.add(idx);
                    rawPresent.push(normalizePresent(member));
                    matchedAny = true;
                }
            }
            if (matchedAny) continue;

            // 2. 未命中 present 时匹配既有 mentioned，晋升为 present 并保留 who 与 as
            for (let idx = 0; idx < existingMentioned.length; idx += 1) {
                if (usedMentioned.has(idx)) continue;
                const member = existingMentioned[idx]!;
                if (matchesName(member, name)) {
                    usedMentioned.add(idx);
                    rawPresent.push(normalizePresent(member));
                    matchedAny = true;
                }
            }
            if (matchedAny) continue;

            // 3. 新加入人物/组织：命中马甲条目时写本体 who + 马甲 as
            const matched = snap?.entries.find((e) => e.name === name && (e.kind === ENTRY_TYPES.person || e.kind === "人物" || e.kind === ENTRY_TYPES.organization));
            if (matched) {
                rawPresent.push(
                    matched.sameAs !== undefined
                        ? {who: matched.sameAs, role: "present" as const, as: matched.id}
                        : {who: matched.id, role: "present" as const},
                );
            } else {
                rawPresent.push({label: name, role: "present" as const});
            }
        }

        // 按本体 who（无 who 时按 label）去重，并在冲突时保留已有的或补齐新的 as 马甲
        const presentByKey = new Map<string, CastMember>();
        for (const member of rawPresent) {
            const key = keyOf(member);
            const prev = presentByKey.get(key);
            if (prev === undefined) {
                presentByKey.set(key, member);
            } else if (prev.as === undefined && member.as !== undefined) {
                presentByKey.set(key, {...prev, as: member.as});
            }
        }

        const nextPresent = [...presentByKey.values()];
        const preservedMentioned: CastMember[] = [];
        for (let idx = 0; idx < existingMentioned.length; idx += 1) {
            if (usedMentioned.has(idx)) continue;
            const member = existingMentioned[idx]!;
            if (presentByKey.has(keyOf(member))) continue;
            preservedMentioned.push({...member});
        }
        return [...nextPresent, ...preservedMentioned];
    }

    const handlers = {
        text: (v: string, targetBeatId: string) =>
            void runFieldWrite("text", bt("editSentence"), targetBeatId, true, (ctx) => composeSetBeatText(ctx, targetBeatId, v), {field: "text", value: v}),

        description: (v: string, targetBeatId: string) =>
            void runFieldWrite("description", bt("editDescription"), targetBeatId, true, (ctx) => composeSetBeatDescription(ctx, targetBeatId, v), {field: "description", value: v}),

        certainty: (v: BeatCertainty) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("certainty", v === "idea" ? bt("markAsIdea") : bt("markAsSettled"), b.id, true, (ctx) => composeSetBeatCertainty(ctx, b.id, v));
        },

        booked: (v: boolean) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("certainty", v ? bt("markAsHappened") : bt("undoHappened"), b.id, true, (ctx) => composeSetBeatBooked(ctx, b.id, v));
        },

        opening: () => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("certainty", b.opening ? bt("unmarkOpening") : bt("markAsOpening"), b.id, true, (ctx) => composeSetBeatFlags(ctx, b.id, {opening: !b.opening}));
        },

        ending: () => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("certainty", b.ending ? bt("unmarkEnding") : bt("markAsEnding"), b.id, true, (ctx) => composeSetBeatFlags(ctx, b.id, {ending: !b.ending}));
        },

        standalone: () => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("certainty", b.standalone ? bt("unmarkEveryday") : bt("markAsEveryday"), b.id, true, (ctx) => composeSetBeatFlags(ctx, b.id, {standalone: !b.standalone}));
        },

        order: (action: OrderAction) => {
            const b = beat.value;
            if (!b) return;
            if (action === "after" || action === "before" || action === "same") {
                options.onStartPick(action, b.id);
                return;
            }
            const target = action === "first" ? ({kind: "start"} as const) : ({kind: "unplaced"} as const);
            void runFieldWrite("order", action === "first" ? bt("placeInOrder") : bt("removeOrder"), b.id, false, (ctx) => composeReorderBeat(ctx, b.id, target));
        },

        takeOut: () => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("scene", bt("takeOutOfScene"), b.id, false, (ctx) => composeRemoveFromScene(ctx, b.id));
        },

        joinScene: () => {
            const b = beat.value;
            if (b) options.onStartPick("scene", b.id);
        },

        participants: (names: string[]) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("participants", bt("editParticipants"), b.id, true, (ctx) => composeSetBeatCast(ctx, b.id, resolveCastInput(b.id, names)));
        },

        place: (v: string, targetBeatId: string) =>
            void runFieldWrite("place", bt("editPlace"), targetBeatId, true, (ctx) => composeSetBeatPlace(ctx, targetBeatId, resolvePlaceInput(v)), {field: "place", value: v}),

        tags: (names: string[]) => {
            const b = beat.value;
            const S = options.state.value;
            if (!b || !S) return;
            const byName = new Map(S.tags.map((t) => [t.name, t.id] as const));
            const ids: string[] = [];
            for (const name of names) {
                const id = byName.get(name);
                if (!id) {
                    setFieldError("tags", bt("thereIsNoTag", {name}));
                    return;
                }
                ids.push(id);
            }
            void runFieldWrite("tags", bt("editTags"), b.id, true, (ctx) => composeSetBeatLabels(ctx, b.id, ids));
        },

        tagCreateAttach: (name: string) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("tags", bt("newTag", {name}), b.id, true, (ctx) => composeCreateLabelAndAttach(ctx, b.id, name));
        },

        tagUpdate: (labelId: string, patch: {readonly name?: string; readonly color?: string; readonly hidden?: boolean}) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("tags", bt("editTag"), b.id, true, (ctx) => composeUpdateLabel(ctx, labelId, patch));
        },

        tagDelete: (labelId: string) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("tags", bt("deleteTag"), b.id, true, (ctx) => composeDeleteLabel(ctx, labelId));
        },

        timeAdd: (statement: BeatTime) => {
            const b = beat.value;
            if (!b) return;
            const own = b.when.filter((t) => !isSimultaneityStatement(t)).map(toKernelStatement);
            void runFieldWrite("time", bt("writeATime"), b.id, true, (ctx) => composeSetBeatWhen(ctx, b.id, [...own, toKernelStatement(statement)]));
        },

        timeRemove: (index: number) => {
            const b = beat.value;
            if (!b) return;
            const nextOwn = b.when
                .filter((t, i) => i !== index && !isSimultaneityStatement(t))
                .map(toKernelStatement);
            void runFieldWrite("time", bt("removeATime"), b.id, true, (ctx) => composeSetBeatWhen(ctx, b.id, nextOwn));
        },

        timeEdge: (index: number, edge: "start" | "end") => {
            const b = beat.value;
            if (!b) return;
            const nextOwn = b.when.flatMap((t, i): BeatStatement[] => {
                if (isSimultaneityStatement(t)) return [];
                if (i !== index || (t.kind !== "after" && t.kind !== "before")) return [toKernelStatement(t)];
                const base = toKernelStatement(t) as Extract<BeatStatement, {readonly kind: "after" | "before"}>;
                if (edge === "end") return [{...base, edge: "end"}];
                const copy = {...base};
                delete (copy as {edge?: string}).edge;
                return [copy];
            });
            void runFieldWrite("time", bt("changeTimeAnchor"), b.id, true, (ctx) => composeSetBeatWhen(ctx, b.id, nextOwn));
        },

        pick: (kind: "cause" | "effect") => {
            const b = beat.value;
            if (b) options.onStartPick(kind, b.id);
        },

        why: (causeId: string, effectId: string, text: string) =>
            void runFieldWrite("cause", bt("writeTheReason"), effectId, true, (ctx) => composeSetCauseNote(ctx, effectId, causeId, text.trim() || null)),

        unlink: (causeId: string, effectId: string) =>
            void runFieldWrite("cause", bt("disconnectCause"), effectId, false, (ctx) => composeRemoveCause(ctx, effectId, causeId)),

        go: (targetBeatId: string) => options.onGoBeat(targetBeatId),

        tellingGo: (tellingId: string) => {
            const b = beat.value;
            if (b) options.store.select(b.id, options.origin, tellingId, true);
        },

        tellingPerspective: (tellingId: string, perspectiveId: string) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("tellings", bt("changePov"), b.id, true, (ctx) => composeSetTellingPerspective(ctx, b.id, tellingId, perspectiveId || null));
        },

        tellingRemove: (tellingId: string) => {
            const b = beat.value;
            if (!b) return;
            void runFieldWrite("tellings", bt("untell"), b.id, true, (ctx) => composeUntell(ctx, b.id, tellingId));
        },

        tellingAdd: () => {
            const b = beat.value;
            if (b) options.onTellingAdd?.(b.id);
        },

        /** 就地挑一拍选中后执行的真实写入（供因果网和章节编排统一调用）。 */
        commitPick: async (kind: "cause" | "effect" | "scene" | "after" | "before" | "same", sourceBeatId: string, targetBeatId: string) => {
            if (kind === "scene") {
                return runFieldWrite("scene", bt("addToAScene"), sourceBeatId, false, (ctx, previewer) => {
                    const target = options.idx.value?.beatById.get(targetBeatId);
                    if (!target?.sceneId) return {ok: false, code: "scene-line"};
                    return composeAddToScene(ctx, {beatId: sourceBeatId, sceneId: target.sceneId, position: {after: targetBeatId}}, previewer);
                });
            }
            if (kind === "same") {
                return runFieldWrite("order", bt("makeSimultaneous"), sourceBeatId, false, (ctx) => composeSetSimultaneous(ctx, sourceBeatId, targetBeatId));
            }
            if (kind === "after" || kind === "before") {
                return runFieldWrite("order", bt("changeOrder"), sourceBeatId, false, (ctx) =>
                    composeReorderBeat(ctx, sourceBeatId, kind === "after" ? {kind: "after", beatId: targetBeatId} : {kind: "before", beatId: targetBeatId}),
                );
            }
            const [causeId, effectId] = kind === "cause" ? [targetBeatId, sourceBeatId] : [sourceBeatId, targetBeatId];
            return runFieldWrite(kind, bt("connectCause"), effectId, false, (ctx, previewer) => composeAddCause(ctx, {effectId, causeId}, previewer));
        },
    };

    return {
        panel,
        tellings,
        perspectives,
        fieldErrors,
        parse,
        preview,
        handlers,
        clearFieldError,
        setFieldError,
    };
}
