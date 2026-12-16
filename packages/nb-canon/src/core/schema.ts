/**
 * 世界里存的对象、修订与写入请求的形状（docs/specs/canon/model.md 输入与前置条件、revisions.md 输入与前置条件）。
 * 这些形状进世界日志，是持久化格式：只加字段，不改已有字段的含义。
 *
 * 对象里未知的字段原样保留：只用 `Check`，不 `Clean`。字段值（`fields` 里的值、补丁的 `value`）在这里是
 * `unknown`，按字段声明的校验在 components 里做，因为它取决于登记的类型。
 */

import {Type, type Static, type TSchema} from "typebox";
import {Compile} from "typebox/compile";
import {MAX_KEY_LENGTH, MAX_TELLING_ORDER} from "./limits";

const Text = Type.String();
const Id = Type.String({minLength: 1});

/**
 * 先后键（model.md 输出 41）：62 个字符组成的非空字符串，整数头加小数部分；格式由 `order/keys.ts` 的 `isValidKey` 判，这里只管是字符串。
 * 全书一个键空间，按 UTF-16 码元比较。
 */
export const OrderKeySchema = Type.String({minLength: 1, maxLength: MAX_KEY_LENGTH});

/**
 * 先后上的点（model.md 输出 45）：初值、某一拍之前、某一拍之后。核对点的 `place`、条目的出场 `appears` 都是它。`line` 不写时：
 * 初值是主线，之前与之后是所指的那一拍所在的线；存下时与这个缺省相同的省略。
 */
export const PointSchema = Type.Union([
    Type.Object({kind: Type.Literal("initial"), line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("before"), change: Id, line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("after"), change: Id, line: Type.Optional(Id)}),
]);

/**
 * 读取位置（model.md 输出 44）：初值、第 N 章开头或末尾（按讲述主序换算成点）、某一拍之前或之后。`line` 是读哪条世界线
 * （canon/worldlines.md 输出 12）；不写时章取那一章讲的线、活页夹没给时是主线，某一拍之前与之后取那一拍所在的线。
 */
export const ReadPositionSchema = Type.Union([
    Type.Object({kind: Type.Literal("initial"), line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("chapter"), chapter: Id, edge: Type.Union([Type.Literal("start"), Type.Literal("end")]), line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("before"), change: Id, line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("after"), change: Id, line: Type.Optional(Id)}),
]);

export const AddressSchema = Type.Object({entry: Id, path: Text});

export const ActorSchema = Type.Union([
    Type.Object({kind: Type.Literal("author")}),
    Type.Object({kind: Type.Literal("agent"), session: Text}),
    Type.Object({kind: Type.Literal("task"), name: Text}),
    Type.Object({kind: Type.Literal("system")}),
]);

/**
 * 标注（model.md 输出 28）：`kind` 是登记的标注种类 id，`version` 是写入时登记的版本，其余的键是载荷，按种类登记的
 * schema 校验（components.md 输出 17）。种类不在或版本对不上时原样保留、只读，所以这里只管这两个键。
 */
export const MarkSchema = Type.Intersect([Type.Object({kind: Id, version: Type.Integer({minimum: 1})}), Type.Record(Type.String(), Type.Unknown())]);

/**
 * 讲述（model.md 输入的“讲述”表）。`id` 由程序在写入时补上，写入请求里新的讲述不带 id。按来源的必填项
 * （正文要章与原句，细纲要章与锚点，作者消息与界面要锚点）由写入时校验查（`invalid-telling`），这里只管形状。
 */
export const TellingSchema = Type.Object({
    id: Id,
    source: Type.Union([Type.Literal("chapter"), Type.Literal("outline"), Type.Literal("seed"), Type.Literal("message"), Type.Literal("ui"), Type.Literal("note")]),
    chapter: Type.Optional(Id),
    /** 章里第几（model.md 输入的“讲述”表）：只用于剧情变更的 `told`，同一章的讲述按它排主序。 */
    order: Type.Optional(Type.Integer({minimum: 1, maximum: MAX_TELLING_ORDER})),
    /** 读取位置的讲述：在“第 N 章开头”或“末尾”写下的（来源 `ui` 或 `note`），只由内核写。 */
    edge: Type.Optional(Type.Union([Type.Literal("start"), Type.Literal("end")])),
    quote: Type.Optional(Text),
    nth: Type.Optional(Type.Integer({minimum: 1})),
    anchor: Type.Optional(Text),
    marks: Type.Optional(Type.Array(MarkSchema)),
});

export const BasisSchema = Type.Union([
    Type.Object({kind: Type.Literal("quote"), quote: Text}),
    Type.Object({kind: Type.Literal("derived"), check: Id}),
    Type.Object({kind: Type.Literal("estimate"), note: Text}),
    Type.Object({kind: Type.Literal("author")}),
]);

