/**
 * `.nbook/` 窄白名单写作资料读取器（docs/specs/writing/pipeline.md 输出 2）：
 *
 * 安全红线：
 * 1. 仅按固定枚举路径读取 `.nbook/project.json`、`charter.md`、`style-snapshot.md`、`style-overrides/<chapterKey>.md` 与 `notes-ai.json`；
 * 2. 绝不执行目录枚举（`readdir`），物理隔绝 `.nbook/writing/notes-private.json`（全链路零打开、零读入、零字节进入内存或缓存键）；
 * 3. 对每个存在的文件做 `lstat` 常规文件核验与 `realpath(joined) === joined` 精确真实路径等价校验，拒绝一切跨路径或越界符号链接重定向；
 * 4. 对 JSON 文件用字节体积上限前置拦截并显式报告语法损坏，对 Markdown 文件按完整 Unicode 码点安全裁剪；存量旧书缺少目录时平滑回退零配置通用缺省。
 */

import {lstat, readFile, realpath} from "node:fs/promises";
import {join} from "node:path";

import {FlowError} from "nbook/plugins/workflow/shared/contracts";

import {mapBookGenreToContractGenre} from "../shared/contracts";
import type {ContractGenre, StyleSpec, StyleTaboo} from "../shared/contracts";

const MAX_ASSET_BYTES = 256 * 1024;

export interface AiWritingNote {
    readonly id: string;
    readonly scope: "book" | "chapter";
    readonly chapterId?: string;
    readonly content: string;
}

export interface NarrowWritingAssets {
    readonly genre: ContractGenre;
    readonly defaultStyles: readonly string[];
    readonly charterSummary: string;
    readonly styleSpec: StyleSpec;
    readonly aiNotes: readonly AiWritingNote[];
}

function clipCodepointsToUtf8Budget(text: string, maxBytes: number): string {
    const encoder = new TextEncoder();
    let usedBytes = 0;
    let out = "";
    for (const cp of text) {
        const len = encoder.encode(cp).byteLength;
        if (usedBytes + len > maxBytes) break;
        usedBytes += len;
        out += cp;
    }
    return out;
}

async function readAllowlistedText(
    projectRealRoot: string,
    relativeSegments: readonly string[],
    kind: "markdown" | "json",
): Promise<string | null> {
    const joined = join(projectRealRoot, ...relativeSegments);
    let st;
    try {
        st = await lstat(joined);
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") return null;
        throw error;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
        throw new FlowError(
            "project-unavailable",
            `symlink or non-regular file is forbidden for writing asset: ${relativeSegments.join("/")}`,
        );
    }
    // 还要核对父级目录链（如 .nbook 或 .nbook/writing）也不含任何符号链接跳转。
    const targetReal = await realpath(joined);
    if (targetReal !== joined) {
        throw new FlowError(
            "project-unavailable",
            `symlink redirect is forbidden for writing asset: ${relativeSegments.join("/")}`,
        );
    }
    if (st.size > MAX_ASSET_BYTES && kind === "json") {
        throw new FlowError(
            "context-insufficient",
            `writing JSON asset ${relativeSegments.join("/")} exceeds ${String(MAX_ASSET_BYTES)} bytes`,
        );
    }
    const content = await readFile(targetReal, "utf8");
    if (st.size <= MAX_ASSET_BYTES) return content;
    return clipCodepointsToUtf8Budget(content, MAX_ASSET_BYTES);
}

function sanitizeChapterSegment(chapterId: string): string {
    return chapterId.replace(/[^A-Za-z0-9_\-\u4e00-\u9fff]/gu, "_").slice(0, 120) || "default";
}

