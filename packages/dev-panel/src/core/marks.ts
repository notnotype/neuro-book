import {parsePercentBox, type PercentBox} from "./annotations.js";
import {problemText} from "./problem-text.js";
import {controlCharProblem} from "./text-rules.js";

/**
 * Agent 标注（`data-nbdev-marks="<file>.json"`，t27 阶段 3）的数据形状、校验与跨图连续编号计算。
 * 纯函数、零 `node:` 依赖，发布校验与浏览器桥接脚本共用同一份规则。
 * 格式见 docs/file-formats.md 的“Agent 标注文件（marks.json）”。
 */

export const MAX_MARKS_CATEGORIES = 24;
export const MAX_MARKS_PER_FILE = 200;
export const MAX_MARK_CATEGORY_NAME_LENGTH = 20;
export const MAX_MARK_TITLE_LENGTH = 80;
export const MAX_MARK_SUMMARY_LENGTH = 200;
export const MAX_MARK_LABEL_LENGTH = 120;
export const MAX_MARK_TEXT_LENGTH = 2000;

export const MARK_CATEGORY_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/u;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/u;

export const MARK_COLOR_PRESETS: Readonly<Record<string, string>> = {
    green: "#0b7a53",
    blue: "#1f56c4",
    red: "#c2203f",
    amber: "#b45309",
    purple: "#7c3aed",
    teal: "#0f766e",
    neutral: "#57534e",
};

export type MarkCategory = {
    id: string;
    name: string;
    color: string;
    title?: string;
    summary?: string;
};

export type AgentMarkItem = {
    category: string;
    box: PercentBox;
    label: string;
    reason?: string;
    suggestion?: string;
};

export type MarksNumberingMode = "continue" | "parallel";

export type MarksDocument = {
    categories: MarkCategory[];
    numbering?: MarksNumberingMode;
    marks: AgentMarkItem[];
};

export type MarkProblem = {
    file: string;
    path: string;
    code: string;
    message: string;
};

export type NumberedAgentMark = {
    /** 跨图稳定唯一键（`<file>#<index>`），用于草稿回复去重与联动。 */
    markId: string;
    /** 展示与回复用的编号（如 `"红7"`、`"绿1"`）。 */
    key: string;
    /** 同分类内从 1 开始的序号。 */
    number: number;
    category: MarkCategory;
    /** 归一化后的十六进制色值。 */
    color: string;
    box: PercentBox;
    label: string;
    reason: string | null;
    suggestion: string | null;
};

export type CategorySummary = {
    id: string;
    name: string;
    color: string;
    title: string | null;
    summary: string | null;
    /** 整页去重后的独立标注条数（`parallel` 对照图不重复计数）。 */
    count: number;
};

