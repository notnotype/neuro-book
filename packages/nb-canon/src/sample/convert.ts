/**
 * 把 t16 原型里星瑕样本的写入草稿换成 nb-canon 的写入请求（canon.project 场景 1）。原型与 Spec 第三版的形状差别：
 *
 * - Component 类型：原型按命名空间 `ns` 登记，缺省给每个类型一个 id `sample.<ns>`；`max: {field}` 写成字段 id。调用方可以
 *   给 `SampleTypes` 换成别的类型（应用的样本项目换成内置类型），换不过去的命名空间整块不带。
 * - 条目的数据块要带类型与版本；`initTold` 改名 `retold`；未决问题挂在字段上时 `about.kind` 是 `address`。
 * - 新建对象用 `tmp:<原型 id>`，发布后按 id 对照记下原型 id 对应的世界 id；之后的写入、对象里的 id 字段与主文字里的
 *   `V` 的 `entry`、`Ref` 的 `id` 与式子里的 `ref('…')` 都换成世界 id。正文建议的 `cause` 是修订 id，按原型修订的先后换成世界的修订 id。
 * - 剧情变更换成第二版形状（canon.model 的“剧情变更”表）：已写的是定了、已记账；计划是定了、没记账；没有安放的计划没有先后键。
 *   原型的前史顺序与“章、章内序号”安放换成全书的先后键：所有出现过的变更放在一起排好，一次分配单调的键（`layoutOf`）。
 *   兑现与拆分的链接、剧情线不再有对应物，丢掉；核对点的安放与条目的出场换成先后上的点：落在安放不晚于它的最后一条变更之后。
 * - 原型的还原是一次普通写入（把对象改回去）；这里交给世界服务的 `revert`，由 `reverts` 认出。
 * 不含断言。
 */

import type {ComponentDeclaration} from "../components/registry";
import type {FieldDeclaration, WriteRequest} from "../core/schema";
import {rewriteEntryIds} from "../grammar/index";
import {keysBetween} from "../order/keys";

export interface PrototypeSample {
    readonly componentTypes: ReadonlyArray<{readonly ns: string; readonly label: string; readonly version: number; readonly fields: ReadonlyArray<Record<string, unknown>>}>;
    readonly chapters: ReadonlyArray<{readonly id: string; readonly title: string; readonly outline: string; readonly text: string}>;
    readonly items: ReadonlyArray<{readonly label: string; readonly files?: Readonly<Record<string, {readonly text?: string; readonly outline?: string}>>; readonly draft: Draft}>;
    readonly reductions: ReadonlyArray<{readonly text: string; readonly inputs: readonly string[]}>;
    readonly results: ReadonlyArray<{readonly position: unknown; readonly entries: Readonly<Record<string, {readonly appeared: boolean; readonly state: PrototypeState}>>; readonly diagnostics: readonly unknown[]}>;
    readonly pending: readonly unknown[];
}

export interface PrototypeState {
    readonly name: string;
    readonly aliases: readonly string[];
    readonly summary: string;
    readonly text: ReadonlyArray<{readonly id: string; readonly source: string}>;
    /** `declared` 原型里没有：调用方把样本换成别的类型时，可以给某个条目的某个模块带上它自己的字段声明。 */
    readonly data: Readonly<Record<string, {readonly enabled: boolean; readonly fields: Readonly<Record<string, unknown>>; readonly declared?: readonly FieldDeclaration[]}>>;
}

interface Draft {
    readonly by: WriteRequest["by"];
    readonly what: WriteRequest["what"];
    readonly title: string;
    readonly chapter?: string;
    readonly notes?: unknown;
    readonly reverts?: string;
    readonly puts: ReadonlyArray<{readonly ref: {readonly kind: "entry" | "change" | "check" | "question" | "suggestion"; readonly id: string}; readonly after: unknown}>;
}

export const typeId = (ns: string): string => `sample.${ns}`;

/** 一个原型命名空间换成哪个类型：类型 id、版本、放在哪个命名空间，以及要写进条目的实例字段声明；null 是整块不带。 */
export interface SampleType {
    readonly type: string;
    readonly version: number;
    readonly namespace: string;
    readonly declared?: readonly FieldDeclaration[];
}
export type SampleTypes = (ns: string) => SampleType | null;

/** 缺省：每个原型命名空间是它自己的类型 `sample.<ns>`（内核的样本测试用）。 */
export function prototypeTypes(sample: PrototypeSample): SampleTypes {
    return (ns) => ({type: typeId(ns), version: sample.componentTypes.find((type) => type.ns === ns)?.version ?? 1, namespace: ns});
}

