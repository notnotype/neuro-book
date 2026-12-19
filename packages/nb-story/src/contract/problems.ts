/**
 * 失败的文字表（docs/specs/story/queries.md 的“失败与恢复”）。一个失败带着码、问题名与参数；同一个码下的几种具体情形是
 * 几个问题。这里给每个问题两份文字：
 * - `zh` 给用户（命令行给人看的输出、网页）与问答的模型；
 * - `en` 是开发诊断，进 Error 的 `message`、`--json` 与 HTTP 的 `message`。
 *
 * 调用方只按码分支。问题名与参数只用来取文字：它们过 HTTP、进抽取的状态文件，所以参数要能写成 JSON；改掉或删掉一个
 * 问题名之后，拿着旧数据的一方按码取通用文字。
 *
 * `code` 为 null 的是嵌在别的问题里的一截原因，不单独当失败抛出。
 */

import type {StoryErrorCode} from "../core/errors";

export type QaErrorCode = "qa_unconfigured" | "qa_config_write_failed" | "config_conflict" | "full_read_unavailable" | "qa_not_continuable" | "qa_busy" | "qa_position_fixed" | "qa_conflict";
export type SkillErrorCode = "skill_exists" | "skill_target_invalid" | "skill_install_failed";
/** 抽取任务停下的码里不属于书库的两个。 */
export type IngestFailureCode = "ingest_bad_reply" | "model_failed";
/** 查看器自己的两个：服务内部出错，以及连不上服务。 */
export type ViewerErrorCode = "internal" | "network" | "page";
export type ProblemCode = StoryErrorCode | QaErrorCode | SkillErrorCode | IngestFailureCode | ViewerErrorCode;

/** 嵌在参数里的另一个问题；也可以直接是一段原文（系统错误、服务的原话）。 */
export interface NestedProblem {
    readonly problem: string;
    readonly params: object;
}
export type Detail = string | NestedProblem;

type Render = (detail: Detail) => string;
interface Entry<C extends ProblemCode | null, P extends object> {
    readonly code: C;
    readonly zh: (params: P, text: Render) => string;
    readonly en: (params: P, text: Render) => string;
}

function entry<const C extends ProblemCode | null, P extends object = object>(code: C, zh: Entry<C, P>["zh"], en: Entry<C, P>["en"]): Entry<C, P> {
    return {code, zh, en};
}

interface Book {readonly book: string}
interface At {readonly chapter: number; readonly paragraph: number}
interface WithDetail {readonly detail: Detail}

const mib = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);

