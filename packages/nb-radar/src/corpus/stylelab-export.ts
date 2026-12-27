/**
 * `nb-stylelab-corpus-v1` 四表分拆 JSONL + `manifest.json` 同源预演与原子幂等导出器
 * （docs/specs/radar/content-comments-and-corpus.md 输出 7、8、失败码 5/6）。
 *
 * 合规与幂等护栏：
 * 1. 默认导出至 `<StateRoot>/radar/exports/<exportId>`；
 * 2. 外部 Agent / MCP 调用禁止传入自定义 `outDir`（`export-path-disallowed-for-external`）；
 * 3. 本机传入自定义 `outDir` 时，先对最近已存在祖先目录执行 `realpathSync` 消除符号链接逃逸，
 *    硬性拒绝任何 `.nbook/` 目录；若落在任何 Git 工作树内，执行真实 `git check-ignore -q` 规则核验，
 *    严禁仅凭目录名包含 `.local` 放行；
 * 4. 所有行与内嵌数组确定性次键排序，同一只读数据库快照重复导出四个 `.jsonl` 文件逐字节 100% 一致。
 */

import {spawnSync} from "node:child_process";
import {createHash, randomUUID} from "node:crypto";
import {existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync} from "node:fs";
import {basename, dirname, join, parse, resolve, sep} from "node:path";

import {
    STYLELAB_CORPUS_SCHEMA_VERSION,
    STYLELAB_PARA_SCOPE,
} from "../contracts";
import type {
    StyleLabBookReviewRow,
    StyleLabChapterRow,
    StyleLabManifest,
    StyleLabParaCommentRow,
    StyleLabPreviewResponse,
    StyleLabSampledComment,
    StyleLabWorkRow,
} from "../contracts";
import {RadarError} from "../errors";
import type {StyleLabCorpusDataset, StyleLabCorpusSource, StyleLabExportFilter} from "../storage-port";
import {REDACTION_RULE_VERSION, SAMPLING_POLICY_VERSION} from "./redaction";

export type {StyleLabCorpusDataset, StyleLabCorpusSource, StyleLabExportFilter};

export interface PreviewStyleLabOptions {
    readonly filter?: StyleLabExportFilter;
    readonly includeSampleRows?: boolean;
}

export interface ExportStyleLabOptions {
    readonly radarDir: string;
    readonly outDir?: string;
    readonly filter?: StyleLabExportFilter;
    readonly exportedAt?: string;
    readonly exportId?: string;
    readonly isExternalCaller?: boolean;
    readonly hideLocalPaths?: boolean;
}

/**
 * 对目标路径最近已存在的祖先执行 `realpathSync` 并拼回尚未创建的尾部子路径，
 * 彻底阻断符号链接跳入作品 `.nbook/` 或未忽略 Git 工作树。
 */
function resolveCanonicalTargetPath(targetPath: string): string {
    const abs = resolve(targetPath);
    const root = parse(abs).root;
    const tailSegments: string[] = [];
    let cursor = abs;

    while (!existsSync(cursor)) {
        if (cursor === root) return abs;
        const parent = dirname(cursor);
        if (parent === cursor) return abs;
        tailSegments.unshift(basename(cursor));
        cursor = parent;
    }

    const realExisting = realpathSync(cursor);
    return tailSegments.length > 0 ? join(realExisting, ...tailSegments) : realExisting;
}

function containsNbookSegment(targetPath: string): boolean {
    const segments = targetPath.split(/[\\/]+/u).filter(Boolean);
    return segments.includes(".nbook");
}

function findEnclosingGitRoot(canonicalPath: string): string | null {
    const root = parse(canonicalPath).root;
    let cursor = canonicalPath;
    while (true) {
        if (existsSync(join(cursor, ".git"))) {
            return cursor;
        }
        if (cursor === root) return null;
        const parent = dirname(cursor);
        if (parent === cursor) return null;
        cursor = parent;
    }
}

/**
 * 校验目标导出目录安全合规（radar.corpus 输出 8、验收 4）：
 * 1. 禁止任何 `.nbook/` 路径（含经符号链接指向 `.nbook/` 的路径）；
 * 2. 若落在 Git 工作树内，必须通过真实 `git check-ignore -q` 核验已被 Git 忽略（未被忽略的 `.local/` 目录照样拒绝）。
 */
