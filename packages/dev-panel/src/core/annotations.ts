import {problemText} from "./problem-text.js";
import {controlCharProblem} from "./text-rules.js";

/**
 * 评审画布的结构化标注（t27）：取代旧图钉，用户框选页面元素/局部区域与回复 Agent 标注共用这一套数据。
 * 本模块是纯函数与常量（无 `node:` 依赖），核心库、服务端、命令行、前端宿主与页内桥接脚本直接共用。
 * 格式见 docs/file-formats.md 的“答复的标注”。
 */

export const MAX_ANNOTATIONS_PER_ANSWER = 200;
export const MAX_ANNOTATION_ID_LENGTH = 64;
export const MAX_ANNOTATION_PAGE_LENGTH = 260;
export const MAX_ANNOTATION_SELECTOR_LENGTH = 500;
export const MAX_ANNOTATION_EXCERPT_LENGTH = 200;
export const MAX_ANNOTATION_TAG_LENGTH = 40;
export const MAX_ANNOTATION_MARK_LENGTH = 40;
export const MAX_ANNOTATION_MARK_ID_LENGTH = 260;
export const MAX_ANNOTATION_NOTE_LENGTH = 2000;

export const ANNOTATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/u;

/** 相对锚点元素（图片或容器）的百分比矩形框，取值 0..100（保留两位小数）。 */
export type PercentBox = {
    x: number;
    y: number;
    w: number;
    h: number;
};

/** 标注指向页面里的哪一处。 */
export type AnnotationTarget = {
    /** 所在页面（相对产物目录）：主入口为 null；嵌在板里的原型或全屏子页填相对路径（如 "r2/demo.html"）。 */
    page: string | null;
    /** 目标或锚点元素的 CSS 选择器；纯回退时可为 null。 */
    selector: string | null;
    /** 给人与 Agent 读的定位摘要（元素文字、图片名或 Agent 标注短标签）。 */
    excerpt: string;
    /** 元素标签名（如 "button"、"img"、"section"）；可选。 */
    tag: string | null;
    /** 相对锚点元素的百分比框：点选整块元素时为 null；框选图片/区域某块或回复 Agent 标注时有值。 */
    box: PercentBox | null;
    /** 回复 Agent 标注时的编号（如 "红7"）；普通标注为 null。 */
    mark: string | null;
    /** 回复 Agent 标注时的稳定标识（如 "home.marks.json#8"），供页面联动。 */
    markId: string | null;
};

/** 一条结构化标注（草稿与入库答复同形）。 */
export type AnswerAnnotation = {
    id: string;
    target: AnnotationTarget;
    note: string;
};