export const PROBLEMS = {
    // ---- 书库 ----
    "book-missing": entry("book_not_found", (p: Book) => `书库里没有书 ${p.book}`, p => `No book ${p.book} in the library`),
    "library-empty": entry("book_not_found", () => "书库里还没有书", () => "The library has no books"),
    "book-removed": entry("book_not_found", (p: Book) => `书 ${p.book} 已被删除`, p => `Book ${p.book} was removed`),
    "book-regenerated": entry("book_not_found", (p: Book) => `书 ${p.book} 已换了一代`, p => `Book ${p.book} is a different generation now`),
    "book-removed-or-regenerated": entry("book_not_found", (p: Book) => `书 ${p.book} 已被删除或换了一代`, p => `Book ${p.book} was removed or is a different generation now`),
    "open-book-removed": entry("book_not_found", () => "书已被删除", () => "The book was removed"),
    "open-book-regenerated": entry("book_not_found", () => "书已换了一代", () => "The book is a different generation now"),
    "book-unstable": entry("book_not_found", (p: Book) => `书 ${p.book} 正在被反复删除与导入，没能固定一代`, p => `Book ${p.book} keeps being removed and imported; no generation could be pinned`),
    "book-data-unstable": entry("book_not_found", (p: Book) => `书 ${p.book} 正在被反复提交或删除，没能读到一致的抽取数据`, p => `Book ${p.book} keeps being committed or removed; no consistent extraction data could be read`),
    "book-without-ingest": entry("book_not_found", (p: Book) => `书 ${p.book} 没有抽取记录`, p => `Book ${p.book} has no ingest record`),
    "book-unspecified": entry("book_ambiguous", (p: {books: readonly string[]}) => `书库里有 ${p.books.length} 本书，请指定 book：${p.books.join("、")}`, p => `The library has ${p.books.length} books, specify one: ${p.books.join(", ")}`),
    "book-id-ingesting": entry("book_exists", (p: Book) => `书 id ${p.book} 正在抽取`, p => `Book id ${p.book} is being ingested`),
    "book-id-of-ingest": entry("book_exists", (p: Book) => `书 id ${p.book} 已被抽取占用`, p => `Book id ${p.book} is taken by an ingest`),
    "book-id-of-import": entry("book_exists", (p: Book) => `书 id ${p.book} 已被导入占用`, p => `Book id ${p.book} is taken by an import`),
    "book-id-taken": entry("book_exists", (p: Book) => `书 id ${p.book} 已被占用`, p => `Book id ${p.book} is taken`),
    "book-imported": entry("book_exists", (p: Book) => `书 ${p.book} 是导入数据文件得来的，不能抽取`, p => `Book ${p.book} came from an imported data file and cannot be ingested`),
    "book-id-imported": entry("book_exists", (p: Book) => `书 id ${p.book} 是导入数据文件得来的书，不能抽取；换一个书名或 --id`, p => `Book id ${p.book} came from an imported data file and cannot be ingested; use another title or --id`),
    "book-id-invalid": entry("invalid_params", (p: Book) => `书 id 只能用小写字母、数字与短横线：${p.book}`, p => `A book id may only use lowercase letters, digits and hyphens: ${p.book}`),
    "library-format": entry("unsupported_format", (p: {path: string}) => `书库格式版本不认识（${p.path}），只能读`, p => `Unknown library format (${p.path}); read only`),
    "book-format": entry("unsupported_format", (p: Book & {format: unknown}) => `书 ${p.book} 的格式版本 ${String(p.format)} 不认识，只能读`, p => `Unknown format ${String(p.format)} of book ${p.book}; read only`),
    "import-unreadable": entry("invalid_params", (p: {file: string}) => `读不了导入文件 ${p.file}`, p => `Cannot read the import file ${p.file}`),
    "import-not-json": entry("unsupported_format", () => "导入文件不是 JSON", () => "The import file is not JSON"),
    "import-not-graph": entry("unsupported_format", (p: WithDetail, t) => `导入文件不是 V9 记忆图：${t(p.detail)}`, (p, t) => `The import file is not a V9 graph: ${t(p.detail)}`),
    "import-features-conflict": entry("unsupported_format", (p: WithDetail, t) => `导入文件的开关与记录冲突：${t(p.detail)}`, (p, t) => `The feature switches of the import file contradict its records: ${t(p.detail)}`),
    "ledger-off-with-records": entry(null, (p: {count: number}) => `book.features.ledger 是 false，却有 ${p.count} 条数值记录`, p => `book.features.ledger is false, yet there are ${p.count} ledger records`),
    "secrets-off-with-records": entry(null, (p: {count: number}) => `book.features.secrets 是 false，却有 ${p.count} 个秘密`, p => `book.features.secrets is false, yet there are ${p.count} secrets`),
    "view-state-too-large": entry("state_too_large", (p: {bytes: number; limit: number}) => `界面状态 ${p.bytes} 字节，超过上限 ${p.limit}`, p => `The view state takes ${p.bytes} bytes, over the limit of ${p.limit}`),

    // ---- 查询 ----
    "entity-not-yet": entry("entity_not_found", (p: {entity: string}) => `对象 ${p.entity} 在这个阅读位置还没出现`, p => `Entity ${p.entity} has not appeared yet at this reading position`),
    "entity-unknown": entry("entity_not_found", (p: {entity: string}) => `这个阅读位置没有叫“${p.entity}”的对象`, p => `No entity is called "${p.entity}" at this reading position`),
    "entity-ambiguous": entry(
        "entity_ambiguous",
        (p: {entity: string; candidates: readonly string[]}) => `“${p.entity}”对应 ${p.candidates.length} 个对象，请改用 id：${p.candidates.join("、")}`,
        p => `"${p.entity}" matches ${p.candidates.length} entities, use an id: ${p.candidates.join(", ")}`,
    ),
    "track-unknown": entry("entity_not_found", (p: {track: string}) => `这个阅读位置没有“${p.track}”这项数值`, p => `No ledger track "${p.track}" at this reading position`),
    "track-ambiguous": entry(
        "entity_ambiguous",
        (p: {track: string; owners: readonly string[]}) => `“${p.track}”有 ${p.owners.length} 个主人，请用 owner 指定：${p.owners.join("、")}`,
        p => `"${p.track}" has ${p.owners.length} owners, specify owner: ${p.owners.join(", ")}`,
    ),
    "cursor-book-removed": entry("cursor_invalid", () => "分页游标对应的书已删除，请从第一页重新取", () => "The book of this cursor was removed; start from the first page"),
    "cursor-stale": entry("cursor_invalid", () => "分页游标已失效（书被删除、换了一代、抽取进度变了或参数不同），请从第一页重新取", () => "The cursor is stale (book removed or regenerated, ingest advanced, or different parameters); start from the first page"),
    "perspective-without-knowledge": entry("invalid_params", (p: {entity: string}) => `${p.entity} 在这个阅读位置还没有知情记录，不能作视角`, p => `${p.entity} has no knowledge records at this reading position and cannot be a perspective`),
    "method-unknown": entry("invalid_params", (p: {method: string}) => `没有方法 ${p.method}`, p => `No method ${p.method}`),
    "method-not-of-book": entry("invalid_params", (p: {method: string}) => `${p.method} 不是书级方法`, p => `${p.method} is not a method of an open book`),
    "params-invalid": entry("invalid_params", (p: {method: string; detail: string}) => `参数不符合 ${p.method} 的 schema：${p.detail}`, p => `The parameters do not match the schema of ${p.method}: ${p.detail}`),
    "chapter-missing": entry("position_out_of_range", (p: {chapter: number}) => `没有第 ${p.chapter} 章`, p => `No chapter ${p.chapter}`),
    "paragraph-missing": entry("position_out_of_range", (p: At) => `第 ${p.chapter} 章没有第 ${p.paragraph} 段`, p => `Chapter ${p.chapter} has no paragraph ${p.paragraph}`),
    "paragraph-out-of-chapter": entry("position_out_of_range", (p: At & {last: number}) => `第 ${p.chapter} 章没有第 ${p.paragraph} 段（共 ${p.last} 段）`, p => `Chapter ${p.chapter} has no paragraph ${p.paragraph} (${p.last} in total)`),
    "range-out-of-chapter": entry("position_out_of_range", () => "原文范围超出这一章的段数", () => "The source range exceeds the paragraphs of the chapter"),
    "range-reversed": entry("invalid_params", () => "原文范围的终点在起点之前", () => "The source range ends before it starts"),
    "chapter-beyond-position": entry("beyond_position", (p: {chapter: number}) => `第 ${p.chapter} 章在阅读位置之后`, p => `Chapter ${p.chapter} is after the reading position`),
    "record-missing": entry("record_not_found", (p: {id: string}) => `这个阅读位置没有说法或情节 ${p.id}`, p => `No statement or episode ${p.id} at this reading position`),

    // ---- 修订 ----
    "evidence-form": entry("evidence_invalid", (p: {text: string}) => `依据位置要写成“章.段”，例如 5.75：${p.text}`, p => `Evidence must be written as chapter.paragraph, for example 5.75: ${p.text}`),
    "evidence-chapter-missing": entry("evidence_invalid", (p: {chapter: number; text: string}) => `第 ${p.chapter} 章没有抽取（依据位置 ${p.text}）`, p => `Chapter ${p.chapter} is not ingested (evidence ${p.text})`),
    "evidence-paragraph-missing": entry("evidence_invalid", (p: At & {last: number}) => `第 ${p.chapter} 章没有第 ${p.paragraph} 段（共 ${p.last} 段）`, p => `Chapter ${p.chapter} has no paragraph ${p.paragraph} (${p.last} in total)`),
    "revision-entity-unknown": entry("revision_target_not_found", (p: {entity: string; at: string}) => `书里没有叫“${p.entity}”的对象，或它在 ${p.at} 之前还没出现`, p => `No entity is called "${p.entity}", or it has not appeared before ${p.at}`),
    "revision-entity-ambiguous": entry(
        "entity_ambiguous",
        (p: {entity: string; ids: readonly string[]}) => `“${p.entity}”对应 ${p.ids.length} 个对象，请改用 id：${p.ids.join("、")}`,
        p => `"${p.entity}" matches ${p.ids.length} entities, use an id: ${p.ids.join(", ")}`,
    ),
    "revision-entity-not-yet": entry("revision_target_not_found", (p: {entity: string; at: string}) => `对象 ${p.entity} 在 ${p.at} 之前还没出现`, p => `Entity ${p.entity} has not appeared before ${p.at}`),
    "statement-missing": entry("revision_target_not_found", (p: {statement: string}) => `书里没有说法 ${p.statement}`, p => `No statement ${p.statement} in the book`),
    "name-missing": entry("revision_target_not_found", (p: {entity: string; text: string}) => `${p.entity}名下没有称呼“${p.text}”`, p => `${p.entity} has no name "${p.text}"`),
    "statement-not-confirmable": entry("revision_not_candidate", (p: {statement: string}) => `说法 ${p.statement} 不是候选身份说法，不能确认`, p => `Statement ${p.statement} is not a candidate identity and cannot be confirmed`),
    "statement-not-rejectable": entry("revision_not_candidate", (p: {statement: string}) => `说法 ${p.statement} 不是连两个对象的身份说法，不能驳回`, p => `Statement ${p.statement} does not identify two entities and cannot be rejected`),
    "link-same-entity": entry("revision_conflict", () => "要连的两个是同一个对象", () => "Both ends of the link are the same entity"),
    "kind-unchanged": entry("revision_conflict", (p: {entity: string; at: string}) => `${p.entity}在 ${p.at} 已经是这个种类`, p => `${p.entity} already has this kind at ${p.at}`),
    "move-to-same-entity": entry("revision_conflict", () => "称呼要挪给另一个对象", () => "The name must move to another entity"),
    "name-already-moved": entry("revision_conflict", (p: {text: string; entity: string; at: string}) => `称呼“${p.text}”从 ${p.at} 起已经属于${p.entity}`, p => `The name "${p.text}" already belongs to ${p.entity} from ${p.at}`),
    "nothing-to-undo": entry("revision_conflict", () => "待确认与已自动关闭的项没有可撤销的决定", () => "Pending and automatically closed items have no decision to undo"),
    "revision-missing": entry("revision_not_found", (p: {revision: string}) => `没有修订 ${p.revision}`, p => `No revision ${p.revision}`),
    "revision-already-undone": entry("revision_conflict", (p: {revision: string}) => `修订 ${p.revision} 已经撤销过了`, p => `Revision ${p.revision} is already undone`),
    "revisions-format": entry("unsupported_format", (p: {file: string; format: unknown}) => `修订文件 ${p.file} 的格式版本 ${String(p.format)} 不认识`, p => `Unknown format ${String(p.format)} of the revision file ${p.file}`),
    "revisions-read-busy": entry("revision_conflict", () => "修订文件一直在被别的进程更新，这次没读稳，请再试一次", () => "Other processes keep updating the revision file; reading it gave up"),
    "revisions-write-busy": entry("revision_conflict", () => "修订文件一直被别的进程更新，这次没写成，请再试一次", () => "Other processes keep updating the revision file; writing it gave up"),

    // ---- 抽取 ----
    "source-unreadable": entry("invalid_params", (p: {file: string}) => `读不了原文文件 ${p.file}`, p => `Cannot read the source file ${p.file}`),
    "source-not-file": entry("invalid_params", (p: {file: string}) => `${p.file} 不是文件`, p => `${p.file} is not a file`),
    "source-too-large": entry("ingest_bad_text", (p: {bytes: number}) => `原文文件有 ${mib(p.bytes)} MiB，超过 32 MiB 的上限`, p => `The source file takes ${mib(p.bytes)} MiB, over the limit of 32 MiB`),
    "upload-too-large": entry("ingest_bad_text", () => "文件超过 32 MiB 的上限", () => "The file exceeds the limit of 32 MiB"),
    "source-not-utf8": entry("ingest_bad_text", () => "原文不是 UTF-8 编码；只收 UTF-8 的 TXT，请先转换编码", () => "The source is not UTF-8; only UTF-8 text is accepted"),
    "source-without-chapters": entry("ingest_bad_text", () => "原文里找不到章标题（例如“第一章”“第 1 章”“楔子”），切不出章；用 --preview 看切章结果", () => "No chapter headings were found in the source; check the split with --preview"),
    "source-fewer-chapters": entry("ingest_text_changed", (p: {chapters: number; saved: number}) => `原文文件只有 ${p.chapters} 章，比已保存的 ${p.saved} 章少；改稿重抽不支持`, p => `The source has ${p.chapters} chapters, fewer than the ${p.saved} saved ones; ingesting an edited manuscript again is not supported`),
    "source-chapter-changed": entry(
        "ingest_text_changed",
        (p: At) => `第 ${p.chapter} 章与已保存的不一样（第 ${p.paragraph} 段起不同）；改稿重抽不支持：换一个书名重新抽，或删掉这本书后重抽`,
        p => `Chapter ${p.chapter} differs from the saved one from paragraph ${p.paragraph} on; ingesting an edited manuscript again is not supported: use another title, or remove the book first`,
    ),
    "ingest-features-fixed": entry(
        "invalid_params",
        (p: Book & {feature: "ledger" | "secrets"; on: boolean}) => `书 ${p.book} 新建时定的是“${{ledger: "记录数值", secrets: "记录秘密"}[p.feature]}”${p.on ? "开" : "关"}，开关只能在新建时设；要换请删除这本书后重抽`,
        p => `Book ${p.book} was created with "${p.feature}" ${p.on ? "on" : "off"}; switches can only be set when the book is created`,
    ),
    "ingest-without-source": entry("invalid_params", () => "没有给原文，也没有给书 id", () => "Neither a source nor a book id was given"),
    "ingest-running": entry("ingest_running", (p: Book) => `书 ${p.book} 已有抽取任务在运行`, p => `Book ${p.book} already has an ingest running`),
    "ingest-running-elsewhere": entry("ingest_running", (p: Book) => `书 ${p.book} 正在别的进程里抽取，先在那里停下它`, p => `Book ${p.book} is being ingested by another process; stop it there first`),
    "ingest-running-in-cli": entry("ingest_running", () => "这本书正在命令行里抽取，在运行它的终端里按 Ctrl-C 停止", () => "The book is being ingested from a terminal; press Ctrl-C there to stop it"),
    "service-stopping": entry("ingest_running", () => "服务正在停止，不再接受新的抽取", () => "The service is stopping and accepts no new ingest"),
    "content-not-base64": entry("invalid_params", () => "content 不是 base64", () => "content is not base64"),
    "title-or-id-missing": entry("invalid_params", () => "要给书名（title）或书 id（id）", () => "Either title or id is required"),
    "gzip-broken": entry("invalid_params", () => "gzip 文件解不开", () => "The gzip file cannot be decompressed"),
    "graph-not-json": entry("unsupported_format", () => "文件不是 JSON，不是 V9 记忆图", () => "The file is not JSON, hence not a V9 graph"),
    "graph-not-v9": entry("unsupported_format", () => "文件不是 V9 记忆图", () => "The file is not a V9 graph"),
    "graph-without-title": entry("invalid_params", () => "文件里没有书名，请给书名（title）或书 id（id）", () => "The file has no book title; give title or id"),
    "skill-agent-unknown": entry("invalid_params", (p: {agents: readonly string[]}) => `agent 只能是 ${p.agents.join("、")}`, p => `agent must be one of ${p.agents.join(", ")}`),
    "bad-reply": entry(
        "ingest_bad_reply",
        (p: {chapter: number; step: string; why: "truncated" | "not-json" | "incomplete"; saved: string | null}) =>
            `第 ${p.chapter} 章${(INGEST_STEP_TEXT as Readonly<Record<string, string | undefined>>)[p.step] ?? p.step}：${{truncated: "回复被截断", "not-json": "回复不是 JSON", incomplete: "回复缺本章的内容"}[p.why]}，重发一次后仍是这样${p.saved === null ? "" : `（两次回复的原文留在书库的 ${p.saved}）`}`,
        p => `Chapter ${p.chapter}, step ${p.step}: the reply is ${p.why}, also after one retry${p.saved === null ? "" : ` (both replies are kept in ${p.saved})`}`,
    ),
    "bad-records": entry(
        "ingest_bad_reply",
        // issues 是编译检查给模型看的说明，原样带着。
        (p: {chapter: number; stage: "after-drop" | "written" | "before-commit"; issues: readonly string[]}) => `第 ${p.chapter} 章${{"after-drop": "丢弃了修不好的记录之后仍有问题", written: "仍有错误", "before-commit": "提交前书的数据仍有错误"}[p.stage]}：${p.issues.join("；")}`,
        p => `Chapter ${p.chapter} still has invalid records (${p.stage}): ${p.issues.join("; ")}`,
    ),
    "model-key-missing": entry(
        "model_failed",
        (p: {variable: string | null}) => `模型的密钥环境变量${p.variable === null ? "" : ` ${p.variable} `}没有设置（nbstory 只认启动时的环境变量，不读家目录的 .env）`,
        p => `The environment variable${p.variable === null ? "" : ` ${p.variable}`} with the model key is not set (nbstory only reads the environment it was started with, not ~/.env)`,
    ),
    "model-request-too-large": entry(
        "model_failed",
        (p: {detail: string}) => `网关拒绝了这次请求：请求太大（413）。网关对单次请求的大小有上限，书越往后请求越大；换一个上限更大的网关（nbstory config set ingest.model …）后再接着抽。网关的原话：${p.detail}`,
        p => `The gateway rejected the request as too large (413): ${p.detail}`,
    ),
    /** 服务的原话或本机错误的原文在 `detail`；主句只说是哪一类。 */
    "model-failed": entry("model_failed", (p: {kind: string; detail: string}) => `${MODEL_FAILURE_TEXT[p.kind] ?? "模型出错"}（${p.detail}）`, p => p.detail),
    // 本层自己判定的几种，没有服务的原话可给，各有整句。
    "model-timeout": entry("model_failed", () => "请求超时", () => "The request timed out"),
    "model-connection-failed": entry("model_failed", (p: {detail: string}) => `连接失败：${p.detail}`, p => `Connection failed: ${p.detail}`),
    "model-aborted": entry("model_failed", () => "被中止", () => "Aborted"),
    "model-runaway": entry("model_failed", (p: {characters: number}) => `模型跑飞：写了 ${p.characters} 个字之后只输出空白`, p => `The model ran away: only whitespace after ${p.characters} characters`),
    "model-attempt-too-long": entry("model_failed", (p: {seconds: number}) => `一次请求超过 ${p.seconds} 秒没有结束`, p => `The request did not finish within ${p.seconds} s`),
    "model-stream-broken": entry("model_failed", (p: {detail: string}) => `读回复的流时连接断了：${p.detail}`, p => `The connection broke while reading the reply stream: ${p.detail}`),
    "model-stream-unfinished": entry("model_failed", () => "回复的流没有结束原因就断了", () => "The reply stream ended without a finish reason"),
    "model-silent": entry("model_failed", (p: {seconds: number}) => `${p.seconds} 秒内没有回应`, p => `No response within ${p.seconds} s`),
    "model-not-finished": entry("model_failed", (p: {reason: string}) => `模型没有正常结束（${p.reason}）`, p => `The model did not finish normally (${p.reason})`),

    // ---- 问答记录 ----
    "qa-record-missing": entry("qa_record_not_found", (p: {id: string}) => `没有问答记录 ${p.id}（不存在、已删除，或属于这本书的另一代）`, p => `No QA record ${p.id} (missing, removed, or of another generation of the book)`),
    "qa-record-broken": entry("qa_record_broken", (p: {id: string} & WithDetail, t) => `问答记录 ${p.id} 已损坏（${t(p.detail)}），可以用 nbstory qa rm 删除`, (p, t) => `QA record ${p.id} is broken: ${t(p.detail)}`),
    "record-not-json": entry(null, (p: {detail: string}) => `不是 JSON：${p.detail}`, p => `not JSON: ${p.detail}`),
    "record-field-invalid": entry(null, (p: {detail: string}) => `字段不对：${p.detail}`, p => `invalid field: ${p.detail}`),
    "record-log-not-own": entry(null, () => "log.file 不是这个对话的日志", () => "log.file is not the log of this conversation"),
    "record-id-mismatch": entry(null, () => "id 与文件名不符", () => "the id does not match the file name"),
    "record-answered-without-answer": entry(null, () => "已答的一轮要恰有答案或文字回复之一", () => "an answered turn must have exactly one of answer and reply"),
    "record-unanswered-with-answer": entry(null, () => "没答的一轮带着答案", () => "an unanswered turn carries an answer"),
    "log-missing": entry(null, () => "会话日志不在了", () => "the session log is gone"),
    "log-unreadable": entry(null, (p: {detail: string}) => `会话日志读不出来（${p.detail}）`, p => `the session log cannot be read (${p.detail})`),
    "log-digest-mismatch": entry(null, () => "会话日志与记录里的摘要对不上（被改过或损坏）", () => "the session log does not match the digest in the record"),
    "log-earlier-version": entry(null, () => "这个对话是用早先版本的问答开始的，只能查看", () => "the conversation was started by an earlier version and is read only"),
    "log-line-unreadable": entry(null, () => "会话日志有读不成的行", () => "the session log has unreadable lines"),
    "log-invalid": entry(null, (p: {detail: string}) => `会话日志读不成：${p.detail}`, p => `the session log is invalid: ${p.detail}`),
    "session-not-restored": entry(null, (p: {detail: string}) => `恢复会话失败（${p.detail}）`, p => `the session could not be restored (${p.detail})`),
    "position-unreadable": entry(null, (p: {at: string}) => `阅读位置 ${p.at} 所在的章现在读不到了`, p => `the chapter of the reading position ${p.at} can no longer be read`),
    "position-not-written": entry(null, () => "阅读位置没有写进会话日志", () => "the reading position did not reach the session log"),
    "first-turn-running": entry(null, () => "第一轮还在运行", () => "the first turn is still running"),
    "first-turn-unsaved": entry(null, () => "第一轮没有保存，不能续问", () => "the first turn was not saved and cannot be continued"),

    // ---- 问答 ----
    "not-continuable": entry("qa_not_continuable", (p: {id: string} & WithDetail, t) => `对话 ${p.id} 不能续问：${t(p.detail)}。请开新对话`, (p, t) => `Conversation ${p.id} cannot be continued: ${t(p.detail)}`),
    "position-not-changeable": entry("qa_not_continuable", (p: {id: string} & WithDetail, t) => `对话 ${p.id} 不能改阅读位置：${t(p.detail)}`, (p, t) => `The reading position of conversation ${p.id} cannot be changed: ${t(p.detail)}`),
    "position-fixed": entry("qa_position_fixed", (p: {id: string}) => `对话 ${p.id} 是全读对话，阅读位置不能改：开新对话`, p => `Conversation ${p.id} reads the full text, its reading position is fixed`),
    "conversation-changed": entry("qa_conflict", (p: {id: string}) => `对话 ${p.id} 在这期间被别处改了（追问、改位置或删除），阅读位置没有改`, p => `Conversation ${p.id} was changed elsewhere meanwhile; the reading position was not changed`),
    "position-book-gone": entry("qa_conflict", () => "阅读位置没有改：书已被删除或换了代", () => "The reading position was not changed: the book was removed or regenerated"),
    "position-book-format": entry("qa_conflict", () => "阅读位置没有改：书的格式不认识", () => "The reading position was not changed: unknown book format"),
    "full-read-too-long": entry(
        "full_read_unavailable",
        (p: {at: string; chars: number; limit: number}) => `阅读位置 ${p.at} 以前的原文有 ${p.chars} 字，超过全读上限 ${p.limit} 字：改用图当目录，或调大 fullReadMaxChars`,
        p => `The text up to ${p.at} has ${p.chars} characters, over the full-read limit of ${p.limit}`,
    ),
    "conversation-closing": entry("qa_busy", () => "这个对话或这本书正在删除，或服务正在停止", () => "The conversation or the book is being removed, or the service is stopping"),
    "conversation-running": entry("qa_busy", (p: {id: string}) => `对话 ${p.id} 已有一轮在运行`, p => `Conversation ${p.id} already has a turn running`),
    "position-while-running": entry("qa_busy", (p: {id: string}) => `对话 ${p.id} 有一轮在运行，等它结束后再改阅读位置`, p => `Conversation ${p.id} has a turn running; change the reading position after it ends`),
    "continue-with-mode": entry("invalid_params", () => "续问时做法与作答方式取对话开始时的，不能再给 mode 或 answer；阅读位置可以用 at 改", () => "mode and answer are fixed when the conversation starts; only at can change"),
    "model-not-candidate": entry("invalid_params", (p: {model: string}) => `模型 ${p.model} 不在配置的候选模型里`, p => `Model ${p.model} is not a configured candidate`),
    "thinking-without-model": entry("invalid_params", () => "给 thinking 时要同时给 model", () => "thinking requires model"),
    "thinking-unsupported": entry(
        "invalid_params",
        (p: {model: string; thinking: string; efforts: readonly string[]}) => (p.efforts.length === 0 ? `模型 ${p.model} 不支持选推理档` : `模型 ${p.model} 不支持推理档 ${p.thinking}（支持 ${p.efforts.join("、")}）`),
        p => `Model ${p.model} does not support the effort ${p.thinking} (supported: ${p.efforts.join(", ") || "none"})`,
    ),

    // ---- 配置 ----
    "config-invalid": entry("qa_unconfigured", (p: {path: string; problems: readonly Detail[]}, t) => `问答配置${p.path === "" ? "" : ` ${p.path} `}不对：${p.problems.map(t).join("；")}`, (p, t) => `The configuration${p.path === "" ? "" : ` ${p.path}`} is invalid: ${p.problems.map(t).join("; ")}`),
    /** 网页整份写入的配置过不了校验：同 `config-invalid`，码是用法错误。 */
    "config-rejected": entry("invalid_params", (p: WithDetail, t) => t(p.detail), (p, t) => t(p.detail)),
    "config-unreadable": entry("qa_unconfigured", (p: {path: string; detail: string}) => `读不出问答配置 ${p.path}（${p.detail}）`, p => `Cannot read the configuration ${p.path} (${p.detail})`),
    "config-not-json": entry("qa_unconfigured", (p: {path: string}) => `问答配置 ${p.path} 不是 JSON`, p => `The configuration ${p.path} is not JSON`),
    "config-missing": entry("qa_unconfigured", (p: {path: string}) => `读不到问答配置 ${p.path}：先用 nbstory config init 写好它（字段见 docs/specs/story/qa.md 的“配置”）`, p => `No configuration at ${p.path}; write it with nbstory config init`),
    "config-write-failed": entry("qa_config_write_failed", (p: {path: string} & WithDetail, t) => `写不了问答配置 ${p.path}：${t(p.detail)}`, (p, t) => `Cannot write the configuration ${p.path}: ${t(p.detail)}`),
    "config-leftover": entry(null, (p: {detail: string; temporary: string; cleanup: string}) => `${p.detail}；临时文件 ${p.temporary} 没能删掉：${p.cleanup}`, p => `${p.detail}; the temporary file ${p.temporary} could not be removed: ${p.cleanup}`),
    "config-locked": entry(null, (p: {seconds: number}) => `另一个程序正在写它，等了 ${p.seconds} 秒还没写完`, p => `another program is writing it and did not finish within ${p.seconds} s`),
    "config-changed": entry("config_conflict", (p: {path: string}) => `问答配置 ${p.path} 在你读取之后被别处改过了：重新读取再改`, p => `The configuration ${p.path} was changed elsewhere after it was read; read it again first`),
    "model-unresolved": entry("qa_unconfigured", (p: {model: string; detail: string}) => `模型 ${p.model}：${p.detail}`, p => `Model ${p.model}: ${p.detail}`),
    "model-not-selected": entry("qa_unconfigured", (p: {model: string}) => `模型 ${p.model} 不在候选模型里`, p => `Model ${p.model} is not a candidate`),
    "custom-model-missing": entry("qa_unconfigured", (p: {ref: string; provider: string; model: string}) => `模型 ${p.ref}：自定义服务商 ${p.provider} 里没有模型 ${p.model}`, p => `Model ${p.ref}: the custom provider ${p.provider} has no model ${p.model}`),
    "ingest-model-from-catalog": entry("qa_unconfigured", (p: {model: string}) => `抽取要单独写模型（ingest.model）：问答默认模型 ${p.model} 是 OMP 目录里的模型，抽取只用自定义服务商的 OpenAI Chat 接口`, p => `Ingest needs its own model (ingest.model): the default model ${p.model} is from the OMP catalog, ingest only uses the OpenAI Chat API of custom providers`),
    "ingest-model-api": entry(
        "qa_unconfigured",
        (p: {model: string; api: string}) => `抽取要单独写模型（ingest.model）：问答默认模型 ${p.model} 用的接口是 ${p.api}，抽取只会 OpenAI Chat 接口（openai-completions）`,
        p => `Ingest needs its own model (ingest.model): the default model ${p.model} uses ${p.api}, ingest only speaks the OpenAI Chat API (openai-completions)`,
    ),
    "provider-id-form": entry(null, (p: {id: string}) => `自定义服务商的 id ${JSON.stringify(p.id)} 只能有小写字母、数字与连字符`, p => `the custom provider id ${JSON.stringify(p.id)} may only use lowercase letters, digits and hyphens`),
    "provider-id-in-catalog": entry(null, (p: {id: string}) => `自定义服务商 ${p.id} 与 OMP 目录里的服务商重名，换个 id`, p => `the custom provider ${p.id} has the same id as a provider of the OMP catalog`),
    "provider-model-duplicate": entry(null, (p: {provider: string; model: string}) => `自定义服务商 ${p.provider} 里模型 ${p.model} 写了两次`, p => `the custom provider ${p.provider} lists the model ${p.model} twice`),
    "candidates-empty": entry(null, () => "候选模型（models）至少要有一个", () => "models must list at least one candidate"),
    "candidate-duplicate": entry(null, (p: {ref: string}) => `候选模型 ${p.ref} 写了两次`, p => `the candidate ${p.ref} is listed twice`),
    "candidate-not-in-custom": entry(null, (p: {ref: string; provider: string; model: string}) => `候选模型 ${p.ref}：自定义服务商 ${p.provider} 里没有模型 ${p.model}`, p => `candidate ${p.ref}: the custom provider ${p.provider} has no model ${p.model}`),
    "candidate-provider-unknown": entry(null, (p: {ref: string; provider: string}) => `候选模型 ${p.ref}：没有服务商 ${p.provider}（既不是自定义服务商，也不在 OMP 目录里）`, p => `candidate ${p.ref}: no provider ${p.provider}, neither custom nor in the OMP catalog`),
    "candidate-not-in-catalog": entry(null, (p: {ref: string; provider: string; model: string}) => `候选模型 ${p.ref}：OMP 目录的 ${p.provider} 里没有模型 ${p.model}`, p => `candidate ${p.ref}: ${p.provider} in the OMP catalog has no model ${p.model}`),
    "default-not-candidate": entry(null, (p: {model: string}) => `默认模型 ${p.model} 不在候选模型里`, p => `the default model ${p.model} is not a candidate`),

    // ---- Skill 安装 ----
    "home-not-absolute": entry("skill_install_failed", (p: {variable: string; home: string}) => `${p.variable} 不是绝对路径（${p.home === "" ? "空" : p.home}），找不到用户级 Skill 目录；设好 ${p.variable}，或用 --dir 指定目录`, p => `${p.variable} is not an absolute path (${p.home === "" ? "empty" : p.home}); set it or use --dir`),
    "skill-target-not-directory": entry("skill_target_invalid", (p: {target: string}) => `${p.target} 是符号链接或文件，不是 Skill 目录；不跟随、不覆盖`, p => `${p.target} is a symbolic link or a file, not a Skill directory; it is neither followed nor overwritten`),
    "skill-differs": entry("skill_exists", (p: {target: string}) => `${p.target} 已存在且内容不同；加 --force 换成随包的内容（目录里多出的文件会被删掉）`, p => `${p.target} exists with different content; --force replaces it with the bundled one`),
    "skill-install-failed": entry("skill_install_failed", (p: {target: string; code: string; detail: string}) => `装到 ${p.target} 失败（${p.code}）：${p.detail}`, p => `Installing to ${p.target} failed (${p.code}): ${p.detail}`),
    "skill-target-unreadable": entry("skill_install_failed", (p: {target: string; code: string}) => `读不了 ${p.target}（${p.code}）`, p => `Cannot read ${p.target} (${p.code})`),

    // ---- 独立服务的 HTTP ----
    "body-not-json": entry("invalid_params", () => "请求体不是 JSON", () => "The request body is not JSON"),
    "endpoint-unknown": entry("invalid_params", () => "没有这个接口", () => "No such endpoint"),
    "method-encoding": entry("invalid_params", () => "方法名的编码不对", () => "The method name is not correctly encoded"),
    "events-params-missing": entry("invalid_params", () => "要给 book 与 conversation", () => "book and conversation are required"),
    "session-missing": entry("unauthorized", () => "没有有效的会话，请用服务启动时打印的登录链接重新登录", () => "No valid session; log in with the link printed when the service started"),
    "service-error": entry("internal", () => "服务内部出错，详情见服务的日志", () => "The service failed internally; see its log"),
} as const;

