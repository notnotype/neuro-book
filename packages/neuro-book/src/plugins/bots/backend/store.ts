/**
 * bot 记录（docs/specs/bots/bots.md 输出 6 与“副作用与数据”）：`nbook.bots` 的插件存储里一条应用级记录，存全部 bot。存储没有列举接口，
 * 所以不按 bot 分条。记录格式版本 1：读不懂（损坏、版本不认识）时不改写，由调用方写 `bots.record-unreadable`。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {BOT_ID_PATTERN} from "../shared/contracts";

/** 一个 bot 的记录。id 不合规则的整条记录按读不懂处理（存储交回 `corrupt`），不当成没有 bot。创建凭据里的记录用同一个 schema。 */
export const BotRecordSchema = Type.Object({
    id: Type.String({pattern: BOT_ID_PATTERN}),
    name: Type.String(),
    preset: Type.String(),
    profile: Type.String(),
    createdAt: Type.Integer(),
}, {additionalProperties: false});
export type BotRecord = Static<typeof BotRecordSchema>;

export const BOTS_RECORD = defineRecord({key: "bots", scope: "user", locality: "shared", version: 1, schema: Type.Object({bots: Type.Array(BotRecordSchema)})});

export type ReadBots = {readonly ok: true; readonly bots: readonly BotRecord[]} | {readonly ok: false; readonly unreadable: boolean; readonly detail: string};

/**
 * `rename` 的结果：`changed` 为假是名字与存着的相同、没有写。`storage-failed` 的 `current`：写入结果不确定之后重读到的、存着的名字（与要改的
 * 不同），重读失败或读不到这个 bot 时没有。
 */
export type StoredRename = {readonly ok: true; readonly changed: boolean} | {readonly ok: false; readonly code: "unknown-bot"} | {readonly ok: false; readonly code: "storage-failed"; readonly detail: string; readonly current?: string};

/** `update` 的 `change` 抛它们来不写（存储的合同：`change` 抛错时以同一个错误失败、不写入）。 */
class NameUnchanged extends Error {}
class BotMissing extends Error {}

export class BotStore {
    private constructor(private readonly handle: RecordHandle<{bots: BotRecord[]}>) {}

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
                return {ok: true, bots: snapshot.value.bots};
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
        const updated = await this.handle.update((current) => (current?.bots.some((item) => item.id === bot.id) === true ? current : {bots: [...(current?.bots ?? []), bot]}));
        if (!updated.ok && updated.code !== "unknown-outcome") return {ok: false, unreadable: updated.code === "corrupt" || updated.code === "unsupported-version", detail: `${updated.code}: ${updated.detail}`};
        const read = await this.read();
        if (read.ok && !read.bots.some((item) => item.id === bot.id)) return {ok: false, unreadable: false, detail: `bot ${bot.id} 的记录写下后读不回来`};
        return read;
    }

    /**
     * 改一个 bot 的名字（bots.md 输出 10、13）：条件保存，别人先写了就重读重算（存储的 `update`，至多 5 次），所以几处同时改时后写下的赢。
     * 与存着的相同时不写。写入结果不确定（`unknown-outcome`）时以重读为准。`name` 已经按名字的规则核对过。
     */
    async rename(botId: string, name: string): Promise<StoredRename> {
        let updated;
        try {
            updated = await this.handle.update((current) => {
                const bot = current?.bots.find((item) => item.id === botId);
                if (current === null || bot === undefined) throw new BotMissing();
                if (bot.name === name) throw new NameUnchanged();
                return {bots: current.bots.map((item) => (item.id === botId ? {...item, name} : item))};
            });
        } catch (error) {
            if (error instanceof NameUnchanged) return {ok: true, changed: false};
            if (error instanceof BotMissing) return {ok: false, code: "unknown-bot"};
            throw error;
        }
        if (updated.ok) return {ok: true, changed: true};
        if (updated.code !== "unknown-outcome") return {ok: false, code: "storage-failed", detail: `${updated.code}: ${updated.detail}`};
        const read = await this.read();
        if (!read.ok) return {ok: false, code: "storage-failed", detail: read.detail};
        const current = read.bots.find((item) => item.id === botId)?.name;
        if (current === name) return {ok: true, changed: true};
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
                if (current === null || !current.bots.some((item) => item.id === botId)) throw new BotMissing();
                return {bots: current.bots.filter((item) => item.id !== botId)};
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