const TARGET_KEYS = new Set(["page", "selector", "excerpt", "tag", "box", "mark", "markId"]);
const BOX_KEYS = new Set(["x", "y", "w", "h"]);
const ITEM_KEYS = new Set(["id", "target", "note"]);

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeRelativePage(value: string): boolean {
    if (value === "" || value.length > MAX_ANNOTATION_PAGE_LENGTH) return false;
    if (value.startsWith("/") || value.includes("\\") || value.includes("\0")) return false;
    const segments = value.split("/");
    return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function validateOptionalSingleLine(value: unknown, field: string, max: number): {value: string | null} | {problem: string} {
    if (value === undefined || value === null) return {value: null};
    if (typeof value !== "string") return {problem: `${field} 必须是字符串或 null`};
    const trimmed = value.trim();
    if (trimmed === "") return {value: null};
    if (trimmed.length > max) return {problem: `${field} 超过 ${max} 字`};
    const charProblem = controlCharProblem(trimmed, false);
    if (charProblem) return {problem: `${field}${problemText(charProblem)}`};
    return {value: trimmed};
}

export function parsePercentBox(value: unknown, field = "box"): {box: PercentBox | null} | {problem: string} {
    if (value === undefined || value === null) return {box: null};
    if (!isPlainObject(value)) return {problem: `${field} 必须是对象`};
    for (const key of Object.keys(value)) {
        if (!BOX_KEYS.has(key)) return {problem: `${field} 包含不认识的字段：${key}`};
    }
    const {x, y, w, h} = value;
    if (typeof x !== "number" || typeof y !== "number" || typeof w !== "number" || typeof h !== "number") {
        return {problem: `${field} 的 x、y、w、h 必须都是数字`};
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
        return {problem: `${field} 的坐标必须是有限数字`};
    }
    if (x < 0 || x > 100 || y < 0 || y > 100) return {problem: `${field} 的 x、y 必须在 0 到 100 之间`};
    if (w <= 0 || w > 100 || h <= 0 || h > 100) return {problem: `${field} 的 w、h 必须大于 0 且不超过 100`};
    if (x + w > 100.05 || y + h > 100.05) return {problem: `${field} 超出 100% 范围`};
    const rx = round2(x);
    const ry = round2(y);
    const rw = round2(Math.min(w, Math.max(0.01, 100 - rx)));
    const rh = round2(Math.min(h, Math.max(0.01, 100 - ry)));
    return {box: {x: rx, y: ry, w: rw, h: rh}};
}

export function parseAnnotationTarget(value: unknown, prefix = "target"): {target: AnnotationTarget} | {problem: string} {
    if (!isPlainObject(value)) return {problem: `${prefix} 必须是对象`};
    for (const key of Object.keys(value)) {
        if (!TARGET_KEYS.has(key)) return {problem: `${prefix} 包含不认识的字段：${key}`};
    }
    const page = validateOptionalSingleLine(value.page, `${prefix}.page`, MAX_ANNOTATION_PAGE_LENGTH);
    if ("problem" in page) return page;
    if (page.value !== null && !isSafeRelativePage(page.value)) return {problem: `${prefix}.page 必须是产物目录内的相对路径`};

    const selector = validateOptionalSingleLine(value.selector, `${prefix}.selector`, MAX_ANNOTATION_SELECTOR_LENGTH);
    if ("problem" in selector) return selector;

    if (value.excerpt !== undefined && typeof value.excerpt !== "string") return {problem: `${prefix}.excerpt 必须是字符串`};
    const excerptRaw = typeof value.excerpt === "string" ? value.excerpt.replace(/\s+/gu, " ").trim() : "";
    if (excerptRaw.length > MAX_ANNOTATION_EXCERPT_LENGTH) return {problem: `${prefix}.excerpt 超过 ${MAX_ANNOTATION_EXCERPT_LENGTH} 字`};
    if (excerptRaw !== "") {
        const excerptProblem = controlCharProblem(excerptRaw, false);
        if (excerptProblem) return {problem: `${prefix}.excerpt${problemText(excerptProblem)}`};
    }

    const tag = validateOptionalSingleLine(value.tag, `${prefix}.tag`, MAX_ANNOTATION_TAG_LENGTH);
    if ("problem" in tag) return tag;

    const box = parsePercentBox(value.box, `${prefix}.box`);
    if ("problem" in box) return box;

    const mark = validateOptionalSingleLine(value.mark, `${prefix}.mark`, MAX_ANNOTATION_MARK_LENGTH);
    if ("problem" in mark) return mark;

    const markId = validateOptionalSingleLine(value.markId, `${prefix}.markId`, MAX_ANNOTATION_MARK_ID_LENGTH);
    if ("problem" in markId) return markId;

    if (selector.value === null && box.box === null && mark.value === null && excerptRaw === "") {
        return {problem: `${prefix} 缺少定位信息（selector、box、mark 或 excerpt 至少给一项）`};
    }

    return {
        target: {
            page: page.value,
            selector: selector.value,
            excerpt: excerptRaw,
            tag: tag.value ? tag.value.toLowerCase() : null,
            box: box.box,
            mark: mark.value,
            markId: markId.value,
        },
    };
}

/** 校验并归一化标注列表。`undefined` 视为旧答复，返回空列表。 */
export function parseAnnotations(value: unknown): {annotations: AnswerAnnotation[]} | {problem: string} {
    if (value === undefined) return {annotations: []};
    if (!Array.isArray(value)) return {problem: "annotations 必须是数组"};
    if (value.length > MAX_ANNOTATIONS_PER_ANSWER) return {problem: `一份答复最多带 ${MAX_ANNOTATIONS_PER_ANSWER} 条标注`};
    const annotations: AnswerAnnotation[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < value.length; index += 1) {
        const entry = value[index];
        const prefix = `annotations[${index}]`;
        if (!isPlainObject(entry)) return {problem: `${prefix} 必须是对象`};
        for (const key of Object.keys(entry)) {
            if (!ITEM_KEYS.has(key)) return {problem: `${prefix} 包含不认识的字段：${key}`};
        }
        if (typeof entry.id !== "string" || !ANNOTATION_ID_PATTERN.test(entry.id) || entry.id.length > MAX_ANNOTATION_ID_LENGTH) {
            return {problem: `${prefix}.id 格式不对`};
        }
        if (seen.has(entry.id)) return {problem: `${prefix}.id 重复：${entry.id}`};
        seen.add(entry.id);

        if (typeof entry.note !== "string" || entry.note.trim() === "") return {problem: `${prefix}.note 不能为空`};
        if (entry.note.length > MAX_ANNOTATION_NOTE_LENGTH) return {problem: `${prefix}.note 超过 ${MAX_ANNOTATION_NOTE_LENGTH} 字`};
        const noteProblem = controlCharProblem(entry.note, true);
        if (noteProblem) return {problem: `${prefix}.note${problemText(noteProblem)}`};

        const target = parseAnnotationTarget(entry.target, `${prefix}.target`);
        if ("problem" in target) return target;
        annotations.push({id: entry.id, target: target.target, note: entry.note.trim()});
    }
    return {annotations};
}

/** 写入答复 JSON 时精简为干净对象（省去值为 null 的可选字段，读取时由 `parseAnnotations` 还原）。 */
export function serializeAnnotation(annotation: AnswerAnnotation): Record<string, unknown> {
    const t = annotation.target;
    const target: Record<string, unknown> = {};
    if (t.page !== null) target.page = t.page;
    if (t.selector !== null) target.selector = t.selector;
    if (t.excerpt !== "") target.excerpt = t.excerpt;
    if (t.tag !== null) target.tag = t.tag;
    if (t.box !== null) target.box = t.box;
    if (t.mark !== null) target.mark = t.mark;
    if (t.markId !== null) target.markId = t.markId;
    return {id: annotation.id, target, note: annotation.note};
}

/** 一条标注指向的简短可读位置（用于侧栏列表与 `nbdev answers` 文本输出）。 */
export function formatAnnotationLocation(target: AnnotationTarget): string {
    if (target.mark) return target.mark;
    const pagePrefix = target.page ? `[${target.page}] ` : "";
    const base = target.excerpt !== "" ? target.excerpt : target.tag ?? target.selector ?? "画布区域";
    if (target.box) {
        const b = target.box;
        const coords = `${Math.round(b.x)}%,${Math.round(b.y)}% ${Math.round(b.w)}×${Math.round(b.h)}%`;
        return target.tag === "img" ? `${pagePrefix}图「${base}」（${coords}）` : `${pagePrefix}${base}（区域 ${coords}）`;
    }
    return `${pagePrefix}${base}`;
}

/** `nbdev answers` 普通文本输出里的一条标注行：回复 Agent 标注带编号（如“红7：不改”）。 */
export function formatAnnotationLine(annotation: AnswerAnnotation): string {
    const {target, note} = annotation;
    if (target.mark) {
        const suffix = target.excerpt !== "" && target.excerpt !== target.mark ? `（${target.excerpt}）` : "";
        return `${target.mark}：${note}${suffix}`;
    }
    return `${formatAnnotationLocation(target)}：${note}`;
}
