/**
 * 读一张酒馆卡：PNG 或 JSON 里的 V2、V3 角色卡，或一份独立的世界书 JSON（docs/specs/roleplay/card-import.md）。纯函数：收字节与上限，
 * 交回归一并清洗过的卡、报告或失败码；同一份字节两次得到相同的结果。报告只给码与数据，文字由界面写。
 */

import {cleanText, plainName} from "./clean";
import type {Removed, RemovedGroup} from "./clean";
import {readFrontend, splitPages} from "./frontend";
import type {CardFrontendManifest} from "./frontend";
import {CARD_LIMITS} from "./limits";
import type {CardLimits} from "./limits";
import type {LoreEntry, LoreLogic} from "./lore";
import {readRegexScripts} from "./regex";
import type {CardRegexScript} from "./regex";
import {isInitialValues, readVariables} from "./variables";
import type {CardVariable} from "./variables";
import {isPng, readCardChunks} from "./png";

export type CardSpec = "v2" | "v3" | "world-book";

export interface CardOpening {
    readonly title: string;
    readonly text: string;
}

export interface TavernCard {
    readonly format: "png" | "json";
    readonly spec: CardSpec;
    readonly name: string;
    readonly nickname: string;
    readonly description: string;
    readonly personality: string;
    readonly scenario: string;
    readonly openings: readonly CardOpening[];
    readonly examples: string;
    /** 系统提示词与历史之后的指令合成一份“卡作者的写作要求”，缺省不启用。 */
    readonly instructions: string;
    readonly creatorNotes: string;
    readonly creator: string;
    readonly version: string;
    readonly tags: readonly string[];
    readonly entries: readonly LoreEntry[];
    /** 从变量脚本（MVU）的声明里读出的变量；以前读的卡没有这一项。 */
    readonly variables?: readonly CardVariable[];
    /** 卡带来的网页，已经去掉外网的东西；没有的卡没有这一项。 */
    readonly frontend?: CardFrontendManifest;
    /** 卡附带的正则，已换成这里的写法、没有执行过；没有的卡没有这一项。 */
    readonly regexScripts?: readonly CardRegexScript[];
}

export interface RemovedSummary {
    readonly group: RemovedGroup;
    readonly count: number;
    readonly samples: readonly string[];
}

export interface CardReport {
    /** 重前端：靠脚本或变量才完整；轻前端：只有显示用的东西；文字卡：都没有。 */
    readonly verdict: "heavy" | "light" | "text";
    readonly removed: readonly RemovedSummary[];
    /** 清洗前后的一处对照：去掉的原文与同一段里留下的文字。 */
    readonly sample: {readonly removed: string; readonly kept: string} | null;
    /** 清洗以后没有文字、不导入的开场与条目数。 */
    readonly emptyOpenings: number;
    readonly emptyEntries: number;
    readonly disabledEntries: number;
    /** 触发词写成正则的条目名：正则不执行。 */
    readonly regexEntries: readonly string[];
    /** 卡附带的正则里没有带进来的几条。 */
    readonly regexSkipped: readonly string[];
    readonly unknownMacros: readonly string[];
    readonly unknownFields: readonly string[];
    readonly constantChars: number;
    readonly totalChars: number;
}

export type CardFailureCode = "not-a-card" | "unsupported-spec" | "corrupt" | "limit-exceeded";

export type CardResult =
    | {readonly ok: true; readonly card: TavernCard; readonly report: CardReport}
    | {readonly ok: false; readonly code: CardFailureCode; readonly detail: string};

type Json = Readonly<Record<string, unknown>>;

const SAMPLES_MAX = 3;
const PAGE_SAMPLE_MAX = 400;
const LIST_MAX = 50;
const KEYS_MAX = 100;

const KNOWN_FIELDS = new Set([
    "name", "nickname", "description", "personality", "scenario", "first_mes", "alternate_greetings", "group_only_greetings", "mes_example", "system_prompt", "post_history_instructions",
    "creator_notes", "creator_notes_multilingual", "creator", "character_version", "tags", "character_book", "extensions", "assets", "source", "creation_date", "modification_date",
]);

const failed = (code: CardFailureCode, detail: string): CardResult => ({ok: false, code, detail});
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** 解析之前先量嵌套深度，免得过深的 JSON 在解析与遍历时撑爆调用栈。 */
function depthOf(source: string): number {
    let depth = 0;
    let deepest = 0;
    let quoted = false;
    for (let index = 0; index < source.length; index += 1) {
        const code = source.charCodeAt(index);
        if (quoted) {
            if (code === 0x5c) index += 1;
            else if (code === 0x22) quoted = false;
        } else if (code === 0x22) quoted = true;
        else if (code === 0x7b || code === 0x5b) deepest = Math.max(deepest, (depth += 1));
        else if (code === 0x7d || code === 0x5d) depth -= 1;
    }
    return deepest;
}