export function componentDeclarations(sample: PrototypeSample): ComponentDeclaration[] {
    return sample.componentTypes.map((type) => ({
        id: typeId(type.ns),
        label: type.label,
        namespace: type.ns,
        version: type.version,
        fields: type.fields.map((field) => {
            const {max, ...rest} = field as Record<string, unknown> & {max?: number | {field: string}};
            return {...rest, ...(max === undefined ? {} : {max: typeof max === "number" ? max : max.field})} as unknown as FieldDeclaration;
        }),
    }));
}

/** 原型 id 与世界 id 的对照，随发布逐步补上。 */
export class IdMap {
    readonly #ids = new Map<string, string>();
    readonly #revisions: string[] = [];

    has(id: string): boolean {
        return this.#ids.has(id);
    }

    get(id: string): string {
        const mapped = this.#ids.get(id);
        if (mapped === undefined) throw new Error(`原型 id ${id} 还没有对应的世界 id`);
        return mapped;
    }

    /** 记下一次发布的对照（`tmp:<原型 id>` → 世界 id）与它对应的原型修订。 */
    learn(ids: Readonly<Record<string, string>>, revision: string): void {
        for (const [temp, id] of Object.entries(ids)) this.#ids.set(temp.slice("tmp:".length), id);
        this.#revisions.push(revision);
    }

    /** 原型的第 n 次修订（`r<n>`）对应的世界修订 id。 */
    revision(prototype: string): string {
        const index = Number(prototype.slice(1)) - 1;
        const mapped = this.#revisions[index];
        if (mapped === undefined) throw new Error(`原型修订 ${prototype} 还没有对应的世界修订`);
        return mapped;
    }

    /** 本次写入里引用到的原型 id：已经发布过的换成世界 id，本次新建的写成 `tmp:`。 */
    ref(id: string, creating: ReadonlySet<string>): string {
        if (creating.has(id)) return `tmp:${id}`;
        return this.get(id);
    }
}

/** 值是对象 id 的键（条目、变更、核对点）；`id` 不在其中：列表元素与块的 id 是局部的，不换。 */
const ENTRY_KEYS = ["parent", "sameAs", "entry", "by", "check", "change"] as const;

/** 换掉一个对象里所有指向别的对象的 id，与主文字里的条目引用（只动活的标签，见 `rewriteEntryIds`）。 */
function remap(value: unknown, map: (id: string) => string, key?: string): unknown {
    if (typeof value === "string") {
        // 样本的主文字里没有登记的标签：不带登记表，只换内置标签里的条目 id。
        if (key === "source") return rewriteEntryIds(value, map, null);
        if (key !== undefined && (ENTRY_KEYS as readonly string[]).includes(key)) return map(value);
        return value;
    }
    if (Array.isArray(value)) return value.map((item) => (key === "involves" || key === "lines" || key === "suspects" ? map(item as string) : remap(item, map)));
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([inner, item]) => [inner, remap(item, map, inner)]));
}

/**
 * 原型的讲述没有锚点：细纲、作者消息、界面的讲述按 canon.model 的“讲述”表必有锚点（细纲还要章），这里补一个
 * 指明“来自样本”的锚点，章取这条记录所在的章。
 */
function anchored(telling: {source: string; chapter?: string; anchor?: string}, chapter: string | undefined): unknown {
    if (telling.anchor !== undefined || !["outline", "message", "ui"].includes(telling.source)) return telling;
    const withChapter = telling.source === "outline" && telling.chapter === undefined && chapter !== undefined ? {chapter} : {};
    return {...telling, ...withChapter, anchor: `sample:${telling.source}`};
}

/**
 * 原型里讲述的先后只靠写入次序（没有“章里第几”）：按样本项、写入项与讲述的先后给每章的讲述编单调的 `order`（1, 2, 3, …），
 * 不留给世界按正文发生点重排，也不全写 1 触发显式 `order` 顺延把旧细纲推到新正文之后，保持主序与原型一致。
 */
function numbered(telling: {source: string; chapter?: string; order?: number}, assigned: number | undefined): unknown {
    if (telling.order !== undefined || telling.chapter === undefined || (telling.source !== "chapter" && telling.source !== "outline")) return telling;
    return {...telling, order: assigned ?? 1};
}

/** 原型里的一处安放：前史第几条，或某一章里的章内序号；`unscheduled` 没有位置。 */
type PrototypePlacement = {readonly kind: "prehistory"; readonly order: number} | {readonly kind: "chapter"; readonly chapter: string; readonly key: number} | {readonly kind: "unscheduled"};

