<script setup lang="ts">
/**
 * 建分叉与改分叉（同名 .md）：双栏定高浮动窗口。
 * - 左栏：2×2 无底槽分叉类型纸卡、随真实表单实时联动的 SVG 叙事轨迹图、底部自然语言结构摘要铭牌；
 * - 右栏：紧凑分区的单层纵向可滚表单（回溯 / 分支 / 梦境 / IF × 新建 / 编辑全状态等高零跳变）与右栏专属动作底栏。
 */
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch} from "vue";

import {MAIN_LINE, changeLine} from "@notnotype/nb-canon/schema";
import type {GapSpec, GapUnit} from "@notnotype/nb-time";
import {Button, Checkbox, ChoiceGroup, Field, FloatingWindow, Input, NumberInput, SearchSelect, Select} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption, SearchSelectOption} from "@notnotype/nb-ui/components";

import type {CreateForkCommand, UpdateForkCommand} from "../../../core/beats/beats";
import type {WorldLineSummary} from "../../beats/canon-bridge";
import {useHubWindow} from "../../hub-pane";
import {useCarryFields} from "../../timeline/carry";
import {landingOf} from "../../timeline/day-layout";
import type {TimelineDesk} from "../../timeline/desk";
import {LINE_ICONS} from "../../timeline/line-look";
import {placedBound, sequenceOf} from "../../timeline/read";
import {clip} from "../../timeline/time-text";

defineOptions({name: "ForkWindow"});

const props = defineProps<{desk: TimelineDesk}>();
const {desk} = props;
const t = desk.text;

const WINDOW_WIDTH = 760;
const WINDOW_HEIGHT = "min(560px, calc(100cqh - 24px))";
const WINDOW_MAX_HEIGHT = "min(720px, calc(100cqh - 24px))";

const uid = useId();
const typeGroupLabelId = `${uid}-type-group`;

type LineType = WorldLineSummary["type"];
const NONE = "none";
const TYPES: readonly LineType[] = ["rollback", "branch", "dream", "if"];
const ENDING_ICONS: Readonly<Record<"continue" | "return" | "stop", string>> = {
    continue: "i-lucide-arrow-right",
    return: "i-lucide-corner-up-left",
    stop: "i-lucide-square",
};

const blank = () => ({
    name: "",
    type: "branch" as LineType,
    cut: "",
    trigger: "",
    word: NONE,
    min: "",
    max: "",
    unit: "day" as GapUnit,
    who: "",
    end: "continue" as "continue" | "return" | "stop",
    endAt: "",
});

const windowRef = ref<InstanceType<typeof FloatingWindow> | null>(null);
const typeGridRef = ref<HTMLElement | null>(null);

const form = ref(blank());
/** 打开时填好的样子；改的时候没动过的字段不写，别处同时改的留着。 */
const opened = shallowRef(blank());
const touched = (...keys: readonly (keyof ReturnType<typeof blank>)[]): boolean =>
    keys.some((key) => form.value[key] !== opened.value[key]);
/** 作者挑的“带过去的值”；null 是照字段的声明。改分叉时一打开就是存着的那几样。 */
const carried = shallowRef<ReadonlySet<string> | null>(null);
const openedCarry = shallowRef<ReadonlySet<string> | null>(null);
const copied = shallowRef<ReadonlySet<string>>(new Set());
const openedCopied = shallowRef<ReadonlySet<string>>(new Set());
const saving = ref(false);
const tried = ref(false);
const error = ref("");

const target = computed(() => desk.fork.value);
const editing = computed(() => (target.value?.kind === "edit" ? desk.summaryOf(target.value.line) : null));
/** 建在哪条线上：打开时看的那条，中途换线不跟着变。 */
const parent = ref<string>(MAIN_LINE);

watch(target, (now) => {
    if (now === null) return;
    tried.value = false;
    error.value = "";
    const line = editing.value;
    if (line === null) {
        parent.value = desk.line.value;
        const create = now.kind === "create" ? now : null;
        const seed = create?.seed;
        const seedBack = seed?.back;
        form.value = {
            ...blank(),
            name: seed?.name ?? "",
            type: seed?.type ?? (create?.trigger != null ? "rollback" : "branch"),
            cut: create?.cut ?? "",
            trigger: create?.trigger ?? "",
            who: seed?.who ?? "",
            word: seedBack !== undefined && "word" in seedBack ? seedBack.word : NONE,
            min: seedBack === undefined || "word" in seedBack ? "" : String(seedBack.min ?? 0),
            max: seedBack === undefined || "word" in seedBack || seedBack.max === undefined ? "" : String(seedBack.max),
            unit: seedBack === undefined || "word" in seedBack ? "day" : seedBack.unit,
        };
        carried.value = seed?.carry !== undefined ? new Set(seed.carry) : null;
        openedCarry.value = carried.value;
        copied.value = new Set(seed?.copied ?? []);
        openedCopied.value = copied.value;
    } else {
        parent.value = line.parent;
        const back = line.back;
        form.value = {
            name: line.name,
            type: line.type,
            cut: line.cut,
            trigger: line.trigger ?? "",
            who: line.who ?? "",
            end: line.end ?? "continue",
            endAt: line.endAt ?? "",
            word: back !== undefined && "word" in back ? back.word : NONE,
            min: back === undefined || "word" in back ? "" : String(back.min ?? 0),
            max: back === undefined || "word" in back || back.max === undefined ? "" : String(back.max),
            unit: back === undefined || "word" in back ? "day" : back.unit,
        };
        carried.value = new Set((line.carry ?? []).filter((address) => address.entry === line.who).map((address) => address.path));
        openedCarry.value = carried.value;
        copied.value = new Set();
        openedCopied.value = copied.value;
    }
    opened.value = {...form.value};
}, {immediate: true});

const texts = computed(() => new Map((desk.snapshot.value?.changes ?? []).map((change) => [change.id, change.text] as const)));

function beatBoundOn(lineId: string, beatId: string): {readonly lo: number; readonly hi: number} | null {
    const row = desk.frame.value?.read.lines[lineId]?.rows.find((item) => item.change === beatId);
    return placedBound(row?.start);
}

function beatShortDateOn(lineId: string, beatId: string): string {
    const now = desk.frame.value;
    if (now === null || now === undefined) return "";
    const bound = beatBoundOn(lineId, beatId);
    if (bound === null || !Number.isFinite(bound.lo)) return "";
    return now.words
        .day(now.words.serialOf(bound.lo), desk.naming.value, true)
        .replace(/([年月])\s+(\d)/gu, "$1$2")
        .replace(/(\d)\s+([日号])/gu, "$1$2");
}

const optionsOf = (ids: readonly string[], lineId: string): SearchSelectOption[] =>
    ids.map((id) => {
        const date = beatShortDateOn(lineId, id);
        return {
            value: id,
            label: texts.value.get(id) ?? id,
            ...(date !== "" ? {description: date} : {}),
        };
    });

const parentOrder = computed(() => (target.value === null ? [] : sequenceOf(desk.store, parent.value).map((change) => change.id)));
const cutOptions = computed(() => optionsOf(parentOrder.value, parent.value));
const triggerOptions = computed(() => {
    const cutAt = form.value.cut === "" ? -1 : parentOrder.value.indexOf(form.value.cut);
    const slice = cutAt < 0 ? parentOrder.value : parentOrder.value.slice(cutAt + 1);
    return optionsOf(slice, parent.value);
});
const endOptions = computed(() =>
    editing.value === null
        ? []
        : optionsOf(
              sequenceOf(desk.store, editing.value.id)
                  .filter((change) => changeLine(change) === editing.value!.id)
                  .map((change) => change.id),
              editing.value.id,
          ),
);

const typeTiles = computed(() =>
    TYPES.map((value) => ({
        value,
        label: t(`time.fork.type.${value}`),
        sub: t(`time.fork.typeSub.${value}`),
        iconClass: LINE_ICONS[value],
        testId: `tl-fork-${value}`,
    })),
);

const people = computed(() => [
    {value: NONE, label: t("time.fork.nobody")},
    ...desk.people.value.map((entry) => ({value: entry.id, label: entry.name})),
]);
const calendar = computed(() => desk.snapshot.value!.calendar);
const UNITS: readonly GapUnit[] = ["minute", "hour", "day", "month", "year"];
const unitOptions = computed(() =>
    UNITS.slice(calendar.value.unit === "minute" ? 0 : calendar.value.unit === "hour" ? 1 : 2).map((value) => ({
        value,
        label: t(`time.unitName.${value}`),
    })),
);
const wordOptions = computed(() => [
    {value: NONE, label: t("time.form.number")},
    ...Object.keys(desk.snapshot.value!.fuzzy.words).map((word) => ({
        value: word,
        label: desk.frame.value?.words.gap({word}) ?? word,
    })),
]);
const endingOptions = computed<ChoiceGroupOption[]>(() =>
    (["continue", "return", "stop"] as const).map((value) => ({
        value,
        label: t(`time.fork.end.${value}`),
        iconClass: ENDING_ICONS[value],
    })),
);

const rollback = computed(() => form.value.type === "rollback");
const back = computed<GapSpec | null | "wrong">(() => {
    const {word, min, max, unit} = form.value;
    if (!rollback.value) return null;
    // 存着的可以只有下限，两个数格写不全：没动过就用原来那一份
    if (editing.value !== null && !touched("word", "min", "max", "unit")) return editing.value.back ?? null;
    if (word !== NONE) return {word};
    if (min === "" && max === "") return null;
    const low = Number(min === "" ? max : min);
    const high = max === "" ? low : Number(max);
    return Number.isInteger(low) && Number.isInteger(high) && low >= 0 && high >= low ? {min: low, max: high, unit} : "wrong";
});

