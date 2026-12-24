/** 卡片界面的样本：自造的重前端卡，经真实的读卡得到清洗过的页面；答它的是一份写死的局。 */

import {readCard} from "@notnotype/nb-tavern-card";
import {FRONTEND_CARD} from "@notnotype/nb-tavern-card/samples";

import type {CardAnswer, CardSnapshot} from "nbook/plugins/roleplay/shared/card-client";

const read = readCard(new TextEncoder().encode(JSON.stringify(FRONTEND_CARD)));
export const DESK_HTML = read.ok ? read.card.frontend?.entry ?? "" : "";

const SNAPSHOT: CardSnapshot = {
    game: {name: "雨夜登岸", card: "守灯人手札", player: "林砚", rounds: 3},
    turn: {node: "n-4", place: 1, siblings: 1, settled: false, busy: false},
    scene: {time: "入夜，钟响第七下", place: "旧灯塔二层", mood: "雾压得很低"},
    cast: [{who: "林砚", present: true, fields: []}],
    vars: {"灯油": 7, "体力": 8},
    turns: [],
    grants: ["draft", "dice", "vars"],
};
export async function answerCard(method: string): Promise<CardAnswer> {
    if (method === "getSnapshot") return {ok: true, value: SNAPSHOT};
    if (method === "rollDice") return {ok: true, value: {id: "r", expr: "1d20+2>=12", dice: [14], total: 16, outcome: "success"}};
    if (method === "patchVars") return {ok: true, value: SNAPSHOT.vars};
    if (method === "generateScoped") return {ok: false, kind: "PermissionDenied", message: "没有允许额外生成"};
    return {ok: true, value: null};
}