/** 全书先后上的一个位置：前史在所有章之前，章按章序，章内按序号，再按出现的先后。 */
type Slot = readonly [layer: number, chapter: number, key: number];

function slotOf(sample: PrototypeSample, placement: PrototypePlacement): Slot | null {
    if (placement.kind === "prehistory") return [0, 0, placement.order];
    if (placement.kind === "unscheduled") return null;
    return [1, sample.chapters.findIndex((chapter) => chapter.id === placement.chapter), placement.key];
}

function compareSlots(a: Slot, b: Slot): number {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** 样本里每条有安放的变更的先后键（原型 id → 键）、按先后排好的变更（给点换算用）与每条讲述的 `order`。 */
interface Layout {
    readonly keys: ReadonlyMap<string, string>;
    readonly slots: ReadonlyArray<{readonly id: string; readonly slot: Slot}>;
    readonly tellingOrders: ReadonlyMap<string, number>;
}

const layouts = new WeakMap<PrototypeSample, Layout>();
const tellingKey = (itemIndex: number, changeId: string, tellingIndex: number): string => `${String(itemIndex)}|${changeId}|${String(tellingIndex)}`;

function layoutOf(sample: PrototypeSample): Layout {
    const cached = layouts.get(sample);
    if (cached !== undefined) return cached;
    // 同一条变更在几次写入里都出现时以最后一次的安放为准（还原、改写文字不挪它，样本里没有挪的）。
    const placed = new Map<string, Slot>();
    const chapterOrders = new Map<string, number>();
    const tellingOrders = new Map<string, number>();
    for (const [itemIndex, item] of sample.items.entries()) {
        for (const put of item.draft.puts) {
            if (put.ref.kind !== "change" || put.after === null) continue;
            const change = put.after as {id: string; at: PrototypePlacement; told?: Array<{source: string; chapter?: string; order?: number}>};
            const slot = slotOf(sample, change.at);
            if (slot !== null) placed.set(change.id, slot);
            const fallbackChapter = change.at.kind === "chapter" ? change.at.chapter : undefined;
            for (const [tellingIndex, telling] of (change.told ?? []).entries()) {
                if (telling.order !== undefined || (telling.source !== "chapter" && telling.source !== "outline")) continue;
                const chapter = telling.chapter ?? (telling.source === "outline" ? fallbackChapter : undefined);
                if (chapter === undefined) continue;
                const next = (chapterOrders.get(chapter) ?? 0) + 1;
                chapterOrders.set(chapter, next);
                tellingOrders.set(tellingKey(itemIndex, change.id, tellingIndex), next);
            }
        }
    }
    // 同一个位置的按 id 排，让键的先后不依赖写入的先后。
    const slots = [...placed].map(([id, slot]) => ({id, slot})).sort((a, b) => compareSlots(a.slot, b.slot) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const made = keysBetween(null, null, slots.length);
    if (made === "order-exhausted") throw new Error("样本的变更太多，先后键分配不下");
    const layout: Layout = {keys: new Map(slots.map((item, index) => [item.id, made[index]!])), slots, tellingOrders};
    layouts.set(sample, layout);
    return layout;
}

/** 原型的安放换成先后上的点：落在安放不晚于它的最后一条变更之后；前面没有变更就是最初。 */
function pointOf(sample: PrototypeSample, placement: PrototypePlacement): unknown {
    const slot = slotOf(sample, placement);
    if (slot === null) throw new Error("未安放的位置换不成先后上的点");
    let last: string | undefined;
    for (const item of layoutOf(sample).slots) if (compareSlots(item.slot, slot) <= 0) last = item.id;
    return last === undefined ? {kind: "initial"} : {kind: "after", change: last};
}

/**
 * 条目的出场位置换成点：落在第一条不早于它的变更之前（原型里同一位置的变更不早于出场，所以它们都能涉及这个条目）；
 * 后面没有变更就是最后一条之后，一条也没有就是最初。
 */
function appearsOf(sample: PrototypeSample, placement: PrototypePlacement): unknown {
    const slot = slotOf(sample, placement);
    if (slot === null) throw new Error("未安放的位置换不成先后上的点");
    const slots = layoutOf(sample).slots;
    const next = slots.find((item) => compareSlots(item.slot, slot) >= 0);
    if (next !== undefined) return {kind: "before", change: next.id};
    const last = slots.at(-1);
    return last === undefined ? {kind: "initial"} : {kind: "after", change: last.id};
}

/** 原型对象换成 Spec 第三版的形状（不含 id 的替换）。 */
function reshape(kind: Draft["puts"][number]["ref"]["kind"], after: Record<string, unknown>, types: SampleTypes, sample: PrototypeSample, itemIndex: number): Record<string, unknown> {
    if (kind === "entry") {
        const {initTold, init, appears, ...rest} = after as {initTold?: unknown; init: PrototypeState; appears?: PrototypePlacement};
        const data: Record<string, unknown> = {};
        for (const [ns, block] of Object.entries(init.data)) {
            const type = types(ns);
            if (type === null) continue;
            // 两个原型命名空间换到同一个类型时（应用的样本把身份并进人物）字段合起来。
            const previous = data[type.namespace] as {fields: Record<string, unknown>} | undefined;
            const declared = block.declared ?? type.declared;
            data[type.namespace] = {type: type.type, version: type.version, enabled: block.enabled, fields: {...previous?.fields, ...block.fields}, ...(declared === undefined ? {} : {declared})};
        }
        return {...rest, init: {...init, data}, ...(initTold === undefined ? {} : {retold: initTold}), ...(appears === undefined ? {} : {appears: appearsOf(sample, appears)})};
    }
    if (kind === "check") {
        const {place, ...rest} = after as {place: PrototypePlacement};
        return {...rest, place: pointOf(sample, place)};
    }
    if (kind === "question") {
        // 原型的未决问题 → 决策（canon.model 输出 31、32）：挂的对象改成列表；样本里答过的问题都是 Agent 答的，
        // Agent 没有作者授权不能定，记成带建议的待定决策。
        const {about: original, status, answer, ...rest} = after as {about?: {kind: string; at?: unknown; id?: string}; status: string; answer?: string};
        const about = original === undefined ? [] : [original.kind === "field" ? {kind: "address", at: original.at} : original];
        const suggestion = status === "answered" && answer !== undefined ? {suggestion: {conclusion: answer, by: {kind: "agent", session: "样本"}}} : {};
        // 放弃要作者来源（model.md 的决策转换表），样本没有签发方，一律记成待定。
        return {...rest, about, status: "pending", ...suggestion};
    }
    if (kind === "change") {
        const {kind: changeKind, links: _links, lines: _lines, at: placement, ...rest} = after as {kind: "written" | "plan"; links: unknown; lines: unknown; at: PrototypePlacement; id: string; told: Array<{source: string; chapter?: string}>};
        const chapter = placement.kind === "chapter" ? placement.chapter : undefined;
        const layout = layoutOf(sample);
        const told = rest.told.map((telling, tellingIndex) => numbered(anchored(telling, chapter) as {source: string; chapter?: string; order?: number}, layout.tellingOrders.get(tellingKey(itemIndex, rest.id, tellingIndex))));
        const key = layout.keys.get(rest.id);
        return {...rest, told, ...(changeKind === "written" ? {booked: true} : {}), ...(key === undefined ? {} : {at: key})};
    }
    return after;
}

/**
 * 原型草稿 → 写入请求。
 */
export function toRequest(draft: Draft, index: number, ids: IdMap, sample: PrototypeSample, baseVersion: number, types: SampleTypes = prototypeTypes(sample)): WriteRequest {
    const creating = new Set(draft.puts.filter((put) => !ids.has(put.ref.id)).map((put) => put.ref.id));
    const map = (id: string) => ids.ref(id, creating);
    const puts = draft.puts.map((put) => {
        const id = map(put.ref.id);
        if (put.after === null) return {ref: {kind: put.ref.kind, id}, after: null};
        const shaped = reshape(put.ref.kind, put.after as Record<string, unknown>, types, sample, index);
        const remapped = remap(shaped, map) as Record<string, unknown>;
        const cause = put.ref.kind === "suggestion" ? {cause: ids.revision(String(shaped.cause))} : {};
        // 决策挂在条目或变更上时，`about[].id` 是对象 id。
        const about = remapped.about as Array<{kind: string; id?: string}> | undefined;
        const aboutIds = put.ref.kind === "question" && about !== undefined ? {about: about.map((item) => (item.id === undefined ? item : {...item, id: map(item.id)}))} : {};
        const kind = put.ref.kind === "question" ? "decision" : put.ref.kind;
        return {ref: {kind, id}, after: {...remapped, ...cause, ...aboutIds, id}};
    });
    return {
        requestId: `xingxia-${String(index + 1)}`,
        by: draft.by,
        what: draft.what,
        title: draft.title,
        baseVersion,
        ...(draft.chapter === undefined ? {} : {chapter: draft.chapter}),
        puts,
    } as WriteRequest;
}
