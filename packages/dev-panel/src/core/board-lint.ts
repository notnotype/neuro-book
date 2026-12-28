import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {imageMeta} from "image-meta";
import type {DefaultTreeAdapterMap} from "parse5";
import type {PercentBox} from "./annotations.js";
import {
    artifactDirPath,
    resolveReference,
    SCRIPT_PATTERN,
    versionPath,
    type ArtifactFileSet,
    type ArtifactRef,
    type ArtifactVersion,
    type VersionQuestion,
} from "./artifacts.js";
import {systemErrorCode, type Warning} from "./errors.js";
import {gitOutput, splitNul} from "./git.js";
import type {MarksDocument} from "./marks.js";
import {findCustomViewerScriptHit, pageViewerFlags} from "./page-viewers.js";
import {hasExplicitOtherOption} from "./questions.js";

/**
 * 发布时的 7 项结构检查（t29 第 3 批）：只输出 `warnings[]`，绝不阻断发布。
 *
 * parse5 仅在异步函数内按需动态导入，`status` 等轻量路径不加载它（`no-parse5-preload.ts`）。
 * 1. `marks_after_last_question`：最后一题之后仍有未收折（不在 `<details>` / `[data-nbdev-archive]` 内）的 `[data-nbdev-marks]`。
 * 2. `question_far_from_visual`：含画面页里题与画面脱节，或单题塞入过多未分组大图（>10）/ 过长正文（>1200 字）；`data-nbdev-text-only` 豁免。
 * 3. `duplicate_marks`：非 `parallel` 标注在同一张图上框重叠（IoU ≥ 0.7）或 `(category, label)` 相同，报 `marks.json` 文件与行号。
 * 4. `custom_image_viewer`：静态标记或内联/外链脚本自写看图层（无 `<dialog>` 且无 `data-nbdev-no-zoom`）。
 * 5. `image_too_small`：多标注图源过小、裁图区域过小、大图硬缩 `< 420px`、`[data-nbdev-compare]` 同行 ≥ 3 张整屏大图；`data-nbdev-small-ok` 与 `< 80px` 图标豁免。
 * 6. `custom_choice_missing_other`：`data-nbdev-ui="custom"` 里的单/多选题缺“其他，按我说的来”（`other` / `__other__`）。
 * 7. `reused_question_id`：已有答复的活题在新版本里画面或选项变了却沿用旧题号（复现 2026-12-28 `sheet v3` 事故）。
 */

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
type TextNode = DefaultTreeAdapterMap["textNode"];

export type BoardLintItem = {
    file: string;
    line: number | null;
    questionId?: string | null;
    summary: string;
    [key: string]: unknown;
};

export type LoadedMarksFile = {
    rawText: string;
    document: MarksDocument;
};

export type BoardLintInput = {
    mainRoot: string;
    ref: ArtifactRef;
    fileSet: ArtifactFileSet;
    /** 本次发布已解析并校验通过的标注文件（键为相对产物目录的规范路径）。 */
    marksByFile: ReadonlyMap<string, LoadedMarksFile>;
    /** 上一版发布记录（首次发布为 null）。 */
    previous: ArtifactVersion | null;
    /** 最近一次 `action === "publish"` 的历史版本（用于对比上一版提交的页面与图片）；缺省回退 `previous`。 */
    previousPublish?: ArtifactVersion | null;
    /** 上一版里已有有效答复的题号集合。 */
    answeredIds: ReadonlySet<string>;
    /** 本次生成的题表（用于确认题是否已撤回/被取代）。 */
    questions: readonly VersionQuestion[];
    /** 测试或离线审查可直接跳过 git 历史读取（缺省 false）。 */
    skipGitHistory?: boolean;
};

const VISUAL_TAGS = new Set(["img", "figure", "iframe", "video", "canvas"]);
const SKIP_TAGS = new Set(["script", "style", "template", "noscript"]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

const MAX_UNGROUPED_IMAGES_PER_QUESTION = 10;
const MAX_PLAIN_TEXT_CHARS_PER_QUESTION = 1200;
const DUPLICATE_BOX_IOU_THRESHOLD = 0.7;

const MARKS_MIN_NATURAL_WIDTH = 600;
const MARKS_NARROW_STRIP_MIN_WIDTH = 420;
const CROP_MIN_SOURCE_WIDTH = 200;
const SHRUNK_WIDE_NATURAL_WIDTH = 900;
const SHRUNK_DISPLAY_WIDTH_LIMIT = 420;
const ICON_WIDTH_FLOOR = 80;
const COMPARE_WIDE_NATURAL_WIDTH = 1200;

function isElement(node: Node | null | undefined): node is Element {
    return node !== null && node !== undefined && "tagName" in node;
}

function attr(element: Element, name: string): string | null {
    return element.attrs.find((entry) => entry.name === name)?.value ?? null;
}

function hasAttr(element: Element, name: string): boolean {
    return element.attrs.some((entry) => entry.name === name);
}

function isVisualElement(element: Element): boolean {
    return VISUAL_TAGS.has(element.tagName) || hasAttr(element, "data-nbdev-embed");
}

function isArchiveElement(element: Element): boolean {
    return element.tagName === "details" || hasAttr(element, "data-nbdev-archive");
}

function isQuestionElement(element: Element): boolean {
    return hasAttr(element, "data-nbdev-question");
}

function containsQuestion(node: Node | null | undefined): boolean {
    if (!node) return false;
    if (isElement(node)) {
        if (SKIP_TAGS.has(node.tagName)) return false;
        if (isQuestionElement(node)) return true;
    }
    return "childNodes" in node && node.childNodes.some(containsQuestion);
}

function countQuestions(node: Node | null | undefined): number {
    if (!node) return 0;
    if (isElement(node)) {
        if (SKIP_TAGS.has(node.tagName)) return 0;
        if (isQuestionElement(node)) return 1;
    }
    if (!("childNodes" in node)) return 0;
    let total = 0;
    for (const child of node.childNodes) total += countQuestions(child);
    return total;
}

function containsVisual(node: Node | null | undefined, skipArchive: boolean): boolean {
    if (!node) return false;
    if (isElement(node)) {
        if (SKIP_TAGS.has(node.tagName)) return false;
        if (skipArchive && isArchiveElement(node)) return false;
        if (isVisualElement(node)) return true;
    }
    return "childNodes" in node && node.childNodes.some((child) => containsVisual(child, skipArchive));
}

function hasDetachedVisualOutsideQuestions(doc: Node): boolean {
    let found = false;
    const walk = (node: Node) => {
        if (found) return;
        if (isElement(node)) {
            if (SKIP_TAGS.has(node.tagName) || isArchiveElement(node) || isQuestionElement(node)) return;
            if (isVisualElement(node)) {
                found = true;
                return;
            }
        }
        if ("childNodes" in node) for (const child of node.childNodes) walk(child);
    };
    walk(doc);
    return found;
}

/** 识别内嵌活 HTML 界面原型（纯 DOM + 多处 SVG 拼成的舞台，如设置页活原型），避免把自带活界面的题误判成缺图。 */
function hasRichInlineStage(questionEl: Element): boolean {
    let nonOptionSvgs = 0;
    const walk = (node: Node, insideOption: boolean) => {
        if (!isElement(node) || SKIP_TAGS.has(node.tagName)) return;
        const optNow = insideOption || hasAttr(node, "data-nbdev-option");
        if (!optNow && node !== questionEl && node.tagName === "svg") {
            nonOptionSvgs += 1;
        }
        for (const child of node.childNodes) walk(child, optNow);
    };
    walk(questionEl, false);
    return nonOptionSvgs >= 3;
}

/** 找题紧邻的前后非题兄弟块（自动穿透单题外包容器，并跨过标题与收起的 `<details>`）。 */
function adjacentVisualSibling(questionEl: Element, ancestors: readonly Node[]): Element | null {
    let node: Element = questionEl;
    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const parent = ancestors[i];
        if (!isElement(parent)) break;
        const siblings = parent.childNodes.filter(isElement);
        const index = siblings.indexOf(node);
        let prevIndex = index - 1;
        while (prevIndex >= 0 && (HEADING_TAGS.has(siblings[prevIndex]!.tagName) || siblings[prevIndex]!.tagName === "details")) prevIndex -= 1;
        const prev = prevIndex >= 0 ? siblings[prevIndex]! : null;
        if (prev && !containsQuestion(prev) && containsVisual(prev, true)) return prev;

        let nextIndex = index + 1;
        while (nextIndex < siblings.length && (HEADING_TAGS.has(siblings[nextIndex]!.tagName) || siblings[nextIndex]!.tagName === "details")) nextIndex += 1;
        const next = nextIndex < siblings.length ? siblings[nextIndex]! : null;
        if (next && !containsQuestion(next) && containsVisual(next, true)) return next;

        if (parent.tagName === "body" || parent.tagName === "main" || parent.tagName === "html") break;
        if (countQuestions(parent) > 1) break;
        node = parent;
    }
    return null;
}