export const FieldKindSchema = Type.Union([Type.Literal("number"), Type.Literal("text"), Type.Literal("enum"), Type.Literal("boolean"), Type.Literal("list"), Type.Literal("image"), Type.Literal("ref")]);

const FieldDeclarationCore = {
    id: Id,
    label: Text,
    kind: FieldKindSchema,
    precision: Type.Optional(Type.Union([Type.Literal("exact"), Type.Literal("semantic")])),
    unit: Type.Optional(Text),
    min: Type.Optional(Type.Number()),
    max: Type.Optional(Type.Union([Type.Number(), Id])),
    options: Type.Optional(Type.Array(Text)),
    retold: Type.Optional(Type.Boolean()),
    /** 只用于 `text`：建议的值。只是提示，值不必在其中，内核不据此校验（components.md 输出 24）。 */
    suggestions: Type.Optional(Type.Array(Text)),
    /** `ref` 与以引用为键的列表允许指向的条目种类（条目的 `type`）；没有时任何种类都行（components.md 输出 18）。 */
    targets: Type.Optional(Type.Array(Text)),
    /** 为 `ref` 时列表的元素 id 就是被引用的条目 id（components.md 输出 19）。 */
    keyedBy: Type.Optional(Type.Literal("ref")),
    /** 回溯时随回溯者保留（canon/worldlines.md 输出 7）。 */
    carry: Type.Optional(Type.Boolean()),
    /** 值空着时作者界面写的提示（“遇事怎么反应，最在意什么”）；只是提示（components.md 输出 24）。 */
    hint: Type.Optional(Text),
};

/** 字段声明；`item` 是列表元素的子字段声明，不再嵌套列表（components.md 输入与前置条件）。 */
export const FieldDeclarationSchema = Type.Object({...FieldDeclarationCore, item: Type.Optional(Type.Array(Type.Object(FieldDeclarationCore)))});

/** 贡献点 `canon.components` 的一条声明的形状（components.md 输入与前置条件的表）；更细的规则由登记时再判。 */
export const ComponentDeclarationSchema = Type.Object({
    id: Id,
    label: Type.String({minLength: 1}),
    namespace: Type.Optional(Text),
    version: Type.Optional(Type.Integer({minimum: 1})),
    fields: Type.Optional(Type.Array(FieldDeclarationSchema)),
    instanceFields: Type.Optional(Type.Boolean()),
    /** 这个模块适用的条目种类（条目的 `type`）；只是提示，不限制它加在哪种条目上（components.md 输出 24）。 */
    kinds: Type.Optional(Type.Array(Text)),
    /** 给“添加一项”用的预设字段声明；只在 `instanceFields` 为真时可写（components.md 输出 24）。 */
    presets: Type.Optional(Type.Array(FieldDeclarationSchema)),
    agentView: Type.Optional(Text),
    bookkeepingNotes: Type.Optional(Text),
    usageNotes: Type.Optional(Text),
    /** 默认版式：加到条目上时填进模块实例（components.md、model.md 的“版式”）。 */
    layout: Type.Optional(Text),
    /** 模块分页的图标：lucide 图标的类名。 */
    icon: Type.Optional(Type.String({pattern: "^i-lucide-[a-z0-9-]+$"})),
}, {additionalProperties: false});

/**
 * 实例上的字段声明：字段声明加“已去掉”的标记（components.md 输出 4）。去掉不删声明：种类留着，恢复时不会变；
 * 标记只属于实例声明，类型固定的字段、预设与列表的子字段里写了它由登记拒收（`fieldsProblem`）。
 */
export const InstanceFieldDeclarationSchema = Type.Object({...FieldDeclarationCore, item: Type.Optional(Type.Array(Type.Object(FieldDeclarationCore))), removed: Type.Optional(Type.Literal(true))});

/** 新增实例字段时给的声明（components.md 输出 4）：`id` 可以不写，由内核按显示名生成；给了的 id 已经占着时拒收（`id-taken`）。 */
export const FieldDraftSchema = Type.Object({...FieldDeclarationCore, id: Type.Optional(Id), item: Type.Optional(Type.Array(Type.Object(FieldDeclarationCore)))});

export const NamespaceDataSchema = Type.Object({
    type: Id,
    version: Type.Integer({minimum: 1}),
    enabled: Type.Boolean(),
    removed: Type.Optional(Type.Boolean()),
    fields: Type.Record(Type.String(), Type.Unknown()),
    declared: Type.Optional(Type.Array(InstanceFieldDeclarationSchema)),
    /**
     * 这个模块在条目上的版式（标签写法的一段源文字，model.md 的“版式”）。只在初值里，剧情变更改不了；不是字段，不进地址表。
     * 没有时按类型此刻的默认版式画（t08 以前加的模块）。
     */
    layout: Type.Optional(Text),
});

