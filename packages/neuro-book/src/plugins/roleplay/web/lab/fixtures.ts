/** “扮演”的组件场景：每个组件的分支各一个场景，样本在 `samples.ts`。 */

import {defineComponent, h} from "vue";
import type {Component} from "vue";

import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type CacheMeter from "nbook/plugins/roleplay/web/components/CacheMeter.vue";
import type CardAudit from "nbook/plugins/roleplay/web/components/CardAudit.vue";
import type CardCover from "nbook/plugins/roleplay/web/components/CardCover.vue";
import type CardEditor from "nbook/plugins/roleplay/web/components/CardEditor.vue";
import type CleanedMark from "nbook/plugins/roleplay/web/components/CleanedMark.vue";
import type CardGrantList from "nbook/plugins/roleplay/web/components/CardGrantList.vue";
import type CardPermissions from "nbook/plugins/roleplay/web/components/CardPermissions.vue";
import type CardPlayPanel from "nbook/plugins/roleplay/web/components/CardPlayPanel.vue";
import type CheckCard from "nbook/plugins/roleplay/web/components/CheckCard.vue";
import type CardSandboxFrame from "nbook/plugins/roleplay/web/components/CardSandboxFrame.vue";
import type CardSettings from "nbook/plugins/roleplay/web/components/CardSettings.vue";
import type CardShelf from "nbook/plugins/roleplay/web/components/CardShelf.vue";
import type DeleteDialog from "nbook/plugins/roleplay/web/components/DeleteDialog.vue";
import type HarvestDialog from "nbook/plugins/roleplay/web/components/HarvestDialog.vue";
import type ImportDialog from "nbook/plugins/roleplay/web/components/ImportDialog.vue";
import type LibraryRail from "nbook/plugins/roleplay/web/components/LibraryRail.vue";
import type LoreIsland from "nbook/plugins/roleplay/web/components/LoreIsland.vue";
import type NameDialog from "nbook/plugins/roleplay/web/components/NameDialog.vue";
import type PanelSection from "nbook/plugins/roleplay/web/components/PanelSection.vue";
import type PlayMode from "nbook/plugins/roleplay/web/components/PlayMode.vue";
import type SecretsPanel from "nbook/plugins/roleplay/web/components/SecretsPanel.vue";
import type VarsPanel from "nbook/plugins/roleplay/web/components/VarsPanel.vue";
import type RoleplayStage from "nbook/plugins/roleplay/web/components/RoleplayStage.vue";
import type RulesDialog from "nbook/plugins/roleplay/web/components/RulesDialog.vue";
import type RollLine from "nbook/plugins/roleplay/web/components/RollLine.vue";
import type StageComposer from "nbook/plugins/roleplay/web/components/StageComposer.vue";
import type StageProse from "nbook/plugins/roleplay/web/components/StageProse.vue";
import type StageTurn from "nbook/plugins/roleplay/web/components/StageTurn.vue";
import type StartDialog from "nbook/plugins/roleplay/web/components/StartDialog.vue";
import type StateCell from "nbook/plugins/roleplay/web/components/StateCell.vue";
import type StatePanel from "nbook/plugins/roleplay/web/components/StatePanel.vue";
import type TagFilter from "nbook/plugins/roleplay/web/components/TagFilter.vue";
import type WidgetSlot from "nbook/plugins/roleplay/web/components/WidgetSlot.vue";

import {withRoleplayText} from "./roleplay-text";
import {CACHE, CANDIDATES, CARD_AUDIT, CARD_FRONTEND, CARDS, CHECK, CHECKED, CLEANED, DETAIL, DIRECTED, DRAFT, GAME, LIBRARY, NO_STATE, OPENING, PICKS, PREVIEW, REPLY, RICH, ROLLED, RULES, SAID, SECRETS, STATE, VARS} from "./samples";
import {answerCard, DESK_HTML} from "./card-frontend";

const KINDS = ["人物", "地点", "物品", "组织", "物种"];
const stage = {game: GAME, nodes: GAME.nodes};
const EMPTY = {cards: [], games: []};