/** 抽取各步在文字里的名字。 */
export const INGEST_STEP_TEXT = {recall: "挑相关说法", beats: "写时间点与段落块", draft: "写其余记录", review: "核对补漏", repair: "修复", persona: "核对马甲", consolidation: "整理"} as const;

/** 模型失败的类别（nb-harness 的 `errorKind`，抽取与问答同一套）。 */
export const MODEL_FAILURE_TEXT: Readonly<Record<string, string>> = {
    auth: "认证失败",
    quota: "额度用尽",
    rate_limit: "被限流",
    network: "网络或服务出错",
    provider: "模型拒绝了请求",
    context_overflow: "超出上下文窗口",
    local: "本机出错",
};

/** 每个码的通用文字：问题名不认识（两边不是同一版）时用它。 */
const CODE_TEXT = {
    book_not_found: "书库里没有这本书，或它已被删除、换了一代",
    book_ambiguous: "书库里不止一本书，请指定是哪一本",
    book_exists: "这个书 id 已被占用",
    unsupported_format: "文件或书库的格式不认识",
    position_out_of_range: "书里没有这个位置",
    beyond_position: "要看的内容在阅读位置之后",
    entity_not_found: "这个阅读位置没有这个对象",
    entity_ambiguous: "对应不止一个对象，请改用 id",
    record_not_found: "这个阅读位置没有这条记录",
    invalid_params: "请求的参数不对",
    cursor_invalid: "分页游标已失效，请从第一页重新取",
    state_too_large: "界面状态太大，没有保存",
    unauthorized: "登录已失效，请用服务启动时打印的链接重新登录",
    qa_record_not_found: "没有这条问答记录",
    qa_record_broken: "这条问答记录已损坏",
    ingest_bad_text: "原文不合要求，不能抽取",
    ingest_text_changed: "原文与已保存的不一样，改稿重抽不支持",
    ingest_running: "这本书的抽取正在运行",
    revision_target_not_found: "书里没有要修订的对象或说法",
    revision_not_candidate: "这条说法不能确认或驳回",
    revision_conflict: "修订没有写入：它已经处理过，或数据刚被改过",
    revision_not_found: "没有这条修订",
    evidence_invalid: "依据位置不对，要写成已抽取的“章.段”",
    qa_unconfigured: "问答或抽取的配置还不能用",
    qa_config_write_failed: "配置没有写成",
    config_conflict: "配置在你读取之后被别处改过了：重新读取再改",
    full_read_unavailable: "原文太长，不能全读",
    qa_not_continuable: "这个对话不能续问，请开新对话",
    qa_busy: "这个对话正忙，稍后再试",
    qa_position_fixed: "全读对话的阅读位置不能改",
    qa_conflict: "对话在这期间被别处改了，没有保存",
    skill_exists: "目标位置已有内容不同的 Skill",
    skill_target_invalid: "目标位置不是 Skill 目录",
    skill_install_failed: "Skill 没有装成",
    ingest_bad_reply: "模型的回复不成形",
    model_failed: "模型出错",
    internal: "服务内部出错，详情见服务的日志",
    page: "请求没有完成",
    network: "连不上查看器的服务，确认 nbstory serve 还在运行",
} as const satisfies Record<ProblemCode, string>;