export const BlockSchema = Type.Object({id: Id, source: Text});

export const EntryStateSchema = Type.Object({
    name: Text,
    aliases: Type.Array(Text),
    summary: Text,
    text: Type.Array(BlockSchema),
    data: Type.Record(Type.String(), NamespaceDataSchema),
    components: Type.Optional(Type.Array(Id)),
});

export const EntrySchema = Type.Object({
    id: Id,
    type: Text,
    parent: Type.Union([Id, Type.Null()]),
    folder: Text,
    order: Type.Number(),
    sameAs: Type.Optional(Id),
    appears: Type.Optional(PointSchema),
    init: EntryStateSchema,
    initBasis: Type.Optional(Type.Record(Type.String(), BasisSchema)),
    retold: Type.Optional(Type.Record(Type.String(), Type.Array(TellingSchema))),
    deleted: Type.Optional(Type.Boolean()),
});

export const PatchOpSchema = Type.Union([Type.Literal("set"), Type.Literal("add"), Type.Literal("note"), Type.Literal("listAdd"), Type.Literal("listRemove"), Type.Literal("aliasAdd"), Type.Literal("aliasRemove"), Type.Literal("replaceBlock"), Type.Literal("addBlock"), Type.Literal("removeBlock")]);

/**
 * 补丁。`value` 的形状随 `op`：`listAdd` 是整个元素（带 `id`），`listRemove` 是元素 id，`addBlock` 是
 * `{after: 块 id | null, source}`（`at` 指向新块 `text[新 id]`），`removeBlock` 不用它。
 */
export const PatchSchema = Type.Object({
    op: PatchOpSchema,
    at: AddressSchema,
    value: Type.Unknown(),
    basis: Type.Optional(BasisSchema),
    version: Type.Optional(Type.Integer({minimum: 1})),
});

/**
 * 参与者（model.md 输出 29）：`who` 与 `label` 二者之一，由写入时校验查（`invalid-cast`）；`as` 是这一场用的马甲。
 * 没有 `cast` 表示“没记参与者”，空列表表示“记了，没有人”。
 */
export const CastMemberSchema = Type.Object({
    who: Type.Optional(Id),
    label: Type.Optional(Text),
    role: Type.Union([Type.Literal("present"), Type.Literal("mentioned")]),
    as: Type.Optional(Id),
});

/** 间隔（canon.time 输入表）：`{min?, max?, unit}` 或模糊词 `{word}`。 */
const GapSchema = Type.Union([
    Type.Object({min: Type.Optional(Type.Integer({minimum: 0})), max: Type.Optional(Type.Integer({minimum: 0})), unit: Type.Union([Type.Literal("minute"), Type.Literal("hour"), Type.Literal("day"), Type.Literal("month"), Type.Literal("year")])}, {additionalProperties: false}),
    Type.Object({word: Text}, {additionalProperties: false}),
]);
/** 说法的依据（存下来的形状）：这条变更 `told` 里的一条讲述、作者给的或推断。写入时还可以按 `told` 的下标写，存下时换成讲述 id。 */
const StatementBasisSchema = Type.Union([
    Type.Object({kind: Type.Literal("telling"), id: Id}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("author")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("inferred"), note: Type.Optional(Text)}, {additionalProperties: false}),
]);
const StatementCommon = {quote: Type.Optional(Text), basis: StatementBasisSchema};

/** 分叉记录（canon/worldlines.md 输入表）：`nature` 为 `fork` 的剧情变更必有。 */
export const ForkSchema = Type.Object({
    line: Id,
    name: Text,
    parent: Id,
    cut: Id,
    trigger: Type.Optional(Id),
    back: Type.Optional(GapSchema),
    type: Type.Union([Type.Literal("rollback"), Type.Literal("branch"), Type.Literal("dream"), Type.Literal("if")]),
    who: Type.Optional(Id),
    carry: Type.Optional(Type.Array(AddressSchema)),
    end: Type.Optional(Type.Union([Type.Literal("continue"), Type.Literal("return"), Type.Literal("stop")])),
    endAt: Type.Optional(Id),
});
const Edge = Type.Union([Type.Literal("start"), Type.Literal("end")]);
/** 时间说法（canon.time 输入表；nb-time 里有同形的 TS 类型）。 */
export const StatementSchema = Type.Union([
    Type.Object({kind: Type.Literal("date"), era: Type.Optional(Id), year: Type.Integer(), month: Type.Optional(Id), day: Type.Optional(Type.Integer()), period: Type.Optional(Id), hour: Type.Optional(Type.Integer()), minute: Type.Optional(Type.Integer()), approx: Type.Optional(Type.Boolean()), uncertain: Type.Optional(Type.Boolean()), ...StatementCommon}, {additionalProperties: false}),
    Type.Object({kind: Type.Union([Type.Literal("after"), Type.Literal("before")]), of: Id, edge: Type.Optional(Edge), gap: Type.Optional(GapSchema), ...StatementCommon}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("lasts"), lasts: GapSchema, ...StatementCommon}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("age"), who: Id, years: Type.Object({min: Type.Integer({minimum: 0}), max: Type.Integer({minimum: 0})}, {additionalProperties: false}), ...StatementCommon}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("birth"), who: Id, ...StatementCommon}, {additionalProperties: false}),
    /** 只有原话、读不出的时间（time.md 输出 18）：不进网络。 */
    Type.Object({kind: Type.Literal("quote"), quote: Text, basis: StatementBasisSchema}, {additionalProperties: false}),
]);