/* ---------- 分叉类型键盘漫游 ---------- */
function selectType(nextType: LineType): void {
    if (saving.value || form.value.type === nextType) return;
    form.value.type = nextType;
}

function onTypeGridKeydown(event: KeyboardEvent): void {
    if (saving.value) return;
    const currentIndex = Math.max(0, TYPES.indexOf(form.value.type));
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        nextIndex = (currentIndex + 1) % TYPES.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        nextIndex = (currentIndex - 1 + TYPES.length) % TYPES.length;
    } else if (event.key === "Home") {
        nextIndex = 0;
    } else if (event.key === "End") {
        nextIndex = TYPES.length - 1;
    }
    if (nextIndex < 0) return;
    event.preventDefault();
    const chosen = TYPES[nextIndex]!;
    selectType(chosen);
    void nextTick(() => {
        typeGridRef.value?.querySelector<HTMLButtonElement>(`[data-fork-type="${chosen}"]`)?.focus();
    });
}

/* ---------- 带过去的值 ---------- */
const who = computed(() => (target.value !== null && rollback.value && form.value.who !== "" ? form.value.who : null));
const whoName = computed(() => {
    if (who.value === null) return null;
    return desk.people.value.find((entry) => entry.id === who.value)?.name ?? who.value;
});
const fields = useCarryFields(desk.reads, () => who.value);
const carry = computed<ReadonlySet<string>>(() => carried.value ?? new Set(fields.value.filter((field) => field.kept).map((field) => field.path)));
const toggle = (set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
};
const chooseWho = (value: string): void => {
    form.value.who = value === NONE ? "" : value;
    // 存着的里面有这个人的就接着用，没有的照字段的声明
    const saved = (editing.value?.carry ?? []).filter((address) => address.entry === form.value.who).map((address) => address.path);
    carried.value = editing.value === null || (saved.length === 0 && form.value.who !== opened.value.who) ? null : new Set(saved);
};
const sameSet = (a: ReadonlySet<string> | null, b: ReadonlySet<string> | null): boolean =>
    a === b || (a !== null && b !== null && a.size === b.size && [...a].every((path) => b.has(path)));
const carryTouched = computed(() => !sameSet(carried.value, openedCarry.value));
/**
 * 改分叉时写哪些带过去的值。没动过是 `undefined`，内核里存着的不变；全部去掉是空列表，不能给 null：没有 `carry` 的分叉内核会照字段的
 * 声明再补上。窗口只列“谁”这个人的几样，别的条目的（Agent 写的）原样带回去。
 */
const carryToSave = (line: WorldLineSummary): UpdateForkCommand["carry"] => {
    if (!rollback.value) return line.type === "rollback" ? [] : undefined;
    if (!touched("who") && !carryTouched.value) return undefined;
    const others = (line.carry ?? []).filter((address) => address.entry !== line.who && address.entry !== who.value);
    if (who.value === null) return others;
    // 换了人、又没挑过：交给内核照声明补；有别的条目的要一起写时只能逐条写
    if (carried.value === null && others.length === 0) return null;
    return [...others, ...[...carry.value].map((path) => ({entry: who.value!, path}))];
};

/* ---------- 倒回到哪儿 ---------- */
const landing = computed(() => {
    const now = desk.frame.value;
    const rows = now?.read.lines[parent.value]?.rows;
    if (now === null || now === undefined || rows === undefined || !rollback.value || form.value.trigger === "" || back.value === null || back.value === "wrong") {
        return null;
    }
    const boundOf = (id: string) => placedBound(rows.find((row) => row.change === id)?.start);
    const at = landingOf(now.compiled, now.snapshot.fuzzy, boundOf(form.value.trigger), back.value);
    if (at === null) return {text: t("time.fork.landingUnknown"), late: false, afterCut: false, unknown: true};
    const cut = boundOf(form.value.cut);
    const late = cut !== null && cut.lo > at.hi;
    const afterCut = cut !== null && at.lo > cut.hi;
    const time = now.words.range(at.lo, at.hi, desk.naming.value);
    return {
        text: late ? t("time.fork.landingLate", {time, beat: now.words.beatName(form.value.cut, 14)}) : t("time.fork.landing", {time}),
        late,
        afterCut,
        unknown: false,
    };
});

/* ---------- 父线上还没讲的 ---------- */
const command = computed<Omit<CreateForkCommand, "copyBeatIds"> | null>(() => {
    const now = form.value;
    if (target.value?.kind !== "create" || now.cut === "" || back.value === "wrong" || (rollback.value && now.trigger === "")) return null;
    const name = now.name.trim() === "" ? t(`time.fork.type.${now.type}`) : now.name.trim();
    return {
        text: t("time.fork.text", {type: t(`time.fork.type.${now.type}`), name}),
        name,
        parent: parent.value,
        cut: now.cut,
        type: now.type,
        ...(rollback.value ? {trigger: now.trigger} : {}),
        ...(who.value === null ? {} : {who: who.value}),
        ...(back.value === null ? {} : {back: back.value as NonNullable<CreateForkCommand["back"]>}),
        ...(who.value === null || carried.value === null ? {} : {carry: [...carried.value].map((path) => ({entry: who.value!, path}))}),
    };
});
const untold = shallowRef<readonly string[]>([]);
const refused = ref(false);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(timer));

watch(
    [
        () => (command.value === null ? "" : JSON.stringify([command.value.cut, command.value.type, command.value.trigger, command.value.back, command.value.who])),
        () => desk.snapshot.value?.version,
    ],
    ([key]) => {
        clearTimeout(timer);
        const mine = ++asked;
        if (key === "") {
            untold.value = [];
            refused.value = false;
            return;
        }
        timer = setTimeout(async () => {
            const currentCommand = command.value;
            if (currentCommand === null) return;
            const result = await desk.untoldFor(currentCommand);
            if (mine !== asked) return;
            untold.value = result.ok ? result.untold : [];
            refused.value = !result.ok;
            copied.value = new Set([...copied.value].filter((id) => untold.value.includes(id)));
        }, 200);
    },
    {immediate: true},
);

const allUntoldSelected = computed(() => untold.value.length > 0 && untold.value.every((id) => copied.value.has(id)));
function toggleAllUntold(): void {
    if (saving.value) return;
    copied.value = allUntoldSelected.value ? new Set() : new Set(untold.value);
}

/** 从对账里来的只为改倒回多久：焦点直接落在那一格（输出 10）；其余打开场景聚焦右栏名字输入框。 */
const initialFocus = computed(() =>
    target.value?.kind === "edit" && target.value.focus === "back"
        ? `[data-tl-fork-back] ${opened.value.word === NONE ? "input" : "button"}`
        : "[data-tl-fork-name] input, input[data-tl-fork-name]",
);

/* ---------- 校验与保存 ---------- */
const missing = computed(() => {
    const now = form.value;
    if (now.name.trim() === "") return "name";
    if (now.cut === "") return "cut";
    if (rollback.value && now.trigger === "") return "trigger";
    if (back.value === "wrong") return "back";
    return editing.value !== null && now.end !== "continue" && now.endAt === "" ? "endAt" : null;
});
const status = computed(() =>
    error.value !== "" ? error.value : tried.value && missing.value !== null ? t(`time.fork.missing.${missing.value}`) : "",
);
const dirty = computed(
    () =>
        target.value !== null
        && (JSON.stringify(form.value) !== JSON.stringify(opened.value)
            || carryTouched.value
            || !sameSet(copied.value, openedCopied.value)),
);
const shown = useHubWindow({
    tab: "timeline",
    open: () => target.value !== null,
    dirty: () => dirty.value || saving.value,
    close: () => (desk.fork.value = null),
});

async function onCancel(): Promise<void> {
    if (saving.value) return;
    const ok = await windowRef.value?.confirmDiscard();
    if (ok !== false) desk.fork.value = null;
}

async function save(): Promise<void> {
    tried.value = true;
    error.value = "";
    if (missing.value !== null || saving.value || desk.blocked.value !== null) return;
    saving.value = true;
    const line = editing.value;
    const now = form.value;
    const outcome =
        line === null
            ? await desk.createFork({...command.value!, copyBeatIds: [...copied.value]})
            : await desk.updateFork(line.parent, {
                fork: line.fork,
                name: now.name.trim(),
                type: now.type,
                // 别的种类也可以有“谁”，这里不列出来就不动它；只有从回溯换走时，和触发处、带过去的值一起去掉
                who: rollback.value ? (touched("who") ? who.value : undefined) : line.type === "rollback" ? null : undefined,
                trigger: rollback.value ? now.trigger : null,
                back: rollback.value && line.type === "rollback" && !touched("word", "min", "max", "unit") ? undefined : (back.value as never),
                carry: carryToSave(line),
                end: now.end,
                endAt: now.end === "continue" ? null : now.endAt,
            });
    saving.value = false;
    if (outcome.ok) desk.fork.value = null;
    else error.value = outcome.reason;
}

/* ---------- 左栏：叙事轨迹 SVG 与自然语言结构摘要（100% 由真实字段派生） ---------- */
const parentLineLabel = computed(() => desk.lineName(parent.value));
const activeTypeLabel = computed(() => t(`time.fork.type.${form.value.type}`));
const activeLineTypeLabel = computed(() => t(`time.fork.typeLine.${form.value.type}`));
const namePlaceholder = computed(() => t(`time.fork.namePlaceholder.${form.value.type}`));
const cutDateTag = computed(() => (form.value.cut === "" ? "" : beatShortDateOn(parent.value, form.value.cut)));

