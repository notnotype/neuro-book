/**
 * 扮演界面在工作台里的四个宿主：舞台页、卡库、右侧岛与弹窗层。每个宿主只把 `desk` 里的状态折成零件的属性、把零件的事件接回去；
 * 零件本身不碰 store。弹窗单独一层，舞台没挂载时（IDE 布局里只开着卡库）导入与收拢照样能用。
 */

import {computed, defineComponent, Fragment, h, Teleport} from "vue";
import type {Component, PropType} from "vue";

import {ENTRY_KINDS} from "nbook/plugins/canon/shared/contracts";
import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import SceneActionStrip from "nbook/ui/menus/SceneActionStrip.vue";
import {useSceneStageActions} from "nbook/ui/menus/scene-actions";

import type {CardReport} from "../shared/card-client";
import type {CardDraft, CardGrants, CardSummary, GameSummary, Mode, Player, SaveView} from "../shared/contracts";
import {ROLEPLAY_SCENE_ID} from "../shared/scenes";
import type {CustomRule, Rules} from "../shared/rules";
import type {StateChange, StateTarget} from "../shared/state";
import CardEditor from "./components/CardEditor.vue";
import CardPlayPanel from "./components/CardPlayPanel.vue";
import CardShelf from "./components/CardShelf.vue";
import DeleteDialog from "./components/DeleteDialog.vue";
import HarvestDialog from "./components/HarvestDialog.vue";
import ImportDialog from "./components/ImportDialog.vue";
import LibraryRail from "./components/LibraryRail.vue";
import LoreIsland from "./components/LoreIsland.vue";
import NameDialog from "./components/NameDialog.vue";
import RoleplayStage from "./components/RoleplayStage.vue";
import RulesDialog from "./components/RulesDialog.vue";
import StartDialog from "./components/StartDialog.vue";
import {errorText} from "./desk";
import type {Desk, IslandTab, RetryMode} from "./desk";
import type {BookOutcome} from "./book";
import type {HarvestPlan} from "./draft";
import type {CardFile} from "./http";
import {ST_COMPAT} from "./sandbox/st-compat";
import {useRoleplayText} from "./text";

const viewProps = {context: {type: Object as PropType<ViewContext>, required: false}} as const;
const KINDS: readonly string[] = [ENTRY_KINDS.person, ENTRY_KINDS.place, ENTRY_KINDS.item, ENTRY_KINDS.organization, ENTRY_KINDS.species];

export function stageHost(desk: Desk): Component {
    const {store} = desk;
    return defineComponent({
        name: "RoleplayStageHost",
        inheritAttrs: false,
        setup() {
            const text = useRoleplayText();
            const stageActions = useSceneStageActions(ROLEPLAY_SCENE_ID);
            return () => {
                const actions = stageActions.actions.value;
                const actionSlot = (divider: boolean) => (actions.length > 0
                    ? {"scene-actions": () => h(SceneActionStrip, {actions, divider, onRun: stageActions.run})}
                    : {});
                const game = store.game.value;
                if (store.page.value === "shelf" || game === null) return h(CardShelf, {
                    library: store.library.value,
                    error: store.libraryError.value,
                    current: game?.card.id ?? null,
                    playing: game !== null,
                    onImport: () => store.openImport(),
                    onCreate: () => store.openCreate(),
                    onEdit: (card: string) => void store.openEdit(card),
                    onBack: () => {
                        store.page.value = "stage";
                    },
                    onStart: (card: string) => void store.openStart(card),
                    onResume: (id: string) => void store.openGame(id),
                    onDelete: (card: CardSummary) => desk.ask({kind: "delete-card", card, games: gamesOf(desk, card.id)}),
                    onRetry: () => void store.reload(),
                }, actionSlot(true));
                const problem = game.model.problem;
                return h(RoleplayStage, {
                    game,
                    nodes: store.nodes.value,
                    earlier: store.earlier.value,
                    streaming: store.streaming.value,
                    compose: desk.compose.value,
                    as: desk.as.value,
                    sending: desk.sending.value,
                    failure: game.failure === null ? "" : errorText(text, game.failure.code),
                    widgets: desk.widgets.value,
                    problem: problem === null ? "" : errorText(text, problem),
                    cleaned: () => store.cardCleaned(game.card.id),
                    "onUpdate:compose": (value: string) => {
                        desk.compose.value = value;
                    },
                    "onUpdate:as": (value: "user" | "director") => {
                        desk.as.value = value;
                    },
                    onSend: () => void desk.send(),
                    onProceed: () => void store.act((remote, id) => remote.proceed({game: id})),
                    onStop: () => void store.act((remote, id) => remote.stop({game: id})),
                    onTurn: (node: string) => void store.act((remote, id) => remote.turnTo({game: id, node})),
                    onRetry: (node: string, hint: string, mode?: RetryMode) => void store.act((remote, id) => remote.retry({game: id, node, ...(hint === "" ? {} : {hint}), ...(mode === undefined ? {} : {mode})})),
                    onRollCheck: () => void store.act((remote, id) => remote.rollCheck({game: id})),
                    onSkipCheck: () => void store.act((remote, id) => remote.skipCheck({game: id})),
                    onFork: (node: string) => void store.act((remote, id) => remote.goTo({game: id, node})),
                    onPick: (node: string, picked: boolean) => void store.act((remote, id) => remote.pick({game: id, node, picked})),
                    onRewrite: (node: string, value: string) => void store.act((remote, id) => remote.rewrite({game: id, node, text: value})),
                    onEarlier: () => void store.showEarlier(),
                    onShelf: () => store.showShelf(),
                    onLore: () => desk.showLore(),
                    onModels: () => desk.openModels(),
                    onClearPicks: () => void store.act((remote, id) => remote.clearPicks({game: id})),
                    onHarvest: () => void store.openHarvest(),
                }, {
                    card: ({maxHeight}: {readonly maxHeight: number}) => cardPanel(desk, maxHeight),
                    ...actionSlot(false),
                });
            };
        },
    });
}