/** 一条前因（model.md 输出 39）：前因的剧情变更 id 与一句“为什么”。 */
export const CausedBySchema = Type.Object({change: Id, note: Type.Optional(Text)});

/**
 * 剧情变更（model.md 输入的“剧情变更”表，第二版）：从设想到定了到写了是同一个对象。确定度 `certainty`（定了省略）、已记账
 * `booked`、先后键 `at` 各自独立，生效状态 `status` 另是一回事。
 */
export const StoryChangeSchema = Type.Object({
    id: Id,
    /** 只有 `idea`：设想；定了的省略（输出 40）。 */
    certainty: Type.Optional(Type.Literal("idea")),
    /** 只有 `true`：已记账；没记账的省略。 */
    booked: Type.Optional(Type.Literal(true)),
    /** 一句话；上界见 `limits.ts`，由写入校验查。 */
    text: Text,
    /** 描述，一句或一段。 */
    description: Type.Optional(Text),
    /** 先后键（输出 41）；没有时是还没排先后。 */
    at: Type.Optional(OrderKeySchema),
    /** 所在的世界线；不写是主线，存下时主线省略。 */
    line: Type.Optional(Id),
    told: Type.Array(TellingSchema),
    involves: Type.Array(Id),
    patches: Type.Array(PatchSchema),
    status: Type.Union([Type.Literal("active"), Type.Literal("held"), Type.Literal("undone")]),
    held: Type.Optional(Type.Object({reason: Type.Union([Type.Literal("conflict"), Type.Literal("unsure")]), note: Text, against: Type.Optional(AddressSchema)})),
    undoneReason: Type.Optional(Text),
    by: ActorSchema,
    marks: Type.Optional(Type.Array(MarkSchema)),
    /** 性质（model.md 输出 30）：没有时是 `event`；`fork` 是分叉（canon/worldlines.md），这时必有 `fork`。 */
    nature: Type.Optional(Type.Union([Type.Literal("event"), Type.Literal("narration"), Type.Literal("fork")])),
    fork: Type.Optional(ForkSchema),
    cast: Type.Optional(Type.Array(CastMemberSchema)),
    /** 时间说法（canon.time）。 */
    when: Type.Optional(Type.Array(StatementSchema)),
    /** 前因的有序列表（model.md 输出 39）。 */
    causedBy: Type.Optional(Type.Array(CausedBySchema)),
    /** 日常拍：检查不算它孤立，它照样可以有前因、当前因（model.md 输出 39）。 */
    standalone: Type.Optional(Type.Boolean()),
});

/** 活页夹层级节点（project.md 输出 28）：保留嵌套 `<group title>` 与 `<chapter id>`。 */
export type BinderNode =
    | {readonly kind: "group"; readonly title: string; readonly children: readonly BinderNode[]}
    | {readonly kind: "chapter"; readonly id: string};

export const CheckSchema = Type.Object({
    id: Id,
    at: AddressSchema,
    value: Type.Number(),
    told: TellingSchema,
    place: PointSchema,
    anchor: Type.Optional(Type.Object({change: Id, side: Type.Union([Type.Literal("before"), Type.Literal("after")])})),
});

/** 决策挂的对象（model.md 输出 33）。 */
export const AboutSchema = Type.Union([
    Type.Object({kind: Type.Literal("entry"), id: Id}),
    Type.Object({kind: Type.Literal("change"), id: Id}),
    Type.Object({kind: Type.Literal("address"), at: AddressSchema}),
    Type.Object({kind: Type.Literal("chapter"), id: Id}),
    Type.Object({kind: Type.Literal("decision"), id: Id}),
    Type.Object({kind: Type.Literal("diagnostic"), id: Id, key: Type.Record(Type.String(), Type.Unknown()), version: Type.Integer({minimum: 1})}),
]);

