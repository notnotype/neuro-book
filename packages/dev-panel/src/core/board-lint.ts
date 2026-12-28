import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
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
import type {Warning} from "./errors.js";
import {runGit, splitNul, type GitOptions} from "./git.js";
import type {MarksDocument} from "./marks.js";
import {
    hasExplicitOtherOption,
    parseQuestionMarkup,
    type PageLintVisualRef,
    type ParsedMarkup,
    type QuestionOption,
} from "./questions.js";

/**
 * 发布时的 6 项结构检查（t29 第 3 批）：只输出 `warnings[]`，绝不阻断发布。
 *
 * 直接消费 `artifactFileSet` / `parseQuestionMarkup` 单次迭代遍历收齐的 `PageLintData` 与 `scriptLint`，
 * 不再重复读盘或二次解析当前页面；只有“旧题号比对”在存在已答活动题时读取上一发布版 Git 历史（带 `gitTimeoutMs` 上限）。
 *
 * 1. `marks_after_last_question`：最后一题之后仍有未收折（不在 `<details>` / `[data-nbdev-archive]` 内）的 `[data-nbdev-marks]`。
 * 2. `question_far_from_visual`：含画面页里未答活题与画面脱节（跳过已答题、纯文字豁免与紧跟原型/图组下方的短题串）。
 * 3. `duplicate_marks`：非 `parallel` 标注在同一张图上框重叠（IoU ≥ 0.7）或 `(category, label)` 相同，按 `marks[i]` 报出。
 * 4. `custom_image_viewer`：静态标记或内联/外链脚本自写看图层（无 `<dialog>` 且无 `data-nbdev-no-zoom`）。
 * 5. `custom_choice_missing_other`：`data-nbdev-ui="custom"` 里的单/多选题缺少“其他，按我说的来”或“都不合适+输入框”出口。
 * 6. `reused_question_id`：已有答复的活题在新版本里画面、同页 `<template>` 子页或选项变了却沿用旧题号。
 */

export type BoardLintItem = {
    file: string;
    line: number | null;
    path?: string;
    questionId?: string | null;
    summary: string;
    [key: string]: unknown;
};

export type BoardLintInput = {
    mainRoot: string;
    ref: ArtifactRef;
    fileSet: ArtifactFileSet;
    /** 本次发布已解析并校验通过的标注文件（键为相对产物目录的规范路径）。 */
    marksByFile: ReadonlyMap<string, MarksDocument>;
    /** 上一版发布记录（首次发布为 null）。 */
    previous: ArtifactVersion | null;
    /** 最近一次 `action === "publish"` 的历史版本；缺省回退 `previous`。 */
    previousPublish?: ArtifactVersion | null;
    /** 上一版里已有有效答复的题号集合。 */
    answeredIds: ReadonlySet<string>;
    /** 本次生成的题表（用于确认题是否已撤回/被取代）。 */
    questions: readonly VersionQuestion[];
    /** 测试或离线审查可直接跳过 git 历史读取（缺省 false）。 */
    skipGitHistory?: boolean;
    /** 读取 git 历史的限时（毫秒，缺省 5000）；超时记 `board_lint_incomplete` 提醒而不挂起发布。 */
    gitTimeoutMs?: number;
    /** 可选覆盖 git 可执行文件（测试注入超时脚本用）。 */
    gitBinary?: string;
};

const DUPLICATE_BOX_IOU_THRESHOLD = 0.7;
const DEFAULT_GIT_TIMEOUT_MS = 5_000;
const ESCAPE_OPTION_VALUE = /^(?:other|none)$/iu;
const ESCAPE_OPTION_LABEL = /按我说的来|其他|都不合适|都不选|都不行|都不满意|另说|换一种|重画|重做|重来/u;

/** 计算两个百分比矩形的交并比（IoU）。 */
export function percentBoxIou(a: PercentBox, b: PercentBox): number {
    const iw = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const ih = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const inter = iw * ih;
    if (inter <= 0) return 0;
    const union = a.w * a.h + b.w * b.h - inter;
    return union > 0 ? inter / union : 0;
}