const backGapText = computed(() => {
    if (!rollback.value || back.value === null || back.value === "wrong") return "";
    return desk.frame.value?.words.gap(back.value) ?? "";
});

const topoBadge = computed<{readonly tone: "accent" | "warning" | "danger"; readonly label: string}>(() => {
    if (refused.value && editing.value === null) {
        return {tone: "danger", label: t("time.fork.topoBadgeConflict")};
    }
    const forkType = form.value.type;
    if (forkType === "rollback") {
        if (landing.value?.late) return {tone: "warning", label: t("time.fork.topoBadgeEarly")};
        if (backGapText.value !== "") return {tone: "accent", label: t("time.fork.topoBadgeBack", {gap: backGapText.value})};
        return {tone: "accent", label: activeTypeLabel.value};
    }
    if (editing.value !== null) {
        return {tone: "accent", label: t(`time.fork.end.${form.value.end}`)};
    }
    if (copied.value.size > 0) {
        return {tone: "accent", label: t("time.fork.topoBadgeCopied", {count: copied.value.size})};
    }
    return {tone: "accent", label: activeTypeLabel.value};
});

const colophonState = computed<{readonly tone: "success" | "warning" | "danger"; readonly label: string}>(() => {
    if (refused.value && editing.value === null) {
        return {tone: "danger", label: t("time.fork.stateConflict")};
    }
    if (landing.value?.late) {
        return {tone: "warning", label: t("time.fork.stateEarly")};
    }
    if (missing.value !== null) {
        return {tone: "warning", label: t("time.fork.stateIncomplete")};
    }
    return {
        tone: "success",
        label: editing.value === null ? t("time.fork.stateReadyCreate") : t("time.fork.stateReadyEdit"),
    };
});

const displayForkName = computed(() => {
    const trimmed = form.value.name.trim();
    return trimmed !== "" ? trimmed : t("time.fork.unnamed", {type: activeTypeLabel.value});
});

const summarySentence = computed(() => {
    const cutText =
        form.value.cut !== ""
            ? t("time.quoted", {text: clip(texts.value.get(form.value.cut) ?? form.value.cut, 10)})
            : t("time.fork.summary.unsetCut");

    const forkType = form.value.type;
    if (forkType === "rollback") {
        const triggerText =
            form.value.trigger !== ""
                ? t("time.quoted", {text: clip(texts.value.get(form.value.trigger) ?? form.value.trigger, 9)})
                : t("time.fork.summary.unsetTrigger");
        const backClause =
            back.value === "wrong"
                ? t("time.fork.summary.backWrong")
                : backGapText.value !== ""
                  ? t("time.fork.summary.backBy", {gap: backGapText.value})
                  : t("time.fork.summary.backUnset");
        const whoClause =
            whoName.value === null
                ? t("time.fork.summary.nobody")
                : carry.value.size > 0
                  ? t("time.fork.summary.whoCarry", {who: whoName.value, count: carry.value.size})
                  : t("time.fork.summary.whoOnly", {who: whoName.value});
        return t("time.fork.summary.rollback", {
            cut: cutText,
            trigger: triggerText,
            back: backClause,
            who: whoClause,
        });
    }

    let tail = "";
    if (editing.value !== null) {
        if (form.value.end === "continue") {
            tail = t("time.fork.summary.endContinue");
        } else {
            const endAtText =
                form.value.endAt !== ""
                    ? t("time.quoted", {text: clip(texts.value.get(form.value.endAt) ?? form.value.endAt, 10)})
                    : t("time.fork.summary.unsetEndAt");
            tail =
                form.value.end === "return"
                    ? t("time.fork.summary.endReturn", {at: endAtText})
                    : t("time.fork.summary.endStop", {at: endAtText});
        }
    } else if (copied.value.size > 0) {
        tail = t("time.fork.summary.withCopied", {count: copied.value.size});
    } else {
        tail = t(`time.fork.summary.tail.${forkType}`);
    }

    return t("time.fork.summary.nonRollback", {
        cut: cutText,
        lineType: t(`time.fork.typeLineInSentence.${forkType}`),
        tail,
    });
});

/** SVG 轨迹几何：固定 220×118 坐标系，确保任何拍数、语言和早着陆下节点与文字零碰撞。 */
const topoGeometry = computed(() => {
    const order = parentOrder.value;
    const total = order.length;
    const rawX = (idx: number): number => {
        if (total <= 1 || idx < 0) return 68;
        return Math.round(28 + (idx / (total - 1)) * 156);
    };

    const cutIdx = form.value.cut === "" ? -1 : order.indexOf(form.value.cut);
    const trigIdx = form.value.trigger === "" ? -1 : order.indexOf(form.value.trigger);
    const hasCut = cutIdx >= 0;
    const hasTrigger = rollback.value && trigIdx >= 0;
    const isLate = Boolean(rollback.value && landing.value?.late);

    const baseCutX = hasCut ? Math.min(144, Math.max(30, rawX(cutIdx))) : 66;
    const cutX = isLate ? Math.max(64, baseCutX) : baseCutX;
    const trigX = rollback.value
        ? hasTrigger
            ? Math.max(cutX + 48, Math.min(192, rawX(trigIdx)))
            : Math.min(188, Math.max(cutX + 54, 150))
        : cutX;

    let landX = cutX;
    if (rollback.value && landing.value !== null) {
        if (landing.value.late) landX = Math.max(24, cutX - 32);
        else if (landing.value.afterCut) landX = Math.min(trigX - 24, cutX + 18);
    }

    const isEdit = editing.value !== null;
    const endKind = isEdit ? form.value.end : "continue";
    const childEndX = endKind === "return" ? 168 : endKind === "stop" ? 186 : 200;
    const mergeX = 198;

    const stations = [26, 66, 106, 146, 186].filter((x) => {
        if (Math.abs(x - cutX) < 15) return false;
        if (rollback.value && (Math.abs(x - trigX) < 15 || Math.abs(x - landX) < 15)) return false;
        if (isEdit && endKind === "return" && Math.abs(x - mergeX) < 14) return false;
        return true;
    });

    const ticks: {readonly x: number; readonly label: string}[] = [];
    const cutDate = hasCut ? beatShortDateOn(parent.value, form.value.cut) : "";
    const clampedCutTickX = Math.min(184, Math.max(36, cutX));
    if (cutDate !== "") {
        ticks.push({x: clampedCutTickX, label: clip(cutDate, 9)});
    }
    if (rollback.value && hasTrigger) {
        const trigDate = beatShortDateOn(parent.value, form.value.trigger);
        const clampedTrigTickX = Math.min(188, Math.max(38, trigX));
        if (trigDate !== "" && (ticks.length === 0 || Math.abs(clampedTrigTickX - clampedCutTickX) >= 48)) {
            ticks.push({x: clampedTrigTickX, label: clip(trigDate, 9)});
        }
    }

    const childStart = rollback.value ? landX : cutX;
    const ideaDots: number[] = [];
    if (!isEdit) {
        const count = Math.min(copied.value.size, 3);
        const startDot = Math.max(childStart + 36, 94);
        for (let i = 0; i < count; i += 1) {
            const dx = startDot + i * 24;
            if (dx <= childEndX - 14) ideaDots.push(dx);
        }
    }

    const editDots: number[] = [];
    if (isEdit && endOptions.value.length > 0) {
        const count = Math.min(endOptions.value.length, 2);
        const startDot = Math.max(childStart + 34, 92);
        for (let i = 0; i < count; i += 1) {
            const dx = startDot + i * 28;
            if (dx <= childEndX - 12) editDots.push(dx);
        }
    }

    const activeStroke =
        refused.value && !isEdit
            ? "var(--status-danger)"
            : isLate
              ? "var(--status-warning)"
              : "var(--accent-main)";

    const carryChipText =
        rollback.value && whoName.value !== null
            ? t("time.fork.topoCarryChip", {who: clip(whoName.value, 6), count: carry.value.size})
            : "";
    const carryChipWidth = carryChipText === "" ? 0 : Math.min(126, Math.max(76, carryChipText.length * 7.2 + 18));

    return {
        yMain: 46,
        yChild: 86,
        cutX,
        trigX,
        landX,
        hasCut,
        hasTrigger,
        isLate,
        isEdit,
        endKind,
        childEndX,
        mergeX,
        stations,
        ticks,
        ideaDots,
        editDots,
        activeStroke,
        carryChipText,
        carryChipWidth,
        carryChipX: Math.round(110 - carryChipWidth / 2),
        childTagX: endKind === "continue" ? Math.min(128, cutX + 28) : Math.min(96, cutX + 22),
        childTagText: clip(form.value.name.trim() || activeTypeLabel.value, endKind === "continue" ? 11 : 8),
    };
});

/* ---------- 右栏非回溯说明与编辑态现状 ---------- */
const nonRollbackRules = computed(() => {
    const kind = form.value.type;
    if (kind === "rollback") return [];
    const prefix = kind === "branch" ? "branch" : kind === "dream" ? "dream" : "if";
    return [
        {key: t(`time.fork.rules.${prefix}PastKey`), val: t(`time.fork.rules.${prefix}PastVal`)},
        {key: t(`time.fork.rules.${prefix}FlowKey`), val: t(`time.fork.rules.${prefix}FlowVal`)},
    ];
});