/**
 * 决策（原“未决问题”，model.md 输入的“决策”表）。各状态必有的字段与允许的转换见 model.md 的“状态与转换”；
 * 出处 `source` 只由内核写（revisions.md 输出 21）。
 */
export const DecisionSchema = Type.Object({
    id: Id,
    text: Text,
    status: Type.Union([Type.Literal("pending"), Type.Literal("decided"), Type.Literal("superseded"), Type.Literal("dropped")]),
    about: Type.Array(AboutSchema),
    scope: Type.Optional(Type.Object({from: Type.Optional(Id), to: Type.Optional(Id)})),
    due: Type.Optional(Id),
    candidates: Type.Optional(Type.Array(Text)),
    /** 与 `candidates` 二选一：几组设想拍的候选（model.md 输出 48）。 */
    groups: Type.Optional(Type.Array(Type.Object({id: Id, label: Text, changes: Type.Array(Id)}))),
    /** 只和 `groups` 同用：拍板时选中的那一组的 `id`。 */
    chosen: Type.Optional(Id),
    suggestion: Type.Optional(Type.Object({conclusion: Text, reason: Type.Optional(Text), by: Type.Unknown()})),
    conclusion: Type.Optional(Text),
    reason: Type.Optional(Text),
    risks: Type.Optional(Text),
    constraints: Type.Optional(Type.Array(Text)),
    supersededBy: Type.Optional(Id),
    source: Type.Optional(Type.Unknown()),
    quote: Type.Optional(Text),
    hints: Type.Array(Type.Object({chapter: Id, quote: Text})),
    marks: Type.Optional(Type.Array(MarkSchema)),
});

export const SuggestionSchema = Type.Object({
    id: Id,
    cause: Id,
    target: Type.Union([
        Type.Object({kind: Type.Literal("chapter"), chapter: Id}),
        Type.Object({kind: Type.Literal("outline"), chapter: Id}),
        Type.Object({kind: Type.Literal("entryText"), entry: Id, block: Id}),
    ]),
    group: Text,
    before: Text,
    after: Type.Union([Text, Type.Null()]),
    reason: Text,
    judgment: Type.Union([Type.Literal("sure"), Type.Literal("ask"), Type.Literal("notThisOne")]),
    found: Type.Union([Type.Literal("linked"), Type.Literal("agent")]),
    status: Type.Union([Type.Literal("open"), Type.Literal("applied"), Type.Literal("declined")]),
});

/**
 * 插件记录（model.md 输出 47）：插件登记种类的一条通用对象，内核存、校验、记改动，不解释载荷的意思。`kind` 与 `version` 是登记的
 * 种类 id 与写入时登记的版本，`data` 按登记的 schema 校验（写入时查，这里只管形状）。`deleted` 是墓碑；`mergedInto` 只和墓碑同用。
 */
export const RecordSchema = Type.Object({
    id: Id,
    kind: Id,
    version: Type.Integer({minimum: 1}),
    data: Type.Unknown(),
    deleted: Type.Optional(Type.Literal(true)),
    mergedInto: Type.Optional(Id),
});

export const ObjectKindSchema = Type.Union([Type.Literal("entry"), Type.Literal("change"), Type.Literal("check"), Type.Literal("decision"), Type.Literal("suggestion"), Type.Literal("record")]);

export const ObjectRefSchema = Type.Object({kind: ObjectKindSchema, id: Id});

export const FieldChangeSchema = Type.Object({path: Text, before: Type.Optional(Type.Unknown()), after: Type.Optional(Type.Unknown())});

export const OpSchema = Type.Union([
    Type.Object({ref: ObjectRefSchema, kind: Type.Literal("create"), after: Type.Unknown()}),
    Type.Object({ref: ObjectRefSchema, kind: Type.Literal("modify"), fields: Type.Array(FieldChangeSchema)}),
    Type.Object({ref: ObjectRefSchema, kind: Type.Literal("delete"), before: Type.Unknown()}),
    Type.Object({kind: Type.Literal("chapters"), before: Type.Array(Id), after: Type.Array(Id)}),
]);

