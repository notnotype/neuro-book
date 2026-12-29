/**
 * Agent 交回的主文字（docs/specs/canon/agent-tools.md 输出 6 的“写主文字”）：去值、同一批新建条目的代号、`replace` 在带值写法里找与换、
 * 交回的值与当时不同时的提示。读到的是带值写法（canon.rendering 输出 8），值只给看：写入前去掉，字段不因文字里的值而改。
 */

import {MAX_BLOCK_LENGTH} from "@notnotype/nb-canon";
import {normalizeEntrySource, parseEntryText, rewriteEntryIds, stripEntryText, type ParsedEntryText, type TagRegistry} from "@notnotype/nb-canon/grammar";

/**
 * 交回的文字最多这么长才去读：去值前的带值写法比存下的源文长（值与程序加的属性），给一倍的余量；读完去值后再按内核的一块上限比。
 * 服务端进程里读这段文字，太长的不读：解析大致按长度的平方变慢，挡住的是整个服务端（canon.rendering 输出 1）。
 */
const MAX_SUBMITTED_LENGTH = MAX_BLOCK_LENGTH * 2;

const TOO_LONG = `一块主文字最多 ${String(MAX_BLOCK_LENGTH)} 字，拆成几块（addBlock）。`;

/** 一段带值写法里每个带值的 `V`：按（条目、地址）或式子分组，组里按出现的先后排。 */
type Values = Map<string, Array<{readonly label: string; readonly value: string; readonly computed: boolean}>>;

function valuesOf(parsed: ParsedEntryText): Values {
    const found: Values = new Map();
    for (const tag of parsed.tags) {
        if (tag.place !== "live" || tag.name !== "V" || tag.kind !== "paired" || tag.content === null) continue;
        const attribute = (name: string) => tag.attributes.find((candidate) => candidate.name === name)?.value;
        const of = attribute("of");
        const expr = attribute("expr");
        const entry = attribute("entry");
        const key = JSON.stringify(of !== undefined ? ["of", entry ?? "", of] : ["expr", expr ?? ""]);
        const label = of !== undefined ? (entry === undefined ? of : `${entry} 的 ${of}`) : (expr ?? "");
        const list = found.get(key) ?? [];
        list.push({label, value: parsed.source.slice(tag.content.start, tag.content.end), computed: of === undefined});
        found.set(key, list);
    }
    return found;
}

/**
 * 交回的文字里值与当时不同的几处，写成给模型的提示。按（标签名、地址或式子）配对，同一个地址出现几次按先后一一对上；配不上的
 * （新加的、删掉的）不算。
 */
function changedValueNotes(submitted: Values, current: Values): string[] {
    const notes: string[] = [];
    for (const [key, sent] of submitted) {
        const was = current.get(key) ?? [];
        sent.forEach((item, index) => {
            const before = was[index];
            if (before === undefined || before.value === item.value) return;
            notes.push(item.computed ? `${item.label} 是算出来的，现在是 ${before.value}：改它依赖的字段` : `${item.label} 现在是 ${before.value}，改值用 set`);
        });
    }
    return [...new Set(notes)];
}

/** 交回的一块写成要存的源文，带着回话里要提的值的提示，与它是不是与当时的这一块相同（`unchanged`，只在给了当时的文字时有）。 */
export type AgentBlockText = {readonly source: string; readonly notes: readonly string[]; readonly unchanged?: boolean} | {readonly problem: string};

/**
 * Agent 交回的一块主文字写成要存的源文：太长的不读；先去 BOM、换行统一成 LF（与内核写入前的规范化相同，免得开头的 BOM 让读法与存下的
 * 不同）；去值；指向同一批新建条目的 `$代号`（`V` 的 `entry`、`Ref` 的 `id`、式子里的 `ref('…')`）换成它的临时 id，发布时内核再换成
 * 正式 id（components.md 输出 18）。`keys` 是这一批全部 `create` 的代号表（预扫描已收齐，支持前向与双向引用）。
 *
 * `current` 是这一块当时的带值写法（新加的块没有）：交回的值与它不同的几处写成提示；当时的文字里已有的 `$` 开头的 id（作者手写的）按
 * 出现的次数原样留着，不当成代号；`unchanged` 是去值以后与当时相同（当时的文字去值就是存下的源文的规范写法，交回的一侧去值时已写成
 * 规范写法，两边都不再走内核带缓存的规范化：交回的文字只用一次）。`verbatim` 时（出错的块，读到的就是源文）不去值：里面的标签没有
 * 值，去值只会把作者原来的写法改成规范写法。
 */
/**
 * `tags` 是世界的登记表（canon.tags 输出 4）：哪些带内容的标签去掉描述、登记标签里哪个属性是条目 id（`$代号`）都按它，与写入检查同一张。
 */
