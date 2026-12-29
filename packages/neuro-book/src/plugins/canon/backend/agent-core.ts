/**
 * canon 给 Agent 的读写的共用核心（docs/specs/canon/agent-tools.md）：四个工具（`agent-tools.ts`）与 eval 的全局对象共用这里，
 * 两边只各管参数怎么进来、结果怎么交回（工具交给模型的文字有字数上限，对象交给代码的是结构化的值）。
 *
 * 工具在服务端入口里，世界在项目实例里：每次调用先按调用写的 `project`（缺省是会话所属的作品）取项目租约（调用期间项目不会停止或
 * 换代，作者关了窗口也照样能写；不取租约时项目在宽限期里会拒绝无租约的访问），再经 `{project}` 目标调世界服务，调完释放。短名在
 * `book-ref` 里解析成 id，内核只认 id。失败一律是 `status: "error"` 的工具结果（码在 `code` 与 `details.code`），两边原样交回。
 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {generateFieldId, staleRead} from "@notnotype/nb-canon";
import type {ComponentType, EditRoute, EntryEdits, EntryOp, EntryView, FieldDeclaration, FieldDraft, FieldKind, ReadPosition, ReadStamp, Revision} from "@notnotype/nb-canon/schema";
import {tagRegistryFromRead} from "@notnotype/nb-canon/grammar";
import type {TagRegistry} from "@notnotype/nb-canon/grammar";

import {withBook} from "nbook/shared/book-ref";
import type {BookRef, BookSession} from "nbook/shared/book-ref";
import type {ProjectsService} from "nbook/shared/projects";

import {canonWorldContract, fromRemote} from "../shared/contracts";
import type {CausalChecks, CanonFailure, CanonInput, CanonMethod, CanonOutputs, CanonResult, FoundEntry, RemoteRaw} from "../shared/contracts";
import {defaultComponents} from "../shared/entry-kinds";
import type {EntryKind} from "../shared/entry-kinds";
import {agentBlockText, replaceInBlock} from "./agent-entry-text";
import {componentNamed, resolveField, uniqueNamed} from "./agent-names";
import {failureText, parseStamp, positionText, stampText, TOOL_VOICE} from "./agent-text";
import type {Voice} from "./agent-text";

/** 入口激活时交给工具与对象的东西。 */
export interface CanonAgentServices {
    readonly projects: ProjectsService | null;
    readonly remote: ActivationContext["remote"];
    /** 登记的条目种类（`canon.entry-kinds`），每次调用现读：装上插件以后会多。 */
    readonly entryKinds: () => readonly EntryKind[];
    /** 剧情插件提供的因果检查（`canon.changes` 的 `causal` 筛选）；没有插件提供时为 null。每次调用现取。 */
    readonly causalChecks: () => Promise<CausalChecks | null>;
}

/** 失败的工具结果：`text` 给模型，`details` 给程序（码与详情）。 */
export const failed = (code: string, text: string, details: Record<string, JsonValue> = {}): ToolResult => ({text, status: "error", code, details: {code, ...details}});

export type Call = <M extends CanonMethod>(method: M, input: CanonInput<M>) => Promise<CanonResult<CanonOutputs[M]>>;

/**
 * 找这次调用的书、取项目租约、调世界、释放（输出 1、27、28）。取哪本书、失败的码与文字、租约的获取与释放都在 `book-ref` 里，工具与
 * 方法的实现不读会话所属的作品、不自己取租约（架构测试守着）；这里只在它之上建设定的世界客户端，并给成功的结果文字标作品（输出 29）。
 *
 * 会话对象原样交给 `withBook`，会话所属的作品只在那里读；这里与别处读 `session.project`，架构测试会拦。
 *
 * `effect` 决定标不标：读取的成功结果只在调用写了 `project` 时标，读取失败不标；写入与还原的回话无论写没写都标，成功与世界侧失败都标。
 * 漏写 `project` 的写入会静默落到会话所属的作品，回话里的作品名是模型唯一的线索，而漏写时最先露出来的常是失败（落到的那本书里
 * 找不到条目、校验不过）。取书失败（`withBook` 的 `fail`）不标：它的文字自带短名与清单，本来就说明白了出在哪。
 */
export async function withWorld(
    services: Pick<CanonAgentServices, "projects" | "remote">,
    session: BookSession,
    args: Readonly<Record<string, unknown>>,
    signal: AbortSignal,
    effect: "read" | "write",
    run: (call: Call, project: string) => Promise<ToolResult>,
    /** 成功的写入与还原是否在 `details` 里带 `project`（只有对话里的工具要：eval 的 `details` 有声明好的形状，不加字段）。 */
    withProject = false,
): Promise<ToolResult> {
    return withBook<ToolResult>(services.projects, session, args["project"], signal, async (book, lease) => {
        const client = services.remote.use(canonWorldContract).at({project: lease.id}) as unknown as Record<string, (input: unknown, options: {signal: AbortSignal}) => Promise<RemoteRaw>>;
        const call: Call = async (method, input) => fromRemote(await client[method]!(input, {signal}));
        return marked(book, effect, await run(call, lease.id), withProject);
    }, (code, text) => failed(code, text));
}

/**
 * 结果文字行首标“作品：<短名>｜”（输出 29）：写入与还原总标（成功与失败），读取只在写了 `project` 的成功结果上标。写入与还原的成功结果在
 * `details` 里另带 `project`（`withProject`，只有对话里的工具；项目 id，给界面用，不进模型看的文字）：对话里的结果行拿它与窗口绑定的书比，是同一本才让点条目、点回执。
 */
function marked(book: BookRef, effect: "read" | "write", result: ToolResult, withProject: boolean): ToolResult {
    if (effect === "read" && (result.status === "error" || !book.explicit)) return result;
    const text = `作品：${book.name}｜${result.text}`;
    if (!withProject || effect === "read" || result.status === "error") return {...result, text};
    return {...result, text, details: {...(result.details as Record<string, unknown> | undefined), project: book.id}};
}