const inheritedBeats = computed(() => {
    if (form.value.cut === "") return [];
    const idx = parentOrder.value.indexOf(form.value.cut);
    if (idx < 0) return [];
    const slice = parentOrder.value.slice(0, idx + 1);
    return {
        total: slice.length,
        preview: slice.slice(-3).map((id) => ({
            id,
            title: clip(texts.value.get(id) ?? id, 12),
            date: beatShortDateOn(parent.value, id),
        })),
    };
});

const editingChaptersText = computed(() => {
    const line = editing.value;
    if (line === null) return "";
    const chapters = desk.chaptersOfLine(line.id);
    if (chapters.length === 0) return t("time.rail.noChapter");
    if (chapters.length === 1) return t("time.rail.chapter", {index: chapters[0]!.index});
    return t("time.rail.chapters", {
        count: chapters.length,
        first: chapters[0]!.index,
        last: chapters.at(-1)!.index,
    });
});
</script>

<template>
    <FloatingWindow
        ref="windowRef"
        :open="shown"
        size="lg"
        :title="editing === null ? t('time.fork.create') : t('time.fork.edit')"
        :show-header="false"
        :show-footer="false"
        :width="WINDOW_WIDTH"
        :height="WINDOW_HEIGHT"
        :max-height="WINDOW_MAX_HEIGHT"
        :busy="saving"
        :dirty="dirty"
        :initial-focus="initialFocus"
        flush
        body-class="tlf-window-body"
        @update:open="(open: boolean) => { if (!open) desk.fork.value = null; }"
    >
        <form v-if="target !== null" class="tlf-shell" data-tl-fork @submit.prevent="save">
            <!-- 左栏：叙事结构预览区（标题 + 2×2 无底槽类型纸卡 + 实时 SVG 轨迹图 + 底部自然语言摘要铭牌） -->
            <aside class="tlf-stage" data-dialog-drag>
                <div class="tlf-stage-head">
                    <h2 class="tlf-heading">{{ editing === null ? t("time.fork.create") : t("time.fork.edit") }}</h2>
                    <span class="tlf-parent-tag" :title="parentLineLabel">{{ t("time.fork.fromLine", {line: parentLineLabel}) }}</span>
                </div>

                <div
                    ref="typeGridRef"
                    class="tlf-type-grid"
                    role="radiogroup"
                    :aria-label="t('time.fork.kind')"
                    :aria-labelledby="typeGroupLabelId"
                    @keydown="onTypeGridKeydown"
                >
                    <span :id="typeGroupLabelId" class="sr-only">{{ t("time.fork.kind") }}</span>
                    <button
                        v-for="tile in typeTiles"
                        :key="tile.value"
                        type="button"
                        role="radio"
                        class="tlf-type-tile nb-ui-focus-ring-offset"
                        :class="form.type === tile.value ? 'nb-ui-plate-lift' : 'nb-ui-choice-idle'"
                        :aria-checked="form.type === tile.value"
                        :tabindex="form.type === tile.value ? 0 : -1"
                        :disabled="saving"
                        :data-testid="tile.testId"
                        :data-fork-type="tile.value"
                        @click="selectType(tile.value)"
                    >
                        <span class="tlf-type-top">
                            <span :class="[tile.iconClass, 'tlf-type-icon']" aria-hidden="true"></span>
                            <span class="tlf-type-name nb-ui-bold-stable" :data-label="tile.label">
                                <span>{{ tile.label }}</span>
                            </span>
                        </span>
                        <span class="tlf-type-sub">{{ tile.sub }}</span>
                    </button>
                </div>

                <!-- 中部：随表单实时联动的 SVG 叙事轨迹图 -->
                <div class="tlf-topo-card">
                    <div class="tlf-topo-head">
                        <span class="tlf-topo-kicker">{{ t("time.fork.topoTitle") }}</span>
                        <span class="tlf-topo-badge tlf-tabular" :data-tone="topoBadge.tone">{{ topoBadge.label }}</span>
                    </div>

                    <div class="tlf-topo-canvas">
                        <svg class="tlf-topo-svg" viewBox="0 0 220 118" aria-hidden="true">
                            <!-- 垂直轻刻度与真实历法短日期 -->
                            <g v-for="tick in topoGeometry.ticks" :key="tick.x">
                                <line
                                    :x1="tick.x"
                                    y1="15"
                                    :x2="tick.x"
                                    y2="98"
                                    stroke="var(--divider)"
                                    stroke-width="0.8"
                                    stroke-dasharray="2 3"
                                />
                                <text :x="tick.x" y="10" text-anchor="middle" font-size="8.5" fill="var(--text-muted)">
                                    {{ tick.label }}
                                </text>
                            </g>

                            <!-- 母线脊线（IF 切出后母线虚化，回溯被抹掉段虚化） -->
                            <template v-if="form.type === 'if'">
                                <line
                                    x1="14"
                                    :y1="topoGeometry.yMain"
                                    :x2="topoGeometry.cutX"
                                    :y2="topoGeometry.yMain"
                                    stroke="var(--text-secondary)"
                                    stroke-width="1.6"
                                    stroke-linecap="round"
                                />
                                <line
                                    :x1="topoGeometry.cutX"
                                    :y1="topoGeometry.yMain"
                                    x2="206"
                                    :y2="topoGeometry.yMain"
                                    stroke="var(--border-strong)"
                                    stroke-width="1.3"
                                    stroke-dasharray="3 2.5"
                                />
                                <text x="205" :y="topoGeometry.yMain - 8" text-anchor="end" font-size="8.5" fill="var(--text-muted)">
                                    {{ t("time.fork.topoOrigLine") }}
                                </text>
                            </template>
                            <template v-else-if="rollback">
                                <line
                                    x1="14"
                                    :y1="topoGeometry.yMain"
                                    :x2="topoGeometry.cutX"
                                    :y2="topoGeometry.yMain"
                                    stroke="var(--text-secondary)"
                                    stroke-width="1.6"
                                    stroke-linecap="round"
                                />
                                <line
                                    :x1="topoGeometry.cutX"
                                    :y1="topoGeometry.yMain"
                                    :x2="topoGeometry.trigX"
                                    :y2="topoGeometry.yMain"
                                    stroke="var(--border-strong)"
                                    stroke-width="1.35"
                                    stroke-dasharray="3 2.5"
                                />
                                <line
                                    :x1="topoGeometry.trigX"
                                    :y1="topoGeometry.yMain"
                                    x2="206"
                                    :y2="topoGeometry.yMain"
                                    stroke="var(--text-secondary)"
                                    stroke-width="1.5"
                                    stroke-linecap="round"
                                    opacity="0.72"
                                />
                            </template>
                            <line
                                v-else
                                x1="14"
                                :y1="topoGeometry.yMain"
                                x2="206"
                                :y2="topoGeometry.yMain"
                                stroke="var(--text-secondary)"
                                stroke-width="1.5"
                                stroke-linecap="round"
                                opacity="0.75"
                            />

                            <!-- 母线背景节拍圆点 -->
                            <circle
                                v-for="sx in topoGeometry.stations"
                                :key="sx"
                                :cx="sx"
                                :cy="topoGeometry.yMain"
                                r="2.7"
                                fill="var(--bg-panel)"
                                stroke="var(--text-muted)"
                                stroke-width="1.2"
                                opacity="0.75"
                            />

                            <!-- 1. 回溯轨迹：倒回弧线 + 着陆垂落 + 子线 -->
                            <template v-if="rollback">
                                <path
                                    :d="`M ${topoGeometry.trigX} ${topoGeometry.yMain - 5} C ${topoGeometry.trigX} 17, ${topoGeometry.landX} 17, ${topoGeometry.landX} ${topoGeometry.yMain - 7}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.65"
                                    :stroke-dasharray="topoGeometry.isLate || !topoGeometry.hasTrigger ? '3.5 2.5' : undefined"
                                />
                                <path
                                    :d="`M ${topoGeometry.landX - 3.5} ${topoGeometry.yMain - 11.5} L ${topoGeometry.landX} ${topoGeometry.yMain - 6} L ${topoGeometry.landX + 3.8} ${topoGeometry.yMain - 11.2}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.55"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                />
                                <path
                                    :d="`M ${topoGeometry.landX} ${topoGeometry.yMain + 5} V ${topoGeometry.yChild - 9} Q ${topoGeometry.landX} ${topoGeometry.yChild} ${topoGeometry.landX + 10} ${topoGeometry.yChild} H ${topoGeometry.childEndX}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.8"
                                    stroke-linecap="round"
                                />
                                <circle
                                    v-if="topoGeometry.isLate"
                                    :cx="topoGeometry.landX"
                                    :cy="topoGeometry.yMain"
                                    r="4.8"
                                    fill="none"
                                    stroke="var(--status-warning)"
                                    stroke-width="1.3"
                                    stroke-dasharray="2 1.5"
                                />
                                <circle
                                    :cx="topoGeometry.cutX"
                                    :cy="topoGeometry.yMain"
                                    r="4"
                                    fill="var(--bg-panel)"
                                    stroke="var(--accent-main)"
                                    stroke-width="1.9"
                                    :stroke-dasharray="topoGeometry.hasCut ? undefined : '2 1.5'"
                                />
                                <circle
                                    :cx="topoGeometry.trigX"
                                    :cy="topoGeometry.yMain"
                                    r="4.2"
                                    :fill="topoGeometry.hasTrigger ? topoGeometry.activeStroke : 'var(--bg-panel)'"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.8"
                                    :stroke-dasharray="topoGeometry.hasTrigger ? undefined : '2 1.5'"
                                />
                                <text
                                    :x="topoGeometry.cutX"
                                    :y="topoGeometry.yMain + 14"
                                    text-anchor="middle"
                                    font-size="8.5"
                                    fill="var(--text-muted)"
                                >
                                    {{ t("time.fork.topoNodeCut") }}
                                </text>
                                <text
                                    :x="topoGeometry.trigX"
                                    :y="topoGeometry.yMain + 14"
                                    text-anchor="middle"
                                    font-size="8.5"
                                    :fill="topoGeometry.activeStroke"
                                    font-weight="500"
                                >
                                    {{ t("time.fork.topoNodeTrigger") }}
                                </text>
                                <g v-if="topoGeometry.carryChipText !== ''">
                                    <rect
                                        :x="topoGeometry.carryChipX"
                                        :y="topoGeometry.yChild + 9"
                                        :width="topoGeometry.carryChipWidth"
                                        height="15"
                                        rx="4"
                                        fill="var(--bg-panel)"
                                        stroke="color-mix(in srgb, var(--accent-main) 38%, var(--border-color))"
                                        stroke-width="0.9"
                                    />
                                    <text
                                        x="110"
                                        :y="topoGeometry.yChild + 19.5"
                                        text-anchor="middle"
                                        font-size="8.5"
                                        fill="var(--accent-text)"
                                    >
                                        {{ topoGeometry.carryChipText }}
                                    </text>
                                </g>
                            </template>

                            <!-- 2. 分支轨迹：平滑并行分流 -->
                            <template v-else-if="form.type === 'branch'">
                                <path
                                    :d="`M ${topoGeometry.cutX} ${topoGeometry.yMain} C ${topoGeometry.cutX + 16} ${topoGeometry.yMain}, ${topoGeometry.cutX + 16} ${topoGeometry.yChild}, ${topoGeometry.cutX + 34} ${topoGeometry.yChild} H ${topoGeometry.childEndX}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.8"
                                    stroke-linecap="round"
                                />
                                <circle
                                    :cx="topoGeometry.cutX"
                                    :cy="topoGeometry.yMain"
                                    r="4.2"
                                    :fill="topoGeometry.hasCut ? topoGeometry.activeStroke : 'var(--bg-panel)'"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.8"
                                />
                                <text
                                    :x="topoGeometry.cutX"
                                    :y="topoGeometry.yMain - 8"
                                    text-anchor="middle"
                                    font-size="8.5"
                                    :fill="topoGeometry.activeStroke"
                                    font-weight="500"
                                >
                                    {{ t("time.fork.topoNodeCut") }}
                                </text>
                            </template>

                            <!-- 3. 梦境轨迹：柔光虚境层 + 点状虚弧 -->
                            <template v-else-if="form.type === 'dream'">
                                <rect
                                    :x="topoGeometry.cutX + 14"
                                    :y="topoGeometry.yChild - 10"
                                    :width="Math.max(40, topoGeometry.childEndX - topoGeometry.cutX - 8)"
                                    height="20"
                                    rx="8"
                                    fill="color-mix(in srgb, var(--accent-main) 9%, transparent)"
                                />
                                <path
                                    :d="`M ${topoGeometry.cutX} ${topoGeometry.yMain} C ${topoGeometry.cutX + 12} ${topoGeometry.yMain + 10}, ${topoGeometry.cutX + 14} ${topoGeometry.yChild}, ${topoGeometry.cutX + 30} ${topoGeometry.yChild} H ${topoGeometry.childEndX}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.65"
                                    stroke-dasharray="2.5 3"
                                    stroke-linecap="round"
                                />
                                <circle
                                    :cx="topoGeometry.cutX"
                                    :cy="topoGeometry.yMain"
                                    r="4.2"
                                    fill="var(--bg-panel)"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.9"
                                />
                                <text
                                    :x="topoGeometry.cutX"
                                    :y="topoGeometry.yMain - 8"
                                    text-anchor="middle"
                                    font-size="8.5"
                                    :fill="topoGeometry.activeStroke"
                                    font-weight="500"
                                >
                                    {{ t("time.fork.topoNodeCut") }}
                                </text>
                            </template>

                            <!-- 4. IF 轨迹：菱形抉择分歧节点 + 假想长虚线 -->
                            <template v-else>
                                <path
                                    :d="`M ${topoGeometry.cutX} ${topoGeometry.yMain} L ${topoGeometry.cutX + 26} ${topoGeometry.yChild} H ${topoGeometry.childEndX}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.8"
                                    stroke-dasharray="6 3"
                                    stroke-linecap="round"
                                />
                                <polygon
                                    :points="`${topoGeometry.cutX},${topoGeometry.yMain - 5.2} ${topoGeometry.cutX + 5.2},${topoGeometry.yMain} ${topoGeometry.cutX},${topoGeometry.yMain + 5.2} ${topoGeometry.cutX - 5.2},${topoGeometry.yMain}`"
                                    :fill="topoGeometry.hasCut ? topoGeometry.activeStroke : 'var(--bg-panel)'"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.5"
                                />
                                <text
                                    :x="topoGeometry.cutX"
                                    :y="topoGeometry.yMain - 9"
                                    text-anchor="middle"
                                    font-size="8.5"
                                    :fill="topoGeometry.activeStroke"
                                    font-weight="500"
                                >
                                    {{ t("time.fork.topoNodeCut") }}
                                </text>
                            </template>

                            <!-- 子线抄入设想节点（新建态）或已有节点（编辑态） -->
                            <circle
                                v-for="dx in topoGeometry.ideaDots"
                                :key="`idea-${dx}`"
                                :cx="dx"
                                :cy="topoGeometry.yChild"
                                r="3.4"
                                fill="var(--bg-panel)"
                                :stroke="topoGeometry.activeStroke"
                                stroke-width="1.45"
                                stroke-dasharray="2 1.2"
                            />
                            <circle
                                v-for="dx in topoGeometry.editDots"
                                :key="`edit-${dx}`"
                                :cx="dx"
                                :cy="topoGeometry.yChild"
                                r="3.1"
                                :fill="topoGeometry.activeStroke"
                            />

                            <!-- 子线尾端形态：继续并行 / 并回母线 / 到此为止 -->
                            <template v-if="topoGeometry.endKind === 'return'">
                                <path
                                    :d="`M ${topoGeometry.childEndX} ${topoGeometry.yChild} C ${topoGeometry.childEndX + 14} ${topoGeometry.yChild}, ${topoGeometry.mergeX - 10} ${topoGeometry.yMain}, ${topoGeometry.mergeX} ${topoGeometry.yMain}`"
                                    fill="none"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="1.7"
                                    stroke-linecap="round"
                                />
                                <circle
                                    :cx="topoGeometry.mergeX"
                                    :cy="topoGeometry.yMain"
                                    r="3.8"
                                    :fill="topoGeometry.activeStroke"
                                />
                                <text
                                    :x="topoGeometry.mergeX"
                                    :y="topoGeometry.yChild + 19"
                                    text-anchor="end"
                                    font-size="8.5"
                                    :fill="topoGeometry.activeStroke"
                                >
                                    {{ t("time.fork.topoNodeMerge") }}
                                </text>
                            </template>
                            <template v-else-if="topoGeometry.endKind === 'stop'">
                                <line
                                    :x1="topoGeometry.childEndX"
                                    :y1="topoGeometry.yChild - 6"
                                    :x2="topoGeometry.childEndX"
                                    :y2="topoGeometry.yChild + 6"
                                    :stroke="topoGeometry.activeStroke"
                                    stroke-width="2.1"
                                    stroke-linecap="round"
                                />
                                <text
                                    :x="topoGeometry.childEndX + 2"
                                    :y="topoGeometry.yChild + 19"
                                    text-anchor="end"
                                    font-size="8.5"
                                    :fill="topoGeometry.activeStroke"
                                >
                                    {{ t("time.fork.topoNodeStop") }}
                                </text>
                            </template>
                            <path
                                v-else
                                :d="`M ${topoGeometry.childEndX - 4.5} ${topoGeometry.yChild - 3.6} L ${topoGeometry.childEndX + 1} ${topoGeometry.yChild} L ${topoGeometry.childEndX - 4.5} ${topoGeometry.yChild + 3.6}`"
                                fill="none"
                                :stroke="topoGeometry.activeStroke"
                                stroke-width="1.55"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            />

                            <!-- 非回溯时的子线名称微注记 -->
                            <text
                                v-if="!rollback"
                                :x="topoGeometry.childTagX"
                                :y="topoGeometry.yChild + 19"
                                font-size="8.5"
                                fill="var(--accent-text)"
                            >
                                {{ topoGeometry.childTagText }}
                            </text>
                        </svg>
                    </div>

                    <p class="tlf-topo-caption">{{ t(`time.fork.topoCaption.${form.type}`) }}</p>
                </div>

                <!-- 底部：自然语言结构摘要铭牌（桌面完整铭牌，窄屏折叠为紧凑两行条） -->
                <div class="tlf-summary-card" data-tl-fork-summary>
                    <div class="tlf-summary-top">
                        <span class="tlf-summary-name" :class="{'is-placeholder': form.name.trim() === ''}" :title="displayForkName">
                            {{ displayForkName }}
                        </span>
                        <span class="tlf-summary-status">
                            <span class="tlf-summary-dot" :data-tone="colophonState.tone" aria-hidden="true"></span>
                            <span>{{ colophonState.label }}</span>
                        </span>
                    </div>
                    <p class="tlf-summary-sentence tlf-tabular" :title="summarySentence">{{ summarySentence }}</p>
                </div>
            </aside>

            <!-- 中轴竖向分隔线：上下各内缩 22px，不与右栏底栏相交成“工”字 -->
            <div class="tlf-divider-v" aria-hidden="true"></div>

            <!-- 右栏：内部单层滚动表单 + 右栏专属固定动作条 -->
            <section class="tlf-controls">
                <div class="tlf-scroll nb-ui-scrollbar-thin">
                    <!-- 1. 核心身份与起点行（四态同位置，切换 0px 位移） -->
                    <div class="tlf-grid-identity">
                        <Field
                            size="sm"
                            :label="t('time.fork.name')"
                            :error="tried && missing === 'name' ? t('time.fork.missing.name') : ''"
                            required
                        >
                            <Input
                                v-model="form.name"
                                :placeholder="namePlaceholder"
                                :disabled="saving"
                                data-tl-fork-name
                            />
                        </Field>

                        <Field
                            size="sm"
                            :label="t('time.fork.cut')"
                            :error="tried && missing === 'cut' ? t('time.fork.missing.cut') : ''"
                            :required="editing === null"
                        >
                            <SearchSelect
                                v-if="editing === null"
                                v-model="form.cut"
                                :options="cutOptions"
                                :placeholder="t('time.form.of')"
                                :empty-text="t('time.form.noBeat')"
                                :disabled="saving"
                                data-tl-fork-cut
                            />
                            <div v-else class="tlf-locked-beat" :title="texts.get(form.cut) ?? form.cut">
                                <span class="i-lucide-lock tlf-locked-icon" aria-hidden="true"></span>
                                <span class="tlf-locked-text">{{ texts.get(form.cut) ?? form.cut }}</span>
                                <span class="tlf-locked-tag tlf-tabular">
                                    {{ cutDateTag !== "" ? cutDateTag : t("time.fork.lockedTag") }}
                                </span>
                            </div>
                        </Field>
                    </div>

                    <!-- 2A. 回溯专属紧凑区：触发拍 + 谁记得 同排，单行倒回多久 + 着陆提示，携带状态芯片格 -->
                    <template v-if="rollback">
                        <div class="tlf-grid-rollback">
                            <Field
                                size="sm"
                                :label="t('time.fork.trigger')"
                                :error="tried && missing === 'trigger' ? t('time.fork.missing.trigger') : ''"
                                required
                            >
                                <SearchSelect
                                    v-model="form.trigger"
                                    :options="triggerOptions"
                                    :placeholder="t('time.form.of')"
                                    :empty-text="t('time.form.noBeat')"
                                    :disabled="saving"
                                    data-tl-fork-trigger
                                />
                            </Field>

                            <Field size="sm" :label="t('time.fork.who')">
                                <SearchSelect
                                    :model-value="form.who === '' ? NONE : form.who"
                                    :options="people"
                                    :empty-text="t('time.ages.none')"
                                    :disabled="saving"
                                    data-tl-fork-who
                                    @update:model-value="(value) => chooseWho(value as string)"
                                />
                            </Field>
                        </div>

                        <div class="tlf-back-block">
                            <Field
                                size="sm"
                                group
                                :label="t('time.fork.back')"
                                :error="tried && missing === 'back' ? t('time.fork.missing.back') : ''"
                            >
                                <div class="tlf-back" :class="{'is-word-only': form.word !== NONE}" data-tl-fork-back>
                                    <div class="tlf-back-word-slot">
                                        <Select
                                            v-model="form.word"
                                            :options="wordOptions"
                                            :disabled="saving"
                                            :aria-label="t('time.form.word')"
                                        />
                                    </div>
                                    <template v-if="form.word === NONE">
                                        <NumberInput
                                            v-model="form.min"
                                            min="0"
                                            :disabled="saving"
                                            :aria-label="t('time.form.min')"
                                            class="tlf-back-num"
                                        />
                                        <span class="tlf-back-dash" aria-hidden="true">–</span>
                                        <NumberInput
                                            v-model="form.max"
                                            min="0"
                                            :placeholder="form.min"
                                            :disabled="saving"
                                            :aria-label="t('time.form.max')"
                                            class="tlf-back-num"
                                        />
                                        <div class="tlf-back-unit-slot">
                                            <Select
                                                :model-value="form.unit"
                                                :options="unitOptions"
                                                :disabled="saving"
                                                :aria-label="t('time.form.unit')"
                                                @update:model-value="(value) => (form.unit = value as GapUnit)"
                                            />
                                        </div>
                                    </template>
                                </div>
                            </Field>

                            <p
                                v-if="landing !== null"
                                class="tlf-landing tlf-tabular"
                                :class="{'is-late': landing.late}"
                                role="status"
                                data-tl-fork-landing
                            >
                                <span
                                    :class="[landing.late ? 'i-lucide-triangle-alert' : 'i-lucide-clock-3', 'tlf-landing-icon']"
                                    aria-hidden="true"
                                ></span>
                                <span>{{ landing.text }}</span>
                            </p>
                            <p v-else class="tlf-landing is-pending">
                                <span class="i-lucide-clock-3 tlf-landing-icon" aria-hidden="true"></span>
                                <span>{{ t("time.fork.landingPending") }}</span>
                            </p>
                        </div>

                        <fieldset v-if="who !== null && fields.length > 0" class="tlf-set" data-tl-fork-carry>
                            <div class="tlf-set-head">
                                <legend class="tlf-legend">{{ t("time.fork.carry") }}</legend>
                                <span class="tlf-meta tlf-tabular">
                                    {{ t("time.fork.carryCount", {selected: carry.size, total: fields.length}) }}
                                </span>
                            </div>
                            <div class="tlf-carry-grid">
                                <Checkbox
                                    v-for="field in fields"
                                    :key="field.path"
                                    size="sm"
                                    :label="field.label"
                                    :model-value="carry.has(field.path)"
                                    :disabled="saving"
                                    class="tlf-carry-tile"
                                    :class="{'is-checked': carry.has(field.path)}"
                                    @update:model-value="(on: boolean) => (carried = toggle(carry, field.path, on))"
                                />
                            </div>
                        </fieldset>
                        <div v-else class="tlf-carry-hint">
                            <span class="i-lucide-user-round tlf-hint-icon" aria-hidden="true"></span>
                            <span>
                                {{ whoName !== null ? t("time.fork.carryNoFields", {who: whoName}) : t("time.fork.carryNone") }}
                            </span>
                        </div>
                    </template>

                    <!-- 3A. 新建态：母线未讲之拍（勾选抄为设想） + 非回溯类型轻说明卡 -->
                    <template v-if="editing === null">
                        <div class="tlf-rule-line" aria-hidden="true"></div>

                        <fieldset v-if="untold.length > 0" class="tlf-set tlf-untold-section" data-tl-fork-untold>
                            <div class="tlf-set-head">
                                <legend class="tlf-legend">{{ t("time.fork.untoldTitle", {count: untold.length}) }}</legend>
                                <div class="tlf-head-actions">
                                    <span class="tlf-meta tlf-tabular">
                                        {{ t("time.fork.untoldSelected", {selected: copied.size, total: untold.length}) }}
                                    </span>
                                    <button
                                        type="button"
                                        class="tlf-text-btn"
                                        :disabled="saving"
                                        @click="toggleAllUntold"
                                    >
                                        {{ allUntoldSelected ? t("time.fork.clearSelection") : t("time.fork.selectAll") }}
                                    </button>
                                </div>
                            </div>
                            <div class="tlf-untold-card nb-ui-scrollbar-thin" :class="{'is-compact': rollback}">
                                <Checkbox
                                    v-for="id in untold"
                                    :key="id"
                                    size="sm"
                                    :model-value="copied.has(id)"
                                    :disabled="saving"
                                    :data-tl-fork-copy="id"
                                    class="tlf-untold-row"
                                    :class="{'is-checked': copied.has(id)}"
                                    @update:model-value="(on: boolean) => (copied = toggle(copied, id, on))"
                                >
                                    <span class="tlf-untold-row-body">
                                        <span class="tlf-untold-title" :title="texts.get(id) ?? id">{{ texts.get(id) ?? id }}</span>
                                        <span v-if="beatShortDateOn(parent, id) !== ''" class="tlf-untold-date tlf-tabular">
                                            {{ beatShortDateOn(parent, id) }}
                                        </span>
                                    </span>
                                </Checkbox>
                            </div>
                        </fieldset>

                        <div v-else-if="!refused && !rollback" class="tlf-untold-empty">
                            <div class="tlf-set-head">
                                <span class="tlf-legend">{{ t("time.fork.untoldTitleEmpty") }}</span>
                            </div>
                            <div class="tlf-empty-box">
                                <span class="i-lucide-sparkles tlf-hint-icon" aria-hidden="true"></span>
                                <span>{{ form.cut === "" ? t("time.fork.untoldEmptyPickCut") : t("time.fork.untoldEmptyNone") }}</span>
                            </div>
                        </div>

                        <p v-if="refused" class="tlf-landing is-danger" role="status">
                            <span class="i-lucide-circle-alert tlf-landing-icon" aria-hidden="true"></span>
                            <span>{{ t("time.fork.refused") }}</span>
                        </p>

                        <!-- 分支 / 梦境 / IF 新建态：直白行为约束与共同前史承接卡（消除空洞感） -->
                        <div v-if="!rollback" class="tlf-semantics-card">
                            <div class="tlf-semantics-head">
                                <span :class="[LINE_ICONS[form.type], 'tlf-semantics-icon']" aria-hidden="true"></span>
                                <span>{{ t("time.fork.ruleCardTitle", {lineType: activeLineTypeLabel}) }}</span>
                            </div>
                            <div class="tlf-semantics-rows">
                                <div v-for="rule in nonRollbackRules" :key="rule.key" class="tlf-semantics-row">
                                    <span class="tlf-semantics-key">{{ rule.key }}</span>
                                    <span class="tlf-semantics-val">{{ rule.val }}</span>
                                </div>
                            </div>
                            <div v-if="!Array.isArray(inheritedBeats) && inheritedBeats.total > 0" class="tlf-inherited">
                                <span class="tlf-inherited-label tlf-tabular">
                                    {{ t("time.fork.inheritedCount", {count: inheritedBeats.total}) }}
                                </span>
                                <div class="tlf-inherited-chips">
                                    <span v-for="item in inheritedBeats.preview" :key="item.id" class="tlf-inherited-chip">
                                        <span class="tlf-inherited-dot" aria-hidden="true"></span>
                                        <span v-if="item.date !== ''" class="tlf-inherited-date tlf-tabular">{{ item.date }}</span>
                                        <span class="tlf-inherited-text">{{ item.title }}</span>
                                    </span>
                                </div>
                            </div>
                        </div>
                    </template>

                    <!-- 3B. 编辑态：分叉去向（无底槽 ChoiceGroup） + 条件收束拍 + 本线现状 -->
                    <template v-else>
                        <div class="tlf-rule-line" aria-hidden="true"></div>

                        <Field size="sm" group :label="t('time.fork.ending')">
                            <ChoiceGroup
                                :model-value="form.end"
                                :options="endingOptions"
                                full-width
                                item-class="px-2.5"
                                :disabled="saving"
                                data-tl-fork-end
                                @update:model-value="(value) => (form.end = value as typeof form.end)"
                            />
                        </Field>

                        <Field
                            v-if="form.end !== 'continue'"
                            size="sm"
                            :label="t('time.fork.endAt')"
                            :error="tried && missing === 'endAt' ? t('time.fork.missing.endAt') : ''"
                            required
                        >
                            <SearchSelect
                                v-model="form.endAt"
                                :options="endOptions"
                                :placeholder="t('time.form.of')"
                                :empty-text="t('time.form.noBeat')"
                                :disabled="saving"
                                data-tl-fork-end-at
                            />
                        </Field>
                        <div v-else class="tlf-carry-hint">
                            <span class="i-lucide-arrow-right tlf-hint-icon" aria-hidden="true"></span>
                            <span>{{ t("time.fork.continueNote") }}</span>
                        </div>

                        <div v-if="!rollback" class="tlf-facts-card">
                            <div class="tlf-semantics-head">
                                <span class="i-lucide-book-open tlf-semantics-icon" aria-hidden="true"></span>
                                <span>{{ t("time.fork.factsTitle") }}</span>
                            </div>
                            <div class="tlf-facts-rows">
                                <div class="tlf-facts-row">
                                    <span class="tlf-facts-key">{{ t("time.fork.factsParent") }}</span>
                                    <span class="tlf-facts-val">{{ parentLineLabel }}</span>
                                </div>
                                <div class="tlf-facts-row">
                                    <span class="tlf-facts-key">{{ t("time.fork.factsBeatsLabel") }}</span>
                                    <span class="tlf-facts-val tlf-tabular">
                                        {{ t("time.fork.factsBeats", {count: endOptions.length}) }}
                                    </span>
                                </div>
                                <div class="tlf-facts-row">
                                    <span class="tlf-facts-key">{{ t("time.fork.factsChaptersLabel") }}</span>
                                    <span class="tlf-facts-val tlf-tabular">{{ editingChaptersText }}</span>
                                </div>
                            </div>
                        </div>
                        <div v-else class="tlf-facts-inline tlf-tabular">
                            <span>{{ editingChaptersText }}</span>
                            <span>·</span>
                            <span>{{ t("time.fork.factsBeats", {count: endOptions.length}) }}</span>
                        </div>
                    </template>
                </div>

                <!-- 右栏专属底栏：状态播报区常驻预挂载，取消与主提交按钮靠右（窄屏等宽双列） -->
                <footer class="tlf-footer">
                    <div class="tlf-status-slot" :data-visible="status !== ''" role="alert">
                        <span v-if="status !== ''" class="i-lucide-circle-alert tlf-status-icon" aria-hidden="true"></span>
                        <span class="tlf-status-text" :title="status || undefined">{{ status }}</span>
                    </div>
                    <div class="tlf-footer-actions">
                        <Button
                            variant="secondary"
                            :disabled="saving"
                            class="tlf-action-btn"
                            @click="onCancel"
                        >
                            {{ t("time.cancel") }}
                        </Button>
                        <Button
                            variant="primary"
                            :loading="saving"
                            :disabled="desk.blocked.value !== null"
                            :title="desk.blocked.value ?? undefined"
                            class="tlf-action-btn"
                            data-tl-fork-save
                            @click="save"
                        >
                            {{ editing === null ? t("time.fork.submit") : t("time.fork.save") }}
                        </Button>
                    </div>
                </footer>
            </section>
        </form>
    </FloatingWindow>
