/**
 * 剧情插件登记进世界引擎的声明（docs/specs/plot/knowledge.md、foreshadowing.md、goals.md 的“输入与前置条件”）：
 * Component 类型、标注种类与诊断，都是顶层贡献，插件不激活也能读。字段的写法见 canon.components。
 *
 * 诊断随给出计算的那一片声明：声明了却没登记计算的诊断会让每次读待处理都标“不完整”（canon.model 输出 34）。
 */

import type {ComponentDeclaration, DiagnosticDeclaration, MarkDeclaration, RecordDeclaration} from "@notnotype/nb-canon/schema";
import type {TagDeclaration} from "@notnotype/nb-canon/grammar";

export const PLOT_PLUGIN_ID = "nbook.plot";

/** 条目的种类（条目的 `type`）：引用的 `targets` 按它们核对。 */
export const ENTRY_TYPES = {point: "知识点", foreshadow: "伏笔", goal: "目标", person: "人物", organization: "组织"} as const;

export const SECRECY = ["common", "trade", "secret", "topSecret"] as const;
export type Secrecy = (typeof SECRECY)[number];
/** `保密` 没写时按保密算（knowledge.md 输入）。 */
export const DEFAULT_SECRECY: Secrecy = "secret";

export const DEGREES = ["knows", "misbelieves", "suspects", "unaware", "forgot"] as const;
export type Degree = (typeof DEGREES)[number];
export const HOW = ["witnessed", "told", "read", "inferred", "other"] as const;
export type How = (typeof HOW)[number];

export const COMPONENT_IDS = {point: `${PLOT_PLUGIN_ID}.point`, knowing: `${PLOT_PLUGIN_ID}.knowing`, foreshadow: `${PLOT_PLUGIN_ID}.foreshadow`, goal: `${PLOT_PLUGIN_ID}.goal`} as const;

/**
 * 两个模块的视图标签（canon 的 tags.md 视图标签，author-ui.md 输出 16、18）：默认版式直接摆它们，不再拼接冗余通用字段表。
 * 浏览器入口交画它们的界面（`web/plugin.ts`）。
 */
export const VIEW_TAG_IDS = {knowing: `${PLOT_PLUGIN_ID}.KnowingBoard`, point: `${PLOT_PLUGIN_ID}.PointBoard`} as const;

/** 一个视图标签的声明：整块、不带属性，描述只写静态的一句（视图读整个模块，不写 `reads`）。 */
const viewTag = (name: string, title: string, component: string, describe: string, looks: string): {readonly id: string; readonly declaration: TagDeclaration} => ({
    id: `${PLOT_PLUGIN_ID}.${name}`,
    declaration: {title, display: "block", component, describe: [{text: describe}], usage: `${title}：${describe}。摆在模块的版式里。`, looks, example: `<${name} />`},
});

/** 默认版式：仅摆视图标签（w00039 t48 去掉冗余末尾 `<Fields>`）。 */
const boardLayout = (tag: string): string => `<${tag} />`;

