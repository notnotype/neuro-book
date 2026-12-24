/**
 * SDK 的 `nbook.roleplay` 子路径（docs/specs/roleplay/trial.md 输出 31、32）：给扮演带资料、清洗规则、规则包、骰子、一轮里的时机与舞台
 * 界面的助手，以及服务 `roleplayKey`。两端都能用，不带 Vue：舞台界面的 `load` 由作者自己取组件。
 * 转出的是叶子 `roleplay/shared/points`，不是 `roleplay/shared/contracts`：窗口用的远程合同与读卡的包不是作者的公开面。规则同 `index.ts`：
 * 每一项都是兼容范围内的承诺；声明的字段以后加要走宿主特性。
 */

export {cardServices, contextContributor, diceProvider, stageWidget, turnHooks} from "./roleplay-helpers";
export type {RoleplayHelper} from "./roleplay-helpers";
export {regexRules, ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_REGEX_POINT, ROLEPLAY_RULESETS_POINT, ROLEPLAY_WIDGETS_POINT, roleplayKey, ruleset} from "nbook/plugins/roleplay/shared/points";
export type {CardErrorKind, CardGrant, CardRoll, CardSnapshot, CardSnapshotField, CardTheme, CardTurnEvent, NBCardClient, VarOp} from "nbook/plugins/roleplay/shared/card-client";
export type {
    CardServicesDeclaration,
    CardServicesImplementation,
    ContextContributorDeclaration,
    ContextContributorImplementation,
    ContextInput,
    DiceProviderDeclaration,
    DiceProviderImplementation,
    RegexRulesDeclaration,
    RoleplayApi,
    RollFacts,
    RulesetDeclaration,
    StageWidgetContext,
    StageWidgetDeclaration,
    StageWidgetImplementation,
    TurnHooksDeclaration,
    TurnHooksImplementation,
} from "nbook/plugins/roleplay/shared/points";
