/**
 * bot 记录（docs/specs/bots/bots.md 输出 6 与“副作用与数据”）：`nbook.bots` 的插件存储里一条应用级记录，存全部 bot。存储没有列举接口，
 * 所以不按 bot 分条。记录格式版本 1：读不懂（损坏、版本不认识）时不改写，由调用方写 `bots.record-unreadable`。
 *
 * 记录逐项核对：存储只认到“一组”，每一项在这里核对，读不懂的一项只让那个 bot 不能用。写入在原样的数据上改自己那一项，没认的字段与别的
 * 项都不动。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {BOT_ID, BOT_ID_PATTERN} from "../shared/contracts";

const RecordFields = {
    id: Type.String({pattern: BOT_ID_PATTERN}),
    name: Type.String(),
    preset: Type.String(),
    profile: Type.String(),
    createdAt: Type.Integer(),
};
/** 建出来的一个 bot 的记录；创建凭据里的记录用它核对，不收别的字段。 */
export const BotRecordSchema = Type.Object(RecordFields, {additionalProperties: false});
/** 存着的一项：多出来的字段不算读不懂（以后的版本加的）。 */
const StoredBotSchema = Type.Object({...RecordFields, runtime: Type.Optional(Type.Object({kind: Type.String()}, {additionalProperties: true}))}, {additionalProperties: true});

export type BotRecord = Static<typeof BotRecordSchema> & {
    /** 这一项不能用的原因：读不懂，或带着这个版本不认识的 `runtime`。能用的没有它。 */
    readonly problem?: "record-invalid" | "unsupported-runtime";
};

type StoredBots = {bots: unknown[]};
export const BOTS_RECORD = defineRecord({key: "bots", scope: "user", locality: "shared", version: 1, schema: Type.Object({bots: Type.Array(Type.Unknown())})});

/**
 * `invalid`：读不懂的各项的说明，连同 id（读不出为 null）。有 id 读不出的项时，列表不是全部的 bot：不能据它判断某个 bot 已经不在。
 */
export type ReadBots =
    | {readonly ok: true; readonly bots: readonly BotRecord[]; readonly invalid?: readonly {readonly id: string | null; readonly detail: string}[]}
    | {readonly ok: false; readonly unreadable: boolean; readonly detail: string};

/**
 * `rename`、`setProfile` 的结果：`changed` 为假是与存着的相同、没有写。`storage-failed` 的 `current`：写入结果不确定之后重读到的、存着的值
 * （与要改的不同），重读失败或读不到这个 bot 时没有。
 */
export type StoredChange = {readonly ok: true; readonly changed: boolean} | {readonly ok: false; readonly code: "unknown-bot"} | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string; readonly current?: string};

/** `update` 的 `change` 抛它们来不写（存储的合同：`change` 抛错时以同一个错误失败、不写入）。 */
class Unchanged extends Error {}
class BotMissing extends Error {}
class BotInvalid extends Error {}

const rawId = (item: unknown): string | null => {
    const id = typeof item === "object" && item !== null ? (item as {id?: unknown}).id : undefined;
    return typeof id === "string" && BOT_ID.test(id) ? id : null;
};

/** 一项读成 bot；id 读不出为 null。 */
function parseBot(item: unknown): BotRecord | null {
    const id = rawId(item);
    if (id === null) return null;
    if (Value.Check(StoredBotSchema, item)) {
        const {name, preset, profile, createdAt, runtime} = item;
        return {id, name, preset, profile, createdAt, ...(runtime === undefined ? {} : {problem: "unsupported-runtime" as const})};
    }
    const raw = item as Readonly<Record<string, unknown>>;
    const text = (value: unknown, fallback: string): string => (typeof value === "string" && value !== "" ? value : fallback);
    return {id, name: text(raw.name, id), preset: text(raw.preset, ""), profile: text(raw.profile, ""), createdAt: Number.isSafeInteger(raw.createdAt) ? raw.createdAt as number : 0, problem: "record-invalid"};
}

/** 一项都认不出 id 时整条按读不懂算：当成没有 bot 会去建缺省的，把原来的盖在后面。 */
function parseBots(items: readonly unknown[]): ReadBots {
    const bots: BotRecord[] = [];
    const invalid: {id: string | null; detail: string}[] = [];
    for (const item of items) {
        const bot = parseBot(item);
        if (bot === null) invalid.push({id: null, detail: "an item without a readable bot id"});
        else {
            bots.push(bot);
            if (bot.problem === "record-invalid") invalid.push({id: bot.id, detail: `the record of bot ${bot.id} is malformed`});
        }
    }
    if (items.length > 0 && bots.length === 0) return {ok: false, unreadable: true, detail: "corrupt: no item has a readable bot id"};
    return invalid.length === 0 ? {ok: true, bots} : {ok: true, bots, invalid};
}

export class BotStore {
    private constructor(private readonly handle: RecordHandle<StoredBots>) {}