/** 一次调用里用到的世界信息：章表、登记的类型、读取位置，以及登记的条目种类（新建时套默认的模块）。 */
export interface Context {
    readonly call: Call;
    /** 回话里“该怎么改”按谁说（工具或 eval 的对象）。 */
    readonly voice: Voice;
    readonly chapters: CanonOutputs["chapters"];
    readonly components: readonly ComponentType[];
    readonly position: ReadPosition;
    readonly kinds: readonly EntryKind[];
    /**
     * 世界的登记表（canon/tags.md 输出 4）：交回的主文字去掉登记标签的描述、登记标签里的条目属性换 `$代号`，与写入检查同一张。只有
     * 写入读它（`contextOf` 的 `withTags`），读工具为 null；读不到时也是 null（照没有登记表：登记标签带着描述交回会被内核拒收，回话照常
     * 说明）。登记表在 Agent 读过之后换了：写入带着完整的读取戳时，读取的输入摘要含登记表，内核在单写者队列里拒成 `stale-read`；只写
     * 版本号或只建新条目（不带读取戳）时不比，这时翻译用的表与内核的表不同，内核按它自己的表检查，最坏是拒收，不会写错。所以不另带摘要。
     */
    readonly tags: TagRegistry | null;
}

export async function contextOf(call: Call, at: unknown, kinds: readonly EntryKind[], withTags = false, voice: Voice = TOOL_VOICE): Promise<Context | ToolResult> {
    const [chapters, components, tags] = await Promise.all([call("chapters", {}), call("components", {}), withTags ? call("tags", {}) : null]);
    if (!chapters.ok) return worldFailed(chapters.failure, voice);
    if (!components.ok) return worldFailed(components.failure, voice);
    const position = positionOf(at, chapters.value.items);
    if (typeof position === "string") return failed("bad-position", position);
    return {call, voice, chapters: chapters.value, components: components.value.items, position, kinds, tags: tags?.ok === true ? tagRegistryFromRead(tags.value) : null};
}

export function positionOf(at: unknown, chapters: readonly {readonly id: string; readonly index: number}[]): ReadPosition | string {
    if (at === undefined || at === null) {
        const last = chapters.at(-1);
        return last === undefined ? {kind: "initial"} : {kind: "chapter", chapter: last.id, edge: "end"};
    }
    if (at === "initial") return {kind: "initial"};
    if (typeof at === "object") {
        // 某一拍之前或之后（canon.model 输出 44）：写那一拍的 id；`line` 不写时取那一拍所在的线，拍存不在由内核回 `position-invalid`。
        const {before, after, line} = at as {before?: unknown; after?: unknown; line?: unknown};
        if (before !== undefined || after !== undefined) {
            if ((before !== undefined) === (after !== undefined)) return "at 的 before 与 after 只写一个。";
            const change = before ?? after;
            if (typeof change !== "string" || change === "") return "at 的 before、after 写变更的 id。";
            if (line !== undefined && (typeof line !== "string" || line === "")) return "at 的 line 写世界线的 id。";
            return {kind: before !== undefined ? "before" : "after", change, ...(line === undefined ? {} : {line: line as string})};
        }
        const {chapter, edge} = at as {chapter?: unknown; edge?: unknown};
        const found = typeof chapter === "number" ? chapters[chapter - 1] : chapters.find((item) => item.id === chapter) ?? (typeof chapter === "string" && /^\d+$/u.test(chapter) ? chapters[Number(chapter) - 1] : undefined);
        if (found === undefined) return `没有这一章：${String(chapter)}。章写 id 或从 1 数的序号，共 ${String(chapters.length)} 章。`;
        return {kind: "chapter", chapter: found.id, edge: edge === "start" ? "start" : "end"};
    }
    return "at 写 \"initial\"、{chapter, edge} 或 {before: 变更 id}、{after: 变更 id}。";
}

export function worldFailed(failure: CanonFailure, voice: Voice = TOOL_VOICE): ToolResult {
    return failed(failure.code, failureText(failure as {code: string} & Record<string, unknown>, voice), {failure: JSON.parse(JSON.stringify(failure)) as JsonValue});
}

export function head(context: Context, version: number, inputDigest: string): string {
    const chapter = context.position.kind === "chapter" ? context.chapters.items.find((item) => item.id === (context.position as {chapter: string}).chapter) : undefined;
    return `位置：${positionText(context.position, chapter)}｜版本：${stampText(version, inputDigest)}`;
}

/* ---------- 名字 ---------- */

const ENTRY_ID = /^e\d+$/u;

/** 名字、id 或 `$代号` 换成条目 id；没有或不唯一时给一句能照着改的话。 */
export async function resolveEntry(context: Context, given: string, keys: ReadonlyMap<string, string>): Promise<{readonly id: string} | {readonly problem: string}> {
    if (given.startsWith("$")) {
        const tmp = keys.get(given.slice(1));
        return tmp === undefined ? {problem: `没有代号 ${given}：代号由同一批 create 用 key 起`} : {id: tmp};
    }
    if (ENTRY_ID.test(given)) {
        const entry = await context.call("entry", {id: given, position: context.position, mode: "actual"});
        if (entry.ok && entry.value.view !== null) return {id: given};
    }
    const found = await context.call("findEntries", {query: given, position: context.position, limit: 10});
    if (!found.ok) return {problem: failureText(found.failure as {code: string} & Record<string, unknown>, context.voice)};
    const exact = found.value.items.filter((item) => item.name === given || item.matchedAlias === given);
    if (exact.length === 1) return {id: exact[0]!.id};
    if (exact.length > 1) return {problem: `“${given}”对应几个条目：${exact.map(candidateText).join("；")}。写 id。`};
    return {problem: `没有叫“${given}”的条目${found.value.items.length === 0 ? "" : `；名字相近的：${found.value.items.slice(0, 3).map(candidateText).join("；")}`}。`};
}

