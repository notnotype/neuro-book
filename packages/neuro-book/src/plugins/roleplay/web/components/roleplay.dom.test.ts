/** 扮演的界面零件（docs/specs/roleplay/trial.md 输出 1、6、7、10、14）：外来文字只当文字画，以及发出、改写、收拢时交出去的内容。 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick} from "vue";
import type {Component} from "vue";

import {roleplayCatalogs} from "nbook/plugins/roleplay/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {Rules} from "../../shared/rules";
import {CANDIDATES, CARD_AUDIT, CARD_FRONTEND, CHECK, CHECKED, CLEANED, DETAIL, DRAFT, GAME, NO_STATE, PICKS, PREVIEW, REPLY, RICH, RULES, SAID, SECRETS, STATE, VARS} from "../lab/samples";
import CardEditor from "./CardEditor.vue";
import CardPermissions from "./CardPermissions.vue";
import CardPlayPanel from "./CardPlayPanel.vue";
import CardSettings from "./CardSettings.vue";
import CheckCard from "./CheckCard.vue";
import CleanedMark from "./CleanedMark.vue";
import HarvestDialog from "./HarvestDialog.vue";
import ImportDialog from "./ImportDialog.vue";
import RoleplayStage from "./RoleplayStage.vue";
import RulesDialog from "./RulesDialog.vue";
import SecretsPanel from "./SecretsPanel.vue";
import StageComposer from "./StageComposer.vue";
import StageTurn from "./StageTurn.vue";
import StartDialog from "./StartDialog.vue";
import StatePanel from "./StatePanel.vue";
import VarsPanel from "./VarsPanel.vue";

const opened: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of opened.splice(0)) wrapper.unmount();
});

function show(component: Component, props: Record<string, unknown>) {
    const wrapper = mount(defineComponent({setup() {
        const engine = createHostTextEngine({locale: "zh-CN"});
        engine.register("nbook.roleplay", roleplayCatalogs.catalogs, roleplayCatalogs.source);
        provideHostText(engine.port);
        return () => h(component, props);
    }}), {attachTo: document.body});
    opened.push(wrapper);
    return wrapper.findComponent(component);
}
const HOSTILE = "<img src=x onerror=alert(1)><script>alert(2)</script> [链接](https://evil.example)";

describe("外来文字只当文字画", () => {
    it("舞台上的一段：标记与链接原样显示，不生成元素", () => {
        const turn = show(StageTurn, {node: {...REPLY, text: HOSTILE}, speaker: HOSTILE});
        expect(turn.text()).toContain(HOSTILE);
        expect(turn.element.querySelectorAll("img, script, a")).toHaveLength(0);
    });

    it("导入预览：卡名、去掉的原文、条目名都不生成元素", async () => {
        show(ImportDialog, {state: {step: "review", busy: false, error: "", preview: {...PREVIEW, name: HOSTILE, creator: HOSTILE, entryNames: [HOSTILE], report: {...PREVIEW.report, sample: {removed: HOSTILE, kept: HOSTILE}, unknownFields: [HOSTILE]}}}});
        await nextTick();
        const dialog = document.querySelector("[role=dialog]")!;
        expect(dialog.textContent).toContain(HOSTILE);
        expect(dialog.querySelectorAll("img, script, a")).toHaveLength(0);
    });
});

describe("执笔台", () => {
    it("回车发出；Shift 加回车、输入法组字、空白与主持在写时都不发", async () => {
        const composer = show(StageComposer, {modelValue: "我推门。", as: "user", player: "林砚"});
        const box = composer.find("textarea");
        await box.trigger("keydown", {key: "Enter", shiftKey: true});
        await box.trigger("keydown", {key: "Enter", isComposing: true});
        expect(composer.emitted("send")).toBeUndefined();
        await box.trigger("keydown", {key: "Enter"});
        expect(composer.emitted("send")).toHaveLength(1);
        for (const props of [{modelValue: "  "}, {modelValue: "我推门。", running: true}, {modelValue: "我推门。", problem: "还没有选模型"}]) {
            const other = show(StageComposer, {as: "user", player: "林砚", ...props});
            await other.find("textarea").trigger("keydown", {key: "Enter"});
            expect(other.emitted("send")).toBeUndefined();
        }
    });

    it("没有模型时，只有骰子的一句能掷；旁白、带话的、关掉骰子时不能", async () => {
        const base = {modelValue: "/r 2d6+3", as: "user", player: "林砚", problem: "还没有选模型"};
        const composer = show(StageComposer, base);
        expect(composer.text()).not.toContain("还没有选模型");
        await composer.find("[data-rp-roll]").trigger("click");
        await composer.find("textarea").trigger("keydown", {key: "Enter"});
        expect(composer.emitted("send")).toHaveLength(2);
        for (const props of [{as: "director"}, {modelValue: "我撬锁 /r 1d6"}, {modelValue: "/r 骰子"}, {localDice: false}, {sending: true}]) {
            const other = show(StageComposer, {...base, ...props});
            await other.find("textarea").trigger("keydown", {key: "Enter"});
            expect(other.emitted("send")).toBeUndefined();
        }
    });
});

/** 对话框在 `body` 里：按选择器取，填一格。 */
async function fill(selector: string, value: string): Promise<void> {
    const box = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    box.value = value;
    box.dispatchEvent(new Event("input", {bubbles: true}));
    await nextTick();
}
const buttonOf = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((button) => button.textContent?.trim() === label || button.getAttribute("aria-label") === label || button.title === label)!;

