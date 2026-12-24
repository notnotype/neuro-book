/**
 * 内置的两份规则包（docs/specs/roleplay/trial.md 输出 31）：和第三方的走同一个贡献点。文字是给推演看的中文说明，随局抄走。
 */

import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";

import {ruleset} from "./points";
import type {RulesetDeclaration} from "./points";
import {roleplayText} from "./text";

export const D20_RULESET = "nbook.roleplay.d20";
export const INVESTIGATOR_RULESET = "nbook.roleplay.investigator";

export const BUILTIN_RULESETS: readonly ContributionDeclaration<RulesetDeclaration>[] = [
    ruleset(D20_RULESET, {
        title: roleplayText("rulesets.d20.title"),
        description: roleplayText("rulesets.d20.description"),
        order: 10,
        dice: "1d20",
        guidance: `检定用二十面骰：掷 1d20 加上相关的调整，达到难度就成功。
- 难度：容易 8，普通 12，困难 16，极难 20。
- 形势有利写 2d20kh1，不利写 2d20kl1；有人对着干用 vs，例如 1d20+3 vs 1d20+2。
- 只在结果不确定、而且成败都有意思时才要检定。
- 受伤减生命，费力减体力；休息过才回。`,
        spec: {
            vars: [
                {key: "生命", label: "生命", type: "number", initial: 20, min: 0, max: 20, display: "gauge", note: "受伤减，治疗加"},
                {key: "体力", label: "体力", type: "number", initial: 10, min: 0, max: 10, display: "gauge", note: "奔跑、搏斗减，休息加"},
                {key: "灵感", label: "灵感", type: "number", initial: 0, min: 0, max: 5, display: "counter", note: "扮演出彩时加一"},
            ],
            derived: [{key: "伤势", label: "伤势", expr: "生命 <= 0 ? \"倒下\" : 生命 <= 5 ? \"重伤\" : 生命 < 20 ? \"带伤\" : \"无伤\"", display: "tag"}],
            triggers: [
                {id: "倒下", when: "生命 <= 0", event: "玩家的人物已经倒下，站不起来，也做不了需要力气的事。"},
                {id: "脱力", when: "体力 <= 2 && 生命 > 0", event: "玩家的人物快没力气了，动作发沉，跑不快也打不久。"},
            ],
        },
    }),
    ruleset(INVESTIGATOR_RULESET, {
        title: roleplayText("rulesets.investigator.title"),
        description: roleplayText("rulesets.investigator.description"),
        order: 20,
        dice: "1d100<=50",
        guidance: `检定用百分骰：掷出的数不超过目标值就成功，写成 1d100<=目标值。
- 目标值按人物会不会：外行 25，会一点 50，拿手 70。
- 形势有利写 1d100b1<=目标值，不利写 1d100p1<=目标值。
- 找线索、看人说谎、撑住不慌都可以要检定；一眼就能看见的东西不用。
- 见到可怕的事减理智，查明一件事线索加一。`,
        spec: {
            vars: [
                {key: "生命", label: "生命", type: "number", initial: 12, min: 0, max: 12, display: "gauge", note: "受伤减"},
                {key: "理智", label: "理智", type: "number", initial: 60, min: 0, max: 99, display: "gauge", note: "见到可怕的事减"},
                {key: "线索", label: "线索", type: "number", initial: 0, min: 0, max: 99, display: "counter", note: "查明一件事加一"},
            ],
            derived: [{key: "心神", label: "心神", expr: "理智 < 20 ? \"濒临崩溃\" : 理智 < 40 ? \"惊惶\" : \"镇定\"", display: "tag"}],
            triggers: [
                {id: "崩溃", when: "理智 < 20", event: "玩家的人物快撑不住了：会听错声音、看错影子，手在抖。"},
                {id: "倒下", when: "生命 <= 0", event: "玩家的人物已经倒下，失去知觉。"},
            ],
        },
    }),
];
