/**
 * 状态的计算（docs/specs/roleplay/trial.md 输出 26 到 28）：把变化从头折成某一刻的状态、和前一刻比、读记账模型的答案。数值用 `nb-canon` 的
 * 精确十进制加减；规则变量按这一局的定义收类型与范围，不在定义里的不算。纯函数。
 */

import {addExact, exactProblem} from "@notnotype/nb-canon";

import {KNOWING, SECRECY, SECRET_TEXT_MAX, STATE_NAME_MAX, STATE_TEXT_MAX} from "../shared/state";
import type {VarOp} from "../shared/card-client";
import type {ActorView, FieldView, Knowing, SceneField, Secrecy, SecretView, StateChange, StateGroup, StateTarget, StateValue, StateView, VarView} from "../shared/state";
import {coerceVar, deriveVars, displayOf, initialVars, NO_VARS, VAR_KEY_MAX} from "../shared/vars";
import type {VarDef, VarSpec, VarValue} from "../shared/vars";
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
interface Secret {
    text: string;
    level: Secrecy;
    readonly known: Map<string, {readonly state: Knowing; readonly belief: string}>;
}
export interface StageState {
    readonly scene: Record<SceneField, string>;
    readonly cast: Map<string, Actor>;
    readonly vars: Map<string, VarValue>;
    readonly secrets: Map<string, Secret>;
}

/** 条不越过 0 与上限；物品用完就没了。 */
function put(actor: Actor, key: string, field: Field): void {
    const value = field.group === "vital" && typeof field.value === "number" ? Math.max(0, Math.min(field.value, field.max ?? field.value)) : field.value;
    if (field.group === "item" && typeof value === "number" && value <= 0) actor.fields.delete(key);
    else actor.fields.set(key, {...field, value});
}

