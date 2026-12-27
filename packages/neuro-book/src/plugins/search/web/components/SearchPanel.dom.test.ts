/**
 * SearchPanel / SearchDialog / SearchPage 组件与纯视图模型行为测试（docs/specs/search/search.md）：
 * - 纯视图模型：阅读序热力分卷、连续断档自动诊断、别名语境解析、零 v-html 高亮与红绿 Diff、三级豁免三态；
 * - 居中双栏大浮窗：会话原位记忆、平铺式引号分段切换、热力条直跳、设定实体卡与带计数/语境的别名联动芯片、三段书页语境预览；
 * - 安全替换：三级豁免重算、行内红绿 Diff、设定名温和提醒（仅直达设定卡，绝不跨日志改名）、讲述影响预检清点、执行完成按组撤回及冲突跳过；
 * - 形态流转：一键「在侧边展开对照页」切换为共享同一会话的 `SearchPage` 侧边分屏态。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {
    CHAPTERS_SEARCH_PROVIDER_ID,
    ENTITIES_SEARCH_PROVIDER_ID,
    formatReplaceHitId,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_DOMAIN_ENTITIES,
} from "../../shared/contracts";
import type {
    ExecuteReplaceInput,
    PrepareReplaceOutput,
    ReplaceExecutionReport,
    SearchClient,
    SearchOpenTarget,
    SearchQueryRequest,
} from "../../shared/contracts";
import {createLabSearchController} from "../lab/fixture-data";
import {createSearchController} from "../search-controller";
import {
    analyzeSearchDistribution,
    buildTextSegments,
    chapterReplaceCheckState,
    parseAliasTerm,
} from "../search-model";
import {searchCatalogs} from "../text";
import SearchDialog from "./SearchDialog.vue";
import SearchPage from "./SearchPage.vue";
import SearchPanel from "./SearchPanel.vue";

const globalZh = {
    provide: provideText(testTextPort("zh-CN", {"nbook.search": searchCatalogs})),
    stubs: {transition: true},
};

const globalEn = {
    provide: provideText(testTextPort("en-US", {"nbook.search": searchCatalogs})),
    stubs: {transition: true},
};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

describe("search-model 纯视图模型", () => {
    it("按阅读序分卷并自动诊断首尾出场之间的连续断档与空章", () => {
        const analysis = analyzeSearchDistribution({
            totalBinderHits: 9,
            unarrangedHits: 1,
            hasCappedChapter: false,
            countsComplete: true,
            chapters: [
                {chapterId: "1", chapterNumber: 1, chapterTitle: "一", groupPath: ["卷一"], count: 3, capped: false, missingFile: false, dirty: false},
                {chapterId: "2", chapterNumber: 2, chapterTitle: "二", groupPath: ["卷一"], count: 0, capped: false, missingFile: false, dirty: false},
                {chapterId: "3", chapterNumber: 3, chapterTitle: "三", groupPath: ["卷二"], count: 0, capped: false, missingFile: true, dirty: false},
                {chapterId: "4", chapterNumber: 4, chapterTitle: "四", groupPath: ["卷二"], count: 0, capped: false, missingFile: false, dirty: false},
                {chapterId: "5", chapterNumber: 5, chapterTitle: "五", groupPath: ["卷二"], count: 0, capped: false, missingFile: false, dirty: false},
                {chapterId: "6", chapterNumber: 6, chapterTitle: "六", groupPath: ["卷二"], count: 6, capped: false, missingFile: false, dirty: false},
            ],
            groups: [
                {groupPath: ["卷一"], chapterCount: 2, hitCount: 3, capped: false},
                {groupPath: ["卷二"], chapterCount: 4, hitCount: 6, capped: false},
            ],
        });
        expect(analysis).not.toBeNull();
        expect(analysis!.volumes).toHaveLength(2);
        expect(analysis!.gap).not.toBeNull();
        expect(analysis!.gap!.startChapterNumber).toBe(2);
        expect(analysis!.gap!.endChapterNumber).toBe(5);
        expect(analysis!.gap!.length).toBe(4);
        expect(analysis!.gap!.chapterIds.has("3")).toBe(true);
        expect(analysis!.volumes[1]!.chapters[0]!.slot.missingFile).toBe(true);
    });

    it("优雅解析带语境与无语境别名（无语境时返回 null 不留空）", () => {
        expect(parseAliasTerm("苏阿七（卷一微服化名）")).toEqual({
            raw: "苏阿七（卷一微服化名）",
            term: "苏阿七",
            context: "卷一微服化名",
        });
        expect(parseAliasTerm("清寒师姐 · 天枢同门")).toEqual({
            raw: "清寒师姐 · 天枢同门",
            term: "清寒师姐",
            context: "天枢同门",
        });
        expect(parseAliasTerm("玄冰仙子")).toEqual({
            raw: "玄冰仙子",
            term: "玄冰仙子",
            context: null,
        });
    });

    it("零 v-html 切分高亮区间与替换红绿 Diff 区间", () => {
        const markSegs = buildTextSegments("太虚首徒苏清寒拔剑", [{start: 4, end: 7}]);
        expect(markSegs).toEqual([
            {kind: "plain", text: "太虚首徒"},
            {kind: "mark", text: "苏清寒"},
            {kind: "plain", text: "拔剑"},
        ]);

        const diffSegs = buildTextSegments("太虚首徒苏清寒拔剑", [{start: 4, end: 7}], {
            active: true,
            replacement: "苏清歌",
        });
        expect(diffSegs).toEqual([
            {kind: "plain", text: "太虚首徒"},
            {kind: "del", text: "苏清寒"},
            {kind: "ins", text: "苏清歌"},
            {kind: "plain", text: "拔剑"},
        ]);
    });

    it("正确计算章级复选框的全选、半选与未选三态", () => {
        const hitA = {
            hitId: "ch:1",
            providerId: CHAPTERS_SEARCH_PROVIDER_ID,
            domain: SEARCH_DOMAIN_CHAPTERS,
            title: "第 1 章",
            snippet: "苏清寒",
            matchRanges: [{start: 0, end: 3}],
            replaceable: true,
            target: {kind: "document" as const, address: "project://manuscripts.binder/00001-一.md"},
            meta: {
                kind: "chapter" as const,
                inBinder: true,
                chapterId: "1",
                chapterNumber: 1,
                chapterTitle: "一",
                groupPath: ["卷一"],
                address: "project://manuscripts.binder/00001-一.md",
                path: "manuscripts.binder/00001-一.md",
                blockIndex: 0,
                rawStart: 0,
                rawEnd: 3,
                matchedText: "苏清寒",
                dirty: false,
                replaceHitId: formatReplaceHitId("1", 0, 3),
            },
        };
        const hitB = {
            ...hitA,
            hitId: "ch:2",
            meta: {...hitA.meta, rawStart: 10, rawEnd: 13, replaceHitId: formatReplaceHitId("1", 10, 13)},
        };
        expect(chapterReplaceCheckState([hitA, hitB], new Set(), new Set()).state).toBe("checked");
        expect(chapterReplaceCheckState([hitA, hitB], new Set(), new Set([hitA.meta.replaceHitId])).state).toBe("indeterminate");
        expect(chapterReplaceCheckState([hitA, hitB], new Set(["1"]), new Set()).state).toBe("unchecked");
    });
});

describe("SearchDialog 与 SearchPanel 核心交互", () => {
    it("居中大浮窗呈现热力断档、平铺引号切换、带计数与语境标注的别名芯片、三段书页语境并保留会话记忆", async () => {
        const controller = createLabSearchController("browse");
        const wrapper = mount(SearchDialog, {
            global: globalZh,
            props: {controller},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();

        // 居中浮窗 + 连续断档提醒
        const dialog = document.body.querySelector("[data-search-dialog]");
        expect(dialog).not.toBeNull();
        expect(document.body.querySelector("[data-search-heatmap-gap]")?.textContent).toContain("12");

        // 平铺式引号切换控件（免打开下拉）
        const quoteTabs = document.body.querySelector("[data-search-quote-tabs]");
        expect(quoteTabs).not.toBeNull();
        expect(quoteTabs?.textContent).toContain("全部正文");
        expect(quoteTabs?.textContent).toContain("仅引号内（台词）");
        expect(quoteTabs?.textContent).toContain("仅引号外（叙述）");

        // 设定实体智能卡 + 带语境标注与各自计数的别名芯片
        const entityCard = document.body.querySelector("[data-search-entity-card]");
        expect(entityCard?.textContent).toContain("苏清寒");
        expect(entityCard?.textContent).toContain("卷一微服化名");
        expect(document.body.querySelector('[data-search-alias-count="苏清寒"]')?.textContent?.trim()).toBe("20");
        expect(document.body.querySelector('[data-search-alias-count="苏阿七"]')?.textContent?.trim()).toBe("7");

        // 右栏三段书页语境（前段、聚焦段、后段）
        expect(document.body.querySelector("[data-search-context-before]")?.textContent).toContain("苏阿七");
        expect(document.body.querySelector("[data-search-context-focus]")?.textContent).toContain("苏清寒");
        expect(document.body.querySelector("[data-search-context-after]")?.textContent).toContain("春雪渐歇");

        // 点击「仅引号内（台词）」立刻切换引号模式，再收起浮窗并重新打开，验证会话原位记忆不丢失
        const insideBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="search-quote-inside"]');
        expect(insideBtn).not.toBeNull();
        insideBtn!.click();
        await flushPromises();
        expect(controller.quoteMode.value).toBe("inside-quotes");

        controller.closeOverlay();
        await flushPromises();
        controller.openOverlay();
        await flushPromises();
        expect(controller.query.value).toBe("苏清寒");
        expect(controller.quoteMode.value).toBe("inside-quotes");
    });

    it("安全替换态展示设定名温和提醒（仅直达设定卡）、讲述影响预检、三级豁免重算、行内 Diff、执行与按组撤回（含冲突跳过）", async () => {
        const executedInputs: ExecuteReplaceInput[] = [];
        const openedTargets: SearchOpenTarget[] = [];
        const revertCalls: Array<{groupId: string; skipConflicts?: boolean}> = [];
        const queriedRequests: SearchQueryRequest[] = [];
        let sideExpanded = 0;

        const plan: PrepareReplaceOutput = {
            planId: "plan_dom_1",
            totalChapters: 2,
            totalEdits: 2,
            skippedNonReplaceable: 0,
            previewTruncated: false,
            chapters: [
                {
                    chapterId: "2",
                    chapterNumber: 2,
                    chapterTitle: "寒渊旧约",
                    groupPath: ["卷一"],
                    address: "project://manuscripts.binder/00002-寒渊旧约.md",
                    path: "manuscripts.binder/00002-寒渊旧约.md",
                    baselineHash: "h2",
                    editCount: 1,
                    skippedNonReplaceableCount: 0,
                    edits: [{
                        hitId: formatReplaceHitId("2", 20, 23),
                        blockIndex: 0,
                        rawStart: 20,
                        rawEnd: 23,
                        beforeText: "苏清寒",
                        afterText: "苏清歌",
                        beforeSnippet: "首徒苏清寒拔剑",
                        afterSnippet: "首徒苏清歌拔剑",
                    }],
                },
                {
                    chapterId: "25",
                    chapterNumber: 25,
                    chapterTitle: "玄冰惊鸿",
                    groupPath: ["卷二"],
                    address: "project://manuscripts.binder/00025-玄冰惊鸿.md",
                    path: "manuscripts.binder/00025-玄冰惊鸿.md",
                    baselineHash: "h25",
                    editCount: 1,
                    skippedNonReplaceableCount: 0,
                    edits: [{
                        hitId: formatReplaceHitId("25", 10, 13),
                        blockIndex: 0,
                        rawStart: 10,
                        rawEnd: 13,
                        beforeText: "苏清寒",
                        afterText: "苏清歌",
                        beforeSnippet: "云端苏清寒现身",
                        afterSnippet: "云端苏清歌现身",
                    }],
                },
            ],
            tellingImpacts: [
                {
                    tellingId: "t1",
                    ownerKind: "change",
                    ownerId: "c1",
                    chapterId: "2",
                    quote: "首徒苏清寒拔剑",
                    nth: 1,
                    status: "lost",
                    lostReason: "quote-not-found",
                    beforeParagraph: 1,
                },
                {
                    tellingId: "t2",
                    ownerKind: "change",
                    ownerId: "c2",
                    chapterId: "25",
                    quote: "云端苏清寒现身",
                    nth: 2,
                    status: "misbound",
                    beforeParagraph: 2,
                    afterParagraph: 4,
                },
            ],
            entityHints: [
                {
                    entryId: "e-sqh",
                    entryName: "苏清寒",
                    entryKind: "character",
                    matchedField: "name",
                    aliases: ["苏阿七"],
                },
            ],
        };

        const report: ReplaceExecutionReport = {
            requestId: "req_fixed",
            planId: "plan_dom_1",
            status: "completed",
            historyGroupId: "grp_dom_1",
            revertibility: "full",
            writtenChapters: 1,
            totalReplacements: 1,
            chapters: [],
        };

        const fakeClient: SearchClient = {
            providers: async () => ({ok: true, value: []}),
            query: async (req) => {
                queriedRequests.push(req);
                return {
                    ok: true,
                    value: {
                        hits: [
                            {
                                hitId: "ch:fp:0:b%3A2:0:2:5:20:23",
                                providerId: CHAPTERS_SEARCH_PROVIDER_ID,
                                domain: SEARCH_DOMAIN_CHAPTERS,
                                title: "第 2 章 · 寒渊旧约",
                                subtitle: "卷一",
                                snippet: "首徒苏清寒拔剑",
                                matchRanges: [{start: 2, end: 5}],
                                replaceable: true,
                                target: {kind: "document", address: "project://manuscripts.binder/00002-寒渊旧约.md"},
                                meta: {
                                    kind: "chapter",
                                    inBinder: true,
                                    chapterId: "2",
                                    chapterNumber: 2,
                                    chapterTitle: "寒渊旧约",
                                    groupPath: ["卷一"],
                                    address: "project://manuscripts.binder/00002-寒渊旧约.md",
                                    path: "manuscripts.binder/00002-寒渊旧约.md",
                                    blockIndex: 0,
                                    rawStart: 20,
                                    rawEnd: 23,
                                    matchedText: "苏清寒",
                                    dirty: false,
                                    replaceHitId: formatReplaceHitId("2", 20, 23),
                                    quoteKind: "outside-quotes",
                                },
                            },
                            {
                                hitId: "ch:fp:1:b%3A25:0:2:5:10:13",
                                providerId: CHAPTERS_SEARCH_PROVIDER_ID,
                                domain: SEARCH_DOMAIN_CHAPTERS,
                                title: "第 25 章 · 玄冰惊鸿",
                                subtitle: "卷二",
                                snippet: "云端苏清寒现身",
                                matchRanges: [{start: 2, end: 5}],
                                replaceable: true,
                                target: {kind: "document", address: "project://manuscripts.binder/00025-玄冰惊鸿.md"},
                                meta: {
                                    kind: "chapter",
                                    inBinder: true,
                                    chapterId: "25",
                                    chapterNumber: 25,
                                    chapterTitle: "玄冰惊鸿",
                                    groupPath: ["卷二"],
                                    address: "project://manuscripts.binder/00025-玄冰惊鸿.md",
                                    path: "manuscripts.binder/00025-玄冰惊鸿.md",
                                    blockIndex: 0,
                                    rawStart: 10,
                                    rawEnd: 13,
                                    matchedText: "苏清寒",
                                    dirty: false,
                                    replaceHitId: formatReplaceHitId("25", 10, 13),
                                    quoteKind: "outside-quotes",
                                },
                            },
                            {
                                hitId: "canon:e-sqh:name",
                                providerId: ENTITIES_SEARCH_PROVIDER_ID,
                                domain: SEARCH_DOMAIN_ENTITIES,
                                title: "苏清寒",
                                snippet: "太虚首徒",
                                matchRanges: [{start: 0, end: 3}],
                                replaceable: false,
                                target: {kind: "canon-entry", entryId: "e-sqh"},
                                meta: {
                                    kind: "canon-entry",
                                    entryId: "e-sqh",
                                    entryName: "苏清寒",
                                    entryKind: "character",
                                    matchedField: "name",
                                    aliases: ["苏阿七"],
                                    appeared: true,
                                },
                            },
                        ],
                        inlineContexts: [
                            {
                                hitId: "ch:fp:0:b%3A2:0:2:5:20:23",
                                beforeParagraph: "前段风雪。",
                                currentParagraph: "首徒苏清寒拔剑",
                                afterParagraph: "后段松涛。",
                                matchRanges: [{start: 2, end: 5}],
                                truncated: false,
                            },
                        ],
                        distribution: {
                            totalBinderHits: 2,
                            unarrangedHits: 0,
                            hasCappedChapter: false,
                            countsComplete: true,
                            chapters: [
                                {chapterId: "2", chapterNumber: 2, chapterTitle: "寒渊旧约", groupPath: ["卷一"], count: 1, capped: false, missingFile: false, dirty: false, wordCount: 2800, paragraphCount: 6},
                                {chapterId: "25", chapterNumber: 25, chapterTitle: "玄冰惊鸿", groupPath: ["卷二"], count: 1, capped: false, missingFile: false, dirty: false, wordCount: 3100, paragraphCount: 8},
                            ],
                            groups: [
                                {groupPath: ["卷一"], chapterCount: 1, hitCount: 1, capped: false},
                                {groupPath: ["卷二"], chapterCount: 1, hitCount: 1, capped: false},
                            ],
                        },
                        providerStatuses: [
                            {providerId: CHAPTERS_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_CHAPTERS, status: "ok", totalHits: 2, hasMore: false},
                            {providerId: ENTITIES_SEARCH_PROVIDER_ID, domain: SEARCH_DOMAIN_ENTITIES, status: "ok", totalHits: 1, hasMore: false},
                        ],
                        nextCursor: null,
                        unsettledDocuments: [],
                    },
                };
            },
            readContext: async () => ({ok: true, value: []}),
            openTarget: async (target) => {
                openedTargets.push(target);
                return {ok: true, value: null};
            },
            prepareReplace: async () => ({ok: true, value: plan}),
            executeReplace: async (input) => {
                executedInputs.push(input);
                return {ok: true, value: report};
            },
            replaceOutcome: async () => ({ok: true, value: report}),
            revertReplaceGroup: async (groupId, opts) => {
                revertCalls.push({groupId, skipConflicts: opts?.skipConflicts});
                if (opts?.skipConflicts !== true) {
                    return {status: "blocked", files: [{path: "manuscripts.binder/00002-寒渊旧约.md", result: "conflict"}]};
                }
                return {status: "partial", files: [{path: "manuscripts.binder/00002-寒渊旧约.md", result: "conflict"}]};
            },
            session: () => ({open: true, replaceMode: true, query: "苏清寒", activeDomain: null, hits: [], activeIndex: -1, lastHistoryGroupId: null}),
            stepHit: async () => ({ok: false, code: "empty-selection", detail: ""}),
        };

        const controller = createSearchController({
            client: fakeClient,
            debounceMs: 0,
            generateRequestId: () => "req_fixed",
            openSidePage: () => {
                sideExpanded += 1;
            },
        });
        controller.openOverlay({query: "苏清寒", replace: true});
        controller.setReplacement("苏清歌");

        const wrapper = mount(SearchPanel, {
            global: globalZh,
            props: {controller, mode: "modal"},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();
        await controller.prepareReplaceNow();
        await flushPromises();

        // 1. 设定名温和提醒 + 直达设定卡改名按钮（不自动改写世界日志）
        expect(wrapper.find("[data-search-replace-entity-hint]").text()).toContain("不自动改写世界日志");
        await wrapper.get("[data-search-entity-hint-jump]").trigger("click");
        expect(openedTargets).toContainEqual({kind: "canon-entry", entryId: "e-sqh"});

        // 2. 讲述影响预检提示与展开清点
        expect(wrapper.find("[data-search-telling-impact-line]").text()).toContain("1 失联");
        expect(wrapper.find("[data-search-telling-impact-line]").text()).toContain("1 错绑");
        await wrapper.get("[data-search-toggle-impacts]").trigger("click");
        expect(wrapper.find("[data-search-impacts-list]").text()).toContain("首徒苏清寒拔剑");

        // 3. 右栏三段语境行内红绿 Diff
        expect(wrapper.find("[data-search-context-focus] del").text()).toBe("苏清寒");
        expect(wrapper.find("[data-search-context-focus] ins").text()).toBe("苏清歌");

        // 4. 取消勾选第 25 章（章级豁免），确认计数即时由 2 处降为 1 处
        expect(wrapper.get("[data-search-plan-summary]").text()).toContain("2 处");
        await wrapper.get('[data-search-chapter-check="25"]').trigger("change");
        await flushPromises();
        expect(wrapper.get("[data-search-plan-summary]").text()).toContain("1 处");

        // 5. 执行替换：验证 excludedChapterIds 准确透传且出现完成横幅 + 撤回按钮
        await wrapper.get("[data-search-execute-replace]").trigger("click");
        await flushPromises();
        expect(executedInputs).toHaveLength(1);
        expect(executedInputs[0]!.excludedChapterIds).toEqual(["25"]);
        expect(wrapper.find("[data-search-batch-banner]").exists()).toBe(true);

        // 6. 点击一键撤回 -> 首次模拟 blocked -> 再点跳过冲突章并撤回其余（skipConflicts: true）
        await wrapper.get("[data-search-undo-batch]").trigger("click");
        await flushPromises();
        expect(wrapper.find("[data-search-undo-blocked]").exists()).toBe(true);
        await wrapper.get("[data-search-undo-skip-conflicts]").trigger("click");
        await flushPromises();
        expect(revertCalls).toEqual([
            {groupId: "grp_dom_1", skipConflicts: undefined},
            {groupId: "grp_dom_1", skipConflicts: true},
        ]);

        // 7. 一键「在侧边展开对照页」关闭浮窗并切到侧边分屏页，共享同一控制器
        await wrapper.get("[data-search-expand-side]").trigger("click");
        await flushPromises();
        expect(sideExpanded).toBe(1);
        expect(controller.open.value).toBe(false);

        const pageWrapper = mount(SearchPage, {
            global: globalZh,
            props: {controller},
            attachTo: document.body,
        });
        mounted.push(pageWrapper);
        await flushPromises();
        expect(pageWrapper.find('[data-search-panel="split"]').exists()).toBe(true);
        expect((pageWrapper.get("[data-search-query-input]").element as HTMLInputElement).value).toBe("苏清寒");
        expect(queriedRequests.length).toBeGreaterThan(0);

        controller.dispose();
    });

    it("英文界面目录完整渲染且无缺失键", async () => {
        const controller = createLabSearchController("english");
        const wrapper = mount(SearchPanel, {
            global: globalEn,
            props: {controller, mode: "modal"},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();

        expect(wrapper.text()).toContain("In Quotes (Dialogue)");
        expect(wrapper.text()).toContain("Open in Side Split");
        expect(wrapper.text()).toContain("Jump to Prose");
        controller.dispose();
    });
});
