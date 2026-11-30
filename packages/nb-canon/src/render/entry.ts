/**
 * 按条目渲染（docs/specs/canon/rendering.md 输出 7、8）与整篇文字的切块（输出 3）。
 */

import type {Block, ReadPosition} from "../core/schema";
import type {Engine, Mode} from "../engine/types";
import {existingTagsIn, layoutTagsIn, type World} from "../world/world";
import {analysisProblem, analyzeDraft, bindTags, defaultLayout, layoutBlocks} from "./syntax";

export {splitBlocks} from "./syntax";
import {renderBlockForAgent, renderBlockForAuthor, resolverFor, type AgentBlock, type AuthorBlock, type RenderContext, renderBlockPlain, type PlainBlock, type PlainContext} from "./render";

/** 渲染结果带着读取它的版本、位置与模式。 */
export type EntryRender<T> = {readonly version: number; readonly position: ReadPosition; readonly mode: Mode; readonly blocks: readonly T[]} | "chapter-not-found" | "line-not-found" | null;

/**
 * 渲染的选项：`hideUpcoming` 给带视图令牌的渲染用，不提“之后才启用”。`block` 只渲染这一块（没有这块时 `blocks` 是空的）；给 Agent 的
 * 这一块另带存下的源文（`source`）：Agent 写回这一块时按它核对读到的是哪一版（agent-tools.md 输出 6）。
 */
export interface RenderOptions {
    readonly hideUpcoming?: boolean;
    readonly block?: string;
}

/** 条目的块，按 `block` 只留那一块。 */
const blocksOf = <T extends {readonly id: string}>(text: readonly T[], options: RenderOptions): readonly T[] => (options.block === undefined ? text : text.filter((block) => block.id === options.block));

/** 渲染按读取位置的线算（worldlines 输出 1、12）；那条线读不到时调用方得 `line-not-found`。 */
function context(engine: Engine, world: World, entry: string, position: ReadPosition, mode: Mode, options: RenderOptions): RenderContext {
    const resolve = resolverFor(engine, world.options.registry, world.options.order, entry, position, mode, options.hideUpcoming === true);
    return {
        resolve,
        entryName: (id) => {
            const view = engine.entry(id, position, mode);
            return view === null || view === "chapter-not-found" || view.deleted ? null : view.name;
        },
        // 只问条目表里有没有：不必为此折叠一遍条目。
        isEntry: (id) => world.data.entries.has(id),
        tags: world.options.tags ?? null,
    };
}

export function renderEntryForAuthor(world: World, entry: string, position: ReadPosition, mode: Mode, options: RenderOptions = {}): EntryRender<AuthorBlock> {
    const engine = world.lineAt(position, mode)?.engine;
    if (engine === undefined) return "line-not-found";
    const view = engine.entry(entry, position, mode);
    if (view === "chapter-not-found" || view === null) return view;
    const shared = context(engine, world, entry, position, mode, options);
    return {version: world.version, position, mode, blocks: blocksOf(view.text, options).map((block) => renderBlockForAuthor(block.id, block.source, shared))};
}

/**
 * 一个模块的版式渲染给作者（rendering.md 的版式读取）。不可用时给原因：条目已删除（`deleted`），这个模块不在条目上、已去掉或所选位置上
 * 还没启用（`component-missing`）。
 */
/** 版式预览（`layoutPreview`）：同主文字的预览一块，另有版式读取的两种不可用。 */
export type LayoutPreview = EntryRender<AuthorBlock> | {readonly unavailable: "deleted" | "component-missing"};

export type LayoutRender =
    | {readonly version: number; readonly position: ReadPosition; readonly mode: Mode; readonly source: string; readonly isDefault: boolean; readonly blocks: readonly AuthorBlock[]}
    | {readonly unavailable: "deleted" | "component-missing"}
    | "chapter-not-found"
    | "line-not-found"
    | null;

/**
 * 画一个模块存下的版式（没存的按类型此刻的默认版式，model.md 的“版式”）。按顶层单元切成块（`l1`、`l2`……），每块只做绑定、不做写入检查，
 * 同画存下的主文字（输出 7、19）：插件停用了的标签是“需要插件”，对不上声明的是带警示的项，读不出结构的那一块是出错的块，别的块照常画。
 * 版式里的取值照主文字的上下文求值，能读这个条目所有的模块。`isDefault`：没存，或存下的与类型此刻的默认相同，只给界面当提示。
 */
