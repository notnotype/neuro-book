/**
 * Agent 工具（docs/specs/canon/agent-tools.md）给模型看的文字：读取位置与版本、修订与失败怎么写成中文。纯函数，不碰世界；字数上限
 * 在这里截。条目的字段那一段在 `../shared/agent-fields.ts`（作者界面的“AI视图”也用它）。
 */

import type {ReadPosition, Revision} from "@notnotype/nb-canon/schema";

import {valueText} from "../shared/agent-fields";

/** 读取结果第一行的版本串：世界版本加读取输入摘要的前 12 位。`canon_write` 原样带回，解析成读取戳（输出 3）。 */
export const STAMP_INPUT_LENGTH = 12;

export function stampText(version: number, inputDigest: string): string {
    return `${String(version)}·${inputDigest.slice(0, STAMP_INPUT_LENGTH)}`;
}

/** 解析版本串；不合写法为 null。只写版本号（没有摘要）也认，这时只比版本。 */
export function parseStamp(text: string): {readonly version: number; readonly input: string | null} | null {
    const match = /^\s*(\d+)(?:\s*[·.:]\s*([0-9a-f]{4,}))?\s*$/u.exec(text);
    if (match === null) return null;
    return {version: Number(match[1]), input: match[2] ?? null};
}

/** 读取位置写成一句话：“最初”“第 3 章（ch3）末尾”。章的序号与标题由调用方查好给。 */
export function positionText(position: ReadPosition, chapter?: {readonly index: number; readonly title: string | null}): string {
    if (position.kind === "initial") return "最初";
    const line = position.line === undefined || position.line === "main" ? "" : `，线 ${position.line}`;
    // 第二版的读取位置还能落在某条变更之前或之后（第 8 片起 Agent 工具直接用它）。
    if (position.kind !== "chapter") return `变更 ${position.change}${position.kind === "before" ? "之前" : "之后"}${line}`;
    // 章表的 `index` 从 1 数。
    const label = chapter === undefined ? position.chapter : `第 ${String(chapter.index)} 章${chapter.title === null ? "" : `「${chapter.title}」`}（${position.chapter}）`;
    return `${label}${position.edge === "start" ? "开头" : "末尾"}${line}`;
}

/** 截到上限：超了写明截掉了多少字，怎么读全。 */
export function clip(text: string, limit: number, more: string): string {
    if (text.length <= limit) return text;
    return `${text.slice(0, limit)}\n……（已截断，共 ${String(text.length)} 字；${more}）`;
}

/** 修订带来的变化：前 20 处值的改前改后，加套不上的变更数与待处理的增减。 */
export function impactText(impact: Revision["impact"], names: (entry: string) => string): string {
    const lines = impact.values.slice(0, 20).map((value) => `- ${names(value.at.entry)} ${value.at.path}：${valueText(value.before)} → ${valueText(value.after)}`);
    if (impact.values.length > 20) lines.push(`- 另有 ${String(impact.values.length - 20)} 处`);
    for (const at of impact.layouts ?? []) lines.push(`- ${names(at.entry)} 的 ${at.namespace} 模块的版式改了`);
    if (impact.broken.length > 0) lines.push(`- 这次让后面 ${String(impact.broken.length)} 条剧情变更套不上（进了待处理）`);
    if (impact.pendingAdded.length > 0) lines.push(`- 新出现 ${String(impact.pendingAdded.length)} 项待处理`);
    if (impact.pendingResolved.length > 0) lines.push(`- 消掉 ${String(impact.pendingResolved.length)} 项待处理`);
    return lines.join("\n");
}

/**
 * 回话里“该怎么改”按调用者说：四个工具与 eval 的 `canon` 对象能用的东西不同（对象没有 `canon_read`、没有剧情意图），提示不能指向
 * 调用者没有的参数（canon/agent-tools.md 的“eval 里的 canon 对象”）。只有提到工具与参数的那几句分两套，别的共用。
 */