export function assertSafeStyleLabExportDir(targetOutDir: string): string {
    const resolved = resolve(targetOutDir);
    const canonical = resolveCanonicalTargetPath(resolved);

    if (containsNbookSegment(resolved) || containsNbookSegment(canonical)) {
        throw new RadarError(
            "unsafe-export-path",
            `refusing to export private corpus into project .nbook directory ("${resolved}")`,
        );
    }

    const gitRoot = findEnclosingGitRoot(canonical);
    if (gitRoot !== null) {
        const probePath = canonical === gitRoot ? join(canonical, `probe-${randomUUID().slice(0, 8)}`) : canonical;
        // 确保传送相对于 gitRoot 的规范相对路径（以 `/` 分隔供 git check-ignore 精确匹配目录忽略规则）
        const relFromGit = probePath.startsWith(`${gitRoot}${sep}`)
            ? probePath.slice(gitRoot.length + 1).split(sep).join("/")
            : probePath;
        const check = spawnSync("git", ["check-ignore", "-q", "--", relFromGit], {
            cwd: gitRoot,
            stdio: "ignore",
        });
        if (check.status !== 0) {
            throw new RadarError(
                "unsafe-export-path",
                `refusing to export private corpus into unignored Git working tree path "${canonical}" inside "${gitRoot}"`,
            );
        }
    }

    return canonical;
}

function sortSampledComments(list: readonly StyleLabSampledComment[]): StyleLabSampledComment[] {
    return [...list].sort(
        (a, b) =>
            a.sample_bucket.localeCompare(b.sample_bucket) ||
            (a.bucket_rank - b.bucket_rank) ||
            a.comment_id_hash.localeCompare(b.comment_id_hash),
    );
}

interface ProjectedCorpusRows {
    readonly dataset: StyleLabCorpusDataset;
    readonly sortedWorks: readonly StyleLabWorkRow[];
    readonly sortedChapters: readonly StyleLabChapterRow[];
    readonly sortedParaComments: readonly StyleLabParaCommentRow[];
    readonly sortedBookReviews: readonly StyleLabBookReviewRow[];
    readonly sliceIds: readonly string[];
}

function projectDeterministicCorpusRows(
    source: StyleLabCorpusSource,
    filter?: StyleLabExportFilter,
): ProjectedCorpusRows {
    const dataset = source.readStyleLabDataset(filter);

    const sortedWorks = [...dataset.works]
        .map((w): StyleLabWorkRow => ({
            ...w,
            former_titles: [...w.former_titles].sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.title.localeCompare(b.title)),
            tags: [...w.tags],
            rank_snapshots: [...w.rank_snapshots].sort(
                (a, b) =>
                    a.snapshot_date.localeCompare(b.snapshot_date) ||
                    a.board_id.localeCompare(b.board_id) ||
                    a.sub_genre_key.localeCompare(b.sub_genre_key) ||
                    a.slice_id.localeCompare(b.slice_id),
            ),
        }))
        .sort((a, b) => a.work_uid.localeCompare(b.work_uid));

    const sortedChapters = [...dataset.chapters]
        .map((ch): StyleLabChapterRow => ({
            ...ch,
            paragraphs: [...ch.paragraphs].sort((a, b) => a.para_index - b.para_index),
            top_chapter_comments: sortSampledComments(ch.top_chapter_comments),
        }))
        .sort(
            (a, b) =>
                a.work_uid.localeCompare(b.work_uid) ||
                (a.chapter_index - b.chapter_index) ||
                a.chapter_id.localeCompare(b.chapter_id),
        );

    const sortedParaComments = [...dataset.paraComments]
        .map((pc): StyleLabParaCommentRow => ({
            ...pc,
            top_comments: sortSampledComments(pc.top_comments),
        }))
        .sort(
            (a, b) =>
                a.work_uid.localeCompare(b.work_uid) ||
                a.chapter_id.localeCompare(b.chapter_id) ||
                (a.para_index - b.para_index),
        );

    const sortedBookReviews = [...dataset.bookReviews].sort(
        (a, b) =>
            a.work_uid.localeCompare(b.work_uid) ||
            a.review_id_hash.localeCompare(b.review_id_hash),
    );

    const sliceIds = [...new Set(dataset.sliceIds)].sort();

    return {
        dataset,
        sortedWorks,
        sortedChapters,
        sortedParaComments,
        sortedBookReviews,
        sliceIds,
    };
}

/**
 * 与 `exportStyleLabCorpus` 共用同一只读投影管线的导出预演（radar.corpus 输出 8、radar.dashboard-ui 输出 5）：
 * 默认只返回计数摘要与边界说明；仅当 `includeSampleRows: true` 时返回脱敏首行元数据样例（不回吐整章 `body_text`）。
 */