function hasEscapeOption(options: readonly QuestionOption[]): boolean {
    return options.some((opt) => ESCAPE_OPTION_VALUE.test(opt.value) || ESCAPE_OPTION_LABEL.test(opt.label));
}

function pushLintWarning(
    warnings: Warning[],
    code: string,
    items: readonly BoardLintItem[],
    messageOf: (where: string) => string,
    extraDetails?: Record<string, unknown>,
): void {
    if (items.length === 0) return;
    const head = items.slice(0, 3).map((item) => (item.line !== null ? `${item.file}:${item.line}` : item.path ? `${item.file} (${item.path})` : item.file)).join("、");
    warnings.push({code, message: messageOf(`${head}${items.length > 3 ? " 等" : ""}`), details: {...extraDetails, items}});
}

type NormalizedVisualRef = {kind: PageLintVisualRef["kind"]; key: string; localPath: string | null};

function normalizeVisualRefs(page: string, refs: readonly PageLintVisualRef[]): NormalizedVisualRef[] {
    const seen = new Set<string>();
    const out: NormalizedVisualRef[] = [];
    for (const ref of refs) {
        if (ref.kind === "lab") {
            const key = `lab:${ref.target}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({kind: "lab", key, localPath: null});
            continue;
        }
        const resolved = resolveReference(page, ref.target);
        const localPath = resolved.kind === "local" ? resolved.path : null;
        const key = `${ref.kind}:${localPath ?? ref.target}${ref.crop ? `@${ref.crop}` : ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({kind: ref.kind, key, localPath});
    }
    return out.sort((a, b) => a.key.localeCompare(b.key));
}

function normalizePageEmbeds(page: string, targets: readonly string[]): string[] {
    const paths = new Set<string>();
    for (const target of targets) {
        const resolved = resolveReference(page, target);
        if (resolved.kind === "local") paths.add(resolved.path);
    }
    return [...paths].sort();
}

function gitBlobHashOfBytes(bytes: Uint8Array, algo: "sha1" | "sha256"): string {
    return createHash(algo).update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

type GitCallOutcome = {ok: true; stdout: string} | {ok: false; timedOut: boolean; reason: string};

async function runLintGit(mainRoot: string, args: readonly string[], opts: GitOptions): Promise<GitCallOutcome> {
    try {
        const res = await runGit(mainRoot, args, opts);
        if (res.timedOut) return {ok: false, timedOut: true, reason: `git ${args[0]} 超时（>${opts.timeoutMs}ms）`};
        if (res.exitCode !== 0) return {ok: false, timedOut: false, reason: res.stderr.trim() || `退出码 ${res.exitCode}`};
        return {ok: true, stdout: res.stdout};
    } catch (error) {
        return {ok: false, timedOut: false, reason: error instanceof Error ? error.message : String(error)};
    }
}

/**
 * 执行全部 6 项发布结构检查，返回警告列表（空数组表示全部通过）。
 * 单步异常或 git 超时只会记 `board_lint_incomplete`，绝不阻断发布。
 */
export async function lintArtifactBoard(input: BoardLintInput): Promise<Warning[]> {
    const dir = artifactDirPath(input.ref);
    const warnings: Warning[] = [];
    const questionOutcomeById = new Map(input.questions.map((q) => [q.id, q.outcome]));

    const marksAfterItems: BoardLintItem[] = [];
    const farVisualItems: BoardLintItem[] = [];
    const duplicateMarkItems: BoardLintItem[] = [];
    const customViewerItems: BoardLintItem[] = [];
    const customViewerImagesCompat: Array<{page: string; line: number | null; src: string}> = [];
    const customOtherItems: BoardLintItem[] = [];
    const reusedQuestionItems: BoardLintItem[] = [];

    const currentPageByPath = new Map<string, ParsedMarkup>();
    const currentLineByQuestion = new Map<string, {page: string; line: number | null}>();
    const seenMarksByImage = new Map<string, Array<{file: string; index: number; category: string; label: string; box: PercentBox}>>();
    const checkedExternalScripts = new Set<string>();

    for (const {page, markup} of input.fileSet.pages) {
        currentPageByPath.set(page, markup);
        const {lint} = markup;
        const linkedLocalScripts = lint.linkedScripts
            .map((src) => resolveReference(page, src))
            .filter((res): res is {kind: "local"; path: string} => res.kind === "local" && SCRIPT_PATTERN.test(res.path))
            .map((res) => res.path);

        // 4. 页面自写看图层（静态标记 + 内联/外链脚本）
        for (const image of markup.customViewerImages) {
            customViewerImagesCompat.push({page, line: image.line, src: image.src});
            customViewerItems.push({file: page, line: image.line, src: image.src, summary: `图片 ${image.src} 使用了页面自写看图层`});
        }
        if (!lint.hasDialog && !lint.hasNoZoom) {
            if (markup.customViewerImages.length === 0 && lint.inlineViewerHit) {
                const hit = lint.inlineViewerHit;
                customViewerItems.push({file: hit.file, line: hit.line, keyword: hit.keyword, summary: `内联脚本疑似自写看图层（${hit.keyword}）`});
            }
            for (const jsPath of linkedLocalScripts) {
                if (checkedExternalScripts.has(jsPath)) continue;
                checkedExternalScripts.add(jsPath);
                const hit = input.fileSet.scriptLint.get(jsPath)?.viewerHit ?? null;
                if (hit) customViewerItems.push({file: hit.file, line: hit.line, keyword: hit.keyword, summary: `脚本疑似自写看图层（${hit.keyword}）`});
            }
        }

        for (const q of lint.questions) currentLineByQuestion.set(q.id, {page, line: q.line});

        // 1. 最后一题后面仍有未收折标注
        if (lint.questions.length > 0) {
            const lastEndSeq = lint.questions.at(-1)!.endSeq;
            for (const mark of lint.marks) {
                if (!mark.archived && mark.seq > lastEndSeq) {
                    marksAfterItems.push({file: page, line: mark.line, target: mark.target, summary: `最后一题之后仍有未收折的标注 ${mark.target}（只作记录请收进 <details data-nbdev-archive>）`});
                }
            }
        }

        // 2. 题目离它问的画面太远（跳过已答题、纯文字豁免、紧跟原型/图组下方的短题串）
        if (lint.hasVisual && lint.hasDetachedVisual) {
            const liveWithOwnVisual = lint.questions.filter((q) => questionOutcomeById.get(q.id) == null && q.ownVisual).length;
            const wholeBoardSplit = liveWithOwnVisual === 0;
            for (const q of lint.questions) {
                if (questionOutcomeById.get(q.id) != null || input.answeredIds.has(q.id) || q.textOnly || q.type === "text" || q.nearVisual) continue;
                if (wholeBoardSplit || q.separatedPrecedingVisual) {
                    farVisualItems.push({file: page, line: q.line, questionId: q.id, reason: "detached_visual", summary: `题 ${q.id} 附近没有它问的图或原型（纯文字题可加 data-nbdev-text-only）`});
                }
            }
        }

        // 3. 同一张图的标注重复（按 marks[i] 路径定位，parallel 对照图明确豁免）
        for (const markRef of lint.marks) {
            const resolvedMarks = resolveReference(page, markRef.target);
            if (resolvedMarks.kind !== "local") continue;
            const marksDoc = input.marksByFile.get(resolvedMarks.path);
            if (!marksDoc || marksDoc.numbering === "parallel") continue;
            const resolvedImg = markRef.imgSrc ? resolveReference(page, markRef.imgSrc.trim()) : null;
            const imgKey = resolvedImg?.kind === "local" ? resolvedImg.path : markRef.imgSrc?.replace(/[?#].*$/u, "") ?? null;
            if (!imgKey) continue;
            let bucket = seenMarksByImage.get(imgKey);
            if (!bucket) seenMarksByImage.set(imgKey, (bucket = []));
            for (let i = 0; i < marksDoc.marks.length; i += 1) {
                const entry = marksDoc.marks[i]!;
                for (const prev of bucket) {
                    const sameLabel = prev.category === entry.category && prev.label === entry.label;
                    const iou = percentBoxIou(prev.box, entry.box);
                    if (sameLabel || iou >= DUPLICATE_BOX_IOU_THRESHOLD) {
                        const why = sameLabel ? `同分类同标签“${entry.label}”` : `框重叠（IoU ${iou.toFixed(2)}）`;
                        duplicateMarkItems.push({
                            file: resolvedMarks.path,
                            line: null,
                            path: `marks[${i}]`,
                            image: imgKey,
                            index: i,
                            previousFile: prev.file,
                            previousPath: `marks[${prev.index}]`,
                            summary: `图 ${imgKey} 上第 ${i + 1} 条标注“${entry.label}”与 ${prev.file} (marks[${prev.index}]) 重复（${why}）`,
                        });
                        break;
                    }
                }
                bucket.push({file: resolvedMarks.path, index: i, category: entry.category, label: entry.label, box: entry.box});
            }
        }

        // 5. 自绘的选择题缺少“其他，按我说的来”（已有“都不合适”等出口 + 同题输入框时不报）
        const pageHasOtherScript = lint.inlineScriptHasOther || linkedLocalScripts.some((jsPath) => input.fileSet.scriptLint.get(jsPath)?.hasOther ?? false);
        const markupById = new Map(markup.questions.map((q) => [q.id, q]));
        for (const q of lint.questions) {
            if (questionOutcomeById.get(q.id) != null || !q.inCustomUi || (q.type !== "single" && q.type !== "multi")) continue;
            const parsedQ = markupById.get(q.id);
            if ((parsedQ && hasExplicitOtherOption(parsedQ.options)) || q.hasDomOther) continue;
            if (parsedQ && q.hasTextInput && hasEscapeOption(parsedQ.options)) continue;
            if (!q.hasStaticOptions && pageHasOtherScript) continue;
            customOtherItems.push({
                file: page,
                line: q.line,
                questionId: q.id,
                summary: `自绘选择题 ${q.id} 没有提供“其他，按我说的来”（需自行画选项并写入 __other__ 或声明 value="other"）`,
            });
        }
    }

    // 6. 重画后沿用旧题号：上一版已答的活题，新版画面、同页 <template> 子页或选项变了却沿用旧题号
    if (input.previous !== null && input.answeredIds.size > 0) {
        const prevQuestionsById = new Map(input.previous.questions.map((q) => [q.id, q]));
        const candidates = input.questions.filter((q) =>
            q.origin === "markup" && q.page !== null && q.outcome === null && input.answeredIds.has(q.id) && prevQuestionsById.get(q.id)?.outcome === null,
        );
        if (candidates.length > 0) {
            const refVersion = input.previousPublish ?? input.previous;
            const gitOpts: GitOptions = {
                readOnly: true,
                timeoutMs: input.gitTimeoutMs ?? DEFAULT_GIT_TIMEOUT_MS,
                ...(input.gitBinary ? {binary: input.gitBinary} : {}),
            };
            let gitIncompleteReason: string | null = null;
            const prevBlobs = new Map<string, string>();
            const prevParsedByPage = new Map<string, ParsedMarkup | null>();

            if (!input.skipGitHistory) {
                const logRes = await runLintGit(input.mainRoot, ["log", "-1", "--format=%H", "--", versionPath(input.ref, refVersion.version)], gitOpts);
                if (!logRes.ok) {
                    if (logRes.timedOut) gitIncompleteReason = logRes.reason;
                } else if (logRes.stdout.trim() !== "") {
                    const prevCommit = logRes.stdout.trim();
                    const candidatePages = [...new Set(candidates.map((q) => q.page!))];
                    // 并发读取上一发布版的文件树哈希与候选页面源码，压缩 git 串行等待。
                    const [treeRes, ...pageResults] = await Promise.all([
                        runLintGit(input.mainRoot, ["ls-tree", "-r", "-z", prevCommit, "--", `${dir}/`], gitOpts),
                        ...candidatePages.map((p) => runLintGit(input.mainRoot, ["show", `${prevCommit}:${dir}/${p}`], gitOpts)),
                    ]);
                    if (!treeRes.ok) {
                        if (treeRes.timedOut) gitIncompleteReason = treeRes.reason;
                    } else {
                        for (const entry of splitNul(treeRes.stdout)) {
                            const tab = entry.indexOf("\t");
                            if (tab < 0) continue;
                            const hash = entry.slice(0, tab).split(" ")[2];
                            const repoPath = entry.slice(tab + 1);
                            if (hash && repoPath.startsWith(`${dir}/`)) prevBlobs.set(repoPath.slice(dir.length + 1), hash);
                        }
                    }
                    for (let i = 0; i < candidatePages.length; i += 1) {
                        const pageRes = pageResults[i]!;
                        if (!pageRes.ok) {
                            if (pageRes.timedOut) gitIncompleteReason ??= pageRes.reason;
                            prevParsedByPage.set(candidatePages[i]!, null);
                        } else {
                            prevParsedByPage.set(candidatePages[i]!, await parseQuestionMarkup(pageRes.stdout, candidatePages[i]!));
                        }
                    }
                }
            }

            const refsBySourceFile = new Map<string, string[]>();
            for (const entry of input.fileSet.references) {
                if (entry.path === null) continue;
                let list = refsBySourceFile.get(entry.page);
                if (!list) refsBySourceFile.set(entry.page, (list = []));
                list.push(entry.path);
            }

            const diskHashCache = new Map<string, Promise<string | null>>();
            const diskHash = (localPath: string, hashLen: number): Promise<string | null> => {
                const key = `${hashLen}:${localPath}`;
                let pending = diskHashCache.get(key);
                if (!pending) {
                    pending = readFile(resolve(input.mainRoot, dir, localPath))
                        .then((bytes) => gitBlobHashOfBytes(bytes, hashLen === 64 ? "sha256" : "sha1"))
                        .catch(() => null);
                    diskHashCache.set(key, pending);
                }
                return pending;
            };

            const firstChangedFile = async (paths: Iterable<string>): Promise<string | null> => {
                if (prevBlobs.size === 0) return null;
                const toCheck = [...paths].filter((p) => prevBlobs.has(p));
                const hashes = await Promise.all(toCheck.map((p) => diskHash(p, prevBlobs.get(p)!.length)));
                for (let i = 0; i < toCheck.length; i += 1) {
                    if (hashes[i] !== null && hashes[i] !== prevBlobs.get(toCheck[i]!)) return toCheck[i]!;
                }
                return null;
            };

            const expandWithChildren = (paths: Iterable<string>): Set<string> => {
                const out = new Set<string>();
                for (const p of paths) {
                    out.add(p);
                    for (const child of refsBySourceFile.get(p) ?? []) out.add(child);
                }
                return out;
            };

            for (const q of candidates) {
                const prevQ = prevQuestionsById.get(q.id)!;
                const loc = currentLineByQuestion.get(q.id) ?? {page: q.page!, line: null};
                const optValsChanged = prevQ.options.map((o) => o.value).join("\0") !== q.options.map((o) => o.value).join("\0");

                let visualChangedReason: string | null = null;
                const prevParsed = prevParsedByPage.get(q.page!) ?? null;
                const currParsed = currentPageByPath.get(q.page!);
                if (prevParsed && currParsed) {
                    const prevRefs = normalizeVisualRefs(q.page!, prevParsed.lint.questions.find((e) => e.id === q.id)?.visualRefs ?? []);
                    const currRefs = normalizeVisualRefs(q.page!, currParsed.lint.questions.find((e) => e.id === q.id)?.visualRefs ?? []);
                    if (prevRefs.length > 0 || currRefs.length > 0) {
                        if (prevRefs.map((r) => r.key).join("\n") !== currRefs.map((r) => r.key).join("\n")) {
                            visualChangedReason = "画面引用已变";
                        } else {
                            const files = new Set<string>();
                            for (const ref of currRefs) {
                                if (!ref.localPath) continue;
                                files.add(ref.localPath);
                                if (ref.kind === "embed" || ref.kind === "iframe") {
                                    for (const child of refsBySourceFile.get(ref.localPath) ?? []) files.add(child);
                                }
                            }
                            const changed = await firstChangedFile(files);
                            if (changed) visualChangedReason = `引用的 ${changed} 内容已变`;
                        }
                    } else if (q.type !== "text") {
                        // 题内与相邻兄弟均无静态视觉元素时（如 <template> + window.nbdev.embed），回退比对同页引用的子页。
                        const prevEmbeds = normalizePageEmbeds(q.page!, prevParsed.lint.pageEmbeds);
                        const currEmbeds = normalizePageEmbeds(q.page!, currParsed.lint.pageEmbeds);
                        if (prevEmbeds.length > 0 || currEmbeds.length > 0) {
                            if (prevEmbeds.join("\n") !== currEmbeds.join("\n")) {
                                visualChangedReason = "同页引用的子页已变";
                            } else {
                                const changed = await firstChangedFile(expandWithChildren(currEmbeds));
                                if (changed) visualChangedReason = `同页引用的子页 ${changed} 内容已变`;
                            }
                        }
                    }
                }

                if (optValsChanged || visualChangedReason !== null) {
                    const reasons = [...(visualChangedReason ? [visualChangedReason] : []), ...(optValsChanged ? ["选项取值已变"] : [])].join("且");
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

            if (gitIncompleteReason !== null) {
                warnings.push({
                    code: "board_lint_incomplete",
                    message: `发布结构检查未跑完（旧题号比对读取历史失败：${gitIncompleteReason}），发布未受影响`,
                    details: {stage: "reused_question_id", reason: gitIncompleteReason},
                });
            }
        }
    }

    pushLintWarning(warnings, "marks_after_last_question", marksAfterItems, (w) => `最后一题后面还有 ${marksAfterItems.length} 处未收折的标注（${w}）：只作记录请放进 <details data-nbdev-archive>`);
    pushLintWarning(warnings, "question_far_from_visual", farVisualItems, (w) => `有 ${farVisualItems.length} 道题可能离它问的画面太远（${w}）：纯文字题可加 data-nbdev-text-only`);
    pushLintWarning(warnings, "duplicate_marks", duplicateMarkItems, (w) => `有 ${duplicateMarkItems.length} 处同图标注重复（${w}）：对照图请在 marks.json 标 "numbering": "parallel"`);
    pushLintWarning(warnings, "custom_image_viewer", customViewerItems, (w) => `有 ${customViewerItems.length} 处使用了页面自写看图层（${w}）：看图层开着时按返回键会离开评审页，改用普通 <img> 或原生 <dialog>`, {images: customViewerImagesCompat});
    pushLintWarning(warnings, "custom_choice_missing_other", customOtherItems, (w) => `有 ${customOtherItems.length} 道自绘选择题缺少“其他，按我说的来”（${w}）：自绘板不会自动补这一项`);
    pushLintWarning(warnings, "reused_question_id", reusedQuestionItems, (w) => `有 ${reusedQuestionItems.length} 道已答的题在重画后沿用了旧题号（${w}）：旧答复会接到新画面上，重画后建议换题号`);

    return warnings;
}