</template>

<style scoped>
.tlf-tabular {
    font-variant-numeric: tabular-nums;
}

.tlf-shell {
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: 262px var(--border-w) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
}

/* 中轴发丝竖线：上下各留 18px 边距，不顶边、不与底栏横线相交 */
.tlf-divider-v {
    width: var(--border-w);
    margin-block: 18px;
    background-color: var(--divider);
    pointer-events: none;
}

/* =========================================================================
 * 左栏 · 叙事结构预览台
 * ========================================================================= */
.tlf-stage {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding: 18px 18px 15px 22px;
    user-select: none;
}

.tlf-stage-head {
    display: flex;
    flex: none;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    min-width: 0;
}

.tlf-heading {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 22px;
    white-space: nowrap;
}

.tlf-parent-tag {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 2×2 无底槽独立纸卡选块 */
.tlf-type-grid {
    display: grid;
    flex: none;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
}

.tlf-type-tile {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    height: 52px;
    padding: 7px 10px;
    border-width: var(--border-w);
    border-style: solid;
    border-radius: var(--radius-button-md);
    text-align: left;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
}

.tlf-type-tile:active:not(:disabled) {
    transform: scale(0.98);
}

.tlf-type-tile:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.tlf-type-top {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
}

.tlf-type-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.tlf-type-tile[aria-checked="true"] .tlf-type-icon {
    color: var(--accent-main);
}

.tlf-type-tile:hover:not(:disabled):not([aria-checked="true"]) .tlf-type-icon {
    color: var(--text-secondary);
}

.tlf-type-name {
    min-width: 0;
    color: var(--text-secondary);
    font-size: calc(var(--text-xs) + 1px);
    font-weight: var(--weight-medium);
    line-height: 18px;
}

.tlf-type-tile:hover:not(:disabled):not([aria-checked="true"]) .tlf-type-name {
    color: var(--text-main);
}

.tlf-type-tile[aria-checked="true"] .tlf-type-name {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}

.tlf-type-tile[aria-checked="true"] .tlf-type-sub {
    color: var(--text-secondary);
}

.tlf-type-sub {
    max-width: 100%;
    padding-left: 20px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 15px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 中部 SVG 叙事轨迹卡 */
.tlf-topo-card {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: space-between;
    min-height: 0;
    padding: 9px 11px 9px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 76%, transparent);
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--bg-subtle) 72%, var(--bg-panel));
}