export function previewStyleLabCorpus(
    source: StyleLabCorpusSource,
    options?: PreviewStyleLabOptions,
): StyleLabPreviewResponse {
    const projected = projectDeterministicCorpusRows(source, options?.filter);
    const firstChapter = projected.sortedChapters[0];
    const chapterMetaOnly = firstChapter !== undefined
        ? {
              work_uid: firstChapter.work_uid,
              platform: firstChapter.platform,
              platform_work_id: firstChapter.platform_work_id,
              canonical_work_id: firstChapter.canonical_work_id,
              chapter_id: firstChapter.chapter_id,
              chapter_index: firstChapter.chapter_index,
              chapter_title: firstChapter.chapter_title,
              char_count: firstChapter.char_count,
              paragraph_count: firstChapter.paragraphs.length,
              is_author_note_only: firstChapter.is_author_note_only,
              author_note_separation: firstChapter.author_note_separation,
              content_sha256: firstChapter.content_sha256,
              captured_at: firstChapter.captured_at,
          }
        : null;

    return {
        schemaVersion: STYLELAB_CORPUS_SCHEMA_VERSION,
        paraScope: STYLELAB_PARA_SCOPE,
        eligibleWorks: projected.sortedWorks.length,
        eligibleChapters: projected.sortedChapters.length,
        eligibleParagraphRows: projected.sortedParaComments.length,
        eligibleBookReviews: projected.sortedBookReviews.length,
        excludedCounts: projected.dataset.excludedCounts,
        redactionRuleVersion: REDACTION_RULE_VERSION,
        saltGeneration: projected.dataset.saltGeneration,
        rightsScope: "private_local_research",
        ...(options?.includeSampleRows === true
            ? {
                  sampleFirstRows: {
                      work: projected.sortedWorks[0] ?? null,
                      chapterMetaOnly,
                      paraComment: projected.sortedParaComments[0] ?? null,
                      bookReview: projected.sortedBookReviews[0] ?? null,
                  },
              }
            : {}),
    };
}

const BUNDLE_FILES = ["manifest.json", "works.jsonl", "chapters.jsonl", "para_comments.jsonl", "book_reviews.jsonl"] as const;

/** 目标只能是：不存在、空目录，或者只装着本格式语料包的目录。 */
function assertReplaceableExportDir(targetDir: string): void {
    if (!existsSync(targetDir)) return;
    const refuse = (): never => {
        throw new RadarError(
            "unsafe-export-path",
            `refusing to overwrite "${targetDir}": it already exists and is not a corpus bundle`,
        );
    };
    if (!statSync(targetDir).isDirectory()) refuse();
    const names = readdirSync(targetDir);
    if (names.length === 0) return;
    if (names.some((name) => !(BUNDLE_FILES as readonly string[]).includes(name)) || !names.includes("manifest.json")) refuse();
    let schemaVersion: unknown = null;
    try {
        schemaVersion = (JSON.parse(readFileSync(join(targetDir, "manifest.json"), "utf8")) as {schema_version?: unknown}).schema_version;
    } catch {
        refuse();
    }
    if (schemaVersion !== STYLELAB_CORPUS_SCHEMA_VERSION) refuse();
}

