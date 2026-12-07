/**
 * 纯 TS 内置方言词法测试（ADR 0066 决策 4）：
 * - 校验各内置方言 tokenizer 与 `defaultMarkdownLexing()` 的纯 TS 产出（不含 TipTap schema 名）；
 * - 固定无损词法不认领批注或父字段残留批注原文的样例，明确发布净化器必须按白名单逐字段提取并复扫 `<comment`。
 */

import {describe, expect, it} from "bun:test";
import type {Token} from "marked";

import {isColor, onlyColor, parseCalloutHead} from "../index";
import {defaultMarkdownLexing, type BlockTagToken, type CommentToken, type RubyToken, type TextMarkToken} from "./index";

function lex(source: string): Token[] {
    return [...defaultMarkdownLexing().lexer().lex(source)];
}

function inlineOf(source: string): Token[] {
    const first = lex(source)[0] as {type: string; tokens?: Token[]} | undefined;
    expect(first?.type).toBe("paragraph");
    return first?.tokens ?? [];
}

function collectTypes(tokens: readonly Token[]): string[] {
    const out: string[] = [];
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        if (typeof value !== "object" || value === null) return;
        const token = value as {type?: unknown; tokens?: unknown; items?: unknown; header?: unknown; rows?: unknown};
        if (typeof token.type === "string") out.push(token.type);
        visit(token.tokens);
        visit(token.items);
        visit(token.header);
        visit(token.rows);
    };
    visit(tokens);
    return out;
}

