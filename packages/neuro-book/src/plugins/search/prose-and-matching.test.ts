/**
 * 可见散文跨度、1:1 双射折叠、变长标点、单段硬重置引号栈与别名最长优先匹配的单元测试（docs/specs/search/search.md 输出 6–8、12、14，验收 2）。
 */

import {describe, expect, it} from "bun:test";

import {describeRawHitInProse, extractProseDocument, resolveVisibleSpanToRaw} from "nbook/shared/prose-spans";

import {
    classifyHitQuoteMode,
    compileSearchMatcher,
    expandSearchReplacement,
    foldText1To1,
    matchesQuoteMode,
    parseParagraphQuotes,
} from "./shared/contracts";

describe("Spec search.book 输出 6–8、12、14 与验收 2：散文跨度、双射折叠与引号栈", () => {
    it("输出 7：foldText1To1 对全半角、引号及含 İ 与四字节生僻汉字代理对严格保持 1:1 UTF-16 码元长度", () => {
        const sample = "ＡＢＣ“台词”『内嵌』，。！？：；（括号）【方头】　İ𠀀剑道";
        const foldedLoose = foldText1To1(sample, {matchCase: false, strictPunctuation: false});
        expect(foldedLoose.length).toBe(sample.length);
        expect(foldedLoose).toBe("abc\"台词\"\"内嵌\",.!?:;(括号)[方头] İ𠀀剑道");

        const foldedStrict = foldText1To1(sample, {matchCase: true, strictPunctuation: true});
        expect(foldedStrict).toBe(sample);
    });

    it("输出 7、验收 2：变长省略号（…/……/...）与破折号（—/——/--）双向宽容匹配并返回原文精确区间，strictPunctuation 下严格区分", () => {
        const text = "他说：“等我……”然后转身...最后——走了--真的…走了—完。";
        const looseEllipsis = compileSearchMatcher({query: "等我...", strictPunctuation: false});
        if (!looseEllipsis.ok) throw new Error(looseEllipsis.detail);
        const folded = foldText1To1(text, looseEllipsis.matcher.foldOptions);
        const hits1 = looseEllipsis.matcher.findInBlock(text, folded);
        expect(hits1).toHaveLength(1);
        expect(text.slice(hits1[0]!.start, hits1[0]!.end)).toBe("等我……");

        const looseEllipsis2 = compileSearchMatcher({query: "转身……", strictPunctuation: false});
        if (!looseEllipsis2.ok) throw new Error(looseEllipsis2.detail);
        const hits2 = looseEllipsis2.matcher.findInBlock(text, folded);
        expect(hits2).toHaveLength(1);
        expect(text.slice(hits2[0]!.start, hits2[0]!.end)).toBe("转身...");

        const looseDash = compileSearchMatcher({query: "最后--走了——真的...走了--完", strictPunctuation: false});
        if (!looseDash.ok) throw new Error(looseDash.detail);
        const hits3 = looseDash.matcher.findInBlock(text, folded);
        expect(hits3).toHaveLength(1);
        expect(text.slice(hits3[0]!.start, hits3[0]!.end)).toBe("最后——走了--真的…走了—完");

        const strictEllipsis = compileSearchMatcher({query: "等我...", strictPunctuation: true});
        if (!strictEllipsis.ok) throw new Error(strictEllipsis.detail);
        const strictFolded = foldText1To1(text, strictEllipsis.matcher.foldOptions);
        expect(strictEllipsis.matcher.findInBlock(text, strictFolded)).toHaveLength(0);
    });

    it("输出 6、验收 2：跳过 BOM、YAML frontmatter、链接/图片目标地址、HTML 注释、<rt> 拼音与方言属性；跨粗体可搜但不可替换", () => {
        const raw = [
            "\uFEFF---",
            "title: 林白的秘密",
            "tags: [林白]",
            "---",
            "",
            "正文中[林白](project://manuscripts.binder/林白.md \"林白标题\")看着![画像](assets/林白.png)。",
            "",
            "他喊出**苏**清寒的名字，又轻声念了**苏清寒**三字。",
            "",
            "<!-- 隐藏注释里的林白 -->",
            "批注外<comment id=\"c1\" body=\"批注属性里的林白\">被批注的正文</comment>与<ruby>道<rt>林白拼音</rt></ruby>。",
        ].join("\n");

        const doc = extractProseDocument(raw);
        expect(doc.blocks).toHaveLength(3);

        // 搜索“林白”只命中第一段链接的可见文字“林白” 1 处，frontmatter、URL、title、图片路径、HTML 注释、comment body、<rt> 全部跳过。
        const linMatcher = compileSearchMatcher({query: "林白"});
        if (!linMatcher.ok) throw new Error(linMatcher.detail);
        const linHits: Array<{blockIdx: number; slice: string; replaceable: boolean}> = [];
        for (const block of doc.blocks) {
            const folded = foldText1To1(block.visibleText, linMatcher.matcher.foldOptions);
            for (const span of linMatcher.matcher.findInBlock(block.visibleText, folded)) {
                const resolved = resolveVisibleSpanToRaw(raw, block, span.start, span.end);
                linHits.push({
                    blockIdx: block.index,
                    slice: raw.slice(resolved.rawStart, resolved.rawEnd),
                    replaceable: resolved.replaceable,
                });
            }
        }
        expect(linHits).toEqual([{blockIdx: 0, slice: "林白", replaceable: true}]);

        // 搜索“苏清寒”：第 1 处跨粗体 `**苏**清寒` 命中但 replaceable 为 false，第 2 处在粗体内部 `**苏清寒**` replaceable 为 true。
        const suMatcher = compileSearchMatcher({query: "苏清寒"});
        if (!suMatcher.ok) throw new Error(suMatcher.detail);
        const block1 = doc.blocks[1]!;
        const suSpans = suMatcher.matcher.findInBlock(
            block1.visibleText,
            foldText1To1(block1.visibleText, suMatcher.matcher.foldOptions),
        );
        expect(suSpans).toHaveLength(2);

        const firstResolved = resolveVisibleSpanToRaw(raw, block1, suSpans[0]!.start, suSpans[0]!.end);
        expect(firstResolved.replaceable).toBe(false);
        if (!firstResolved.replaceable) {
            expect(firstResolved.nonReplaceableReason).toBe("crosses-markup");
        }
        expect(raw.slice(firstResolved.rawStart, firstResolved.rawEnd)).toBe("苏**清寒");

        const secondResolved = resolveVisibleSpanToRaw(raw, block1, suSpans[1]!.start, suSpans[1]!.end);
        expect(secondResolved.replaceable).toBe(true);
        expect(raw.slice(secondResolved.rawStart, secondResolved.rawEnd)).toBe("苏清寒");
        // 替换粗体内部的“苏清寒”保留两侧的 ** 定界符。
        const afterSecond = `${raw.slice(0, secondResolved.rawStart)}冰仙子${raw.slice(secondResolved.rawEnd)}`;
        expect(afterSecond).toContain("轻声念了**冰仙子**三字");

        // describeRawHitInProse 能跳过 frontmatter 准确算出第 2 处“苏清寒”在可见流中的出现序号。
        const described = describeRawHitInProse(raw, secondResolved.rawStart, secondResolved.rawEnd, "苏清寒", true);
        expect(described.needle).toBe("苏清寒");
        expect(described.occurrenceIndex).toBe(1);
    });

    it("输出 8、验收 2：单段引号栈支持嵌套引号、排除书名号、拦截跨界命中，且漏右引号在段末硬重置绝不传染下一段", () => {
        const p1 = "“他说『苏清寒快走』！”林白合上《苏清寒传》叹道。";
        const map1 = parseParagraphQuotes(p1);

        const firstSu = p1.indexOf("苏清寒");
        const secondSu = p1.lastIndexOf("苏清寒");
        expect(classifyHitQuoteMode(map1, firstSu, firstSu + 3)).toBe("inside-quotes");
        // 书名号《苏清寒传》属于叙述，不当作台词引号。
        expect(classifyHitQuoteMode(map1, secondSu, secondSu + 3)).toBe("outside-quotes");
        // 跨左引号边界的 `“他说` 仅在 all 出现。
        expect(classifyHitQuoteMode(map1, 0, 3)).toBe("boundary-or-uncertain");
        expect(matchesQuoteMode(map1, 0, 3, "all")).toBe(true);
        expect(matchesQuoteMode(map1, 0, 3, "inside-quotes")).toBe(false);
        expect(matchesQuoteMode(map1, 0, 3, "outside-quotes")).toBe(false);

        // 第 2 段故意漏打右引号：本段未闭合尾部标为 uncertain（inside 与 outside 都不出），下一段完全恢复正常叙述判定！
        const p2Unclosed = "林白急道：“苏清寒小心身后";
        // 正文着色可以不认直引号；弯引号照认，直引号里的弯引号也照认。
        const mixed = '他说"走"，她说“留”';
        const texts = (straight: boolean): string[] => parseParagraphQuotes(mixed, {straight}).inside.map(([from, to]) => mixed.slice(from, to));
        expect(texts(true)).toEqual(["走", "留"]);
        expect(texts(false)).toEqual(["留"]);
        const map2 = parseParagraphQuotes(p2Unclosed);
        const unclosedSu = p2Unclosed.indexOf("苏清寒");
        expect(classifyHitQuoteMode(map2, 0, 2)).toBe("outside-quotes");
        expect(classifyHitQuoteMode(map2, unclosedSu, unclosedSu + 3)).toBe("boundary-or-uncertain");

        const p3NextParagraph = "苏清寒回头挥出一剑，“破！”她喝道。";
        const map3 = parseParagraphQuotes(p3NextParagraph);
        expect(classifyHitQuoteMode(map3, 0, 3)).toBe("outside-quotes");
        const shoutAt = p3NextParagraph.indexOf("破！");
        expect(classifyHitQuoteMode(map3, shoutAt, shoutAt + 2)).toBe("inside-quotes");
    });

    it("输出 12、验收 3：aliasTerms 按长度降序、同起点最长优先、从左到右不重叠单遍匹配，且强制只读", () => {
        const res = compileSearchMatcher({
            query: "",
            aliasTerms: ["清寒", "苏清寒", "清寒师姐"],
        });
        if (!res.ok) throw new Error(res.detail);
        expect(res.matcher.forceReadOnly).toBe(true);

        const text = "苏清寒向清寒师姐点头，清寒转身离去。";
        const folded = foldText1To1(text, res.matcher.foldOptions);
        const spans = res.matcher.findInBlock(text, folded);
        expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["苏清寒", "清寒师姐", "清寒"]);
        expect(res.matcher.countInBlock(text, folded)).toEqual({count: 3, capped: false});
    });

    it("输出 7、14：RE2 正则超复杂度或非法语法返回 invalid-regex；零宽匹配不死循环；字面替换绝不解析 $1/$&/$$", () => {
        const badSyntax = compileSearchMatcher({query: "(未闭合", regex: true});
        expect(badSyntax).toMatchObject({ok: false, code: "invalid-regex"});

        const tooComplex = compileSearchMatcher({query: "(a{1000}){1000}", regex: true});
        expect(tooComplex).toMatchObject({ok: false, code: "invalid-regex"});

        const zeroWidth = compileSearchMatcher({query: "^", regex: true});
        if (!zeroWidth.ok) throw new Error(zeroWidth.detail);
        const sample = "𠀀甲乙";
        const zwSpans = zeroWidth.matcher.findInBlock(sample, sample);
        expect(zwSpans).toEqual([{start: 0, end: 0, zeroWidth: true}]);

        // 字面模式原样保留 $1、$&、$$；正则模式按捕获组展开。
        expect(expandSearchReplacement("赏金 $100 & $1 & $& & $$", "林白", {regex: false, groups: ["白"]})).toBe(
            "赏金 $100 & $1 & $& & $$",
        );
        expect(expandSearchReplacement("【$1】=$& ($2) $$", "林白", {regex: true, groups: ["白", null]})).toBe(
            "【白】=林白 () $",
        );
    });
});
