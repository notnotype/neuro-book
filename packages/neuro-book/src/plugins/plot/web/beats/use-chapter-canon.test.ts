/**
 * 独立「设定」页签数据聚合测试：用真实《星瑕》第 1、2 章与空白章样例核验正文设定词扫描、别名命中、排除人物/伏笔/剧情线与三层归拢。
 */

import {describe, expect, test} from "bun:test";
import {effectScope, nextTick, ref, shallowRef} from "vue";

import type {StoryChange, TellingItem} from "@notnotype/nb-canon/schema";
import type {CanonNameRules, EntriesItem} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../author";
import type {PlotText} from "../text";
import type {PlotBeatsSharedStore} from "./shared-store";
import {buildChapterCanonView, DEFAULT_NAME_RULES, scanProseCanonHits, useChapterCanon} from "./use-chapter-canon";

const text: PlotText = ((key: string, params?: Readonly<Record<string, unknown>>) => (
    params === undefined ? key : `${key}(${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(",")})`
)) as PlotText;

const field = (value: unknown) => ({value, source: "initial" as const});
const ns = (type: string, fields: Record<string, ReturnType<typeof field>>) => ({type, version: 1, fields});

/** 真实《星瑕》条目样本：含 13 条世界观设定 + 人物/身份/知识点/伏笔/目标/剧情线用于排除校验。 */
const XINGXIA_ENTRIES: readonly EntriesItem[] = [
    {
        id: "e1", name: "星瑕", kind: "人物", parent: null, aliases: [], summary: "退隐的最强魔法少女", appeared: true,
        namespaces: {
            character: ns("nbook.canon.character", {"现在在哪": field({ref: "e12"}), "所属": field({ref: "e8"})}),
            rel: ns("nbook.canon.rel", {"关系": field([{id: "e8", 关系: "前成员"}])}),
        },
    },
    {
        id: "e2", name: "星瑾", kind: "人物", parent: null, aliases: [], summary: "妹妹", appeared: true,
        namespaces: {character: ns("nbook.canon.character", {"现在在哪": field({ref: "e12"})})},
    },
    {id: "e30", name: "哥哥", kind: "身份", parent: "e1", sameAs: "e1", aliases: [], summary: "星瑕的伪装身份", appeared: true},
    {id: "e31", name: "父母没有死", kind: "知识点", parent: null, aliases: [], summary: "绝密", appeared: true},
    {id: "e32", name: "那张卡", kind: "伏笔", parent: null, aliases: [], summary: "两万联邦币银行卡", appeared: true},
    {id: "e33", name: "弄清哥哥那几年去了哪", kind: "目标", parent: "e2", aliases: [], summary: "星瑾的目标", appeared: true},
    {id: "e34", name: "做个好哥哥", kind: "剧情线", parent: null, aliases: [], summary: "旧原型残留剧情线", appeared: true},

    {
        id: "e12", name: "星家", kind: "地点", parent: null, aliases: [], summary: "兄妹现在住的地方", appeared: true,
        namespaces: {place: ns("nbook.canon.place", {"性质": field("建筑"), "风貌": field("老小区里的两室一厅，阳台堆着妹妹的盆栽"), "归属": field({ref: "e1"})})},
    },
    {id: "e27", name: "蛋糕店", kind: "地点", parent: null, aliases: [], summary: "街角那家，星瑾小时候最喜欢", appeared: true},
    {
        id: "e11", name: "蓝星", kind: "地点", parent: null, aliases: [], summary: "超凡启蒙早期；表层是联邦社会，里层是超凡世界", appeared: true,
        namespaces: {place: ns("nbook.canon.place", {"性质": field("星球或设施"), "归属": field({ref: "e10"})})},
    },
    {
        id: "e21", name: "《如何做个好哥哥》", kind: "物品", parent: null, aliases: [], summary: "星瑕在读的书", appeared: true,
        namespaces: {item: ns("nbook.canon.item", {"性质": field("文书"), "作用": field("星瑕拿来学怎么当哥哥")})},
    },
    {
        id: "e20", name: "魔偶", kind: "物品", parent: null, aliases: [], summary: "彗做的替身，星瑕靠它逃出软禁", appeared: true,
        namespaces: {item: ns("nbook.canon.item", {"性质": field("法宝"), "作用": field("替身：做成某人的样子留在原地")})},
    },
    {
        id: "e8", name: "魔法少女部（暂名）", kind: "组织", parent: null, aliases: [], summary: "对策委员会下的魔法少女部，其实是官方的外包组织", appeared: true,
        namespaces: {org: ns("nbook.canon.org", {"性质": field("秘密结社"), "存续": field("活跃"), "成员": field([{id: "e1", 角色: "前成员"}])})},
    },
    {id: "e9", name: "对策委员会", kind: "组织", parent: null, aliases: [], summary: "官方部门", appeared: true},
    {id: "e10", name: "联邦", kind: "组织", parent: null, aliases: [], summary: "蓝星的统一政府，社会的表层", appeared: true},
    {id: "e39", name: "精灵（物种）", kind: "物种", parent: null, aliases: [], summary: "", appeared: true, namespaces: {species: ns("nbook.canon.species", {"类别": field("智慧种族")})}},
    {id: "e13", name: "认知滤镜", kind: "概念", parent: null, aliases: ["滤镜"], summary: "认知改变魔法，不能改变生理结构", appeared: true},
    {id: "e14", name: "超凡者的种类", kind: "概念", parent: null, aliases: [], summary: "魔法少女、魔女、异能者、天使……", appeared: true},
    {
        id: "e41", name: "认知滤镜", kind: "世界规则", parent: null, aliases: [], summary: "维持哥哥的样子，一刻也不能松", appeared: true,
        blocks: [{id: "b1", text: "代价：每多撑一会儿，魔力就少一点"}],
    },
    {id: "e40", name: "开书底稿", kind: "底稿", parent: null, aliases: [], summary: "退隐的最强魔法少女卸下星辉，变回哥哥。", appeared: true},
];