describe("新建与编辑角色卡", () => {
    it("从零写一张：没有名字存不了；交出整份，空着的开场不算，触发词按顿号与逗号切开", async () => {
        const editor = show(CardEditor, {draft: {...DRAFT, name: "", creator: "", tags: [], description: "", personality: "", scenario: "", openings: [], entries: []}, fresh: true});
        await vi.waitFor(() => expect(document.querySelector("[data-rp-card-name]")).not.toBeNull());
        expect(buttonOf("存进卡库").disabled).toBe(true);
        await fill("[data-rp-card-name]", " 守灯人 ");
        await fill("[data-rp-card-description]", "话少。");
        await fill("[data-rp-card-opening='0'] textarea", "灯亮了。");
        for (const value of ["", "灯灭了。"]) {
            document.querySelector<HTMLButtonElement>("[data-rp-add-opening]")!.click();
            await nextTick();
            await fill(`[data-rp-card-opening='${value === "" ? 1 : 2}'] textarea`, value);
        }
        document.querySelector<HTMLButtonElement>("[data-rp-add-entry]")!.click();
        await nextTick();
        expect(buttonOf("存进卡库").disabled).toBe(true);
        expect(document.querySelector("[role=dialog]")!.textContent).toContain("有一条设定还没写标题或内容");
        const [title, keys] = document.querySelectorAll<HTMLInputElement>("[data-rp-card-entry] input:not([type=checkbox])");
        for (const [box, value] of [[title!, "灯塔"], [keys!, "灯塔、灯，塔"]] as const) {
            box.value = value;
            box.dispatchEvent(new Event("input", {bubbles: true}));
        }
        await fill("[data-rp-card-entry] textarea", "建在北堤。");
        buttonOf("存进卡库").click();
        await nextTick();
        expect(editor.emitted("save")).toEqual([[{name: "守灯人", creator: "", tags: [], description: "话少。", personality: "", scenario: "", examples: "", openings: ["灯亮了。", "灯灭了。"], entries: [{id: null, name: "灯塔", keys: ["灯塔", "灯", "塔"], constant: false, enabled: true, text: "建在北堤。"}]}]]);
    });

    it("编辑：没动过不能存；删掉第一段开场后下一段顶上来；设定太多时交回 null", async () => {
        const editor = show(CardEditor, {draft: {...DRAFT, entries: null}});
        await vi.waitFor(() => expect(document.querySelector("[data-rp-card-name]")).not.toBeNull());
        expect(buttonOf("保存").disabled).toBe(true);
        expect(document.querySelector("[data-rp-add-entry]")).toBeNull();
        buttonOf("删除这段开场白").click();
        await nextTick();
        expect(document.querySelector<HTMLTextAreaElement>("[data-rp-card-opening='0'] textarea")!.value).toBe(DRAFT.openings[1]!);
        buttonOf("保存").click();
        await nextTick();
        expect(editor.emitted("save")).toEqual([[{...DRAFT, openings: [DRAFT.openings[1]], entries: null}]]);
    });
});

