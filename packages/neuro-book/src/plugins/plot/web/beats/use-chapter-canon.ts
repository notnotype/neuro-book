/**
 * “本章剧情”独立「设定」页签的数据聚合（词条博物签）：
 * 1. 排除已在「人物」「伏笔」或剧情内部处理的种类（人物、身份、知识点、伏笔、目标、剧情线）；
 * 2. 懒加载 `canonRead("entries", {position: {kind: "chapter", chapter, edge: "end", line}, mode: "planned", include: {fields: true, text: true}})` 一次拿齐简介、别名、模块字段与主文字；
 * 3. 复用 `buildNameIndex` 对本章实时正文（优先 `documentCoordinator.snapshots`，未打开回退 `files.read`）做设定词扫描，保证正文设定词与右侧词卡 100% 同口径联动；
 * 4. 叠加本章节拍关联、场地点、粗纲提及、在场人物所在地/所属组织与全书常驻「世界规则」，分为「本章出场」「在场背景与常驻规则」「全书其余设定」三层。
 */

import {computed, onScopeDispose, shallowRef, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import type {PluginRecord, StoryChange, TellingItem} from "@notnotype/nb-canon/schema";

import {buildNameIndex, ENTRY_KINDS, NAME_KINDS} from "nbook/plugins/canon/shared/contracts";
import type {CanonNamedEntry, CanonNameRules, CanonOutputs, EntriesItem} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {ENTRY_TYPES, MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import type {PlotText} from "../text";
import type {ReadPhase} from "./chapter-plot-reads";
import type {PlotBeatsSharedStore} from "./shared-store";

/** 不在「设定」页签重复展示的种类：人物/身份归「人物」，伏笔归「伏笔」，知识点归人物与细纲，目标为隐藏类，剧情线为旧原型残留。 */
export const EXCLUDED_CANON_KINDS: ReadonlySet<string> = new Set([
    ENTRY_KINDS.person,
    "身份",
    ENTRY_TYPES.point,
    ENTRY_TYPES.foreshadow,
    ENTRY_TYPES.goal,
    "剧情线",
]);

/** 建正文词表时也跳过目标与剧情线，避免长句子名称或“做个好哥哥”之类子串抢占真实书名/词条。 */
const SCAN_SKIP_KINDS: ReadonlySet<string> = new Set([ENTRY_TYPES.goal, "剧情线"]);

/** 种类展示先后：高频四类（地点/物品/组织/世界规则）在前，其次物种/概念/自定义/底稿，440px 下外露全部·地点·物品·组织·规则。 */
const KIND_ORDER: readonly string[] = [
    ENTRY_KINDS.place,
    ENTRY_KINDS.item,
    ENTRY_KINDS.organization,
    "世界规则",
    ENTRY_KINDS.species,
    "概念",
    "底稿",
];

export const DEFAULT_NAME_RULES: CanonNameRules = {
    aliases: true,
    kinds: [...NAME_KINDS],
    skipCommon: true,
    always: [],
    never: [],
};

/** 一次正文命中：带原文件 UTF-16 区间（供 `revealHit` 精准定位）与正文段号。 */
export interface ProseTermHit {
    readonly rawStart: number;
    readonly rawEnd: number;
    readonly matchedText: string;
    readonly paragraph: number;
    readonly offset: number;
}

export interface CanonFieldRow {
    readonly label: string;
    readonly value: string;
}

export interface CanonSpecimen {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly aliases: readonly string[];
    readonly summary: string;
    readonly fields: readonly CanonFieldRow[];
    readonly textLines: readonly string[];
    readonly ruleNote: string | null;
    readonly isConstantRule: boolean;
    readonly appeared: boolean;
}

export interface CanonProseCard {
    readonly entry: CanonSpecimen;
    readonly hits: readonly ProseTermHit[];
    readonly count: number;
    readonly matchedWords: readonly string[];
    readonly reason: string;
}

export interface CanonLinkCard {
    readonly entry: CanonSpecimen;
    readonly sourceTag: string;
    readonly reason: string;
}

export interface ChapterCanonData {
    readonly chapter: string;
    readonly proseHits: readonly CanonProseCard[];
    readonly beatLinks: readonly CanonLinkCard[];
    readonly context: readonly CanonLinkCard[];
    readonly rest: readonly CanonSpecimen[];
    readonly all: readonly CanonSpecimen[];
    readonly kinds: readonly string[];
}

export interface ChapterCanonSource {
    /** 读取本章正文（优先编辑器内存实时文本，未打开回退磁盘文件）。 */
    readonly readProse?: (chapter: string) => Promise<string | null>;
    /** 读取项目正文设定词规则（来自 `nameSettings`）；未提供时走默认规则。 */
    readonly nameRules?: () => CanonNameRules;
}

/** 跳过文件开头可选的 YAML frontmatter，返回正文在原文本中的起始 UTF-16 偏移。 */
export function stripFrontmatterOffset(source: string): number {
    const start = source.startsWith("\uFEFF") ? 1 : 0;
    const rest = source.slice(start);
    const match = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u.exec(rest);
    return match === null ? start : start + match[0].length;
}

/** 一次 `buildNameIndex` 扫描同时提取非人物设定命中与正文提及的人物 ID，兼顾性能并由完整词表阻挡长词子串误判人物。 */
function scanProseCanonAndPeople(
    source: string,
    entries: readonly EntriesItem[],
    rules: CanonNameRules,
    excludedKinds: ReadonlySet<string>,
): {readonly hits: ReadonlyMap<string, readonly ProseTermHit[]>; readonly peopleIds: ReadonlySet<string>} {
    const hits = new Map<string, ProseTermHit[]>();
    const peopleIds = new Set<string>();
    if (source.trim() === "" || entries.length === 0) return {hits, peopleIds};
    const keptIds = new Set(entries.filter((entry) => !excludedKinds.has(entry.kind)).map((entry) => entry.id));
    const personIds = new Set(entries.filter((entry) => entry.kind === ENTRY_KINDS.person).map((entry) => entry.id));
    if (keptIds.size === 0 && personIds.size === 0) return {hits, peopleIds};

    const named: CanonNamedEntry[] = entries
        .filter((entry) => entry.appeared && !SCAN_SKIP_KINDS.has(entry.kind))
        .map(({id, name, aliases, kind, sameAs}) => ({id, name, aliases, kind, ...(sameAs === undefined ? {} : {sameAs})}));
    const index = buildNameIndex(named, rules);
    if (index.size === 0) return {hits, peopleIds};

    const bodyStart = stripFrontmatterOffset(source);
    const body = source.slice(bodyStart);
    let paragraph = 0;
    for (const match of body.matchAll(/[^\r\n]+/gu)) {
        const line = match[0];
        const trimmed = line.trim();
        if (trimmed === "") continue;
        paragraph += 1;
        const lineRawStart = bodyStart + match.index;
        const trimLead = line.indexOf(trimmed);
        for (const hit of index.find(line)) {
            const matchedText = line.slice(hit.from, hit.to);
            const rawStart = lineRawStart + hit.from;
            const rawEnd = lineRawStart + hit.to;
            const offset = Math.max(0, hit.from - trimLead);
            for (const entryId of hit.entries) {
                if (personIds.has(entryId)) peopleIds.add(entryId);
                if (!keptIds.has(entryId)) continue;
                const list = hits.get(entryId);
                const item: ProseTermHit = {rawStart, rawEnd, matchedText, paragraph, offset};
                if (list === undefined) hits.set(entryId, [item]);
                else list.push(item);
            }
        }
    }
    return {hits, peopleIds};
}

/**
 * 复用 `buildNameIndex` 扫描本章正文中的所有非人物设定命中，返回按条目 id 分组的命中列表（按首次出现排序）。
 * 词表包含本章 `appeared` 的人物与伏笔（不含目标/剧情线），以便长人名占住区间，不误切子串；结果再过滤出非人物设定条目。
 */
export function scanProseCanonHits(
    source: string,
    entries: readonly EntriesItem[],
    rules: CanonNameRules = DEFAULT_NAME_RULES,
    excludedKinds: ReadonlySet<string> = EXCLUDED_CANON_KINDS,
): ReadonlyMap<string, readonly ProseTermHit[]> {
    return scanProseCanonAndPeople(source, entries, rules, excludedKinds).hits;
}

/** 格式化条目字段值：把 `{ref}` / `{id}` 引用替换成真实条目名，不漏内部编号。 */
function formatFieldValue(value: unknown, allNames: ReadonlyMap<string, string>, text: PlotText): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") {
        const trimmed = value.replace(/\s+/gu, " ").trim();
        return trimmed === "" ? null : trimmed;
    }
    if (typeof value === "number") return String(value);
    if (typeof value === "boolean") return text(value ? "cheat.yes" : "cheat.no");
    if (Array.isArray(value)) {
        const parts = value.map((item) => formatFieldValue(item, allNames, text)).filter((item): item is string => item !== null);
        return parts.length === 0 ? null : parts.join(text("fmt.list"));
    }
    if (typeof value === "object") {
        const record = value as Readonly<Record<string, unknown>>;
        if (typeof record.ref === "string") return allNames.get(record.ref) ?? record.ref;
        if (typeof record.id === "string") {
            const name = allNames.get(record.id) ?? record.id;
            const extras = Object.entries(record)
                .filter(([key, val]) => key !== "id" && val !== null && val !== undefined && String(val).trim() !== "")
                .map(([, val]) => formatFieldValue(val, allNames, text))
                .filter((item): item is string => item !== null);
            return extras.length === 0 ? name : `${name}（${extras.join(" · ")}）`;
        }
        const pairs = Object.entries(record)
            .map(([key, val]) => {
                const formatted = formatFieldValue(val, allNames, text);
                return formatted === null ? null : `${key}：${formatted}`;
            })
            .filter((item): item is string => item !== null);
        return pairs.length === 0 ? null : pairs.join("；");
    }
    return null;
}