.tlf-topo-head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-bottom: 6px;
    border-bottom: var(--border-w) solid var(--divider);
}

.tlf-topo-kicker {
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 16px;
}

.tlf-topo-badge {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border-radius: var(--radius-tag);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: calc(var(--text-2xs) - 0.5px);
    font-weight: var(--weight-medium);
    white-space: nowrap;
}

.tlf-topo-badge[data-tone="warning"] {
    background-color: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: var(--status-warning);
}

.tlf-topo-badge[data-tone="danger"] {
    background-color: color-mix(in srgb, var(--status-danger) 13%, transparent);
    color: var(--status-danger);
}

.tlf-topo-canvas {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    min-height: 0;
    padding-block: 4px;
}

.tlf-topo-svg {
    display: block;
    width: 100%;
    height: 118px;
    overflow: visible;
}

.tlf-topo-caption {
    display: -webkit-box;
    flex: none;
    margin: 0;
    padding-top: 6px;
    overflow: hidden;
    border-top: var(--border-w) solid var(--divider);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 16px;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

/* 底部自然语言摘要铭牌 */
.tlf-summary-card {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 4px;
    padding-top: 10px;
    border-top: var(--border-w) solid var(--divider);
}

.tlf-summary-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-width: 0;
}

.tlf-summary-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xs) + 1px);
    font-weight: var(--weight-strong);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tlf-summary-name.is-placeholder {
    color: var(--text-muted);
    font-weight: var(--weight-medium);
}

