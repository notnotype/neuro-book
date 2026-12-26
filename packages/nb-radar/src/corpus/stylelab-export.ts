/**
 * `nb-stylelab-corpus-v1` 四表分拆 JSONL + `manifest.json` 原子导出器（radar.corpus 输出 7、8、失败码 4）。
 *
 * 合规护栏：
 * 1. 默认导出至 `<StateRoot>/radar/exports/<exportId>`；
 * 2. 若调用方传入自定义 `outDir`，向上遍历祖先目录检查 `.git`：凡落在任何 Git 仓库工作树内（且不在 `.local/` 下）的路径，
 *    立即以 `unsafe-export-path` 拒绝，防止版权语料误入版本库；
 * 3. 先写入同级临时目录 `.tmp-stylelab-*`，计算四表精确行数与 SHA-256 生成 `manifest.json` 后原子切换，失败自动清理。
 */

import {createHash, randomUUID} from "node:crypto";
import {existsSync, mkdirSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {dirname, join, parse, relative, resolve, sep} from "node:path";

import {
    STYLELAB_CORPUS_SCHEMA_VERSION,
} from "../contracts";
import type {
    PlatformId,
    StyleLabBookReviewRow,
    StyleLabChapterRow,
    StyleLabManifest,
    StyleLabParaCommentRow,
    StyleLabWorkRow,
} from "../contracts";
import {RadarError} from "../errors";

export interface StyleLabExportFilter {
    readonly platforms?: readonly PlatformId[];
    readonly workUids?: readonly string[];
    readonly onlyWithChapters?: boolean;
}

export interface StyleLabCorpusDataset {
    readonly works: readonly StyleLabWorkRow[];
    readonly chapters: readonly StyleLabChapterRow[];
    readonly paraComments: readonly StyleLabParaCommentRow[];
    readonly bookReviews: readonly StyleLabBookReviewRow[];
}

export interface StyleLabCorpusSource {
    readStyleLabDataset(filter?: StyleLabExportFilter): StyleLabCorpusDataset;
}

export interface ExportStyleLabOptions {
    readonly radarDir: string;
    readonly outDir?: string;
    readonly filter?: StyleLabExportFilter;
    readonly exportedAt?: string;
}

/**
 * 校验目标导出目录不位于未受 `.local/` 隔离的 Git 工作树内（radar.corpus 输出 8）。
 */
export function assertSafeStyleLabExportDir(targetOutDir: string): string {
    const resolved = resolve(targetOutDir);
    const root = parse(resolved).root;
    let cursor = resolved;

    while (true) {
        if (existsSync(join(cursor, ".git"))) {
            const rel = relative(cursor, resolved);
            const segments = rel.split(sep).filter(Boolean);
            if (segments[0] !== ".local") {
                throw new RadarError(
                    "unsafe-export-path",
                    `refusing to export private corpus into Git working tree "${cursor}" (target: "${resolved}"); export to <StateRoot>/radar/exports/ or outside Git repositories`,
                );
            }
            break;
        }
        if (cursor === root) break;
        const parent = dirname(cursor);
        if (parent === cursor) break;
        cursor = parent;
    }

    return resolved;
}

function serializeJsonl<T>(rows: readonly T[]): {readonly content: Uint8Array; readonly sha256: string; readonly bytes: number; readonly rows: number} {
    const text = rows.length === 0 ? "" : `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
    const content = new TextEncoder().encode(text);
    const sha256 = createHash("sha256").update(content).digest("hex");
    return {content, sha256, bytes: content.byteLength, rows: rows.length};
}

export function exportStyleLabCorpus(
    source: StyleLabCorpusSource,
    options: ExportStyleLabOptions,
): StyleLabManifest {
    const exportId = `corpus-${new Date().toISOString().replace(/[:.]/gu, "-")}-${randomUUID().slice(0, 8)}`;
    const targetDir = options.outDir !== undefined && options.outDir.trim() !== ""
        ? assertSafeStyleLabExportDir(options.outDir)
        : resolve(options.radarDir, "exports", exportId);

    const dataset = source.readStyleLabDataset(options.filter);

    const sortedWorks = [...dataset.works].sort(
        (a, b) => a.platform.localeCompare(b.platform) || a.platform_work_id.localeCompare(b.platform_work_id),
    );
    const sortedChapters = [...dataset.chapters].sort(
        (a, b) =>
            a.platform.localeCompare(b.platform) ||
            a.platform_work_id.localeCompare(b.platform_work_id) ||
            (a.chapter_index - b.chapter_index) ||
            a.chapter_id.localeCompare(b.chapter_id),
    );
    const sortedParaComments = [...dataset.paraComments].sort(
        (a, b) =>
            a.platform.localeCompare(b.platform) ||
            a.platform_work_id.localeCompare(b.platform_work_id) ||
            a.chapter_id.localeCompare(b.chapter_id) ||
            (a.para_index - b.para_index),
    );
    const sortedBookReviews = [...dataset.bookReviews].sort(
        (a, b) =>
            a.platform.localeCompare(b.platform) ||
            a.platform_work_id.localeCompare(b.platform_work_id) ||
            a.review_id_hash.localeCompare(b.review_id_hash),
    );

    const worksArtifact = serializeJsonl(sortedWorks);
    const chaptersArtifact = serializeJsonl(sortedChapters);
    const paraCommentsArtifact = serializeJsonl(sortedParaComments);
    const bookReviewsArtifact = serializeJsonl(sortedBookReviews);

    const exportedAt = options.exportedAt ?? new Date().toISOString();
    const manifest: StyleLabManifest = {
        schema_version: STYLELAB_CORPUS_SCHEMA_VERSION,
        exported_at: exportedAt,
        out_dir: targetDir,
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
            rmSync(backupDir, {recursive: true, force: true});
        }
        return manifest;
    } catch (err) {
        rmSync(stagingDir, {recursive: true, force: true});
        throw err;
    }
}