export const PLOT_COMPONENTS: readonly ComponentDeclaration[] = [
    {
        id: COMPONENT_IDS.point,
        label: "知识点",
        namespace: "point",
        kinds: [ENTRY_TYPES.point],
        version: 1,
        icon: "i-lucide-eye",
        layout: boardLayout("PointBoard"),
        fields: [
            {id: "保密", label: "保密", kind: "enum", options: [...SECRECY]},
            {id: "规则", label: "行内的规则", kind: "text"},
            {id: "表现", label: "持有者在人前的表现", kind: "text"},
            {id: "揭穿", label: "揭穿的马甲", kind: "ref"},
            {id: "读者问题", label: "读者要猜的问题", kind: "text"},
        ],
    },
    {
        id: COMPONENT_IDS.knowing,
        // 显示名也是条目页的分页名（分页名取类型的 `label`，w00055 t08）。
        label: "知道什么",
        namespace: "know",
        kinds: [ENTRY_TYPES.person, ENTRY_TYPES.organization],
        version: 1,
        icon: "i-lucide-key-round",
        layout: boardLayout("KnowingBoard"),
        fields: [
            {
                id: "知情", label: "知情", kind: "list", keyedBy: "ref", targets: [ENTRY_TYPES.point], carry: true,
                item: [
                    {id: "程度", label: "程度", kind: "enum", options: [...DEGREES]},
                    {id: "他以为的", label: "他以为的", kind: "text"},
                    {id: "怎么知道", label: "怎么知道", kind: "enum", options: [...HOW]},
                    {id: "谁告诉的", label: "谁告诉的", kind: "ref", targets: [ENTRY_TYPES.person, ENTRY_TYPES.organization]},
                    {id: "备注", label: "备注", kind: "text"},
                ],
            },
            {id: "听过的说法", label: "听过的说法", kind: "text", precision: "semantic"},
        ],
    },
    {
        id: COMPONENT_IDS.foreshadow,
        label: "伏笔",
        namespace: "fs",
        kinds: [ENTRY_TYPES.foreshadow],
        version: 1,
        fields: [
            {id: "种类", label: "种类", kind: "enum", options: ["setupPayoff", "mystery", "prophecy", "motif"]},
            {id: "重要程度", label: "重要程度", kind: "enum", options: ["main", "side", "minor"]},
            {id: "意图", label: "意图", kind: "enum", options: ["active", "dropped"]},
            {id: "答案", label: "答案", kind: "ref", targets: [ENTRY_TYPES.point]},
            {id: "物件", label: "依赖的物件", kind: "list", keyedBy: "ref", item: []},
            {id: "相关", label: "关联设定", kind: "list", keyedBy: "ref", item: [{id: "说明", label: "说明", kind: "text"}]},
            {id: "参考间隔", label: "参考间隔（章）", kind: "number"},
        ],
    },
    {
        id: COMPONENT_IDS.goal,
        label: "目标",
        namespace: "goal",
        kinds: [ENTRY_TYPES.goal],
        version: 1,
        fields: [
            {id: "状态", label: "状态", kind: "enum", options: ["active", "blocked", "achieved", "abandoned"]},
            {id: "轻重", label: "轻重", kind: "enum", options: ["major", "minor"]},
            {id: "层次", label: "层次", kind: "enum", options: ["want", "need"]},
            {id: "为什么", label: "为什么", kind: "text", precision: "semantic"},
            {id: "基于", label: "基于", kind: "list", keyedBy: "ref", targets: [ENTRY_TYPES.point], item: []},
            {id: "冲突", label: "冲突", kind: "list", keyedBy: "ref", targets: [ENTRY_TYPES.goal], item: []},
            {id: "后继", label: "后继", kind: "ref", targets: [ENTRY_TYPES.goal]},
            {id: "隐秘", label: "隐秘", kind: "ref", targets: [ENTRY_TYPES.point]},
        ],
    },
];

export const PLOT_VIEW_TAGS: readonly {readonly id: string; readonly declaration: TagDeclaration}[] = [
    viewTag("KnowingBoard", "知道什么", COMPONENT_IDS.knowing, "他知道哪些秘密、程度与来处", "两组列表：保密的事、别的事；每行程度、秘密的名字、怎么知道与来处。"),
    viewTag("PointBoard", "谁知道", COMPONENT_IDS.point, "这个秘密的保密档、谁知道与读者知道多少", "保密档一行，下面是知道它的人、其余人数、读者，以及和它有关的伏笔、目标与态度。"),
];

/** 视角与标签共用的调色板八格（docs/specs/plot/beats.md 输入与前置条件）：记录里存格名，只加不改名。 */
export const PALETTE_COLORS = ["indigo", "jade", "ochre", "plum", "terracotta", "teal", "olive", "rose"] as const;
export type PaletteColor = (typeof PALETTE_COLORS)[number];

/** 插件记录种类 id（docs/specs/plot/beats.md 输入表）。 */
export const RECORD_IDS = {
    beatScene: `${PLOT_PLUGIN_ID}.beatScene`,
    perspective: `${PLOT_PLUGIN_ID}.perspective`,
    label: `${PLOT_PLUGIN_ID}.label`,
    outlineNote: `${PLOT_PLUGIN_ID}.outlineNote`,
} as const;

/** 一条细纲注释最长多少码元（docs/specs/plot/outline.md）：是给写手的一句提醒，不是正文。 */
export const OUTLINE_NOTE_MAX = 4_000;

/** 地点载荷（一场戏的 `place` 与拍的 `where` 共用）：条目引用或没建条目的文字二者之一；顶层显式写 `properties` 供 `refs` 静态寻址。 */
const PLACE_SCHEMA = {
    type: "object",
    properties: {
        entry: {type: "string", minLength: 1},
        label: {type: "string", minLength: 1, maxLength: 200},
    },
    additionalProperties: false,
    anyOf: [
        {type: "object", properties: {entry: {type: "string", minLength: 1}}, required: ["entry"], additionalProperties: false},
        {type: "object", properties: {label: {type: "string", minLength: 1, maxLength: 200}}, required: ["label"], additionalProperties: false},
    ],
} as const;