export function candidateText(item: FoundEntry): string {
    return `${item.id} ${item.name}（${item.kind}${item.matchedAlias === undefined ? "" : `，别名 ${item.matchedAlias}`}${item.appeared ? "" : "，还没出场"}）`;
}

/** 条目的读取：视图与字段声明。 */
export async function entryOf(context: Context, id: string): Promise<{readonly view: EntryView; readonly declarations: Readonly<Record<string, readonly FieldDeclaration[]>>; readonly removedFields: Readonly<Record<string, readonly {readonly id: string; readonly label: string}[]>>} | {readonly problem: string}> {
    const read = await context.call("entry", {id, position: context.position, mode: "actual"});
    if (!read.ok) return {problem: failureText(read.failure as {code: string} & Record<string, unknown>, context.voice)};
    if (read.value.view === null || read.value.view.deleted) return {problem: `条目 ${id} 不存在或已删除。`};
    return {view: read.value.view, declarations: read.value.declarations ?? {}, removedFields: read.value.removedFields ?? {}};
}

/** 模型写的字段声明里照搬的几项。 */
const DECLARATION_KEYS: readonly string[] = ["id", "label", "kind", "precision", "unit", "min", "max", "options", "suggestions", "retold", "targets", "keyedBy", "carry", "item"];
/** 字段的种类（`FieldKindSchema`）：写错时回话列出来，不交给内核报一串互相矛盾的形状错误。 */
const FIELD_KINDS: readonly FieldKind[] = ["text", "number", "enum", "boolean", "list", "image", "ref"];

/**
 * 模型写的一条字段声明换成内核的写法：要有非空的 `label`，`kind` 不写是文字、写了要是几种之一；`extra` 是这一项里另外允许的
 * 键（`addField` 的 op、entry、component、value），别的键回话指出来，不悄悄丢掉（模型常顺手把初值写进声明）。其余形状由内核判。
 */
function fieldDraftOf(given: unknown, extra: readonly string[] = []): FieldDraft | {readonly problem: string} {
    if (typeof given !== "object" || given === null || Array.isArray(given)) return {problem: "字段声明是一个对象，要写 label（显示名）。"};
    const record = given as Record<string, unknown>;
    if (typeof record.label !== "string" || record.label.trim() === "") return {problem: "字段声明要写 label（显示名，不能是空的）。"};
    if (record.kind !== undefined && !FIELD_KINDS.includes(record.kind as FieldKind)) return {problem: `kind 只能是：${FIELD_KINDS.join("、")}（缺省 text）；enum 要写 options，list 要写 item，ref 可以写 targets。`};
    // 真实模型常把它当成小数位写成数（t53 的冒烟），内核交回的是一串形状错误，这里先说清能写什么。
    if (record.precision !== undefined && record.precision !== "exact" && record.precision !== "semantic") return {problem: "precision 只能是 \"exact\"（精确档，缺省，程序加减）或 \"semantic\"（语义档，值是文字描述）；小数位、整数不用写。"};
    const unknown = Object.keys(record).find((key) => !DECLARATION_KEYS.includes(key) && !extra.includes(key));
    if (unknown === "value") return {problem: "声明里不写初值：create 的初值写在 fields 里（\"模块.字段\": 值）。"};
    if (unknown !== undefined) return {problem: `字段声明里不认识“${unknown}”；能写的有：${DECLARATION_KEYS.join("、")}。`};
    return {kind: "text", ...Object.fromEntries(DECLARATION_KEYS.filter((key) => record[key] !== undefined).map((key) => [key, record[key]]))} as FieldDraft;
}

function fieldDrafts(given: unknown): readonly FieldDraft[] | {readonly problem: string} {
    if (!Array.isArray(given)) return {problem: "declare 是字段声明的列表。"};
    const drafts: FieldDraft[] = [];
    for (const item of given) {
        const draft = fieldDraftOf(item);
        if ("problem" in draft) return draft;
        drafts.push(draft);
    }
    return drafts;
}

/**
 * 新建条目时一组声明的 id：没写的按内核同一个函数（`generateFieldId`）在这里先定好，同一项的 `fields` 初值与 `max` 才认得到它（显示名
 * 带空格、括号时生成的 id 不等于显示名）。`max` 按显示名写的换成这个模块里那个字段的 id。
 */
function withFieldIds(type: ComponentType, drafts: readonly FieldDraft[]): readonly FieldDraft[] {
    const taken = new Set<string>([...type.fields.map((field) => field.id), ...drafts.flatMap((draft) => (draft.id === undefined ? [] : [draft.id]))]);
    const named = drafts.map((draft) => {
        if (draft.id !== undefined) return draft;
        const id = generateFieldId(draft.label, taken);
        taken.add(id);
        return {...draft, id};
    });
    const all = [...type.fields, ...named];
    return named.map((draft) => {
        if (typeof draft.max !== "string" || all.some((field) => field.id === draft.max)) return draft;
        const byLabel = all.find((field) => field.label === draft.max);
        return byLabel === undefined ? draft : {...draft, max: byLabel.id};
    });
}