/** 带来的变化：只存结构化的位置与地址（revisions.md 输出 6）。 */
export const ImpactSchema = Type.Object({
    where: Type.Optional(ReadPositionSchema),
    pendingResolved: Type.Array(Text),
    pendingAdded: Type.Array(Text),
    values: Type.Array(Type.Object({at: AddressSchema, before: Type.Optional(Type.Unknown()), after: Type.Optional(Type.Unknown())})),
    /** 让后面哪些主线上的变更套不上（revisions.md 输出 4）。 */
    broken: Type.Array(Id),
    /** 别的世界线上的（canon/worldlines.md 输出 17）；只有主线的作品没有这一项。 */
    brokenOn: Type.Optional(Type.Array(Type.Object({line: Id, change: Id}))),
    /** 这次改了版式的模块（model.md 的“版式”）：版式不是字段，不进 `values`；只记哪个条目的哪个模块，不存整段原文。 */
    layouts: Type.Optional(Type.Array(Type.Object({entry: Id, namespace: Text}))),
    /** 只因局部重键改了键的变更（revisions.md 输出 26）：先后没变，键的值变了。 */
    rekeyed: Type.Optional(Type.Array(Type.Object({change: Id, from: OrderKeySchema, to: OrderKeySchema}))),
    /** 只因排进章里第几而被顺延了 `order` 的变更（revisions.md 输出 30）：不是这次请求写的，顺延的字段不算它们被改过。 */
    shifted: Type.Optional(Type.Array(Id)),
    /** 这次写入挪过先后的变更（revisions.md 输出 28）。 */
    moved: Type.Optional(Type.Array(Type.Object({change: Id, from: Type.Optional(OrderKeySchema), to: OrderKeySchema}))),
    /** 第一次讲到时没排上先后的变更与原因（revisions.md 输出 27）。 */
    unplaced: Type.Optional(Type.Array(Type.Object({change: Id, reason: Type.Union([Type.Literal("no-legal-position"), Type.Literal("chapter-not-in-order")])}))),
});

export const RevisionWhatSchema = Type.Union([Type.Literal("opening"), Type.Literal("plan"), Type.Literal("bookkeeping"), Type.Literal("edit"), Type.Literal("creative"), Type.Literal("resolve"), Type.Literal("suggest"), Type.Literal("revert"), Type.Literal("reorder")]);

/**
 * 作者来源（revisions.md 输出 21）：宿主判断作者确实说了、确认了，按将要发出的请求填 `binds` 并签名。`binds` 由
 * `authorizationBinds` 算（宿主与内核共用一个函数），签名覆盖除 `signature` 以外的全部字段，由宿主注入的校验验。
 */
export const BindsSchema = Type.Object({project: Text, requestId: Text, request: Text, decision: Id, transition: Text, fields: Text});
export const AuthorSourceSchema = Type.Object({
    author: Text,
    via: Type.Union([Type.Literal("message"), Type.Literal("confirm")]),
    id: Id,
    session: Type.Optional(Text),
    quote: Text,
    range: Type.Optional(Type.Unknown()),
    time: Text,
    binds: BindsSchema,
    signature: Text,
});
/** 写入请求与还原请求里的一项授权：哪条决策（新建的写临时 id）、哪种转换、来源。 */
export const AuthorizationSchema = Type.Object({decision: Id, transition: Text, source: AuthorSourceSchema});

export const RevisionSchema = Type.Object({
    id: Id,
    version: Type.Integer({minimum: 1}),
    requestId: Text,
    requestDigest: Text,
    time: Text,
    by: ActorSchema,
    what: Text,
    title: Text,
    why: Type.Optional(Text),
    chapter: Type.Optional(Id),
    baseVersion: Type.Integer({minimum: 0}),
    ops: Type.Array(OpSchema),
    notes: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    reverts: Type.Optional(Type.Array(Id)),
    /** 这次修订接受的作者授权（revisions.md 输出 21）：普通写入的来自请求，还原的来自还原请求。 */
    authorizations: Type.Optional(Type.Array(AuthorizationSchema)),
    impact: ImpactSchema,
    idMap: Type.Optional(Type.Record(Type.String(), Id)),
    /**
     * 这次修订新写或改过的引用（revisions.md 的“存下来的修订”）：发布时按当时的登记算好；依赖与改动记录按条目筛只读它，
     * 插件停用以后结果也不变。
     */
    refs: Type.Optional(Type.Array(Type.Object({path: Text, target: Type.Object({kind: Type.Union([Type.Literal("entry"), Type.Literal("change"), Type.Literal("line"), Type.Literal("decision"), Type.Literal("check"), Type.Literal("record")]), id: Id})}))),
});

export const ReadSchema = Type.Object({at: AddressSchema, position: ReadPositionSchema, value: Type.Unknown(), origin: Type.Unknown()});

export const WriteRequestSchema = Type.Object({
    requestId: Type.String({minLength: 1}),
    by: ActorSchema,
    what: RevisionWhatSchema,
    title: Text,
    why: Type.Optional(Text),
    chapter: Type.Optional(Id),
    baseVersion: Type.Integer({minimum: 0}),
    puts: Type.Array(Type.Object({ref: ObjectRefSchema, after: Type.Unknown()})),
    reads: Type.Optional(Type.Array(ReadSchema)),
    notes: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    authorizations: Type.Optional(Type.Array(AuthorizationSchema)),
    /**
     * 作者确认过的因果倒置的挪动（revisions.md 输出 28）：`moves` 是预览列出的、本能力要挪的变更；`follow` 是挪过去以后顺势带走的
     * 变更，每项 `changes` 紧跟在 `after` 之后。
     */
    adjust: Type.Optional(Type.Object({
        moves: Type.Array(Id),
        follow: Type.Optional(Type.Array(Type.Object({changes: Type.Array(Id), after: Id}))),
    })),
});