export function renderLayoutForAuthor(world: World, entry: string, namespace: string, position: ReadPosition, mode: Mode): LayoutRender {
    const engine = world.lineAt(position, mode)?.engine;
    if (engine === undefined) return "line-not-found";
    const view = engine.entry(entry, position, mode);
    if (view === "chapter-not-found" || view === null) return view;
    if (view.deleted) return {unavailable: "deleted"};
    // 按自有属性判：`constructor` 这类名字在普通对象的原型上，不是条目上的模块。
    if (!Object.hasOwn(view.namespaces, namespace)) return {unavailable: "component-missing"};
    const data = moduleData(world, entry, namespace);
    if (data === undefined) return {unavailable: "component-missing"};
    const {source, isDefault} = layoutOfModule(world, data, namespace);
    const shared = context(engine, world, entry, position, mode, {});
    return {version: world.version, position, mode, source, isDefault, blocks: layoutBlocks(source).map((block) => renderBlockForAuthor(block.id, block.source, shared))};
}

/** 一个模块的版式源文字（`layoutSourceOf`）；不带位置。 */
export type LayoutSource =
    | {readonly version: number; readonly source: string; readonly isDefault: boolean; readonly type: string; readonly allowed: readonly string[]}
    | {readonly unavailable: "deleted" | "component-missing"}
    | null;

/** 条目上这个命名空间的模块的初值（没加、已去掉、原型上的名字都不算）。 */
function moduleData(world: World, entry: string, namespace: string) {
    const data = world.data.entries.get(entry)?.init.data;
    return data !== undefined && Object.hasOwn(data, namespace) && data[namespace]!.removed !== true ? data[namespace]! : undefined;
}

/** 存下的版式，没存时类型此刻的默认（按存下的类型取：命名空间换了类型时不借用另一个类型的默认）；`isDefault` 同 `layout` 读取。 */
function layoutOfModule(world: World, data: NonNullable<ReturnType<typeof moduleData>>, namespace: string): {readonly source: string; readonly isDefault: boolean; readonly fallback: string | undefined} {
    const type = world.options.registry.byNamespace(namespace);
    const fallback = type !== undefined && type.id === data.type ? defaultLayout(type) : undefined;
    const stored = data.layout;
    return {source: stored ?? fallback ?? "", isDefault: stored === undefined || stored === fallback, fallback};
}

/**
 * 编辑版式用的源文字（不带位置，w00055 t08）：版式不随剧情变，内核写版式只看初值，所以这里也只看初值，不看模块在哪个位置启用。
 * `allowed` 是这个版式写入检查的基线（没登记的标签的规范写法，rendering.md 输出 19 的版式一侧），编辑器的本地检查照它放行。
 */
export function layoutSourceOf(world: World, entry: string, namespace: string): LayoutSource {
    const object = world.data.entries.get(entry);
    if (object === undefined) return null;
    if (object.deleted === true) return {unavailable: "deleted"};
    const data = moduleData(world, entry, namespace);
    if (data === undefined) return {unavailable: "component-missing"};
    const {source, isDefault} = layoutOfModule(world, data, namespace);
    return {version: world.version, source, isDefault, type: data.type, allowed: [...layoutTagsIn(world, entry)]};
}

/**
 * 编辑版式时给富文本小块取值用的预览（w00055 t08，rendering.md 输出 24）：同 `renderSourceForAuthor`，把调用方给的版式源文字原样当成
 * 一块渲染（不规范化、不切块：值表的起点要对得上编辑器里作者的文字），只是写入检查的基线换成版式的（`layoutTagsIn`：主文字里已有的、
 * 存下的版式与各类型默认版式里的没登记标签）。不规范化也让每次不同的预览源文字不进 `analyzeBlock` 的缓存（同主文字的预览）。
 *
 * 已知的差别：写入检查跳过与原来存的、类型默认里逐字相同的块，这里整段一起查；默认版式里有带内容的没登记标签（`<Foo>x</Foo>`，
 * 基线只收自闭合的）时，预览给出错的块、提交照样放得过。
 */
