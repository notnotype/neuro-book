/**
 * 一个窗口的扮演界面共用的东西：store 之外，还有没发出去的话、右侧岛停在哪页、正在问的删除与改名，以及把失败码换成文字。
 * 舞台、左栏、右侧岛与弹窗是工作台各自挂载的四块，都从这一份读。
 */

import {computed, ref, shallowRef} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {BoundText} from "nbook/shared/use-plugin-text";

import zhCN from "../locales/zh-CN.json";
import type {CardSummary, GameSummary, SaveView} from "../shared/contracts";
import type {RoleplayStore} from "./store";
import type {StageWidget} from "./widgets";

export type RoleplayText = BoundText<typeof zhCN>;

export type Prompt =
    | {readonly kind: "delete-card"; readonly card: CardSummary; readonly games: number}
    | {readonly kind: "delete-game"; readonly game: GameSummary}
    | {readonly kind: "delete-save"; readonly save: SaveView}
    | {readonly kind: "rename-game"; readonly game: GameSummary}
    | {readonly kind: "rename-save"; readonly save: SaveView};

/** 重来时只换写法，还是重新推演。 */
export type RetryMode = "restyle" | "resimulate";
export type IslandTab = "now" | "lore" | "saves";

export interface Desk {
    readonly store: RoleplayStore;
    readonly project: {readonly id: string; readonly title: string} | null;
    /** 别的插件贡献的界面。 */
    readonly widgets: Readonly<ShallowRef<readonly StageWidget[]>>;
    readonly islandTab: Ref<IslandTab>;
    readonly prompt: ShallowRef<Prompt | null>;
    /** 规则窗口开着。 */
    readonly rulesOpen: Ref<boolean>;
    readonly as: Ref<"user" | "director">;
    readonly compose: Ref<string>;
    readonly sending: Ref<boolean>;
    send(): Promise<void>;
    ask(prompt: Prompt): void;
    showLore(): void;
    openModels(): void;
    /** 舞台不在眼前（IDE 布局）时把它打开；场景里它总在。 */
    showStage(): void;
    copy(text: string): Promise<boolean>;
    notify(message: string, tone?: "success" | "error"): void;
}

export interface DeskPorts {
    readonly showLore: () => void;
    readonly openModels: () => void;
    readonly showStage: () => void;
    readonly copy: (text: string) => Promise<boolean>;
    readonly notify: (message: string, tone?: "success" | "error") => void;
}

export function createDesk(store: RoleplayStore, project: Desk["project"], ports: DeskPorts, widgets: Desk["widgets"] = shallowRef([])): Desk {
    /** 每局各留一份没发出去的话，换局再回来还在。 */
    const drafts = ref<Readonly<Record<string, string>>>({});
    const as = ref<"user" | "director">("user");
    const sending = ref(false);
    const islandTab = ref<IslandTab>("now");
    const prompt = shallowRef<Prompt | null>(null);
    const draftOf = (game: string): string => drafts.value[game] ?? "";
    const setDraft = (game: string, value: string): void => {
        drafts.value = {...drafts.value, [game]: value};
    };
    return {
        ...ports,
        store,
        project,
        widgets,
        as,
        sending,
        islandTab,
        prompt,
        rulesOpen: ref(false),
        compose: computed({
            get: () => draftOf(store.game.value?.id ?? ""),
            set: (value) => setDraft(store.game.value?.id ?? "", value),
        }),
        async send() {
            const game = store.game.value?.id;
            if (game === undefined || sending.value) return;
            const said = draftOf(game);
            if (said.trim() === "") return;
            sending.value = true;
            const ok = await store.act((remote, id) => remote.say({game: id, as: as.value, text: said}));
            sending.value = false;
            // 等回应时又接着写了的留着。
            if (ok && draftOf(game) === said) setDraft(game, "");
        },
        ask(next) {
            prompt.value = next;
        },
        showLore() {
            islandTab.value = "lore";
            ports.showLore();
        },
    };
}

const known: ReadonlySet<string> = new Set(Object.keys(zhCN.errors));
/** 失败码换成一句话；不认识的把码写出来，用户能照着报。 */
export const errorText = (text: RoleplayText, code: string): string => (code !== "unknown" && known.has(code) ? text(`errors.${code}` as "errors.busy") : text("errors.unknown", {code}));