function cardPanel(desk: Desk, maxHeight: number) {
    const {card, store} = desk;
    const view = card.view.value;
    if (view === null) return null;
    return h(CardPlayPanel, {
        // 一局一块：换局就从头开始。
        key: store.game.value?.id ?? "",
        view, maxHeight,
        phase: card.phase.value,
        html: card.html.value,
        compat: view.compat ? ST_COMPAT : "",
        seed: card.seed.value,
        run: card.run.value,
        revision: card.revision.value,
        asking: card.asking.value,
        expanded: card.expanded.value,
        call: card.call,
        onOpen: () => card.open(),
        onClose: () => card.close(),
        "onUpdate:expanded": (value: boolean) => {
            card.expanded.value = value;
        },
        onDecide: (grants: CardGrants, compat: boolean) => card.setGrants(grants, compat),
        onDismiss: () => card.dismiss(),
        onRestart: () => card.restart(),
        onReport: (items: CardReport[]) => card.report(items),
        onStop: () => card.stopped(),
        onManage: () => desk.showLore(),
    });
}

const gamesOf = (desk: Desk, card: string): number => desk.store.library.value?.games.filter((game) => game.cardId === card).length ?? 0;

export function libraryHost(desk: Desk): Component {
    const {store} = desk;
    return defineComponent({
        name: "RoleplayLibraryHost",
        props: viewProps,
        setup(props) {
            const head = props.context === undefined ? null : viewHeadOf(props.context);
            const text = useRoleplayText();
            const rail = () => h(LibraryRail, {
                library: store.library.value,
                error: store.libraryError.value,
                current: store.game.value?.id ?? null,
                shelfOpen: store.page.value === "shelf",
                actionsAt: head?.slots.value?.end ?? null,
                onRetry: () => void store.reload(),
                onImport: () => store.openImport(),
                onCreate: () => store.openCreate(),
                onEditCard: (card: string) => void store.openEdit(card),
                onStart: (card: string) => void store.openStart(card),
                onOpen: (game: string) => void store.openGame(game).then(() => desk.showStage()),
                onRename: (game: GameSummary) => desk.ask({kind: "rename-game", game}),
                onDeleteGame: (game: GameSummary) => desk.ask({kind: "delete-game", game}),
                onDeleteCard: (card: CardSummary) => desk.ask({kind: "delete-card", card, games: gamesOf(desk, card.id)}),
                onOpenShelf: () => {
                    store.showShelf();
                    desk.showStage();
                },
            });
            // 接管了标题区的视图自己写标题。
            return () => {
                const title = head?.slots.value?.title;
                return title !== undefined ? h(Fragment, [h(Teleport, {to: title as never}, text("views.library.title")), rail()]) : rail();
            };
        },
    });
}