function decodeBase64(source: string): Uint8Array | null {
    try {
        return Uint8Array.from(atob(source.trim()), (char) => char.charCodeAt(0));
    } catch {
        return null;
    }
}

function isRegexKey(key: string): boolean {
    return /^\/.+\/[a-z]*$/isu.test(key.trim());
}

/** 攒起各段文字里去掉的东西。 */
class Cleaner {
    readonly #groups = new Map<RemovedGroup, {count: number; samples: string[]}>();
    readonly unknownMacros = new Set<string>();
    sample: {removed: string; kept: string} | null = null;

    constructor(readonly charName: string) {}

    add(group: RemovedGroup, source: string): void {
        const entry = this.#groups.get(group) ?? {count: 0, samples: []};
        entry.count += 1;
        if (entry.samples.length < SAMPLES_MAX && source.trim() !== "") entry.samples.push(source);
        this.#groups.set(group, entry);
    }

    /** 整页的网页另由沙箱运行（`readFrontend`），不留在开场的文字里；开场只有一张网页时，留下页面里读得到的字。 */
    opening(source: string): string {
        const {text: rest, pages} = splitPages(source, false);
        if (pages.length === 0 || cleanText(rest, this.charName).text === "") return this.clean(source);
        for (const page of pages) this.add("markup", page.slice(0, PAGE_SAMPLE_MAX));
        return this.clean(rest);
    }

    clean(source: string): string {
        const result = cleanText(source, this.charName);
        for (const item of result.removed) this.add(item.group, item.source);
        for (const macro of result.unknownMacros) if (this.unknownMacros.size < LIST_MAX) this.unknownMacros.add(macro);
        // 对照优先取一处脚本或变量，留下的文字也要有内容。
        const telling = result.removed.find((item: Removed) => item.group === "scripts" || item.group === "variables") ?? result.removed[0];
        if (this.sample === null && telling !== undefined && result.text !== "") this.sample = {removed: telling.source, kept: result.text.slice(0, 160)};
        return result.text;
    }

    count(group: RemovedGroup): number {
        return this.#groups.get(group)?.count ?? 0;
    }

    summary(): RemovedSummary[] {
        return [...this.#groups].map(([group, {count, samples}]) => ({group, count, samples}));
    }
}

/** 次要词的关系：酒馆用数字，0 与任意、1 非所有、2 非任意、3 与所有。 */
const LOGIC: readonly LoreLogic[] = ["any", "not-all", "none", "all"];

function readEntries(raw: unknown, cleaner: Cleaner): {entries: LoreEntry[]; empty: number; disabled: number; regex: string[]} {
    // 角色卡里是数组，独立的世界书是按编号的对象。
    const list = Array.isArray(raw) ? raw : isObject(raw) ? Object.values(raw) : [];
    const entries: LoreEntry[] = [];
    const names = new Map<string, number>();
    const regex: string[] = [];
    let empty = 0;
    let disabled = 0;
    list.forEach((item, index) => {
        if (!isObject(item)) return;
        if (isInitialValues(item)) {
            cleaner.add("variables", text(item["content"]));
            return;
        }
        const extensions = isObject(item["extensions"]) ? item["extensions"] : {};
        const words = [...(Array.isArray(item["keys"]) ? strings(item["keys"]) : strings(item["key"]))];
        const second = Array.isArray(item["secondary_keys"]) ? strings(item["secondary_keys"]) : strings(item["keysecondary"]);
        const plain = (keys: readonly string[]): string[] => keys.flatMap((key) => (isRegexKey(key) ? [] : [plainName(cleanText(key, cleaner.charName).text)])).filter((key) => key !== "").slice(0, KEYS_MAX);
        const keys = item["use_regex"] === true ? [] : plain(words);
        const body = cleaner.clean(text(item["content"]));
        const title = plainName(text(item["comment"]) || text(item["name"]) || keys[0] || "") || `未命名条目 ${String(index + 1)}`;
        const seen = (names.get(title) ?? 0) + 1;
        names.set(title, seen);
        const name = seen === 1 ? title : `${title} ${String(seen)}`;
        if (item["use_regex"] === true || words.some(isRegexKey)) regex.push(name);
        for (const field of ["probability", "group", "sticky", "cooldown", "delay"]) {
            const value = item[field] ?? extensions[field];
            const active = field === "probability" ? typeof value === "number" && value < 100 : field === "group" ? text(value) !== "" : typeof value === "number" && value > 0;
            if (active) {
                cleaner.add("random", "");
                break;
            }
        }
        if (body === "") {
            empty += 1;
            return;
        }
        const enabled = item["enabled"] !== false && item["disable"] !== true;
        if (!enabled) disabled += 1;
        const logic = item["selectiveLogic"] ?? extensions["selectiveLogic"];
        const order = item["insertion_order"] ?? item["order"];
        entries.push({
            id: `lore-${String(index + 1)}`,
            name,
            keys,
            secondary: item["selective"] === false ? [] : plain(second),
            logic: (typeof logic === "number" ? LOGIC[logic] : undefined) ?? "any",
            constant: item["constant"] === true,
            enabled,
            priority: typeof order === "number" && Number.isFinite(order) ? order : 0,
            text: body,
        });
    });
    return {entries, empty, disabled, regex};
}

/** 任何一段文字超过上限时交回它的位置。 */
function longText(value: unknown, max: number, at = ""): string | null {
    if (typeof value === "string") return value.length > max ? at : null;
    if (Array.isArray(value) || isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            // 扩展里是别的程序的数据，不读，也就不限。
            if (at === "" && key === "extensions") continue;
            const found = longText(item, max, at === "" ? key : `${at}.${key}`);
            if (found !== null) return found;
        }
    }
    return null;
}