export function renderLayoutSourceForAuthor(world: World, entry: string, namespace: string, source: string, position: ReadPosition, mode: Mode): LayoutPreview {
    const object = world.data.entries.get(entry);
    if (object?.deleted === true) return {unavailable: "deleted"};
    if (object !== undefined && moduleData(world, entry, namespace) === undefined) return {unavailable: "component-missing"};
    return renderOneSource(world, entry, source, position, mode, layoutTagsIn(world, entry));
}

/** 按给的源文字渲染时那一块的 id（rendering.md 输出 16）：不是存下来的块，不与 `b` 加号的块 id 重复。 */
export const SOURCE_BLOCK_ID = "source";

/**
 * 把一段还没存下的源文字当作这个条目的主文字渲染给作者（rendering.md 输出 16）：求值的上下文与渲染存下来的块相同，结果是
 * 一块。不写入，也不过写入的队列：过不了写入检查的源文字照出错的块给（纯文本与诊断），由调用方显示。
 *
 * 嵌套深到读不出结构的（几万层引用这类）也照出错的块给（`analyzeDraft`）。
 */
export function renderSourceForAuthor(world: World, entry: string, source: string, position: ReadPosition, mode: Mode): EntryRender<AuthorBlock> {
    // 登记的标签按世界的登记表、能放行的问题按写入时的基线（输出 16、19）查：写入会拒收的，预览也照出错的块给。
    return renderOneSource(world, entry, source, position, mode, existingTagsIn(world, entry));
}

/** 主文字与版式的预览共用：把给的源文字当成一块渲染，过不了写入检查（`existing` 是没登记标签的基线）的照出错的块给。 */
function renderOneSource(world: World, entry: string, source: string, position: ReadPosition, mode: Mode, existing: ReadonlySet<string>): EntryRender<AuthorBlock> {
    const engine = world.lineAt(position, mode)?.engine;
    if (engine === undefined) return "line-not-found";
    const view = engine.entry(entry, position, mode);
    if (view === "chapter-not-found" || view === null) return view;
    const tags = world.options.tags ?? null;
    const analyze = (text: string) => {
        const analysis = bindTags(analyzeDraft(text), tags);
        if (analysis.error !== null) return analysis;
        const error = analysisProblem(analysis, {tags, existing: (tag) => existing.has(tag)});
        return error === null ? analysis : {...analysis, error};
    };
    return {version: world.version, position, mode, blocks: [renderBlockForAuthor(SOURCE_BLOCK_ID, source, context(engine, world, entry, position, mode, {}), analyze)]};
}

export function renderEntryForAgent(world: World, entry: string, position: ReadPosition, mode: Mode, options: RenderOptions = {}): EntryRender<AgentBlock> {
    const engine = world.lineAt(position, mode)?.engine;
    if (engine === undefined) return "line-not-found";
    const view = engine.entry(entry, position, mode);
    if (view === "chapter-not-found" || view === null) return view;
    const shared = context(engine, world, entry, position, mode, options);
    // 位置里写明读的是哪条线：章讲的线换了不加世界版本（宿主改活页夹），交回文字时按这条线读。
    return {version: world.version, position: {...position, line: world.positionLine(position, mode)}, mode, blocks: blocksOf(view.text, options).map((block) => (options.block === undefined ? renderBlockForAgent(block.id, block.source, shared) : {...renderBlockForAgent(block.id, block.source, shared), source: block.source}))};
}

/** 纯文字渲染的选项：`entryName` 由调用方决定写给读者的名字（例如简报里用马甲的人写马甲）；返回 null 时写“已删除的条目”。 */
export interface PlainOptions {
    readonly entryName?: (id: string) => string | null;
}

/** 纯文字的渲染（rendering.md 输出 15：给不回写的读者，例如写手的简报）。 */
export function renderEntryPlain(world: World, entry: string, position: ReadPosition, mode: Mode, options: PlainOptions = {}): "chapter-not-found" | "line-not-found" | {readonly blocks: readonly PlainBlock[]} | null {
    const engine = world.lineAt(position, mode)?.engine;
    if (engine === undefined) return "line-not-found";
    const view = engine.entry(entry, position, mode);
    if (view === "chapter-not-found" || view === null) return view;
    const shared = context(engine, world, entry, position, mode, {});
    const plain: PlainContext = {...shared, ...(options.entryName === undefined ? {} : {entryName: options.entryName})};
    return {blocks: view.text.map((block) => renderBlockPlain(block.id, block.source, plain))};
}