export const PLOT_RECORDS: readonly RecordDeclaration[] = [
    {
        id: RECORD_IDS.beatScene,
        version: 1,
        label: "一场戏",
        schema: {
            type: "object",
            properties: {
                title: {type: "string", minLength: 1, maxLength: 200},
                place: PLACE_SCHEMA,
            },
            required: ["title"],
            additionalProperties: false,
        },
        refs: [{path: "place.entry", kind: "entry"}],
    },
    {
        id: RECORD_IDS.perspective,
        version: 1,
        label: "视角",
        schema: {
            type: "object",
            properties: {
                name: {type: "string", minLength: 1, maxLength: 100},
                color: {type: "string", minLength: 1},
                order: {type: "integer", minimum: 0},
                link: {
                    type: "object",
                    properties: {
                        kind: {enum: ["person", "place", "theme"]},
                        entry: {type: "string", minLength: 1},
                        text: {type: "string", minLength: 1, maxLength: 200},
                    },
                    additionalProperties: false,
                    anyOf: [
                        {type: "object", properties: {kind: {enum: ["person", "place"]}, entry: {type: "string", minLength: 1}}, required: ["kind", "entry"], additionalProperties: false},
                        {type: "object", properties: {kind: {const: "theme"}, text: {type: "string", minLength: 1, maxLength: 200}}, required: ["kind", "text"], additionalProperties: false},
                    ],
                },
                start: {type: "string", minLength: 1},
                retired: {type: "string", minLength: 1},
            },
            required: ["name", "color", "order"],
            additionalProperties: false,
        },
        refs: [{path: "link.entry", kind: "entry"}],
    },
    {
        id: RECORD_IDS.label,
        version: 1,
        label: "标签",
        schema: {
            type: "object",
            properties: {
                name: {type: "string", minLength: 1, maxLength: 100},
                color: {type: "string", minLength: 1},
                hidden: {type: "boolean"},
            },
            required: ["name", "color", "hidden"],
            additionalProperties: false,
        },
    },
    {
        // 挂在一拍上写 `beat`；挂在一场或临时的一组上写 `beats`（写下时那几拍），是作者的一场时另有 `scene`；都没有的是整章的。
        id: RECORD_IDS.outlineNote,
        version: 1,
        label: "细纲注释",
        schema: {
            type: "object",
            properties: {
                text: {type: "string", minLength: 1, maxLength: OUTLINE_NOTE_MAX},
                chapter: {type: "string", minLength: 1},
                beat: {type: "string", minLength: 1},
                scene: {type: "string", minLength: 1},
                beats: {type: "array", items: {type: "string", minLength: 1}},
            },
            required: ["text", "chapter"],
            additionalProperties: false,
        },
        refs: [{path: "beat", kind: "change"}, {path: "scene", kind: "record", recordKinds: [RECORD_IDS.beatScene]}, {path: "beats[]", kind: "change"}],
    },
];

/** 一拍记着的那句粗纲原话至多多少码元。 */
export const DRAFT_QUOTE_MAX = 2_000;

export const MARK_IDS = {
    reveal: `${PLOT_PLUGIN_ID}.reveal`,
    presentLearns: `${PLOT_PLUGIN_ID}.presentLearns`,
    node: `${PLOT_PLUGIN_ID}.node`,
    guardAddress: `${PLOT_PLUGIN_ID}.guard.address`,
    guardReader: `${PLOT_PLUGIN_ID}.guard.reader`,
    scene: `${PLOT_PLUGIN_ID}.scene`,
    inScene: `${PLOT_PLUGIN_ID}.inScene`,
    where: `${PLOT_PLUGIN_ID}.where`,
    labels: `${PLOT_PLUGIN_ID}.labels`,
    opening: `${PLOT_PLUGIN_ID}.opening`,
    ending: `${PLOT_PLUGIN_ID}.ending`,
    tellingPerspective: `${PLOT_PLUGIN_ID}.tellingPerspective`,
    sceneBreak: `${PLOT_PLUGIN_ID}.sceneBreak`,
    key: `${PLOT_PLUGIN_ID}.key`,
    matched: `${PLOT_PLUGIN_ID}.matched`,
    fromDraft: `${PLOT_PLUGIN_ID}.fromDraft`,
} as const;