    static async open(storage: StorageService): Promise<BotStore | {readonly detail: string}> {
        const opened = await storage.open(BOTS_RECORD);
        return opened.ok ? new BotStore(opened.handle) : {detail: `${opened.code}: ${opened.detail}`};
    }

    /** `unreadable`：记录在但读不懂（损坏、版本不认识）；别的失败是读不了（存储出错）。两种都不当成没有 bot。 */
    async read(): Promise<ReadBots> {
        const snapshot = await this.handle.read();
        switch (snapshot.status) {
            case "missing":
                return {ok: true, bots: []};
            case "ok":
                return parseBots(snapshot.value.bots);
            case "error":
                return {ok: false, unreadable: false, detail: `${snapshot.code}: ${snapshot.detail}`};
            default:
                return {ok: false, unreadable: true, detail: `${snapshot.status}: ${snapshot.detail}`};
        }
    }

    /**
     * 加一个 bot，同 id 已有时不动。写入结果不确定（`unknown-outcome`）时以重读为准（bots.md 输出 5 的“再读回确认”）。交回写下之后的全部
     * 记录。
     */
    async add(bot: BotRecord): Promise<ReadBots> {
        const updated = await this.handle.update((current) => (current?.bots.some((item) => rawId(item) === bot.id) === true ? current : {bots: [...(current?.bots ?? []), bot]}));
        if (!updated.ok && updated.code !== "unknown-outcome") return {ok: false, unreadable: updated.code === "corrupt" || updated.code === "unsupported-version", detail: `${updated.code}: ${updated.detail}`};
        const read = await this.read();
        if (read.ok && !read.bots.some((item) => item.id === bot.id)) return {ok: false, unreadable: false, detail: `bot ${bot.id} 的记录写下后读不回来`};
        return read;
    }

    /** 改名字（bots.md 输出 10、13）。`name` 已经按名字的规则核对过。 */
    rename(botId: string, name: string): Promise<StoredChange> {
        return this.#change(botId, "name", name);
    }

    /** 换岗位（bots.md 输出 27）。`profile` 能不能用由调用方核对。 */
    setProfile(botId: string, profile: string): Promise<StoredChange> {
        return this.#change(botId, "profile", profile);
    }

    /**
     * 改一个 bot 的一个字段：条件保存，别人先写了就重读重算（存储的 `update`，至多 5 次），所以几处同时改时后写下的赢。与存着的相同时
     * 不写。写入结果不确定（`unknown-outcome`）时以重读为准。读不懂的一项不改写。
     */
    async #change(botId: string, field: "name" | "profile", value: string): Promise<StoredChange> {
        let updated;
        try {
            updated = await this.handle.update((current) => {
                const bot = parseBot(current?.bots.find((item) => rawId(item) === botId));
                if (current === null || bot === null) throw new BotMissing();
                if (bot.problem === "record-invalid") throw new BotInvalid();
                if (bot[field] === value) throw new Unchanged();
                return {bots: current.bots.map((item) => (rawId(item) === botId ? {...(item as Record<string, unknown>), [field]: value} : item))};
            });
        } catch (error) {
            if (error instanceof Unchanged) return {ok: true, changed: false};
            if (error instanceof BotMissing) return {ok: false, code: "unknown-bot"};
            if (error instanceof BotInvalid) return {ok: false, code: "storage-failed", detail: `bot ${botId} 的记录读不懂，不改写`};
            throw error;
        }
        if (updated.ok) return {ok: true, changed: true};
        if (updated.code !== "unknown-outcome") return {ok: false, code: "storage-failed", detail: `${updated.code}: ${updated.detail}`};
        const read = await this.read();
        if (!read.ok) return {ok: false, code: "storage-failed", detail: read.detail};
        const current = read.bots.find((item) => item.id === botId)?.[field];
        if (current === value) return {ok: true, changed: true};
        return {ok: false, code: "storage-failed", detail: `${updated.code}: ${updated.detail}`, ...(current === undefined ? {} : {current})};
    }

    /**
     * 从记录里删掉一个 bot（bots.md 输出 23 的第 6 步与启动时的收拾）：条件保存，同 `rename`。本来就没有它算删掉了（启动时接着上次的做）。
     * 写入结果不确定（`unknown-outcome`）时以重读为准。
     */
    async remove(botId: string): Promise<{readonly ok: true} | {readonly ok: false; readonly detail: string}> {
        let updated;
        try {
            updated = await this.handle.update((current) => {
                if (current === null || !current.bots.some((item) => rawId(item) === botId)) throw new BotMissing();
                return {bots: current.bots.filter((item) => rawId(item) !== botId)};
            });
        } catch (error) {
            if (error instanceof BotMissing) return {ok: true};
            throw error;
        }
        if (updated.ok) return {ok: true};
        const failed = `${updated.code}: ${updated.detail}`;
        if (updated.code !== "unknown-outcome") return {ok: false, detail: failed};
        const read = await this.read();
        if (read.ok && !read.bots.some((item) => item.id === botId)) return {ok: true};
        return {ok: false, detail: read.ok ? failed : read.detail};
    }
}
