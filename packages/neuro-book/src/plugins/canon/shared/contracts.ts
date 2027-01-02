/**
 * `nbook.canon` 对外的合同：世界服务的远程合同、浏览器侧的服务键、贡献点与预算（docs/specs/canon/project.md 的方法表、
 * 事件与输出 18）。
 *
 * - 世界的语义在 `@notnotype/nb-canon` 的 `WorldService`；远程合同只是把它的方法搬到链路上。读取结果与写入结果的形状
 *   由 nb-canon 的类型给出，链路上不再逐字段核对（`Type.Unknown()`）：提供方就是这份代码，输入才是要核对的边界。
 * - 业务失败都以一个业务失败码 `canon` 返回，详情是 nb-canon 的失败对象（`{code, ...}`）：失败码有几十个，其中
 *   `too-large` 等与路由层的码同名，不能逐个声明成业务失败码。
 */

import {RPC_MAX_MESSAGE_BYTES} from "@notnotype/nb-host/socket";
import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {ActorSchema, AddressSchema, AuthorizationSchema, EntryEditsSchema, ObjectRefSchema, PointSchema, ReadPositionSchema, StatementSchema, WriteRequestSchema} from "@notnotype/nb-canon/schema";
import type {BinderNode, CanonReadView, ChapterItem, ComponentType, DecisionView, EditRoute, FieldDeclaration, OriginStep, Point, TreeItem, TreeItemAt, DiagnosticCompute, EntryView, LineSummary, NeededAuthorization, ObjectRef, PendingPage, PluginRecord, PreviewTime, PreviewWhen, ReadPosition, ReadStamp, Revision, StoryChange, Suggestion, TellingItem, TextBlocksRead, TimelineRow, TimeProblems, TimeRepairRow, ViewDenial, ViewedReads, ViewGrant, WriteRequest} from "@notnotype/nb-canon/schema";
import type {Text} from "@notnotype/nb-ui/text";
import type {RegisteredTag, TagRegistryDiagnostic} from "@notnotype/nb-canon/grammar";
import type {Calendar, DayOne, FuzzyTable} from "@notnotype/nb-time";
import {Type} from "typebox";
import type {Static} from "typebox";

import type {CanonReads} from "./reads";

export {BUILTIN_COMPONENTS, CANON_COMPONENTS_POINT, CANON_DIAGNOSTICS_POINT, CANON_MARKS_POINT, CANON_RECORDS_POINT, ORG_MAIN_PRESET, PERSON_COMPONENT, PERSON_MAIN_PRESET, REL_COMPONENT} from "./components";
// 作者界面的贡献点（author-ui.md 输出 1、36，tags.md 的视图标签）：别的插件交界面时从这里取 id（跨插件只引对方的 shared/contracts.ts）。
export {CANON_ENTRY_TABS_POINT} from "./entry-tabs";
export {CANON_TAG_VIEWS_POINT, CANON_TAGS_POINT} from "./tags";
export type {TagContribution} from "./tags";
// 条目种类的贡献点（author-ui.md 输入一节）：别的插件给一个种类追加默认的模块时用。
export {CANON_ENTRY_KINDS_POINT, ENTRY_KINDS, hiddenEntryKinds} from "./entry-kinds";
export type {EntryKindDeclaration} from "./entry-kinds";
// 正文设定词索引与规则设置：本章剧情“设定”页签与正文设定词标记共用同一套匹配口径。
export {buildNameIndex} from "./name-index";
export type {NamedEntry as CanonNamedEntry, NameHit as CanonNameHit, NameIndex as CanonNameIndex, NameRules as CanonNameRules} from "./name-index";
export {NAME_KINDS, nameKindOf, nameSettings} from "./name-marks";
export type {NameKind as CanonNameKind} from "./name-marks";

/** 打开一个条目的条目页（canon/author-ui.md 的命令表）；别的插件的界面点名字时执行它。 */
export const OPEN_ENTRY_COMMAND = "nbook.canon.open-entry";
/** 打开某一章正文文件（canon/author-ui.md 公开命令）；找不到正文文件时返回 `{opened: false, reason: "no-file"}`。 */
export const CANON_OPEN_CHAPTER_COMMAND = "nbook.canon.open-chapter";
/** 新建一章并打开它（canon/author-ui.md 的命令表）；欢迎页的“新建章节”与命令面板都执行它。 */
export const CANON_NEW_CHAPTER_COMMAND = "nbook.canon.new-chapter";
/**
 * 侧栏容器“故事”的 id（author-ui.md 输出 1）：上节“剧情”（`nbook.plot.nav`）与下节“设定”（`nbook.canon.entries`）的声明写 `container` 指向它。
 * 声明在本插件的描述里：剧情插件没启用时容器照样在，里面只有“设定”。
 */
export const STORY_VIEW_CONTAINER = "nbook.story";
/** 侧栏“设定”视图的 id。 */
export const CANON_ENTRIES_VIEW_ID = "nbook.canon.entries";
/** 侧栏“章节”视图的 id（目录：卷与章，点一章打开正文）。 */
export const CANON_CHAPTERS_VIEW_ID = "nbook.canon.chapters";
export type {EntryTabDeclaration} from "./entry-tabs";
export type {ComponentContribution} from "./components";
// 主线的 id 与剧情线选项：剧情插件的页面按它们写“在哪条线”。
export {MAIN_LINE} from "./reads";
export type {LineOption} from "./reads";

/** 请求与读取结果经 JSON 编码后的上限：远程消息上限减 64 KiB，留给帧包络（输出 18）。 */
export const CANON_BUDGET_BYTES = RPC_MAX_MESSAGE_BYTES - 64 * 1024;

/**
 * `renderSource` 一次肯渲染的源文字长度（canon.rendering 输出 16），按 `String.length` 算（UTF-16 码元，基本平面以外的字算
 * 两个）。两条理由，都用内核真实的渲染量过（5 万字符）：
 *
 * - 结果要放得进一次读取的预算（`CANON_BUDGET_BYTES`，960 KiB）：渲染结果每个字符占 3 到 16 字节，最费的是一句一段的短
 *   段落，5 万字符约 780 KiB。
 * - 项目进程渲染时做不了别的，而预览是作者每停顿一下就读一次：带字段的正文约 0.16 秒，满篇都是字段的约 0.4 秒，长段落
 *   的纯文字约 0.03 秒。
 *
 * 只管长度，不管结构：一个字一段这类极端的写法，不到这个长度结果就超预算，照 `too-large` 回。
 */
export const RENDER_SOURCE_MAX = 50_000;

/** `time` 查 `calendar` 的回答：完整的历法、第 1 天、词表与它们从哪来（time.md 输出 8）。 */
export interface CalendarAnswer {
    readonly calendar: Calendar;
    readonly dayOne?: DayOne;
    readonly words: FuzzyTable["words"];
    readonly approx: FuzzyTable["approx"];
    /** 作品设置里的；设置里的不合法、接着用上一份的；作品没设、用内置公历的。 */
    readonly source: "settings" | "previous" | "builtin";
}

/** 时间的回答按查询分好几种，合同里不逐种写类型；只要历法的调用方用它认出来，别的回答给 null。 */
export function calendarAnswerOf(answer: Readonly<Record<string, unknown>>): CalendarAnswer | null {
    return answer.kind === "calendar" && answer.calendar !== undefined ? (answer as unknown as CalendarAnswer) : null;
}

/** 远程调用原样的结果：业务失败的码是 `canon`、详情是 nb-canon 的失败对象；别的码是路由层的失败。 */
export type RemoteRaw = {readonly ok: true; readonly value: unknown} | {readonly ok: false; readonly code: string; readonly detail?: unknown; readonly cause?: unknown};