/** 一个插件会带来的界面：读 `context` 里的局。 */
const Compass = defineComponent({name: "Compass", props: {context: {type: Object, required: true}}, setup: (props) => () => h("p", {style: "margin: 0"}, `罗盘指着北堤 · 第 ${String(props.context["rounds"])} 轮`)});
const Broken = defineComponent({name: "Broken", setup: () => () => {
    throw new Error("插件坏了");
}});
/** 场景输入只收 JSON：组件在 `load` 里按编号补上。 */
const widget = (id: string) => ({id, placement: "side" as const, title: "罗盘", order: 100, component: {}});
const WIDGET_CONTEXT = {game: "g-1", name: "雨夜登岸", player: "林砚", rounds: 3, vars: {}};

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof RollLine>({
        component: "RollLine",
        scenes: [
            {id: "plain", label: "只有总数与点数", input: {props: {roll: {text: "2d6+3", dice: [4, 5], bonus: 3, total: 12}}}},
            {id: "kept", label: "取高的一颗，成功", input: {props: {roll: {text: "2d20kh1+2>=15", dice: [7, 16], dropped: [0], bonus: 2, total: 18, outcome: "success"}}}},
            {id: "opposed", label: "对抗，失败", input: {props: {roll: {text: "1d20+3 vs 1d20+5", dice: [8], bonus: 3, total: 11, against: 19, outcome: "failure"}}}},
            {id: "critical", label: "大成功", input: {props: {roll: {text: "1d20>=20", dice: [20], bonus: 0, total: 20, outcome: "critical"}}}},
            {id: "many", label: "很多颗", input: {props: {roll: {text: "30d6", dice: Array.from({length: 30}, (_item, index) => (index % 6) + 1), bonus: 0, total: 105}}}},
            {id: "blind", label: "暗骰", input: {props: {roll: {text: "1d100<=40", dice: [], bonus: 0, total: 0, visibility: "blind"}}}},
            {id: "forged", label: "和记录对不上", input: {props: {roll: {text: "1d20", dice: [20], bonus: 0, total: 20, forged: true}}}},
            {id: "english", label: "英文界面", input: {props: {roll: {text: "1d20+3 vs 1d20+5", dice: [8], bonus: 3, total: 11, against: 19, outcome: "failure"}}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof RollLine>((await import("nbook/plugins/roleplay/web/components/RollLine.vue")).default)),
    }),
    defineLabFixture<typeof CheckCard>({
        component: "CheckCard",
        scenes: [
            {id: "waiting", label: "等玩家掷：难度、有利、成败各会怎样", input: {props: {check: CHECK}}},
            {id: "blind", label: "暗骰，不利", input: {props: {check: {...CHECK, label: "听出他在撒谎", expr: "2d20kl1>=12", stakes: "", visibility: "blind"}}}},
            {id: "opposed", label: "对抗，正在掷", input: {props: {check: {...CHECK, label: "扳手腕", expr: "1d20+3 vs 1d20+5"}, busy: true}}},
            {id: "success", label: "掷完：成功", input: {props: {check: CHECK, roll: CHECKED.roll}}},
            {id: "failure", label: "掷完：失败", input: {props: {check: CHECK, roll: {...CHECKED.roll, dice: [3, 5], total: 7, outcome: "failure"}}}},
            {id: "blind-done", label: "暗骰掷完：不说结果", input: {props: {check: {...CHECK, visibility: "blind"}, roll: {text: CHECK.expr, dice: [], bonus: 0, total: 0, visibility: "blind"}}}},
            {id: "no-model", label: "没有模型：掷不了", input: {props: {check: CHECK, problem: "还没有选模型"}}},
            {id: "english", label: "英文界面", input: {props: {check: {...CHECK, label: "Pick the lock", who: "Lin Yan", stakes: "On a failure the noise carries downstairs."}}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CheckCard>((await import("nbook/plugins/roleplay/web/components/CheckCard.vue")).default, {frame: "w-full p-4", events: ["roll", "skip"]})),
    }),
    defineLabFixture<typeof PlayMode>({
        component: "PlayMode",
        scenes: [
            {id: "simulate", label: "推演优先", input: {props: {mode: "simulate"}}},
            {id: "locked", label: "主持在写：不能换", input: {props: {mode: "narrate", locked: true}}},
            {id: "english", label: "英文界面", input: {props: {mode: "narrate"}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof PlayMode>((await import("nbook/plugins/roleplay/web/components/PlayMode.vue")).default, {class: "w-72", events: ["mode"]})),
    }),
    defineLabFixture<typeof PanelSection>({
        component: "PanelSection",
        scenes: [
            {id: "open", label: "展开着，带数目", input: {props: {title: "规则变量", count: 7}}},
            {id: "english", label: "英文界面", input: {props: {title: "Rule variables"}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/PanelSection.vue")).default;
            const bound = defineComponent({name: "PanelSectionFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, attrs, {default: () => h("p", {style: "margin: 0"}, "生命 14/20")})});
            return withRoleplayText(createSubjectFixture<typeof PanelSection>(bound as unknown as typeof PanelSection, {class: "w-72"}));
        },
    }),
    defineLabFixture<typeof VarsPanel>({
        component: "VarsPanel",
        scenes: [
            {id: "changed", label: "几种样式，这一段变了几项", input: {props: {vars: VARS, ruleset: {id: "nbook.roleplay.d20", title: "通用二十面骰"}, rulesets: GAME.rulesets}}},
            {id: "none", label: "没有选规则包", input: {props: {vars: [], ruleset: null, rulesets: GAME.rulesets}}},
            {id: "gone", label: "在用的规则包插件停了；主持在写", input: {props: {vars: VARS.slice(0, 3), ruleset: {id: "acme.tide", title: "潮汐规则"}, rulesets: GAME.rulesets, locked: true}}},
            {id: "english", label: "英文界面", input: {props: {vars: VARS, ruleset: null, rulesets: GAME.rulesets}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof VarsPanel>((await import("nbook/plugins/roleplay/web/components/VarsPanel.vue")).default, {class: "w-72", events: ["edit", "revert", "ruleset"]})),
    }),
    defineLabFixture<typeof SecretsPanel>({
        component: "SecretsPanel",
        scenes: [
            {id: "secrets", label: "一条误信的，一条绝密盖着", input: {props: {secrets: SECRETS}}},
            {id: "empty", label: "还没有秘密", input: {props: {secrets: []}}},
            {id: "locked", label: "主持在写：不能改", input: {props: {secrets: SECRETS, locked: true}}},
            {id: "english", label: "英文界面", input: {props: {secrets: SECRETS}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof SecretsPanel>((await import("nbook/plugins/roleplay/web/components/SecretsPanel.vue")).default, {class: "w-72", events: ["edit", "revert"]})),
    }),
    defineLabFixture<typeof WidgetSlot>({
        component: "WidgetSlot",
        scenes: [
            {id: "ready", label: "插件的一块界面", input: {props: {widget: widget("acme.compass"), context: WIDGET_CONTEXT}}},
            {id: "broken", label: "插件的组件出错：只收起这一块", input: {props: {widget: widget("acme.broken"), context: WIDGET_CONTEXT}}},
            {id: "english", label: "英文界面", input: {props: {widget: widget("acme.broken"), context: WIDGET_CONTEXT}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/WidgetSlot.vue")).default;
            const bound = defineComponent({name: "WidgetSlotFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, {...attrs, widget: {...attrs["widget"] as object, component: (attrs["widget"] as {id: string}).id === "acme.broken" ? Broken : Compass}})});
            return withRoleplayText(createSubjectFixture<typeof WidgetSlot>(bound as unknown as typeof WidgetSlot, {class: "w-80", events: ["broken"]}));
        },
    }),
    defineLabFixture<typeof RoleplayStage>({
        component: "RoleplayStage",
        scenes: [
            {id: "playing", label: "演到一半：扉页、几种段、采摘条", input: {model: {compose: "", as: "user"}, props: stage}},
            {id: "writing", label: "主持正在写", input: {model: {compose: "我等他说完。", as: "user"}, props: {game: {...GAME, run: {kind: "reply", text: "", folding: false, simulating: false, check: null}, picks: 0}, nodes: GAME.nodes.slice(0, 2), streaming: "他把茶杯转了半圈，杯底在桌面上"}}},
            {id: "check", label: "推演优先：停在检定上等玩家掷", input: {model: {compose: "", as: "user"}, props: {game: {...GAME, mode: "simulate", check: CHECK, picks: 0}, nodes: GAME.nodes.slice(0, 2)}}},
            {id: "rolled", label: "掷完了，正文还没来", input: {model: {compose: "", as: "user"}, props: {game: {...GAME, mode: "simulate", run: {kind: "reply", text: "", folding: false, simulating: false, check: CHECKED}, picks: 0}, nodes: GAME.nodes.slice(0, 2)}}},
            {id: "simulating", label: "正在推演", input: {model: {compose: "", as: "user"}, props: {game: {...GAME, mode: "simulate", run: {kind: "reply", text: "", folding: false, simulating: true, check: null}, picks: 0}, nodes: GAME.nodes.slice(0, 2)}}},
            {id: "failed", label: "没有回复：原因与再试一次", input: {model: {compose: "", as: "user"}, props: {game: {...GAME, picks: 0}, nodes: GAME.nodes.slice(0, 2), failure: "网络断开了"}}},
            {id: "no-model", label: "没有模型", input: {model: {compose: "写好的话留着", as: "director"}, props: {...stage, problem: "还没有选模型"}}},
            {id: "blank", label: "空白开局，没有段", input: {model: {compose: "", as: "user"}, props: {game: {...GAME, nodes: [], head: null, picks: 0, card: CARDS[2]!, lore: {chars: 0, limit: 8000, rows: [], more: 0}}, nodes: []}}},
            {id: "long", label: "前面还有没带来的段", input: {model: {compose: "", as: "user"}, props: {...stage, earlier: 48}}},
            {id: "english", label: "英文界面", input: {model: {compose: "", as: "user"}, props: stage}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof RoleplayStage>((await import("nbook/plugins/roleplay/web/components/RoleplayStage.vue")).default, {class: "h-full w-full", events: ["send", "proceed", "stop", "turn", "retry", "fork", "pick", "rewrite", "earlier", "shelf", "lore", "models", "clear-picks", "harvest", "roll-check", "skip-check"]})),
    }),
    defineLabFixture<typeof StageTurn>({
        component: "StageTurn",
        scenes: [
            {id: "host", label: "主持的一段：三个版本、已采摘、触发到的词", input: {props: {node: REPLY, speaker: "沈砚", words: ["灯塔", "灯"], here: true}}},
            {id: "opening", label: "开场", input: {props: {node: OPENING, speaker: "沈砚"}}},
            {id: "user", label: "玩家的一段", input: {props: {node: SAID, speaker: "林砚"}}},
            {id: "director", label: "导演旁白", input: {props: {node: DIRECTED, speaker: ""}}},
            {id: "partial", label: "停下时没写完", input: {props: {node: {...REPLY, partial: true, siblings: 1, picked: false}, speaker: "沈砚", here: true}}},
            {id: "locked", label: "主持在写：走向的操作停用", input: {props: {node: REPLY, speaker: "沈砚", locked: true}}},
            {id: "rich", label: "思考折着，对白、动作、播报与遮住的剧透", input: {props: {node: RICH, speaker: "沈砚", here: true}}},
            {id: "rolled", label: "掷了骰子、带一句场外话", input: {props: {node: ROLLED, speaker: "林砚"}}},
            {id: "checked", label: "照推演写的：检定结果在上，重来有两种", input: {props: {node: {...REPLY, simulated: true, check: CHECKED}, speaker: "沈砚", here: true}}},
            {id: "untrusted", label: "带标记与超长串的外来文字：原样当文字", input: {props: {node: {...REPLY, text: `<img src=x onerror=alert(1)> [链接](https://example.com)\n${"长".repeat(40)}${"x".repeat(300)}`}, speaker: "名字特别长特别长特别长特别长特别长的角色"}}},
            {id: "english", label: "英文界面", input: {props: {node: REPLY, speaker: "Shen Yan"}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof StageTurn>((await import("nbook/plugins/roleplay/web/components/StageTurn.vue")).default, {frame: "w-full p-4", events: ["turn", "retry", "fork", "pick", "rewrite"]})),
    }),
    defineLabFixture<typeof StageProse>({
        component: "StageProse",
        scenes: [
            {id: "story", label: "正文：触发词与心理活动", input: {props: {text: REPLY.text, words: ["灯"]}}},
            {id: "note", label: "旁白", input: {props: {text: DIRECTED.text, tone: "note"}}},
            {id: "rich", label: "对白、动作、播报与剧透", input: {props: {text: RICH.text}}},
            {id: "plain", label: "同一段，显示预设全关", input: {props: {text: RICH.text, off: ["layout", "spoiler", "ooc"]}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof StageProse>((await import("nbook/plugins/roleplay/web/components/StageProse.vue")).default, {class: "w-full"})),
    }),
    defineLabFixture<typeof StageComposer>({
        component: "StageComposer",
        scenes: [
            {id: "empty", label: "还没写", input: {model: {modelValue: "", as: "user"}, props: {player: "林砚", loreCount: 4, loreChars: 1240}}},
            {id: "director", label: "导演旁白，写了一段", input: {model: {modelValue: DIRECTED.text, as: "director"}, props: {player: "林砚"}}},
            {id: "running", label: "主持在写", input: {model: {modelValue: "", as: "user"}, props: {player: "林砚", running: true}}},
            {id: "waiting", label: "停在检定上", input: {model: {modelValue: "", as: "user"}, props: {player: "林砚", waiting: true}}},
            {id: "no-model", label: "没有模型", input: {model: {modelValue: "写好的话留着", as: "user"}, props: {player: "林砚", problem: "还没有选模型"}}},
            {id: "dice", label: "没有模型，只写了骰子", input: {model: {modelValue: "/r 2d6+3", as: "user"}, props: {player: "林砚", problem: "还没有选模型"}}},
            {id: "english", label: "英文界面", input: {model: {modelValue: "", as: "user"}, props: {player: "Lin Yan", loreCount: 4, loreChars: 1240}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof StageComposer>((await import("nbook/plugins/roleplay/web/components/StageComposer.vue")).default, {frame: "w-full p-4", events: ["send", "proceed", "stop", "lore", "models"]})),
    }),
    defineLabFixture<typeof CardShelf>({
        component: "CardShelf",
        scenes: [
            {id: "cards", label: "几张卡，一张正在演", input: {props: {library: LIBRARY, current: "c-tide", playing: true}}},
            {id: "empty", label: "还没有卡", input: {props: {library: EMPTY}}},
            {id: "loading", label: "在读", input: {props: {library: null}}},
            {id: "failed", label: "读不到", input: {props: {library: null, error: "unavailable"}}},
            {id: "english", label: "英文界面", input: {props: {library: LIBRARY, current: "c-tide", playing: true}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardShelf>((await import("nbook/plugins/roleplay/web/components/CardShelf.vue")).default, {class: "h-full w-full", events: ["import", "create", "edit", "back", "start", "resume", "delete", "retry"]})),
    }),
    defineLabFixture<typeof LibraryRail>({
        component: "LibraryRail",
        scenes: [
            {id: "games", label: "正在演的卡展开着", input: {props: {library: LIBRARY, current: "g-1"}}},
            {id: "empty", label: "还没有卡", input: {props: {library: EMPTY, shelfOpen: true}}},
            {id: "loading", label: "在读", input: {props: {library: null}}},
            {id: "failed", label: "读不到", input: {props: {library: null, error: "unavailable"}}},
            {id: "english", label: "英文界面", input: {props: {library: LIBRARY, current: "g-1"}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof LibraryRail>((await import("nbook/plugins/roleplay/web/components/LibraryRail.vue")).default, {class: "h-full w-full", events: ["open-shelf", "import", "open", "start", "rename", "delete-game", "delete-card", "retry"]})),
    }),
    defineLabFixture<typeof LoreIsland>({
        component: "LoreIsland",
        scenes: [
            {id: "now", label: "此刻", input: {model: {tab: "now"}, props: {game: GAME}}},
            {id: "lore", label: "设定：几种状态，能带上作品的设定", input: {model: {tab: "lore"}, props: {game: GAME, project: {id: "p", title: "星瑕"}}}},
            {id: "card", label: "卡带来网页：最上面一节管它", input: {model: {tab: "lore"}, props: {game: {...GAME, frontend: {...CARD_FRONTEND, audit: CARD_AUDIT}}}}},
            {id: "no-lore", label: "卡里没有设定", input: {model: {tab: "lore"}, props: {game: {...GAME, card: CARDS[2]!, lore: {chars: 0, limit: 8000, rows: [], more: 0}}}}},
            {id: "saves", label: "存档与走向", input: {model: {tab: "saves"}, props: {game: GAME}}},
            {id: "no-saves", label: "还没有存档", input: {model: {tab: "saves"}, props: {game: {...GAME, saves: []}}}},
            {id: "no-game", label: "还没有局", input: {model: {tab: "lore"}, props: {game: null}}},
            {id: "english", label: "英文界面", input: {model: {tab: "lore"}, props: {game: GAME, project: {id: "p", title: "Star Flaw"}}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof LoreIsland>((await import("nbook/plugins/roleplay/web/components/LoreIsland.vue")).default, {class: "h-full w-full", frame: "mx-auto h-[min(1100px,calc(100dvh-16px))] w-[min(344px,100%)] overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--divider)] bg-[var(--bg-sidebar)]", events: ["switch", "use-project", "save", "load", "rename", "delete", "rules", "edit", "revert", "resettle", "auto", "unpick", "harvest", "mode", "ruleset"]})),
    }),
    defineLabFixture<typeof StatePanel>({
        component: "StatePanel",
        scenes: [
            {id: "changed", label: "这一段带来了变化：改、添、没了、走了", input: {props: {state: STATE}}},
            {id: "empty", label: "还没有记过", input: {props: {state: NO_STATE}}},
            {id: "running", label: "正在记", input: {props: {state: {...STATE, status: "running", canSettle: false}}}},
            {id: "failed", label: "没有记成", input: {props: {state: {...NO_STATE, status: "failed", code: "quota"}, problem: "额度用完了"}}},
            {id: "locked", label: "主持在写：不能改", input: {props: {state: {...STATE, canSettle: false}, locked: true}}},
            {id: "english", label: "英文界面", input: {props: {state: STATE}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof StatePanel>((await import("nbook/plugins/roleplay/web/components/StatePanel.vue")).default, {frame: "w-full p-4", events: ["edit", "revert", "resettle", "auto"]})),
    }),
    defineLabFixture<typeof StateCell>({
        component: "StateCell",
        scenes: [
            {id: "vital", label: "有上限的条，变过，能去掉", input: {props: {label: "林砚的生命", value: 8, max: 10, numeric: true, limited: true, changed: true, removable: true}}},
            {id: "english", label: "英文界面", input: {props: {label: "Place", value: "Lighthouse"}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/StateCell.vue")).default;
            // 插槽平时由 `StatePanel` 给，这里直接画值。
            const bound = defineComponent({name: "StateCellFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, attrs, {default: () => String(attrs.value)})});
            return withRoleplayText(createSubjectFixture<typeof StateCell>(bound as unknown as typeof StateCell, {events: ["save", "revert", "remove"]}));
        },
    }),
    defineLabFixture<typeof CacheMeter>({
        component: "CacheMeter",
        scenes: [
            {id: "used", label: "有用量，收过一次前情", input: {props: {cache: CACHE}}},
            {id: "degraded", label: "前情只留了头一句，没有命中", input: {props: {cache: {last: {...CACHE.last!, input: 7420, cacheRead: 0}, average: 0, epoch: {...CACHE.epoch, degraded: true}}}}},
            {id: "none", label: "还没有用量", input: {props: {cache: {last: null, average: null, epoch: {id: 0, folded: 0, degraded: false}}}}},
            {id: "english", label: "英文界面", input: {props: {cache: CACHE}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CacheMeter>((await import("nbook/plugins/roleplay/web/components/CacheMeter.vue")).default, {frame: "w-full p-4"})),
    }),
    defineLabFixture<typeof CardSandboxFrame>({
        component: "CardSandboxFrame",
        scenes: [
            {id: "desk", label: "一张行动台：读本局、填输入框、掷骰", input: {props: {html: DESK_HTML, title: "守灯人的案头", maxHeight: 560}}},
            {id: "tall", label: "内容很长：到上限以后在里面滚", input: {props: {html: "<p>雾从堤外漫上来。</p>".repeat(40), title: "长文", maxHeight: 240}}},
            {id: "english", label: "英文界面", input: {props: {html: "<h3>Action desk</h3><button>Light the lamp</button>", title: "Action desk"}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/CardSandboxFrame.vue")).default;
            // 场景输入只收 JSON：答卡片的函数在这里补上。
            const bound = defineComponent({name: "CardSandboxFrameFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, {...attrs, call: answerCard})});
            return withRoleplayText(createSubjectFixture<typeof CardSandboxFrame>(bound as unknown as typeof CardSandboxFrame, {frame: "w-full max-w-2xl p-4", events: ["report", "stop"]}));
        },
    }),
    defineLabFixture<typeof CardPlayPanel>({
        component: "CardPlayPanel",
        scenes: [
            {id: "running", label: "运行中：沙箱状态与案头", input: {model: {expanded: true}, props: {view: CARD_FRONTEND, phase: "running", html: DESK_HTML, maxHeight: 460}}},
            {id: "closed", label: "没开：一行入口", input: {model: {expanded: true}, props: {view: {...CARD_FRONTEND, on: false, grants: {}}, phase: "loading"}}},
            {id: "first", label: "首次开启：先问权限", input: {model: {expanded: true}, props: {view: {...CARD_FRONTEND, grants: {}}, phase: "running", html: DESK_HTML, asking: CARD_FRONTEND.wants, maxHeight: 460}}},
            {id: "again", label: "刚点了一处没允许的能力", input: {model: {expanded: true}, props: {view: CARD_FRONTEND, phase: "running", html: DESK_HTML, asking: ["generate"], maxHeight: 460}}},
            {id: "blocked", label: "挡下过越权，收起着", input: {model: {expanded: false}, props: {view: {...CARD_FRONTEND, audit: CARD_AUDIT}, phase: "running", html: DESK_HTML}}},
            {id: "stopped", label: "反复越界，停用了", input: {model: {expanded: true}, props: {view: {...CARD_FRONTEND, audit: CARD_AUDIT}, phase: "stopped"}}},
            {id: "failed", label: "没取到", input: {model: {expanded: true}, props: {view: CARD_FRONTEND, phase: "failed"}}},
            {id: "english", label: "英文界面", input: {model: {expanded: true}, props: {view: {...CARD_FRONTEND, title: "The keeper's desk", grants: {}}, phase: "running", asking: CARD_FRONTEND.wants, maxHeight: 460}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/CardPlayPanel.vue")).default;
            const bound = defineComponent({name: "CardPlayPanelFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, {...attrs, call: answerCard})});
            return withRoleplayText(createSubjectFixture<typeof CardPlayPanel>(bound as unknown as typeof CardPlayPanel, {frame: "w-full max-w-2xl p-4", events: ["open", "close", "decide", "dismiss", "restart", "manage"]}));
        },
    }),
    defineLabFixture<typeof CardPermissions>({
        component: "CardPermissions",
        scenes: [
            {id: "first", label: "首次开启：收得回的先勾上", input: {props: {title: "守灯人的案头", asks: CARD_FRONTEND.wants, slots: ["占一句"]}}},
            {id: "tavern", label: "为酒馆写的卡：一并问兼容", input: {props: {title: "雾港状态栏", asks: ["dice", "vars", "generate"], tavern: true}}},
            {id: "again", label: "刚点出来的一项", input: {props: {title: "守灯人的案头", asks: ["generate"], again: true, slots: ["占一句"]}}},
            {id: "english", label: "英文界面", input: {props: {title: "The keeper's desk", asks: [...CARD_FRONTEND.wants, "services"], tavern: true}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardPermissions>((await import("nbook/plugins/roleplay/web/components/CardPermissions.vue")).default, {frame: "w-full max-w-2xl", events: ["decide", "dismiss"]})),
    }),
    defineLabFixture<typeof CardGrantList>({
        component: "CardGrantList",
        scenes: [
            {id: "mixed", label: "两组，允许了几项", input: {props: {wants: CARD_FRONTEND.wants, grants: CARD_FRONTEND.grants, slots: ["占一句", "夜航日志"]}}},
            {id: "single", label: "只要一项", input: {props: {wants: ["draft"], grants: {}}}},
            {id: "english", label: "英文界面", input: {props: {wants: [...CARD_FRONTEND.wants, "services"], grants: CARD_FRONTEND.grants}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardGrantList>((await import("nbook/plugins/roleplay/web/components/CardGrantList.vue")).default, {class: "w-72", events: ["change"]})),
    }),
    defineLabFixture<typeof CardAudit>({
        component: "CardAudit",
        scenes: [
            {id: "blocked", label: "几种拦截，请模型写过两次", input: {props: {audit: CARD_AUDIT, usage: {calls: 2, input: 412, output: 96}}}},
            {id: "none", label: "还没有挡下什么", input: {props: {audit: CARD_FRONTEND.audit, usage: CARD_FRONTEND.usage}}},
            {id: "english", label: "英文界面", input: {props: {audit: CARD_AUDIT, usage: {calls: 2, input: 412, output: 96}}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardAudit>((await import("nbook/plugins/roleplay/web/components/CardAudit.vue")).default, {class: "w-72"})),
    }),
    defineLabFixture<typeof CardSettings>({
        component: "CardSettings",
        scenes: [
            {id: "on", label: "开着：逐项收回、兼容开关与明细", input: {props: {view: {...CARD_FRONTEND, audit: CARD_AUDIT}}}},
            {id: "off", label: "关着", input: {props: {view: {...CARD_FRONTEND, on: false}}}},
            {id: "english", label: "英文界面", input: {props: {view: {...CARD_FRONTEND, title: "The keeper's desk", compat: true}}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardSettings>((await import("nbook/plugins/roleplay/web/components/CardSettings.vue")).default, {class: "w-72", events: ["toggle", "grant", "compat"]})),
    }),
    defineLabFixture<typeof ImportDialog>({
        component: "ImportDialog",
        scenes: [
            {id: "choose", label: "选文件", input: {props: {state: {step: "choose", error: ""}}}},
            {id: "refused", label: "不是角色卡", input: {props: {state: {step: "choose", error: "这个文件里没有角色卡"}}}},
            {id: "reading", label: "检查中", input: {props: {state: {step: "reading", name: "雾港守灯人.png"}}}},
            {id: "review", label: "检查完：带来的与去掉的", input: {props: {state: {step: "review", preview: PREVIEW, busy: false, error: ""}}}},
            {id: "clean", label: "纯文字卡，没有去掉的", input: {props: {state: {step: "review", preview: {...PREVIEW, report: {...PREVIEW.report, verdict: "text", removed: [], sample: null, emptyOpenings: 0, disabledEntries: 0, regexEntries: [], unknownFields: []}}, busy: false, error: ""}}}},
            {id: "variables", label: "变量脚本的卡：转成了状态变量", input: {props: {state: {step: "review", preview: {...PREVIEW, variables: [{label: "沈砚 · 好感度", initial: "12"}, {label: "沈砚 · 在场", initial: "true"}, {label: "玩家 · 生命", initial: "80"}], report: {...PREVIEW.report, verdict: "heavy"}}, busy: false, error: ""}}}},
            {id: "frontend", label: "带网页的卡：要哪些能力、剥离了什么", input: {props: {state: {step: "review", preview: {...PREVIEW, frontend: {title: "守灯人的案头", capabilities: ["snapshot", "turns", "draft", "vars", "dice", "submit", "generate"], stCompatDetected: false, strippedLinks: 4, strippedScripts: 1, remoteInScripts: 1, assets: 0}}, busy: false, error: ""}}}},
            {id: "failed", label: "没有存下来", input: {props: {state: {step: "review", preview: PREVIEW, busy: false, error: "没有存下来，请再试一次"}}}},
            {id: "english", label: "英文界面", input: {props: {state: {step: "review", preview: PREVIEW, busy: false, error: ""}}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof ImportDialog>((await import("nbook/plugins/roleplay/web/components/ImportDialog.vue")).default, {events: ["close", "confirm"]})),
    }),
    defineLabFixture<typeof StartDialog>({
        component: "StartDialog",
        scenes: [
            {id: "openings", label: "几段开场", input: {props: {detail: DETAIL, count: 2}}},
            {id: "blank", label: "没有开场的卡", input: {props: {detail: {...DETAIL, openings: []}}}},
            {id: "failed", label: "没有存下来", input: {props: {detail: DETAIL, error: "没有存下来，请再试一次"}}},
            {id: "english", label: "英文界面", input: {props: {detail: DETAIL}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof StartDialog>((await import("nbook/plugins/roleplay/web/components/StartDialog.vue")).default, {events: ["close", "confirm"]})),
    }),
    defineLabFixture<typeof HarvestDialog>({
        component: "HarvestDialog",
        scenes: [
            {id: "draft", label: "来源与正文，还没找设定", input: {props: {picks: PICKS, name: "雾港守灯人", target: "星瑕", kinds: KINDS}}},
            {id: "candidates", label: "找到两条设定", input: {props: {picks: PICKS, name: "雾港守灯人", target: "星瑕", kinds: KINDS, candidates: CANDIDATES}}},
            {id: "extracting", label: "正在找设定", input: {props: {picks: PICKS, name: "雾港守灯人", target: "星瑕", kinds: KINDS, extracting: true}}},
            {id: "nothing-found", label: "没找到设定", input: {props: {picks: PICKS, name: "雾港守灯人", target: "星瑕", kinds: KINDS, candidates: []}}},
            {id: "half", label: "章写好了，设定没写进去", input: {props: {picks: PICKS, name: "雾港守灯人", target: "星瑕", kinds: KINDS, candidates: CANDIDATES, chapterDone: true, error: "设定没有写进去：连不上本机服务，请稍后再试"}}},
            {id: "no-project", label: "没有打开作品", input: {props: {picks: PICKS, name: "雾港守灯人", kinds: KINDS}}},
            {id: "empty", label: "还没有采摘", input: {props: {picks: [], name: "", target: "星瑕"}}},
            {id: "english", label: "英文界面", input: {props: {picks: PICKS, name: "Lamplighter", target: "Star Flaw", kinds: KINDS, candidates: CANDIDATES}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof HarvestDialog>((await import("nbook/plugins/roleplay/web/components/HarvestDialog.vue")).default, {events: ["close", "extract", "copy", "confirm"]})),
    }),
    defineLabFixture<typeof RulesDialog>({
        component: "RulesDialog",
        scenes: [
            {id: "rules", label: "预设关了一个，有称呼与自写规则", input: {model: {open: true}, props: {rules: RULES, sample: RICH.text, packs: [...GAME.packs]}}},
            {id: "empty", label: "全是缺省", input: {model: {open: true}, props: {rules: {off: [], aliases: [], custom: []}}}},
            {id: "english", label: "英文界面", input: {model: {open: true}, props: {rules: RULES}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/RulesDialog.vue")).default;
            // 场景输入只收 JSON，两个函数在这里给：存总是成功，试一试原样交回样文。
            const bound = defineComponent({name: "RulesDialogFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, {...attrs, save: async () => true, attempt: async (_rule: unknown, sample: string) => ({text: sample, hits: 0, problem: null})})});
            return withRoleplayText(createSubjectFixture<typeof RulesDialog>(bound as unknown as typeof RulesDialog));
        },
    }),
    defineLabFixture<typeof CardEditor>({
        component: "CardEditor",
        scenes: [
            {id: "edit", label: "编辑一张卡", input: {props: {draft: DRAFT}}},
            {id: "new", label: "从零新建", input: {props: {draft: {name: "", creator: "", tags: [], description: "", personality: "", scenario: "", examples: "", openings: [], entries: []}, fresh: true}}},
            {id: "many", label: "设定太多，没有存下来", input: {props: {draft: {...DRAFT, entries: null}, error: "没有存下来，请再试一次"}}},
            {id: "english", label: "英文界面", input: {props: {draft: DRAFT}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardEditor>((await import("nbook/plugins/roleplay/web/components/CardEditor.vue")).default, {events: ["close", "save"]})),
    }),
    defineLabFixture<typeof CleanedMark>({
        component: "CleanedMark",
        scenes: [
            {id: "found", label: "两类和一条带不进来的正则", input: {props: {count: 4}}},
            {id: "failed", label: "原文件读不到", input: {props: {count: 1}}},
            {id: "english", label: "英文界面", input: {props: {count: 4}}},
        ],
        load: async () => {
            const subject = (await import("nbook/plugins/roleplay/web/components/CleanedMark.vue")).default;
            const bound = defineComponent({name: "CleanedMarkFixture", inheritAttrs: false, setup: (_props, {attrs}) => () => h(subject as Component, {...attrs, load: async () => (attrs["count"] === 1 ? null : CLEANED)})});
            return withRoleplayText(createSubjectFixture<typeof CleanedMark>(bound as unknown as typeof CleanedMark, {frame: "p-4"}));
        },
    }),
    defineLabFixture<typeof NameDialog>({
        component: "NameDialog",
        scenes: [
            {id: "rename", label: "改名", input: {model: {open: true}, props: {name: "雨夜登岸"}}},
            {id: "english", label: "英文界面", input: {model: {open: true}, props: {name: "Rainy landing"}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof NameDialog>((await import("nbook/plugins/roleplay/web/components/NameDialog.vue")).default, {events: ["confirm"]})),
    }),
    defineLabFixture<typeof DeleteDialog>({
        component: "DeleteDialog",
        scenes: [
            {id: "game", label: "删除一局", input: {model: {open: true}, props: {title: "删除“雨夜登岸”？", description: "这一局的全部走向和存档都会删掉，找不回来。"}}},
            {id: "english", label: "英文界面", input: {model: {open: true}, props: {title: "Delete “Rainy landing”?", description: "Every branch and save in this game will be deleted and cannot be recovered."}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof DeleteDialog>((await import("nbook/plugins/roleplay/web/components/DeleteDialog.vue")).default, {events: ["confirm"]})),
    }),
    defineLabFixture<typeof CardCover>({
        component: "CardCover",
        scenes: [
            {id: "seal", label: "没有图：名字的第一个字", input: {props: {card: CARDS[0]!, seal: "round"}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof CardCover>((await import("nbook/plugins/roleplay/web/components/CardCover.vue")).default, {class: "h-full w-full"})),
    }),
    defineLabFixture<typeof TagFilter>({
        component: "TagFilter",
        scenes: [
            {id: "tags", label: "选中一个", input: {model: {modelValue: "志怪"}, props: {tags: ["轻悬疑", "海港", "志怪", "现代"]}}},
            {id: "english", label: "英文界面", input: {model: {modelValue: ""}, props: {tags: ["Mystery", "Harbor"]}}},
        ],
        load: async () => withRoleplayText(createSubjectFixture<typeof TagFilter>((await import("nbook/plugins/roleplay/web/components/TagFilter.vue")).default, {class: "w-full"})),
    }),
];