export interface Voice {
    /** 读过之后世界变了：怎么重读。 */
    readonly reread: string;
    /** `version` 从哪里拿。 */
    readonly versionFrom: string;
    /** 几笔累出来的数、有事件的语义档：怎么改。 */
    readonly accumulated: string;
    /** 这个位置上不完整的字段：怎么改。 */
    readonly incomplete: string;
    /** 剧情里加的或改过的列表元素：怎么改。 */
    readonly elementFromChange: string;
    /** `add`、`note` 写在了不能记剧情的地方。 */
    readonly opNotInIntent: string;
    /** 块 id 在哪里看。 */
    readonly blockIds: string;
    /** 一块长到不能整段写回时怎么说（读的一页放不下）；null 是读的时候不分页，没有这个限制。 */
    readonly longBlock: string | null;
    /** 版本串写错时怎么说。 */
    readonly badVersion: string;
}

export const TOOL_VOICE: Voice = {
    reread: "用 canon_read 重读",
    versionFrom: "canon_read 或 canon_lookup 第一行的版本",
    accumulated: "改用 intent: \"story\" 记一笔（op: \"add\" 或 \"note\"），或用 canon_read 的 show: [\"origins\"] 找到那一笔再改。",
    incomplete: "改用 intent: \"story\" 赋一个值。",
    elementFromChange: "改用 intent: \"story\"",
    opNotInIntent: "add、note 只能在 intent: \"story\" 里用",
    blockIds: "canon_read 的 show: [\"text\"] 里方括号中的",
    longBlock: "canon_read 一页读不全",
    badVersion: "version 原样带回 canon_read 第一行的版本",
};

const STORY_ELSEWHERE = "这是剧情里的变化，canon.edit 改不了：用 canon_write 的 intent: \"story\" 记一笔，或告诉作者";

export const OBJECT_VOICE: Voice = {
    reread: "重新 get 或 query",
    versionFrom: "query、get 或上一次 edit 交回的 version",
    accumulated: `${STORY_ELSEWHERE}。`,
    incomplete: `${STORY_ELSEWHERE}。`,
    elementFromChange: STORY_ELSEWHERE,
    opNotInIntent: `canon.edit 没有 add、note；${STORY_ELSEWHERE}`,
    blockIds: "get 读到的 text 里每块的 block",
    longBlock: null,
    badVersion: "version 原样带回 query、get 或上一次 edit 交回的 version",
};

