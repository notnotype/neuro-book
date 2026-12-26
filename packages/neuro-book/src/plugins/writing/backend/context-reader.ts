/**
 * `.nbook/writing/` 窄白名单资料读取器（docs/specs/writing/pipeline.md 输出 2）：
 *
 * 安全红线：
 * 1. 仅按固定枚举路径读取 `charter.md`、`style-snapshot.md`、`style-overrides/<chapterKey>.md` 与 `notes-ai.json`；
 * 2. 绝不执行目录枚举（`readdir`），物理隔绝 `.nbook/writing/notes-private.json`（全链路零打开、零读入、零字节进入内存或缓存键）；
 * 3. 对每个存在的文件做 `realpath` 目录包含核验与目标基名黑名单复核，拒绝越出作品目录或软链指向私密备忘的符号链接；
 * 4. 存量旧书缺少 `.nbook/writing/` 时平滑回退零配置通用缺省，绝不报错或强填玄幻题材。
 */

import {existsSync} from "node:fs";
import {readFile, realpath} from "node:fs/promises";
import {basename, join, relative, sep} from "node:path";

import {FlowError} from "nbook/plugins/workflow/shared/contracts";

import {mapBookGenreToContractGenre} from "../shared/contracts";
import type {ContractGenre, StyleSpec, StyleTaboo} from "../shared/contracts";

const FORBIDDEN_BASENAME_PATTERN = /^notes-private\b/iu;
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

function isContainedInRoot(realRoot: string, candidateReal: string): boolean {
    if (candidateReal === realRoot) return true;
    const rel = relative(realRoot, candidateReal);
    return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep) && !/^[A-Za-z]:/u.test(rel);
}

async function readAllowlistedText(
    projectRealRoot: string,
    relativeSegments: readonly string[],
): Promise<string | null> {
    const joined = join(projectRealRoot, ...relativeSegments);
    if (!existsSync(joined)) return null;
    const targetReal = await realpath(joined);
    if (!isContainedInRoot(projectRealRoot, targetReal)) {
        throw new FlowError("project-unavailable", `writing asset escapes project root: ${relativeSegments.join("/")}`);
    }
    if (FORBIDDEN_BASENAME_PATTERN.test(basename(targetReal))) {
        throw new FlowError("project-unavailable", "symlink redirect to private notes is forbidden");
    }
    const content = await readFile(targetReal, "utf8");
    return content.length <= MAX_ASSET_BYTES ? content : content.slice(0, MAX_ASSET_BYTES);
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

    const [charterRaw, styleRaw, overrideRaw, notesAiRaw] = await Promise.all([
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "charter.md"]),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "style-snapshot.md"]),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "style-overrides", `${chapterKey}.md`]),
        readAllowlistedText(projectRealRoot, [".nbook", "writing", "notes-ai.json"]),
    ]);

    const parsedCharter = parseCharter(charterRaw);
    const parsedStyle = parseStyleSnapshot(styleRaw, overrideRaw, input.renderTarget ?? "general");
    const aiNotes = parseAiNotes(notesAiRaw, input.chapterId);

    return {
        genre: parsedCharter.genre,
        defaultStyles: parsedStyle.detectedStyles.length > 0 ? parsedStyle.detectedStyles : ["NATURAL"],
        charterSummary: parsedCharter.summary,
        styleSpec: parsedStyle.spec,
        aiNotes,
    };
}

function parseCharter(raw: string | null): {readonly genre: ContractGenre; readonly summary: string} {
    if (raw === null || raw.trim() === "") {
        return {genre: "GENERAL", summary: ""};
    }
    const genreMatch = /^(?:genre|题材|主类)\s*[:：]\s*(.+)$/imu.exec(raw);
    const genre = mapBookGenreToContractGenre(genreMatch?.[1] ?? null);
    const summary = raw.trim().slice(0, 2000);
    return {genre, summary};
}

function parseStyleSnapshot(
    raw: string | null,
    overrideRaw: string | null,
    renderTarget: "general" | "cadenza_lora",
): {readonly spec: StyleSpec; readonly detectedStyles: readonly string[]} {
    const scenePatch = overrideRaw !== null && overrideRaw.trim() !== "" ? overrideRaw.trim().slice(0, 1200) : null;
    if (raw === null || raw.trim() === "") {
        return {
            detectedStyles: ["NATURAL"],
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
        return [];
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