/** 从 `EntriesItem` 提取适合博物纸签渲染的结构化字段与主文字。 */
export function extractSpecimen(
    entry: EntriesItem,
    allNames: ReadonlyMap<string, string>,
    text: PlotText,
    types?: CanonOutputs["entries"]["types"],
): CanonSpecimen {
    const fields: CanonFieldRow[] = [];
    const seenKeys = new Set<string>();
    for (const [nsKey, ns] of Object.entries(entry.namespaces ?? {})) {
        const decls = entry.declarations?.[nsKey] ?? types?.[ns.type]?.fields ?? [];
        const labelOf = new Map(decls.map((decl) => [decl.id, decl.label || decl.id]));
        for (const [fieldKey, cell] of Object.entries(ns.fields ?? {})) {
            const formatted = formatFieldValue(cell?.value, allNames, text);
            if (formatted === null) continue;
            const label = labelOf.get(fieldKey) ?? fieldKey;
            const dedupKey = `${label}:${formatted}`;
            if (seenKeys.has(dedupKey)) continue;
            seenKeys.add(dedupKey);
            fields.push({label, value: formatted});
        }
    }

    const textLines: string[] = [];
    for (const block of entry.blocks ?? []) {
        const raw = typeof (block as {readonly text?: unknown})?.text === "string" ? (block as {readonly text: string}).text : "";
        for (const line of raw.split(/\r?\n/u)) {
            const trimmed = line.trim();
            if (trimmed !== "") textLines.push(trimmed);
        }
    }
    const isConstantRule = entry.kind === "世界规则";
    const ruleNote = isConstantRule
        ? (textLines.find((line) => line.includes("代价") || line.includes("限制") || line.includes("约束")) ?? textLines[0] ?? null)
        : null;

    const summary = entry.summary.replace(/\s+/gu, " ").trim();
    const aliases = entry.aliases
        .map((alias) => alias.trim())
        .filter((alias) => alias !== "" && alias !== entry.name.trim());

    return {
        id: entry.id,
        name: entry.name,
        kind: entry.kind,
        aliases,
        summary,
        fields,
        textLines,
        ruleNote,
        isConstantRule,
        appeared: entry.appeared,
    };
}