describe("看清带来与去掉的", () => {
    it("“已清理几处”点开才取明细；原文只当文字画；读不到时说明", async () => {
        const load = vi.fn(async () => ({...CLEANED, groups: [{group: "scripts", count: 1, samples: [HOSTILE]}]}));
        const mark = show(CleanedMark, {count: 4, load});
        expect(mark.text()).toBe("已清理 4 处");
        expect(load).not.toHaveBeenCalled();
        await mark.find("[data-rp-cleaned]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-cleaned-group=scripts]")?.textContent).toContain(HOSTILE));
        expect(document.querySelector("[data-rp-cleaned-detail]")!.querySelectorAll("img, script, a")).toHaveLength(0);
        const lost = show(CleanedMark, {count: 1, load: async () => null});
        await lost.find("[data-rp-cleaned]").trigger("click");
        await vi.waitFor(() => expect(document.body.textContent).toContain("读不到这张卡的原文件"));
    });

    it("导入预览把正则算作带来的，带不进来的写出名字", async () => {
        show(ImportDialog, {state: {step: "review", busy: false, error: "", preview: {...PREVIEW, regexRules: ["隐藏标记"], report: {...PREVIEW.report, regexSkipped: ["环视"]}}}});
        await nextTick();
        const dialog = document.querySelector("[role=dialog]")!;
        expect(dialog.textContent).toContain("隐藏标记");
        expect(dialog.querySelector("[data-rp-removed]")!.textContent).toContain("1 条正则带不进来：环视");
    });

    it("新开一局：开场的预览跟着填的名字换", async () => {
        show(StartDialog, {detail: {...DETAIL, openings: [{title: "{{user}}来了", text: "{{user}}推开门。"}]}});
        await vi.waitFor(() => expect(document.querySelector("[data-rp-player-name]")).not.toBeNull());
        expect(document.querySelector(".rp-start__openings")!.textContent).toContain("旅人推开门。");
        await fill("[data-rp-player-name]", "林墨");
        expect(document.querySelector(".rp-start__openings")!.textContent).toContain("林墨来了林墨推开门。");
    });
});

describe("改写一段", () => {
    it("Esc 不保存；没改过不发；改了交出新的文字", async () => {
        const turn = show(StageTurn, {node: SAID, speaker: "林砚"});
        const edit = async (value: string | null, key: Record<string, unknown>): Promise<void> => {
            await turn.find("[data-rp-edit]").trigger("click");
            const box = turn.find("textarea");
            if (value !== null) await box.setValue(value);
            await box.trigger("keydown", key);
        };
        await edit("改了", {key: "Escape"});
        await edit(null, {key: "Enter", ctrlKey: true});
        expect(turn.emitted("rewrite")).toBeUndefined();
        await edit("我坐下。", {key: "Enter", ctrlKey: true});
        expect(turn.emitted("rewrite")).toEqual([["我坐下。"]]);
        expect(turn.find("textarea").exists()).toBe(false);
    });
});

describe("换版本", () => {
    const stage = (props: Record<string, unknown> = {}) => show(RoleplayStage, {game: GAME, nodes: GAME.nodes, compose: "", as: "user", ...props});

    it("← → 翻末尾那一段；写着字、按着组合键、主持在写时不翻", async () => {
        const free = stage();
        await free.find("[data-rp-node]").trigger("keydown", {key: "ArrowLeft"});
        await free.find("[data-rp-composer] textarea").trigger("keydown", {key: "ArrowRight"});
        await free.find("[data-rp-node]").trigger("keydown", {key: "ArrowRight", ctrlKey: true});
        expect(free.emitted("turn")).toEqual([[REPLY.previous], [REPLY.next]]);
        await free.find("[data-rp-lore-whisper]").trigger("click");
        expect(free.emitted("lore")).toHaveLength(1);
        const typing = stage({compose: "我推门。"});
        await typing.find("[data-rp-composer] textarea").trigger("keydown", {key: "ArrowLeft"});
        const writing = stage({game: {...GAME, run: {kind: "retry", text: "", folding: false, simulating: false, check: null}}});
        await writing.find("[data-rp-node]").trigger("keydown", {key: "ArrowLeft"});
        expect([typing.emitted("turn"), writing.emitted("turn")]).toEqual([undefined, undefined]);
    });

    it("带一句要求重来：交出要求，空着不能交", async () => {
        const turn = show(StageTurn, {node: REPLY, speaker: "沈砚", here: true});
        await turn.find("[data-rp-retry]").trigger("click");
        await turn.find("[data-rp-retry-with]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-hint]")).not.toBeNull());
        const box = document.querySelector<HTMLInputElement>("input[data-rp-hint], [data-rp-hint] input")!;
        expect(document.querySelector<HTMLButtonElement>("[data-rp-retry-hinted]")!.disabled).toBe(true);
        box.value = "他更冷淡一点";
        box.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        document.querySelector<HTMLElement>("[data-rp-retry-hinted]")!.click();
        await nextTick();
        expect(turn.emitted("retry")).toEqual([[""], ["他更冷淡一点"]]);
    });
});

