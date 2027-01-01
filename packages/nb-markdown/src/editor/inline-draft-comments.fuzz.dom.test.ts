/**
 * 行内改稿与批注同事务收下的固定种子随机测试（压力不变量）：
 * 随机生成同句、重叠、嵌套、跨段、块批注、注音、引用、列表，并随机生成改稿（含换行、整段删、只改标点、部分 hunk 退回），
 * 验证每一步：未处理批注一条不少、意见原样、标的字不为空；同一批注不同时存在 done 真假两份；能无损写出 Markdown 并读回一致；
 * 撤回一步与收下前逐节点相同，重做再撤回仍一致。
 */

import {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import {afterEach, describe, expect, it} from "vitest";

import {codecFor, defaultMarkdownLanguage} from "../language";
import type {SourceMap} from "../language";
import {commentTouchedByRanges, listComments, refOf, resolveCommentInTransaction} from "./comments";
import type {CommentInfo} from "./comments";
import * as drafts from "./inline-draft";

const editors: Editor[] = [];
afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
    document.body.innerHTML = "";
});

const language = defaultMarkdownLanguage();

function createEditor(markdown: string): {readonly editor: Editor; readonly map: SourceMap} {
    const element = document.createElement("div");
    document.body.append(element);
    const editor = new Editor({element, extensions: [...language.extensions, drafts.MarkdownInlineDraft]});
    editors.push(editor);
    const {doc, map} = codecFor(editor.schema, language).read(markdown);
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content).setMeta("addToHistory", false));
    return {editor, map};
}

/** 固定种子 PRNG（mulberry32），确保仓库内每次运行完全可复现。 */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** 统计文档里所有批注（含未处理与已处理），校验单个文本节点绝不出现同 key 两份批注标记。 */
function assertNoDuplicateCommentKey(doc: PMNode): void {
    doc.descendants((node) => {
        if (!node.isText) return true;
        const keys = new Set<string>();
        for (const mark of node.marks) {
            if (mark.type.name !== "comment") continue;
            const key = typeof mark.attrs.key === "string" && mark.attrs.key !== ""
                ? mark.attrs.key
                : `~${String(mark.attrs.id ?? "")}|${String(mark.attrs.body ?? "")}`;
            expect(keys.has(key), `节点“${node.text ?? ""}”重复携带同一批注键 ${key}`).toBe(false);
            keys.add(key);
        }
        return false;
    });
}