/** 值按声明预检，并把引用的名字换成 `{ref: id}`；只为回话好懂，内核的校验才是最终的。 */
async function resolveValue(context: Context, declaration: FieldDeclaration | undefined, value: unknown, keys: ReadonlyMap<string, string>): Promise<{readonly value: unknown} | {readonly problem: string}> {
    if (declaration === undefined || value === null) return {value};
    switch (declaration.kind) {
        case "enum":
            if (typeof value === "string" && declaration.options !== undefined && !declaration.options.includes(value)) return {problem: `“${declaration.label}”只能取：${declaration.options.join("、")}。`};
            return {value};
        case "number":
            if (declaration.precision !== "semantic" && typeof value !== "number") return {problem: `“${declaration.label}”是数。`};
            if (typeof value === "number" && typeof declaration.min === "number" && value < declaration.min) return {problem: `“${declaration.label}”最小是 ${String(declaration.min)}。`};
            if (typeof value === "number" && typeof declaration.max === "number" && value > declaration.max) return {problem: `“${declaration.label}”最大是 ${String(declaration.max)}。`};
            return {value};
        case "ref": {
            // 照读到的样子交回的引用（eval 的对象读给代码的是 `{ref, name}`）只留 `ref`：内核的引用只有这一个键，多一个就不合形状。
            if (typeof value === "object" && value !== null && "ref" in value) {
                const {ref} = value as {ref: unknown};
                if (typeof ref !== "string") return {problem: `“${declaration.label}”是引用，ref 写条目 id。`};
                if (!ref.startsWith("$")) return {value: {ref}};
                const resolved = await resolveEntry(context, ref, keys);
                return "id" in resolved ? {value: {ref: resolved.id}} : resolved;
            }
            if (typeof value !== "string") return {problem: `“${declaration.label}”是引用，值写条目名字或 id。`};
            const resolved = await resolveEntry(context, value, keys);
            return "id" in resolved ? {value: {ref: resolved.id}} : resolved;
        }
        default:
            return {value};
    }
}

type Edit = Record<string, unknown> & {readonly op: string};

/**
 * 一项改动换成的操作。写主文字的带着回话里要提的：交回的值与当时不同的几处（`notes`），交回的块与现在存下的相同（`unchanged`：
 * 不写，agent-tools 输出 6）。
 */
type Translated = {readonly op: EntryOp; readonly notes?: readonly string[]; readonly unchanged?: true};

/**
 * 整段写一块（`set text[块]`）的上限：这一块的带值写法超过它时，canon_read 一页读不全（`BLOCK_PAGE`），照读到的一页整段写回会丢掉后面的
 * 文字，所以只能用 `replace` 改局部。
 */
export const BLOCK_PAGE = 8000;

/**
 * 这一块按实际模式的带值写法、存下的源文与它是不是出错的块（agent-tools 输出 6：`replace` 在带值写法里找，交回的值按它比，`read` 是
 * 存下的源文）。只渲染这一块。
 */
async function currentBlock(context: Context, entry: string, path: string): Promise<{readonly text: string; readonly source: string; readonly broken: boolean} | {readonly problem: string}> {
    const id = path.slice("text[".length, -1);
    const rendered = await context.call("render", {entry, position: context.position, mode: "actual", audience: "agent", block: id});
    if (!rendered.ok) return {problem: failureText(rendered.failure as {code: string} & Record<string, unknown>, context.voice)};
    const block = ((rendered.value?.blocks ?? []) as Array<{id?: string; text?: string; source?: string; error?: unknown}>).find((candidate) => candidate.id === id);
    if (block === undefined || typeof block.text !== "string" || typeof block.source !== "string") return {problem: `这个位置上没有块 ${id}。`};
    return {text: block.text, source: block.source, broken: block.error !== undefined};
}

/**
 * 整段写一块主文字：去值（出错的块读到的就是源文，原样写），按当时的带值写法比出改了的值；与现在存下的相同（规范化以后）标成没有
 * 改动。`replaced` 是 `replace` 换好的整块：它不受整段写的长度限制。
 */
async function writeBlock(context: Context, entry: string, path: string, submitted: string, keys: ReadonlyMap<string, string>, current: Awaited<ReturnType<typeof currentBlock>>, replaced = false): Promise<Translated | {readonly problem: string}> {
    if ("problem" in current) return current;
    if (!replaced && context.voice.longBlock !== null && current.text.length > BLOCK_PAGE) return {problem: `这一块有 ${String(current.text.length)} 字，${context.voice.longBlock}；整段写回会丢掉没读到的部分。改局部用 replace（find 写要换掉的那几句）。`};
    const written = agentBlockText(submitted, keys, {tags: context.tags, current: current.text, verbatim: current.broken});
    if ("problem" in written) return written;
    const unchanged = written.unchanged === true;
    return {op: {op: "set", at: {entry, path}, value: written.source, read: current.source}, ...(written.notes.length === 0 ? {} : {notes: written.notes}), ...(unchanged ? {unchanged: true as const} : {})};
}

