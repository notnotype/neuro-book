/**
 * 状态的计算（docs/specs/roleplay/trial.md 输出 26 到 28）：把变化从头折成某一刻的状态、和前一刻比、读记账模型的答案。数值用 `nb-canon` 的
 * 精确十进制加减。纯函数。
 */

import {addExact, exactProblem} from "@notnotype/nb-canon";

import {STATE_NAME_MAX, STATE_TEXT_MAX} from "../shared/state";
import type {ActorView, FieldView, SceneField, StateChange, StateGroup, StateTarget, StateValue, StateView} from "../shared/state";
import type {Game, GameNode} from "./store";

const CHANGES_MAX = 40;
const GROUPS: readonly string[] = ["vital", "number", "item", "relation", "text"];

interface Field {
    readonly group: StateGroup;
    readonly value: StateValue;
    readonly max: number | null;
}
interface Actor {
    present: boolean;
    readonly fields: Map<string, Field>;
}
export interface StageState {
    readonly scene: Record<SceneField, string>;
    readonly cast: Map<string, Actor>;
}

/** 条不越过 0 与上限；物品用完就没了。 */
function put(actor: Actor, key: string, field: Field): void {
    const value = field.group === "vital" && typeof field.value === "number" ? Math.max(0, Math.min(field.value, field.max ?? field.value)) : field.value;
    if (field.group === "item" && typeof value === "number" && value <= 0) actor.fields.delete(key);
    else actor.fields.set(key, {...field, value});
}

export function foldState(changes: Iterable<StateChange>): StageState {
    const state: StageState = {scene: {time: "", place: "", mood: ""}, cast: new Map()};
    const actorOf = (who: string): Actor => {
        let actor = state.cast.get(who);
        if (actor === undefined) state.cast.set(who, (actor = {present: true, fields: new Map()}));
        return actor;
    };
    for (const change of changes) {
        if (change.kind === "scene") state.scene[change.field] = change.value;
        else if (change.kind === "cast") actorOf(change.who).present = change.present;
        else if (change.kind === "drop") state.cast.get(change.who)?.fields.delete(change.key);
        else {
            const actor = actorOf(change.who);
            const before = actor.fields.get(change.key);
            if (change.kind === "set") put(actor, change.key, {group: change.group, value: change.value, max: change.max ?? before?.max ?? null});
            else if (before === undefined) put(actor, change.key, {group: change.group, value: change.amount, max: null});
            else if (typeof before.value === "number") {
                const sum = addExact(before.value, change.amount);
                if (sum !== null) put(actor, change.key, {...before, value: sum});
            }
        }
    }
    return state;
}

/** 一条走向上已经认下的变化。 */
export const settledOn = (path: readonly GameNode[]): StateChange[] => path.flatMap((node) => [...(node.carry ?? []), ...(node.settled ?? [])]);

/** 当前这一段还没认下的：主持这一版带来的，加上用户在这里改的。 */
export function looseAt(game: Game, head: GameNode | undefined): StateChange[] {
    if (head === undefined) return [];
    return [...(head.settled === undefined ? head.pendingState?.changes ?? [] : []), ...(game.headEdits?.[head.id] ?? [])];
}

/**
 * 从当前这一段往下演之前，把它这一版的状态认下来。已经认过的（回到旧的一段再分叉）不改写它：别的走向也从它走过，在这里新改的交给下一段带着。
 */
export function claimHead(game: Game): {readonly game: Game; readonly carry: readonly StateChange[]} {
    const head = game.nodes.find((node) => node.id === game.head);
    if (head === undefined) return {game, carry: []};
    const {[head.id]: _taken, ...rest} = game.headEdits ?? {};
    const passed = head.settled !== undefined || game.nodes.some((node) => node.parent === head.id);
    if (passed) return {game: {...game, headEdits: rest}, carry: looseAt(game, head)};
    return {game: {...game, headEdits: rest, nodes: game.nodes.map((node) => (node === head ? {...node, settled: looseAt(game, head)} : node))}, carry: []};
}

const same = (change: StateChange, target: StateTarget): boolean => {
    if ("field" in target) return change.kind === "scene" && change.field === target.field;
    if ("key" in target) return (change.kind === "set" || change.kind === "add" || change.kind === "drop") && change.who === target.who && change.key === target.key;
    return change.kind === "cast" && change.who === target.who;
};
export const targetOf = (change: StateChange): StateTarget => (change.kind === "scene" ? {field: change.field} : change.kind === "cast" ? {who: change.who} : {who: change.who, key: change.key});
/** 去掉落在这一项上的变化；`whole` 时撤的是这一段才出现的人，连同此人的各项一起去掉。 */
export const dropTarget = (changes: readonly StateChange[], target: StateTarget, whole = false): StateChange[] => changes.filter((change) => !same(change, target) && !(whole && "who" in target && change.kind !== "scene" && change.who === target.who));

