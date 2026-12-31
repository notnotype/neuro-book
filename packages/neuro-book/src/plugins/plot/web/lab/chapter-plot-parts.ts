/**
 * “本章剧情”四页各零件的运行期属性：条目、名册与读取结果是产品自己的代码从《星瑕》第 87 章的样本算的，带 `Map` 与函数，写不成场景的
 * JSON 输入。场景只登记能在 Lab 里改的那些。
 */
import {computed, shallowRef} from "vue";

import {EMPTY_CHAPTER_DRAFT} from "../../shared/chapter-draft";
import type {ChapterDraft} from "../../shared/chapter-draft";
import {chapterSeeds} from "../beats/chapter-seeds";
import type {DraftSlot} from "../beats/chapter-draft-store";
import type {ChapterItem, KnownName} from "../beats/chapter-items";
import {relationsAmong, sealsOf} from "../beats/chapter-people";
import type {PersonRead, PlotPerson} from "../beats/chapter-people";
import type {PeopleReads, SeedReads} from "../beats/chapter-plot-reads";
import {patchLook} from "../beats/item-patch";
import type {PatchLook} from "../beats/item-patch";
import {noteCards} from "../beats/chapter-outline-view";
import type {NoteDraft} from "../beats/chapter-cheat-session";
import {useOutlineNotes} from "../beats/use-outline-notes";
import type {PlotText} from "../text";
import {ABOUT, CHANGES, knowingOf, LEDGER, OUTLINE, PEOPLE, SECRETS, XINGXIA_CHAPTER} from "./xingxia-sample";

const names: Readonly<Record<string, string>> = {...PEOPLE, ...Object.fromEntries([...SECRETS, ...LEDGER].map((item) => [item.id, item.name]))};
const seals = sealsOf(Object.entries(PEOPLE).map(([id, name]) => ({id, name})));
const people: ReadonlyMap<string, PlotPerson> = new Map(Object.entries(PEOPLE).map(([id, name], tint) => [id, {id, name, seal: seals.get(id)!, tint, hue: null}]));
const known: readonly KnownName[] = [
    ...Object.entries(PEOPLE).map(([entry, word]) => ({word, entry, kind: "person" as const})),
    {word: "旧钟楼", entry: "tower", kind: "entry"},
    {word: "账本", entry: "k-key", kind: "secret"},
    {word: "小瓶", entry: "f-bottle", kind: "seed"},
];
const person = (id: string) => ({id, name: PEOPLE[id]!});
const item = (beatId: string, text: string, over: Partial<ChapterItem> = {}): ChapterItem => ({beatId, tellingId: `${beatId}-t1`, text, state: "planned", retired: false, stuck: false, spot: null, cast: [], causes: [], effects: [], patches: [], marks: [], scene: "雨夜钟楼", pov: null, hub: false, keyed: false, ...over});
const ITEMS: readonly ChapterItem[] = [
    item("x-box", "星瑾暴雨夜独闯旧钟楼，在二层樟木箱翻出旧账本", {state: "written", cast: [person("jin")], causes: [{beatId: "x-letter", text: "星瑾收到没有署名的信", chapter: "86", here: false}], effects: [{beatId: "x-filter", text: "星瑕赶到阻拦", chapter: XINGXIA_CHAPTER, here: true}]}),
    item("x-filter", "星瑕赶到阻拦，滤镜因魔力透支短暂泛起水面波纹", {hub: true, cast: [person("xia"), person("jin")], causes: [{beatId: "x-box", text: "星瑾翻出旧账本", chapter: XINGXIA_CHAPTER, here: true}], effects: [{beatId: "x-bottle", text: "小瓶滑落石阶", chapter: XINGXIA_CHAPTER, here: true}]}),
    item("x-bottle", "残破小瓶滑落石阶，显露出星芒刻痕与母亲松脂封蜡", {cast: [person("xia"), person("jin")], marks: [{kind: "seed", id: "f-bottle", name: "残破小瓶的星芒刻痕", role: "payoff"}, {kind: "secret", id: "k-key", name: "账本里的密钥"}], causes: [{beatId: "x-filter", text: "星瑕赶到阻拦", chapter: XINGXIA_CHAPTER, here: true}]}),
    item("x-hui", "彗自顶梁现身解围，抛出缺失第 7 页在城南老当铺的线索", {state: "lost", cast: [person("hui")], effects: [{beatId: "x-pawn", text: "三人去老当铺", chapter: null, here: false}]}),
];
const PAGE = {version: 1, inputDigest: "lab"} as const;