export const PLOT_MARKS: readonly MarkDeclaration[] = [
    {
        id: MARK_IDS.reveal,
        version: 1,
        label: "揭示",
        attachTo: ["telling"],
        schema: {type: "object", properties: {point: {type: "string"}, mode: {enum: ["hint", "explicit"]}}, required: ["point", "mode"], additionalProperties: false},
        refs: [{path: "point", targets: [ENTRY_TYPES.point]}],
    },
    {
        id: MARK_IDS.presentLearns,
        version: 1,
        label: "揭示给在场的人",
        attachTo: ["change"],
        schema: {type: "object", properties: {point: {type: "string"}, degree: {enum: ["knows", "suspects"]}}, required: ["point"], additionalProperties: false},
        refs: [{path: "point", targets: [ENTRY_TYPES.point]}],
    },
    {
        id: MARK_IDS.node,
        version: 1,
        label: "伏笔节点",
        attachTo: ["telling"],
        schema: {type: "object", properties: {foreshadow: {type: "string"}, role: {enum: ["plant", "echo", "mislead", "partial", "payoff"]}, note: {type: "string"}}, required: ["foreshadow", "role"], additionalProperties: false},
        refs: [{path: "foreshadow", targets: [ENTRY_TYPES.foreshadow]}],
    },
    {
        // 地址守卫（decisions.md）：某个地址在章的范围里不准取某些值；`lines` 没给时是所有存在的世界线。
        id: MARK_IDS.guardAddress,
        version: 1,
        label: "地址守卫",
        attachTo: ["decision"],
        schema: {
            type: "object",
            properties: {
                at: {type: "object", properties: {entry: {type: "string"}, path: {type: "string"}}, required: ["entry", "path"], additionalProperties: false},
                notIn: {type: "array", items: {anyOf: [{type: "string"}, {type: "number"}, {type: "boolean"}, {type: "null"}]}},
                from: {type: "string"},
                to: {type: "string"},
                lines: {type: "array", items: {type: "string"}},
            },
            required: ["at", "notIn"],
            additionalProperties: false,
        },
        refs: [{path: "at.entry"}, {path: "lines[]", kind: "line"}],
    },
    {
        // 读者守卫：`until` 这一章之前（不含），读者对这个知识点的程度不超过 `atMost`。
        id: MARK_IDS.guardReader,
        version: 1,
        label: "读者守卫",
        attachTo: ["decision"],
        schema: {type: "object", properties: {point: {type: "string"}, atMost: {enum: ["unaware", "suspects"]}, until: {type: "string"}}, required: ["point", "atMost", "until"], additionalProperties: false},
        refs: [{path: "point", targets: [ENTRY_TYPES.point]}],
    },
    {
        // 场景条件（brief.md）：细纲或计划写的时间、光线、谁在哪、先后。
        id: MARK_IDS.scene,
        version: 1,
        label: "场景条件",
        attachTo: ["change"],
        schema: {type: "object", properties: {lines: {type: "array", items: {type: "string"}}}, required: ["lines"], additionalProperties: false},
    },
    {
        id: MARK_IDS.inScene,
        version: 1,
        label: "所属一场戏",
        attachTo: ["change"],
        schema: {type: "object", properties: {scene: {type: "string", minLength: 1}}, required: ["scene"], additionalProperties: false},
        refs: [{path: "scene", kind: "record", recordKinds: [RECORD_IDS.beatScene]}],
    },
    {
        id: MARK_IDS.where,
        version: 1,
        label: "地点",
        attachTo: ["change"],
        schema: PLACE_SCHEMA,
        refs: [{path: "entry", kind: "entry"}],
    },
    {
        id: MARK_IDS.labels,
        version: 1,
        label: "标签",
        attachTo: ["change"],
        schema: {type: "object", properties: {labels: {type: "array", items: {type: "string", minLength: 1}}}, required: ["labels"], additionalProperties: false},
        refs: [{path: "labels[]", kind: "record", recordKinds: [RECORD_IDS.label]}],
    },
    {
        id: MARK_IDS.opening,
        version: 1,
        label: "开端",
        attachTo: ["change"],
        schema: {type: "object", properties: {}, additionalProperties: false},
    },
    {
        id: MARK_IDS.ending,
        version: 1,
        label: "结尾",
        attachTo: ["change"],
        schema: {type: "object", properties: {}, additionalProperties: false},
    },
    {
        id: MARK_IDS.tellingPerspective,
        version: 1,
        label: "讲述的视角",
        attachTo: ["telling"],
        schema: {type: "object", properties: {perspective: {type: "string", minLength: 1}}, required: ["perspective"], additionalProperties: false},
        refs: [{path: "perspective", kind: "record", recordKinds: [RECORD_IDS.perspective]}],
    },
    {
        id: MARK_IDS.sceneBreak,
        version: 1,
        label: "分场",
        attachTo: ["telling"],
        schema: {type: "object", properties: {before: {type: "boolean"}}, required: ["before"], additionalProperties: false},
    },
    {
        id: MARK_IDS.key,
        version: 1,
        label: "重点",
        attachTo: ["telling"],
        schema: {type: "object", properties: {}, additionalProperties: false},
    },
    {
        // 程序对上正文的讲述（writing/record.md）：写着的那句由它跟着正文走。`off` 只在那句不在正文里、讲述退回细纲时有。
        id: MARK_IDS.matched,
        version: 1,
        label: "对上了正文",
        attachTo: ["telling"],
        schema: {
            type: "object",
            properties: {
                /** 对上以前就“记为已发生”：退回细纲时不撤。 */
                booked: {type: "boolean"},
                /** 套不上、先没生效的设定变化，按去掉的先后；`at` 是去掉那一刻它在 `patches` 里第几。 */
                dropped: {type: "array", items: {type: "object", properties: {at: {type: "integer", minimum: 0}, patch: {type: "object"}}, required: ["at", "patch"], additionalProperties: false}},
                /** 不是哪一处变化的问题（人物还没出场）：整条先待定。 */
                held: {type: "boolean"},
                /** 这一阵改动以前的写法，与从什么时候改起的：停在一半存过盘，结果也和一口气改完一样。 */
                was: {type: "object", properties: {quote: {type: "string", minLength: 1}, nth: {type: "integer", minimum: 1}, at: {type: "integer"}}, required: ["quote", "at"], additionalProperties: false},
                /** 从正文里没了的那句；`at` 是哪一刻没的。 */
                off: {type: "object", properties: {chapter: {type: "string", minLength: 1}, quote: {type: "string", minLength: 1}, nth: {type: "integer", minimum: 1}, at: {type: "integer"}}, required: ["chapter", "quote", "at"], additionalProperties: false},
            },
            additionalProperties: false,
        },
    },
    {
        // 这一拍说的是哪一章粗纲里的哪句话（split.md 输出 4）。`wrote` 是拆的时候写成的样子的摘要，对得上就是作者没动过；作者自己记的没有它。
        // `copy` 分开粗纲里写了几遍的同一句话，第一遍没有它。
        // `without` 是作者从这一拍里去掉过的设定，再拆也不写回来；`seeds` 是拆的时候标上的伏笔，新的说法不再提时去掉。
        id: MARK_IDS.fromDraft,
        version: 1,
        label: "来自粗纲",
        attachTo: ["change"],
        schema: {type: "object", properties: {chapter: {type: "string", minLength: 1}, quote: {type: "string", minLength: 1, maxLength: DRAFT_QUOTE_MAX}, copy: {type: "integer", minimum: 1}, wrote: {type: "string", minLength: 1}, without: {type: "array", items: {type: "string", minLength: 1}}, seeds: {type: "array", items: {type: "string", minLength: 1}}}, required: ["chapter", "quote"], additionalProperties: false},
    },
];