/** 同容器内这道题之前（中间没有隔着另一道题）是否存在被其它文字块隔开的独立画面块。 */
function hasSeparatedPrecedingVisual(questionEl: Element, ancestors: readonly Node[]): boolean {
    let node: Element = questionEl;
    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const parent = ancestors[i];
        if (!isElement(parent)) break;
        const siblings = parent.childNodes.filter(isElement);
        const index = siblings.indexOf(node);
        for (let k = index - 1; k >= 0; k -= 1) {
            const sib = siblings[k]!;
            if (containsQuestion(sib)) return false;
            if (!isArchiveElement(sib) && containsVisual(sib, true)) return true;
        }
        if (parent.tagName === "body" || parent.tagName === "main" || parent.tagName === "html") break;
        if (countQuestions(parent) > 1) break;
        node = parent;
    }
    return false;
}

/** 计算题内叙述正文字符数（跳过结构化脚本/规格表 `<dl>`、`<table>` 与选项卡片），避免把分场脚本评审板误判成文字挤走画面。 */
function proseTextLength(questionEl: Element): number {
    let total = 0;
    const walk = (node: Node) => {
        if (node.nodeName === "#text") {
            const text = (node as TextNode).value.replace(/\s+/gu, " ").trim();
            total += text.length;
            return;
        }
        if (
            !isElement(node)
            || SKIP_TAGS.has(node.tagName)
            || isArchiveElement(node)
            || hasAttr(node, "data-nbdev-skip")
            || (node !== questionEl && (node.tagName === "dl" || node.tagName === "table" || hasAttr(node, "data-nbdev-option")))
        ) return;
        for (const child of node.childNodes) walk(child);
    };
    walk(questionEl);
    return total;
}

function declaredDisplayWidthPx(imgEl: Element): number | null {
    const widthAttr = attr(imgEl, "width");
    if (widthAttr !== null && /^\d+(?:\.\d+)?$/u.test(widthAttr.trim())) {
        return Number(widthAttr.trim());
    }
    const style = attr(imgEl, "style");
    if (style !== null) {
        const match = /(?:^|;)\s*(?:max-)?width\s*:\s*(\d+(?:\.\d+)?)px\b/iu.exec(style);
        if (match) return Number(match[1]);
    }
    return null;
}

function parseCropPercentWidth(cropAttr: string | null): number | null {
    if (!cropAttr) return null;
    const parts = cropAttr.split(",").map((part) => Number(part.trim()));
    if (parts.length !== 4 || parts.some((num) => !Number.isFinite(num))) return null;
    const w = parts[2]!;
    return w > 0 && w <= 100 ? w : null;
}

/** 计算两个百分比矩形的交并比（IoU）。 */
export function percentBoxIou(a: PercentBox, b: PercentBox): number {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    const iw = Math.max(0, x2 - x1);
    const ih = Math.max(0, y2 - y1);
    const inter = iw * ih;
    if (inter <= 0) return 0;
    const union = a.w * a.h + b.w * b.h - inter;
    return union > 0 ? inter / union : 0;
}