describe("此刻", () => {
    const type = async (selector: string, value: string): Promise<void> => {
        const box = document.querySelector<HTMLInputElement>(`input${selector}, ${selector} input`)!;
        box.value = value;
        box.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
    };
    const press = async (selector: string): Promise<void> => {
        document.querySelector<HTMLElement>(selector)!.click();
        await nextTick();
    };

    it("这一段变过的才标出来，旧值也在；点开就地改，数以外的不收；变过的能撤回", async () => {
        const panel = show(StatePanel, {state: STATE});
        expect(panel.findAll("[data-changed]").map((cell) => cell.attributes("data-rp-cell"))).toEqual(["时间", "气氛", "林砚的生命", "林砚的空信封", "林砚的火柴", "沈砚的对你的态度"]);
        expect(panel.find("[data-rp-field=生命]").text()).toContain("10");
        await panel.find("[data-rp-cell=林砚的生命]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-cell-value]")).not.toBeNull());
        await type("[data-rp-cell-value]", "很多");
        expect(document.querySelector<HTMLButtonElement>("[data-rp-cell-save]")!.disabled).toBe(true);
        await type("[data-rp-cell-value]", "6.5");
        await press("[data-rp-cell-save]");
        expect(panel.emitted("edit")).toEqual([[{kind: "set", who: "林砚", key: "生命", group: "vital", value: 6.5, max: 10}]]);
        await vi.waitFor(() => expect(document.querySelector("[data-rp-cell-value]")).toBeNull());
        await panel.find("[data-rp-cell=时间]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-cell-revert]")).not.toBeNull());
        await press("[data-rp-cell-revert]");
        expect(panel.emitted("revert")).toEqual([[{field: "time"}]]);
    });

    it("记一项：四格都要有；没记成时说原因、能重新结算；主持在写时不能改", async () => {
        const panel = show(StatePanel, {state: {...NO_STATE, status: "failed", code: "quota"}, problem: "额度用完了"});
        expect(panel.find("[data-rp-state-failed]").text()).toContain("额度用完了");
        await panel.find("[data-rp-resettle]").trigger("click");
        expect(panel.emitted("resettle")).toHaveLength(1);
        await panel.find("[data-rp-state-add]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-add-who]")).not.toBeNull());
        await type("[data-rp-add-who]", "林砚");
        await type("[data-rp-add-key]", "生命");
        expect(document.querySelector<HTMLButtonElement>("[data-rp-add-save]")!.disabled).toBe(true);
        await type("[data-rp-add-value]", "10");
        // 条没有上限画不出进度，所以上限也要有；写得不对时说原因。
        expect(document.querySelector<HTMLButtonElement>("[data-rp-add-save]")!.disabled).toBe(true);
        await type("[data-rp-add-max]", "0");
        expect(document.querySelector(".rp-state__problem")!.textContent).toBe("上限要大于 0");
        await type("[data-rp-add-max]", "12");
        await press("[data-rp-add-save]");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-add-who]")).toBeNull());
        await panel.find("[data-rp-state-add]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-add-who]")).not.toBeNull());
        await type("[data-rp-add-who]", "林砚");
        await type("[data-rp-add-key]", "信任");
        await type("[data-rp-add-value]", "很多");
        expect(document.querySelector(".rp-state__problem")!.textContent).toBe("要填数字");
        await type("[data-rp-add-value]", "65/100");
        await press("[data-rp-add-save]");
        expect(panel.emitted("edit")).toEqual([[{kind: "set", who: "林砚", key: "生命", group: "vital", value: 10, max: 12}], [{kind: "set", who: "林砚", key: "信任", group: "vital", value: 65, max: 100}]]);
        const locked = show(StatePanel, {state: STATE, locked: true});
        expect(locked.findAll("[data-rp-cell]").every((cell) => cell.attributes("disabled") !== undefined)).toBe(true);
    });
});

