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

    it("B4 回归：准确渲染 align/脚注/数学公式/任务列表/callout 首段行内样式，区分 htmlMark 与 ==高亮== 并丢弃 HTML 注释", () => {
        const md = [
            '<align value="center">',
            "居中段落含 ==高亮== 与 **加粗**[^1] 与 $E=mc^2$。",
            "</align>",
            "",
            "> [!tip] 提示标题",
            "> 首行带 **加粗** 和 *斜体*<!-- 不可见注释 -->",
            "",
            "- [x] 已完成任务",
            "- [ ] 未完成任务",
            "",
            "$$",
            "a^2 + b^2 = c^2",
            "$$",
            "",
            "[^1]: 脚注说明内容",
        ].join("\n");

        const res = sanitizeChapterMarkdown(md);
        const allHtml = res.blocks.map((b) => b.renderedHtml).join("\n");
        expect(allHtml).toContain('class="nb-align" data-align="center"');
        expect(allHtml).toContain("<mark>高亮</mark>");
        expect(allHtml).toContain('class="nb-footnote-ref"');
        expect(allHtml).toContain('data-footnote="1"');
        expect(allHtml).toContain('class="nb-math-inline"');
        expect(allHtml).toContain("E=mc^2");
        expect(allHtml).toContain('class="nb-math-block"');
        expect(allHtml).toContain("a^2 + b^2 = c^2");
        expect(allHtml).toContain('class="nb-footnote-def"');
        expect(allHtml).toContain("脚注说明内容");
        expect(allHtml).toContain("<strong>加粗</strong>");
        expect(allHtml).toContain("<em>斜体</em>");
        expect(allHtml).not.toContain("不可见注释");
        expect(allHtml).toContain('<input type="checkbox" disabled checked>');
        expect(allHtml).toContain('<input type="checkbox" disabled>');
    });

    it("B5/M3/M4 回归：拒绝病态强调回溯与深层引用嵌套，且不误删以 --- 分隔线开头的正文", () => {
        // M3: 以 --- 分隔线开头但中间不是 YAML key: value，不应被当作 frontmatter 剥离
        const hrMd = ["---", "这是一句普通正文而不是 YAML", "---", "", "第二段"].join("\n");
        const hrRes = sanitizeChapterMarkdown(hrMd);
        expect(hrRes.blocks.map((b) => b.plainText).join("\n")).toContain("这是一句普通正文而不是 YAML");

        // B5: 病态强调分隔符在进入词法分析前即被快速拒收
        const t0 = performance.now();
        expect(() => sanitizeChapterMarkdown("*a ".repeat(1000))).toThrow(NovelsFailure);
        expect(performance.now() - t0).toBeLessThan(200);

        // M4: 深层引用嵌套超限拒收
        expect(() => sanitizeChapterMarkdown(`${"> ".repeat(20)}深层嵌套`)).toThrow(NovelsFailure);
    });

    it("gpt-6.2-sol #1/#2 回归：剥离中文键/引号键/纯注释 YAML frontmatter，保留双语对照译文并阻断译文中的批注标签", () => {
        // #1: 中文键 YAML frontmatter 不得发布为章标题
        const cnFm = ["---", "标题: 示例元数据", '"作者": "林青"', "---", "", "正文四字"].join("\n");
        const cnRes = sanitizeChapterMarkdown(cnFm);
        expect(cnRes.blocks).toHaveLength(1);
        expect(cnRes.blocks[0]!.renderedHtml).toBe("<p>正文四字</p>");
        expect(cnRes.blocks[0]!.renderedHtml).not.toContain("示例元数据");
        expect(cnRes.wordCount).toBe(4);

        // #1: 仅注释头部也正确剥离
        const commentOnlyFm = ["---", "# 仅注释", "---", "", "正文两字"].join("\n");
        const commentOnlyRes = sanitizeChapterMarkdown(commentOnlyFm);
        expect(commentOnlyRes.blocks).toHaveLength(1);
        expect(commentOnlyRes.blocks[0]!.plainText).toBe("正文两字");

        // #2: 双语对照块保留译文且安全转义
        const biMd = ['<bilingual text="译文示例 &lt;安全&gt;">', "原文示例", "</bilingual>"].join("\n");
        const biRes = sanitizeChapterMarkdown(biMd);
        expect(biRes.blocks).toHaveLength(1);
        expect(biRes.blocks[0]!.renderedHtml).toContain('<p class="nb-bilingual__translation">译文示例 &lt;安全&gt;</p>');
        expect(biRes.blocks[0]!.renderedHtml).toContain("<p>原文示例</p>");
        expect(biRes.blocks[0]!.plainText).toBe("原文示例");

        // #2: 双语译文属性内夹带批注候选标签必须失败关闭
        const badBiMd = ['<bilingual text="含<comment>隐藏</comment>">', "原文", "</bilingual>"].join("\n");
        expect(() => sanitizeChapterMarkdown(badBiMd)).toThrow(NovelsFailure);
    });
});
