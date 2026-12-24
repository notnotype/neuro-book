/**
 * `nbook.roleplay` 的贡献助手（docs/specs/runtime/plugin-api.md 的“作者 API”）：要实现的五个贡献点。只有声明的两个（`ruleset`、
 * `regexRules`）是顶层贡献，写法在 `roleplay/shared/points`。
 */

import {ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_WIDGETS_POINT} from "nbook/plugins/roleplay/shared/points";
import type {CardServicesDeclaration, CardServicesImplementation, ContextContributorDeclaration, ContextContributorImplementation, DiceProviderDeclaration, DiceProviderImplementation, StageWidgetDeclaration, StageWidgetImplementation, TurnHooksDeclaration, TurnHooksImplementation} from "nbook/plugins/roleplay/shared/points";

import {bound, contributionId} from "./plugin";
import type {BoundImplementation, ContributionHelper, PluginBuilder, ShortNameRule} from "./plugin";

export interface RoleplayHelper<Point extends string, Id extends string, Declaration, Implementation, Where extends "anywhere" | "browser" = "anywhere"> extends ContributionHelper<Point, Id, Declaration> {
    readonly where: Where;
    implement(implementation: Implementation): BoundImplementation<Point, Id>;
}

const helper = <Declaration, Implementation>() => <const Point extends string, const Where extends "anywhere" | "browser">(point: Point, noun: string, where: Where) =>
    <const Id extends string, const Name extends string>(plugin: PluginBuilder<Id>, options: Declaration & {readonly name: Name} & ShortNameRule<Name>): RoleplayHelper<Point, `${Id}.${Name}`, Declaration, Implementation, Where> => {
        const {name, ...declaration} = options as Declaration & {readonly name: Name};
        const id = contributionId(plugin.id, name, noun);
        return {id, contribution: {capability: point, id, declaration: declaration as Declaration}, where, activationEvents: [], implement: (implementation) => bound(point, id, implementation)};
    };

/** 给主持补一段资料；写进服务端入口，入口通常写 `activationEvents: ["onStartup"]`。 */
export const contextContributor = helper<ContextContributorDeclaration, ContextContributorImplementation>()(ROLEPLAY_CONTEXT_POINT, "扮演资料", "anywhere");
/** 一轮里的几个时机；写进服务端入口。 */
export const turnHooks = helper<TurnHooksDeclaration, TurnHooksImplementation>()(ROLEPLAY_HOOKS_POINT, "扮演时机", "anywhere");
/** 骰子的来源与判法；写进服务端入口。 */
export const diceProvider = helper<DiceProviderDeclaration, DiceProviderImplementation>()(ROLEPLAY_DICE_POINT, "骰子来源", "anywhere");
/** 开放给卡片界面调用的方法；只有写明 `cardCallable: true` 的调得到。写进服务端入口。 */
export const cardServices = helper<CardServicesDeclaration, CardServicesImplementation>()(ROLEPLAY_CARD_SERVICES_POINT, "卡片服务", "anywhere");
/** 舞台上的一块界面；写进浏览器入口。 */
export const stageWidget = helper<StageWidgetDeclaration, StageWidgetImplementation>()(ROLEPLAY_WIDGETS_POINT, "舞台界面", "browser");