/** 从任意字段值里递归提取引用的条目 id（用于反查在场人物关联地点/组织与节拍补丁引用）。 */
function refsInValue(value: unknown): readonly string[] {
    if (value === null || value === undefined || typeof value !== "object") return [];
    if (Array.isArray(value)) return value.flatMap(refsInValue);
    const record = value as Readonly<Record<string, unknown>>;
    const out: string[] = [];
    if (typeof record.ref === "string") out.push(record.ref);
    if (typeof record.id === "string") out.push(record.id);
    for (const [key, nested] of Object.entries(record)) {
        if (key !== "ref" && key !== "id" && typeof nested === "object" && nested !== null) {
            out.push(...refsInValue(nested));
        }
    }
    return out;
}

function sortKinds(kinds: Iterable<string>): readonly string[] {
    const unique = [...new Set(kinds)];
    return unique.sort((a, b) => {
        const ia = KIND_ORDER.indexOf(a);
        const ib = KIND_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b, "zh-Hans-CN");
    });
}

function sortSpecimens(list: readonly CanonSpecimen[]): readonly CanonSpecimen[] {
    return [...list].sort((a, b) => {
        const ia = KIND_ORDER.indexOf(a.kind);
        const ib = KIND_ORDER.indexOf(b.kind);
        const ka = ia === -1 ? 999 : ia;
        const kb = ib === -1 ? 999 : ib;
        if (ka !== kb) return ka - kb;
        return a.name.localeCompare(b.name, "zh-Hans-CN");
    });
}