/** 一条失败写成“码、为什么、该怎么改”。`op` 是第几项（从 1 数，给模型看）。 */
export function failureText(failure: {readonly code: string} & Record<string, unknown>, voice: Voice = TOOL_VOICE): string {
    const at = typeof failure.op === "number" ? `第 ${String(failure.op + 1)} 项：` : "";
    switch (failure.code) {
        case "stale-read": {
            const revisions = (failure.revisions as Array<{title: string; by: {kind: string}}> | undefined) ?? [];
            const between = revisions.length === 0 ? "" : `之间的修订：${revisions.slice(0, 5).map((revision) => `“${revision.title}”（${revision.by.kind === "author" ? "作者" : revision.by.kind === "agent" ? "Agent" : revision.by.kind}）`).join("、")}。`;
            return `stale-read：你读过之后世界变了${failure.inputChanged === true ? "（读取的输入变了，例如一章讲哪条线）" : ""}。${between}${voice.reread}，再带新的 version 写。`;
        }
        case "version-conflict":
            return `version-conflict：要改的条目在你读过之后被改过。${voice.reread}再写。`;
        case "value-conflict":
            return `${at}value-conflict：读到的值已经不是现在的值（现在是 ${valueText(failure.current)}）。重读再写。`;
        case "accumulated-value":
            return `${at}accumulated-value：这个值是几笔累出来的，或是有事件的语义档，不能按“改设定”直接改。${voice.accumulated}`;
        case "incomplete-field":
            return `${at}incomplete-field：这个字段在这个位置不完整，不能按“改设定”改。${voice.incomplete}`;
        case "field-unavailable":
            return `${at}field-unavailable：这个字段在这个位置不可用（模块没启用、去掉了、只读或类型不在）。先 addComponent，或换个位置。`;
        case "intent-not-allowed":
            return "intent-not-allowed：在最初不能记剧情变化。给 at 一个章，或改用 intent: \"setting\"。";
        case "result-mismatch":
            return `${at}result-mismatch：写进去以后读到的不是你要的值（读到 ${valueText(failure.got)}）。看一下这个字段的来历再改。`;
        case "validation-failed": {
            const all = (failure.problems as Array<{code: string; path?: string; op?: number; message: string; reason?: string; detail?: unknown}> | undefined) ?? [];
            const problems = all.slice(0, 5);
            const listed = `validation-failed：${problems.map((problem) => `${problemAt(problem.path, problem.op)}${problem.code}（${problemHint(problem.code, voice) ?? problem.message}）`).join("；")}`;
            return `${listed}${inversionText(all.find((problem) => problem.code === "causal-inverted")?.detail)}`;
        }
        case "position-invalid":
            return "position-invalid：这个位置读不到：at 的 {before}、{after} 指的变更不存在、没有先后（还没排先后的拍没有位置），或不在 line 指的世界线上。换一个位置，或用 canon.changes 找有先后的拍。";
        case "busy":
            return "busy：有人正在独占写入。稍后再试，不要重复发。";
        case "world-read-only":
        case "write-unknown":
            return `${failure.code}：世界现在只读。告诉作者。`;
        case "world-format-outdated":
            return "world-format-outdated：这部作品的世界日志是旧格式，要用 nbook migrate <作品目录> 转换以后才能打开。转换前先确认这部作品已经关掉（开着时世界文件被占用，转换会失败）并且备份过。可以把命令给作者，作者让你做时也可以直接运行；转换完重新打开作品。";
        case "cursor-stale":
            return `cursor-stale：一页页读的中途世界变了。${voice.reread}。`;
        case "write-failed": {
            const reason = failureReason(failure);
            return reason === null
                ? "write-failed：写入世界日志失败，原世界未改动。"
                : `write-failed：写入世界日志失败（${reason}），原世界未改动。`;
        }
        // 读与写都会走到这里，不说“写入”。
        default: {
            const reason = failureReason(failure);
            return `${failure.code}：${reason ?? "没有成功"}`;
        }
    }
}

/** 失败对象里的原因文字：世界服务落盘失败（`write-failed`）放 `message`，远程路由层放 `detail`；统一先读 `message` 再读 `detail`。 */
function failureReason(failure: Record<string, unknown>): string | null {
    for (const key of ["message", "detail"] as const) {
        const value = failure[key];
        if (typeof value === "string" && value.trim() !== "") return value.trim();
    }
    return null;
}

/**
 * 因晚于果（revisions.md 输出 28）：列出倒置的边与按规则要往后挪的拍。边的两端写变更 id，让模型能照着改前因的先后或去掉前因；
 * 挪动由作者在界面上“接前因并调整”时做，Agent 不带 `adjust`，所以只列不挪。
 */
function inversionText(detail: unknown): string {
    if (typeof detail !== "object" || detail === null) return "";
    const {inversions, moves} = detail as {inversions?: Array<{cause?: unknown; effect?: unknown}>; moves?: unknown[]};
    const edges = (inversions ?? []).filter((edge) => typeof edge.cause === "string" && typeof edge.effect === "string").map((edge) => `${String(edge.cause)} → ${String(edge.effect)}`);
    if (edges.length === 0) return "";
    const shown = edges.slice(0, 10);
    const more = edges.length > shown.length ? `（另有 ${String(edges.length - shown.length)} 条）` : "";
    const moving = (moves ?? []).filter((id): id is string => typeof id === "string");
    return `。倒置的因果边（前因 → 后果，前因要早于后果）：${shown.join("、")}${more}${moving.length === 0 ? "" : `；要往后挪的拍：${moving.slice(0, 10).join("、")}${moving.length > 10 ? `等 ${String(moving.length)} 条` : ""}`}。整批没有写入：改前因的先后（at 写 {after}、{before}），或去掉这条前因；要连后果一起挪由作者在界面上接前因并调整`;
}