export async function readNarrowWritingAssets(input: {
    readonly projectRoot: string;
    readonly chapterId: string;
    readonly renderTarget?: "general" | "cadenza_lora";
}): Promise<NarrowWritingAssets> {
    const projectRealRoot = await realpath(input.projectRoot);
    const chapterKey = sanitizeChapterSegment(input.chapterId);

    const [projectJsonRaw, charterRaw, styleRaw, overrideRaw, notesAiRaw] = await Promise.all([
        readAllowlistedText(projectRealRoot, [".nbook", "project.json"], "json"),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "charter.md"], "markdown"),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "style-snapshot.md"], "markdown"),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "style-overrides", `${chapterKey}.md`], "markdown"),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "notes-ai.json"], "json"),
    ]);

    const projectClassification = parseProjectClassification(projectJsonRaw);
    const parsedCharter = parseCharter(charterRaw);
    const parsedStyle = parseStyleSnapshot(styleRaw, overrideRaw, input.renderTarget ?? "general");
    const aiNotes = parseAiNotes(notesAiRaw, input.chapterId);

    const genre = parsedCharter.explicitGenre ?? projectClassification.genre ?? "GENERAL";
    const defaultStyles =
        parsedStyle.detectedStyles.length > 0
            ? parsedStyle.detectedStyles
            : projectClassification.styleTags.length > 0
                ? projectClassification.styleTags
                : ["NATURAL"];

    return {
        genre,
        defaultStyles,
        charterSummary: parsedCharter.summary,
        styleSpec: parsedStyle.spec,
        aiNotes,
    };
}

function parseProjectClassification(raw: string | null): {
    readonly genre: ContractGenre | null;
    readonly styleTags: readonly string[];
} {
    if (raw === null || raw.trim() === "") {
        return {genre: null, styleTags: []};
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {genre: null, styleTags: []};
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {genre: null, styleTags: []};
    }
    const obj = parsed as Record<string, unknown>;
    const classification =
        obj.classification !== null && typeof obj.classification === "object" && !Array.isArray(obj.classification)
            ? (obj.classification as Record<string, unknown>)
            : null;
    const rawGenre =
        typeof classification?.genre === "string" && classification.genre.trim() !== ""
            ? classification.genre.trim()
            : typeof obj.genre === "string" && obj.genre.trim() !== ""
                ? obj.genre.trim()
                : null;
    const rawTags = Array.isArray(classification?.styleTags)
        ? classification.styleTags
        : Array.isArray(obj.styleTags)
            ? obj.styleTags
            : [];
    const styleTags: string[] = [];
    for (const item of rawTags) {
        if (typeof item !== "string") continue;
        const cleaned = item.trim().toUpperCase();
        if (cleaned !== "" && !styleTags.includes(cleaned) && styleTags.length < 2) {
            styleTags.push(cleaned);
        }
    }
    return {
        genre: rawGenre === null ? null : mapBookGenreToContractGenre(rawGenre),
        styleTags,
    };
}

function parseCharter(raw: string | null): {readonly explicitGenre: ContractGenre | null; readonly summary: string} {
    if (raw === null || raw.trim() === "") {
        return {explicitGenre: null, summary: ""};
    }
    const genreMatch = /^(?:genre|题材|主类)\s*[:：]\s*(.+)$/imu.exec(raw);
    const explicitGenre =
        genreMatch?.[1] !== undefined && genreMatch[1].trim() !== ""
            ? mapBookGenreToContractGenre(genreMatch[1])
            : null;
    const summary = raw.trim().slice(0, 2000);
    return {explicitGenre, summary};
}