export interface BuildChapterCanonInput {
    readonly chapter: string;
    readonly entries: readonly EntriesItem[];
    readonly types?: CanonOutputs["entries"]["types"];
    readonly proseText: string;
    readonly rules?: CanonNameRules;
    readonly changes: readonly StoryChange[];
    readonly tellings: readonly TellingItem[];
    readonly recordsByKind: Readonly<Record<string, readonly PluginRecord[]>>;
    readonly draftText: string;
    readonly presentPeople: readonly string[];
    readonly text: PlotText;
}

/** 纯函数：从真实全书条目、本章正文、本章节拍与粗纲拼装三层博物签视图。 */
export function buildChapterCanonView(input: BuildChapterCanonInput): ChapterCanonData {
    const {chapter, entries, types, proseText, changes, tellings, recordsByKind, draftText, presentPeople, text} = input;
    const rules = input.rules ?? DEFAULT_NAME_RULES;
    const allNames = new Map(entries.map((entry) => [entry.id, entry.name]));
    const rawById = new Map(entries.map((entry) => [entry.id, entry]));

    const specimens = new Map<string, CanonSpecimen>();
    for (const entry of entries) {
        if (EXCLUDED_CANON_KINDS.has(entry.kind)) continue;
        specimens.set(entry.id, extractSpecimen(entry, allNames, text, types));
    }

    // 1. 正文设定词命中（单次全词表扫描同时产出非人物设定命中与正文出场人物，既提速又防“星瑕城”类子串误判人物在场）
    const {hits: proseHitMap, peopleIds: prosePeopleIds} = scanProseCanonAndPeople(proseText, entries, rules, EXCLUDED_CANON_KINDS);
    const proseHits: CanonProseCard[] = [];
    for (const [id, hits] of proseHitMap) {
        const entry = specimens.get(id);
        if (entry === undefined || hits.length === 0) continue;
        const matchedWords = [...new Set(hits.map((hit) => hit.matchedText))];
        const paragraphs = [...new Set(hits.map((hit) => hit.paragraph))];
        const aliasUsed = matchedWords.find((word) => word !== entry.name.trim());
        const paraLabel = paragraphs.map(String).join(text("fmt.list"));
        const reason = aliasUsed !== undefined
            ? text("cheat.canon.reasonProseAlias", {paragraphs: paraLabel, alias: aliasUsed})
            : hits.length === 1
                ? text("cheat.canon.reasonProseSingle", {paragraph: paragraphs[0]!})
                : text("cheat.canon.reasonProseDirect", {paragraphs: paraLabel, count: hits.length});
        proseHits.push({entry, hits, count: hits.length, matchedWords, reason});
    }
    proseHits.sort((a, b) => (a.hits[0]?.rawStart ?? 0) - (b.hits[0]?.rawStart ?? 0));

    const taken = new Set<string>(proseHits.map((item) => item.entry.id));

    // 2. 节拍、场地点与粗纲关联
    const beatLinkMeta = new Map<string, {readonly sourceTag: string; readonly reason: string}>();
    const addBeatLink = (id: string, sourceTag: string, reason: string): void => {
        if (taken.has(id) || !specimens.has(id) || beatLinkMeta.has(id)) return;
        beatLinkMeta.set(id, {sourceTag, reason});
    };

    const chapterChangeIds = new Set(
        tellings
            .filter((item) => item.telling.chapter === chapter && item.owner.kind === "change")
            .map((item) => item.owner.id),
    );
    const scenePlaceById = new Map<string, string>();
    for (const record of recordsByKind[RECORD_IDS.beatScene] ?? []) {
        const place = (record.data as {readonly place?: {readonly entry?: unknown}} | undefined)?.place;
        if (typeof place?.entry === "string") scenePlaceById.set(record.id, place.entry);
    }

    for (const change of changes) {
        if (!chapterChangeIds.has(change.id)) continue;
        for (const id of change.involves ?? []) addBeatLink(id, text("cheat.canon.sourceBeat"), text("cheat.canon.reasonBeatLink"));
        for (const patch of change.patches ?? []) {
            addBeatLink(patch.at.entry, text("cheat.canon.sourceBeat"), text("cheat.canon.reasonBeatLink"));
            if ("value" in patch) {
                for (const refId of refsInValue(patch.value)) addBeatLink(refId, text("cheat.canon.sourceBeat"), text("cheat.canon.reasonBeatLink"));
            }
        }
        for (const mark of change.marks ?? []) {
            const raw = mark as Record<string, unknown>;
            if (mark.kind === MARK_IDS.where && typeof raw.entry === "string") {
                addBeatLink(raw.entry, text("cheat.canon.sourceScene"), text("cheat.canon.reasonScenePlace"));
            }
            if (mark.kind === MARK_IDS.inScene && typeof raw.scene === "string") {
                const placeId = scenePlaceById.get(raw.scene);
                if (placeId !== undefined) addBeatLink(placeId, text("cheat.canon.sourceScene"), text("cheat.canon.reasonScenePlace"));
            }
        }
    }

    // 粗纲文本里随手写到的设定词（适合尚未动笔/未拆拍的新章）
    if (draftText.trim() !== "") {
        const draftHits = scanProseCanonHits(draftText, entries, rules, EXCLUDED_CANON_KINDS);
        for (const id of draftHits.keys()) {
            addBeatLink(id, text("cheat.canon.sourceDraft"), text("cheat.canon.reasonDraftMention"));
        }
    }

    const beatLinks: CanonLinkCard[] = [...beatLinkMeta.entries()].map(([id, meta]) => ({
        entry: specimens.get(id)!,
        sourceTag: meta.sourceTag,
        reason: meta.reason,
    }));
    for (const item of beatLinks) taken.add(item.entry.id);

    // 3. 在场背景（在场人物所在地、所属组织）与全书常驻「世界规则」
    const presentSet = new Set<string>(presentPeople);
    // 不依赖懒加载的「人物」页：同步纳入本章节拍涉及的人物与单次扫描命中的正文人物
    for (const change of changes) {
        if (!chapterChangeIds.has(change.id)) continue;
        for (const id of change.involves ?? []) {
            if (rawById.get(id)?.kind === ENTRY_KINDS.person) presentSet.add(id);
        }
    }
    for (const personId of prosePeopleIds) presentSet.add(personId);

    const placePeople = new Map<string, string[]>();
    const orgPeople = new Map<string, string[]>();
    const pushPerson = (map: Map<string, string[]>, targetId: string, personName: string): void => {
        if (!specimens.has(targetId) || taken.has(targetId)) return;
        const list = map.get(targetId) ?? [];
        if (!list.includes(personName)) list.push(personName);
        map.set(targetId, list);
    };

    for (const personId of presentSet) {
        const person = rawById.get(personId);
        if (person === undefined) continue;
        const personName = person.name;
        const whereVal = person.namespaces?.character?.fields?.["现在在哪"]?.value;
        for (const refId of refsInValue(whereVal)) pushPerson(placePeople, refId, personName);
        const belongVal = person.namespaces?.character?.fields?.["所属"]?.value;
        for (const refId of refsInValue(belongVal)) pushPerson(orgPeople, refId, personName);
        const relVal = person.namespaces?.rel?.fields?.["关系"]?.value;
        for (const refId of refsInValue(relVal)) {
            const target = rawById.get(refId);
            if (target?.kind === ENTRY_KINDS.organization) pushPerson(orgPeople, refId, personName);
        }
    }
    // 反向检查组织 `org.成员` 是否含在场人物
    for (const entry of entries) {
        if (entry.kind !== ENTRY_KINDS.organization || taken.has(entry.id) || !specimens.has(entry.id)) continue;
        const membersVal = entry.namespaces?.org?.fields?.["成员"]?.value;
        for (const refId of refsInValue(membersVal)) {
            if (presentSet.has(refId)) {
                const pName = allNames.get(refId);
                if (pName !== undefined) pushPerson(orgPeople, entry.id, pName);
            }
        }
    }

    const context: CanonLinkCard[] = [];
    for (const [id, names] of placePeople) {
        if (taken.has(id)) continue;
        taken.add(id);
        context.push({
            entry: specimens.get(id)!,
            sourceTag: text("cheat.canon.sourceContext"),
            reason: text("cheat.canon.reasonPresentPlace", {people: names.join(text("fmt.list"))}),
        });
    }
    for (const [id, names] of orgPeople) {
        if (taken.has(id)) continue;
        taken.add(id);
        context.push({
            entry: specimens.get(id)!,
            sourceTag: text("cheat.canon.sourceContext"),
            reason: text("cheat.canon.reasonPresentOrg", {people: names.join(text("fmt.list"))}),
        });
    }
    for (const specimen of specimens.values()) {
        if (!specimen.isConstantRule || taken.has(specimen.id)) continue;
        taken.add(specimen.id);
        context.push({
            entry: specimen,
            sourceTag: text("cheat.canon.sourceRule"),
            reason: text("cheat.canon.reasonConstantRule"),
        });
    }

    // 4. 全书其余设定
    const rest = sortSpecimens([...specimens.values()].filter((item) => !taken.has(item.id)));
    const all = sortSpecimens([...specimens.values()]);
    const kinds = sortKinds(all.map((item) => item.kind));

    return {chapter, proseHits, beatLinks, context, rest, all, kinds};
}

