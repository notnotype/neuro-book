/**
 * 别的插件贡献到舞台上的界面（`roleplay.stageWidgets`，docs/specs/roleplay/trial.md 输出 32）：收到就取组件，取不到只记诊断；贡献方停了
 * 就从界面上消失。
 */

import {markRaw, shallowRef} from "vue";
import type {Component, ShallowRef} from "vue";

import type {ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {GameView} from "../shared/contracts";
import type {StageWidgetContext, StageWidgetDeclaration, StageWidgetImplementation} from "../shared/points";

export interface StageWidget {
    readonly id: string;
    readonly placement: StageWidgetDeclaration["placement"];
    readonly title: StageWidgetDeclaration["title"];
    readonly order: number;
    readonly component: Component;
}

export interface StageWidgets {
    readonly widgets: ShallowRef<readonly StageWidget[]>;
    readonly receiver: ContributionReceiver<StageWidgetDeclaration, StageWidgetImplementation>;
}

export function createStageWidgets(report: (message: string) => void): StageWidgets {
    const widgets = shallowRef<readonly StageWidget[]>([]);
    /** 此刻有效的那一次交付：取组件的途中撤回、换新的，晚到的结果不算。 */
    const live = new Map<string, object>();
    return {
        widgets,
        receiver: {
            published: (handle) => {
                live.set(handle.id, handle);
                const {placement, title, order} = handle.declaration;
                void (async () => handle.implementation().load())().then((component) => {
                    if (live.get(handle.id) !== handle) return;
                    widgets.value = [...widgets.value.filter((item) => item.id !== handle.id), {id: handle.id, placement, title, order: order ?? 100, component: markRaw(component as Component)}].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
                }, (error: unknown) => report(`widget ${handle.id} failed to load: ${String(error)}`));
            },
            revoke: (handle) => {
                if (live.get(handle.id) !== handle) return;
                live.delete(handle.id);
                widgets.value = widgets.value.filter((item) => item.id !== handle.id);
            },
        },
    };
}

export const widgetContext = (game: GameView): StageWidgetContext => ({game: game.id, name: game.name, player: game.player.name, rounds: game.rounds, vars: Object.fromEntries(game.state.vars.flatMap((item) => (item.type === "derived" || item.value === null ? [] : [[item.key, item.value]])))});