/** 远程结果换回 `CanonResult`：业务失败换回 nb-canon 的失败对象，路由层的失败给出原码、说明与原因。浏览器与服务端的调用方共用。 */
export function fromRemote<T>(result: RemoteRaw): CanonResult<T> {
    if (result.ok) return {ok: true, value: result.value as T};
    if (result.code === "canon") return {ok: false, failure: result.detail as CanonFailure};
    return {ok: false, failure: {code: result.code, ...(result.detail === undefined ? {} : {detail: result.detail}), ...(result.cause === undefined ? {} : {cause: result.cause})}};
}

/** 经 JSON 编码后的 UTF-8 字节数；浏览器发出前、世界服务回结果前用同一个算法。 */
export function encodedBytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).length;
}

const Mode = Type.Union([Type.Literal("actual"), Type.Literal("planned")]);
const Token = Type.Optional(Type.String());
const Cursor = Type.Optional(Type.String());
const Limit = Type.Optional(Type.Integer({minimum: 1, maximum: 500}));
const Read = Type.Object({value: Type.Unknown(), version: Type.Integer()});
/** 浏览器界面确认元数据（revisions.md 输出 21）：仅 `RemoteConsumer.location === "browser"` 可用，与显式 `authorizations` 互斥。 */
const AuthorConfirmSchema = Type.Object({
    previewVersion: Type.Integer({minimum: 0}),
    quote: Type.Optional(Type.String()),
    id: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
export type AuthorConfirm = Static<typeof AuthorConfirmSchema>;
/**
 * 视图令牌（输出 24）：带了它，`entry`、`render`、`lookup`、`presence`、`changes`、`tellings` 只看得到上限之前的；
 * 别的方法带它一律 `view-denied`。所以每个方法都收这一项，由实现按方法表决定。
 */
const View = Type.Optional(Type.String());
/** 按历法写的日期（canon.time 输入表的 `date`，只含日期本身）。 */
const DatePartsSchema = Type.Object({era: Type.Optional(Type.String()), year: Type.Integer(), month: Type.Optional(Type.String()), day: Type.Optional(Type.Integer()), period: Type.Optional(Type.String()), hour: Type.Optional(Type.Integer()), minute: Type.Optional(Type.Integer())}, {additionalProperties: false});
const TimeQuerySchema = Type.Union([
    Type.Object({kind: Type.Literal("event"), change: Type.String()}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("chapter"), chapter: Type.String()}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("during"), from: DatePartsSchema, to: DatePartsSchema}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("between"), a: Type.String(), b: Type.String()}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("age"), who: Type.String(), at: Type.String()}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("browse"), era: Type.Optional(Type.String({minLength: 1})), year: Type.Optional(Type.Integer()), month: Type.Optional(Type.Integer({minimum: 0}))}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("calendar")}, {additionalProperties: false}),
]);
const ChapterRange = {from: Type.Optional(Type.String()), to: Type.Optional(Type.String())};
/** 在场的一端：章（`from` 取它的开头、`to` 取它的末尾）或先后上的点（canon.model 输出 29）。 */
const ChapterOrPoint = Type.Union([Type.String(), PointSchema]);
const TellingPositionSchema = Type.Union([
    Type.Object({chapter: Type.String(), paragraph: Type.Integer({minimum: 1})}),
    Type.Object({chapter: Type.String(), edge: Type.Union([Type.Literal("start"), Type.Literal("end")])}),
]);
const Out = Type.Unknown();
/** 就地改、记一笔、语义档的记一笔的输入；写入与它们的预览（`previewEdit`）共用，两边的字段才不会各写各的。 */
const EditFields = {
    requestId: Type.String({minLength: 1}),
    by: ActorSchema,
    position: ReadPositionSchema,
    at: AddressSchema,
    value: Type.Unknown(),
    read: Read,
    intent: Type.Optional(Type.Union([Type.Literal("creative"), Type.Literal("story")])),
    title: Type.Optional(Type.String()),
};
const DeltaFields = {requestId: Type.String({minLength: 1}), by: ActorSchema, position: ReadPositionSchema, at: AddressSchema, delta: Type.Number(), reason: Type.String(), read: Read};
const NoteFields = {requestId: Type.String({minLength: 1}), by: ActorSchema, position: ReadPositionSchema, at: AddressSchema, text: Type.String({minLength: 1}), read: Read};

/** 失败的详情：nb-canon 的失败对象。 */
const FailureSchema = Type.Object({code: Type.String()});
const errors = {canon: FailureSchema};

