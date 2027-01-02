/**
 * 独立「设定」页签（ChapterCanonPane）与清读「细纲」页（ChapterOutlinePane）组件 DOM 交互测试。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {ref} from "vue";

import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ChapterOutline} from "../../../core/outline";
import type {ChapterItem} from "../../beats/chapter-items";
import type {ChapterCanonData} from "../../beats/use-chapter-canon";
import type {OutlineNotes} from "../../beats/use-outline-notes";
import {plotCatalogs} from "../../text";
import ChapterCanonPane from "./ChapterCanonPane.vue";
import ChapterOutlinePane from "./ChapterOutlinePane.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});
const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    document.body.innerHTML = "";
});

const SAMPLE_CANON: ChapterCanonData = {
    chapter: "2",
    kinds: ["地点", "物品", "组织", "概念", "世界规则"],
    proseHits: [
        {
            entry: {
                id: "e27", name: "蛋糕店", kind: "地点", aliases: [], summary: "街角那家，星瑾小时候最喜欢",
                fields: [{label: "性质", value: "商铺"}], textLines: [], ruleNote: null, isConstantRule: false, appeared: true,
            },
            hits: [
                {rawStart: 20, rawEnd: 23, matchedText: "蛋糕店", paragraph: 2, offset: 10},
                {rawStart: 120, rawEnd: 123, matchedText: "蛋糕店", paragraph: 13, offset: 5},
            ],
            count: 2,
            matchedWords: ["蛋糕店"],
            reason: "正文第 2、13 段命中 ×2",
        },
        {
            entry: {
                id: "e13", name: "认知滤镜", kind: "概念", aliases: ["滤镜"], summary: "认知改变魔法，不能改变生理结构",
                fields: [], textLines: [], ruleNote: null, isConstantRule: false, appeared: true,
            },
            hits: [{rawStart: 50, rawEnd: 52, matchedText: "滤镜", paragraph: 3, offset: 12}],
            count: 1,
            matchedWords: ["滤镜"],
            reason: "正文第 3 段通过别名「滤镜」命中",
        },
    ],
    beatLinks: [],
    context: [
        {
            entry: {
                id: "e12", name: "星家", kind: "地点", aliases: [], summary: "兄妹现在住的地方",
                fields: [{label: "风貌", value: "老小区里的两室一厅"}], textLines: [], ruleNote: null, isConstantRule: false, appeared: true,
            },
            sourceTag: "在场关联",
            reason: "星瑕、星瑾当前所在地",
        },
        {
            entry: {
                id: "e41", name: "认知滤镜", kind: "世界规则", aliases: [], summary: "维持哥哥的样子，一刻也不能松",
                fields: [], textLines: ["代价：每多撑一会儿，魔力就少一点"], ruleNote: "代价：每多撑一会儿，魔力就少一点", isConstantRule: true, appeared: true,
            },
            sourceTag: "常驻规则",
            reason: "全书常驻世界规则",
        },
    ],
    rest: [
        {
            id: "e10", name: "联邦", kind: "组织", aliases: [], summary: "蓝星的统一政府，社会的表层",
            fields: [{label: "性质", value: "国家"}], textLines: [], ruleNote: null, isConstantRule: false, appeared: true,
        },
    ],
    all: [],
};
const FULL_CANON: ChapterCanonData = {
    ...SAMPLE_CANON,
    all: [
        ...SAMPLE_CANON.proseHits.map((h) => h.entry),
        ...SAMPLE_CANON.context.map((c) => c.entry),
        ...SAMPLE_CANON.rest,
    ],
};

describe("ChapterCanonPane", () => {
    it("三层归拢渲染、点击展开字段、正文 ×2 循环定位、即时检索联邦与正文双向 focusEntry 联动", async () => {
        const located: Array<{entryId: string; index: number; total: number}> = [];
        const opened: string[] = [];
        const wrapper = mount(ChapterCanonPane, {
            props: {
                data: FULL_CANON,
                phase: "ready",
                onLocateProse: (payload: {readonly entryId: string; readonly index: number; readonly total: number}) => located.push({entryId: payload.entryId, index: payload.index, total: payload.total}),
                onOpenEntry: (id: string) => opened.push(id),
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        // 默认折叠全书其余设定，本章出场与在场背景可见
        expect(wrapper.find('[data-canon-card="e27"]').exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e10"]').exists()).toBe(false);

        // 点击「正文 ×2」循环定位第 1/2 与 第 2/2 处
        const locateBtn = wrapper.get('[data-canon-card="e27"] [data-canon-locate]');
        await locateBtn.trigger("click");
        await locateBtn.trigger("click");
        expect(located).toEqual([
            {entryId: "e27", index: 0, total: 2},
            {entryId: "e27", index: 1, total: 2},
        ]);

        // 点击卡片头展开结构化字段并触发「去设定场景编辑」；同时核验键盘焦点环类（M3）
        const topBtn = wrapper.get('[data-canon-card="e27"] .ccc-card__top');
        expect(topBtn.classes()).toContain("nb-ui-focus-ring");
        await topBtn.trigger("click");
        expect(wrapper.get('[data-canon-card="e27"] [data-canon-detail]').text()).toContain("商铺");
        await wrapper.get('[data-canon-card="e27"] [data-canon-open-entry]').trigger("click");
        expect(opened).toEqual(["e27"]);

        // 实时搜索「联邦」命中全书词条（原折叠在 rest 里）
        const searchInput = wrapper.get("[data-canon-search] input, input[data-canon-search]");
        await searchInput.setValue("联邦");
        expect(wrapper.find("[data-canon-search-results]").exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e10"]').exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e27"]').exists()).toBe(false);

        // S1：正文点击同名双条目（认知滤镜 e13 概念 + e41 世界规则）时全部展开并同时加脉冲高亮类
        const matched = wrapper.vm.focusEntry(["e13", "e41"]);
        expect(matched).toBe(true);
        await wrapper.vm.$nextTick();
        expect(wrapper.find('[data-canon-card="e13"].is-expanded.is-linked-pulse').exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e41"].is-expanded.is-linked-pulse').exists()).toBe(true);
    });

    it("M4：窄宽（240px）下收进「更多」的种类被选中时，按钮亮起选中态并回显当前种类名", async () => {
        const observers: Array<{readonly callback: ResizeObserverCallback; readonly targets: Set<Element>}> = [];
        const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
        class ManualResizeObserver implements ResizeObserver {
            private readonly entry: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>};
            constructor(callback: ResizeObserverCallback) {
                this.entry = {callback, targets: new Set()};
                observers.push(this.entry);
            }
            observe(target: Element): void {
                this.entry.targets.add(target);
            }
            unobserve(target: Element): void {
                this.entry.targets.delete(target);
            }
            disconnect(): void {
                this.entry.targets.clear();
            }
        }
        Object.defineProperty(globalThis, "ResizeObserver", {configurable: true, writable: true, value: ManualResizeObserver});
        cleanups.push(() => {
            if (previousObserver === undefined) Reflect.deleteProperty(globalThis, "ResizeObserver");
            else Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
        });

        const wrapper = mount(ChapterCanonPane, {
            props: {data: FULL_CANON, phase: "ready"},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        // 将容器宽度压至 240px 并触发 ResizeObserver：前排只保留前 2 类（地点、物品），组织/概念/世界规则收进「更多」。
        Object.defineProperty(wrapper.element, "clientWidth", {configurable: true, get: () => 240});
        for (const obs of observers) obs.callback([], {} as ResizeObserver);
        await wrapper.vm.$nextTick();

        expect(wrapper.findAll("[data-canon-kind]").map((btn) => btn.attributes("data-canon-kind"))).toEqual(["all", "地点", "物品"]);
        const moreBtn = wrapper.get("[data-canon-kind-more]");
        expect(moreBtn.attributes("aria-pressed")).toBe("false");

        // 从「更多」菜单里选中原本第 3 位的「组织」
        await moreBtn.trigger("click");
        const orgItem = [...document.querySelectorAll<HTMLElement>("[role='menuitemradio'], [role='menuitem']")].find((el) => el.textContent?.trim() === "组织");
        expect(orgItem).toBeTruthy();
        orgItem!.click();
        await wrapper.vm.$nextTick();

        expect(wrapper.get("[data-canon-kind-more]").attributes("aria-pressed")).toBe("true");
        expect(wrapper.get("[data-canon-kind-more]").text()).toContain("组织");
        expect(wrapper.find('[data-canon-card="e10"]').exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e27"]').exists()).toBe(false);
    });

    it("空章无出场命中时展示优雅空态并自动展开全书其余设定速查", () => {
        const emptyData: ChapterCanonData = {
            chapter: "4",
            kinds: ["组织", "世界规则"],
            proseHits: [],
            beatLinks: [],
            context: [SAMPLE_CANON.context[1]!],
            rest: SAMPLE_CANON.rest,
            all: [SAMPLE_CANON.context[1]!.entry, ...SAMPLE_CANON.rest],
        };
        const wrapper = mount(ChapterCanonPane, {
            props: {data: emptyData, phase: "ready"},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        expect(wrapper.find("[data-canon-empty-appear]").exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e41"]').exists()).toBe(true);
        expect(wrapper.find('[data-canon-card="e10"]').exists()).toBe(true);
    });
});

describe("ChapterOutlinePane 手稿清读纸页", () => {
    const stubNotes: OutlineNotes = {
        open: ref([]),
        busy: ref(new Set()),
        failures: ref({}),
        called: ref(null),
        keyOf: (id) => id,
        write: () => undefined,
        edit: () => undefined,
        focus: () => undefined,
        type: () => undefined,
        save: async () => undefined,
        cancel: () => undefined,
        remove: async () => undefined,
    };

    it("连续两位编号、正文无整行跳页按钮可划选、全章守密卷首去重只出一次、本场记账默认收拢点击展开", async () => {
        const outline = {
            chapter: "1",
            notes: [],
            unplaced: [],
            groups: [
                {
                    key: "g1", kind: "scene", scene: "s1", title: "早餐与出门", continued: false, time: null, places: [{label: "星家餐桌"}],
                    present: [{who: "e1", label: null, as: null}], notes: [],
                    knowing: [{point: "p1", secret: true, touched: false, reader: "unaware", people: [{person: "e1", degree: "knows"}]}],
                    beats: [
                        {beat: "b1", text: "早餐做了煎蛋", state: "written", idea: false, held: false, place: null, present: ["e1"], seeds: [{foreshadow: "f1", role: "plant", note: null}], reveals: [], patches: [], learns: [], causes: [], notes: []},
                    ],
                },
                {
                    key: "g2", kind: "scene", scene: "s2", title: "卸下滤镜", continued: false, time: null, places: [{label: "阳台"}],
                    present: [{who: "e1", label: null, as: null}], notes: [],
                    knowing: [{point: "p1", secret: true, touched: false, reader: "unaware", people: [{person: "e1", degree: "knows"}]}],
                    beats: [
                        {beat: "b2", text: "松开认知滤镜变回原身", state: "planned", idea: false, held: false, place: null, present: ["e1"], seeds: [], reveals: [], patches: [], learns: [], causes: [], notes: []},
                    ],
                },
            ],
        } as unknown as ChapterOutline;
        const openedBeats: string[] = [];
        const names: Record<string, string> = {e1: "星瑕", p1: "父母没有死", f1: "星瑾不吃煎蛋"};
        const wrapper = mount(ChapterOutlinePane, {
            props: {
                outline,
                nameOf: (id) => names[id] ?? null,
                people: new Map(),
                items: [{beatId: "b2", hub: true} as unknown as ChapterItem],
                avoid: ["不提前点破父母没有死"],
                notes: stubNotes,
                cards: new Map(),
                onOpenBeat: (id: string) => openedBeats.push(id),
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        // 连续编号 01、02，正文不是 button；中文书卷场序「第一场」「第二场」
        expect(wrapper.findAll(".cop-beat__num").map((el) => el.text())).toEqual(["01", "02"]);
        expect(wrapper.findAll(".cop-head__index").map((el) => el.text())).toEqual(["第一场", "第二场"]);
        expect(wrapper.get('[data-cheat-outline-beat="b1"] .cop-beat__text').element.closest("button")).toBeNull();
        // 重点拍显示星标 ✦
        expect(wrapper.get('[data-cheat-outline-beat="b2"]').text()).toContain("✦");
        // 全章去重守密收束在全部场次之后、整章旁批之前，且只渲染一次
        expect(wrapper.findAll("[data-cheat-guarded]")).toHaveLength(1);
        const groupsEl = wrapper.get(".cop-groups").element;
        const secretsEl = wrapper.get("[data-cheat-secrets]").element;
        const footEl = wrapper.get("[data-cheat-outline-foot]").element;
        expect(groupsEl.compareDocumentPosition(secretsEl)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(secretsEl.compareDocumentPosition(footEl)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(wrapper.get("[data-cheat-guarded]").text()).toContain("1 个秘密");
        await wrapper.get("[data-cheat-guarded]").trigger("click");
        expect(wrapper.get("[data-cheat-guarded-list]").text()).toContain("父母没有死");

        // 本场记账默认收拢，点击展开明细
        expect(wrapper.find("[data-cheat-ledger='seeds']").exists()).toBe(false);
        await wrapper.get("[data-cheat-ledger-toggle]").trigger("click");
        expect(wrapper.get("[data-cheat-ledger='seeds']").text()).toContain("星瑾不吃煎蛋");

        // 点击「改拍」按钮才触发 open-beat
        await wrapper.get('[data-cheat-outline-beat="b2"] [data-cheat-open-beat]').trigger("click");
        expect(openedBeats).toEqual(["b2"]);
    });

    it("P1-3：命名场中仅含单条无在场人物的伏笔预叙拍时，场眉不挂橙标，预叙微注落在该拍行尾", () => {
        const outline = {
            chapter: "1",
            notes: [],
            unplaced: [],
            groups: [
                {
                    key: "scene:p5:1", kind: "scene", scene: "p5", title: "第 1 章早餐", continued: false, time: "foreshadow",
                    places: [], present: [], notes: [], knowing: [],
                    beats: [
                        {beat: "c34", text: "星瑾说过不吃煎蛋", state: "written", idea: false, held: false, place: null, present: [], seeds: [{foreshadow: "f1", role: "plant", note: null}], reveals: [], patches: [], learns: [], causes: [], notes: []},
                    ],
                },
                {
                    key: "scene:p5:2", kind: "scene", scene: "p5", title: "第 1 章早餐", continued: true, time: null,
                    places: [], present: [{who: "e1", label: null, as: null}], notes: [], knowing: [],
                    beats: [
                        {beat: "c18", text: "早餐，星瑾还在生气，出门上学", state: "written", idea: false, held: false, place: null, present: ["e1"], seeds: [], reveals: [], patches: [], learns: [], causes: [], notes: []},
                    ],
                },
            ],
        } as unknown as ChapterOutline;
        const wrapper = mount(ChapterOutlinePane, {
            props: {
                outline,
                nameOf: (id: string) => ({e1: "星瑕", f1: "星瑾不吃煎蛋"}[id] ?? null),
                people: new Map(),
                items: [],
                notes: stubNotes,
                cards: new Map(),
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        expect(wrapper.find(".cop-head__tag").exists()).toBe(false);
        expect(wrapper.get('[data-cheat-outline-beat="c34"] .cop-beat__time').text()).toBe("预叙");
        expect(wrapper.get(".cop-head__continued").text()).toContain("续 · 第 1 章早餐");
    });
});