/** 模型写的一项换成内核的操作；名字、地址与引用都在这里换成 id。`keys` 在 `publishEdits` 预扫描时已收齐本批全部 `create` 的代号。 */
async function translate(context: Context, edit: Edit, index: number, keys: ReadonlyMap<string, string>): Promise<Translated | {readonly problem: string}> {
    const at = (problem: string) => ({problem: `第 ${String(index + 1)} 项（${edit.op}）：${problem}`});
    if (edit.op === "create") {
        if (typeof edit.name !== "string" || typeof edit.kind !== "string") return at("create 要写 name 与 kind。");
        // 显式写了 key 的已在预扫描阶段登记到 keys；未写 key 的只分配内部临时编号，不进入 keys 避免与用户代号冲突或被 "$#N" 暗引。
        const tmp = typeof edit.key === "string" ? keys.get(edit.key)! : `tmp:#${String(index + 1)}`;
        let parent: string | null = null;
        if (typeof edit.parent === "string") {
            const resolved = await resolveEntry(context, edit.parent, keys);
            if ("problem" in resolved) return at(resolved.problem);
            parent = resolved.id;
        }
        let text: string | undefined;
        if (typeof edit.text === "string") {
            const written = agentBlockText(edit.text, keys, {tags: context.tags});
            if ("problem" in written) return at(written.problem);
            text = written.source;
        }
        const components: {type: string; fields?: Record<string, unknown>; declare?: FieldDraft[]}[] = [];
        // 写了却不是列表（一个名字、null）：回话指出来，不当成没写去套默认。
        if (edit.components !== undefined && !Array.isArray(edit.components)) return at("components 是模块名字的列表，例如 [\"人物\"]；一个也不要就写 []，不写就用这个种类的默认。");
        if (edit.declare !== undefined && (typeof edit.declare !== "object" || edit.declare === null || Array.isArray(edit.declare))) return at("declare 写 {\"模块\": [声明…]}。");
        if (edit.fields !== undefined && (typeof edit.fields !== "object" || edit.fields === null || Array.isArray(edit.fields))) return at("fields 写 {\"模块.字段\": 值}。");
        if (Array.isArray(edit.components)) {
            for (const name of edit.components as string[]) {
                const type = componentNamed(context.components, String(name));
                if ("problem" in type) return at(type.problem);
                if (components.some((component) => component.type === type.id)) return at(`模块“${name}”列了两次。`);
                components.push({type: type.id});
            }
        } else {
            // 没写 components：用这个种类登记的默认模块（agent-tools.md 输出 7）；写了空列表就是不要默认。
            for (const type of defaultComponents(context.kinds, edit.kind, new Set(context.components.map((candidate) => candidate.id)))) components.push({type});
        }
        // `declare`：`{"模块": [声明…]}`，新建时就在那个模块上声明这个条目自己的字段；没列在 `components` 里的一并启用。
        const declaring = new Map<string, readonly FieldDraft[]>();
        for (const [group, given] of Object.entries((edit.declare ?? {}) as Record<string, unknown>)) {
            const type = componentNamed(context.components, group);
            if ("problem" in type) return at(`declare 的“${group}”：${type.problem}`);
            if (declaring.has(type.id)) return at(`declare 里模块“${type.label}”写了两次（用了两个名字），合成一个写。`);
            const drafts = fieldDrafts(given);
            if ("problem" in drafts) return at(`declare 的“${group}”：${drafts.problem}`);
            const named = withFieldIds(type, drafts);
            let target = components.find((component) => component.type === type.id);
            if (target === undefined) {
                target = {type: type.id};
                components.push(target);
            }
            target.declare = [...named];
            declaring.set(type.id, named);
        }
        // `fields` 写到的模块没列在 `components` 里时一并启用（agent-tools.md 输出 6）。
        for (const [path, value] of Object.entries((edit.fields ?? {}) as Record<string, unknown>)) {
            const [group = "", name = ""] = path.split(".");
            const type = componentNamed(context.components, group);
            if ("problem" in type) return at(`初值的字段“${path}”：${type.problem}`);
            // 这一项里刚声明的字段也能给初值（它们的 id 在上面已经定好）。
            const declaredHere = (declaring.get(type.id) ?? []) as readonly FieldDeclaration[];
            const field = uniqueNamed([...type.fields, ...declaredHere], name, (candidate) => candidate.id, (candidate) => candidate.label);
            if ("problem" in field) return at(`初值的字段“${path}”：${field.problem === "none" ? `模块 ${type.namespace} 里没有字段“${name}”；有：${[...type.fields, ...declaredHere].map((candidate) => candidate.label).join("、")}。` : `“${name}”对应几个字段：${field.candidates.join("、")}，写字段 id。`}`);
            const checked = await resolveValue(context, field, value, keys);
            if ("problem" in checked) return at(checked.problem);
            let target = components.find((component) => component.type === type.id);
            if (target === undefined) {
                target = {type: type.id};
                components.push(target);
            }
            target.fields = {...(target.fields ?? {}), [field.id]: checked.value};
        }
        return {op: {op: "create", id: tmp, entry: {name: edit.name, kind: edit.kind, parent, ...(typeof edit.folder === "string" ? {folder: edit.folder} : {}), ...(typeof edit.summary === "string" ? {summary: edit.summary} : {}), ...(Array.isArray(edit.aliases) ? {aliases: edit.aliases as string[]} : {}), ...(components.length === 0 ? {} : {components}), ...(text === undefined ? {} : {text: [text]})}}};
    }
    if (typeof edit.entry !== "string") return at("要写 entry。");
    const entry = await resolveEntry(context, edit.entry, keys);
    if ("problem" in entry) return at(entry.problem);
    const id = entry.id;
    // 同批新建的条目不支持再由其它项直接修改（无论是前面还是后面的 create），初值与模块/字段声明统一写在 create 里。
    if (id.startsWith("tmp:")) return at("这一批新建的条目，初值与属性写在 create 里。");
    switch (edit.op) {
        case "delete":
        case "restore":
            return {op: {op: edit.op, entry: id}};
        case "aliases":
            return {op: {op: "aliases", entry: id, ...(Array.isArray(edit.add) ? {add: edit.add as string[]} : {}), ...(Array.isArray(edit.remove) ? {remove: edit.remove as string[]} : {})}};
        case "addBlock":
            if (typeof edit.text !== "string") return at("addBlock 要写 text。");
            const written = agentBlockText(edit.text, keys, {tags: context.tags});
            if ("problem" in written) return at(written.problem);
            return {op: {op: "addBlock", entry: id, source: written.source, ...(typeof edit.after === "string" || edit.after === null ? {after: edit.after} : {})}};
        case "removeBlock":
            if (typeof edit.block !== "string") return at(`removeBlock 要写 block（块 id，${context.voice.blockIds}）。`);
            return {op: {op: "removeBlock", at: {entry: id, path: `text[${edit.block}]`}}};
        case "addComponent":
        case "removeComponent": {
            const type = context.components.find((candidate) => candidate.id === edit.component || candidate.label === edit.component || candidate.namespace === edit.component);
            if (type === undefined) return at(`没有模块“${String(edit.component)}”；有：${context.components.map((candidate) => candidate.label).join("、")}。`);
            // 已经在条目上的模块再加：内核报的 id-taken 说不清是哪件事，这里先说明白（这一批新建的条目还读不到）。
            if (edit.op === "addComponent" && !id.startsWith("tmp:")) {
                const read = await entryOf(context, id);
                if ("problem" in read) return at(read.problem);
                if (Object.values(read.view.namespaces).some((data) => data.type === type.id)) return at(`这个条目已经有模块“${type.label}”：改值用 set，加字段用 addField。`);
            }
            if (edit.op === "removeComponent" || edit.declare === undefined) return {op: {op: "component", entry: id, type: type.id, action: edit.op === "addComponent" ? "add" : "remove"}};
            const drafts = fieldDrafts(edit.declare);
            if ("problem" in drafts) return at(drafts.problem);
            return {op: {op: "component", entry: id, type: type.id, action: "add", declare: [...drafts]}};
        }
        case "addField": {
            if (id.startsWith("tmp:")) return at("这一批新建的条目，字段声明写在 create 的 declare 里。");
            const type = componentNamed(context.components, String(edit.component));
            if ("problem" in type) return at(type.problem);
            const draft = fieldDraftOf(edit, ["op", "entry", "component", "value"]);
            if ("problem" in draft) return at(draft.problem);
            // 不给初值的新字段是未知，不预检（数与引用的预检会把“没有值”当成写错）。
            if (edit.value === undefined) return {op: {op: "fieldAdd", entry: id, namespace: type.namespace, field: draft}};
            const checked = await resolveValue(context, {...draft, id: draft.id ?? draft.label} as FieldDeclaration, edit.value, keys);
            if ("problem" in checked) return at(checked.problem);
            return {op: {op: "fieldAdd", entry: id, namespace: type.namespace, field: draft, value: checked.value}};
        }
        case "restoreField": {
            // 去掉过的字段不在生效的声明里，按条目读取另列的那一份找。
            if (typeof edit.field !== "string") return at("要写 field。");
            if (id.startsWith("tmp:")) return at("这一批新建的条目没有去掉过的字段。");
            const read = await entryOf(context, id);
            if ("problem" in read) return at(read.problem);
            const [group = "", name = ""] = edit.field.split(".");
            const type = componentNamed(context.components, group);
            if ("problem" in type) return at(type.problem);
            const removed = read.removedFields[type.namespace] ?? [];
            const found = uniqueNamed(removed, name, (candidate) => candidate.id, (candidate) => candidate.label);
            if ("problem" in found) return at(found.problem === "none" ? `${type.label}里没有去掉过的字段“${name}”${removed.length === 0 ? "。" : `；去掉过的有：${removed.map((candidate) => candidate.label).join("、")}。`}` : `“${name}”对应几个去掉过的字段：${found.candidates.join("、")}，写字段 id。`);
            return {op: {op: "fieldRestore", at: {entry: id, path: `${type.namespace}.${found.id}`}}};
        }
        case "move": {
            let parent: string | null | undefined;
            if (edit.parent === null) parent = null;
            else if (typeof edit.parent === "string") {
                const resolved = await resolveEntry(context, edit.parent, keys);
                if ("problem" in resolved) return at(resolved.problem);
                parent = resolved.id;
            }
            let after: string | null | undefined;
            if (edit.after === null) after = null;
            else if (typeof edit.after === "string") {
                const resolved = await resolveEntry(context, edit.after, keys);
                if ("problem" in resolved) return at(resolved.problem);
                if (resolved.id.startsWith("tmp:")) return at("move 的 after 只能填已有的兄弟条目，不能填这一批新建的 $代号；需要排在新条目后面时先建好再 move。");
                after = resolved.id;
            }
            return {op: {op: "place", entry: id, ...(parent === undefined ? {} : {parent}), ...(after === undefined ? {} : {after}), ...(typeof edit.folder === "string" ? {folder: edit.folder} : {}), ...(typeof edit.kind === "string" ? {kind: edit.kind} : {})}};
        }
    }
    if (typeof edit.field !== "string") return at("要写 field。");
    if (id.startsWith("tmp:")) return at("这一批新建的条目，初值写在 create 里。");
    const read = await entryOf(context, id);
    if ("problem" in read) return at(read.problem);
    const address = resolveField(edit.field, read.view, read.declarations, context.components);
    if ("problem" in address) return at(address.problem);
    const target = {entry: id, path: address.path};
    switch (edit.op) {
        case "renameField":
            if (typeof edit.label !== "string" || edit.label.trim() === "") return at("renameField 要写 label（新的显示名，不能是空的）。");
            return {op: {op: "fieldRename", at: target, label: edit.label}};
        case "removeField":
            return {op: {op: "fieldRemove", at: target}};
        case "set": {
            if (address.path.startsWith("text[")) {
                if (typeof edit.value !== "string") return at("主文字的块写成一段文字。");
                const written = await writeBlock(context, id, address.path, edit.value, keys, await currentBlock(context, id, address.path));
                return "problem" in written ? at(written.problem) : written;
            }
            const declaration = address.item ?? (address.path.includes("[") ? undefined : address.field);
            const checked = await resolveValue(context, declaration, edit.value, keys);
            if ("problem" in checked) return at(checked.problem);
            return {op: {op: "set", at: target, value: checked.value}};
        }
        case "replace": {
            if (typeof edit.find !== "string" || typeof edit.with !== "string") return at("replace 要写 find 与 with。");
            if (!address.path.startsWith("text[")) return {op: {op: "replace", at: target, find: edit.find, with: edit.with}};
            // 主文字的块：在读到的带值写法里找与换，整块去值后写回（find 与 with 不单独去值：半个带值标签也能当 find）。
            const current = await currentBlock(context, id, address.path);
            if ("problem" in current) return at(current.problem);
            const replaced = replaceInBlock(current.text, edit.find, edit.with, context.tags);
            if ("problem" in replaced) return at(replaced.problem);
            const written = await writeBlock(context, id, address.path, replaced.text, keys, current, true);
            return "problem" in written ? at(written.problem) : written;
        }
        case "add":
            if (typeof edit.delta !== "number") return at("add 要写 delta（数）。");
            return {op: {op: "add", at: target, delta: edit.delta}};
        case "note":
            if (typeof edit.text !== "string") return at("note 要写 text。");
            return {op: {op: "note", at: target, text: edit.text}};
        case "listAdd": {
            const field = address.field;
            if (field?.kind !== "list" || address.path.includes("[")) return at("listAdd 的 field 写到列表字段本身。");
            const element: Record<string, unknown> = {};
            for (const [name, value] of Object.entries((edit.value ?? {}) as Record<string, unknown>)) {
                if (name === "label" || name === "名字") {
                    element.label = value;
                    continue;
                }
                const sub = (field.item ?? []).find((candidate) => candidate.id === name || candidate.label === name);
                if (sub === undefined) return at(`元素没有字段“${name}”；有：${(field.item ?? []).map((candidate) => candidate.label).join("、")}${field.keyedBy === "ref" ? "" : "、label"}。`);
                const checked = await resolveValue(context, sub, value, keys);
                if ("problem" in checked) return at(checked.problem);
                element[sub.id] = checked.value;
            }
            if (field.keyedBy === "ref") {
                if (typeof edit.target !== "string") return at("以条目为键的列表要写 target（这一行指向的条目）。");
                const resolved = await resolveEntry(context, edit.target, keys);
                if ("problem" in resolved) return at(resolved.problem);
                element.id = resolved.id;
            } else if (typeof element.label !== "string") return at("这个列表的元素要有名字：value 里写 label。");
            return {op: {op: "listAdd", at: target, element}};
        }
        case "listRemove":
            if (!address.path.endsWith("]")) return at("listRemove 的 field 写到元素：模块.字段[元素]。");
            return {op: {op: "listRemove", at: target}};
        default:
            return at(`不认识的 op“${edit.op}”。`);
    }
}