function countList(value: unknown): number {
    return Array.isArray(value) ? value.length : isObject(value) ? Object.keys(value).length : 0;
}

/** 卡里附带的脚本：只数条数、记名字，内容不看也不执行。 */
function readExtensions(data: Json, cleaner: Cleaner): void {
    const extensions = isObject(data["extensions"]) ? data["extensions"] : {};
    const named = (item: unknown, fallback: string): string => (isObject(item) ? plainName(text(item["scriptName"]) || text(item["name"])) || fallback : fallback);
    for (const key of ["TavernHelper_scripts", "tavern_helper"]) {
        const value = extensions[key];
        const scripts = isObject(value) && "scripts" in value ? value["scripts"] : value;
        if (Array.isArray(scripts)) for (const item of scripts) cleaner.add("scripts", named(isObject(item) && isObject(item["value"]) ? item["value"] : item, key));
        else if (countList(scripts) > 0) cleaner.add("scripts", key);
    }
}

function normalize(data: Json, spec: CardSpec, format: "png" | "json", fallbackName: string): CardResult {
    const name = plainName(text(data["name"])) || plainName(fallbackName) || "未命名";
    const cleaner = new Cleaner(name);
    const book = spec === "world-book" ? data : isObject(data["character_book"]) ? data["character_book"] : {};
    const greetings = spec === "world-book" ? [] : [text(data["first_mes"]), ...strings(data["alternate_greetings"])].filter((item) => item.trim() !== "");
    const openings = greetings.map((item) => cleaner.opening(item));
    const kept = openings.filter((item) => item !== "");
    const lore = readEntries(book["entries"], cleaner);
    if (spec !== "world-book") readExtensions(data, cleaner);
    const field = (key: string): string => (spec === "world-book" ? "" : cleaner.clean(text(data[key])));
    const frontend = spec === "world-book" ? null : readFrontend(data);
    const regex = readRegexScripts(spec !== "world-book" && isObject(data["extensions"]) ? data["extensions"]["regex_scripts"] : undefined, name);
    const card: TavernCard = {
        format,
        spec,
        name,
        nickname: plainName(text(data["nickname"])),
        description: field("description"),
        personality: field("personality"),
        scenario: field("scenario"),
        openings: kept.map((item) => ({title: plainName(item.split("\n").find((line) => line.trim() !== "") ?? "", 24), text: item})),
        examples: field("mes_example"),
        instructions: [field("system_prompt"), field("post_history_instructions")].filter((item) => item !== "").join("\n\n"),
        creatorNotes: field("creator_notes"),
        creator: plainName(text(data["creator"])),
        version: plainName(text(data["character_version"])),
        tags: [...new Set(strings(data["tags"]).map((tag) => plainName(tag, 24)).filter((tag) => tag !== ""))].slice(0, LIST_MAX),
        entries: lore.entries,
        variables: readVariables(data, book),
        ...(frontend === null ? {} : {frontend}),
        ...(regex.rules.length === 0 ? {} : {regexScripts: regex.rules}),
    };
    const placeholders = openings.length - kept.length;
    const removed = cleaner.summary();
    const constantChars = lore.entries.filter((entry) => entry.constant && entry.enabled).reduce((sum, entry) => sum + entry.text.length, 0);
    const report: CardReport = {
        verdict: cleaner.count("scripts") > 0 || cleaner.count("variables") > 0 || placeholders > 0 ? "heavy" : cleaner.count("markup") > 0 || regex.skipped.length > 0 ? "light" : "text",
        removed,
        sample: cleaner.sample,
        emptyOpenings: placeholders,
        emptyEntries: lore.empty,
        disabledEntries: lore.disabled,
        regexEntries: lore.regex.slice(0, LIST_MAX),
        regexSkipped: regex.skipped.slice(0, LIST_MAX),
        unknownMacros: [...cleaner.unknownMacros],
        unknownFields: spec === "world-book" ? [] : Object.keys(data).filter((key) => !KNOWN_FIELDS.has(key)).map((key) => plainName(key)).slice(0, LIST_MAX),
        constantChars,
        totalChars: [card.description, card.personality, card.scenario, ...card.openings.map((item) => item.text), ...card.entries.map((item) => item.text)].reduce((sum, item) => sum + item.length, 0),
    };
    if (card.description === "" && card.personality === "" && card.openings.length === 0 && card.entries.length === 0) return failed("not-a-card", "empty");
    return {ok: true, card, report};
}