describe("内置方言纯 TS 词法", () => {
    it("comment：认领行内 <comment>、<inline-comment>、块批注与嵌套", () => {
        const inline = inlineOf(`她<comment id="c1" body="节奏快">抬头<inline-comment body="二层">看</inline-comment></comment>了一眼`);
        const outer = inline.find((token) => token.type === "commentInline") as CommentToken | undefined;
        expect(outer).toBeDefined();
        expect(outer?.id).toBe("c1");
        expect(outer?.body).toBe("节奏快");
        const inner = outer?.tokens.find((token) => token.type === "commentInline") as CommentToken | undefined;
        expect(inner?.id).toBeNull();
        expect(inner?.body).toBe("二层");

        const block = lex(`<comment id="b1" body="整段意见">\n第一段。\n\n第二段。\n</comment>`)[0] as unknown as BlockTagToken;
        expect(block.type).toBe("commentBlock");
        expect(block.open.attributes.get("id")).toBe("b1");
        expect(block.open.attributes.get("body")).toBe("整段意见");
        expect(block.tokens.filter((token) => token.type === "paragraph")).toHaveLength(2);
    });

    it("安全边界：空/仅换行空白批注、非方言成对 HTML 内批注、<html> 块内批注均不产出 comment 单元", () => {
        const emptyAndBreak = [
            `甲<comment body="私密意见1"></comment>乙`,
            `甲<comment body="私密意见2">\n  \n</comment>乙`,
            `甲<comment body="私密意见3"><br></comment>乙`,
        ];
        for (const sample of emptyAndBreak) {
            const tokens = lex(sample);
            expect(collectTypes(tokens)).not.toContain("commentInline");
            expect(collectTypes(tokens)).not.toContain("commentBlock");
            expect(JSON.stringify(tokens)).toContain("私密意见");
        }

        const wrappedInline = lex(`按 <kbd><comment body="私密意见4">字</comment></kbd> 继续`);
        expect(collectTypes(wrappedInline)).not.toContain("commentInline");
        expect(JSON.stringify(wrappedInline)).toContain("私密意见4");

        const wrappedBlock = lex(`<div>\n<comment body="私密意见5">字</comment>\n</div>`);
        expect(collectTypes(wrappedBlock)).not.toContain("commentInline");
        expect(collectTypes(wrappedBlock)).not.toContain("commentBlock");
        expect(JSON.stringify(wrappedBlock)).toContain("私密意见5");
        const insideEmbed = lex(`<html>\n<comment body="私密意见6">字</comment>\n</html>`);
        const embedToken = insideEmbed[0];
        expect(embedToken?.type).toBe("htmlEmbed");
        expect(collectTypes(insideEmbed)).not.toContain("commentInline");
        expect(collectTypes(insideEmbed)).not.toContain("commentBlock");
        expect(embedToken && "html" in embedToken ? String(embedToken.html) : "").toContain("私密意见6");

        const linkTitle = lex(`[文](/a '<comment body="私密意见7">字</comment>')`);
        expect(collectTypes(linkTitle)).not.toContain("commentInline");
        expect(JSON.stringify(linkTitle)).toContain("私密意见7");

        const defTokens = defaultMarkdownLexing().lexer().lex(`[r]: /a "<comment body=\\"私密意见8\\">字</comment>"\n\n[r]`);
        expect(collectTypes([...defTokens])).not.toContain("commentInline");
        expect(JSON.stringify(defTokens.links)).toContain("私密意见8");

        const imageAlt = inlineOf(`![<comment body="私密意见9">字</comment>](a.png)`);
        expect(collectTypes(imageAlt)).toContain("commentInline");
        const imageToken = imageAlt[0];
        expect(imageToken && "text" in imageToken ? String(imageToken.text) : "").toContain("私密意见9");

        const crossBlank = lex(`甲<comment body="私密意见10">上段\n\n下段</comment>乙`);
        expect(collectTypes(crossBlank)).not.toContain("commentInline");
        expect(collectTypes(crossBlank)).not.toContain("commentBlock");
        expect(JSON.stringify(crossBlank)).toContain("私密意见10");
    });

    it("color：对抗长空白与长数字串不触发灾难性回溯", () => {
        const started = performance.now();
        expect(onlyColor(`color:a${" ".repeat(4000)}b`, "color")).toBeNull();
        expect(onlyColor("  COLOR : #abc ;  ", "color")).toBe("#abc");
        expect(onlyColor("color: red;;", "color")).toBeNull();
        expect(isColor(`rgb(${"1".repeat(40_000)}`)).toBe(false);
        expect(performance.now() - started).toBeLessThan(200);
    });

    it("ruby：支持 text 属性、<rt> 与无注音，拒绝空底文或含格式底文", () => {
        const attr = inlineOf(`<ruby text="shénmì">神秘</ruby>`)[0] as RubyToken;
        expect(attr).toMatchObject({type: "ruby", text: "shénmì", style: {form: "attr", text: "shénmì"}});

        const rt = inlineOf(`<ruby>神秘<rt>a&amp;b</rt></ruby>`)[0] as RubyToken;
        expect(rt).toMatchObject({type: "ruby", text: "a&b", style: {form: "rt", rt: "rt"}});

        const bare = inlineOf(`<ruby>神秘</ruby>`)[0] as RubyToken;
        expect(bare).toMatchObject({type: "ruby", text: "", style: {form: "bare"}});

        expect(collectTypes(lex(`<ruby text="x"></ruby>`))).not.toContain("ruby");
        expect(collectTypes(lex(`<ruby text="x">**粗**</ruby>`))).not.toContain("ruby");
    });

    it("align 与 bilingual：产出编辑器无关的 token 类型名 align / bilingual", () => {
        const alignBlock = lex(`<align value="center">\n居中\n</align>`)[0] as unknown as BlockTagToken;
        expect(alignBlock.type).toBe("align");
        expect(alignBlock.open.attributes.get("value")).toBe("center");
        expect(alignBlock.inline).toBe(false);

        const alignInline = lex(`<align value="right">右对齐</align>`)[0] as unknown as BlockTagToken;
        expect(alignInline.type).toBe("align");
        expect(alignInline.inline).toBe(true);

        expect(lex(`<align value="bogus">\n无效\n</align>`)[0]?.type).not.toBe("align");

        const bilingual = lex(`<bilingual text="译文">\n原文\n</bilingual>`)[0] as unknown as BlockTagToken;
        expect(bilingual.type).toBe("bilingual");
        expect(bilingual.open.attributes.get("text")).toBe("译文");
    });

    it("text-marks：携带 tag 字段（不含 TipTap mark 名），支持颜色白名单与 == 侧翼", () => {
        const span = inlineOf(`<span style="color: #ff00aa">彩</span>`)[0] as TextMarkToken;
        expect(span).toMatchObject({type: "textMark", tag: "span", color: "#ff00aa"});
        expect("mark" in span).toBe(false);

        const mark = inlineOf(`<mark style="background-color: rgb(10% 20% 30% / 0.5)">亮</mark>`)[0] as TextMarkToken;
        expect(mark).toMatchObject({type: "textMark", tag: "mark", color: "rgb(10% 20% 30% / 0.5)"});

        const sup = inlineOf(`x<sup>2</sup>`)[1] as TextMarkToken;
        expect(sup).toMatchObject({type: "textMark", tag: "sup", color: null});

        expect(collectTypes(lex(`<span style="color: var(--danger)">拒</span>`))).not.toContain("textMark");
        expect(collectTypes(lex(`<span style="color: red"></span>`))).not.toContain("textMark");

        expect(inlineOf(`中文==高亮==中文`).map((token) => token.type)).toEqual(["text", "equalsHighlight", "text"]);
        expect(collectTypes(lex(`===不是高亮===`))).not.toContain("equalsHighlight");

        expect(isColor("#f00")).toBe(true);
        expect(isColor("hsl(120deg 50% 50% / 0.5)")).toBe(true);
        expect(isColor("var(--x)")).toBe(false);
        expect(isColor("url(x)")).toBe(false);
        expect(onlyColor(" color: rebeccapurple; ", "color")).toBe("rebeccapurple");
        expect(onlyColor("color: red; font-size: 12px", "color")).toBeNull();
    });

    it("html-embed 与 parseCalloutHead：与方言 Spec 判据一致", () => {
        const embed = lex(`<html>\n<p>hi</p>\n</html>`)[0] as unknown as {type: string; html: string};
        expect(embed).toMatchObject({type: "htmlEmbed", html: "<p>hi</p>"});
        expect(lex(`<html lang="zh">\n<p>hi</p>\n</html>`)[0]?.type).not.toBe("htmlEmbed");

        expect(parseCalloutHead("[!NOTE]- 折叠标题")).toEqual({type: "NOTE", fold: "-", title: "折叠标题"});
        expect(parseCalloutHead("[!warning]+")).toEqual({type: "warning", fold: "+", title: null});
        expect(parseCalloutHead("[!tip]")).toEqual({type: "tip", fold: null, title: null});
        expect(parseCalloutHead("普通引用")).toBeNull();
    });

    it("defaultMarkdownLexing() 含 coreLexing：只认双波浪线删除线与 <strong>/<br>", () => {
        expect(collectTypes(lex(`~单波浪~`))).not.toContain("del");
        expect(collectTypes(lex(`~~双波浪~~`))).toContain("del");
        expect(inlineOf(`<strong>粗</strong><br>细`).map((token) => token.type)).toEqual(["htmlMark", "htmlBreak", "text"]);
    });
});