type Table = typeof PROBLEMS;
export type ProblemId = keyof Table;
type ParamsOf<I extends ProblemId> = Parameters<Table[I]["zh"]>[0];
/** 自己有码、能单独抛出的问题；`C` 限定码的范围。 */
type ThrowableId<C extends ProblemCode> = {[I in ProblemId]: Table[I]["code"] extends C ? I : never}[ProblemId];

/** 一个具体的失败：码、问题名与参数，还没有变成文字。 */
export interface Problem<C extends ProblemCode = ProblemCode> {
    readonly code: C;
    readonly problem: string;
    readonly params: object;
}

/** 造一个失败。没有参数的问题不用给第二个参数。 */
export function problem<I extends ThrowableId<ProblemCode>>(id: I, ...[params]: object extends ParamsOf<I> ? [] : [ParamsOf<I>]): Problem<NonNullable<Table[I]["code"]>> {
    return {code: PROBLEMS[id].code as NonNullable<Table[I]["code"]>, problem: id, params: params ?? {}};
}

/** 造一截嵌在别的问题里的原因。 */
export function because<I extends ProblemId>(id: I, ...[params]: object extends ParamsOf<I> ? [] : [ParamsOf<I>]): NestedProblem {
    return {problem: id, params: params ?? {}};
}