export function radarHost(desk: Desk): Component {
    const {store} = desk;
    return defineComponent({
        name: "RoleplayRadarHost",
        props: viewProps,
        setup(props) {
            const head = props.context === undefined ? null : viewHeadOf(props.context);
            const text = useRoleplayText();
            return () => h(LoreIsland, {
                tab: desk.islandTab.value,
                game: store.game.value,
                project: desk.project,
                widgets: desk.widgets.value,
                stateProblem: errorText(text, store.game.value?.state.code || "unknown"),
                tabsAt: head?.slots.value?.title ?? null,
                "onUpdate:tab": (value: IslandTab) => {
                    desk.islandTab.value = value;
                },
                onEdit: (change: StateChange) => void store.act((remote, id) => remote.editState({game: id, change})),
                onRevert: (target: StateTarget) => void store.act((remote, id) => remote.revertState({game: id, target})),
                onResettle: () => void store.act((remote, id) => remote.resettle({game: id})),
                onAuto: (on: boolean) => void store.act((remote, id) => remote.setAutoState({game: id, on})),
                onUnpick: (node: string) => void store.act((remote, id) => remote.pick({game: id, node, picked: false})),
                onHarvest: () => void store.openHarvest(),
                onSwitch: (entry: string, state: "on" | "off" | null) => void store.act((remote, id) => remote.switchLore({game: id, entry, state})),
                onUseProject: (on: boolean) => void store.act((remote, id) => remote.useProject({game: id, project: on ? desk.project?.id ?? null : null})),
                onSave: (name: string) => void store.act((remote, id) => remote.save({game: id, name})),
                onLoad: (node: string) => void store.act((remote, id) => remote.goTo({game: id, node})),
                onRename: (save: SaveView) => desk.ask({kind: "rename-save", save}),
                onDelete: (save: SaveView) => desk.ask({kind: "delete-save", save}),
                onMode: (mode: Mode) => void store.act((remote, id) => remote.setMode({game: id, mode})),
                onRuleset: (ruleset: string | null) => void store.act((remote, id) => remote.setRuleset({game: id, ruleset})),
                onCard: (on: boolean) => (on ? desk.card.open() : desk.card.close()),
                onCardGrant: (grants: CardGrants) => desk.card.setGrants(grants),
                onCardCompat: (on: boolean) => desk.card.setCompat(on),
                onRules: () => {
                    desk.rulesOpen.value = true;
                },
            });
        },
    });
}