/** 找出 `marks.json` 里根字段 `"marks"` 数组中每一项起始 `{` 所在的 1 基行号。 */
export function findMarksArrayItemLines(rawJson: string): number[] {
    const lines: number[] = [];
    let line = 1;
    let i = 0;
    const len = rawJson.length;
    const skipWs = () => {
        while (i < len) {
            const ch = rawJson[i]!;
            if (ch === "\n") line += 1;
            if (ch !== " " && ch !== "\t" && ch !== "\r" && ch !== "\n") break;
            i += 1;
        }
    };
    const readString = (): string => {
        let value = "";
        i += 1; // skip opening quote
        while (i < len) {
            const ch = rawJson[i]!;
            i += 1;
            if (ch === "\n") line += 1;
            if (ch === "\\") {
                if (i < len) {
                    if (rawJson[i] === "\n") line += 1;
                    value += rawJson[i]!;
                    i += 1;
                }
                continue;
            }
            if (ch === '"') break;
            value += ch;
        }
        return value;
    };

    let depth = 0;
    let expectingMarksArray = false;
    let inMarksArray = false;
    let marksDepth = 0;
    while (i < len) {
        skipWs();
        if (i >= len) break;
        const ch = rawJson[i]!;
        if (ch === '"') {
            const str = readString();
            if (!inMarksArray && depth === 1 && str === "marks") {
                skipWs();
                if (rawJson[i] === ":") {
                    i += 1;
                    expectingMarksArray = true;
                }
            }
            continue;
        }
        if (ch === "[") {
            if (expectingMarksArray && !inMarksArray) {
                inMarksArray = true;
                marksDepth = 1;
                expectingMarksArray = false;
            } else if (inMarksArray) {
                marksDepth += 1;
            }
            depth += 1;
            i += 1;
            continue;
        }
        if (ch === "]") {
            if (inMarksArray) {
                marksDepth -= 1;
                if (marksDepth === 0) break;
            }
            depth -= 1;
            i += 1;
            continue;
        }
        if (ch === "{") {
            if (inMarksArray && marksDepth === 1) {
                lines.push(line);
                marksDepth += 1;
            } else if (inMarksArray) {
                marksDepth += 1;
            }
            depth += 1;
            i += 1;
            continue;
        }
        if (ch === "}") {
            if (inMarksArray) marksDepth -= 1;
            depth -= 1;
            i += 1;
            continue;
        }
        expectingMarksArray = false;
        if (ch === "\n") line += 1;
        i += 1;
    }
    return lines;
}

function firstImageSrcIn(node: Element): string | null {
    if (node.tagName === "img") return attr(node, "src");
    for (const child of node.childNodes) {
        if (!isElement(child) || SKIP_TAGS.has(child.tagName)) continue;
        const found = firstImageSrcIn(child);
        if (found !== null) return found;
    }
    return null;
}

function questionDomHasOtherControl(questionEl: Element): boolean {
    let found = false;
    const walk = (node: Node) => {
        if (found) return;
        if (node.nodeName === "#text") {
            if ((node as TextNode).value.includes("按我说的来")) found = true;
            return;
        }
        if (!isElement(node) || SKIP_TAGS.has(node.tagName)) return;
        for (const a of node.attrs) {
            if (a.value.includes("__other__") || a.value.includes("按我说的来")) {
                found = true;
                return;
            }
        }
        for (const child of node.childNodes) walk(child);
    };
    walk(questionEl);
    return found;
}

function questionHasStaticOptionElements(questionEl: Element): boolean {
    let found = false;
    const walk = (node: Node) => {
        if (found || !isElement(node) || SKIP_TAGS.has(node.tagName)) return;
        if (node !== questionEl && hasAttr(node, "data-nbdev-option")) {
            found = true;
            return;
        }
        for (const child of node.childNodes) walk(child);
    };
    walk(questionEl);
    return found;
}

type QuestionVisualRef = {kind: "img" | "embed" | "iframe" | "marks"; key: string; localPath: string | null};

function collectVisualRefsFromSubtree(root: Element, page: string): QuestionVisualRef[] {
    const refs: QuestionVisualRef[] = [];
    const seen = new Set<string>();
    const pushRef = (kind: QuestionVisualRef["kind"], rawTarget: string, extra = "") => {
        const resolved = resolveReference(page, rawTarget);
        const localPath = resolved.kind === "local" ? resolved.path : null;
        const key = `${kind}:${localPath ?? rawTarget}${extra}`;
        if (seen.has(key)) return;
        seen.add(key);
        refs.push({kind, key, localPath});
    };
    const walk = (node: Node) => {
        if (!isElement(node) || SKIP_TAGS.has(node.tagName) || isArchiveElement(node)) return;
        if (node.tagName === "img") {
            const src = attr(node, "src");
            if (src) {
                const crop = attr(node, "data-nbdev-crop");
                pushRef("img", src, crop ? `@${crop.trim()}` : "");
            }
        }
        const embed = attr(node, "data-nbdev-embed");
        if (embed) pushRef("embed", embed);
        if (node.tagName === "iframe") {
            const src = attr(node, "src");
            if (src) pushRef("iframe", src);
        }
        const marks = attr(node, "data-nbdev-marks");
        if (marks) pushRef("marks", marks);
        for (const child of node.childNodes) walk(child);
    };
    walk(root);
    return refs.sort((a, b) => a.key.localeCompare(b.key));
}

function extractQuestionVisualRefsFromDocument(doc: Node, page: string): Map<string, QuestionVisualRef[]> {
    const map = new Map<string, QuestionVisualRef[]>();
    const walk = (node: Node, ancestors: readonly Node[]) => {
        if (!isElement(node)) {
            if ("childNodes" in node) for (const child of node.childNodes) walk(child, [...ancestors, node]);
            return;
        }
        if (SKIP_TAGS.has(node.tagName)) return;
        const qid = attr(node, "data-nbdev-question");
        if (qid !== null) {
            let refs = collectVisualRefsFromSubtree(node, page);
            if (refs.length === 0) {
                const sibling = adjacentVisualSibling(node, ancestors);
                if (sibling) refs = collectVisualRefsFromSubtree(sibling, page);
            }
            map.set(qid, refs);
            return;
        }
        for (const child of node.childNodes) walk(child, [...ancestors, node]);
    };
    walk(doc, []);
    return map;
}