export const DIAGNOSTIC_IDS = {relayBroken: `${PLOT_PLUGIN_ID}.relayBroken`, knowingIncomplete: `${PLOT_PLUGIN_ID}.knowingIncomplete`} as const;

/** 伏笔的诊断（foreshadowing.md 的诊断表）；`objectTouchedInText` 要窄问题，随阶段 F。 */
export const FS_DIAGNOSTIC_IDS = {
    payoffBeforePlant: `${PLOT_PLUGIN_ID}.fs.payoffBeforePlant`,
    plannedNodeMissing: `${PLOT_PLUGIN_ID}.fs.plannedNodeMissing`,
    replantAfterPayoff: `${PLOT_PLUGIN_ID}.fs.replantAfterPayoff`,
    noPayoffPlanned: `${PLOT_PLUGIN_ID}.fs.noPayoffPlanned`,
    longSilence: `${PLOT_PLUGIN_ID}.fs.longSilence`,
    droppedButPlanted: `${PLOT_PLUGIN_ID}.fs.droppedButPlanted`,
    orphanHint: `${PLOT_PLUGIN_ID}.fs.orphanHint`,
    objectTouched: `${PLOT_PLUGIN_ID}.fs.objectTouched`,
    sharedAnswer: `${PLOT_PLUGIN_ID}.fs.sharedAnswer`,
    payoffWithoutReveal: `${PLOT_PLUGIN_ID}.fs.payoffWithoutReveal`,
    objectTouchedInText: `${PLOT_PLUGIN_ID}.fs.objectTouchedInText`,
} as const;