export function foldState(changes: Iterable<StateChange>, spec: VarSpec = NO_VARS): StageState {
    const state: StageState = {scene: {time: "", place: "", mood: ""}, cast: new Map(), vars: initialVars(spec), secrets: new Map()};
    const defs = new Map(spec.vars.map((def) => [def.key, def]));
    const putVar = (key: string, next: (def: VarDef, before: VarValue) => unknown): void => {
        const def = defs.get(key);
        const value = def === undefined ? null : coerceVar(def, next(def, state.vars.get(key) ?? def.initial));
        if (value !== null) state.vars.set(key, value);
    };
    const actorOf = (who: string): Actor => {
        let actor = state.cast.get(who);
        if (actor === undefined) state.cast.set(who, (actor = {present: true, fields: new Map()}));
        return actor;
    };
    for (const change of changes) {
        if (change.kind === "scene") state.scene[change.field] = change.value;
        else if (change.kind === "cast") actorOf(change.who).present = change.present;
        else if (change.kind === "var") putVar(change.var, () => change.value);
        else if (change.kind === "varAdd") putVar(change.var, (_def, before) => (typeof before === "number" ? addExact(before, change.amount) : null));
        else if (change.kind === "secret") {
            const known = state.secrets.get(change.secret)?.known ?? new Map();
            state.secrets.set(change.secret, {text: change.text, level: change.level, known});
        } else if (change.kind === "secretDrop") state.secrets.delete(change.secret);
        else if (change.kind === "know") state.secrets.get(change.secret)?.known.set(change.who, {state: change.state, belief: change.state === "believes_false" ? change.belief ?? "" : ""});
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

/** 当前这一段还没认下的：主持这一版带来的，用户在这里改的，再加上卡片界面改的（用户改一个变量时会撤掉卡片改它的那几条）。 */
export function looseAt(game: Game, head: GameNode | undefined): StateChange[] {
    if (head === undefined) return [];
    const own = head.settled === undefined ? head.pendingState : undefined;
    return [...(own?.changes ?? []), ...(game.headEdits?.[head.id] ?? []), ...(own?.card ?? [])];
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
    if ("var" in target) return (change.kind === "var" || change.kind === "varAdd") && change.var === target.var;
    if ("secret" in target) {
        if (!("secret" in change) || change.secret !== target.secret) return false;
        return !("who" in target) || (change.kind === "know" && change.who === target.who);
    }
    if ("field" in target) return change.kind === "scene" && change.field === target.field;
    if ("key" in target) return (change.kind === "set" || change.kind === "add" || change.kind === "drop") && change.who === target.who && change.key === target.key;
    return change.kind === "cast" && change.who === target.who;
};
export function targetOf(change: StateChange): StateTarget {
    if (change.kind === "scene") return {field: change.field};
    if (change.kind === "var" || change.kind === "varAdd") return {var: change.var};
    if (change.kind === "know") return {secret: change.secret, who: change.who};
    if (change.kind === "secret" || change.kind === "secretDrop") return {secret: change.secret};
    return change.kind === "cast" ? {who: change.who} : {who: change.who, key: change.key};
}
/** 去掉落在这一项上的变化；`whole` 时撤的是这一段才出现的人，连同此人的各项一起去掉。 */
export const dropTarget = (changes: readonly StateChange[], target: StateTarget, whole = false): StateChange[] => changes.filter((change) => !same(change, target) && !(whole && "who" in target && "who" in change && change.who === target.who));

/** 用户改一项时换掉这一段里旧的改动。改一条秘密的内容不动谁知道它，也留在原来的位置：谁知道的那几条要排在它后面才算数。 */
export function replaceEdit(edits: readonly StateChange[], change: StateChange): StateChange[] {
    if (change.kind !== "secret") return [...dropTarget(edits, targetOf(change)), change];
    const at = edits.findIndex((old) => old.kind === "secret" && old.secret === change.secret);
    return at < 0 ? [...edits, change] : edits.with(at, change);
}

/**
 * 卡片界面改几个变量：有一条不对就一条都不改。加减先按此刻的值夹进范围，再记成实际变了多少，以后重记正文带来的变化时两边都算数。
 * 不对时交回一句话。
 */
export function patchCard(before: readonly StateChange[], now: ReadonlyMap<string, VarValue>, ops: readonly VarOp[], spec: VarSpec): {readonly card: StateChange[]; readonly vars: Map<string, VarValue>} | string {
    const vars = new Map(now);
    let card = [...before];
    for (const {op, key, value} of ops) {
        const def = spec.vars.find((item) => item.key === key);
        if (def === undefined) return `没有变量 ${key.slice(0, 40)}`;
        const from = vars.get(key) ?? def.initial;
        const sum = op === "set" ? value : typeof from === "number" ? addExact(from, value) : null;
        const next = sum === null ? null : coerceVar(def, sum);
        if (next === null) return `变量 ${key.slice(0, 40)} 不收这个值`;
        vars.set(key, next);
        const last = card.findLast((change) => (change.kind === "var" || change.kind === "varAdd") && change.var === key);
        card = dropTarget(card, {var: key});
        if (op === "set" || last?.kind === "var") card.push({kind: "var", var: key, value: next});
        else {
            const amount = addExact(addExact(next as number, -(from as number)) ?? 0, last?.kind === "varAdd" ? last.amount : 0) ?? 0;
            if (amount !== 0) card.push({kind: "varAdd", var: key, amount});
        }
    }
    return {card, vars};
}

const number = (value: unknown): number | null => {
    const read = typeof value === "number" ? value : typeof value === "string" && /^[+-]?\d{1,12}(?:\.\d{1,4})?$/u.test(value.trim()) ? Number(value) : null;
    return read === null || exactProblem(read) !== null ? null : read;
};

/** 收得下的样子；数值超出精确范围、名字是空的都不收。 */
export function soundChange(change: StateChange): StateChange | null {
    if (change.kind === "scene") return {...change, value: change.value.trim()};
    if (change.kind === "var") return change.var.trim() === "" || (typeof change.value === "number" && exactProblem(change.value) !== null) ? null : change;
    if (change.kind === "varAdd") return change.var.trim() === "" || exactProblem(change.amount) !== null ? null : change;
    if ("secret" in change) {
        const secret = change.secret.trim();
        if (secret === "") return null;
        if (change.kind !== "know") return change.kind === "secret" ? {...change, secret, text: change.text.trim()} : {...change, secret};
        const knower = change.who.trim();
        return knower === "" ? null : {...change, secret, who: knower};
    }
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

export const short = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "");
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** 读模型改的规则变量：没有的变量、类型不对的值跳过；范围在折算时夹。 */
export function readVarChanges(value: unknown, spec: VarSpec): StateChange[] {
    return list(value).flatMap((item): StateChange[] => {
        const key = short(item["key"], VAR_KEY_MAX);
        const def = spec.vars.find((one) => one.key === key);
        if (def === undefined) return [];
        if (item["op"] === "add") {
            const amount = number(item["value"]);
            return def.type !== "number" || amount === null ? [] : [{kind: "varAdd", var: key, amount}];
        }
        const next = item["op"] === "set" ? coerceVar(def, item["value"]) : null;
        return next === null ? [] : [{kind: "var", var: key, value: next}];
    }).slice(0, CHANGES_MAX);
}

/** 读模型记的秘密与谁知道：新秘密要有内容，不写保密程度的按保密算；秘密排在前面，模型先写了谁知道也算数。 */
export function readKnowledge(value: unknown): StateChange[] {
    return list(value).flatMap((item): StateChange[] => {
        const secret = short(item["title"], STATE_NAME_MAX);
        if (secret === "") return [];
        if (item["op"] === "secret") {
            const text = short(item["text"], SECRET_TEXT_MAX);
            return text === "" ? [] : [{kind: "secret", secret, text, level: SECRECY.find((level) => level === item["level"]) ?? "secret"}];
        }
        const who = short(item["who"], STATE_NAME_MAX);
        const state = KNOWING.find((one) => one === item["state"]);
        if (item["op"] !== "know" || who === "" || state === undefined) return [];
        const belief = short(item["belief"], STATE_TEXT_MAX);
        return [{kind: "know", secret, who, state, ...(state === "believes_false" && belief !== "" ? {belief} : {})}];
    }).sort((a, b) => Number(b.kind === "secret") - Number(a.kind === "secret")).slice(0, CHANGES_MAX);
}

/** 读记账模型的答案：不认识的、写坏的一条条跳过；整个不是一份答案时是 null。 */
export function readChanges(args: unknown, spec: VarSpec = NO_VARS): StateChange[] | null {
    if (!isRecord(args)) return null;
    const answer = args;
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
    return [...found.filter((change) => change !== null).slice(0, CHANGES_MAX), ...readVarChanges(answer["vars"], spec), ...readKnowledge(answer["knowledge"])];
}

const varText = (value: VarValue): string => (value === true ? "是" : value === false ? "否" : String(value));

/** 几处变化写成一行行的话。 */
export function changesText(changes: readonly StateChange[]): string {
    const signed = (amount: number): string => (amount < 0 ? String(amount) : `+${amount}`);
    return changes.map((change): string => {
        switch (change.kind) {
            case "scene": return `${{time: "时间", place: "地点", mood: "气氛"}[change.field]}：${change.value}`;
            case "cast": return `${change.who}${change.present ? "来了" : "走了"}`;
            case "set": return `${change.who}的${change.key}：${change.value}`;
            case "add": return `${change.who}的${change.key} ${signed(change.amount)}`;
            case "drop": return `${change.who}没有${change.key}了`;
            case "var": return `${change.var}：${varText(change.value)}`;
            case "varAdd": return `${change.var} ${signed(change.amount)}`;
            case "secret": return `秘密“${change.secret}”`;
            case "secretDrop": return `秘密“${change.secret}”不再算秘密`;
            case "know": return `${change.who}${{knows: "知道了", believes_false: "误信了", unaware: "不知道"}[change.state]}“${change.secret}”`;
        }
    }).join("\n");
}

/** 有哪些规则变量、各能是什么、什么时候变：给要改它们的模型看。 */
export const varGuide = (spec: VarSpec): string => spec.vars.map((def) => {
    const range = def.type === "number" ? `数${def.min === undefined ? "" : `，至少 ${def.min}`}${def.max === undefined ? "" : `，至多 ${def.max}`}` : def.type === "boolean" ? "true 或 false" : def.type === "enum" ? def.options.join("、") : "文字";
    return `${def.key}${def.label === def.key ? "" : `（${def.label}）`}：${range}${def.note === undefined ? "" : `；${def.note}`}`;
}).join("\n");

/** 写进提示词的样子；什么都没记时是空串。 */
export function stateText(state: StageState, spec: VarSpec = NO_VARS): string {
    const present = [...state.cast].filter(([, actor]) => actor.present).map(([who]) => who);
    const shown = (key: string, field: Field): string => (field.group === "item" ? `${key}${typeof field.value === "number" ? `×${field.value}` : `（${field.value}）`}` : `${key} ${field.value}${field.max === null ? "" : `/${field.max}`}`);
    const numbers = [
        ...spec.vars.map((def) => `${def.label} ${varText(state.vars.get(def.key) ?? def.initial)}${def.type === "number" && def.max !== undefined ? `/${def.max}` : ""}`),
        ...deriveVars(spec, state.vars).derived.flatMap((item) => (item.value === null ? [] : [`${item.label} ${varText(item.value)}`])),
    ];
    return [
        state.scene.time === "" ? "" : `时间：${state.scene.time}`,
        state.scene.place === "" ? "" : `地点：${state.scene.place}`,
        state.scene.mood === "" ? "" : `气氛：${state.scene.mood}`,
        present.length === 0 ? "" : `在场：${present.join("、")}`,
        numbers.length === 0 ? "" : `规则变量：${numbers.join("；")}`,
        ...[...state.cast].filter(([, actor]) => actor.fields.size > 0).map(([who, actor]) => `${who}：${[...actor.fields].map(([key, field]) => shown(key, field)).join("；")}`),
    ].filter((line) => line !== "").join("\n");
}

/** 这一段之后的状态，连同和这一段之前比变了什么。 */
export function compareState(before: StageState, after: StageState, spec: VarSpec, player: string): Pick<StateView, "scene" | "cast" | "vars" | "secrets"> {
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
    return {scene: {time: cell("time"), place: cell("place"), mood: cell("mood")}, cast: [...cast.filter((actor) => actor.present), ...cast.filter((actor) => !actor.present)], vars: varsView(before, after, spec), secrets: secretsView(before, after, player)};
}

function varsView(before: StageState, after: StageState, spec: VarSpec): VarView[] {
    const changed = (was: VarValue | null, value: VarValue | null): VarValue | null => (was === value ? null : was);
    const old = deriveVars(spec, before.vars).derived;
    return [
        ...spec.vars.map((def): VarView => {
            const value = after.vars.get(def.key) ?? def.initial;
            return {key: def.key, label: def.label, type: def.type, display: displayOf(def), value, was: changed(before.vars.get(def.key) ?? def.initial, value), min: def.type === "number" ? def.min ?? null : null, max: def.type === "number" ? def.max ?? null : null, options: def.type === "enum" ? [...def.options] : []};
        }),
        ...deriveVars(spec, after.vars).derived.map((item, index): VarView => ({key: item.key, label: item.label, type: "derived", display: item.display, value: item.value, was: changed(old[index]!.value, item.value), min: null, max: null, options: []})),
    ];
}

function secretsView(before: StageState, after: StageState, player: string): SecretView[] {
    return [...after.secrets].map(([title, secret]): SecretView => {
        const old = before.secrets.get(title);
        const people = [...new Set([player, ...after.cast.keys(), ...secret.known.keys()])];
        return {title, text: secret.text, level: secret.level, changed: old === undefined || old.text !== secret.text || old.level !== secret.level, people: people.map((who) => {
            const {state, belief} = secret.known.get(who) ?? {state: "unaware", belief: ""};
            const was = old?.known.get(who)?.state ?? "unaware";
            return {who, state, belief, was: was === state ? null : was};
        })};
    });
}

const LEVELS: Readonly<Record<Secrecy, string>> = {common: "常识", trade: "行内", secret: "保密", topSecret: "绝密"};
/**
 * 本场景的知情约束：在场的人各知道什么。给主持时，绝密的不写内容，它就没法说漏；推演要按真相安排，看得到全部。
 */
export function knowledgeText(state: StageState, player: string, audience: "narrator" | "arbiter"): string {
    const present = [...new Set([player, ...[...state.cast].filter(([, actor]) => actor.present).map(([who]) => who)])];
    return [...state.secrets].filter(([, secret]) => secret.level !== "common").map(([title, secret]) => {
        const by = (wanted: Knowing): string[] => present.filter((who) => (secret.known.get(who)?.state ?? "unaware") === wanted);
        const misled = by("believes_false").map((who) => {
            const belief = secret.known.get(who)?.belief ?? "";
            return belief === "" ? who : `${who}（以为：${belief}）`;
        });
        const hidden = audience === "narrator" && secret.level === "topSecret";
        return [
            `“${title}”（${LEVELS[secret.level]}）${hidden ? "：内容不给你。知道的人只能露出神态与回避，不说破" : `：${secret.text}`}`,
            ...([["知道的", by("knows")], ["误信的", misled], ["不知道的", by("unaware")]] as const).filter(([, who]) => who.length > 0).map(([label, who]) => `  ${label}：${who.join("、")}`),
        ].join("\n");
    }).join("\n");
}