/** 校验文档能写出合法 Markdown，且重新读回后文字内容与未处理批注完全一致。 */
function assertMarkdownRoundtrip(editor: Editor, map: SourceMap, label: string): string {
    assertNoDuplicateCommentKey(editor.state.doc);
    const codec = codecFor(editor.schema, language);
    const written = codec.write(editor.state.doc, map);
    expect(written.ok, `${label} 写不回 Markdown: ${written.ok ? "" : written.reason}`).toBe(true);
    if (!written.ok) return "";
    const reread = codec.read(written.text);
    // 已知编解码器既有行为（见 comments.ts 文件头）：完全同起止范围的重叠批注写回再读入时内外序可能互换，故按集合比对。
    const beforeBodies = listComments(editor.state.doc).map((c) => `${c.body}::${c.quote.trim()}`).sort();
    const afterBodies = listComments(reread.doc).map((c) => `${c.body}::${c.quote.trim()}`).sort();
    expect(afterBodies, `${label} 读回后未处理批注不一致`).toEqual(beforeBodies);
    expect(reread.doc.textBetween(0, reread.doc.content.size, "\n", "\uFFFC"), `${label} 读回后正文文字不一致`)
        .toBe(editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", "\uFFFC"));
    return written.text;
}

/** 按意见分组统计未处理批注，校验不在本次已处理集合里的每条批注都不少、意见原样、标的字不为空。 */
function assertUntouchedCommentsSurvive(
    beforeList: readonly CommentInfo[],
    afterList: readonly CommentInfo[],
    resolvedBodies: ReadonlySet<string>,
    label: string,
): void {
    const expected = new Map<string, number>();
    for (const c of beforeList) {
        if (resolvedBodies.has(c.body)) continue;
        expected.set(c.body, (expected.get(c.body) ?? 0) + 1);
    }
    const actual = new Map<string, number>();
    for (const c of afterList) {
        expect(c.quote.trim().length, `${label} 未处理批注“${c.body}”标的字为空`).toBeGreaterThan(0);
        if (resolvedBodies.has(c.body)) continue;
        actual.set(c.body, (actual.get(c.body) ?? 0) + 1);
    }
    for (const [body, count] of expected) {
        expect(actual.get(body) ?? 0, `${label} 未处理批注“${body}”丢了或少了`).toBeGreaterThanOrEqual(count);
    }
}

/** 构造多样化的随机带批注文档（同句、重叠、嵌套、跨段、块批注、注音、引用、列表）。 */
function buildFuzzDoc(rand: () => number, round: number): string {
    const tag = (n: number) => `意${String(round)}_${String(n)}`;
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
    const blocks: string[] = [];

    // 1. 同句多批注（隔词或相邻）
    blocks.push(pick([
        `<comment body="${tag(1)}">星瑾</comment>没有回头，只是看着<comment body="${tag(2)}">那张卡</comment>叹气。`,
        `雨停了，<comment body="${tag(1)}">老哥</comment>说他<comment body="${tag(2)}">语气平板</comment>，没再多话。`,
        `她推门进来，<comment body="${tag(1)}">蛋糕旁边</comment>放着<comment body="${tag(2)}">那张卡</comment>。`,
    ]));

    // 2. 嵌套 / 重叠批注
    if (rand() < 0.75) {
        blocks.push(pick([
            `<comment body="${tag(3)}">店员<comment body="${tag(4)}">愣住</comment>了，没敢接话。</comment>`,
            `<comment body="${tag(3)}">他<comment body="${tag(4)}">慢慢抬起头</comment>看窗外<comment body="${tag(5)}">那盏灯</comment>。</comment>`,
            `<comment body="${tag(3)}">雨声里<comment body="${tag(4)}">门轴轻响</comment>了一下。</comment>`,
        ]));
    }

    // 3. 带注音的批注（含注音内、跨注音）
    if (rand() < 0.75) {
        blocks.push(pick([
            `<comment body="${tag(6)}">她叫<ruby text="xīng xiá">星瑕</ruby>，站在走廊口。</comment>`,
            `门口的<comment body="${tag(6)}"><ruby text="xīng jǐn">星瑾</ruby>皱了皱眉</comment>，没出声。`,
            `<comment body="${tag(6)}">茶杯里映出<ruby text="huì">彗</ruby>的影子。</comment>`,
        ]));
    }

    // 4. 跨段分截批注
    if (rand() < 0.5) {
        blocks.push(
            `前段结尾的<comment id="c1" body="${tag(7)}">几句话还没说完</comment>\n\n<comment id="c1">后段开头又接了一句</comment>，空气安静下来。`,
        );
    }

    // 5. 块批注
    if (rand() < 0.5) {
        blocks.push(`<comment body="${tag(8)}">\n窗外风声渐紧，灯影摇晃。\n\n她把伞收在门边。\n</comment>`);
    }

    // 6. 引用与列表里的批注
    if (rand() < 0.5) {
        blocks.push(`> 记在纸上的<comment body="${tag(9)}">第三条提醒</comment>还折着角。`);
    }
    if (rand() < 0.5) {
        blocks.push(`- 先把<comment body="${tag(10)}">银色钥匙</comment>收好\n- 再去核对账本`);
    }

    // 兜底普通段，确保即使某段整段删空也有邻近文字可挂靠
    blocks.push("夜色慢慢沉了下来，街角只剩一盏路灯还亮着。");

    return `${blocks.join("\n\n")}\n`;
}

/** 根据原文随机生成改稿：含整句替换、换行拆段（含注音中间拆段）、整段删空、只改标点、微调字词。 */
function mutateText(original: string, rand: () => number, round: number): string {
    const mode = Math.floor(rand() * 6);
    if (mode === 0) {
        // 整句/整段大幅改写
        return `换写一句新稿第${String(round)}版，神色克制地停在原地。`;
    }
    if (mode === 1) {
        // 在中间插入真换行（若是带注音的两字词，特意尝试落在注音两字之间）
        const rubyIdx = original.indexOf("星瑕");
        if (rubyIdx >= 0) return `${original.slice(0, rubyIdx)}丁\n瑕${original.slice(rubyIdx + 2)}`;
        const ruby2 = original.indexOf("星瑾");
        if (ruby2 >= 0) return `${original.slice(0, ruby2)}阿\n瑾${original.slice(ruby2 + 2)}`;
        const mid = Math.max(1, Math.floor(original.length / 2));
        return `${original.slice(0, mid)}\n${original.slice(mid)}`;
    }
    if (mode === 2) {
        // 整段删空（仅保留空串）
        return "";
    }
    if (mode === 3) {
        // 只改标点
        if (original.includes("。")) return original.replace("。", "……");
        if (original.includes("，")) return original.replace("，", "；");
        return `${original}！`;
    }
    if (mode === 4) {
        // 局部替换中段几个字
        const mid = Math.floor(original.length / 3);
        const end = Math.min(original.length, mid + 3);
        return `${original.slice(0, mid)}轻声顿了顿${original.slice(end)}`;
    }
    // 首尾扩写+中间微改
    return `此刻${original.slice(0, Math.max(1, original.length - 1))}，微微偏过头。`;
}

describe("审查 4 定向复现与固定种子随机测试", () => {
    it("复现 1a：同句相邻批注，整句改写按甲收下时乙绝不能消失或缩水", () => {
        const md = `<comment body="甲">老哥</comment>说他<comment body="乙">语气平板</comment>。\n`;
        const {editor, map} = createEditor(md);
        const beforeDoc = editor.state.doc;
        const beforeComments = listComments(beforeDoc);
        const first = beforeComments[0]!;
        const p = beforeDoc.child(0);
        const id = drafts.openInlineDraft(editor, {kind: "rewrite", at: {from: 1, to: 1 + p.content.size}});
        expect(id).not.toBeNull();
        expect(drafts.reviewInlineDraft(editor, id!, "大叔说他声音发干。")).toBe(true);
        const ok = drafts.applyInlineDraft(editor, [id!], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, refOf(first), mapping);
            },
        });
        expect(ok).toBe(true);
        assertUntouchedCommentsSurvive(beforeComments, listComments(editor.state.doc), new Set(["甲"]), "复现1a");
        assertMarkdownRoundtrip(editor, map, "复现1a");
        editor.commands.undo();
        expect(editor.state.doc.eq(beforeDoc)).toBe(true);
    });

    it("复现 1b：嵌套批注收下外层时，未处理的内层批注必须带着原意见挂回新字，不能消失", () => {
        const md = `<comment body="外">店员<comment body="内">愣住</comment>了，没敢接话。</comment>\n`;
        const {editor, map} = createEditor(md);
        const beforeDoc = editor.state.doc;
        const beforeComments = listComments(beforeDoc);
        const outer = beforeComments.find((c) => c.body === "外")!;
        const id = drafts.openInlineDraft(editor, {kind: "rewrite", at: {from: outer.start, to: outer.end}});
        expect(id).not.toBeNull();
        expect(drafts.reviewInlineDraft(editor, id!, "店员僵在柜台后，半天没敢吭声。")).toBe(true);
        const ok = drafts.applyInlineDraft(editor, [id!], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, refOf(outer), mapping);
            },
        });
        expect(ok).toBe(true);
        assertUntouchedCommentsSurvive(beforeComments, listComments(editor.state.doc), new Set(["外"]), "复现1b");
        assertMarkdownRoundtrip(editor, map, "复现1b");
        editor.commands.undo();
        expect(editor.state.doc.eq(beforeDoc)).toBe(true);
    });

    it("复现 2：换行落在注音中间又带批注，同事务标已处理后必须能正常写出 Markdown（绝不同时存在 done 真假两份）", () => {
        const md = `<comment body="太平">她叫<ruby text="xīng xiá">星瑕</ruby>。</comment>\n`;
        const {editor, map} = createEditor(md);
        const beforeDoc = editor.state.doc;
        const target = listComments(beforeDoc)[0]!;
        const id = drafts.openInlineDraft(editor, {kind: "rewrite", at: {from: target.start, to: target.end}});
        expect(id).not.toBeNull();
        expect(drafts.reviewInlineDraft(editor, id!, "她叫丁\n瑕。")).toBe(true);
        const ok = drafts.applyInlineDraft(editor, [id!], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, refOf(target), mapping);
            },
        });
        expect(ok).toBe(true);
        assertMarkdownRoundtrip(editor, map, "复现2-收下后");
        editor.commands.undo();
        expect(editor.state.doc.eq(beforeDoc)).toBe(true);
        assertMarkdownRoundtrip(editor, map, "复现2-撤回后");
        editor.commands.redo();
        assertMarkdownRoundtrip(editor, map, "复现2-重做后");
    });

    it("查证：块批注标签内多余空行在撤回后保持原样（doc.eq 命中 SourceMap.twins）；规范写出 writeBlock 本身不含首尾空行", () => {
        const md = `<comment body="块意见">\n\n一段<comment body="里层">文字</comment>。\n\n</comment>\n`;
        const {editor, map} = createEditor(md);
        const codec = codecFor(editor.schema, language);
        const beforeDoc = editor.state.doc;
        const inner = listComments(beforeDoc).find((c) => c.body === "里层")!;
        const id = drafts.openInlineDraft(editor, {kind: "rewrite", at: {from: inner.start, to: inner.end}});
        expect(id).not.toBeNull();
        expect(drafts.reviewInlineDraft(editor, id!, "新字")).toBe(true);
        expect(drafts.applyInlineDraft(editor, [id!], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, refOf(inner), mapping);
            },
        })).toBe(true);
        // 撤回后 doc.eq(beforeDoc) 为真，SourceMap.twins 命中原文，连标签内首尾空行也一字不差保留
        editor.commands.undo();
        expect(editor.state.doc.eq(beforeDoc)).toBe(true);
        const afterUndo = codec.write(editor.state.doc, map);
        expect(afterUndo.ok).toBe(true);
        expect(afterUndo.ok ? afterUndo.text : "").toBe(md);
        // 另证：若不走原 SourceMap（即块节点变化后按 writeBlock 规范重写），编解码器本身去掉标签内首尾空行
        const canonical = codec.write(editor.state.doc, codec.read("").map);
        expect(canonical.ok).toBe(true);
        expect(canonical.ok ? canonical.text : "").toBe(`<comment body="块意见">\n一段<comment body="里层">文字</comment>。\n</comment>`);
    });

    it("底线保护：未处理批注所在整段删空时挂到最近文字；全篇删空无处可挂或试写 Markdown 失败时拒绝收下、正文与草稿不动", () => {
        // 1) 整段删空但别处有字：未处理批注挂到最近文字，一次撤销完整复原
        const twoPara = `第一段保留。\n\n<comment body="外">整段<comment body="内留着">删掉</comment>测试</comment>。\n`;
        const s1 = createEditor(twoPara);
        const before1 = s1.editor.state.doc;
        const outer1 = listComments(before1).find((c) => c.body === "外")!;
        const p2Start = 1 + before1.child(0).nodeSize;
        const id1 = drafts.openInlineDraft(s1.editor, {kind: "rewrite", at: {from: p2Start + 1, to: p2Start + 1 + before1.child(1).content.size}});
        expect(id1).not.toBeNull();
        expect(drafts.reviewInlineDraft(s1.editor, id1!, "")).toBe(true);
        const ok1 = drafts.applyInlineDraft(s1.editor, [id1!], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, refOf(outer1), mapping);
            },
        });
        expect(ok1).toBe(true);
        const left1 = listComments(s1.editor.state.doc);
        expect(left1.map((c) => c.body)).toEqual(["内留着"]);
        expect(left1[0]!.quote.trim().length).toBeGreaterThan(0);
        assertMarkdownRoundtrip(s1.editor, s1.map, "整段删空挂最近字");
        s1.editor.commands.undo();
        expect(s1.editor.state.doc.eq(before1)).toBe(true);

        // 2) 全篇删空无处可挂：拒绝收下，正文与草稿原样留着
        const onlyPara = `<comment body="外">整篇<comment body="无处可挂">就这一段</comment></comment>\n`;
        const s2 = createEditor(onlyPara);
        const before2 = s2.editor.state.doc;
        const outer2 = listComments(before2).find((c) => c.body === "外")!;
        const id2 = drafts.openInlineDraft(s2.editor, {kind: "rewrite", at: {from: 1, to: 1 + before2.child(0).content.size}});
        expect(id2).not.toBeNull();
        expect(drafts.reviewInlineDraft(s2.editor, id2!, "")).toBe(true);
        const reasons: string[] = [];
        const ok2 = drafts.applyInlineDraft(s2.editor, [id2!], {
            after: (tr, {before, mapping}) => {
                resolveCommentInTransaction(tr, before, refOf(outer2), mapping);
            },
            onRejected: (reason) => reasons.push(reason),
        });
        expect(ok2).toBe(false);
        expect(reasons).toEqual(["comment-unplaceable"]);
        expect(s2.editor.state.doc.eq(before2)).toBe(true);
        expect(drafts.inlineDrafts(s2.editor.state)).toHaveLength(1);

        // 3) 试写 Markdown 校验返回 false：拒绝收下，正文与草稿原样留着
        const s3 = createEditor("一句普通的话。\n");
        const before3 = s3.editor.state.doc;
        const id3 = drafts.openInlineDraft(s3.editor, {kind: "rewrite", at: {from: 1, to: 1 + before3.child(0).content.size}});
        expect(drafts.reviewInlineDraft(s3.editor, id3!, "换一句新的。")).toBe(true);
        const reasons3: string[] = [];
        const ok3 = drafts.applyInlineDraft(s3.editor, [id3!], {
            validate: () => false,
            onRejected: (reason) => reasons3.push(reason),
        });
        expect(ok3).toBe(false);
        expect(reasons3).toEqual(["unrepresentable"]);
        expect(s3.editor.state.doc.eq(before3)).toBe(true);
        expect(drafts.inlineDrafts(s3.editor.state)).toHaveLength(1);
    });

    it("粒度：退掉批注原字的改动、只收同句别处改动时 commentTouchedByRanges 返回 false，批注保持未处理", () => {
        const md = `雨停了。星瑾叫了声“<comment body="只叫哥哥">老哥</comment>”，转身进了屋。\n`;
        const {editor, map} = createEditor(md);
        const beforeDoc = editor.state.doc;
        const target = listComments(beforeDoc)[0]!;
        const p = beforeDoc.child(0);
        const id = drafts.openInlineDraft(editor, {kind: "rewrite", at: {from: 1, to: 1 + p.content.size}});
        expect(id).not.toBeNull();
        expect(drafts.reviewInlineDraft(editor, id!, "雨刚停。星瑾叫了声“哥哥”，转身进了屋。")).toBe(true);
        // 退掉改“老哥->哥哥”的那一处 hunk，只留“雨停了->雨刚停”
        const view = drafts.inlineDrafts(editor.state)[0]!;
        expect(view.hunks.length).toBeGreaterThanOrEqual(2);
        drafts.decideInlineDraft(editor, id!, view.hunks[1]!.id, false);
        const ok = drafts.applyInlineDraft(editor, [id!], {
            after: (tr, {ids: wrote, before, mapping, touched}) => {
                const ranges = touched.get(wrote[0]!) ?? [];
                if (commentTouchedByRanges(before, refOf(target), ranges)) {
                    resolveCommentInTransaction(tr, before, refOf(target), mapping);
                }
            },
        });
        expect(ok).toBe(true);
        // 同句别处改了，但批注标的那两个字“老哥”没收改动，批注仍未处理
        expect(listComments(editor.state.doc).map((c) => c.body)).toEqual(["只叫哥哥"]);
        assertMarkdownRoundtrip(editor, map, "仅收同句别处");
    });

    it("固定种子 120 轮随机测试：同句/重叠/嵌套/跨段/块批注/注音/引用/列表 + 随机改稿/收/退/撤回/重做", () => {
        const rand = mulberry32(0x20270101);
        const failures: string[] = [];

        for (let round = 0; round < 120; round += 1) {
            const md = buildFuzzDoc(rand, round);
            const {editor, map} = createEditor(md);
            try {
                // 每轮连续操作 2 步（测试多步叠加与连续撤回/重做）
                for (let step = 0; step < 2; step += 1) {
                    const beforeDoc = editor.state.doc;
                    const beforeComments = listComments(beforeDoc);
                    if (beforeComments.length === 0) break;

                    // 随机挑 1 条未处理批注并随机决定按原范围或扩到所在文本块开草稿
                    const target = beforeComments[Math.floor(rand() * beforeComments.length)]!;
                    if (target.block) continue;
                    const firstSeg = target.segments[0]!;
                    const lastSeg = target.segments.at(-1)!;
                    const $from = beforeDoc.resolve(firstSeg.from);
                    const $to = beforeDoc.resolve(lastSeg.to);
                    const expandToBlock = rand() < 0.7 && $from.sameParent($to) && $from.parent.isTextblock;
                    const rangeFrom = expandToBlock ? $from.start() : firstSeg.from;
                    const rangeTo = expandToBlock ? $to.end() : lastSeg.to;
                    if (rangeTo <= rangeFrom) continue;

                    const id = drafts.openInlineDraft(editor, {kind: "rewrite", at: {from: rangeFrom, to: rangeTo}});
                    if (id === null) continue;
                    const original = beforeDoc.textBetween(rangeFrom, rangeTo, "\n", "\uFFFC");
                    const mutated = mutateText(original, rand, round * 10 + step);
                    const hasChange = drafts.reviewInlineDraft(editor, id, mutated);
                    if (!hasChange) {
                        drafts.closeInlineDraft(editor, [id]);
                        continue;
                    }

                    // 随机退回部分 hunk（或全部退回）
                    const view = drafts.inlineDrafts(editor.state).find((v) => v.id === id);
                    if (view !== undefined && view.hunks.length > 1 && rand() < 0.4) {
                        const rejectIdx = Math.floor(rand() * view.hunks.length);
                        drafts.decideInlineDraft(editor, id, view.hunks[rejectIdx]!.id, false);
                    }
                    if (rand() < 0.15) {
                        // 整处退回（不收）
                        drafts.closeInlineDraft(editor, [id]);
                        expect(editor.state.doc.eq(beforeDoc)).toBe(true);
                        continue;
                    }

                    const applied = drafts.applyInlineDraft(editor, [id], {
                        after: (tr, {before, mapping}) => {
                            resolveCommentInTransaction(tr, before, refOf(target), mapping);
                        },
                    });
                    if (!applied) {
                        drafts.closeInlineDraft(editor, [id]);
                        expect(editor.state.doc.eq(beforeDoc)).toBe(true);
                        continue;
                    }

                    const afterDoc = editor.state.doc;
                    const afterComments = listComments(afterDoc);
                    const label = `round=${String(round)} step=${String(step)} target=${target.body}`;
                    assertUntouchedCommentsSurvive(beforeComments, afterComments, new Set([target.body]), label);
                    assertMarkdownRoundtrip(editor, map, `${label} 收下`);

                    // 撤回一步：必须与收下前逐节点相同
                    editor.commands.undo();
                    expect(editor.state.doc.eq(beforeDoc), `${label} 撤回后与收下前不一致`).toBe(true);
                    assertMarkdownRoundtrip(editor, map, `${label} 撤回`);

                    // 重做一步：必须与收下后一致
                    editor.commands.redo();
                    expect(editor.state.doc.eq(afterDoc), `${label} 重做后与收下后不一致`).toBe(true);
                    assertMarkdownRoundtrip(editor, map, `${label} 重做`);

                    // 50% 概率再撤回回退，50% 留着进入下一步
                    if (rand() < 0.5) {
                        editor.commands.undo();
                        expect(editor.state.doc.eq(beforeDoc), `${label} 二次撤回不一致`).toBe(true);
                    }
                }
            } catch (error) {
                failures.push(`round ${String(round)}: ${error instanceof Error ? error.message : String(error)}`);
            } finally {
                editor.destroy();
                editors.pop();
            }
        }
        expect(failures, `共有 ${String(failures.length)} 轮失败:\n${failures.slice(0, 12).join("\n")}`).toEqual([]);
    }, 30_000);
});
