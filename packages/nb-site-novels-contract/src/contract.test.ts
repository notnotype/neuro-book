import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {
    CreateParagraphCommentRequest,
    CreateWorkRequest,
    ImportCommitRequest,
    NOVELS_API_PREFIX,
    NOVELS_ERROR_STATUS,
    NOVELS_LIMITS,
    PublishChapterRequest,
    SaveChapterDraftRequest,
    codePointLength,
    sliceCodePoints,
} from "./index";

describe("nb-site-novels-contract schema 与辅助函数", () => {
    it("错误码覆盖 site.novels 与 site.novels-comments 全部公开错误码及 HTTP 状态", () => {
        expect(NOVELS_API_PREFIX).toBe("/api/novels/v1");
        expect(NOVELS_ERROR_STATUS.malformed_comment_tag).toBe(422);
        expect(NOVELS_ERROR_STATUS.revision_outdated).toBe(409);
        expect(NOVELS_ERROR_STATUS.draft_conflict).toBe(409);
        expect(NOVELS_ERROR_STATUS.toc_conflict).toBe(409);
        expect(NOVELS_ERROR_STATUS.storage_low).toBe(507);
        expect(NOVELS_ERROR_STATUS.comments_disabled).toBe(403);
        expect(NOVELS_LIMITS.importMaxDirectPublishChapters).toBe(200);
        expect(NOVELS_LIMITS.chapterContentMax).toBe(100_000);
    });

    it("严格拒绝未声明的多余属性", () => {
        expect(Value.Check(CreateWorkRequest, {title: "长夜", aiDisclosure: "human"})).toBe(true);
        expect(Value.Check(CreateWorkRequest, {title: "长夜", aiDisclosure: "human", extra: 1})).toBe(false);
        expect(Value.Check(CreateWorkRequest, {title: "长夜", aiDisclosure: "human", visibility: "removed"})).toBe(false);

        expect(Value.Check(SaveChapterDraftRequest, {expectedDraftVersion: 1, title: "序", contentMd: "正文"})).toBe(true);
        expect(Value.Check(SaveChapterDraftRequest, {expectedDraftVersion: 0, title: "序", contentMd: "正文"})).toBe(false);

        expect(Value.Check(PublishChapterRequest, {expectedDraftVersion: 2, migrationMode: "reset", idempotencyKey: "k1"})).toBe(true);
        expect(Value.Check(ImportCommitRequest, {expectedTocVersion: 1, initialStatus: "draft"})).toBe(true);
        expect(Value.Check(CreateParagraphCommentRequest, {body: "好句", revisionId: "rev_1"})).toBe(true);
    });

    it("码点计数与截断正确处理非 BMP 字符（如 emoji 与扩展汉字）", () => {
        const text = "a😀𠮷b";
        expect(text.length).toBe(6);
        expect(codePointLength(text)).toBe(4);
        expect(sliceCodePoints(text, 2)).toBe("a😀");
        expect(sliceCodePoints(text, 3)).toBe("a😀𠮷");
    });
});