/**
 * 读取戳从 Agent 读过之后变了没有：用内核 `editEntries` 比读取戳的同一个函数（`staleRead`），变了交回 `stale-read`，带上之间的修订。
 * 修订表按最新在前给，取最近 5 条里版本更新的；取不到时不列修订（回话照样请它重读）。`now` 是这次调用里读到的章表的读取戳。
 */
async function staleSince(call: Call, wanted: {readonly version: number; readonly input: string}, now: {readonly version: number; readonly inputDigest: string}): Promise<CanonFailure | null> {
    if (staleRead(wanted, now, []) === null) return null;
    const recent = await call("revisions", {limit: 5});
    return staleRead(wanted, now, recent.ok ? recent.value.items : []);
}

/** 内核的失败里操作的序号（`op`、`problems[].op`、`ops[N]` 路径）换成第几项：没写的项不在操作里。 */
function renumbered(failure: CanonFailure, opEdits: readonly number[]): CanonFailure {
    const edit = (op: number) => opEdits[op] ?? op;
    const record = failure as unknown as Record<string, unknown>;
    const problems = Array.isArray(record.problems)
        ? (record.problems as Array<Record<string, unknown>>).map((problem) => ({
            ...problem,
            ...(typeof problem.op === "number" ? {op: edit(problem.op)} : {}),
            ...(typeof problem.path === "string" ? {path: problem.path.replace(/^ops\[(\d+)\]/u, (_, op: string) => `ops[${String(edit(Number(op)))}]`)} : {}),
        }))
        : undefined;
    return {...record, ...(typeof record.op === "number" ? {op: edit(record.op)} : {}), ...(problems === undefined ? {} : {problems})} as unknown as CanonFailure;
}