function serializeJsonl<T>(rows: readonly T[]): {
    readonly content: Uint8Array;
    readonly sha256: string;
    readonly bytes: number;
    readonly rows: number;
} {
    const text = rows.length === 0 ? "" : `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
    const content = new TextEncoder().encode(text);
    const sha256 = createHash("sha256").update(content).digest("hex");
    return {content, sha256, bytes: content.byteLength, rows: rows.length};
}

export function exportStyleLabCorpus(
    source: StyleLabCorpusSource,
    options: ExportStyleLabOptions,
): StyleLabManifest {
    if (options.isExternalCaller === true && options.outDir !== undefined && options.outDir.trim() !== "") {
        throw new RadarError(
            "export-path-disallowed-for-external",
            "external Agent and MCP callers are not permitted to specify a custom outDir",
        );
    }

    const projected = projectDeterministicCorpusRows(source, options.filter);
    const worksArtifact = serializeJsonl(projected.sortedWorks);
    const chaptersArtifact = serializeJsonl(projected.sortedChapters);
    const paraCommentsArtifact = serializeJsonl(projected.sortedParaComments);
    const bookReviewsArtifact = serializeJsonl(projected.sortedBookReviews);

    const combinedDigest = createHash("sha256")
        .update(`${worksArtifact.sha256}:${chaptersArtifact.sha256}:${paraCommentsArtifact.sha256}:${bookReviewsArtifact.sha256}`, "utf8")
        .digest("hex")
        .slice(0, 12);
    const exportId = options.exportId ?? `corpus-${combinedDigest}`;
    // 自定义目录只当父目录用：语料包总是落在它下面的 `<exportId>/`，不改动目录里已有的东西。
    const targetDir = options.outDir !== undefined && options.outDir.trim() !== ""
        ? assertSafeStyleLabExportDir(join(assertSafeStyleLabExportDir(options.outDir), exportId))
        : resolve(options.radarDir, "exports", exportId);
    assertReplaceableExportDir(targetDir);

    const exportedAt = options.exportedAt ?? new Date().toISOString();
    const filterRecord: StyleLabManifest["filter"] = {
        ...(options.filter?.platforms !== undefined ? {platforms: [...options.filter.platforms].sort()} : {}),
        ...(options.filter?.workUids !== undefined ? {workUids: [...options.filter.workUids].sort()} : {}),
        ...(options.filter?.onlyWithChapters !== undefined ? {onlyWithChapters: options.filter.onlyWithChapters} : {}),
    };

    const manifest: StyleLabManifest = {
        schema_version: STYLELAB_CORPUS_SCHEMA_VERSION,
        para_scope: STYLELAB_PARA_SCOPE,
        export_id: exportId,
        exported_at: exportedAt,
        ...(options.hideLocalPaths === true ? {} : {out_dir: targetDir}),
        filter: filterRecord,
        slice_ids: [...projected.sliceIds],
        sampling_policy_version: SAMPLING_POLICY_VERSION,
        redaction_rule_version: REDACTION_RULE_VERSION,
        salt_generation: projected.dataset.saltGeneration,
        excluded_counts: projected.dataset.excludedCounts,
        visibility_coverage: projected.dataset.visibilityCoverage,
        rights_scope: "private_local_research",
        allow_open_release: false,
        redaction_applied: true,
        row_counts: {
            works: worksArtifact.rows,
            chapters: chaptersArtifact.rows,
            para_comments: paraCommentsArtifact.rows,
            book_reviews: bookReviewsArtifact.rows,
        },
        files: {
            "works.jsonl": {rows: worksArtifact.rows, sha256: worksArtifact.sha256, bytes: worksArtifact.bytes},
            "chapters.jsonl": {rows: chaptersArtifact.rows, sha256: chaptersArtifact.sha256, bytes: chaptersArtifact.bytes},
            "para_comments.jsonl": {rows: paraCommentsArtifact.rows, sha256: paraCommentsArtifact.sha256, bytes: paraCommentsArtifact.bytes},
            "book_reviews.jsonl": {rows: bookReviewsArtifact.rows, sha256: bookReviewsArtifact.sha256, bytes: bookReviewsArtifact.bytes},
        },
    };

    const parentDir = dirname(targetDir);
    mkdirSync(parentDir, {recursive: true});
    const stagingDir = join(parentDir, `.tmp-stylelab-${randomUUID().slice(0, 12)}`);
    const backupDir = join(parentDir, `.bak-stylelab-${randomUUID().slice(0, 12)}`);

    try {
        mkdirSync(stagingDir, {recursive: true});
        writeFileSync(join(stagingDir, "works.jsonl"), worksArtifact.content);
        writeFileSync(join(stagingDir, "chapters.jsonl"), chaptersArtifact.content);
        writeFileSync(join(stagingDir, "para_comments.jsonl"), paraCommentsArtifact.content);
        writeFileSync(join(stagingDir, "book_reviews.jsonl"), bookReviewsArtifact.content);
        writeFileSync(join(stagingDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

        const targetExisted = existsSync(targetDir);
        if (targetExisted) {
            renameSync(targetDir, backupDir);
        }
        try {
            renameSync(stagingDir, targetDir);
        } catch (err) {
            if (targetExisted && existsSync(backupDir) && !existsSync(targetDir)) {
                renameSync(backupDir, targetDir);
            }
            throw err;
        }
        if (targetExisted && existsSync(backupDir)) {
            // 只删本格式的文件；目录里在检查之后冒出别的东西时 rmdir 失败，备份原样留下。
            for (const name of BUNDLE_FILES) rmSync(join(backupDir, name), {force: true});
            if (readdirSync(backupDir).length === 0) rmdirSync(backupDir);
        }
        return manifest;
    } catch (err) {
        rmSync(stagingDir, {recursive: true, force: true});
        throw err;
    }
}