function render(nested: NestedProblem, language: "zh" | "en"): string | null {
    if (!Object.hasOwn(PROBLEMS, nested.problem)) return null;
    const entry = PROBLEMS[nested.problem as ProblemId] as unknown as Entry<ProblemCode | null, object>;
    try {
        return entry[language](nested.params, detail => detailText(detail, language));
    } catch {
        // 参数来自 HTTP 或早先写下的文件，形状可能与这一版的表不同：当作不认识。
        return null;
    }
}

/** 一截原因的文字；原文照样返回，不认识的问题名返回它自己。 */
export function detailText(detail: Detail, language: "zh" | "en" = "zh"): string {
    return typeof detail === "string" ? detail : render(detail, language) ?? detail.problem;
}

/** 失败的英文诊断。 */
export function problemMessage(problem: Problem): string {
    return render(problem, "en") ?? problem.code;
}

/**
 * 给用户看的文字（也是给问答模型看的那一份）：先按问题名，再按码，都不认识时是中性的一句并附上码。`failure` 可以来自
 * HTTP 或抽取的状态文件，所以问题名与参数都可以没有。
 */
export function failureText(failure: {readonly code: string; readonly problem?: string | undefined; readonly params?: unknown}): string {
    if (failure.problem !== undefined) {
        const text = render({problem: failure.problem, params: typeof failure.params === "object" && failure.params !== null ? failure.params : {}}, "zh");
        if (text !== null) return text;
    }
    return Object.hasOwn(CODE_TEXT, failure.code) ? CODE_TEXT[failure.code as ProblemCode] : `没有完成，原因不明（${failure.code}）`;
}