export function agentBlockText(submitted: string, keys: ReadonlyMap<string, string>, options: {readonly tags: TagRegistry | null; readonly current?: string; readonly verbatim?: boolean}): AgentBlockText {
    if (submitted.length > MAX_SUBMITTED_LENGTH) return {problem: TOO_LONG};
    try {
        return readBlockText(normalizeEntrySource(submitted), keys, options);
    } catch (error) {
        // 嵌套深到读的时候栈溢出（几万层引用）：不让它从服务端的工具里抛出去。
        if (error instanceof RangeError) return {problem: TOO_DEEP};
        throw error;
    }
}

const TOO_DEEP = "这一块嵌套太深，读不出结构：把引用、列表、强调展开一些再写。";

/** 一段文字里活的标签指向的、`$` 开头的条目 id，按出现的次数。 */
function dollarIds(text: string, tags: TagRegistry | null): Map<string, number> {
    const found = new Map<string, number>();
    if (!text.includes("$")) return found;
    rewriteEntryIds(text, (id) => {
        if (id.startsWith("$")) found.set(id, (found.get(id) ?? 0) + 1);
        return id;
    }, tags);
    return found;
}

function readBlockText(submitted: string, keys: ReadonlyMap<string, string>, options: {readonly tags: TagRegistry | null; readonly current?: string; readonly verbatim?: boolean}): AgentBlockText {
    let source = submitted;
    let notes: string[] = [];
    let unchanged: boolean | undefined;
    if (options.verbatim === true) {
        if (options.current !== undefined) unchanged = submitted === normalizeEntrySource(options.current);
    } else {
        const parsed = parseEntryText(submitted);
        source = stripEntryText(parsed, options.tags);
        if (options.current !== undefined) {
            const current = parseEntryText(normalizeEntrySource(options.current));
            notes = changedValueNotes(valuesOf(parsed), valuesOf(current));
            unchanged = source === stripEntryText(current, options.tags);
        }
    }
    if (source.includes("$")) {
        const kept = dollarIds(options.current ?? "", options.tags);
        const missing = new Set<string>();
        source = rewriteEntryIds(source, (id) => {
            if (!id.startsWith("$")) return id;
            const left = kept.get(id) ?? 0;
            if (left > 0) {
                kept.set(id, left - 1);
                return id;
            }
            const tmp = keys.get(id.slice(1));
            if (tmp === undefined) missing.add(id);
            return tmp ?? id;
        }, options.tags);
        if (missing.size > 0) return {problem: `主文字里的 ${[...missing].join("、")} 不是这一批 create 的代号；同批新建的条目在 create 里用 key 起代号，再用“$代号”引用。`};
    }
    if (source.length > MAX_BLOCK_LENGTH) return {problem: TOO_LONG};
    return {source, notes, ...(unchanged === undefined ? {} : {unchanged})};
}

/** 程序加的装饰的写法（canon.rendering 输出 9）：`find` 里有这些多半是从按计划模式读到的文字抄的。 */
const DECORATED = /<\/V>|\s(?:label|incomplete|unavailable|value|name|path)="/u;
/** `find` 里有标签的开头：没带装饰时多半是把“写回时去掉值”读成了 `find` 也要去掉（w00055 t02 的真实模型评测，28 次里 3 次）。 */
const TAG_START = /<\/?[A-Z]/u;

/**
 * `replace` 写到主文字的一块：在这一块按实际模式的带值写法里找 `find`（恰好一次）换成 `with`，交回换好的整块带值写法（再经
 * `agentBlockText` 去值）。`current` 是那一块按实际模式的带值写法。
 */
function notFound(find: string, tags: TagRegistry | null): string {
    // 登记标签读到的样子带描述、有闭标签（tags.md 输出 8）：`find` 里有它们的闭标签，同样是抄了读到的装饰。
    const decorated = DECORATED.test(find) || [...(tags?.byName.keys() ?? [])].some((name) => find.includes(`</${name}>`));
    if (decorated) return "这一块里找不到 find：find 里带着读到的值，值可能变了或是按计划模式读的。按实际模式重读这一块再抄。";
    if (TAG_START.test(find)) return "这一块里找不到 find：find 是在读到的带值写法里找的，里面的标签要连同属性与中间的值照读到的抄（例如 <V of=\"panel.魔力\">1200</V>），或者只找标签以外的文字。";
    return "这一块里找不到 find，原样抄读到的文字。";
}

export function replaceInBlock(current: string, find: string, replacement: string, tags: TagRegistry | null): {readonly text: string} | {readonly problem: string} {
    if (find === "") return {problem: "find 不能是空的。"};
    const first = current.indexOf(find);
    if (first < 0) return {problem: notFound(find, tags)};
    if (current.indexOf(find, first + 1) >= 0) return {problem: "find 在这一块里出现了不止一次，多抄几个字让它只出现一次。"};
    return {text: current.slice(0, first) + replacement + current.slice(first + find.length)};
}