const number = (value: unknown): number | null => {
    const read = typeof value === "number" ? value : typeof value === "string" && /^[+-]?\d{1,12}(?:\.\d{1,4})?$/u.test(value.trim()) ? Number(value) : null;
    return read === null || exactProblem(read) !== null ? null : read;
};

/** 收得下的样子；数值超出精确范围、名字是空的都不收。 */
export function soundChange(change: StateChange): StateChange | null {
    if (change.kind === "scene") return {...change, value: change.value.trim()};
    const who = change.who.trim();
    if (who === "") return null;
    if (change.kind === "cast") return {...change, who};
    const key = change.key.trim();
    if (key === "") return null;
    if (change.kind === "drop") return {...change, who, key};
    if (change.kind === "add") return exactProblem(change.amount) === null ? {...change, who, key} : null;
    if (change.max !== undefined && exactProblem(change.max) !== null) return null;
    if (typeof change.value === "number") return exactProblem(change.value) === null ? {...change, who, key} : null;
    const value = change.value.trim();
    return value === "" ? null : {...change, who, key, value};
}

/** 读记账模型的答案：不认识的、写坏的一条条跳过；整个不是一份答案时是 null。 */
export function readChanges(args: unknown): StateChange[] | null {
    if (typeof args !== "object" || args === null || Array.isArray(args)) return null;
    const answer = args as Record<string, unknown>;
    const short = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "");
    const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null) : []);
    const found: (StateChange | null)[] = [];
    for (const field of ["time", "place", "mood"] as const) {
        const value = short(answer[field], STATE_TEXT_MAX);
        if (value !== "") found.push({kind: "scene", field, value});
    }
    for (const item of list(answer.cast)) if (typeof item.present === "boolean") found.push(soundChange({kind: "cast", who: short(item.who, STATE_NAME_MAX), present: item.present}));
    for (const item of list(answer.changes)) {
        const who = short(item.who, STATE_NAME_MAX);
        const key = short(item.key, STATE_NAME_MAX);
        const group = (GROUPS.includes(item.group as string) ? item.group : "text") as StateGroup;
        const value = number(item.value);
        const max = number(item.max);
        if (item.op === "remove") found.push(soundChange({kind: "drop", who, key}));
        else if (item.op === "add") found.push(value === null ? null : soundChange({kind: "add", who, key, group, amount: value}));
        else if (item.op === "set") {
            const text = short(item.value, STATE_TEXT_MAX);
            // 条与数只能是数；物品没写件数就是一件。
            found.push(soundChange({kind: "set", who, key, group: value === null && (group === "vital" || group === "number") ? "text" : group, value: value ?? (group === "item" && text === "" ? 1 : text), ...(max === null || value === null ? {} : {max})}));
        }
    }
    return found.filter((change) => change !== null).slice(0, CHANGES_MAX);
}

/** 写进提示词的样子；什么都没记时是空串。 */
export function stateText(state: StageState): string {
    const present = [...state.cast].filter(([, actor]) => actor.present).map(([who]) => who);
    const shown = (key: string, field: Field): string => (field.group === "item" ? `${key}${typeof field.value === "number" ? `×${field.value}` : `（${field.value}）`}` : `${key} ${field.value}${field.max === null ? "" : `/${field.max}`}`);
    return [
        state.scene.time === "" ? "" : `时间：${state.scene.time}`,
        state.scene.place === "" ? "" : `地点：${state.scene.place}`,
        state.scene.mood === "" ? "" : `气氛：${state.scene.mood}`,
        present.length === 0 ? "" : `在场：${present.join("、")}`,
        ...[...state.cast].filter(([, actor]) => actor.fields.size > 0).map(([who, actor]) => `${who}：${[...actor.fields].map(([key, field]) => shown(key, field)).join("；")}`),
    ].filter((line) => line !== "").join("\n");
}

/** 这一段之后的状态，连同和这一段之前比变了什么。 */
export function compareState(before: StageState, after: StageState): Pick<StateView, "scene" | "cast"> {
    const cell = (field: SceneField) => ({value: after.scene[field], was: after.scene[field] === before.scene[field] ? null : before.scene[field]});
    const cast = [...after.cast].map(([who, actor]): ActorView => {
        const old = before.cast.get(who);
        const fields = [...actor.fields].map(([key, field]): FieldView => {
            const was = old?.fields.get(key);
            return {key, group: field.group, value: field.value, max: field.max, was: was === undefined ? "" : was.value === field.value ? null : was.value};
        });
        const gone = [...(old?.fields ?? [])].filter(([key]) => !actor.fields.has(key)).map(([key, field]): FieldView => ({key, group: field.group, value: null, max: field.max, was: field.value}));
        return {who, present: actor.present, moved: (old?.present ?? false) !== actor.present, fields: [...fields, ...gone]};
    });
    // 在场的排在前面；同样在场的按先后。
    return {scene: {time: cell("time"), place: cell("place"), mood: cell("mood")}, cast: [...cast.filter((actor) => actor.present), ...cast.filter((actor) => !actor.present)]};
}