/** 一次写入的请求：写入者与请求 id 由调用方按会话与这次调用填，模型改不了。 */
export interface PublishRequest {
    readonly by: {readonly kind: "agent"; readonly session: string};
    readonly requestId: string;
    readonly title: string;
    readonly why?: string;
    readonly intent: "creative" | "story";
    /** 模型交回的版本串（未校验）。 */
    readonly version: unknown;
    /** 模型交回的改动（未校验）。 */
    readonly edits: unknown;
    /** 一次最多几项。 */
    readonly maxEdits: number;
    /** 只预览（`previewEntries`）：同一份方案，不发布、不比读取戳。 */
    readonly preview?: boolean;
}

/** 发布或预览了的一批共有的：各操作、它们是第几项、各自写回哪里，以及新建条目带的模块与不写入的值。 */
interface Planned {
    readonly ops: readonly EntryOp[];
    /** `ops[i]` 是交来的第几项（从 0 数）：去值后没有改动的项不写，不占操作。 */
    readonly opEdits: readonly number[];
    /** 与 `ops` 一一对应（revisions 输出 25 的路由）。 */
    readonly routes: readonly EditRoute[];
    /** 新建的条目（临时 id）带了哪几个模块（显示名）。 */
    readonly groups: ReadonlyMap<string, readonly string[]>;
    /** 交回的主文字里与当时不同、不写入的值。 */
    readonly notes: readonly string[];
    readonly laterRecords?: number;
}

/** 写入的结局：重发同一次调用（照第一次的修订）、全是没有改动的项（不发布），或发布了一条修订。 */
export type PublishOutcome =
    | {readonly kind: "repeated"; readonly revision: string; readonly version: number}
    | {readonly kind: "unchanged"; readonly notes: readonly string[]}
    | (Planned & {readonly kind: "written"; readonly revision: string; readonly version: number; readonly repeated: boolean; readonly ids: Readonly<Record<string, string>>; readonly stamp?: ReadStamp})
    | (Planned & {readonly kind: "preview"; readonly impact: Revision["impact"]; readonly ids: Readonly<Record<string, string>>});

