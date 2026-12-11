/**
 * 应急命令（`site.market` 的“应急命令行”）：服务在不在跑都能执行，只写库；服务在跑时由它的定时发布发现改动。
 * 形状与官方站入口的子命令一致（`SiteCommand`），这里不引入口包。
 */

import type {Database} from "bun:sqlite";

import {MarketFailure} from "./errors";
import type {MarketLog} from "./log";
import {addBan, checkBanFields} from "./moderation";
import {restoreFromIndex} from "./restore";

export interface MarketCommandContext {
    readonly db: Database;
    readonly site: {readonly marketUrl: string | null};
    readonly log: MarketLog;
    readonly clock: {now(): number};
    readonly args: Readonly<Record<string, string | undefined>>;
}

export interface MarketCommand {
    readonly group: "market";
    readonly name: string;
    readonly description: string;
    readonly access: "shared";
    readonly arguments: readonly {readonly name: string; readonly required: boolean}[];
    readonly options?: readonly {readonly name: string; readonly required: boolean}[];
    readonly flags?: readonly string[];
    run(context: MarketCommandContext): Promise<{readonly code: string; readonly message: string} | undefined>;
}

const BUSY_ATTEMPTS = 5;

/** 服务正在写库时等一下再试；预料之中的失败交回给入口打印。 */
async function writing(work: () => void): Promise<{readonly code: string; readonly message: string} | undefined> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            work();
            return undefined;
        } catch (error) {
            if (error instanceof MarketFailure) return {code: error.code, message: error.message};
            const busy = error instanceof Error && (error as {code?: string}).code?.startsWith("SQLITE_BUSY") === true;
            if (!busy || attempt >= BUSY_ATTEMPTS) throw error;
            await Bun.sleep(attempt * 200);
        }
    }
}

const banCommand: MarketCommand = {
    group: "market",
    name: "ban",
    description: "block a plugin version range from the official market without signing in",
    access: "shared",
    arguments: [
        {name: "id", required: true},
        {name: "versions", required: true},
    ],
    options: [
        {name: "reason", required: true},
        {name: "note", required: false},
    ],
    run: (context) =>
        writing(() => {
            const {id = "", versions = "", reason = "", note} = context.args;
            const input = {id, versions, reason, ...(note === undefined ? {} : {note})};
            checkBanFields(input);
            addBan({db: context.db, actor: {kind: "cli"}, now: context.clock.now(), confirm: () => {}}, input);
            context.log.info("market.ban_added", "已入库，对外文件在服务下次签名后更新，见健康检查 details.market.lastSignedAt", {plugin: id, versions});
        }),
};

const importBansCommand: MarketCommand = {
    group: "market",
    name: "import-bans",
    description: "after restoring a backup, bring back bans from a signed market index; --apply also rolls back versions the index does not list",
    access: "shared",
    arguments: [{name: "index", required: true}],
    flags: ["apply"],
    run: (context) =>
        writing(() => {
            const report = restoreFromIndex(context.db, {
                path: context.args.index ?? "",
                baseUrl: `${context.site.marketUrl ?? ""}/`,
                apply: context.args.apply !== undefined,
                now: context.clock.now(),
            });
            context.log.info("market.bans_imported", "restore check finished", {...report});
        }),
};

export const marketCommands: readonly MarketCommand[] = [banCommand, importBansCommand];