function gitBlobHashOfBytes(bytes: Uint8Array, algo: "sha1" | "sha256"): string {
    return createHash(algo).update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

/** 读取指定 commit 下产物目录中所有文件的 Git blob 哈希（单次 `git ls-tree`）。 */
async function readGitArtifactBlobs(mainRoot: string, commit: string, dir: string): Promise<Map<string, string>> {
    const blobs = new Map<string, string>();
    let raw: string;
    try {
        raw = await gitOutput(mainRoot, ["ls-tree", "-r", "-z", commit, "--", `${dir}/`], {readOnly: true});
    } catch {
        return blobs;
    }
    for (const entry of splitNul(raw)) {
        const tab = entry.indexOf("\t");
        if (tab < 0) continue;
        const meta = entry.slice(0, tab).split(" ");
        const hash = meta[2];
        const repoPath = entry.slice(tab + 1);
        if (hash && repoPath.startsWith(`${dir}/`)) {
            blobs.set(repoPath.slice(dir.length + 1), hash);
        }
    }
    return blobs;
}

async function readGitFileText(mainRoot: string, commit: string, repoPath: string): Promise<string | null> {
    try {
        return await gitOutput(mainRoot, ["show", `${commit}:${repoPath}`], {readOnly: true});
    } catch {
        return null;
    }
}

async function commitForVersionFile(mainRoot: string, path: string): Promise<string | null> {
    try {
        const out = (await gitOutput(mainRoot, ["log", "-1", "--format=%H", "--", path], {readOnly: true})).trim();
        return out === "" ? null : out;
    } catch {
        return null;
    }
}

function summarizeWhere(items: readonly BoardLintItem[]): string {
    const head = items.slice(0, 3).map((item) => (item.line === null ? item.file : `${item.file}:${item.line}`)).join("、");
    return `${head}${items.length > 3 ? " 等" : ""}`;
}

/**
 * 执行全部 7 项发布结构检查，返回警告列表（空数组表示全部通过）。
 * 绝不抛业务错误阻断发布；读取单个本地图片或历史提交失败时安全跳过该条。
 */
export async function lintArtifactBoard(input: BoardLintInput): Promise<Warning[]> {
    const {parse} = await import("parse5");
    const dir = artifactDirPath(input.ref);
    const warnings: Warning[] = [];

    const imageMetaCache = new Map<string, {width: number; height: number} | null>();
    const readImageDims = async (localPath: string): Promise<{width: number; height: number} | null> => {
        if (imageMetaCache.has(localPath)) return imageMetaCache.get(localPath)!;
        let bytes: Buffer;
        try {
            bytes = await readFile(resolve(input.mainRoot, dir, localPath));
        } catch (error) {
            if (systemErrorCode(error) === "ENOENT" || systemErrorCode(error) === "ENOTDIR") {
                imageMetaCache.set(localPath, null);
                return null;
            }
            throw error;
        }
        try {
            const meta = imageMeta(bytes);
            const dims = typeof meta.width === "number" && meta.width > 0 && typeof meta.height === "number" && meta.height > 0
                ? {width: meta.width, height: meta.height}
                : null;
            imageMetaCache.set(localPath, dims);
            return dims;
        } catch {
            imageMetaCache.set(localPath, null);
            return null;
        }
    };

    const scriptTextCache = new Map<string, string | null>();
    const readLocalText = async (localPath: string): Promise<string | null> => {
        if (scriptTextCache.has(localPath)) return scriptTextCache.get(localPath)!;
        try {
            const text = await readFile(resolve(input.mainRoot, dir, localPath), "utf8");
            scriptTextCache.set(localPath, text);
            return text;
        } catch (error) {
            if (systemErrorCode(error) === "ENOENT" || systemErrorCode(error) === "ENOTDIR") {
                scriptTextCache.set(localPath, null);
                return null;
            }
            throw error;
        }
    };

    const questionOutcomeById = new Map(input.questions.map((q) => [q.id, q.outcome]));

    const marksAfterItems: BoardLintItem[] = [];
    const farVisualItems: BoardLintItem[] = [];
    const duplicateMarkItems: BoardLintItem[] = [];
    const customViewerItems: BoardLintItem[] = [];
    const customViewerImagesCompat: Array<{page: string; line: number | null; src: string}> = [];
    const smallImageItems: BoardLintItem[] = [];
    const customOtherItems: BoardLintItem[] = [];
    const reusedQuestionItems: BoardLintItem[] = [];

    const currentRefsByPageAndQuestion = new Map<string, Map<string, QuestionVisualRef[]>>();
    const currentLineByQuestion = new Map<string, {page: string; line: number | null}>();

    // 跨整份产物的非 parallel 标注去重桶（按规范化图片路径分组）
    const seenMarksByImage = new Map<string, Array<{file: string; index: number; line: number | null; category: string; label: string; box: PercentBox}>>();
    const marksLineCache = new Map<string, number[]>();
    const linesOfMarksFile = (file: string, rawText: string): number[] => {
        let cached = marksLineCache.get(file);
        if (!cached) {
            cached = findMarksArrayItemLines(rawText);
            marksLineCache.set(file, cached);
        }
        return cached;
    };

    // 记录每个被引用 .js 文件是否被“无 dialog 且无 data-nbdev-no-zoom”的页面引用，避免重复扫描或误报已豁免子页的脚本。
    const checkedExternalScripts = new Set<string>();

    for (const {page, markup} of input.fileSet.pages) {
        const html = await readLocalText(page);
        if (html === null) continue;
        const doc = parse(html, {sourceCodeLocationInfo: true});
        const viewerFlags = pageViewerFlags(doc);

        // 4a. 静态看图层（沿用 page-viewers.ts 的结果）
        for (const image of markup.customViewerImages) {
            customViewerImagesCompat.push({page, line: image.line, src: image.src});
            customViewerItems.push({file: page, line: image.line, src: image.src, summary: `图片 ${image.src} 使用了页面自写看图层`});
        }

        // 收集当前页面的内联脚本与外链本地脚本
        const inlineScripts: Array<{line: number; text: string}> = [];
        const linkedLocalScripts: string[] = [];
        const collectScripts = (node: Node) => {
            if (isElement(node)) {
                if (node.tagName === "script") {
                    const src = attr(node, "src");
                    if (src === null) {
                        const texts = node.childNodes.filter((c): c is TextNode => c.nodeName === "#text");
                        const startLine = texts[0]?.sourceCodeLocation?.startLine ?? node.sourceCodeLocation?.startLine ?? 1;
                        inlineScripts.push({line: startLine, text: texts.map((t) => t.value).join("")});
                    } else {
                        const resolved = resolveReference(page, src.trim());
                        if (resolved.kind === "local" && SCRIPT_PATTERN.test(resolved.path)) {
                            linkedLocalScripts.push(resolved.path);
                        }
                    }
                    return;
                }
                if (node.tagName === "style" || node.tagName === "template" || node.tagName === "noscript") return;
            }
            if ("childNodes" in node) for (const child of node.childNodes) collectScripts(child);
        };
        collectScripts(doc);

        // 4b. 脚本层自写看图层扫描（页面无 <dialog> 且无 data-nbdev-no-zoom 时）
        if (!viewerFlags.hasDialog && !viewerFlags.hasNoZoom) {
            // 若静态标记尚未在本页捕获，检查内联脚本（避免同一页被静态与脚本重复刷屏）；外链脚本始终独立报出自身文件与行号。
            if (markup.customViewerImages.length === 0) {
                for (const script of inlineScripts) {
                    const hit = findCustomViewerScriptHit(script.text, page, script.line);
                    if (hit) {
                        customViewerItems.push({file: hit.file, line: hit.line, keyword: hit.keyword, summary: `内联脚本疑似自写看图层（${hit.keyword}）`});
                        break;
                    }
                }
            }
            for (const jsPath of linkedLocalScripts) {
                if (checkedExternalScripts.has(jsPath)) continue;
                checkedExternalScripts.add(jsPath);
                const jsText = await readLocalText(jsPath);
                if (jsText === null) continue;
                const hit = findCustomViewerScriptHit(jsText, jsPath, 1);
                if (hit) {
                    customViewerItems.push({file: hit.file, line: hit.line, keyword: hit.keyword, summary: `脚本疑似自写看图层（${hit.keyword}）`});
                }
            }
        }

        // 页面级单次 DOM 遍历：收集题、标注、图片、compare 容器
        let seq = 0;
        const pageHasVisual = containsVisual(doc, true);
        const pageHasDetachedVisual = pageHasVisual && hasDetachedVisualOutsideQuestions(doc);
        const pageScriptsCombined = inlineScripts.map((s) => s.text).join("\n");

        type PageQuestionEntry = {
            id: string;
            type: string;
            line: number | null;
            element: Element;
            ancestors: Node[];
            endSeq: number;
            textOnly: boolean;
            inCustomUi: boolean;
            retired: boolean;
            ownVisual: boolean;
            adjacentVisual: boolean;
            separatedPrecedingVisual: boolean;
            ungroupedImgs: Array<{el: Element; localPath: string | null; declW: number | null}>;
            textChars: number;
        };
        type PageMarksEntry = {
            seq: number;
            line: number | null;
            target: string;
            localMarksPath: string | null;
            imgSrc: string | null;
            localImgPath: string | null;
            archived: boolean;
            smallOk: boolean;
        };
        type PageImgEntry = {
            line: number | null;
            src: string;
            localPath: string | null;
            declW: number | null;
            cropW: number | null;
            archived: boolean;
            smallOk: boolean;
        };
        type PageCompareEntry = {
            line: number | null;
            imgLocalPaths: string[];
            archived: boolean;
            smallOk: boolean;
        };

        const pageQuestions: PageQuestionEntry[] = [];
        const pageMarks: PageMarksEntry[] = [];
        const pageImgs: PageImgEntry[] = [];
        const pageCompares: PageCompareEntry[] = [];

        const collectUngroupedImgs = (qEl: Element): Array<{el: Element; localPath: string | null; declW: number | null}> => {
            const list: Array<{el: Element; localPath: string | null; declW: number | null}> = [];
            const scan = (node: Node, insideOptionCard: boolean) => {
                if (!isElement(node) || SKIP_TAGS.has(node.tagName) || isArchiveElement(node)) return;
                if (node !== qEl && (hasAttr(node, "data-nbdev-option") || hasAttr(node, "data-nbdev-compare"))) return;
                // 自绘选卡常见写法：一张小卡片里并排放图片按钮和 `data-nbdev-option` 选钮；卡片内每张图已对应一个选项，不算未分组堆图。
                const isCardWithSingleOption = node !== qEl && !insideOptionCard
                    && (node.tagName === "div" || node.tagName === "article" || node.tagName === "li")
                    && node.childNodes.some((c) => isElement(c) && (hasAttr(c, "data-nbdev-option") || (c.tagName !== "section" && c.childNodes.some((gc) => isElement(gc) && hasAttr(gc, "data-nbdev-option")))));
                if (isCardWithSingleOption) return;
                if (node.tagName === "img") {
                    const src = attr(node, "src");
                    const resolved = src ? resolveReference(page, src.trim()) : null;
                    list.push({el: node, localPath: resolved?.kind === "local" ? resolved.path : null, declW: declaredDisplayWidthPx(node)});
                }
                for (const child of node.childNodes) scan(child, insideOptionCard || isCardWithSingleOption);
            };
            scan(qEl, false);
            return list;
        };

        const walk = (node: Node, ancestors: Node[], state: {inCustom: boolean; inArchive: boolean; inTextOnly: boolean; inSmallOk: boolean}) => {
            if (!isElement(node)) {
                if ("childNodes" in node) for (const child of node.childNodes) walk(child, [...ancestors, node], state);
                return;
            }
            if (SKIP_TAGS.has(node.tagName)) return;

            const nextState = {
                inCustom: state.inCustom || attr(node, "data-nbdev-ui") === "custom",
                inArchive: state.inArchive || isArchiveElement(node),
                inTextOnly: state.inTextOnly || hasAttr(node, "data-nbdev-text-only"),
                inSmallOk: state.inSmallOk || hasAttr(node, "data-nbdev-small-ok"),
            };

            const marksAttr = attr(node, "data-nbdev-marks");
            if (marksAttr !== null && marksAttr.trim() !== "") {
                const resolvedMarks = resolveReference(page, marksAttr.trim());
                const imgSrc = firstImageSrcIn(node);
                const resolvedImg = imgSrc ? resolveReference(page, imgSrc.trim()) : null;
                pageMarks.push({
                    seq: ++seq,
                    line: node.sourceCodeLocation?.startLine ?? null,
                    target: marksAttr.trim(),
                    localMarksPath: resolvedMarks.kind === "local" ? resolvedMarks.path : null,
                    imgSrc,
                    localImgPath: resolvedImg?.kind === "local" ? resolvedImg.path : null,
                    archived: nextState.inArchive,
                    smallOk: nextState.inSmallOk,
                });
            }

            if (node.tagName === "img") {
                const src = attr(node, "src");
                if (src && !src.trim().startsWith("data:")) {
                    const resolved = resolveReference(page, src.trim());
                    pageImgs.push({
                        line: node.sourceCodeLocation?.startLine ?? null,
                        src: src.trim(),
                        localPath: resolved.kind === "local" ? resolved.path : null,
                        declW: declaredDisplayWidthPx(node),
                        cropW: parseCropPercentWidth(attr(node, "data-nbdev-crop")),
                        archived: nextState.inArchive,
                        smallOk: nextState.inSmallOk,
                    });
                }
            }

            if (hasAttr(node, "data-nbdev-compare")) {
                const imgLocalPaths: string[] = [];
                const collectCompareImgs = (sub: Node) => {
                    if (!isElement(sub) || SKIP_TAGS.has(sub.tagName) || isArchiveElement(sub) || hasAttr(sub, "data-nbdev-small-ok")) return;
                    if (attr(sub, "data-nbdev-marks-view") === "cards") return;
                    if (sub.tagName === "img") {
                        const src = attr(sub, "src");
                        const resolved = src ? resolveReference(page, src.trim()) : null;
                        if (resolved?.kind === "local") imgLocalPaths.push(resolved.path);
                    }
                    for (const child of sub.childNodes) collectCompareImgs(child);
                };
                collectCompareImgs(node);
                pageCompares.push({
                    line: node.sourceCodeLocation?.startLine ?? null,
                    imgLocalPaths,
                    archived: nextState.inArchive,
                    smallOk: nextState.inSmallOk,
                });
            }

            const qid = attr(node, "data-nbdev-question");
            if (qid !== null) {
                seq += 1;
                const qtype = attr(node, "data-nbdev-type") ?? "";
                const qLine = node.sourceCodeLocation?.startLine ?? null;
                currentLineByQuestion.set(qid, {page, line: qLine});
                for (const child of node.childNodes) walk(child, [...ancestors, node], nextState);
                const endSeq = ++seq;
                const ownVisual = containsVisual(node, true) || hasRichInlineStage(node);
                const adjacentVisual = ownVisual || adjacentVisualSibling(node, ancestors) !== null;
                const separatedPrecedingVisual = !adjacentVisual && hasSeparatedPrecedingVisual(node, ancestors);
                pageQuestions.push({
                    id: qid,
                    type: qtype,
                    line: qLine,
                    element: node,
                    ancestors: [...ancestors],
                    endSeq,
                    textOnly: nextState.inTextOnly,
                    inCustomUi: nextState.inCustom,
                    retired: questionOutcomeById.get(qid) !== null && questionOutcomeById.get(qid) !== undefined,
                    ownVisual,
                    adjacentVisual,
                    separatedPrecedingVisual,
                    ungroupedImgs: collectUngroupedImgs(node),
                    textChars: proseTextLength(node),
                });
                return;
            }

            for (const child of node.childNodes) walk(child, [...ancestors, node], nextState);
        };
        walk(doc, [], {inCustom: false, inArchive: false, inTextOnly: false, inSmallOk: false});

        // 为检查 7 提前存好每道题的视觉引用（复用已解析的 DOM，不重复解析）
        currentRefsByPageAndQuestion.set(page, extractQuestionVisualRefsFromDocument(doc, page));

        // 1. 最后一题后面仍有未收折标注
        if (pageQuestions.length > 0) {
            const lastEndSeq = pageQuestions.at(-1)!.endSeq;
            for (const mark of pageMarks) {
                if (!mark.archived && mark.seq > lastEndSeq) {
                    marksAfterItems.push({
                        file: page,
                        line: mark.line,
                        target: mark.target,
                        summary: `最后一题之后仍有未收折的标注 ${mark.target}（只作记录请收进 <details data-nbdev-archive>）`,
                    });
                }
            }
        }

        // 2. 题目离它问的画面太远
        if (pageHasVisual) {
            const questionsWithOwnVisual = pageQuestions.filter((q) => !q.retired && q.ownVisual).length;
            const visualMissingAt = (idx: number): boolean => {
                const entry = pageQuestions[idx];
                if (!entry || entry.retired || entry.textOnly || entry.type === "text" || entry.adjacentVisual) return false;
                return true;
            };
            for (let i = 0; i < pageQuestions.length; i += 1) {
                const q = pageQuestions[i]!;
                if (q.retired || q.textOnly) continue;
                let flaggedThisQuestion = false;
                if (pageHasDetachedVisual && visualMissingAt(i)) {
                    const wholeBoardSplit = questionsWithOwnVisual === 0;
                    if (wholeBoardSplit || q.separatedPrecedingVisual) {
                        farVisualItems.push({
                            file: page,
                            line: q.line,
                            questionId: q.id,
                            reason: "detached_visual",
                            summary: `题 ${q.id} 附近没有它问的图或原型（纯文字题可加 data-nbdev-text-only）`,
                        });
                        flaggedThisQuestion = true;
                    }
                }
                if (!flaggedThisQuestion) {
                    let largeUngroupedCount = 0;
                    for (const img of q.ungroupedImgs) {
                        if (img.declW !== null && img.declW < ICON_WIDTH_FLOOR) continue;
                        if (img.localPath !== null) {
                            const dims = await readImageDims(img.localPath);
                            if (dims && dims.width < 160 && dims.height < 160) continue;
                        }
                        largeUngroupedCount += 1;
                    }
                    if (largeUngroupedCount > MAX_UNGROUPED_IMAGES_PER_QUESTION) {
                        farVisualItems.push({
                            file: page,
                            line: q.line,
                            questionId: q.id,
                            reason: "too_many_images",
                            imageCount: largeUngroupedCount,
                            summary: `题 ${q.id} 内塞了 ${largeUngroupedCount} 张未分组大图（超过 ${MAX_UNGROUPED_IMAGES_PER_QUESTION} 张，易与选项脱节）`,
                        });
                    } else if (q.ownVisual && q.textChars > MAX_PLAIN_TEXT_CHARS_PER_QUESTION) {
                        farVisualItems.push({
                            file: page,
                            line: q.line,
                            questionId: q.id,
                            reason: "too_much_text",
                            textChars: q.textChars,
                            summary: `题 ${q.id} 内叙述文字约 ${q.textChars} 字（超过 ${MAX_PLAIN_TEXT_CHARS_PER_QUESTION} 字，易把画面推离选项）`,
                        });
                    }
                }
            }
        }

        // 3. 同一张图的标注重复 & 5a. 多标注图源太小
        for (const markRef of pageMarks) {
            if (!markRef.localMarksPath) continue;
            const loaded = input.marksByFile.get(markRef.localMarksPath);
            if (!loaded) continue;
            const {document: marksDoc, rawText} = loaded;

            // 5a: 挂了 data-nbdev-marks 且标注 ≥ 3 条、图源过小（排除高长 2x 侧栏条如 580x1800）
            if (!markRef.archived && !markRef.smallOk && marksDoc.marks.length >= 3 && markRef.localImgPath) {
                const dims = await readImageDims(markRef.localImgPath);
                if (dims && dims.width < MARKS_MIN_NATURAL_WIDTH && (dims.height <= dims.width * 1.5 || dims.width < MARKS_NARROW_STRIP_MIN_WIDTH)) {
                    smallImageItems.push({
                        file: page,
                        line: markRef.line,
                        src: markRef.localImgPath,
                        naturalWidth: dims.width,
                        naturalHeight: dims.height,
                        marksCount: marksDoc.marks.length,
                        summary: `${markRef.localImgPath} 原始宽仅 ${dims.width}px 却挂了 ${marksDoc.marks.length} 条标注（建议 ≥ ${MARKS_MIN_NATURAL_WIDTH}px，刻意保留可加 data-nbdev-small-ok）`,
                    });
                }
            }

            // 3: 同图重复标注（parallel 对照图明确豁免）
            if (marksDoc.numbering === "parallel") continue;
            const imgKey = markRef.localImgPath ?? markRef.imgSrc?.replace(/[?#].*$/u, "") ?? null;
            if (!imgKey) continue;
            let bucket = seenMarksByImage.get(imgKey);
            if (!bucket) {
                bucket = [];
                seenMarksByImage.set(imgKey, bucket);
            }
            const itemLines = linesOfMarksFile(markRef.localMarksPath, rawText);
            for (let i = 0; i < marksDoc.marks.length; i += 1) {
                const entry = marksDoc.marks[i]!;
                const line = itemLines[i] ?? null;
                for (const prev of bucket) {
                    const sameLabel = prev.category === entry.category && prev.label === entry.label;
                    const iou = percentBoxIou(prev.box, entry.box);
                    if (sameLabel || iou >= DUPLICATE_BOX_IOU_THRESHOLD) {
                        const prevLoc = `${prev.file}${prev.line === null ? "" : `:${prev.line}`}`;
                        const why = sameLabel ? `同分类同标签“${entry.label}”` : `框重叠（IoU ${iou.toFixed(2)}）`;
                        duplicateMarkItems.push({
                            file: markRef.localMarksPath,
                            line,
                            image: imgKey,
                            index: i,
                            previousFile: prev.file,
                            previousLine: prev.line,
                            summary: `图 ${imgKey} 上的标注“${entry.label}”与 ${prevLoc} 重复（${why}）`,
                        });
                        break;
                    }
                }
                bucket.push({file: markRef.localMarksPath, index: i, line, category: entry.category, label: entry.label, box: entry.box});
            }
        }

        // 5b & 5c: 裁图源像素过小、大图硬缩、compare 并排 ≥ 3 张整屏大图
        for (const img of pageImgs) {
            if (img.archived || img.smallOk || !img.localPath) continue;
            const dims = await readImageDims(img.localPath);
            if (!dims) continue;
            if (img.cropW !== null) {
                const croppedPx = Math.round((dims.width * img.cropW) / 100);
                if (croppedPx < CROP_MIN_SOURCE_WIDTH) {
                    smallImageItems.push({
                        file: page,
                        line: img.line,
                        src: img.localPath,
                        naturalWidth: dims.width,
                        croppedWidth: croppedPx,
                        summary: `${img.localPath} 按 data-nbdev-crop 裁出的有效宽仅 ${croppedPx}px（低于 ${CROP_MIN_SOURCE_WIDTH}px，刻意保留可加 data-nbdev-small-ok）`,
                    });
                    continue;
                }
            }
            if (img.declW !== null && img.declW >= ICON_WIDTH_FLOOR && img.declW < SHRUNK_DISPLAY_WIDTH_LIMIT && dims.width >= SHRUNK_WIDE_NATURAL_WIDTH) {
                smallImageItems.push({
                    file: page,
                    line: img.line,
                    src: img.localPath,
                    naturalWidth: dims.width,
                    displayWidth: img.declW,
                    summary: `${img.localPath} 原始宽 ${dims.width}px 被硬缩到 ${img.declW}px（低于 ${SHRUNK_DISPLAY_WIDTH_LIMIT}px，刻意保留可加 data-nbdev-small-ok）`,
                });
            }
        }
        for (const cmp of pageCompares) {
            if (cmp.archived || cmp.smallOk || cmp.imgLocalPaths.length < 3) continue;
            let wideCount = 0;
            for (const localPath of cmp.imgLocalPaths) {
                const dims = await readImageDims(localPath);
                if (dims && dims.width >= COMPARE_WIDE_NATURAL_WIDTH) wideCount += 1;
            }
            if (wideCount >= 3) {
                smallImageItems.push({
                    file: page,
                    line: cmp.line,
                    wideCount,
                    summary: `data-nbdev-compare 同行并排了 ${wideCount} 张宽 ≥ ${COMPARE_WIDE_NATURAL_WIDTH}px 的整屏图（易缩成小图，刻意保留可加 data-nbdev-small-ok）`,
                });
            }
        }

        // 6. 自绘的选择题没有“其他，按我说的来”
        let externalScriptsCombined: string | null = null;
        const pageHasOtherScript = async (): Promise<boolean> => {
            if (pageScriptsCombined.includes("__other__")) return true;
            if (externalScriptsCombined === null) {
                const parts: string[] = [];
                for (const jsPath of linkedLocalScripts) {
                    const txt = await readLocalText(jsPath);
                    if (txt !== null) parts.push(txt);
                }
                externalScriptsCombined = parts.join("\n");
            }
            return externalScriptsCombined.includes("__other__");
        };
        const markupById = new Map(markup.questions.map((q) => [q.id, q]));
        for (const q of pageQuestions) {
            if (q.retired || !q.inCustomUi) continue;
            if (q.type !== "single" && q.type !== "multi") continue;
            const parsedQ = markupById.get(q.id);
            if (parsedQ && hasExplicitOtherOption(parsedQ.options)) continue;
            if (questionDomHasOtherControl(q.element)) continue;
            // 若该题选项全部由脚本按 data-nbdev-options 动态渲染（DOM 内无静态选项元素），才接受脚本里出现 __other__。
            if (!questionHasStaticOptionElements(q.element) && (await pageHasOtherScript())) continue;
            customOtherItems.push({
                file: page,
                line: q.line,
                questionId: q.id,
                summary: `自绘选择题 ${q.id} 没有提供“其他，按我说的来”（需自行画选项并写入 __other__ 或声明 value="other"）`,
            });
        }
    }

    // 7. 重画后沿用旧题号：上一版已答的活题，新版画面或选项变了却沿用旧题号
    if (input.previous !== null && input.answeredIds.size > 0) {
        const prevQuestionsById = new Map(input.previous.questions.map((q) => [q.id, q]));
        const candidates = input.questions.filter((q) => {
            if (q.origin !== "markup" || q.page === null || q.outcome !== null) return false;
            if (!input.answeredIds.has(q.id)) return false;
            const prevQ = prevQuestionsById.get(q.id);
            return prevQ !== undefined && prevQ.outcome === null;
        });

        if (candidates.length > 0) {
            const refVersion = input.previousPublish ?? input.previous;
            const prevCommit = input.skipGitHistory ? null : await commitForVersionFile(input.mainRoot, versionPath(input.ref, refVersion.version));
            const prevBlobs = prevCommit ? await readGitArtifactBlobs(input.mainRoot, prevCommit, dir) : new Map<string, string>();
            const prevRefsByPage = new Map<string, Map<string, QuestionVisualRef[]>>();
            const diskHashCache = new Map<string, string | null>();

            // 建立当前文件集页面的一跳局部资源索引，以便检查内嵌子页改了样式或脚本。
            const refsBySourceFile = new Map<string, string[]>();
            for (const entry of input.fileSet.references) {
                if (entry.path === null) continue;
                let list = refsBySourceFile.get(entry.page);
                if (!list) {
                    list = [];
                    refsBySourceFile.set(entry.page, list);
                }
                list.push(entry.path);
            }

            const diskBlobHash = async (localPath: string, expectedLen: number): Promise<string | null> => {
                const key = `${expectedLen}:${localPath}`;
                if (diskHashCache.has(key)) return diskHashCache.get(key)!;
                try {
                    const bytes = await readFile(resolve(input.mainRoot, dir, localPath));
                    const algo = expectedLen === 64 ? "sha256" : "sha1";
                    const hash = gitBlobHashOfBytes(bytes, algo);
                    diskHashCache.set(key, hash);
                    return hash;
                } catch {
                    diskHashCache.set(key, null);
                    return null;
                }
            };

            const loadPrevPageRefs = async (page: string): Promise<Map<string, QuestionVisualRef[]> | null> => {
                if (!prevCommit) return null;
                if (prevRefsByPage.has(page)) return prevRefsByPage.get(page)!;
                const prevHtml = await readGitFileText(input.mainRoot, prevCommit, `${dir}/${page}`);
                if (prevHtml === null) return null;
                const prevDoc = parse(prevHtml);
                const extracted = extractQuestionVisualRefsFromDocument(prevDoc, page);
                prevRefsByPage.set(page, extracted);
                return extracted;
            };

            for (const q of candidates) {
                const prevQ = prevQuestionsById.get(q.id)!;
                const loc = currentLineByQuestion.get(q.id) ?? {page: q.page!, line: null};
                const prevOptVals = prevQ.options.map((o) => o.value).join("\0");
                const currOptVals = q.options.map((o) => o.value).join("\0");
                const optValsChanged = prevOptVals !== currOptVals;

                let visualChangedReason: string | null = null;
                const prevPageMap = await loadPrevPageRefs(q.page!);
                if (prevPageMap !== null) {
                    const prevRefs = prevPageMap.get(q.id) ?? [];
                    const currRefs = currentRefsByPageAndQuestion.get(q.page!)?.get(q.id) ?? [];
                    const prevKeys = prevRefs.map((r) => r.key).join("\n");
                    const currKeys = currRefs.map((r) => r.key).join("\n");
                    if (prevKeys !== currKeys) {
                        visualChangedReason = "画面引用已变";
                    } else if (currRefs.length > 0 && prevBlobs.size > 0) {
                        const filesToVerify = new Set<string>();
                        for (const ref of currRefs) {
                            if (!ref.localPath) continue;
                            filesToVerify.add(ref.localPath);
                            if (ref.kind === "embed" || ref.kind === "iframe") {
                                for (const childPath of refsBySourceFile.get(ref.localPath) ?? []) filesToVerify.add(childPath);
                            }
                        }
                        for (const localPath of filesToVerify) {
                            const prevHash = prevBlobs.get(localPath);
                            if (!prevHash) continue;
                            const currHash = await diskBlobHash(localPath, prevHash.length);
                            if (currHash !== null && currHash !== prevHash) {
                                visualChangedReason = `引用的 ${localPath} 内容已变`;
                                break;
                            }
                        }
                    }
                }

                if (optValsChanged || visualChangedReason !== null) {
                    const reasons = [
                        ...(visualChangedReason ? [visualChangedReason] : []),
                        ...(optValsChanged ? ["选项取值已变"] : []),
                    ].join("且");
                    reusedQuestionItems.push({
                        file: loc.page,
                        line: loc.line,
                        questionId: q.id,
                        optionsChanged: optValsChanged,
                        visualChanged: visualChangedReason !== null,
                        summary: `已答的题 ${q.id} 沿用了旧题号，但${reasons}；重画后请换新题号，否则旧答复会接到新画面上`,
                    });
                }
            }
        }
    }

    if (marksAfterItems.length > 0) {
        warnings.push({
            code: "marks_after_last_question",
            message: `最后一题后面还有 ${marksAfterItems.length} 处未收折的标注（${summarizeWhere(marksAfterItems)}）：只作记录请放进 <details data-nbdev-archive>`,
            details: {items: marksAfterItems},
        });
    }
    if (farVisualItems.length > 0) {
        warnings.push({
            code: "question_far_from_visual",
            message: `有 ${farVisualItems.length} 道题可能离它问的画面太远或单题过长（${summarizeWhere(farVisualItems)}）：纯文字题可加 data-nbdev-text-only`,
            details: {items: farVisualItems},
        });
    }
    if (duplicateMarkItems.length > 0) {
        warnings.push({
            code: "duplicate_marks",
            message: `有 ${duplicateMarkItems.length} 处同图标注重复（${summarizeWhere(duplicateMarkItems)}）：对照图请在 marks.json 标 "numbering": "parallel"`,
            details: {items: duplicateMarkItems},
        });
    }
    if (customViewerItems.length > 0) {
        warnings.push({
            code: "custom_image_viewer",
            message: `有 ${customViewerItems.length} 处使用了页面自写看图层（${summarizeWhere(customViewerItems)}）：看图层开着时按返回键会离开评审页，改用普通 <img> 或原生 <dialog>`,
            details: {images: customViewerImagesCompat, items: customViewerItems},
        });
    }
    if (smallImageItems.length > 0) {
        warnings.push({
            code: "image_too_small",
            message: `有 ${smallImageItems.length} 处图源过小或排出来太小（${summarizeWhere(smallImageItems)}）：刻意保留可加 data-nbdev-small-ok`,
            details: {items: smallImageItems},
        });
    }
    if (customOtherItems.length > 0) {
        warnings.push({
            code: "custom_choice_missing_other",
            message: `有 ${customOtherItems.length} 道自绘选择题缺少“其他，按我说的来”（${summarizeWhere(customOtherItems)}）：自绘板不会自动补这一项`,
            details: {items: customOtherItems},
        });
    }
    if (reusedQuestionItems.length > 0) {
        warnings.push({
            code: "reused_question_id",
            message: `有 ${reusedQuestionItems.length} 道已答的题在重画后沿用了旧题号（${summarizeWhere(reusedQuestionItems)}）：旧答复会接到新画面上，重画后建议换题号`,
            details: {items: reusedQuestionItems},
        });
    }

    return warnings;
}