/** 问题出在第几项：定方案时的问题路径就是 `ops[N]`，发布前校验的问题对得上哪一项时带 `op`。 */
function problemAt(path: string | undefined, op?: number): string {
    const index = op ?? (path === undefined ? undefined : /^ops\[(\d+)\]$/u.exec(path)?.[1]);
    return index === undefined ? "" : `第 ${String(Number(index) + 1)} 项 `;
}

/** 内核列出的问题的说明；提到剧情意图的两条按调用者说。 */
function problemHint(code: string, voice: Voice): string | undefined {
    if (code === "element-from-change") return `这一项是某章的剧情变更加的或改过的，不能按“改设定”改或去掉；${voice.elementFromChange}`;
    if (code === "op-not-in-intent") return voice.opNotInIntent;
    return PROBLEM_HINTS[code];
}

const PROBLEM_HINTS: Readonly<Record<string, string>> = {
    "created-in-batch": "这一批新建的东西，初值要写在建它的那一项里",
    "duplicate-address": "同一批里两项改了同一处，合成一项",
    "order-exhausted": "两个兄弟之间放不下了，先把别的兄弟挪开",
    "replace-not-found": "要替换的文字在当前值里没找到",
    "replace-not-unique": "要替换的文字出现了不止一次，给更长、唯一的一段",
    "type-mismatch": "值的类型不对",
    "constraint-violated": "超出了字段的范围",
    "ref-invalid": "引用的条目不存在、已删除或种类不对",
    "invalid-tree": "上级条目不存在、已删除，或上下级连成了环",
    "unknown-field": "没有这个字段",
    "fields-not-declarable": "这个模块不能在条目上加自己的字段",
    "label-taken": "这个模块里已经有一个叫这个名字的字段，换个名字；要恢复一个去掉过的同名字段，先给现在的那个改名",
    "field-fixed": "这是模块固定的字段，不能改名、去掉",
    "field-missing": "条目上没有这个自己加的字段，或它已经是这个状态（去掉过的再去掉、没去掉的再恢复）",
    "field-referenced": "还有别的字段拿它当上限，或上限指向的字段不在；先改那个字段",
    "name-empty": "条目要有名字，不能是空的或只有空白",
    "id-taken": "已经有了：字段的 id 已经用过（不写 id，让系统按名字生成），或这个条目已经有这个模块",
    "number-without-basis": "每个数都要有依据（原文、推出的差额、作者给的或估计）",
    "basis-mismatch": "数的依据对不上：引的原文里没有这个数，或推出它的核对点不在同一处",
    "quote-not-found": "依据引的原文在正文与讲述里都找不到",
    "causal-inverted": "前因的先后不早于后果",
    "invalid-at": "先后写错了：{after}、{before} 指向的变更要存在且有先后，不能成环；不收先后键本身",
    "invalid-certainty": "设想的变更不能记账，已记账的不能改成设想",
    "invalid-causal": "前因指向不存在的变更、自己，或几条前因连成了环",
    "invalid-telling": "讲述写错了：来源、章与章里第几要合规则，细纲转正文写原来那条讲述的 id",
    "telling-ambiguous": "这条变更在这一章有几条细纲讲述，转正文要写原来那条的 id",
    "record-kind-unknown": "没有登记这个记录种类（插件没启用或写错了）",
    "record-version-unsupported": "记录的 version 不是登记的版本（失败说明里有登记的版本）",
    "record-invalid": "记录的载荷或合并目标不合规则",
};