describe("清洗与排版", () => {
    it("思考折着、点开才看；剧透遮着、点一下露出再点盖回；没有斜体", async () => {
        const turn = show(StageTurn, {node: RICH, speaker: "沈砚", here: true});
        expect(turn.find("[data-rp-thought-text]").exists()).toBe(false);
        await turn.find("[data-rp-thought]").trigger("click");
        await vi.waitFor(() => expect(turn.find("[data-rp-thought-text]").text()).toContain("先不揭底"));
        const secret = turn.find("[data-rp-secret]");
        expect(secret.attributes()).toMatchObject({"aria-expanded": "false", "aria-label": "剧透，点开看"});
        await secret.trigger("click");
        expect(secret.attributes("aria-expanded")).toBe("true");
        expect(secret.attributes("aria-label")).toBeUndefined();
        await secret.trigger("click");
        expect(secret.attributes("aria-expanded")).toBe("false");
        expect(turn.element.querySelectorAll("em, i, blockquote")).toHaveLength(0);
    });

    const find = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;
    const type = async (selector: string, value: string): Promise<void> => {
        const box = find<HTMLInputElement>(`input${selector}, ${selector} input, textarea${selector}, ${selector} textarea`);
        box.value = value;
        box.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
    };

    it("连着拨两个预设，后一次带着前一次；没存成就退回原样", async () => {
        const saved: Rules[] = [];
        let ok = true;
        show(RulesDialog, {open: true, rules: {off: [], aliases: [], custom: []}, attempt: async () => null, save: async (rules: Rules) => {
            saved.push(rules);
            return ok;
        }});
        await nextTick();
        const flip = async (id: string): Promise<void> => {
            find(`[data-rp-preset='${id}'] [role=switch]`).click();
            await nextTick();
        };
        await flip("dice");
        await flip("spoiler");
        expect(saved.map((rules) => rules.off)).toEqual([["dice"], ["dice", "spoiler"]]);
        ok = false;
        await flip("think");
        await vi.waitFor(() => expect(find("[data-rp-preset='think'] [role=switch]").getAttribute("aria-checked")).toBe("true"));
    });

    it("新建规则：边写边试，写错时说明原因、存不了；存的是整份规则", async () => {
        const saved: Rules[] = [];
        show(RulesDialog, {open: true, rules: RULES, sample: "灯灭了...", newId: () => "new", attempt: async (rule: {pattern: string}, sample: string) => (rule.pattern === "(" ? {text: sample, hits: 0, problem: "syntax"} : {text: "灯灭了……", hits: 1, problem: null}), save: async (rules: Rules) => {
            saved.push(rules);
            return true;
        }});
        // 窗口打开后先把焦点放进自己里面，等它放完再点，免得和编辑区抢。
        await vi.waitFor(() => expect(find("[role=dialog]").contains(document.activeElement)).toBe(true));
        find("[data-rp-rule-new]").click();
        await vi.waitFor(() => expect(document.querySelector("[data-rp-rule-editor]")).not.toBeNull());
        // 保存与取消在窗口页脚里，不在会滚走的正文里；打开编辑区时焦点到名称。
        expect(find("[data-rp-rule-save]").closest("[data-dialog-body]")).toBeNull();
        expect(find("[data-rp-rule-cancel]").closest("[data-dialog-body]")).toBeNull();
        await vi.waitFor(() => expect(find("[data-rp-rule-name]").contains(document.activeElement)).toBe(true));
        await type("[data-rp-rule-name]", "省略号");
        await type("[data-rp-rule-pattern]", "(");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-rule-problem]")?.textContent).toContain("写法不对"));
        expect(find<HTMLButtonElement>("[data-rp-rule-save]").disabled).toBe(true);
        await type("[data-rp-rule-pattern]", "\\.{3}");
        await vi.waitFor(() => expect(find("[data-rp-rule-result]").textContent).toBe("灯灭了……"));
        find("[data-rp-rule-save]").click();
        await vi.waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0]!.custom.map((rule) => [rule.id, rule.pattern])).toEqual([...RULES.custom.map((rule) => [rule.id, rule.pattern]), ["new", "\\.{3}"]]);
    });
});