.tlf-summary-status {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.tlf-summary-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background-color: var(--status-success);
}

.tlf-summary-dot[data-tone="warning"] {
    background-color: var(--status-warning);
}

.tlf-summary-dot[data-tone="danger"] {
    background-color: var(--status-danger);
}

.tlf-summary-sentence {
    display: -webkit-box;
    height: 51px;
    margin: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: calc(var(--text-xs) - 0.5px);
    line-height: 17px;
    user-select: text;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
}

/* =========================================================================
 * 右栏 · 表单区与专属动作条
 * ========================================================================= */
.tlf-controls {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 18px 22px 15px 22px;
}

.tlf-scroll {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    margin-inline: -6px;
    padding: 1px 6px 3px;
    overflow-x: hidden;
    overflow-y: auto;
}

.tlf-grid-identity {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 0.88fr) minmax(0, 1.12fr);
    gap: 10px;
}

.tlf-grid-rollback {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr);
    gap: 10px;
}

.tlf-locked-beat {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    height: var(--control-h-md);
    padding: 0 11px;
    border: var(--border-w) dashed color-mix(in srgb, var(--border-color) 90%, transparent);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--text-main) 4%, var(--bg-panel));
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.tlf-locked-icon {
    flex-shrink: 0;
    width: 13.5px;
    height: 13.5px;
    color: var(--text-muted);
}