/**
 * 一次写入（agent-tools 输出 6、9、10）。几步的先后是行为，调用方不能重排：
 * 1. 先按请求 id 查结局，写过就照那次修订：第一次可能改了名字或删了条目，重发的参数照当前世界解析不出来，走不到内核的请求去重；
 * 2. 再比读取戳：读过之后世界变了先回 stale-read，不先比的话主文字的 `replace` 在现在的文字里找不到 find，回话会把它引向“抄错了”；
 * 3. 再翻译各项；交回的块与现在相同的不写，全是这样的不发布（不留一条空的修订）；
 * 4. 内核回话里的操作序号换回交来的项号。
 */
export async function publishEdits(context: Context, request: PublishRequest): Promise<PublishOutcome | ToolResult> {
    const {call} = context;
    if (request.preview !== true) {
        const prior = await call("outcome", {requestId: request.requestId});
        if (prior.ok && prior.value.published) return {kind: "repeated", revision: prior.value.revision, version: prior.value.version};
    }
    const edits = Array.isArray(request.edits) ? (request.edits as Edit[]) : [];
    if (edits.length === 0) return failed("no-edits", "edits 至少一项，或写 revert。");
    if (edits.length > request.maxEdits) return failed("too-large", `一次最多 ${String(request.maxEdits)} 项，分成几次写。`);
    const stamp = typeof request.version === "string" ? parseStamp(request.version) : null;
    if (typeof request.version === "string" && stamp === null) return failed("bad-version", `${context.voice.badVersion}，例如 "12·a1b2c3d4e5f6"。`);
    if (stamp === null && !edits.every((edit) => edit.op === "create")) return failed("no-version", `要带 version（${context.voice.versionFrom}）；只建新条目时可以不给。`);
    if (request.preview !== true && stamp !== null && stamp.input !== null) {
        const stale = await staleSince(call, stamp as {version: number; input: string}, context.chapters);
        if (stale !== null) return worldFailed(stale, context.voice);
    }
    const keys = new Map<string, string>();
    // 预扫描整批显式声明了 key 的 create 代号（agent-tools.md 输出 7）：让主文字、parent 与引用字段都能前向引用或互引同批的新建条目。
    // 未写 key 的 create 不进入 keys，避免与用户写 "#N" 冲突或被 "$#N" 暗中引用。
    for (const [index, edit] of edits.entries()) {
        if (edit.op !== "create" || edit.key === undefined) continue;
        if (typeof edit.key !== "string" || edit.key.length === 0 || edit.key.trim() !== edit.key) {
            return failed("bad-edit", `第 ${String(index + 1)} 项（create）：key 必须是非空且不含首尾空白的字符串。`, {failure: {op: index}});
        }
        if (edit.key.startsWith("$")) {
            return failed("bad-edit", `第 ${String(index + 1)} 项（create）：key 不带开头的 "$"，直接写代号名，引用时再写 "$${edit.key.slice(1)}"。`, {failure: {op: index}});
        }
        if (edit.key.startsWith("#")) {
            return failed("bad-edit", `第 ${String(index + 1)} 项（create）：key 不能以 "#" 开头（"#" 保留给未写 key 的内部临时编号）。`, {failure: {op: index}});
        }
        if (keys.has(edit.key)) return failed("bad-edit", `第 ${String(index + 1)} 项（create）：代号“${edit.key}”在这一批里前面已经用过；每个新条目的 key 各不相同。`, {failure: {op: index}});
        keys.set(edit.key, `tmp:${edit.key}`);
    }
    const ops: EntryOp[] = [];
    // 每个操作是第几项：交回的块与现在相同的不写（不进 ops），内核回话里的操作序号要换回项号。
    const opEdits: number[] = [];
    const notes: string[] = [];
    for (const [index, edit] of edits.entries()) {
        const translated = await translate(context, edit, index, keys);
        // 带上第几项（同内核项级失败的 `failure.op`），代码里按 `details.item` 定位。
        if ("problem" in translated) return failed("bad-edit", translated.problem, {failure: {op: index}});
        notes.push(...(translated.notes ?? []));
        if (translated.unchanged === true) continue;
        ops.push(translated.op);
        opEdits.push(index);
    }
    if (ops.length === 0) return {kind: "unchanged", notes};
    const input: EntryEdits = {
        requestId: request.requestId,
        by: request.by,
        what: "creative",
        title: request.title,
        ...(request.why === undefined ? {} : {why: request.why}),
        intent: request.intent,
        position: context.position,
        ...(stamp === null ? {} : {baseVersion: stamp.version, ...(stamp.input === null ? {} : {readStamp: {version: stamp.version, input: stamp.input}})}),
        ops,
    };
    const groups = new Map(ops.flatMap((op) => (op.op === "create" ? [[op.id, (op.entry.components ?? []).map((component) => context.components.find((type) => type.id === component.type)?.label ?? component.type)] as const] : [])));
    if (request.preview === true) {
        const previewed = await call("previewEntries", {input});
        if (!previewed.ok) return worldFailed(renumbered(previewed.failure, opEdits), context.voice);
        return {kind: "preview", ops, opEdits, routes: previewed.value.routes, groups, notes, impact: previewed.value.revision.impact, ids: previewed.value.ids, laterRecords: previewed.value.laterRecords.length};
    }
    const written = await call("editEntries", {input});
    if (!written.ok) return worldFailed(renumbered(written.failure, opEdits), context.voice);
    return {
        kind: "written",
        revision: written.value.revision,
        version: written.value.version,
        repeated: written.value.repeated === true,
        ids: written.value.ids,
        ops,
        opEdits,
        routes: written.value.routes,
        groups,
        notes,
        ...(written.value.laterRecords === undefined ? {} : {laterRecords: written.value.laterRecords.length}),
        ...(written.value.stamp === undefined ? {} : {stamp: written.value.stamp}),
    };
}