function parseStyleSnapshot(
    raw: string | null,
    overrideRaw: string | null,
    renderTarget: "general" | "cadenza_lora",
): {readonly spec: StyleSpec; readonly detectedStyles: readonly string[]} {
    const scenePatch = overrideRaw !== null && overrideRaw.trim() !== "" ? overrideRaw.trim().slice(0, 1200) : null;
    if (raw === null || raw.trim() === "") {
        return {
            detectedStyles: [],
            spec: {
                renderTarget,
                stance: "克制第三人称自然叙事，重视动作与感官细节，不代替读者下结论。",
                axes: ["句式长短交错，动作与心理分离", "克制形容词堆砌，优先写具体物象"],
                scenePatch,
                taboos: [
                    {forbid: "空洞情绪总结句（如“心中五味杂陈”“嘴角勾起一抹弧度”）", replaceWith: "用具体停顿、眼神或手部小动作落地"},
                ],
                excerpts: [],
                microSentences: [],
            },
        };
    }

    const lines = raw.split(/\r?\n/u);
    const detectedStyles: string[] = [];
    const styleMatch = /^(?:style|文风标签)\s*[:：]\s*(.+)$/imu.exec(raw);
    if (styleMatch?.[1] !== undefined) {
        for (const tag of styleMatch[1].split(/[,，、/\s]+/u)) {
            const cleaned = tag.trim().toUpperCase();
            if (cleaned !== "" && !detectedStyles.includes(cleaned) && detectedStyles.length < 2) {
                detectedStyles.push(cleaned);
            }
        }
    }

    let section: "stance" | "axes" | "taboos" | "excerpts" | "micro" = "stance";
    const stanceLines: string[] = [];
    const axes: string[] = [];
    const taboos: StyleTaboo[] = [];
    const excerpts: string[] = [];
    const microSentences: string[] = [];

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (line === "") continue;
        if (/^#{1,3}\s*(?:立场|叙事立场|stance)/iu.test(line)) {
            section = "stance";
            continue;
        }
        if (/^#{1,3}\s*(?:维度|手法|白话轴|axes)/iu.test(line)) {
            section = "axes";
            continue;
        }
        if (/^#{1,3}\s*(?:忌讳|红线|taboos)/iu.test(line)) {
            section = "taboos";
            continue;
        }
        if (/^#{1,3}\s*(?:范文|例文|excerpts)/iu.test(line)) {
            section = "excerpts";
            continue;
        }
        if (/^#{1,3}\s*(?:锚句|微锚句|micro)/iu.test(line)) {
            section = "micro";
            continue;
        }

        const bullet = line.replace(/^[-*•\d.)]+\s*/u, "").trim();
        if (bullet === "") continue;

        if (section === "stance") {
            if (!/^(?:style|文风标签)\s*[:：]/iu.test(bullet)) stanceLines.push(bullet);
        } else if (section === "axes" && axes.length < 10) {
            axes.push(bullet);
        } else if (section === "taboos" && taboos.length < 6) {
            const parts = bullet.split(/\s*(?:->|→|改为|替代为)\s*/u);
            taboos.push({
                forbid: parts[0]!.trim(),
                replaceWith: (parts[1] ?? "改写为克制具体的动作或物象描写").trim(),
            });
        } else if (section === "excerpts" && excerpts.length < 3) {
            excerpts.push(bullet.slice(0, 1200));
        } else if (section === "micro" && microSentences.length < 3) {
            microSentences.push(bullet.slice(0, 200));
        }
    }

    return {
        detectedStyles,
        spec: {
            renderTarget,
            stance: stanceLines.join(" ").slice(0, 600) || "自然克制叙事。",
            axes: axes.length > 0 ? axes : ["动作与对话驱动场景推进"],
            scenePatch,
            taboos,
            excerpts,
            microSentences,
        },
    };
}

function parseAiNotes(raw: string | null, chapterId: string): AiWritingNote[] {
    if (raw === null || raw.trim() === "") return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new FlowError("project-unavailable", "malformed JSON in .nbook/writing/notes-ai.json");
    }
    const items = Array.isArray(parsed)
        ? parsed
        : parsed !== null && typeof parsed === "object" && Array.isArray((parsed as {notes?: unknown}).notes)
            ? ((parsed as {notes: unknown[]}).notes)
            : [];
    const result: AiWritingNote[] = [];
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item === null || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        if (record.enabled === false) continue;
        const content = typeof record.content === "string" ? record.content.trim() : typeof record.text === "string" ? record.text.trim() : "";
        if (content === "") continue;
        const targetChapter = typeof record.chapterId === "string" ? record.chapterId : typeof record.chapter === "string" ? record.chapter : undefined;
        if (targetChapter !== undefined && targetChapter !== "" && targetChapter !== chapterId) {
            continue;
        }
        result.push({
            id: typeof record.id === "string" && record.id !== "" ? record.id : `note_${String(i + 1)}`,
            scope: targetChapter !== undefined && targetChapter !== "" ? "chapter" : "book",
            ...(targetChapter === undefined ? {} : {chapterId: targetChapter}),
            content: content.slice(0, 600),
        });
        if (result.length >= 20) break;
    }
    return result;
}