describe("收拢入书", () => {
    const press = async (selector: string): Promise<void> => {
        document.querySelector<HTMLElement>(selector)!.click();
        await nextTick();
    };
    const confirm = async (title: string): Promise<void> => {
        [...document.querySelectorAll<HTMLElement>("[role=dialog] button")].find((button) => button.textContent?.trim() === title)!.click();
        await nextTick();
    };

    it("确认时交出改过的正文与勾着的设定；去掉勾的不写", async () => {
        const dialog = show(HarvestDialog, {picks: PICKS, name: "沈砚", target: "星瑕", kinds: ["人物", "地点"], candidates: CANDIDATES});
        await nextTick();
        const draft = document.querySelector<HTMLTextAreaElement>("textarea[data-rp-draft], [data-rp-draft] textarea")!;
        expect(draft.value).not.toContain("让灯在这一段里灭一次");
        draft.value = "改过的正文";
        draft.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        // 改过正文以后再动来源，不盖掉改动。
        await press("[data-rp-source='n-1'] input");
        await press("[data-rp-candidate='沈砚'] input");
        expect(document.querySelector("[data-rp-will-write]")!.textContent).toBe("将新建 1 章、1 条设定");
        await confirm("写进《星瑕》");
        const [plan] = dialog.emitted("confirm")![0] as [{chapter: {title: string; text: string}; entries: Array<{name: string}>}];
        expect(plan.chapter).toEqual({title: "沈砚 · 选段", text: "改过的正文"});
        expect(plan.entries.map((entry) => entry.name)).toEqual(["雾港灯塔"]);
    });

    it("没动过直接关；有候选或改过时先问，放弃了才关", async () => {
        const untouched = show(HarvestDialog, {picks: PICKS, name: "沈砚", target: "星瑕"});
        await nextTick();
        await confirm("取消");
        expect(untouched.emitted("close")).toHaveLength(1);
        opened.pop()!.unmount();

        const dialog = show(HarvestDialog, {picks: PICKS, name: "沈砚", target: "星瑕", candidates: CANDIDATES});
        await nextTick();
        await confirm("取消");
        expect(dialog.emitted("close")).toBeUndefined();
        await vi.waitFor(() => expect(document.querySelector("[role=alertdialog]")).not.toBeNull());
        [...document.querySelectorAll<HTMLElement>("[role=alertdialog] button")].find((button) => button.textContent?.trim() === "放弃")!.click();
        await vi.waitFor(() => expect(dialog.emitted("close")).toHaveLength(1));
    });

    it("没有打开作品时只能复制正文", async () => {
        const dialog = show(HarvestDialog, {picks: PICKS, name: "沈砚"});
        await nextTick();
        await confirm("复制正文");
        expect(dialog.emitted("copy")![0]![0]).toContain("灯灭了一瞬");
        expect(dialog.emitted("confirm")).toBeUndefined();
    });
});

