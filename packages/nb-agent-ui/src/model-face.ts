/**
 * 一条回复的模型怎么写给人看：日志里记的是当时用的模型引用（`<服务商>/<模型>` 或服务商报回的名字），这里对上宿主此刻给的模型表，
 * 取显示名与服务商图标。表里没有了（模型被删、换了服务商、旧会话）也要写得出来：去掉服务商前缀，写原名。纯函数。
 */

import type {ComposerIcon, ComposerView} from "./types";

export type ModelFace = {readonly label: string; readonly icon: ComposerIcon | null};

export function modelFaceOf(model: string, composer: Pick<ComposerView, "models" | "groups" | "modelKey">): ModelFace {
    const {models} = composer;
    const groups = composer.groups ?? [];
    const cut = model.indexOf("/");
    const prefix = cut < 0 ? null : model.slice(0, cut);
    const sameName = models.filter((item) => item.key.endsWith(`/${model}`) || item.label === model);
    // 几家都有同名模型时，优先此刻选着的那一个；都不是就取第一个，名字是对的。
    const found = models.find((item) => item.key === model) ?? sameName.find((item) => item.key === composer.modelKey) ?? sameName[0];
    const groupId = found?.groupId ?? found?.group ?? prefix;
    return {
        label: found?.label ?? (prefix === null ? model : model.slice(cut + 1)),
        icon: groups.find((group) => group.id === groupId)?.icon ?? null,
    };
}