const methods = {
    status: {input: Type.Object({}), output: Out, effect: "read", errors},
    /** 带视图令牌时 `position` 可以不写，读到上限为止。 */
    entry: {input: Type.Object({id: Type.String(), position: Type.Optional(ReadPositionSchema), mode: Mode, withOrigins: Type.Optional(Type.Boolean()), withChangedAt: Type.Optional(Type.Boolean()), view: View}), output: Out, effect: "read", errors},
    /** 主文字的每一块能怎么改（canon.project 的 `textBlocks`）；只按实际模式读，不收视图令牌（作者界面按块编辑用）。 */
    textBlocks: {input: Type.Object({id: Type.String(), position: Type.Optional(ReadPositionSchema)}), output: Out, effect: "read", errors},
    /** 给了 `position` 时每项另带这个位置上的名字、出场与本体（输出 30）；`mode` 缺省实际模式；`excludeKinds` 隐藏匹配种类并提升可见子孙。 */
    tree: {input: Type.Object({parent: Type.Union([Type.String(), Type.Null()]), position: Type.Optional(ReadPositionSchema), mode: Type.Optional(Mode), excludeKinds: Type.Optional(Type.Array(Type.String(), {maxItems: 50})), cursor: Cursor, limit: Limit, view: View}), output: Out, effect: "read", errors},
    /** 一个地址的来历的一页，从最近一步往前（canon.model 输出 37）；带视图令牌拒。 */
    origins: {input: Type.Object({at: AddressSchema, position: Type.Optional(ReadPositionSchema), mode: Mode, cursor: Cursor, limit: Limit, view: View}), output: Out, effect: "read", errors},
    /**
     * 读取位置换算成先后上的点（canon.project 方法表 `pointAt`，canon.model 输出 44、45）：作者界面把“第 N 章开头”存成条目的出场点时用。
     * 与模式无关；带视图令牌一律拒（点会说出先后，不属于视图里能问的）。
     */
    pointAt: {input: Type.Object({position: ReadPositionSchema, view: View}), output: Out, effect: "read", errors},
    lookup: {input: Type.Object({names: Type.Array(Type.String(), {maxItems: 200}), position: Type.Optional(ReadPositionSchema), view: View}), output: Out, effect: "read", errors},
    /**
     * 按名字或别名的片段找条目（project.md 的 `findEntries`）：引用的选择器与 Agent 查名字的兜底用。带视图令牌一律拒（防剧透的
     * 视图下不让枚举名字）。
     */
    findEntries: {
        input: Type.Object({query: Type.String({maxLength: 200}), kinds: Type.Optional(Type.Array(Type.String(), {maxItems: 50})), types: Type.Optional(Type.Array(Type.String(), {maxItems: 50})), position: Type.Optional(ReadPositionSchema), cursor: Cursor, limit: Limit, view: View}),
        output: Out,
        effect: "read",
        errors,
    },
    /**
     * 一次读一批条目（project.md 的 `entries`）：Agent 的代码按批读用。带视图令牌一律拒（一次给全部条目的字段与主文字，不开绕过防剧透的
     * 路）。一页超过消息预算时减半条数重取（同别的分页读取）。
     */
    entries: {
        input: Type.Object({
            name: Type.Optional(Type.String({maxLength: 200})),
            kinds: Type.Optional(Type.Array(Type.String(), {maxItems: 50})),
            types: Type.Optional(Type.Array(Type.String(), {maxItems: 50})),
            under: Type.Optional(Type.String()),
            include: Type.Optional(Type.Object({fields: Type.Optional(Type.Boolean()), text: Type.Optional(Type.Boolean())})),
            position: Type.Optional(ReadPositionSchema),
            mode: Type.Optional(Mode),
            cursor: Cursor,
            limit: Limit,
            view: View,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    /**
     * 哪些条目在这个位置上经一个字段指向这个条目（project.md 的 `referrers`）：作者界面的反查块用（author-ui 输出 60）。带视图令牌一律拒
     * （同 `findEntries`：列出名字）。
     */
    referrers: {
        input: Type.Object({entry: Type.String(), via: Type.String({maxLength: 200}), detail: Type.Optional(Type.String({maxLength: 200})), position: Type.Optional(ReadPositionSchema), mode: Type.Optional(Mode), cursor: Cursor, limit: Limit, view: View}),
        output: Out,
        effect: "read",
        errors,
    },
    /** 一个条目现在被用在多少处（project.md 的 `usage`）：删除的确认框用。带视图令牌一律拒（数目会透露还没讲到的事）。 */
    usage: {
        input: Type.Object({entry: Type.String(), view: View}),
        output: Out,
        effect: "read",
        errors,
    },
    changes: {
        input: Type.Object({
            filter: Type.Optional(Type.Object({
                chapter: Type.Optional(Type.String()),
                entry: Type.Optional(Type.String()),
                /** 只列有改动落在这个命名空间下的；给了 `entry` 时只算这个条目上的改动（project.md 方法表 `changes`）。 */
                namespace: Type.Optional(Type.String()),
                status: Type.Optional(Type.Union([Type.Literal("active"), Type.Literal("held"), Type.Literal("undone")])),
                nature: Type.Optional(Type.Union([Type.Literal("event"), Type.Literal("narration")])),
                /** 确定度（定了是 `settled`、设想是 `idea`）、是否已记账、有没有先后键（project.md 输出 37）。 */
                certainty: Type.Optional(Type.Union([Type.Literal("settled"), Type.Literal("idea")])),
                booked: Type.Optional(Type.Boolean()),
                ordered: Type.Optional(Type.Boolean()),
                /** 讲述：`none` 没有正文或细纲讲述、`unwritten` 有讲述但没写、`written` 写了（model.md 输出 46）。 */
                told: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("unwritten"), Type.Literal("written")])),
                /** 只列落选的备选（`true`）或只列没落选的（`false`；model.md 输出 48）。 */
                discarded: Type.Optional(Type.Boolean()),
                /** 安放在哪条世界线；只列某条线视图里的；先后的范围（变更 id，按先后键，`after` 不含、`through` 含）；套没套上按哪条线算（缺省当前线）。 */
                placedOn: Type.Optional(Type.String()),
                inView: Type.Optional(Type.String()),
                range: Type.Optional(Type.Object({after: Type.Optional(Type.String()), through: Type.Optional(Type.String())}, {additionalProperties: false})),
                worldline: Type.Optional(Type.String()),
                /** 只列安放在这个读取位置之前的；`desc` 从新到旧（project.md 输出 31）。 */
                before: Type.Optional(Type.Object({position: ReadPositionSchema, mode: Mode}, {additionalProperties: false})),
                order: Type.Optional(Type.Union([Type.Literal("asc"), Type.Literal("desc")])),
            }, {additionalProperties: false})),
            cursor: Cursor,
            limit: Limit,
            view: View,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    tellings: {
        input: Type.Object({
            filter: Type.Optional(Type.Object({...ChapterRange, entry: Type.Optional(Type.String()), effective: Type.Optional(Type.Boolean()), until: Type.Optional(TellingPositionSchema), mark: Type.Optional(Type.String()), line: Type.Optional(Type.String())}, {additionalProperties: false})),
            cursor: Cursor,
            limit: Limit,
            view: View,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    /** 时间的查询（canon.time 输出 8）：带视图令牌时只用上限之前的事（输出 15）；一段时间里的事分页。 */
    time: {
        input: Type.Object({query: TimeQuerySchema, mode: Type.Optional(Mode), line: Type.Optional(Type.String()), cursor: Cursor, limit: Limit, view: View}),
        output: Out,
        effect: "read",
        errors,
    },
    /** 整条线的时间（canon.time 输出 21）：每一拍的起止、第几天、岁数与涉及的待处理；整条线的待处理只在第一页给。带视图令牌拒绝。 */
    timeline: {
        input: Type.Object({line: Type.Optional(Type.String()), mode: Type.Optional(Mode), who: Type.Optional(Type.Array(Type.String(), {maxItems: 20})), cursor: Cursor, limit: Limit, view: View}),
        output: Out,
        effect: "read",
        errors,
    },
    /** 某一拍的说法换成 `when` 会落在哪、多出与消失哪些时间待处理（canon.time 输出 22）；不写世界。 */
    previewWhen: {input: Type.Object({change: Type.String(), when: Type.Array(StatementSchema, {maxItems: 50}), line: Type.Optional(Type.String()), mode: Type.Optional(Mode), view: View}), output: Out, effect: "read", errors},
    /** 几条说法各自改成多少能解开打架（canon.time 输出 23）。 */
    timeRepairs: {input: Type.Object({statements: Type.Array(Type.String(), {maxItems: 50}), line: Type.Optional(Type.String()), mode: Type.Optional(Mode), view: View}), output: Out, effect: "read", errors},
    /** 换一份历法、词表与第 1 天会怎样（canon.time 输出 24）：三项都按作品设置里的写法给，缺省或 null 是没填；不保存。 */
    previewTime: {input: Type.Object({calendar: Type.Optional(Type.Unknown()), fuzzy: Type.Optional(Type.Unknown()), dayOne: Type.Optional(Type.Unknown()), mode: Type.Optional(Mode), view: View}), output: Out, effect: "read", errors},
    presence: {
        input: Type.Object({person: Type.String(), filter: Type.Optional(Type.Object({from: Type.Optional(ChapterOrPoint), to: Type.Optional(ChapterOrPoint), mode: Type.Optional(Mode), line: Type.Optional(Type.String())}, {additionalProperties: false})), cursor: Cursor, limit: Limit, view: View}),
        output: Out,
        effect: "read",
        errors,
    },
    object: {input: Type.Object({ref: ObjectRefSchema, view: View}), output: Out, effect: "read", errors},
    /** 一个种类的插件记录（canon.project 方法表 `records`、canon.model 输出 47）：不含已删除的，`includeDeleted` 为真时含；带视图令牌拒绝。 */
    records: {input: Type.Object({kind: Type.String(), includeDeleted: Type.Optional(Type.Boolean()), cursor: Cursor, limit: Limit, view: View}), output: Out, effect: "read", errors},
    /** 世界线的树（canon.project 方法表 `lines`）：每条线的定义、两种模式下存不存在、能不能建、是否已建。 */
    lines: {input: Type.Object({}), output: Out, effect: "read", errors},
    pending: {input: Type.Object({position: Type.Optional(ReadPositionSchema), mode: Type.Optional(Mode), group: Type.Optional(Type.Union([Type.Literal("pending"), Type.Literal("hints"), Type.Literal("handled")])), cursor: Cursor, limit: Limit, view: View}), output: Out, effect: "read", errors},
    decisions: {
        input: Type.Object({
            status: Type.Optional(Type.Union([Type.Literal("pending"), Type.Literal("decided"), Type.Literal("superseded"), Type.Literal("dropped")])),
            about: Type.Optional(Type.Union([ObjectRefSchema, Type.Object({kind: Type.Literal("chapter"), id: Type.String()})])),
            cursor: Cursor,
            limit: Limit,
            view: View,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    suggestions: {input: Type.Object({status: Type.Optional(Type.Union([Type.Literal("open"), Type.Literal("applied"), Type.Literal("declined")])), cursor: Cursor, limit: Limit, view: View}), output: Out, effect: "read", errors},
    revisions: {
        input: Type.Object({
            filter: Type.Optional(Type.Object({
                chapter: Type.Optional(Type.String()),
                entry: Type.Optional(Type.String()),
                by: Type.Optional(Type.Union([Type.Literal("author"), Type.Literal("agent"), Type.Literal("task"), Type.Literal("system")])),
            }, {additionalProperties: false})),
            cursor: Cursor,
            limit: Limit,
            view: View,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    /** 一次修订的全部（project.md 输出 29）；带视图令牌拒。 */
    revision: {input: Type.Object({id: Type.String(), view: View}), output: Out, effect: "read", errors},
    /** 章表（输出 28）；带视图令牌时只到位置上限所在的章。 */
    chapters: {input: Type.Object({view: View}), output: Out, effect: "read", errors},
    /** 登记的 Component 类型与字段声明（canon.components 输出 21）；带不带视图令牌一样。 */
    components: {input: Type.Object({view: View}), output: Out, effect: "read", errors},
    /** 登记的标签：声明、登记表的诊断与摘要，带读取戳（canon.tags“输入与前置条件”）；带不带视图令牌一样。 */
    tags: {input: Type.Object({view: View}), output: Out, effect: "read", errors},
    /** 渲染条目的主文字（canon.rendering 输出 7、8）；`block` 只渲染那一块，给 Agent 的那一块另带存下的源文（`source`）。 */
    render: {input: Type.Object({entry: Type.String(), position: Type.Optional(ReadPositionSchema), mode: Mode, audience: Type.Union([Type.Literal("author"), Type.Literal("agent")]), block: Type.Optional(Type.String()), view: View}), output: Out, effect: "read", errors},
    /**
     * 把一段没提交的源文字当作条目的主文字渲染给作者（canon.rendering 输出 16）；不收视图令牌（作者界面的预览用）。`source`
     * 超过 `RENDER_SOURCE_MAX` 时回 `too-large`，不渲染。
     */
    renderSource: {input: Type.Object({entry: Type.String(), source: Type.String(), position: Type.Optional(ReadPositionSchema), mode: Mode}), output: Out, effect: "read", errors},
    /**
     * 一个模块的版式渲染给作者（canon.rendering 的版式读取、canon.model 的“版式”）：按块、只做绑定，带存下的源文字与 `isDefault`。不收视图
     * 令牌：版式只在作者界面画，Agent 读模块走 `entry`（t07 再定）。
     */
    layout: {input: Type.Object({entry: Type.String(), namespace: Type.String(), position: Type.Optional(ReadPositionSchema), mode: Mode}), output: Out, effect: "read", errors},
    /** 编辑版式用的源文字，不带位置（w00055 t08）。 */
    layoutSource: {input: Type.Object({entry: Type.String(), namespace: Type.String()}), output: Out, effect: "read", errors},
    /** 编辑版式时的预览：源文字超过 `RENDER_SOURCE_MAX` 时回 `too-large`，不渲染。 */
    layoutPreview: {input: Type.Object({entry: Type.String(), namespace: Type.String(), source: Type.String(), position: Type.Optional(ReadPositionSchema), mode: Mode}), output: Out, effect: "read", errors},
    /** 预览写入请求，或还原请求（另给补偿要的作者授权，revisions.md 输出 5、21）。 */
    preview: {input: Type.Object({request: Type.Union([WriteRequestSchema, Type.Object({revert: Type.String(), withDependents: Type.Boolean(), requestId: Type.String({minLength: 1}), by: ActorSchema, title: Type.Optional(Type.String())})]), view: View}), output: Out, effect: "read", errors},
    outcome: {input: Type.Object({requestId: Type.String()}), output: Out, effect: "read", errors},
    publish: {input: Type.Object({request: WriteRequestSchema, authorConfirm: Type.Optional(AuthorConfirmSchema), token: Token, view: View}), output: Out, effect: "write", errors},
    editInPlace: {input: Type.Object({...EditFields, token: Token, view: View}), output: Out, effect: "write", errors},
    /**
     * 一次改几处（revisions.md 输出 25）与它的预览。合同只加了方法、版本不升：老页签只调老方法照常能用，新页面与服务端出自同一份
     * 构建（升了版本老页签只显示“世界已断开”，没有刷新的出路）。
     */
    editEntries: {input: Type.Object({input: EntryEditsSchema, token: Token, view: View}), output: Out, effect: "write", errors},
    previewEntries: {input: Type.Object({input: EntryEditsSchema, view: View}), output: Out, effect: "read", errors},
    recordDelta: {input: Type.Object({...DeltaFields, token: Token, view: View}), output: Out, effect: "write", errors},
    /** 语义档的记一笔（revisions.md 输出 23）：`text` 是这条变更的文字，也是给这个字段的事件。 */
    recordNote: {
        input: Type.Object({...NoteFields, token: Token, view: View}),
        output: Out,
        effect: "write",
        errors,
    },
    /** 就地改、记一笔、语义档的记一笔的预览（revisions.md 输出 22）：`input` 是三种入口之一的输入，`kind` 写明是哪一种。 */
    previewEdit: {
        input: Type.Object({
            input: Type.Union([
                Type.Object({kind: Type.Literal("edit"), ...EditFields}, {additionalProperties: false}),
                Type.Object({kind: Type.Literal("delta"), ...DeltaFields}, {additionalProperties: false}),
                Type.Object({kind: Type.Literal("note"), ...NoteFields}, {additionalProperties: false}),
            ]),
            view: View,
        }),
        output: Out,
        effect: "read",
        errors,
    },
    revert: {input: Type.Object({revision: Type.String(), withDependents: Type.Boolean(), requestId: Type.String({minLength: 1}), by: ActorSchema, title: Type.Optional(Type.String()), authorizations: Type.Optional(Type.Array(AuthorizationSchema)), authorConfirm: Type.Optional(AuthorConfirmSchema), token: Token, view: View}), output: Out, effect: "write", errors},
    /** 视图（输出 24）：令牌的寿命不超过申请它的调用方实例。 */
    openView: {input: Type.Object({viewer: Type.Union([Type.String(), Type.Null()]), line: Type.String(), until: ReadPositionSchema, purpose: Type.String()}), output: Out, effect: "read", errors},
    closeView: {input: Type.Object({token: Type.String()}), output: Type.Null(), effect: "read", errors},
    viewAudit: {input: Type.Object({viewer: Type.Optional(Type.Union([Type.String(), Type.Null()])), cursor: Cursor, limit: Limit}), output: Out, effect: "read", errors},
    acquireExclusive: {input: Type.Object({label: Type.String({minLength: 1})}), output: Out, effect: "write", errors},
    renewExclusive: {input: Type.Object({token: Type.String()}), output: Out, effect: "write", errors},
    releaseExclusive: {input: Type.Object({token: Type.String()}), output: Type.Null(), effect: "write", errors},
    breakExclusive: {input: Type.Object({}), output: Type.Null(), effect: "write", errors},
} as const;

const events = {
    changed: {filter: Type.Object({}), payload: Out},
    exclusive: {filter: Type.Object({}), payload: Type.Object({holder: Type.Union([Type.String(), Type.Null()])})},
    reduced: {filter: Type.Object({}), payload: Type.Object({})},
    /** 宿主通知某一章（或全部）的正文变了，版本不变（输出 25）。 */
    textChanged: {filter: Type.Object({}), payload: Type.Object({chapter: Type.Optional(Type.String())})},
    /** 章表或登记的类型变了，版本不变（输出 34）。 */
    inputChanged: {filter: Type.Object({}), payload: Type.Object({what: Type.Union([Type.Literal("chapters"), Type.Literal("components"), Type.Literal("diagnostics"), Type.Literal("marks"), Type.Literal("records"), Type.Literal("tags"), Type.Literal("time")])})},
    /**
     * 独占的租约订阅（输出 10）：申请到令牌的调用方订阅它；订阅结束（连接断开、调用方实例失效、退订）即结束独占。
     * 推一次 `held`，独占结束时推 `ended`。
     */
    lease: {filter: Type.Object({token: Type.String()}), payload: Type.Object({state: Type.Union([Type.Literal("held"), Type.Literal("ended")])})},
} as const;

/** 项目实例提供；浏览器、TUI 与服务端都能调。 */
// 版本 2：作者的渲染从语法树换成源文加值表，删掉 `writeBack`（w00055 t02）。
export const canonWorldContract = defineRemoteService({id: "nbook.canon/world", version: 3, provider: "project", callers: ["browser", "tui", "server"], methods, events});

export type CanonMethod = keyof typeof methods;
export type CanonInput<M extends CanonMethod> = Static<(typeof methods)[M]["input"]>;

/** nb-canon 的失败对象，或链路上的失败（`code` 是路由层的失败码，`detail` 是说明）。 */
export interface CanonFailure {
    readonly code: string;
    readonly [detail: string]: unknown;
}

export type CanonResult<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly failure: CanonFailure};

/** 写入成功的结果（输出：`publish`）。 */
export interface Published {
    readonly revision: string;
    readonly version: number;
    readonly ids: Readonly<Record<string, string>>;
    readonly repeated: boolean;
    /** 就地改与记一笔：之后的记录里还有同一地址的改动（revisions.md 输出 8）。 */
    readonly laterRecords?: readonly string[];
}

export interface CanonStatus {
    readonly version: number;
    /** 正文快照与整份读取输入的摘要（model.md 输出 36）。 */
    readonly textDigest: string;
    readonly inputDigest: string;
    readonly state: "writable" | "read-only" | "needs-conversion" | "stopped";
    readonly reason?: string;
    /** `needs-conversion` 时日志里第一处旧格式（1 或 2）的格式、段与行（project.md 输出 36）；作者界面的显示在第 8 片。 */
    readonly outdated?: {readonly format: 1 | 2; readonly segment: string; readonly line: number};
    readonly exclusive: {readonly label: string; readonly since: number} | null;
    readonly diagnostics: readonly unknown[];
    readonly recomputed: unknown;
    readonly work: unknown;
    /** 最近几次插件诊断的计算耗时（project.md 输出 26）。 */
    readonly diagnosticTimings: readonly {readonly diagnostic: string; readonly ms: number; readonly slow?: true}[];
    /** 当前打开的视图数。 */
    readonly openViews: number;
    /** 世界线的诊断（project.md 输出 26）：已建的线与是否常驻、最近一次发布更新了哪些线与原因。 */
    readonly lines: {
        readonly built: readonly {readonly line: string; readonly resident: boolean}[];
        readonly updated: readonly {readonly line: string; readonly reasons: readonly ("records" | "carry" | "entries" | "structural" | "built")[]}[];
    };
}

/** 一个条目的 id 与它在读取位置上的名字。 */
export interface EntryName {
    readonly id: string;
    readonly name: string;
}

/** 来历的一步（canon.model 输出 37）：剧情变更的一步带安放与文字，核对点的一步带安放。 */
export type OriginItem = Exclude<OriginStep, {kind: "init"} | {kind: "reduce"}> & {readonly at?: string; readonly text?: string};

/** 一次修订能不能还原（revisions.md 输出 14）：章序调整不能；有后面的修订依赖它时列出它们。 */
export type Revertable = {readonly ok: true} | {readonly ok: false; readonly reason: "not-revertable"} | {readonly ok: false; readonly reason: "has-dependents"; readonly dependents: readonly string[]};

/** `entries` 的一项：名字、别名、简介按读取位置；`declarations` 只列条目自己声明过字段的模块（给全），别的模块照 `types`。 */
export interface EntriesItem {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly parent: string | null;
    readonly sameAs?: string;
    readonly aliases: readonly string[];
    readonly summary: string;
    readonly appeared: boolean;
    readonly namespaces?: EntryView["namespaces"];
    readonly declarations?: Readonly<Record<string, readonly FieldDeclaration[]>>;
    readonly blocks?: readonly unknown[];
}

/** `findEntries` 找到的一个条目：名字按读取位置；只按别名命中时给出是哪个别名。 */
export interface FoundEntry {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly parent: string | null;
    /** 读取位置上已经出场。 */
    readonly appeared: boolean;
    readonly matchedAlias?: string;
}

export interface Page<T> {
    readonly version: number;
    readonly items: readonly T[];
    readonly cursor?: string;
}

/** 各方法成功时的值；形状与 nb-canon 的 `WorldService` 相同，只是写入结果去掉了内存里的世界。 */
export interface CanonOutputs {
    readonly status: CanonStatus;
    /** 条目存在时另带上级链（从最上面一级到直接上级）、本体与分组（输出 33）；带视图令牌读时没有这三项。 */
    readonly entry: {readonly version: number; readonly view: EntryView | null; readonly origins?: Readonly<Record<string, unknown>>; readonly ancestors?: readonly EntryName[]; readonly sameAs?: EntryName | null; readonly folder?: string; readonly kind?: string; readonly appears?: Point | null; readonly declarations?: Readonly<Record<string, readonly FieldDeclaration[]>>; readonly removedFields?: Readonly<Record<string, readonly {readonly id: string; readonly label: string}[]>>; readonly refNames?: Readonly<Record<string, string>>};
    /** 条目不存在或已删除为 null；`inputDigest` 与 `version` 合起来就是写入时带的读取戳，`at` 是解析后的位置（写明线）。 */
    readonly textBlocks: ({readonly version: number; readonly inputDigest: string} & TextBlocksRead) | null;
    /** 给了位置时每项是 `TreeItemAt`；`remaining` 是这一层在这一页之后还会列出几项。 */
    readonly tree: Page<TreeItem & Partial<Pick<TreeItemAt, "nameAt" | "appeared" | "sameAs">>> & {readonly remaining: number};
    /** 来历的一页：`items` 从最近一步往前；`initial` 与 `reduced` 是页外的初值与归纳两步。 */
    readonly origins: Page<OriginItem> & {readonly total: number; readonly initial: Extract<OriginStep, {kind: "init"}> | null; readonly reduced: Extract<OriginStep, {kind: "reduce"}> | null};
    readonly lookup: {readonly version: number; readonly found: Readonly<Record<string, readonly string[]>>};
    readonly findEntries: Page<FoundEntry> & {readonly total: number};
    /** `types` 与各项的 `namespaces`、`declarations` 只在带字段时有，各项的 `blocks`（同 `render` 给 Agent 的块）只在带主文字时有。 */
    readonly entries: Page<EntriesItem> & ReadStamp & {readonly position: ReadPosition; readonly total: number; readonly types?: Readonly<Record<string, {readonly type: string; readonly label: string; readonly fields: readonly FieldDeclaration[]}>>};
    /** 指向这个条目的条目的一页（树序）；`detail` 是请求的副信息字段的值。 */
    readonly referrers: Page<{readonly id: string; readonly name: string; readonly kind: string; readonly detail?: string}> & {readonly total: number};
    /** 下级条目数、指向它的别的条目数、写到它的剧情变更数。 */
    readonly usage: ReadStamp & {readonly children: number; readonly entries: number; readonly changes: number};
    /** `total` 是符合筛选的总条数（输出 31）。 */
    readonly changes: Page<{
        readonly change: StoryChange;
        readonly outcome: unknown;
        readonly placedOn: string;
        /** 一拍的章：这条变更在 `worldline` 那条线的讲述主序上第一次讲到的章 id（canon.model 输出 43）；主序上没讲过时没有；受限视图里晚于上限的章不带。 */
        readonly chapter?: string;
        /** 写了：至少一条正文讲述在当前正文里能定位（model.md 输出 46）。 */
        readonly written: boolean;
        /** 落选的备选所属的决策与组（model.md 输出 48）；视图令牌下不带。 */
        readonly discarded?: {readonly decision: string; readonly group: string};
        /** `causedBy` 每一项的分类，下标对应：普通、跨世界线、够不着（model.md 输出 39）。 */
        readonly causes?: readonly {readonly change: string; readonly kind: "ordinary" | "cross-line" | "unreachable"}[];
    }> & {readonly total: number};
    readonly tellings: Page<TellingItem>;
    /** 时间的回答（形状见 nb-canon 的 time/queries.ts）；一段时间里的事分页时带游标。 */
    readonly time: {readonly version: number; readonly inputDigest: string; readonly answer: Readonly<Record<string, unknown>>; readonly cursor?: string};
    readonly presence: Page<{readonly change: StoryChange}> & {readonly uncast: number};
    readonly pending: PendingPage;
    readonly decisions: Page<DecisionView>;
    /** 每项是存下的记录，种类不在或版本对不上时另带 `diagnostic`（只读）。 */
    readonly records: Page<{readonly record: PluginRecord; readonly diagnostic?: "record-kind-unknown" | "record-version-unsupported"}>;
    readonly suggestions: Page<Suggestion>;
    readonly revisions: Page<{readonly id: string; readonly version: number; readonly by: Revision["by"]; readonly what: string; readonly title: string; readonly time: string; readonly chapter?: string; readonly impact: Revision["impact"]; readonly revertable: Revertable}>;
    /** 一次修订的全部；没有这次修订时 `revision` 是 null，也没有 `revertable`。 */
    readonly revision: {readonly version: number; readonly revision: Revision | null; readonly revertable?: Revertable};
    readonly chapters: ReadStamp & {readonly items: readonly ChapterItem[]; readonly groups: readonly BinderNode[]};
    readonly components: ReadStamp & {readonly items: readonly ComponentType[]};
    readonly tags: ReadStamp & {readonly items: readonly RegisteredTag[]; readonly diagnostics: readonly TagRegistryDiagnostic[]; readonly digest: string};
    /**
     * 按块的渲染（canon.rendering 输出 7、8）：给作者的每块是源文加值表（`AuthorBlock`），给 Agent 的是带值写法的文字（`AgentBlock`）。
     * 合同版本 2 起不再给语法树。
     */
    readonly render: {readonly version: number; readonly position: ReadPosition; readonly mode: "actual" | "planned"; readonly blocks: readonly unknown[]} | null;
    /**
     * 一个模块的版式：块的形状同 `render` 给作者的（id 是 `l1`、`l2`……），另带源文字与是不是类型此刻的默认版式。条目已删除、模块不在或
     * 所选位置上还没启用时给 `unavailable`；条目不存在时是 null。
     */
    readonly layout: (ReadStamp & {readonly position: ReadPosition; readonly mode: "actual" | "planned"; readonly source: string; readonly isDefault: boolean; readonly blocks: readonly unknown[]}) | {readonly unavailable: "deleted" | "component-missing"} | null;
    /**
     * 编辑版式用的源文字：存下的，没存时类型此刻的默认；`type` 是模块存下的类型 id；`allowed` 是写入检查放行的没登记标签的规范写法。
     * 不看启用：条目已删除、模块不在或已去掉时给 `unavailable`；条目不存在时是 null。
     */
    readonly layoutSource: (ReadStamp & {readonly source: string; readonly isDefault: boolean; readonly type: string; readonly allowed: readonly string[]}) | {readonly unavailable: "deleted" | "component-missing"} | null;
    /** 同 `layout` 的形状，画的是给的源文字（规范化后），新写的块过不了写入检查时是出错的块。 */
    /** 同 `renderSource`（一块，id `source`），另有版式读取的两种不可用。 */
    readonly layoutPreview: CanonOutputs["renderSource"] | {readonly unavailable: "deleted" | "component-missing"};
    /** 同 `render` 给作者的形状，`blocks` 只有一块（id 为 `source`）。 */
    readonly renderSource: {readonly version: number; readonly position: ReadPosition; readonly mode: "actual" | "planned"; readonly blocks: readonly unknown[]} | null;
    /** 存下来的对象；不存在时 `object` 为 null。 */
    readonly object: {readonly version: number; readonly object: unknown; readonly chapter?: string};
    /** 读取位置换算出的点（存得下的写法：线与缺省相同时省略）。 */
    readonly pointAt: ReadStamp & {readonly point: Point};
    readonly lines: {readonly version: number; readonly lines: readonly (LineSummary & {readonly built: boolean; readonly resident: boolean})[]};
    readonly timeline: Page<TimelineRow> & {readonly line: string; readonly total: number; readonly problems?: TimeProblems};
    readonly previewWhen: ReadStamp & PreviewWhen;
    readonly timeRepairs: ReadStamp & {readonly items: readonly TimeRepairRow[]};
    readonly previewTime: ReadStamp & PreviewTime;
    /** 写入请求的预览；还原请求的预览另给需要的作者授权（宿主照它签发）。 */
    readonly preview: {
        readonly revision: Revision;
        readonly ids: Readonly<Record<string, string>>;
        readonly needed?: readonly NeededAuthorization[];
        /** 改了世界线的结构时的波及面（canon.worldlines 输出 10）。 */
        readonly blast?: {
            readonly outOfBounds: readonly {readonly line: string; readonly ref: {readonly kind: string; readonly id: string}}[];
            readonly sharedPast: readonly {readonly line: string; readonly change: string; readonly now: "in" | "out"}[];
            readonly unreachable: readonly {readonly change: string; readonly cause: string}[];
            readonly untold: readonly {readonly line: string; readonly changes: readonly string[]}[];
            readonly chapters: readonly string[];
        };
    };
    readonly outcome: {readonly published: true; readonly revision: string; readonly version: number} | {readonly published: false};
    readonly publish: Published;
    readonly editInPlace: Published;
    readonly recordDelta: Published;
    readonly recordNote: Published;
    /** 发布了的另带发布后的读取戳（重发同一请求 id 时没有）：写入者接着写时带它，不用先重读。 */
    readonly editEntries: Published & {readonly routes: readonly EditRoute[]; readonly stamp?: ReadStamp};
    readonly previewEntries: {readonly routes: readonly EditRoute[]; readonly revision: Revision; readonly ids: Readonly<Record<string, string>>; readonly laterRecords: readonly string[]};
    /** 预览：这次会写回哪里、预览的修订（操作与带来的变化）、后面改过同一地址的记录。 */
    readonly previewEdit: {readonly route: EditRoute; readonly revision: Revision; readonly ids: Readonly<Record<string, string>>; readonly laterRecords: readonly string[]};
    readonly revert: Published;
    readonly acquireExclusive: {readonly token: string; readonly expires: number};
    readonly renewExclusive: {readonly expires: number};
    readonly releaseExclusive: null;
    readonly breakExclusive: null;
    readonly openView: {readonly token: string};
    readonly closeView: null;
    readonly viewAudit: Page<ViewDenial>;
}

export type CanonEvent =
    | {readonly kind: "changed"; readonly version: number; readonly revision: string; readonly by: Revision["by"]; readonly what: string; readonly title: string}
    | {readonly kind: "exclusive"; readonly holder: string | null}
    | {readonly kind: "reduced"}
    | {readonly kind: "textChanged"; readonly chapter?: string}
    /** 章表、登记的类型、插件诊断的登记、标注种类或时间的设置变了，世界版本没动：重读依赖它们的读取（输出 34）。 */
    | {readonly kind: "inputChanged"; readonly what: "chapters" | "components" | "diagnostics" | "marks" | "records" | "tags" | "time"}
    /** 同一项目代次内重连后订阅已重建：中间可能漏了事件，先读一次 `status` 拿当前版本再重读（Spec project“时序与寿命”）。 */
    | {readonly kind: "resync"}
    /** 订阅被提供方结束（项目实例停止、链路关闭）；之后不再有事件。调用方自己 `release` 时不发。 */
    | {readonly kind: "ended"; readonly reason: string};

/** 持有中的独占写入（`hold` 的结果）。 */
export interface CanonLease {
    readonly token: string;
    /** 申请时的到期时间（毫秒时间戳）；带令牌的写入与 `renew` 都把它往后推 60 秒。 */
    readonly expires: number;
    renew(): Promise<CanonResult<{readonly expires: number}>>;
    /** 退订租约并释放独占。 */
    release(): Promise<CanonResult<null>>;
}

/**
 * 浏览器入口按调用方提供的世界客户端。请求超过预算时不发出，直接得到 `too-large`（输出 18）。
 * `hold` 申请独占并持有租约订阅：独占结束（释放、到期、被强行解除、订阅被提供方结束）时调一次 `onEnded`；
 * 连接断开时独占随订阅结束。经 `call("acquireExclusive")` 申请的独占没有租约订阅，只靠 60 秒到期结束。
 */
export interface CanonClient {
    call<M extends CanonMethod>(method: M, input: CanonInput<M>): Promise<CanonResult<CanonOutputs[M]>>;
    publish(request: WriteRequest, token?: string, authorConfirm?: AuthorConfirm): Promise<CanonResult<Published>>;
    subscribe(listener: (event: CanonEvent) => void): Promise<CanonResult<{release(): void}>>;
    hold(label: string, onEnded?: (reason: string) => void): Promise<CanonResult<CanonLease>>;
}

export const canonClientKey: ServiceKey<CanonClient> = defineServiceKey<CanonClient>("nbook.canon/client");

/**
 * 窗口的读取层（docs/specs/canon/author-ui.md 输出 35）：canon 的浏览器入口按调用方提供，别的浏览器入口经它读世界、把自己的远程
 * 读取挂进同一份读取层。接口与状态的形状在 `./reads`。
 */
export const canonReadsKey: ServiceKey<CanonReads> = defineServiceKey<CanonReads>("nbook.canon/reads");

/** 一拍在这一章正文里的原句：`paragraph` 从 1 数（去掉首尾空白仍不为空的行），`offset` 是去掉首尾空白后的段内位置。 */
export interface ChapterBeatSpot {
    readonly paragraph: number;
    readonly offset: number;
    readonly quote: string;
}

/** 目录里的一拍。 */
export interface ChapterBeat {
    /** 这次讲述的 id；同一拍在两章里讲是两个。 */
    readonly id: string;
    readonly text: string;
    readonly written: boolean;
    /** 正文里的原句；没写、来源没给时没有。 */
    readonly spot?: ChapterBeatSpot;
}

/** 目录里一章的拍：`beats` 是这一章讲的拍数，`written` 是正文里找得到的拍数，`line` 是各拍连成的一行微摘。 */
export interface ChapterDigest {
    readonly beats: number;
    readonly written: number;
    readonly line: string;
    /** 逐拍的清单，按讲述先后；来源只给得出数时没有，目录就只画拍数。 */
    readonly list?: readonly ChapterBeat[];
}

/** 微摘的来源（剧情插件）：`digests()` 按章 id 给，读得到响应式的状态；`want()` 是目录看得见了，来源据此开始读。 */
export interface ChapterDigestSource {
    digests(): ReadonlyMap<string, ChapterDigest>;
    want(): void;
}

/** 章节目录的微摘登记处：canon 不认识拍，由剧情插件登记。返回撤掉它的函数。 */
export interface ChapterDigests {
    register(source: ChapterDigestSource): () => void;
}

export const chapterDigestsKey: ServiceKey<ChapterDigests> = defineServiceKey<ChapterDigests>("nbook.canon/chapter-digests");

export {BINDER_DIR, BINDER_NAME_MAX_BYTES, binderNameBytes, binderPathVisible, chapterFileName, chapterFilePrefix, chapterOfFile, chapterTitleOfFile, freeOrdinalName, sameBinderName} from "./binder-files";

/** 章节目录里一次改动的结果：`chapter`、`chapters`、`volume` 是新建或改动的那一项（或那一批）；树未变化或空栈撤销时 `noop` 为真；被拒时 `reason` 是给作者看的原因。 */
export type ChapterEditOutcome =
    | {readonly ok: true; readonly chapter?: string; readonly chapters?: readonly string[]; readonly volume?: number; readonly noop?: boolean}
    | {readonly ok: false; readonly reason: string};

/** 一章（或一批章）放在哪：某一章的前面或后面、某一卷的末尾，或活页夹根级末尾。卷用 `volume`，即活页夹里从上到下（含嵌套）数的第几卷，从 0 起。 */
export type ChapterPlace = {readonly before: string} | {readonly after: string} | {readonly volume: number} | {readonly root: true};

/** 一卷紧挨着哪一卷（同一层），序号的数法同 `ChapterPlace`；null 是全书末尾。 */
export type VolumePlace = {readonly before: number} | {readonly after: number} | null;

/**
 * 改活页夹里的章与卷（剧情插件）。每个方法是一次写入，返回时世界已经按新的清单重排；名字不给或为空时用缺省的“第 N 章”“第 N 卷”。
 * 只改活页夹与世界，不管编辑器里开着的标签：调用方自己跟着改名、关掉。
 */
export interface ChapterEditSource {
    want(): void;
    /** 不给位置时放在最后一卷的末尾。 */
    createChapter(title: string, place: ChapterPlace | null): Promise<ChapterEditOutcome>;
    renameChapter(chapter: string, title: string): Promise<ChapterEditOutcome>;
    moveChapter(chapter: string, place: ChapterPlace): Promise<ChapterEditOutcome>;
    /** 单次原子批量挪章：按当前阅读相对序保序插入目标位置，树未变时 `noop: true` 不消耗撤销步数。 */
    moveChapters(chapters: readonly string[], place: ChapterPlace): Promise<ChapterEditOutcome>;
    /** 有正文、或有写进正文的拍时拒绝。 */
    deleteChapter(chapter: string): Promise<ChapterEditOutcome>;
    createVolume(title: string, place: VolumePlace): Promise<ChapterEditOutcome>;
    renameVolume(volume: number, title: string): Promise<ChapterEditOutcome>;
    moveVolume(volume: number, place: VolumePlace): Promise<ChapterEditOutcome>;
    /** 卷里还有章时拒绝。 */
    deleteVolume(volume: number): Promise<ChapterEditOutcome>;
    /** 撤销最近一步活页夹或剧情编排改动；栈为空时返回 `{ok: true, noop: true}`。 */
    undo(): Promise<ChapterEditOutcome>;
    /** 重做最近一步已撤销的改动；栈为空时返回 `{ok: true, noop: true}`。 */
    redo(): Promise<ChapterEditOutcome>;
}

/** 章卷改动的登记处：canon 只读活页夹，没有来源时目录是只读的。返回撤掉它的函数。 */
export interface ChapterEdits {
    register(source: ChapterEditSource): () => void;
}

export const chapterEditsKey: ServiceKey<ChapterEdits> = defineServiceKey<ChapterEdits>("nbook.canon/chapter-edits");

/** 每个条目牵着几条伏笔的来源（剧情插件）：`counts()` 按条目 id 给，没有伏笔的条目不在表里；读法同 `ChapterDigestSource`。 */
export interface EntryForeshadowSource {
    /** 还没读到时为 null：界面不写“0 条”。 */
    counts(): ReadonlyMap<string, number> | null;
    want(): void;
}

/** 伏笔计数的登记处：图鉴墙与筛选只读它，canon 不认识伏笔。返回撤掉它的函数。 */
export interface EntryForeshadows {
    register(source: EntryForeshadowSource): () => void;
}

export const entryForeshadowsKey: ServiceKey<EntryForeshadows> = defineServiceKey<EntryForeshadows>("nbook.canon/entry-foreshadows");

/** 写到一个条目时最容易写错的一条，例如他还不知道什么；`text` 是作者自己写的名字或话，不翻译。 */
export interface EntryCaution {
    readonly label: Text;
    readonly text: string;
    /** 说的是哪件事，由来源起名：行下的小字（`markdown.annotations` 的 `note`）正写着同名的一件时，小卡片不再写。 */
    readonly topic?: string;
}

/** 提醒的来源（剧情插件）：按读取位置给一条，没有为 null。 */
export interface EntryCautionSource {
    caution(entry: string, position: ReadPosition): Promise<EntryCaution | null>;
}

/** 提醒的登记处：正文里停在名字上出的小卡片读它，canon 不认识知情。返回撤掉它的函数。 */
export interface EntryCautions {
    register(source: EntryCautionSource): () => void;
}

export const entryCautionsKey: ServiceKey<EntryCautions> = defineServiceKey<EntryCautions>("nbook.canon/entry-cautions");

/** 一章正文的字数；`unavailable` 是这一章没有文件或读不出来，界面不写数。 */
export type ChapterWordCount = {readonly kind: "ready"; readonly words: number} | {readonly kind: "unavailable"};

/** 各章正文的字数（磁盘上的文件，口径同编辑器状态栏），canon 的章节目录与别的插件共用一份缓存。 */
export interface ChapterWordCounts {
    /** 按章 id，读得到响应式的状态；没有这一项就是还没读到。 */
    counts(): ReadonlyMap<string, ChapterWordCount>;
    /** 调用方要字数的章，按先读的次序，替换它上一次给的；不看了给空数组。没有文件服务时什么也不读。 */
    want(chapters: readonly string[]): void;
    /** 这一章的正文文件在哪（资源地址），与“打开这一章”认同一个文件；没有文件时为 null。 */
    addressOf(chapter: string): Promise<string | null>;
}

export const chapterWordCountsKey: ServiceKey<ChapterWordCounts> = defineServiceKey<ChapterWordCounts>("nbook.canon/chapter-word-counts");

/**
 * canon 给项目里别的插件的项目内服务（docs/specs/canon/model.md “诊断的计算”、project.md 输出 24）：按调用方提供。
 *
 * - 诊断：登记自己在 `canon.diagnostics` 声明过的诊断的计算，报告数据版本；登记记在调用方的插件名下，一个插件登记不了
 *   别的插件的诊断。
 * - 快照：只读世界、带视图令牌的读取与戳，建在同一份世界与正文快照上；只在拿到它的同步段里用（中间不 `await`）。
 * - 视图：调用方开的视图记在它名下，调用方的入口停止时一起关掉。内核的视图令牌只在项目进程里流转，不要交给远程调用方：
 *   拿着它直接调 canon 就绕过了插件在视图之上的过滤。
 */
export interface CanonSnapshot {
    readonly view: CanonReadView;
    readonly viewed: (token: string) => ViewedReads;
    readonly stamp: ReadStamp;
    readonly chapters: readonly ChapterItem[];
    readonly groups: readonly BinderNode[];
}

export interface CanonProject {
    /** 登记计算（按诊断 id）与数据版本。再登记一次替换上一次的。世界还没打开时先记下，打开后接上。 */
    register(registration: {readonly compute: Readonly<Record<string, DiagnosticCompute>>; readonly dataVersion: string}): void;
    /** 插件的数据变了：之后的读取按新数据算。 */
    reportDataVersion(dataVersion: string): void;
    /** 当前这份世界的快照；世界打不开时是失败。 */
    snapshot(): Promise<CanonSnapshot | {readonly code: "world-locked" | "stopping" | "world-format-outdated"}>;
    openView(grant: ViewGrant): Promise<{readonly token: string} | {readonly code: string}>;
    closeView(token: string): Promise<void>;
    /** 在一张视图之上又挡掉了什么（换成占位）：记进内核的视图审计。 */
    audit(token: string, entry: {readonly method: string; readonly blocked?: readonly ObjectRef[]; readonly position?: ReadPosition}): Promise<void>;
    /** 建在视图之上的一层拒了一次读取（例如视角句柄已经关了）：记一条拒绝；看的人与用途不知道时为 null 与空串。 */
    deny(who: {readonly viewer: string | null; readonly purpose: string}, method: string): Promise<void>;
    /** 立刻重读活页夹清单与章节标题并同步给世界服务（供剧情插件修改活页夹后即时对齐，避免等文件监视去抖）。 */
    reloadBinder?(): Promise<void>;
}

export const canonProjectKey: ServiceKey<CanonProject> = defineServiceKey<CanonProject>("nbook.canon/project");

/**
 * 剧情插件给 Agent 的 `canon.changes({causal})` 筛选的判断入口（docs/specs/canon/agent-tools.md 输出 23b）：因果检查的判据在剧情插件
 * （plot.beats 输出 19），canon 在服务端拥有贡献点 `canon.causal-checks` 并按需触发 `onCanonCausalChecks:query`，由剧情插件的服务端入口
 * 贡献实现并转发到对应作品的项目实例。没有人提供（剧情插件没启用）时 `causal` 筛选得 `bad-edit`。
 */
export type CausalCheckKind = "isolated" | "rootless" | "danglingWritten";

export const CANON_CAUSAL_CHECKS_POINT = "canon.causal-checks";
export const CANON_CAUSAL_CHECKS_PREFIX = "onCanonCausalChecks";
export const ON_CANON_CAUSAL_CHECKS = `${CANON_CAUSAL_CHECKS_PREFIX}:query`;
const CausalChecksDeclarationSchema = Type.Object({}, {additionalProperties: false});
export const causalChecksPoint: ContributionPointDefinition<Record<string, never>> = {
    id: CANON_CAUSAL_CHECKS_POINT,
    implementation: "required",
    idPrefix: "plugin",
    schema: CausalChecksDeclarationSchema,
};

export interface CausalChecks {
    /** 在这部作品、这条线、这个读取位置上符合 `kind` 的变更 id；世界侧失败时返回失败对象。 */
    matching(kind: CausalCheckKind, scope: {readonly project: string; readonly line: string; readonly position: ReadPosition}): Promise<ReadonlySet<string> | CanonFailure>;
}