const KEPT_CHAPTERS = 8;

interface CachedEntries {
    readonly items: readonly EntriesItem[];
    readonly types?: CanonOutputs["entries"]["types"];
}

/** 响应式「设定」页签读模型：懒加载全书设定并实时监听当前章正文输入。 */
export function useChapterCanon(options: {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly beatsStore: PlotBeatsSharedStore;
    readonly chapterId: Readonly<Ref<string | null>>;
    readonly line: Readonly<Ref<string | null>>;
    readonly active: Readonly<Ref<boolean>>;
    readonly presentPeople: Readonly<Ref<readonly string[]>>;
    readonly draftText: Readonly<Ref<string>>;
    readonly source?: ChapterCanonSource;
    readonly text: PlotText;
}): {
    readonly data: ComputedRef<ChapterCanonData | null>;
    readonly phase: Readonly<Ref<ReadPhase>>;
    readonly held: Readonly<Ref<boolean>>;
    readonly retry: () => void;
    readonly refreshProse: () => void;
} {
    const {reads, client, beatsStore, chapterId, line, active, presentPeople, draftText, source, text} = options;
    const loaded = shallowRef<{readonly chapter: string; readonly payload: CachedEntries} | null>(null);
    const proseText = shallowRef("");
    const phase = shallowRef<ReadPhase>("reading");
    const held = shallowRef(false);
    const attempt = shallowRef(0);
    const proseTick = shallowRef(0);
    const cache = new Map<string, CachedEntries>();

    let readFor: string | null = null;
    let seq = 0;

    async function loadAllEntries(chapter: string, worldLine: string): Promise<CachedEntries> {
        const position = {kind: "chapter", chapter, edge: "end", line: worldLine} as const;
        const items: EntriesItem[] = [];
        let types: CanonOutputs["entries"]["types"] | undefined;
        let cursor: string | undefined;
        do {
            const res = await client.canonRead("entries", {
                position,
                mode: "planned",
                include: {fields: true, text: true},
                limit: 500,
                ...(cursor === undefined ? {} : {cursor}),
            });
            if (!res.ok) throw new Error(res.failure.code);
            items.push(...res.value.items);
            types ??= res.value.types;
            cursor = res.value.cursor;
        } while (cursor !== undefined);
        return {items, types};
    }

    // 1) 全书非人物设定条目读取（单职责，不与正文读取并发竞态）
    watch(
        () => [chapterId.value, beatsStore.dataRevision.value, reads.connection.value, active.value, line.value, attempt.value] as const,
        async ([chapter, , connection, wanted, worldLine]) => {
            const current = ++seq;
            if (connection === "no-project") cache.clear();
            if (chapter !== readFor || connection === "no-project") {
                const known = chapter === null || worldLine === null ? undefined : cache.get(`${chapter}\n${worldLine}`);
                const stay = known === undefined && chapter !== null && connection !== "no-project" && loaded.value !== null;
                if (!stay) loaded.value = known === undefined || chapter === null ? null : {chapter, payload: known};
                held.value = stay;
                phase.value = known === undefined ? "reading" : "ready";
                readFor = chapter;
            }
            if (chapter === null || worldLine === null || !wanted || connection !== "online") return;
            try {
                const payload = await loadAllEntries(chapter, worldLine);
                if (current !== seq) return;
                loaded.value = {chapter, payload};
                held.value = false;
                phase.value = "ready";
                const key = `${chapter}\n${worldLine}`;
                cache.delete(key);
                cache.set(key, payload);
                if (cache.size > KEPT_CHAPTERS) cache.delete(cache.keys().next().value!);
            } catch {
                if (current !== seq || (loaded.value !== null && !held.value)) return;
                loaded.value = null;
                held.value = false;
                phase.value = "failed";
            }
        },
        {immediate: true},
    );

    // 2) 本章正文单点读取：切章时立即清空旧章残留，消除双 watch 并发竞态；仅在「设定」页签可见时响应正文变化。
    let proseSeq = 0;
    let proseChapter: string | null = null;
    watch(
        () => [chapterId.value, active.value, proseTick.value, beatsStore.dataRevision.value, attempt.value] as const,
        async ([chapter, wanted]) => {
            const current = ++proseSeq;
            if (chapter !== proseChapter) {
                proseChapter = chapter;
                proseText.value = "";
            }
            if (chapter === null || !wanted || source?.readProse === undefined) return;
            const next = await source.readProse(chapter).catch(() => null);
            if (current !== proseSeq) return;
            proseText.value = next ?? "";
        },
        {immediate: true},
    );

    let inputTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleProseRefresh = (): void => {
        if (!active.value) return;
        clearTimeout(inputTimer);
        inputTimer = setTimeout(() => {
            proseTick.value += 1;
        }, 350);
    };
    const onProseInput = (event: Event): void => {
        if (!active.value) return;
        const target = event.target;
        if (target instanceof Element && target.closest(".ProseMirror") !== null) {
            scheduleProseRefresh();
        }
    };
    if (typeof document !== "undefined") {
        document.addEventListener("input", onProseInput, true);
        // 同步观察 ProseMirror 文本/结构变更，覆盖 Ctrl+Z 撤回、AI 写稿或内联 AI 采纳等非原生 input 事务；离开页签即停。
        let proseObserver: MutationObserver | null = null;
        const stopObserver = (): void => {
            proseObserver?.disconnect();
            proseObserver = null;
        };
        const syncObserver = (): void => {
            stopObserver();
            if (!active.value || typeof MutationObserver !== "function") return;
            const targets = document.querySelectorAll(".ProseMirror");
            if (targets.length === 0) return;
            proseObserver = new MutationObserver((records) => {
                // 仅在字符数据或真实文本段落节点增删时刷新，忽略纯装饰/属性变更。
                const textChanged = records.some((record) => record.type === "characterData" || record.addedNodes.length > 0 || record.removedNodes.length > 0);
                if (textChanged) scheduleProseRefresh();
            });
            for (const target of targets) {
                proseObserver.observe(target, {subtree: true, childList: true, characterData: true});
            }
        };
        watch(() => [active.value, chapterId.value] as const, () => syncObserver(), {immediate: true, flush: "post"});
        onScopeDispose(() => {
            clearTimeout(inputTimer);
            stopObserver();
            document.removeEventListener("input", onProseInput, true);
        });
    }

    const data = computed<ChapterCanonData | null>(() => {
        const current = loaded.value;
        if (current === null) return null;
        const snap = beatsStore.snapshot.value;
        return buildChapterCanonView({
            chapter: current.chapter,
            entries: current.payload.items,
            types: current.payload.types,
            proseText: proseText.value,
            rules: source?.nameRules?.() ?? DEFAULT_NAME_RULES,
            changes: snap?.changes ?? [],
            tellings: snap?.tellings ?? [],
            recordsByKind: snap?.recordsByKind ?? {},
            draftText: draftText.value,
            presentPeople: presentPeople.value,
            text,
        });
    });

    return {
        data,
        phase,
        held,
        retry: () => {
            if (phase.value === "failed") phase.value = "reading";
            attempt.value += 1;
        },
        refreshProse: () => {
            proseTick.value += 1;
        },
    };
}