/**
 * 改法清单（canon_write 的说明与 eval 的 `canon.edit` 的说明共用这一份，免得两份各自漂移）。`add`、`note` 只在剧情意图里有，
 * `canon.edit` 没有剧情意图，按开头的 `add（` 去掉那一行（`agent-object.ts`）。
 */
export const WRITE_OPS: readonly string[] = [
    "entry 写条目 id、名字，或同一批 create 的 \"$代号\"（支持同批任意 create 的前向引用与双向互引）。field 写“模块.字段”，列表元素写“模块.字段[元素].子字段”；模块、字段、元素写 id 或名字都行。名字、简介、别名用 op 本身或 field \"名字\"/\"简介\"。",
    "op：create（name、kind、可选 key 代号、parent、folder、summary、aliases、components 模块列表（不写时用这个种类默认的模块，例如人物带人物与形象；写 [] 是不要默认）、fields 初值 {\"模块.字段\": 值}、text 主文字）；",
    "set（entry、field、value）；replace（entry、field、find、with，把恰好出现一次的 find 换成 with）；",
    "add（entry、field、delta，只在 story）；note（entry、field、text，语义档记一句，只在 story）；",
    "listAdd（entry、field 列表、value 元素 {子字段: 值}，以条目为键的列表另写 target 条目）；listRemove（entry、field 写到元素）；",
    "aliases（entry、add、remove）；addBlock（entry、text、after 块 id：放在它后面，null 放在最前，不写放在最后）；removeBlock（entry、block）；",
    "addComponent、removeComponent（entry、component 模块）；move（entry、parent 上级或 null、after 兄弟或 null、folder、kind）；delete、restore（entry）。",
    "有的模块（canon_read 里标着“可以加字段”）能在某个条目上加它自己的字段：addField（entry、component 模块、label 显示名、kind 缺省 text（还有 number、enum、boolean、list、image、ref），可带 unit、min、max、options、suggestions、precision（\"exact\" 缺省或 \"semantic\"）、value 初值）；renameField（entry、field、label）；removeField（entry、field，数据保留）；restoreField（entry、field，恢复去掉过的）。create 与 addComponent 可以带 declare：create 写 {\"模块\": [声明…]}，addComponent 写 [声明…]。",
    "这一批新建的东西初值写在建它的那一项里，后面不能再改它。引用字段的值写条目名字或 id。",
    "主文字按块存，一块里可以有几段，分块由你定：create 的 text 是一块，addBlock 加一块。会随剧情变的、带秘密的内容各自单独成块，因为剧情里的文字变化是整块替换，给写手的简报按块决定给不给。",
    "主文字是 Markdown 加标签：<V of=\"模块.字段\" /> 写本条目字段的值，<V entry=\"条目 id\" of=\"模块.字段\" /> 写别的条目的；<V expr=\"panel.魔力 >= 1000\" /> 写算出来的值（式子里的字符串用单引号，可用 round、floor、ceil、min、max、abs、percent）；<If test=\"式子\">…<ElseIf test=\"…\" />…<Else />…</If> 按条件写一段之内的文字；<Ref id=\"条目 id\" /> 写条目的名字（同一批任意 create 的条目在 entry、id、ref('…') 里写 \"$代号\"，含前向与互引）；<Image of=\"模块.图片字段\" alt=\"说明\" /> 或 <Image src=\"路径\" alt=\"说明\" />。要在正文里写 < 加大写字母，写成 \\<。",
    "canon_read 读到的标签带着值：<V of=\"panel.魔力\">3110</V>，以及 label、incomplete、unavailable、value、name、path 这些属性。它们只给你看，存下时程序会去掉：set text[块] 整块换掉时照抄带值的写法就行；replace 的 find 是在读到的带值写法里找的，要与读到的一字不差（标签连同属性与中间的值），或者只找标签以外的文字。文字里改了值不会写进字段，改值用 set 写那个字段。canon_read 一页读不全的长块只能用 replace 改局部。",
];