/** 目标的诊断（goals.md 的诊断表）。 */
export const GOAL_DIAGNOSTIC_IDS = {
    premiseChanged: `${PLOT_PLUGIN_ID}.goal.premiseChanged`,
    stalled: `${PLOT_PLUGIN_ID}.goal.stalled`,
    skippedStep: `${PLOT_PLUGIN_ID}.goal.skippedStep`,
} as const;

/** 决策的诊断（decisions.md 的诊断表）。`constraintViolated`、`decidedInText` 要窄问题，随阶段 F。 */
export const DECISION_DIAGNOSTIC_IDS = {
    addressGuardViolated: `${PLOT_PLUGIN_ID}.decision.addressGuardViolated`,
    readerGuardViolated: `${PLOT_PLUGIN_ID}.decision.readerGuardViolated`,
    overdue: `${PLOT_PLUGIN_ID}.decision.overdue`,
    dangling: `${PLOT_PLUGIN_ID}.decision.dangling`,
    constraintViolated: `${PLOT_PLUGIN_ID}.decision.constraintViolated`,
    decidedInText: `${PLOT_PLUGIN_ID}.decision.decidedInText`,
} as const;

/** 写完以后的检查的诊断（checks.md 的诊断表）。 */
export const CHECK_DIAGNOSTIC_IDS = {
    possibleSlip: `${PLOT_PLUGIN_ID}.check.possibleSlip`,
    earlyReveal: `${PLOT_PLUGIN_ID}.check.earlyReveal`,
    unrecordedKnowing: `${PLOT_PLUGIN_ID}.check.unrecordedKnowing`,
    unreportedInvention: `${PLOT_PLUGIN_ID}.check.unreportedInvention`,
    instructionViolated: `${PLOT_PLUGIN_ID}.check.instructionViolated`,
    forkSuspected: `${PLOT_PLUGIN_ID}.check.forkSuspected`,
    unasked: `${PLOT_PLUGIN_ID}.check.unasked`,
    noSuspense: `${PLOT_PLUGIN_ID}.check.noSuspense`,
    noReaderQuestion: `${PLOT_PLUGIN_ID}.check.noReaderQuestion`,
    badQuote: `${PLOT_PLUGIN_ID}.check.badQuote`,
    stale: `${PLOT_PLUGIN_ID}.check.stale`,
} as const;

/** 章的写作指示的检查（decisions.md 输出 8，提示）。 */
export const INSTRUCTION_DIAGNOSTIC_IDS = {
    povAbsent: `${PLOT_PLUGIN_ID}.instruction.povAbsent`,
    flashbackMismatch: `${PLOT_PLUGIN_ID}.instruction.flashbackMismatch`,
    repeated: `${PLOT_PLUGIN_ID}.instruction.repeated`,
} as const;

/** 拍、一场戏、视角与标签的检查及不变量诊断（plot/beats.md 输出 19、20，提示）。 */
export const BEAT_DIAGNOSTIC_IDS = {
    isolated: `${PLOT_PLUGIN_ID}.beat.isolated`,
    danglingWritten: `${PLOT_PLUGIN_ID}.beat.danglingWritten`,
    rootless: `${PLOT_PLUGIN_ID}.beat.rootless`,
    unordered: `${PLOT_PLUGIN_ID}.beat.unordered`,
    sceneSpanBroken: `${PLOT_PLUGIN_ID}.scene.spanBroken`,
    sceneLineMixed: `${PLOT_PLUGIN_ID}.scene.lineMixed`,
    sceneSingle: `${PLOT_PLUGIN_ID}.scene.single`,
    simultaneousApart: `${PLOT_PLUGIN_ID}.beat.simultaneousApart`,
    unreachableCause: `${PLOT_PLUGIN_ID}.beat.unreachableCause`,
    discardedCause: `${PLOT_PLUGIN_ID}.beat.discardedCause`,
    perspectiveAfterRetired: `${PLOT_PLUGIN_ID}.perspective.afterRetired`,
    tellingPerspectiveDeleted: `${PLOT_PLUGIN_ID}.telling.perspectiveDeleted`,
    beatSceneDeleted: `${PLOT_PLUGIN_ID}.beat.sceneDeleted`,
} as const;

/** 已经给出计算的诊断（knowledge.md 的诊断表）；伏笔、目标、决策、写作指示与检查的随各自的那一片加。 */
const CHECK_INPUTS = "检查记录、世界与正文（记录过期时只报要重跑）";