describe("检定、变量与秘密", () => {
    it("等掷的卡片写明难度、有利与代价；掷完写成败；暗骰不写；停在检定上时执笔台与走向都不能动", async () => {
        const card = show(CheckCard, {check: CHECK});
        for (const word of ["林砚", "撬开灯室的旧锁", "2d20kh1+2", "难度 15", "有利", "锁芯的响动"]) expect(card.text()).toContain(word);
        await card.find("[data-rp-roll-check]").trigger("click");
        await card.find("[data-rp-skip-check]").trigger("click");
        expect([card.emitted("roll"), card.emitted("skip")]).toEqual([[[]], [[]]]);
        expect(show(CheckCard, {check: CHECK, roll: CHECKED.roll}).find("[data-rp-check-outcome]").text()).toBe("成功");
        const blind = show(CheckCard, {check: {...CHECK, visibility: "blind"}, roll: {text: CHECK.expr, dice: [], bonus: 0, total: 0, visibility: "blind"}});
        expect(blind.text()).toContain("暗骰");
        expect(blind.find("[data-rp-check-outcome]").exists()).toBe(false);

        const stage = show(RoleplayStage, {game: {...GAME, mode: "simulate", check: CHECK}, nodes: GAME.nodes, compose: "我推门。", as: "user"});
        expect(stage.find("[data-rp-waiting]").exists()).toBe(true);
        expect(stage.find("[data-rp-send]").exists()).toBe(false);
        expect(stage.findAll("[data-rp-edit]").every((button) => button.attributes("disabled") !== undefined)).toBe(true);
        await stage.find("textarea").trigger("keydown", {key: "Enter"});
        expect(stage.emitted("send")).toBeUndefined();
        await stage.find("[data-rp-roll-check]").trigger("click");
        expect(stage.emitted("roll-check")).toHaveLength(1);
    });

    it("照推演写的一段重来有两种，没有推演的只有一种", async () => {
        expect(show(StageTurn, {node: REPLY, speaker: "沈砚", here: true}).find("[data-rp-retry]").exists()).toBe(true);
        const turn = show(StageTurn, {node: {...REPLY, simulated: true, check: CHECKED}, speaker: "沈砚", here: true});
        expect(turn.find("[data-rp-retry]").exists()).toBe(false);
        expect(turn.find("[data-rp-check][data-rolled]").exists()).toBe(true);
        await turn.find("[data-rp-retry-ways]").trigger("click");
        await vi.waitFor(() => expect(document.querySelectorAll("[role=menuitem]")).toHaveLength(2));
        document.querySelectorAll<HTMLElement>("[role=menuitem]")[1]!.click();
        await vi.waitFor(() => expect(turn.emitted("retry")).toEqual([["", "resimulate"]]));
    });

    it("变量：变过的标出来、旧值也在；数能就地改，算出来的不能；换规则包", async () => {
        const panel = show(VarsPanel, {vars: VARS, ruleset: null, rulesets: GAME.rulesets});
        expect(panel.findAll("[data-rp-var][data-changed]").map((row) => row.attributes("data-rp-var"))).toEqual(["生命", "灵感", "灯还亮着", "伤势"]);
        expect(panel.find("[data-rp-var=生命]").text()).toContain("20");
        expect(panel.find("[data-rp-var=伤势] button").exists()).toBe(false);
        await panel.find("[data-rp-cell=生命]").trigger("click");
        await vi.waitFor(() => expect(document.querySelector("[data-rp-cell-value]")).not.toBeNull());
        const box = document.querySelector<HTMLInputElement>("input[data-rp-cell-value], [data-rp-cell-value] input")!;
        box.value = "9";
        box.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        document.querySelector<HTMLElement>("[data-rp-cell-save]")!.click();
        await nextTick();
        expect(panel.emitted("edit")).toEqual([[{kind: "var", var: "生命", value: 9}]]);
    });

    it("秘密：绝密的先盖着；点一个人换到下一种；外来文字原样当文字", async () => {
        const panel = show(SecretsPanel, {secrets: [{...SECRETS[0]!, text: HOSTILE}, SECRETS[1]!]});
        expect(panel.html()).not.toContain("<img");
        expect(panel.text()).toContain(HOSTILE);
        expect(panel.text()).not.toContain("灭了灯");
        await panel.find("[data-rp-secret-show]").trigger("click");
        expect(panel.text()).toContain("灭了灯");
        const secret = panel.find("[data-rp-secret-item=沉船那一夜]");
        expect(secret.find("[data-rp-knower=林砚]").text()).toContain("不知道");
        await secret.find("[data-rp-knower=林砚]").trigger("click");
        await panel.find("[data-rp-secret-item=信是谁写的] [data-rp-knower=沈砚]").trigger("click");
        expect(panel.emitted("edit")).toEqual([[{kind: "know", secret: "沉船那一夜", who: "林砚", state: "knows"}], [{kind: "know", secret: "信是谁写的", who: "沈砚", state: "believes_false"}]]);
        expect(show(SecretsPanel, {secrets: SECRETS, locked: true}).findAll("[data-rp-knower]").every((button) => button.attributes("disabled") !== undefined)).toBe(true);
    });
});