const ROOT_KEYS = new Set(["categories", "numbering", "marks"]);
const CATEGORY_KEYS = new Set(["id", "name", "color", "title", "summary"]);
const MARK_KEYS = new Set(["category", "box", "label", "reason", "suggestion"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 把合法的颜色名或十六进制字符串归一化成安全十六进制色值；不合法返回 null。 */
export function resolveMarkColor(color: string): string | null {
    const trimmed = color.trim();
    if (HEX_COLOR_PATTERN.test(trimmed)) return trimmed.toLowerCase();
    const preset = MARK_COLOR_PRESETS[trimmed.toLowerCase()];
    return preset ?? null;
}

function checkText(
    value: unknown,
    opts: {file: string; path: string; label: string; required: boolean; max: number; multiline: boolean},
    problems: MarkProblem[],
): string | undefined {
    if (value === undefined) {
        if (opts.required) problems.push({file: opts.file, path: opts.path, code: "missing_field", message: `${opts.label} 不能为空`});
        return undefined;
    }
    if (typeof value !== "string") {
        problems.push({file: opts.file, path: opts.path, code: "invalid_type", message: `${opts.label} 必须是字符串`});
        return undefined;
    }
    const trimmed = value.trim();
    if (trimmed === "") {
        if (opts.required) problems.push({file: opts.file, path: opts.path, code: "empty_text", message: `${opts.label} 不能为空`});
        return undefined;
    }
    if (trimmed.length > opts.max) {
        problems.push({file: opts.file, path: opts.path, code: "text_too_long", message: `${opts.label} 超过 ${opts.max} 字`});
        return undefined;
    }
    const charProblem = controlCharProblem(trimmed, opts.multiline);
    if (charProblem) {
        problems.push({file: opts.file, path: opts.path, code: "invalid_text", message: `${opts.label}${problemText(charProblem)}`});
        return undefined;
    }
    return trimmed;
}

/**
 * 校验一份 Agent 标注 JSON 文档，尽可能收集全部错误逐条返回（发布时与浏览器渲染共用）。
 */
export function validateMarksDocument(raw: unknown, file: string): {document: MarksDocument; problems: []} | {document: null; problems: MarkProblem[]} {
    const problems: MarkProblem[] = [];
    if (!isPlainObject(raw)) {
        return {document: null, problems: [{file, path: "$", code: "invalid_root", message: "标注文件顶层必须是 JSON 对象"}]};
    }

    for (const key of Object.keys(raw)) {
        if (!ROOT_KEYS.has(key)) {
            problems.push({file, path: key, code: "unknown_field", message: `包含不认识的顶层字段：${key}`});
        }
    }

    let numbering: MarksNumberingMode | undefined;
    if (raw.numbering !== undefined) {
        if (raw.numbering === "continue" || raw.numbering === "parallel") {
            numbering = raw.numbering;
        } else {
            problems.push({file, path: "numbering", code: "invalid_numbering", message: `numbering 只能是 "continue" 或 "parallel"`});
        }
    }

    const categories: MarkCategory[] = [];
    const categoryIds = new Set<string>();
    if (!Array.isArray(raw.categories) || raw.categories.length === 0) {
        problems.push({file, path: "categories", code: "categories_missing", message: "categories 必须是非空数组"});
    } else {
        if (raw.categories.length > MAX_MARKS_CATEGORIES) {
            problems.push({file, path: "categories", code: "too_many_categories", message: `categories 最多定义 ${MAX_MARKS_CATEGORIES} 个分类`});
        }
        for (let i = 0; i < raw.categories.length; i += 1) {
            const entry = raw.categories[i];
            const path = `categories[${i}]`;
            if (!isPlainObject(entry)) {
                problems.push({file, path, code: "invalid_category", message: "分类项必须是对象"});
                continue;
            }
            for (const key of Object.keys(entry)) {
                if (!CATEGORY_KEYS.has(key)) {
                    problems.push({file, path: `${path}.${key}`, code: "unknown_field", message: `分类包含不认识的字段：${key}`});
                }
            }
            let id = "";
            if (typeof entry.id !== "string" || !MARK_CATEGORY_ID_PATTERN.test(entry.id)) {
                problems.push({file, path: `${path}.id`, code: "invalid_category_id", message: "分类 id 需由小写字母或数字开头，只含小写字母、数字、连字符或下划线（≤32 字）"});
            } else if (categoryIds.has(entry.id)) {
                problems.push({file, path: `${path}.id`, code: "duplicate_category", message: `分类 id 重复：${entry.id}`});
            } else {
                id = entry.id;
                categoryIds.add(id);
            }
            const name = checkText(entry.name, {file, path: `${path}.name`, label: "分类名 name", required: true, max: MAX_MARK_CATEGORY_NAME_LENGTH, multiline: false}, problems);
            let color = "";
            if (typeof entry.color !== "string" || resolveMarkColor(entry.color) === null) {
                problems.push({file, path: `${path}.color`, code: "invalid_color", message: `分类颜色必须是十六进制色值（如 #c2203f）或预设色名（${Object.keys(MARK_COLOR_PRESETS).join(" / ")}）`});
            } else {
                color = entry.color.trim();
            }
            const title = checkText(entry.title, {file, path: `${path}.title`, label: "分类标题 title", required: false, max: MAX_MARK_TITLE_LENGTH, multiline: false}, problems);
            const summary = checkText(entry.summary, {file, path: `${path}.summary`, label: "分类说明 summary", required: false, max: MAX_MARK_SUMMARY_LENGTH, multiline: false}, problems);
            if (id && name && color) {
                categories.push({id, name, color, ...(title ? {title} : {}), ...(summary ? {summary} : {})});
            }
        }
    }

    const marks: AgentMarkItem[] = [];
    if (!Array.isArray(raw.marks)) {
        problems.push({file, path: "marks", code: "marks_missing", message: "marks 必须是数组"});
    } else {
        if (raw.marks.length > MAX_MARKS_PER_FILE) {
            problems.push({file, path: "marks", code: "too_many_marks", message: `单份标注文件最多包含 ${MAX_MARKS_PER_FILE} 条标注`});
        }
        for (let i = 0; i < raw.marks.length; i += 1) {
            const entry = raw.marks[i];
            const path = `marks[${i}]`;
            if (!isPlainObject(entry)) {
                problems.push({file, path, code: "invalid_mark", message: "标注项必须是对象"});
                continue;
            }
            for (const key of Object.keys(entry)) {
                if (!MARK_KEYS.has(key)) {
                    problems.push({file, path: `${path}.${key}`, code: "unknown_field", message: `标注包含不认识的字段：${key}`});
                }
            }
            let category = "";
            if (typeof entry.category !== "string" || entry.category.trim() === "") {
                problems.push({file, path: `${path}.category`, code: "missing_category", message: "标注缺少 category"});
            } else if (categoryIds.size > 0 && !categoryIds.has(entry.category)) {
                problems.push({file, path: `${path}.category`, code: "unknown_category", message: `标注引用了未定义的分类：${entry.category}`});
            } else {
                category = entry.category;
            }

            let box: PercentBox | null = null;
            if (entry.box === undefined || entry.box === null) {
                problems.push({file, path: `${path}.box`, code: "missing_box", message: "标注缺少框位置 box"});
            } else {
                const parsedBox = parsePercentBox(entry.box, `${path}.box`);
                if ("problem" in parsedBox) {
                    problems.push({file, path: `${path}.box`, code: "invalid_box", message: parsedBox.problem});
                } else {
                    box = parsedBox.box;
                }
            }

            const label = checkText(entry.label, {file, path: `${path}.label`, label: "短标签 label", required: true, max: MAX_MARK_LABEL_LENGTH, multiline: false}, problems);
            const reason = checkText(entry.reason, {file, path: `${path}.reason`, label: "原因 reason", required: false, max: MAX_MARK_TEXT_LENGTH, multiline: true}, problems);
            const suggestion = checkText(entry.suggestion, {file, path: `${path}.suggestion`, label: "建议 suggestion", required: false, max: MAX_MARK_TEXT_LENGTH, multiline: true}, problems);

            if (category && box && label) {
                marks.push({category, box, label, ...(reason ? {reason} : {}), ...(suggestion ? {suggestion} : {})});
            }
        }
    }

    if (problems.length > 0) return {document: null, problems};
    return {document: {categories, ...(numbering ? {numbering} : {}), marks}, problems: []};
}

/**
 * 整页连续编号：按文档里 `<figure data-nbdev-marks>` 的出现顺序累加各分类序号，换图不断；
 * 若某张图声明 `"numbering": "parallel"`，复用前一张图的起始序号（例如对照两张图同标 绿1..绿6），
 * 全局序号取两者最大值，后续图无缝接续。
 */
export function computeMarksNumbering(
    figures: ReadonlyArray<{file: string; document: MarksDocument}>,
): {figures: Array<{file: string; marks: NumberedAgentMark[]}>; categories: CategorySummary[]} {
    const globalCounters = new Map<string, number>();
    let prevStartCounters = new Map<string, number>();
    const categoryMeta = new Map<string, {id: string; name: string; color: string; title: string | null; summary: string | null; keys: Set<string>}>();

    const outFigures: Array<{file: string; marks: NumberedAgentMark[]}> = [];

    for (const {file, document} of figures) {
        const localCategoryById = new Map<string, MarkCategory>();
        for (const cat of document.categories) {
            localCategoryById.set(cat.id, cat);
            const existing = categoryMeta.get(cat.id);
            if (!existing) {
                categoryMeta.set(cat.id, {
                    id: cat.id,
                    name: cat.name,
                    color: resolveMarkColor(cat.color) ?? cat.color,
                    title: cat.title ?? null,
                    summary: cat.summary ?? null,
                    keys: new Set(),
                });
            } else {
                if (!existing.title && cat.title) existing.title = cat.title;
                if (!existing.summary && cat.summary) existing.summary = cat.summary;
            }
        }

        const isParallel = document.numbering === "parallel" && outFigures.length > 0;
        const localCounters = new Map<string, number>(isParallel ? prevStartCounters : globalCounters);
        if (!isParallel) prevStartCounters = new Map(globalCounters);

        const numbered: NumberedAgentMark[] = [];
        for (let i = 0; i < document.marks.length; i += 1) {
            const item = document.marks[i]!;
            const cat = localCategoryById.get(item.category)!;
            const nextNum = (localCounters.get(cat.id) ?? 0) + 1;
            localCounters.set(cat.id, nextNum);
            const prevGlobal = globalCounters.get(cat.id) ?? 0;
            if (nextNum > prevGlobal) globalCounters.set(cat.id, nextNum);

            const key = `${cat.name}${nextNum}`;
            categoryMeta.get(cat.id)?.keys.add(key);
            numbered.push({
                markId: `${file}#${i}`,
                key,
                number: nextNum,
                category: cat,
                color: resolveMarkColor(cat.color) ?? cat.color,
                box: item.box,
                label: item.label,
                reason: item.reason ?? null,
                suggestion: item.suggestion ?? null,
            });
        }
        outFigures.push({file, marks: numbered});
    }

    const categories: CategorySummary[] = [...categoryMeta.values()].map((entry) => ({
        id: entry.id,
        name: entry.name,
        color: entry.color,
        title: entry.title,
        summary: entry.summary,
        count: entry.keys.size,
    }));

    return {figures: outFigures, categories};
}