/** 改了设定的那几处要翻译端口，由夹具在 setup 里给。 */
function patches(text: PlotText): ReadonlyMap<string, readonly PatchLook[]> {
    return new Map(CHANGES.map((change) => [change.change, change.patches.map((patch) => patchLook(patch, (id) => names[id] ?? null, text))]));
}
const base = {names: known, people} as const;
/** 注释写在一拍、一场、整章上各一条，一条写到了不能给写手的，一条挂的拍已经删了。 */
const NOTED = {
    ...OUTLINE,
    groups: OUTLINE.groups.map((group, at) => (at > 0 ? group : {
        ...group,
        notes: [{id: "n-scene", text: "这段别写吵架，声音压平才更扎人；收尾带一眼小瓶。", origin: {kind: "scene" as const, title: group.title, beats: []}, moved: false}],
        beats: group.beats.map((beat) => (beat.beat !== "x-bottle" ? beat : {...beat, notes: [{id: "n-beat", text: "账本里的密钥这里绝不点破，星瑾只当是记账的数字。", origin: {kind: "beat" as const, title: null, beats: [{beat: beat.beat, text: beat.text}]}, moved: false}]})),
    })),
    notes: [{id: "n-chapter", text: "整章雨声不断，对话压短。", origin: {kind: "chapter" as const, title: null, beats: []}, moved: false}],
    unplaced: [{id: "n-lost", text: "钟停的那一下留半行白。", origin: {kind: "beat" as const, title: null, beats: [{beat: "x-clock", text: "钟停在十一点五十九分"}]}, why: "deleted" as const}],
};
const WITHHELD = [{note: "n-beat", reason: "name" as const, entries: ["k-key"]}];
const noted = {writing: {"87/chapter": {chapter: XINGXIA_CHAPTER, on: {kind: "chapter"}, edit: null, text: "写到一半"}}, clash: {"n-chapter": {chapter: XINGXIA_CHAPTER, on: {kind: "chapter"}, edit: {id: "n-chapter", seen: "整章雨声不断，对话压短。"}, text: "整章雨声不断。", theirs: "整章雨声渐小，对话压短。"}}} satisfies Readonly<Record<string, Readonly<Record<string, NoteDraft>>>>;
/** 在 setup 里建：写得了、改得了，存的时候说样本不写进作品。 */
function notesOf(text: PlotText, scene: string) {
    const outline = scene.startsWith("notes") ? NOTED : OUTLINE;
    const notes = useOutlineNotes({
        session: {notes: shallowRef<Readonly<Record<string, NoteDraft>>>(scene === "notes-writing" ? noted.writing : scene === "notes-clash" ? noted.clash : {})},
        chapterId: computed(() => XINGXIA_CHAPTER), blocked: computed(() => null), outline: () => null, text,
        write: () => Promise.resolve({ok: false, reason: "世界服务还没启动"}),
    });
    return {outline, notes, cards: noteCards({...outline, withheld: WITHHELD}, {text, wordsOf: (id) => (id === "k-key" ? ["账本里的密钥", "密钥"] : [names[id] ?? id])})};
}
const DOCKS: Readonly<Record<string, Partial<DraftSlot>>> = {
    failed: {saving: "failed", failure: {code: "unavailable"}, saved: false},
    unreadable: {phase: "unreadable"},
    conflict: {saving: "conflict", saved: false},
};