/** 一次改几处的输入（revisions.md 输出 25）：远程合同在边界上照它校验；操作的语义见 `world/entry-edits.ts`。 */
export const NewEntrySchema = Type.Object({
    name: Text,
    kind: Text,
    folder: Type.Optional(Text),
    parent: Type.Optional(Type.Union([Id, Type.Null()])),
    sameAs: Type.Optional(Type.Union([Id, Type.Null()])),
    appears: Type.Optional(Type.Union([PointSchema, Type.Null()])),
    aliases: Type.Optional(Type.Array(Text)),
    summary: Type.Optional(Text),
    components: Type.Optional(Type.Array(Type.Object({type: Id, fields: Type.Optional(Type.Record(Type.String(), Type.Unknown())), declare: Type.Optional(Type.Array(FieldDraftSchema))}, {additionalProperties: false}))),
    text: Type.Optional(Type.Array(Text)),
}, {additionalProperties: false});

export const EntryOpSchema = Type.Union([
    Type.Object({op: Type.Literal("create"), id: Type.String({pattern: "^tmp:"}), entry: NewEntrySchema}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("set"), at: AddressSchema, value: Type.Unknown(), read: Type.Optional(Type.Unknown())}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("replace"), at: AddressSchema, find: Type.String(), with: Type.String()}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("listAdd"), at: AddressSchema, element: Type.Record(Type.String(), Type.Unknown())}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("listRemove"), at: AddressSchema}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("aliases"), entry: Id, add: Type.Optional(Type.Array(Text)), remove: Type.Optional(Type.Array(Text))}, {additionalProperties: false}),
    // `after`：块 id 是放在它后面，`null` 是放在最前，不写是放在最后（revisions.md 输出 25）。
    Type.Object({op: Type.Literal("addBlock"), entry: Id, source: Text, after: Type.Optional(Type.Union([Id, Type.Null()]))}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("removeBlock"), at: AddressSchema}, {additionalProperties: false}),
    // `declare`：加的时候带上这个实例自己的字段声明（revisions.md 输出 25）；只在 `add` 时有意义。
    Type.Object({op: Type.Literal("component"), entry: Id, type: Id, action: Type.Union([Type.Literal("add"), Type.Literal("remove")]), fields: Type.Optional(Type.Record(Type.String(), Type.Unknown())), declare: Type.Optional(Type.Array(FieldDraftSchema))}, {additionalProperties: false}),
    // 实例字段的声明：新增（可带初值）、改显示名、去掉、恢复（components.md 输出 4；后三个的地址是 `<命名空间>.<字段 id>`）。
    Type.Object({op: Type.Literal("fieldAdd"), entry: Id, namespace: Text, field: FieldDraftSchema, value: Type.Optional(Type.Unknown())}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("fieldRename"), at: AddressSchema, label: Text}, {additionalProperties: false}),
    // 模块的版式（model.md 的“版式”）：`source` 是新的版式，`null` 是恢复成类型此刻的默认版式；只改初值，没有剧情变化。
    Type.Object({op: Type.Literal("layout"), entry: Id, type: Id, source: Type.Union([Text, Type.Null()])}, {additionalProperties: false}),
    Type.Object({op: Type.Union([Type.Literal("fieldRemove"), Type.Literal("fieldRestore")]), at: AddressSchema}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("place"), entry: Id, parent: Type.Optional(Type.Union([Id, Type.Null()])), folder: Type.Optional(Text), kind: Type.Optional(Text), after: Type.Optional(Type.Union([Id, Type.Null()])), appears: Type.Optional(Type.Union([PointSchema, Type.Null()])), sameAs: Type.Optional(Type.Union([Id, Type.Null()]))}, {additionalProperties: false}),
    Type.Object({op: Type.Union([Type.Literal("delete"), Type.Literal("restore")]), entry: Id}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("add"), at: AddressSchema, delta: Type.Number(), read: Type.Optional(Type.Unknown())}, {additionalProperties: false}),
    Type.Object({op: Type.Literal("note"), at: AddressSchema, text: Text, read: Type.Optional(Type.Unknown())}, {additionalProperties: false}),
]);

