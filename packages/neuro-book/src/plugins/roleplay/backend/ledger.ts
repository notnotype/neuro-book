/**
 * 一局的骰子记录（docs/specs/roleplay/trial.md 输出 30）：掷出的每一次按先后记一条，连同校验值。校验值用这一局自己的密钥算，密钥只在局的
 * 文件里、不交给窗口、插件与模型，所以模型编的点数、事后改过的记录都对不上。纯函数，随机由调用方给。
 */

import {createHmac, randomBytes, randomUUID, timingSafeEqual} from "node:crypto";

import type {DiceResult} from "../shared/dice";
import type {Roll, Visibility} from "../shared/rules";
import type {Game, RollRecord} from "./store";

export interface RollInput {
    readonly result: DiceResult;
    readonly roller: string;
    readonly visibility: Visibility;
    readonly at: number;
}

type Payload = Omit<RollRecord, "hash">;

/** 按写死的次序排成一行再算：以后加字段要加在末尾，不然旧记录都对不上。 */
const sign = (secret: string, {rollId, gameId, seq, rollerId, expr, rawDice, total, outcome, visibility, timestamp, dropped, bonus, against}: Payload): string =>
    createHmac("sha256", Buffer.from(secret, "hex")).update(JSON.stringify([rollId, gameId, seq, rollerId, expr, rawDice, total, outcome, visibility, timestamp, dropped, bonus, against])).digest("hex");

/** 记一次；没有密钥的局（旧局、还没掷过的）在这时生成。 */
export function recordRoll(game: Game, {result, roller, visibility, at}: RollInput): {readonly game: Game; readonly roll: Roll & {readonly id: string}; readonly record: RollRecord} {
    const secret = game.secret ?? randomBytes(32).toString("hex");
    const payload: Payload = {
        rollId: randomUUID(), gameId: game.id, seq: (game.rolls?.at(-1)?.seq ?? 0) + 1, rollerId: roller, expr: result.text, rawDice: result.dice, dropped: result.dropped,
        bonus: result.bonus, total: result.total, against: result.against, outcome: result.outcome, visibility, timestamp: at,
    };
    const record: RollRecord = {...payload, hash: sign(secret, payload)};
    return {game: {...game, secret, rolls: [...(game.rolls ?? []), record]}, roll: rollOf(record), record};
}

/** 放进一段里的样子：和缺省一样的几项不写。 */
function rollOf(record: RollRecord): Roll & {readonly id: string} {
    return {
        text: record.expr, dice: [...record.rawDice], bonus: record.bonus, total: record.total, id: record.rollId, hash: record.hash,
        ...(record.dropped.length === 0 ? {} : {dropped: [...record.dropped]}),
        ...(record.against === null ? {} : {against: record.against}),
        ...(record.outcome === null ? {} : {outcome: record.outcome}),
        ...(record.visibility === "public" ? {} : {visibility: record.visibility}),
    };
}

export function verifyRecord(game: Game, id: string): boolean {
    const record = game.rolls?.find((item) => item.rollId === id);
    if (record === undefined || game.secret === undefined || record.gameId !== game.id) return false;
    const {hash, ...payload} = record;
    const wanted = Buffer.from(sign(game.secret, payload), "hex");
    const got = Buffer.from(hash, "hex");
    return got.length === wanted.length && timingSafeEqual(got, wanted);
}

/** 段里写着的骰子和记录对得上。没有编号的是旧局的，无从核对，当作对。 */
export function rollSound(game: Game, roll: Roll): boolean {
    if (roll.id === undefined) return true;
    const record = game.rolls?.find((item) => item.rollId === roll.id);
    return record !== undefined && verifyRecord(game, roll.id) && record.hash === roll.hash && record.total === roll.total && record.expr === roll.text && record.rawDice.join() === roll.dice.join() && record.outcome === (roll.outcome ?? null);
}

/** 给窗口的样子：玩家不该知道的不交出去，界面再怎么写也漏不了。 */
export function rollsForPlayer(game: Game, rolls: readonly Roll[]): Roll[] {
    return rolls.filter((roll) => roll.visibility !== "dm_only").map((roll) => {
        const forged = rollSound(game, roll) ? {} : {forged: true};
        return roll.visibility === "blind" ? {text: roll.text, dice: [], bonus: 0, total: 0, visibility: roll.visibility, ...(roll.id === undefined ? {} : {id: roll.id}), ...forged} : {...roll, ...forged};
    });
}