/** `read` 到了这一问的章数上限：问答工具写进 `details.code`，网页据此不把它当成读过（docs/specs/story/qa.md 输出 5）。 */
export const CHAPTER_LIMIT = "chapter_limit";

/**
 * 问答一轮失败的说明。问答记录里的 `message` 是诊断原文（早先版本写的是中文句子），所以按码与归类取文字，原文跟在括号里；
 * 早先版本没有归类的也照读。
 */
export function turnFailureText(error: {readonly code?: string | undefined; readonly kind?: string | undefined; readonly message: string}): string {
    if (error.code === "no_answer") return "模型停下时既没有交卷，也没有文字回复";
    const what = (error.kind !== undefined && Object.hasOwn(MODEL_FAILURE_TEXT, error.kind) ? MODEL_FAILURE_TEXT[error.kind] : undefined) ?? "这一轮失败了";
    return error.message === "" ? what : `${what}（${error.message}）`;
}

/** 存下来的失败（抽取的状态文件）：早先版本写的没有问题名，`message` 就是给用户的中文，原样返回。 */
export function storedFailureText(failure: {readonly code: string; readonly message: string; readonly problem?: string | undefined; readonly params?: unknown}): string {
    return failure.problem === undefined ? failure.message : failureText(failure);
}

/** 失败过进程边界时的样子：`message` 是英文诊断，`problem` 与 `params` 供对方取文字。 */
export interface FailureBody<C extends ProblemCode = ProblemCode> extends Problem<C> {
    readonly message: string;
}

export function failureBody<C extends ProblemCode>(problem: Problem<C>): FailureBody<C> {
    return {code: problem.code, message: problemMessage(problem), problem: problem.problem, params: problem.params};
}

/** 带着 `Problem` 的错误的共同部分：`message` 是英文诊断，给用户的文字用 `failureText`。 */
export class ProblemError<C extends ProblemCode = ProblemCode> extends Error implements Problem<C> {
    readonly code: C;
    readonly problem: string;
    readonly params: object;

    constructor(problem: Problem<C>, options: {cause?: unknown} = {}) {
        super(problemMessage(problem), options.cause === undefined ? undefined : {cause: options.cause});
        this.code = problem.code;
        this.problem = problem.problem;
        this.params = problem.params;
    }
}