export const EntryEditsSchema = Type.Object({
    requestId: Type.String({minLength: 1}),
    by: ActorSchema,
    what: Type.Union([Type.Literal("edit"), Type.Literal("creative")]),
    baseVersion: Type.Optional(Type.Integer({minimum: 0})),
    readStamp: Type.Optional(Type.Object({version: Type.Integer({minimum: 0}), input: Type.String({minLength: 1})}, {additionalProperties: false})),
    title: Text,
    why: Type.Optional(Text),
    intent: Type.Optional(Type.Union([Type.Literal("creative"), Type.Literal("story")])),
    position: Type.Optional(ReadPositionSchema),
    ops: Type.Array(EntryOpSchema, {minItems: 1, maxItems: 50}),
}, {additionalProperties: false});

export type Point = Static<typeof PointSchema>;
export type CausedBy = Static<typeof CausedBySchema>;
/** 一次改几处（revisions.md 输出 25）的输入与操作；只此一份，远程合同与内核共用。 */
export type NewEntry = Static<typeof NewEntrySchema>;
export type EntryOp = Static<typeof EntryOpSchema>;
export type EntryEdits = Static<typeof EntryEditsSchema>;
export type ReadPosition = Static<typeof ReadPositionSchema>;
export type Address = Static<typeof AddressSchema>;
export type Actor = Static<typeof ActorSchema>;
export type Mark = Static<typeof MarkSchema>;
export type Binds = Static<typeof BindsSchema>;
export type AuthorSource = Static<typeof AuthorSourceSchema>;
export type Authorization = Static<typeof AuthorizationSchema>;
export type CastMember = Static<typeof CastMemberSchema>;
export type Telling = Static<typeof TellingSchema>;
/** 写入请求里的讲述：新的不带 id（model.md 输出 25）。 */
export type TellingDraft = Omit<Telling, "id"> & {readonly id?: string};
export type Basis = Static<typeof BasisSchema>;
export type FieldKind = Static<typeof FieldKindSchema>;
export type FieldDeclaration = Static<typeof FieldDeclarationSchema>;
export type InstanceFieldDeclaration = Static<typeof InstanceFieldDeclarationSchema>;
export type FieldDraft = Static<typeof FieldDraftSchema>;
export type NamespaceData = Static<typeof NamespaceDataSchema>;
export type Block = Static<typeof BlockSchema>;
export type EntryState = Static<typeof EntryStateSchema>;
export type Entry = Static<typeof EntrySchema>;
export type PatchOp = Static<typeof PatchOpSchema>;
export type Patch = Static<typeof PatchSchema>;
export type StoryChange = Static<typeof StoryChangeSchema>;
export type Fork = Static<typeof ForkSchema>;
/** 写入请求里的剧情变更：讲述可以不带 id。 */
export type StoryChangeDraft = Omit<StoryChange, "told" | "at"> & {told: TellingDraft[]; at?: string | RelativeAt};
/**
 * 写入请求里 `at` 可以写的相对位置（revisions.md 输出 26）：排在某一拍之后、某一拍之前，或所在线最前、最后。
 * 同一请求里新建的拍用临时 id 指。预解析把它换成键，存下来的变更里没有这种形状。
 */
export type RelativeAt = {readonly after: string} | {readonly before: string} | {readonly edge: "start" | "end"};
export type Check = Static<typeof CheckSchema>;
export type About = Static<typeof AboutSchema>;
export type Decision = Static<typeof DecisionSchema>;
export type Suggestion = Static<typeof SuggestionSchema>;
/** 插件记录；不叫 `Record`，免得盖住 TypeScript 自带的 `Record<K, V>`。 */
export type PluginRecord = Static<typeof RecordSchema>;
export type ObjectKind = Static<typeof ObjectKindSchema>;
export type ObjectRef = Static<typeof ObjectRefSchema>;
export type Op = Static<typeof OpSchema>;
export type Impact = Static<typeof ImpactSchema>;
export type Revision = Static<typeof RevisionSchema>;
export type WriteRequest = Static<typeof WriteRequestSchema>;

/** 每种对象的 schema，按 `ObjectRef.kind` 取。 */
export const OBJECT_SCHEMAS = {entry: EntrySchema, change: StoryChangeSchema, check: CheckSchema, decision: DecisionSchema, suggestion: SuggestionSchema, record: RecordSchema} as const;

export interface SchemaProblem {
    readonly path: string;
    readonly message: string;
}

const compiled = new Map<TSchema, ReturnType<typeof Compile<TSchema>>>();

/** 按 schema 校验；合格返回 null，否则返回前几处问题（JSON 指针与说明）。 */
export function schemaProblems(schema: TSchema, value: unknown): SchemaProblem[] | null {
    let check = compiled.get(schema);
    if (check === undefined) compiled.set(schema, (check = Compile(schema)));
    if (check.Check(value)) return null;
    return [...check.Errors(value)].slice(0, 5).map((error) => ({path: error.instancePath === "" ? "/" : error.instancePath, message: error.message}));
}