describe("卡片界面", () => {
    const panel = (props: Record<string, unknown>) => show(CardPlayPanel, {view: CARD_FRONTEND, phase: "running", html: "<p>案头</p>", call: async () => ({ok: true, value: null}), ...props});

    it("首次开启先问，卡片的代码还不跑；只替用户勾上收得回的几项，点了才交出去", async () => {
        const first = panel({view: {...CARD_FRONTEND, grants: {}}, asking: CARD_FRONTEND.wants});
        expect(first.find("iframe").exists()).toBe(false);
        const card = first.findComponent(CardPermissions);
        await card.find("[data-rp-permit]").trigger("click");
        expect(first.emitted("decide")).toEqual([[{draft: true, dice: true, vars: true, submit: false, generate: false}, false]]);
        await card.find("[data-rp-permit-none]").trigger("click");
        expect(first.emitted("dismiss")).toHaveLength(1);
    });

    it("沙箱只给执行脚本这一项；收起时网页还在，不从头开始", async () => {
        const running = panel({});
        await nextTick();
        const frame = running.find("iframe");
        expect(frame.attributes("sandbox")).toBe("allow-scripts");
        expect(frame.attributes("srcdoc")).toContain("connect-src 'none'");
        expect(running.find("[data-rp-card-status]").text()).toContain("零外网");
        const folded = panel({expanded: false, view: {...CARD_FRONTEND, audit: CARD_AUDIT}});
        expect(folded.find("iframe").exists()).toBe(true);
        expect(folded.find("[data-rp-card-status]").text()).toContain("13");
    });

    it("刚点出来的一项单独问；关掉后只剩一行入口；停用后能重新运行", async () => {
        const again = panel({asking: ["generate"]});
        await again.find("[data-rp-permit]").trigger("click");
        expect(again.emitted("decide")).toEqual([[{generate: true}, false]]);
        const closed = panel({view: {...CARD_FRONTEND, on: false}});
        expect(closed.find("iframe").exists()).toBe(false);
        await closed.find("[data-rp-card-open]").trigger("click");
        expect(closed.emitted("open")).toHaveLength(1);
        const stopped = panel({phase: "stopped"});
        expect(stopped.find("iframe").exists()).toBe(false);
        await stopped.find("[data-rp-card-restart]").trigger("click");
        expect(stopped.emitted("restart")).toHaveLength(1);
    });

    it("右侧收回一项只交那一项；拦截明细里的外来文字只当文字画", async () => {
        const settings = show(CardSettings, {view: {...CARD_FRONTEND, audit: {blocked: 1, rows: [{at: 0, action: HOSTILE, reason: "network", times: 1}]}}});
        await settings.find("[data-rp-grant=dice] [role=switch], [role=switch][data-rp-grant=dice]").trigger("click");
        expect(settings.emitted("grant")).toEqual([[{dice: false}]]);
        expect(settings.text()).toContain(HOSTILE);
        expect(settings.element.querySelectorAll("img, script, a")).toHaveLength(0);
    });

    it("导入带网页的卡：按层列出要的能力，写明剥离了多少", async () => {
        show(ImportDialog, {state: {step: "review", busy: false, error: "", preview: {...PREVIEW, frontend: {title: HOSTILE, capabilities: ["snapshot", "vars", "generate"], stCompatDetected: false, strippedLinks: 4, strippedScripts: 1, remoteInScripts: 0, assets: 0}}}});
        await nextTick();
        const dialog = document.querySelector("[role=dialog]")!;
        expect([...dialog.querySelectorAll("[data-rp-want-level]")].map((item) => [item.getAttribute("data-rp-want-level"), item.querySelector("dd")!.textContent])).toEqual([["0", "读取本局状态"], ["1", "修改规则变量"], ["2", "请模型额外写一段"]]);
        expect(dialog.querySelector("[data-rp-stripped]")!.textContent).toBe("剥离了 4 处外部链接剥离了 1 段外部脚本");
        expect(dialog.querySelectorAll("img, script, a")).toHaveLength(0);
    });
});