.tlf-locked-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 1px);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tlf-locked-tag {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

/* 倒回多久单行组合控件 + 着陆提示条 */
.tlf-back-block {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 5px;
}

.tlf-back {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr) auto minmax(0, 1fr) 94px;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.tlf-back-word-slot,
.tlf-back-unit-slot {
    min-width: 0;
}

.tlf-back.is-word-only {
    grid-template-columns: minmax(0, 1fr);
}

.tlf-back-dash {
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
    user-select: none;
}

.tlf-landing {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    min-height: 26px;
    margin: 0;
    padding: 3.5px 9px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 72%, transparent);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--bg-subtle) 65%, var(--bg-panel));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
}

.tlf-landing.is-pending {
    color: var(--text-muted);
}

.tlf-landing.is-late {
    border-color: color-mix(in srgb, var(--status-warning) 32%, var(--border-color));
    background-color: color-mix(in srgb, var(--status-warning) 10%, var(--bg-panel));
    color: var(--status-warning);
}

.tlf-landing.is-danger {
    border-color: color-mix(in srgb, var(--status-danger) 30%, var(--border-color));
    background-color: color-mix(in srgb, var(--status-danger) 9%, var(--bg-panel));
    color: var(--status-danger);
}

.tlf-landing-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
    color: var(--accent-main);
}

.tlf-landing.is-pending .tlf-landing-icon {
    color: var(--text-muted);
}

.tlf-landing.is-late .tlf-landing-icon {
    color: var(--status-warning);
}

.tlf-landing.is-danger .tlf-landing-icon {
    color: var(--status-danger);
}

/* 复选框分组与卡片 */
.tlf-set {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
}

.tlf-set-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 18px;
}

.tlf-legend {
    margin: 0;
    padding: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
}

.tlf-meta {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 18px;
}

.tlf-head-actions {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 8px;
}

.tlf-text-btn {
    height: 20px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.tlf-text-btn:hover:not(:disabled) {
    background-color: var(--accent-bg);
}

.tlf-text-btn:focus-visible {
    outline: var(--focus-outline-width) solid var(--focus-outline);
    outline-offset: 1px;
}

.tlf-text-btn:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.tlf-carry-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
}

.tlf-carry-tile {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: 28px;
    padding: 3px 9px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 82%, transparent);
    border-radius: var(--radius-control);
    background-color: var(--bg-sidebar);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}

.tlf-carry-tile:hover {
    border-color: var(--border-strong);
}

.tlf-carry-tile.is-checked {
    border-color: color-mix(in srgb, var(--accent-main) 42%, var(--border-color));
    background-color: var(--bg-input);
}

.tlf-carry-hint {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 30px;
    padding: 5px 10px;
    border: var(--border-w) dashed color-mix(in srgb, var(--border-color) 85%, transparent);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--bg-subtle) 55%, var(--bg-panel));
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.tlf-hint-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.tlf-rule-line {
    flex: none;
    height: var(--border-w);
    margin-block: 1px;
    background-color: var(--divider);
}

/* 母线未讲之拍列表卡片 */
.tlf-untold-card {
    display: flex;
    flex-direction: column;
    max-height: 164px;
    overflow-y: auto;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 86%, transparent);
    border-radius: var(--radius-control);
    background-color: var(--bg-input);
}

.tlf-untold-card.is-compact {
    max-height: 100px;
}

.tlf-untold-row {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 30px;
    padding: 4.5px 10px;
    border-bottom: var(--border-w) solid var(--divider);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.tlf-untold-row:last-child {
    border-bottom: 0;
}

.tlf-untold-row:hover {
    background-color: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.tlf-untold-row.is-checked {
    background-color: color-mix(in srgb, var(--accent-main) 7%, transparent);
}

.tlf-untold-row :deep(> span:last-child) {
    flex: 1 1 auto;
}

.tlf-untold-row-body {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-width: 0;
}

.tlf-untold-title {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: calc(var(--text-xs) + 0.5px);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tlf-untold-date {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.tlf-untold-empty {
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.tlf-empty-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border: var(--border-w) dashed color-mix(in srgb, var(--border-color) 85%, transparent);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--bg-subtle) 55%, var(--bg-panel));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
}

.tlf-empty-box .tlf-hint-icon {
    margin-top: 2px;
}

/* 非回溯类型行为说明与前史承接卡（零左色条） */
.tlf-semantics-card,
.tlf-facts-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 13px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 76%, transparent);
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--bg-subtle) 70%, var(--bg-panel));
}

.tlf-semantics-head {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: 18px;
}

.tlf-semantics-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--accent-main);
}

.tlf-semantics-rows {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.tlf-semantics-row {
    display: grid;
    grid-template-columns: 58px minmax(0, 1fr);
    align-items: baseline;
    gap: 8px;
    font-size: var(--text-xs);
    line-height: 18px;
}

.tlf-semantics-key {
    color: var(--text-muted);
    font-weight: var(--weight-medium);
}

.tlf-semantics-val {
    color: var(--text-secondary);
}

.tlf-inherited {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-top: 8px;
    border-top: var(--border-w) solid var(--divider);
}

.tlf-inherited-label {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.tlf-inherited-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
}

.tlf-inherited-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 2px 8px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 80%, transparent);
    border-radius: var(--radius-tag);
    background-color: var(--bg-panel);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.tlf-inherited-dot {
    flex-shrink: 0;
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-main);
    opacity: 0.7;
}

.tlf-inherited-date {
    flex-shrink: 0;
    color: var(--text-muted);
}

.tlf-inherited-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tlf-facts-rows {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.tlf-facts-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 5px;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    line-height: 18px;
}

.tlf-facts-row:last-child {
    padding-bottom: 0;
    border-bottom: 0;
}

.tlf-facts-key {
    color: var(--text-muted);
}

.tlf-facts-val {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.tlf-facts-inline {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

/* =========================================================================
 * 右栏固定底栏（状态左置预挂载，按钮右对齐）
 * ========================================================================= */
.tlf-footer {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 41px;
    margin-top: 7px;
    padding-top: 9px;
    border-top: var(--border-w) solid var(--divider);
}

.tlf-status-slot {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 20px;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.tlf-status-slot[data-visible="true"] {
    opacity: 1;
}

.tlf-status-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.tlf-status-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
}

.tlf-footer-actions {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
}

/* =========================================================================
 * 窄屏与 390×844 自适应单栏（保持定高外框 0px 跳动，零横向溢出）
 * ========================================================================= */
@container (max-width: 680px) {
    .tlf-shell {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto minmax(0, 1fr);
    }

    .tlf-divider-v,
    .tlf-topo-card,
    .tlf-type-sub {
        display: none;
    }

    .tlf-stage {
        gap: 5px;
        padding: 10px 14px 8px;
        border-bottom: var(--border-w) solid var(--divider);
        background-color: color-mix(in srgb, var(--bg-subtle) 45%, var(--bg-panel));
    }

    .tlf-type-grid {
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 5px;
    }

    .tlf-type-tile {
        align-items: center;
        height: 33px;
        padding: 2px 5px;
        text-align: center;
    }

    .tlf-type-top {
        justify-content: center;
        gap: 4px;
    }

    .tlf-type-name {
        font-size: var(--text-xs);
    }

    .tlf-summary-card {
        gap: 2px;
        padding-top: 1px;
        border-top: 0;
    }

    .tlf-summary-sentence {
        height: 32px;
        font-size: calc(var(--text-xs) - 1px);
        line-height: 16px;
        -webkit-line-clamp: 2;
    }

    .tlf-controls {
        padding: 8px 14px 10px;
    }

    .tlf-scroll {
        gap: 7px;
    }

    .tlf-grid-identity,
    .tlf-grid-rollback,
    .tlf-carry-grid {
        grid-template-columns: minmax(0, 1fr);
        gap: 7px;
    }

    .tlf-back {
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) 88px;
        row-gap: 6px;
    }

    .tlf-back-word-slot {
        grid-column: 1 / -1;
    }

    .tlf-semantics-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 2px;
    }

    .tlf-footer {
        flex-direction: column;
        align-items: stretch;
        gap: 6px;
        min-height: 0;
        margin-top: 6px;
        padding-top: 8px;
    }

    .tlf-status-slot:not([data-visible="true"]) {
        display: none;
    }

    .tlf-footer-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        width: 100%;
    }

    .tlf-action-btn {
        width: 100%;
    }
}

@media (prefers-reduced-motion: reduce) {
    .tlf-type-tile:active:not(:disabled) {
        transform: none;
    }

    .tlf-type-tile,
    .tlf-type-icon,
    .tlf-text-btn,
    .tlf-carry-tile,
    .tlf-untold-row,
    .tlf-status-slot {
        transition: none;
    }
}
</style>

<style>
.tlf-window-body {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 0;
    overflow: hidden;
}
</style>