export function dialogsHost(desk: Desk): Component {
    const {store} = desk;
    return defineComponent({
        name: "RoleplayDialogsHost",
        inheritAttrs: false,
        setup() {
            const text = useRoleplayText();
            const importing = computed(() => {
                const state = store.importing.value;
                return state === null || state.step === "reading" || state.error === "" ? state : {...state, error: errorText(text, state.error)};
            });
            const close = (): void => {
                desk.prompt.value = null;
            };
            const confirmImport = async (): Promise<void> => {
                const card = await store.confirmImport();
                if (card === null) return;
                desk.showStage();
                await store.openStart(card);
            };
            const saveCard = async (draft: CardDraft): Promise<void> => {
                const card = await store.confirmEdit(draft);
                if (card === null) return;
                desk.showStage();
                await store.openStart(card);
            };
            const harvested = async (plan: HarvestPlan): Promise<void> => {
                const title = desk.project?.title ?? "";
                const outcome = await store.confirmHarvest(plan);
                if (outcome === null) return;
                const failures = failuresOf(outcome);
                if (failures.length > 0) {
                    harvestError(failures.join(" "));
                    return;
                }
                const parts = [...(plan.chapter === null ? [] : [text("harvest.partChapter")]), ...(plan.entries.length === 0 ? [] : [text("harvest.partLore", {count: plan.entries.length})])];
                desk.notify(text("harvest.written", {title, parts: parts.join(text("harvest.joiner"))}), "success");
            };
            const failuresOf = (outcome: BookOutcome): string[] => [
                ...(outcome.chapter === null || outcome.chapter.ok ? [] : ["file" in outcome.chapter ? text("harvest.chapterEmpty", {file: outcome.chapter.file, code: outcome.chapter.code}) : text("harvest.chapterFailed", {reason: errorText(text, outcome.chapter.code)})]),
                ...(outcome.lore === null || outcome.lore.ok ? [] : [text("harvest.loreFailed", {reason: errorText(text, outcome.lore.code)})]),
            ];
            const harvestError = (message: string): void => {
                const state = store.harvest.value;
                if (state !== null) store.harvest.value = {...state, message};
            };
            const copy = async (value: string): Promise<void> => {
                const ok = await desk.copy(value);
                desk.notify(ok ? text("harvest.copied") : text("errors.unknown", {code: "clipboard"}), ok ? "success" : "error");
            };

            const rulesDialog = () => {
                const game = store.game.value;
                if (game === null) return null;
                return h(RulesDialog, {
                    // 一局一份规则：换局就是另一个窗口。
                    key: `rules:${game.id}`,
                    open: desk.rulesOpen.value,
                    rules: game.rules,
                    packs: game.packs,
                    sample: game.nodes.findLast((node) => node.kind === "host" || node.kind === "opening")?.text ?? "",
                    save: (rules: Rules) => store.act((remote, id) => remote.setRules({game: id, rules})),
                    attempt: (rule: Pick<CustomRule, "pattern" | "replace" | "ignoreCase">, sample: string) => store.tryRule(rule, sample),
                    "onUpdate:open": (open: boolean) => {
                        desk.rulesOpen.value = open;
                    },
                });
            };

            const promptDialog = () => {
                const ask = desk.prompt.value;
                if (ask === null) return null;
                if (ask.kind === "rename-game" || ask.kind === "rename-save") return h(NameDialog, {
                    open: true,
                    name: ask.kind === "rename-game" ? ask.game.name : ask.save.name,
                    "onUpdate:open": (open: boolean) => {
                        if (!open) close();
                    },
                    onConfirm: (name: string) => {
                        close();
                        if (ask.kind === "rename-game") void store.renameGame(ask.game.id, name);
                        else void store.act((remote, id) => remote.renameSave({game: id, save: ask.save.id, name}));
                    },
                });
                const words = ask.kind === "delete-card" ? {title: text("confirm.deleteCardTitle", {name: ask.card.name}), description: text("confirm.deleteCardText", {count: ask.games})}
                    : ask.kind === "delete-game" ? {title: text("confirm.deleteGameTitle", {name: ask.game.name}), description: text("confirm.deleteGameText")}
                        : {title: text("confirm.deleteSaveTitle", {name: ask.save.name}), description: text("confirm.deleteSaveText")};
                return h(DeleteDialog, {
                    ...words,
                    open: true,
                    "onUpdate:open": (open: boolean) => {
                        if (!open) close();
                    },
                    onConfirm: () => {
                        if (ask.kind === "delete-card") void store.deleteCard(ask.card.id);
                        else if (ask.kind === "delete-game") void store.deleteGame(ask.game.id);
                        else void store.act((remote, id) => remote.deleteSave({game: id, save: ask.save.id}));
                    },
                });
            };

            return () => {
                const start = store.starting.value;
                const editing = store.editing.value;
                const harvest = store.harvest.value;
                return [
                    importing.value === null ? null : h(ImportDialog, {
                        key: "import",
                        state: importing.value,
                        onClose: () => store.closeImport(),
                        onFile: (file: CardFile) => void store.readCard(file),
                        onConfirm: () => void confirmImport(),
                    }),
                    editing === null ? null : h(CardEditor, {
                        key: `edit:${editing.card ?? ""}`,
                        draft: editing.draft,
                        fresh: editing.card === null,
                        busy: editing.busy,
                        error: editing.error === "" ? "" : errorText(text, editing.error),
                        onClose: () => store.closeEdit(),
                        onSave: (draft: CardDraft) => void saveCard(draft),
                    }),
                    start === null ? null : h(StartDialog, {
                        key: `start:${start.detail.card.id}`,
                        detail: start.detail,
                        count: start.count,
                        busy: start.busy,
                        error: start.error === "" ? "" : errorText(text, start.error),
                        onClose: () => store.closeStart(),
                        onConfirm: (input: {opening: number | null; name: string; player: Player}) => void store.confirmStart(input).then(() => desk.showStage()),
                    }),
                    harvest === null ? null : h(HarvestDialog, {
                        key: "harvest",
                        picks: harvest.picks,
                        name: harvest.name,
                        candidates: harvest.candidates,
                        kinds: KINDS,
                        target: desk.project?.title ?? "",
                        extracting: harvest.extracting,
                        busy: harvest.busy,
                        error: harvest.message !== "" ? harvest.message : harvest.error === "" ? "" : errorText(text, harvest.error),
                        chapterDone: harvest.chapterDone,
                        loreDone: harvest.loreDone,
                        onClose: () => store.closeHarvest(),
                        onExtract: (nodes: string[]) => void store.extract(nodes),
                        onCopy: (value: string) => void copy(value),
                        onConfirm: (plan: HarvestPlan) => void harvested(plan),
                    }),
                    rulesDialog(),
                    promptDialog(),
                ];
            };
        },
    });
}