const RULES: CanonNameRules = {...DEFAULT_NAME_RULES, never: ["联邦币"]};

const CH1_PROSE = `---
title: 第 1 章 好哥哥真难当
---
锅里的蛋煎得有点焦。

等楼道里的脚步声走远，星瑕回到自己房间，反锁上门，松开了维持一早上的认知滤镜。

书桌上放着一本《如何做个好哥哥》，书脊还是新的。

手机震了一下，是银行的月度提醒：账户余额 41,800 联邦币。`;

const CH2_PROSE = `星瑕决定从第二条开始。用钱说话，这条最简单。

下午她出了一趟门。先去银行办了一张卡，存进两万联邦币，又绕到街角那家蛋糕店。

回家前，她在楼道的镜子里把淡金色的长发拢进帽子，重新罩上滤镜。哥哥的样子回来了。

晚上七点，星瑾进门，看见桌上的蛋糕，和压在蛋糕旁边的那张卡。

她这才想起来，蛋糕店的价目表，她根本没看。`;

describe("use-chapter-canon", () => {
    test("《星瑕》第 1 章：正文命中认知滤镜（概念+世界规则同名双中）与《如何做个好哥哥》，排除剧情线与联邦币，节拍关联魔偶，背景带出星家与魔法少女部", () => {
        const changes = [
            {id: "p09", text: "靠彗做的魔偶逃脱", involves: ["e20"], patches: [], marks: [], told: [{id: "t1", chapter: "1"}]},
        ] as unknown as readonly StoryChange[];
        const tellings = [{owner: {kind: "change", id: "p09"}, path: "told", telling: {id: "t1", chapter: "1"}, located: {kind: "chapter", chapter: "1", order: 1}}] as unknown as readonly TellingItem[];

        const view = buildChapterCanonView({
            chapter: "1",
            entries: XINGXIA_ENTRIES,
            proseText: CH1_PROSE,
            rules: RULES,
            changes,
            tellings,
            recordsByKind: {},
            draftText: "",
            presentPeople: ["e1", "e2"],
            text,
        });

        // 排除人物、身份、知识点、伏笔、目标、剧情线，仅余 13 条真实设定
        expect(view.all.map((e) => e.id).sort()).toEqual(["e10", "e11", "e12", "e13", "e14", "e20", "e21", "e27", "e39", "e40", "e41", "e8", "e9"]);
        expect(view.proseHits.map((h) => [h.entry.id, h.count])).toEqual([["e13", 1], ["e41", 1], ["e21", 1]]);
        // `联邦币` 被 names.never 屏蔽，不能误中 `联邦`（e10）
        expect(view.proseHits.some((h) => h.entry.id === "e10")).toBe(false);
        expect(view.beatLinks.map((b) => b.entry.id)).toEqual(["e20"]);
        expect(view.context.map((c) => c.entry.id)).toEqual(["e12", "e8"]);
        // e12 字段中的 `{ref: "e1"}` 解析为真实名字 “星瑕”
        const home = view.context.find((c) => c.entry.id === "e12")!.entry;
        expect(home.fields.find((f) => f.label === "归属")?.value).toBe("星瑕");
        // e41 提取“代价”主文字为 ruleNote
        const rule = view.proseHits.find((h) => h.entry.id === "e41")!.entry;
        expect(rule.ruleNote).toBe("代价：每多撑一会儿，魔力就少一点");
    });

    test("《星瑕》第 2 章：零节拍关联下仍精准命中 蛋糕店 ×2 与别名 滤镜 → 认知滤镜 ×1，并在背景层保留星家与常驻规则认知滤镜", () => {
        const view = buildChapterCanonView({
            chapter: "2",
            entries: XINGXIA_ENTRIES,
            proseText: CH2_PROSE,
            rules: RULES,
            changes: [],
            tellings: [],
            recordsByKind: {},
            draftText: "",
            presentPeople: ["e1", "e2"],
            text,
        });

        expect(view.proseHits.map((h) => [h.entry.name, h.count, h.matchedWords])).toEqual([
            ["蛋糕店", 2, ["蛋糕店"]],
            ["认知滤镜", 1, ["滤镜"]],
        ]);
        const cakeHits = view.proseHits[0]!.hits;
        expect(cakeHits.map((h) => h.paragraph)).toEqual([2, 5]);
        expect(CH2_PROSE.slice(cakeHits[0]!.rawStart, cakeHits[0]!.rawEnd)).toBe("蛋糕店");
        expect(CH2_PROSE.slice(cakeHits[1]!.rawStart, cakeHits[1]!.rawEnd)).toBe("蛋糕店");
        expect(view.beatLinks).toEqual([]);
        expect(view.context.map((c) => c.entry.id)).toEqual(["e12", "e8", "e41"]);
        expect(view.rest).toHaveLength(8);
    });

    test("空白新章（无正文无节拍）：优雅保留常驻世界规则与全书设定列表，粗纲提及也会自动归入出场", () => {
        const view = buildChapterCanonView({
            chapter: "4",
            entries: XINGXIA_ENTRIES,
            proseText: "",
            rules: RULES,
            changes: [],
            tellings: [],
            recordsByKind: {},
            draftText: "走廊撞见当年经手档案的对策委员会旧部下。",
            presentPeople: [],
            text,
        });

        expect(view.proseHits).toEqual([]);
        expect(view.beatLinks.map((b) => b.entry.id)).toEqual(["e9"]);
        expect(view.context.map((c) => c.entry.id)).toEqual(["e41"]);
    });

    test("scanProseCanonHits 跳过 frontmatter 并给出准确原文件 UTF-16 偏移", () => {
        const hits = scanProseCanonHits(CH1_PROSE, XINGXIA_ENTRIES, RULES);
        const bookHits = hits.get("e21")!;
        expect(bookHits).toHaveLength(1);
        expect(CH1_PROSE.slice(bookHits[0]!.rawStart, bookHits[0]!.rawEnd)).toBe("《如何做个好哥哥》");
        expect(bookHits[0]!.paragraph).toBe(3);
    });

    test("S2：单次全词表扫描中长设定词（如「星瑕城」）占住区间，不误判人物「星瑕」在场", () => {
        const entries: readonly EntriesItem[] = [
            ...XINGXIA_ENTRIES,
            {id: "e99", name: "星瑕城", kind: "地点", parent: null, aliases: [], summary: "边境旧城", appeared: true},
        ];
        const view = buildChapterCanonView({
            chapter: "5",
            entries,
            proseText: "远方的星瑕城灯火通明。",
            rules: RULES,
            changes: [],
            tellings: [],
            recordsByKind: {},
            draftText: "",
            presentPeople: [],
            text,
        });
        expect(view.proseHits.map((h) => h.entry.id)).toEqual(["e99"]);
        // 星瑕并未在场，因此她的住处「星家」(e12) 与关联组织「魔法少女部」(e8) 不应被误带进背景层。
        expect(view.context.map((c) => c.entry.id)).toEqual(["e41"]);
    });

    test("M2：切章到无正文新章时立即清空旧章 proseText，且单次读取不重复并发调用 readProse", async () => {
        const readCalls: string[] = [];
        const proseByChapter: Record<string, string | null> = {
            "2": CH2_PROSE,
            "4": null,
        };
        const reads = {connection: shallowRef("online" as const)} as unknown as CanonReads;
        const client = {
            canonRead: async () => ({ok: true as const, value: {items: XINGXIA_ENTRIES, types: undefined}}),
        } as unknown as PlotAuthorClient;
        const beatsStore = {
            dataRevision: ref(1),
            snapshot: shallowRef({changes: [], tellings: [], recordsByKind: {}}),
        } as unknown as PlotBeatsSharedStore;

        const chapterId = ref<string | null>("2");
        const line = ref<string | null>("main");
        const active = ref(true);
        const scope = effectScope();
        try {
            const state = scope.run(() => useChapterCanon({
                reads,
                client,
                beatsStore,
                chapterId,
                line,
                active,
                presentPeople: ref<readonly string[]>([]),
                draftText: ref(""),
                source: {
                    readProse: async (ch) => {
                        readCalls.push(ch);
                        return proseByChapter[ch] ?? null;
                    },
                    nameRules: () => RULES,
                },
                text,
            }))!;

            await nextTick();
            await Promise.resolve();
            await Promise.resolve();
            expect(readCalls).toEqual(["2"]);
            expect(state.data.value?.proseHits.map((h) => h.entry.id)).toEqual(["e27", "e13"]);

            // 切到第 4 章（readProse 返回 null）：必须立刻清空旧章 proseText，绝不残留第 2 章的蛋糕店命中，且只调 1 次 readProse。
            chapterId.value = "4";
            await nextTick();
            await Promise.resolve();
            await Promise.resolve();
            expect(readCalls).toEqual(["2", "4"]);
            expect(state.data.value?.proseHits).toEqual([]);
        } finally {
            scope.stop();
        }
    });
});