export const chapterPlotParts = {
    row: (text: PlotText) => ({...base, item: ITEMS[2]!, patches: patches(text).get("x-bottle")!, chapterLabel: (chapter: string) => `第${chapter}章`, menu: [{id: "edit", label: "改这句"}, {id: "next", label: "挪到下一章"}]}),
    list: (text: PlotText) => ({...base, items: ITEMS, patches: patches(text), quotes: new Map([["x-bottle", "小瓶滚下去，露出刻痕"]]), chapterLabel: (chapter: string) => `第${chapter}章`}),
    draft: () => base,
    outline: (text: PlotText, scene: string) => ({
        ...notesOf(text, scene), people, items: ITEMS, avoid: ["父母的事先别说破"], lit: new Set(scene === "touched" ? ["x-bottle"] : []),
        nameOf: (id: string) => names[id] ?? null, chapterNo: (chapter: string) => chapter, chapterLabel: (chapter: string) => `第${chapter}章`,
    }),
    notes: (text: PlotText, scene: string) => {
        const {notes, cards} = notesOf(text, scene);
        return {notes, cards: ["n-chapter", "n-lost"].map((id) => cards.get(id)!), fresh: notes.open.value.filter((draft) => draft.edit === null), at: "outline"};
    },
    head: () => ({chapterId: XINGXIA_CHAPTER, items: [{id: "previous", label: "上一章"}, {id: "next", label: "下一章"}]}),
    clash: () => {
        const mine: ChapterDraft = {...EMPTY_CHAPTER_DRAFT, text: "雨夜，星瑾自己上了旧钟楼，翻出那本旧账本。\n星瑕赶过去拦。"};
        return {mine, theirs: {...mine, text: mine.text.replace("自己上了", "跟着彗上了"), target: 3000}};
    },
    dock: (scene: string) => {
        const slot: DraftSlot = {phase: "ready", draft: {...EMPTY_CHAPTER_DRAFT, text: "雨夜，星瑾自己上了旧钟楼。"}, saving: "idle", failure: null, saved: true, theirs: null, wants: "", avoid: [], leaf: null, caret: null, ...DOCKS[scene]};
        return {drafts: {slot: () => slot, flush: () => Promise.resolve(), open: () => Promise.resolve()}, chapterId: XINGXIA_CHAPTER, reason: () => "世界服务还没启动"};
    },
    meta: () => ({saveAvoid: () => Promise.resolve(null)}),
    map: (count: 2 | 3 | 5) => {
        const reads = readsOf(count);
        return {people: reads.map((read) => people.get(read.id) ?? {id: read.id, name: read.id, seal: read.id.slice(-1), tint: 3, hue: null}), relations: relationsAmong(reads)};
    },
    people: (kind: "three" | "two" | "none") => {
        const present = kind === "none" ? [] : kind === "two" ? ["xia", "jin"] : ["xia", "jin", "hui"];
        const data = {
            secrets: {
                ...PAGE,
                items: SECRETS.map((secret) => ({
                    point: secret.id, secrecy: "secret", subject: null, people: Object.fromEntries(Object.entries(secret.people).map(([id, [degree, belief]]) => [id, {degree, belief: belief ?? null}])),
                    others: [], othersTotal: 0, reader: {degree: secret.reader, suspects: null, knows: null}, reveals: [], decisions: [], guards: secret.guarded === true ? [{id: "d-guard"}] : [], plansMore: 0,
                })),
                counts: {all: SECRETS.length, readerOnly: 0, readerUnaware: 1, noPlan: 0}, candidates: Object.keys(PEOPLE), main: Object.keys(PEOPLE), people: present,
                names: Object.fromEntries(Object.entries(names).map(([id, name]) => [id, {name}])),
            } as unknown as PeopleReads["secrets"],
            main: Object.keys(PEOPLE),
            aims: new Map(Object.entries(ABOUT).map(([id, about]) => [id, about.goals[0]!.name])),
            candidates: Object.keys(PEOPLE).map(person),
            reads: readsOf(3).filter((read) => present.includes(read.id)),
            columns: present,
        } satisfies PeopleReads;
        return {data, people, present, itemsOf: (id: string) => ITEMS.filter((entry) => entry.cast.some((member) => member.id === id)).length};
    },
    seeds: (empty: boolean) => {
        const data: SeedReads = {seeds: empty ? {here: [], others: [], silent: []} : chapterSeeds(XINGXIA_CHAPTER, LEDGER, {}), decisions: [], guards: empty ? [] : [{key: "g", kind: "guard", title: "三年前东区汇款的来路", detail: "第 90 章以前不能说破"}]};
        return {data, saveWants: () => Promise.resolve(null), chapterNo: (chapter: string) => chapter, chapterTitle: (chapter: string) => `第 ${chapter} 章`};
    },
};

/** 五个人的图另添两个只和星瑕有来往的人。 */
function readsOf(count: 2 | 3 | 5): readonly PersonRead[] {
    const three = Object.keys(PEOPLE).map((id): PersonRead => ({id, ...ABOUT[id]!, knowing: knowingOf(id)}));
    if (count <= 3) return three.slice(0, count);
    const extra = ["班主任", "掌柜"].map((id): PersonRead => ({id, goals: [], attitudes: [{object: "xia", 态度: "看着她长大", notReduced: false, 起因: null, 称呼: "星瑕同学", 关系: null, 备注: null}], knowing: []}));
    return [...three, ...extra];
}
