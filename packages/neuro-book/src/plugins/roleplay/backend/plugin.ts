/** `nbook.roleplay` 的服务端入口（docs/specs/roleplay/trial.md）：数据在状态根的 `roleplay/` 下，第一次用到才读。 */

import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {clockKey, stateRootKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {roleplayContract} from "../shared/contracts";
import {cardServicesPoint, contextPoint, dicePoint, hooksPoint, ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_REGEX_POINT, ROLEPLAY_RULESETS_POINT, roleplayKey, rulesetsPoint} from "../shared/points";
import {checkedRegexPoint, Extensions} from "./extensions";
import {createRoleplayRoutes} from "./routes";
import {runRule} from "./rules";
import {RoleplayService} from "./service";
import {RoleplayStore} from "./store";
import type {Report} from "./store";
import {worldReader} from "./world-notes";

export const roleplayBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [cardServicesPoint, contextPoint, dicePoint, hooksPoint, checkedRegexPoint, rulesetsPoint],
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: stateRootKey}, {key: clockKey}, {key: modelsKey, required: false}],
        provides: [roleplayKey],
        remoteProvides: [roleplayContract],
        receives: [ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_REGEX_POINT, ROLEPLAY_RULESETS_POINT],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const report: Report = (code, message, data) => {
                diagnostics.record({level: "warn", event: `roleplay.${code}`, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
            };
            const models = await context.services.resolve(modelsKey);
            const store = new RoleplayStore(join(context.services.require(stateRootKey).path, "roleplay"), report);
            const clock = context.services.require(clockKey);
            const extensions = new Extensions(clock, report);
            const service = new RoleplayService({
                store,
                clock,
                extensions,
                port: models.status === "resolved" ? models.instance.port() : null,
                world: worldReader(context.remote, report),
                report,
                roll: extensions.face,
            });
            context.onStop(() => service.close());
            return {
                receivers: extensions.receivers(),
                services: [provideService(roleplayKey, {
                    roll: (input) => service.roll(input),
                    verify: (game, roll) => service.verifyRoll(game, roll),
                    variables: (game) => service.variables(game),
                })],
                remote: [provideRemote(roleplayContract, () => ({
                    methods: {
                        library: () => service.library(),
                        card: ({card}) => service.card(card),
                        cardText: ({card}) => service.cardText(card),
                        createCard: ({draft}) => service.createCard(draft),
                        updateCard: ({card, draft}) => service.updateCard(card, draft),
                        cardCleaned: ({card}) => service.cardCleaned(card),
                        confirmImport: ({token}) => service.confirmImport(token),
                        discardImport: ({token}) => {
                            service.imports.take(token);
                            return {ok: true as const, value: {}};
                        },
                        deleteCard: ({card}) => service.deleteCard(card),
                        start: (input) => service.start(input),
                        renameGame: ({game, name}) => service.renameGame(game, name),
                        deleteGame: ({game}) => service.deleteGame(game),
                        game: ({game, before}) => service.game(game, before),
                        say: ({game, as, text}) => service.say(game, as, text),
                        proceed: ({game}) => service.proceed(game),
                        retry: ({game, node, hint, mode}) => service.retry(game, node, hint, mode),
                        rollCheck: ({game}) => service.rollCheck(game),
                        skipCheck: ({game}) => service.skipCheck(game),
                        setMode: ({game, mode}) => service.setMode(game, mode),
                        rewrite: ({game, node, text}) => service.rewrite(game, node, text),
                        turnTo: ({game, node}) => service.turnTo(game, node),
                        goTo: ({game, node}) => service.goTo(game, node),
                        stop: ({game}) => service.stop(game),
                        save: ({game, name}) => service.save(game, name),
                        renameSave: ({game, save, name}) => service.renameSave(game, save, name),
                        deleteSave: ({game, save}) => service.deleteSave(game, save),
                        pick: ({game, node, picked}) => service.pick(game, node, picked),
                        picks: ({game}) => service.picks(game),
                        clearPicks: ({game}) => service.clearPicks(game),
                        switchLore: ({game, entry, state}) => service.switchLore(game, entry, state),
                        useProject: ({game, project}) => service.useProject(game, project),
                        setRules: ({game, rules}) => service.setRules(game, rules),
                        setRuleset: ({game, ruleset}) => service.setRuleset(game, ruleset),
                        editState: ({game, change}) => service.editState(game, change),
                        revertState: ({game, target}) => service.revertState(game, target),
                        resettle: ({game}) => service.resettle(game),
                        setAutoState: ({game, on}) => service.setAutoState(game, on),
                        tryRule:({sample, ...rule}) => ({ok: true as const, value: runRule(sample, rule)}),
                        setFrontend: ({game, ...change}) => service.setFrontend(game, change),
                        cardCall: async ({game, method, params, gesture}) => ({ok: true as const, value: await service.cards.call(game, method, params, gesture)}),
                        cardReport: async ({game, items}) => {
                            await service.cards.report(game, items);
                            return {ok: true as const, value: {}};
                        },
                        extract: ({game, nodes}, call) => service.extract(game, nodes, call.signal),
                    },
                    events: {
                        changed: {
                            subscribe(_filter, sink, call) {
                                if (call.signal.aborted) return;
                                const stop = service.onChanged((game) => sink.next({game}));
                                call.signal.addEventListener("abort", stop, {once: true});
                            },
                        },
                        streaming: {
                            subscribe({game}, sink, call) {
                                if (call.signal.aborted) return;
                                const stop = service.onStreaming((id, text) => {
                                    if (id === game) sink.next({text});
                                });
                                call.signal.addEventListener("abort", stop, {once: true});
                            },
                        },
                    },
                }))],
                contributions: {
                    [HTTP_ROUTES_POINT]: {[descriptor.id]: createRoleplayRoutes({
                        imports: service.imports,
                        coverFile: async (card) => {
                            await store.load();
                            return store.coverFile(card);
                        },
                        frontendFile: async (card) => {
                            await store.load();
                            return store.frontendFile(card);
                        },
                    })},
                },
            };
        },
    })],
};
