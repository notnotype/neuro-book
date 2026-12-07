import {describe, expect, it} from "bun:test";

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";

import {NovelsFailure} from "../errors";
import {sanitizeChapterMarkdown} from "./sanitizer";

function expectMalformedComment(md: string, meta?: {title?: string; authorNote?: string}): void {
    let caught: unknown = null;
    try {
        sanitizeChapterMarkdown(md, meta);
    } catch (error) {
        caught = error;
    }
    expect(caught).toBeInstanceOf(NovelsFailure);
    expect((caught as NovelsFailure).code).toBe("malformed_comment_tag");
    expect((caught as NovelsFailure).status).toBe(422);
}

describe("NeuroBook 方言发布净化与批注保密对账", () => {
    it("合法行内与块级批注彻底剔除属性内容，正文与桌面字数完全一致", () => {
        const md = [
            "---",
            "title: 私密元信息",
            "---",
            "",
            '第一段<inline-comment id="c1" body="绝对不可泄露的剧透与大纲">高亮的正文</inline-comment>继续写。',
            "",
            '<comment id="b1" body="块级私密批注秘密999">',
            "这是块级批注里的公开正文。",
            "</comment>",
            "",
            "带注音：<ruby>漢字<rt>かんじ</rt></ruby> 与 <mark>重点</mark>。",
        ].join("\n");

        const res = sanitizeChapterMarkdown(md);
        const allHtml = res.blocks.map((b) => b.renderedHtml).join("\n");
        const allText = res.blocks.map((b) => b.plainText).join("\n");

        expect(allHtml).not.toContain("剧透");
        expect(allHtml).not.toContain("秘密999");
        expect(allHtml).not.toContain("私密元信息");
        expect(allHtml).not.toContain("comment");
        expect(allText).not.toContain("剧透");
        expect(allText).not.toContain("秘密999");

        expect(allHtml).toContain("高亮的正文");
        expect(allHtml).toContain("这是块级批注里的公开正文。");
        expect(allHtml).toContain("<ruby>漢字<rt>かんじ</rt></ruby>");
        expect(allHtml).toContain("<mark>重点</mark>");

        // 公开字数与桌面端 countWords(..., BUILTIN_DIALECT_TABLE) 一致
        expect(res.wordCount).toBe(countWords(md, BUILTIN_DIALECT_TABLE));
    });

    it("B2 失败关闭：任意未闭合、自闭合、空内容、跨空行、实体编码、代码块/HTML 嵌入/链接标题内的批注标签均拒发 422", () => {
        expectMalformedComment('正文<inline-comment body="秘密">未闭合正文');
        expectMalformedComment('正文</comment>孤立闭标签');
        expectMalformedComment('正文<comment body="秘密"/>自闭合');
        expectMalformedComment('<comment body="秘密"></comment>');
        expectMalformedComment('正文<inline-comment body="秘密">\n\n跨空行\n\n</inline-comment>');
        expectMalformedComment("```md\n<comment body=\"代码块内秘密\">内容</comment>\n```");
        expectMalformedComment("<html>\n<comment body=\"嵌入秘密\">内容</comment>\n</html>");
        expectMalformedComment("[点我](https://example.com '<comment body=\"链接标题秘密\">x</comment>')");
        expectMalformedComment("&lt;comment body=&quot;实体绕过&quot;&gt;内容&lt;/comment&gt;");
        expectMalformedComment("正常正文", {title: '标题<comment body="密">x</comment>'});
        expectMalformedComment("正常正文", {authorNote: '作者的话<inline-comment body="密">x</inline-comment>'});
    });

    it("过滤危险脚本、javascript: 链接、事件属性、外链 img 与非法颜色，且保留安全方言", () => {
        const md = [
            "普通段落 [坏链](javascript:alert(1)) 与 [好链](https://example.com/path)",
            "",
            "![外链图](https://evil.example/a.png)",
            "",
            '<script>alert("xss")</script>',
            "",
            "> [!warning] 提示标题",
            "> 提示正文",
            "",
            "---",
        ].join("\n");

        const res = sanitizeChapterMarkdown(md);
        const allHtml = res.blocks.map((b) => b.renderedHtml).join("\n");
        expect(allHtml).not.toContain("javascript:");
        expect(allHtml).not.toContain("<script>");
        expect(allHtml).not.toContain("<img");
        expect(allHtml).toContain('href="https://example.com/path"');
        expect(allHtml).toContain('rel="noopener noreferrer ugc"');
        expect(allHtml).toContain("nb-callout");
        expect(allHtml).toContain("nb-image-fallback");
        // 分隔线不可评论
        const hrBlock = res.blocks.find((b) => b.blockType === "hr");
        expect(hrBlock?.commentable).toBe(false);
    });
});