export const PLOT_DIAGNOSTICS: readonly DiagnosticDeclaration[] = [
    {id: DIAGNOSTIC_IDS.relayBroken, version: 1, level: "pending", label: "传话链断了", key: ["objects", "line"], inputs: "有效的知情（显式的行、在场推出的、隐秘目标推出的）"},
    {id: DIAGNOSTIC_IDS.knowingIncomplete, version: 1, level: "pending", label: "知情行不完整", key: ["objects", "line"], inputs: "知情行与知识点的揭穿"},
    {id: GOAL_DIAGNOSTIC_IDS.premiseChanged, version: 1, level: "pending", label: "前提变了", key: ["objects", "line"], inputs: "目标基于的知识点、持有者的有效知情、目标的改动"},
    {id: GOAL_DIAGNOSTIC_IDS.stalled, version: 1, level: "hint", label: "停滞", key: ["objects", "line"], inputs: "目标最后一次被改所在的章"},
    {id: GOAL_DIAGNOSTIC_IDS.skippedStep, version: 1, level: "hint", label: "缺一步", key: ["objects", "line"], inputs: "目标状态的补丁与涉及它的变更"},
    {id: DECISION_DIAGNOSTIC_IDS.addressGuardViolated, version: 1, level: "pending", label: "违反了地址守卫", key: ["objects", "line", "detail"], inputs: "已定决策的地址守卫、地址的值"},
    {id: DECISION_DIAGNOSTIC_IDS.readerGuardViolated, version: 1, level: "pending", label: "违反了读者守卫", key: ["objects", "telling", "detail"], inputs: "已定决策的读者守卫、读者读过的讲述"},
    {id: INSTRUCTION_DIAGNOSTIC_IDS.povAbsent, version: 1, level: "hint", label: "视角人物不在场", key: ["objects", "range"], inputs: "章的写作指示快照、本章的在场"},
    {id: INSTRUCTION_DIAGNOSTIC_IDS.flashbackMismatch, version: 1, level: "hint", label: "补叙的安放对不上", key: ["range"], inputs: "章的写作指示快照、本章安放的变更"},
    {id: INSTRUCTION_DIAGNOSTIC_IDS.repeated, version: 1, level: "hint", label: "写作指示反复出现", key: ["range"], inputs: "各章的写作指示快照"},
    {id: DECISION_DIAGNOSTIC_IDS.overdue, version: 1, level: "pending", label: "到期没定", key: ["objects"], inputs: "待定决策的到期章与读取位置"},
    {id: DECISION_DIAGNOSTIC_IDS.dangling, version: 1, level: "hint", label: "悬空", key: ["objects"], inputs: "已定决策挂的对象"},
    {id: FS_DIAGNOSTIC_IDS.payoffBeforePlant, version: 1, level: "pending", label: "没埋就回收", key: ["objects", "telling"]},
    {id: FS_DIAGNOSTIC_IDS.plannedNodeMissing, version: 1, level: "pending", label: "计划的节点没写", key: ["objects", "line", "telling"]},
    {id: FS_DIAGNOSTIC_IDS.replantAfterPayoff, version: 1, level: "pending", label: "回收以后又埋", key: ["objects", "telling"]},
    {id: FS_DIAGNOSTIC_IDS.noPayoffPlanned, version: 1, level: "hint", label: "没排回收", key: ["objects", "line"]},
    {id: FS_DIAGNOSTIC_IDS.longSilence, version: 1, level: "hint", label: "太久没提", key: ["objects"]},
    {id: FS_DIAGNOSTIC_IDS.droppedButPlanted, version: 1, level: "hint", label: "放弃了还留着", key: ["objects"]},
    {id: FS_DIAGNOSTIC_IDS.orphanHint, version: 1, level: "hint", label: "没有悬念认领的暗示", key: ["objects", "telling"]},
    {id: FS_DIAGNOSTIC_IDS.objectTouched, version: 1, level: "hint", label: "物件在回收之前被动过（记了变更）", key: ["objects", "line"]},
    {id: FS_DIAGNOSTIC_IDS.sharedAnswer, version: 1, level: "hint", label: "几个悬念同一个答案", key: ["objects"]},
    {id: FS_DIAGNOSTIC_IDS.payoffWithoutReveal, version: 1, level: "hint", label: "悬念回收了却没揭示答案", key: ["objects", "telling"]},
    {id: FS_DIAGNOSTIC_IDS.objectTouchedInText, version: 1, level: "hint", label: "正文里动了物件、世界里没记", key: ["objects", "line", "range", "detail"], inputs: CHECK_INPUTS},
    {id: DECISION_DIAGNOSTIC_IDS.constraintViolated, version: 1, level: "pending", label: "违反了已定的约束", key: ["objects", "range"], inputs: CHECK_INPUTS},
    {id: DECISION_DIAGNOSTIC_IDS.decidedInText, version: 1, level: "pending", label: "写死了未定的事", key: ["objects", "range"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.possibleSlip, version: 1, level: "pending", label: "可能穿帮", key: ["objects", "line", "range", "detail"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.earlyReveal, version: 1, level: "pending", label: "提前泄底", key: ["objects", "range"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.unrecordedKnowing, version: 1, level: "pending", label: "正文里有人知道却没有记录", key: ["line", "range", "detail"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.unreportedInvention, version: 1, level: "pending", label: "写手新编了没说", key: ["line", "range", "detail"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.instructionViolated, version: 1, level: "pending", label: "违反写作指示", key: ["range", "detail"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.forkSuspected, version: 1, level: "pending", label: "疑似回溯没记", key: ["line", "range", "detail"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.unasked, version: 1, level: "hint", label: "有没问的", key: ["range"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.noSuspense, version: 1, level: "hint", label: "试读缺材料", key: ["objects"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.noReaderQuestion, version: 1, level: "hint", label: "试读缺问题", key: ["objects"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.badQuote, version: 1, level: "hint", label: "引文对不上", key: ["range"], inputs: CHECK_INPUTS},
    {id: CHECK_DIAGNOSTIC_IDS.stale, version: 1, level: "hint", label: "检查要重跑", key: ["range"], inputs: CHECK_INPUTS},
    {id: BEAT_DIAGNOSTIC_IDS.isolated, version: 1, level: "hint", label: "孤立的节拍", key: ["objects", "line"], inputs: "生效拍的前因、后果与日常标记"},
    {id: BEAT_DIAGNOSTIC_IDS.danglingWritten, version: 1, level: "hint", label: "写了没下文", key: ["objects", "line"], inputs: "已写拍的前因、后果与结尾标记"},
    {id: BEAT_DIAGNOSTIC_IDS.rootless, version: 1, level: "hint", label: "没有起因", key: ["objects", "line"], inputs: "生效拍的前因、后果、开端标记与性质"},
    {id: BEAT_DIAGNOSTIC_IDS.unordered, version: 1, level: "hint", label: "没排先后", key: ["objects", "line"], inputs: "生效拍的先后键"},
    {id: BEAT_DIAGNOSTIC_IDS.sceneSpanBroken, version: 1, level: "hint", label: "一场戏的跨度夹进了别的节拍", key: ["objects"], inputs: "一场戏的成员、同时组与线上拍的先后"},
    {id: BEAT_DIAGNOSTIC_IDS.sceneLineMixed, version: 1, level: "hint", label: "一场戏的成员不在同一条线上", key: ["objects"], inputs: "一场戏的成员所在世界线"},
    {id: BEAT_DIAGNOSTIC_IDS.sceneSingle, version: 1, level: "hint", label: "一场戏的成员少于两条节拍", key: ["objects"], inputs: "一场戏的成员数量"},
    {id: BEAT_DIAGNOSTIC_IDS.simultaneousApart, version: 1, level: "hint", label: "同时组在先后上不挨着", key: ["objects", "line"], inputs: "同时组与线上拍的先后"},
    {id: BEAT_DIAGNOSTIC_IDS.unreachableCause, version: 1, level: "hint", label: "前因在够不着的线上", key: ["objects"], inputs: "拍的前因与世界线树"},
    {id: BEAT_DIAGNOSTIC_IDS.discardedCause, version: 1, level: "hint", label: "前因是落选的备选", key: ["objects"], inputs: "拍的前因与决策的候选组"},
    {id: BEAT_DIAGNOSTIC_IDS.perspectiveAfterRetired, version: 1, level: "hint", label: "讲述排在视角退役之后", key: ["telling"], inputs: "讲述的视角、章序与视角退役章"},
    {id: BEAT_DIAGNOSTIC_IDS.tellingPerspectiveDeleted, version: 1, level: "hint", label: "讲述的视角已删除", key: ["telling"], inputs: "讲述的视角标注与视角记录"},
    {id: BEAT_DIAGNOSTIC_IDS.beatSceneDeleted, version: 1, level: "hint", label: "节拍所属的一场戏已删除", key: ["objects"], inputs: "拍的所属场标注与一场戏记录"},
];