/** `fileName` 只用来给没写名字的世界书起名，不当路径用。 */
export function readCard(bytes: Uint8Array, fileName = "", limits: CardLimits = CARD_LIMITS): CardResult {
    if (bytes.length > limits.fileBytes) return failed("limit-exceeded", "file");
    let format: "png" | "json" = "json";
    let json: Uint8Array = bytes;
    if (isPng(bytes)) {
        format = "png";
        const chunks = readCardChunks(bytes);
        if (chunks === null) return failed("corrupt", "png");
        const encoded = chunks.ccv3 ?? chunks.chara;
        if (encoded === undefined) return failed("not-a-card", "png-without-card");
        if (encoded.length > (limits.jsonBytes * 4) / 3 + 4) return failed("limit-exceeded", "json");
        const decoded = decodeBase64(encoded);
        if (decoded === null) return failed("corrupt", "base64");
        json = decoded;
    } else if (bytes[0] === 0x50 && bytes[1] === 0x4b) return failed("unsupported-spec", "charx");
    if (json.length > limits.jsonBytes) return failed("limit-exceeded", "json");
    let source: string;
    try {
        source = new TextDecoder("utf-8", {fatal: true}).decode(json);
    } catch {
        return failed(format === "png" ? "corrupt" : "not-a-card", "utf-8");
    }
    if (depthOf(source) > limits.jsonDepth) return failed("limit-exceeded", "depth");
    let root: unknown;
    try {
        root = JSON.parse(source);
    } catch {
        return failed(format === "png" || /^\s*\{/u.test(source) ? "corrupt" : "not-a-card", "json");
    }
    if (!isObject(root)) return failed("not-a-card", "shape");
    if ("prompts" in root && "prompt_order" in root) return failed("not-a-card", "preset");
    const spec = root["spec"];
    let kind: CardSpec;
    let data: Json;
    if (spec === "chara_card_v2" || spec === "chara_card_v3") {
        if (!isObject(root["data"])) return failed("corrupt", "data");
        kind = spec === "chara_card_v3" ? "v3" : "v2";
        data = root["data"];
    } else if (spec === "lorebook_v3" && isObject(root["data"])) {
        kind = "world-book";
        data = root["data"];
    } else if (spec !== undefined) return failed("unsupported-spec", plainName(text(spec)));
    else if ("first_mes" in root || "personality" in root) return failed("unsupported-spec", "v1");
    else if ("entries" in root) {
        kind = "world-book";
        data = root;
    } else return failed("not-a-card", "shape");
    const book = kind === "world-book" ? data : isObject(data["character_book"]) ? data["character_book"] : {};
    if (countList(book["entries"]) > limits.entries) return failed("limit-exceeded", "entries");
    const long = longText(data, limits.textChars);
    if (long !== null) return failed("limit-exceeded", `text:${plainName(long)}`);
    return normalize(data, kind, format, fileName.replace(/\.[a-z0-9]{1,8}$/iu, ""));
}
