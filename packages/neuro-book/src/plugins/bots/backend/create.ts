/**
 * 建 bot 与启动时收拾上次没做完的（docs/specs/bots/bots.md 输出 5）。顺序：
 *
 * 1. 复制进 `<bots>/.staging-<随机>/`，最后写创建凭据 `.created.json`；
 * 2. 把暂存目录改名成 `<bot id>/`；
 * 3. 照凭据写 bot 记录，再读回确认。
 *
 * 进程在任何一步之间退出，下次启动都认得出：没有凭据的暂存目录是没复制完的，有凭据、还没改名的也是；改了名、没写下记录的目录凭据还在，
 * 照它补写记录，不再复制。凭据与目录一起改名，所以“目录在、记录不在”时只认读得懂、bot id 对得上的那份。
 *
 * 删除（bots.md 输出 23）的提交点是 bot 目录里的删除标记 `.removed.json`：有凭据时由它改名而来（同一目录里的原子改名），旧目录没有凭据
 * 就新建一个空的。之后删记录、把目录改成墓碑 `.removed-<bot id>/`；中途退出的，启动时只看标记在不在，接着做完。
 */

import {randomUUID} from "node:crypto";
import {copyFile, cp, lstat, mkdir, readdir, readFile, rename, rm, unlink, writeFile} from "node:fs/promises";
import {extname, join} from "node:path";

import {Type} from "typebox";
import {Value} from "typebox/value";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";

import {BOT_ID, mainSessionId} from "../shared/contracts";
import {UPLOAD_PREFIX} from "./avatar";
import type {AvailablePreset} from "./presets";
import {BotRecordSchema} from "./store";
import type {BotRecord, BotStore, ReadBots} from "./store";

export const STAGING_PREFIX = ".staging-";
export const RECEIPT_FILE = ".created.json";
/** 删除标记（bots.md 输出 23）：只看在不在，不读内容。 */
export const REMOVED_FILE = ".removed.json";
const RECEIPT_FORMAT = 1;

const ReceiptSchema = Type.Object({
    format: Type.Literal(RECEIPT_FORMAT),
    botId: Type.String(),
    record: BotRecordSchema,
}, {additionalProperties: false});

export interface BotFilesOptions {
    /** `<状态根>/bots`。 */
    readonly root: string;
    readonly store: BotStore;
    readonly report: (code: string, message: string, data: Readonly<Record<string, unknown>>) => void;
}

/** 按预设建一个 bot（第 1–3 步）；交回写下之后的全部记录。`<bot id>/` 已经在时不覆盖，交回失败。`name` 缺省是预设的名字。 */
export async function createBot(options: BotFilesOptions, preset: AvailablePreset, botId: string, now: number, name: string = preset.declaration.name): Promise<ReadBots> {
    const placed = await placeBot(options, preset, botId, now, name);
    if (!placed.ok) return {ok: false, unreadable: false, detail: placed.detail};
    return options.store.add(placed.record);
}

/**
 * 第 1、2 步：复制进暂存目录、写凭据、改名就位，交回要写的记录；`<bot id>/` 已经在时不覆盖，交回失败。复制、改名出错时删掉暂存目录、照原样
 * 抛出。分开交出，是为了让远程的 `create` 分得清“就位出错”（`create-failed`）与“记录没写下”（`storage-failed`，bots.md 输出 21）。
 */
export async function placeBot(options: Pick<BotFilesOptions, "root">, preset: AvailablePreset, botId: string, now: number, name: string): Promise<{readonly ok: true; readonly record: BotRecord} | {readonly ok: false; readonly detail: string}> {
    if (!BOT_ID.test(botId)) throw new TypeError(`bot id 不合规则：${botId}`);
    const record: BotRecord = {id: botId, name, preset: preset.id, profile: preset.declaration.profile, createdAt: now};
    const staging = join(options.root, `${STAGING_PREFIX}${randomUUID()}`);
    await mkdir(staging, {recursive: true});
    try {
        await copyFile(preset.persona, join(staging, "persona.md"));
        await copyFile(preset.avatar, join(staging, `avatar${extname(preset.avatar).toLowerCase()}`));
        // 没有种子时也建空的 memory/（bots.md 输出 5）：主对话写记忆时目录已在，才算只写自有目录、不问（memory.md 输出 4）。
        if (preset.memorySeed !== null) await cp(preset.memorySeed, join(staging, "memory"), {recursive: true});
        else await mkdir(join(staging, "memory"));
        await writeFile(join(staging, RECEIPT_FILE), JSON.stringify({format: RECEIPT_FORMAT, botId, record}));
        // 目标已在时 rename 在 POSIX 上会替换空目录、在 Windows 上失败：先查，不覆盖用户的目录。
        const target = join(options.root, botId);
        if ((await readdir(options.root)).includes(botId)) {
            await rm(staging, {recursive: true, force: true});
            return {ok: false, detail: `${target} 已经在了，不覆盖`};
        }
        await rename(staging, target);
    } catch (error) {
        await rm(staging, {recursive: true, force: true});
        throw error;
    }
    return {ok: true, record};
}

/**
 * 写下删除标记（bots.md 输出 23 的第 4 步，提交点）：凭据改名成标记，没有凭据时新建一个空的。bot 目录不在（记录在、目录被用户删掉）时先建出
 * 空目录再写：删除是清掉这种 bot 的入口，不建就永远删不掉；之后照常改名成墓碑，墓碑留下，id 不复用。别的写不进（权限、只读）以原错误失败。
 */
export async function markRemoved(root: string, botId: string): Promise<void> {
    const directory = join(root, botId);
    const mark = join(directory, REMOVED_FILE);
    try {
        await rename(join(directory, RECEIPT_FILE), mark);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        try {
            await writeFile(mark, "");
        } catch (missing) {
            if ((missing as NodeJS.ErrnoException).code !== "ENOENT") throw missing;
            await mkdir(directory);
            await writeFile(mark, "");
        }
    }
}

/** 第 8 步：bot 目录改成墓碑。 */
export async function entomb(root: string, botId: string): Promise<void> {
    await rename(join(root, botId), join(root, tombstoneName(botId)));
}

/** 删除之后 bot 目录改成的墓碑名（bots.md 输出 23）：以 `.` 开头，启动时不当成 bot 目录；名字能反推出用过的 id（输出 22）。 */
export const tombstoneName = (botId: string): string => `.removed-${botId}`;

/** 读会话头得这几个码时这个 id 用过（bots.md 输出 22，副聊天的序号同此，chats.md 输出 3）：日志在，只是读不懂或要迁移、只建了一半。 */
export const HEADER_TAKEN: ReadonlySet<string> = new Set(["log-corrupt", "needs-migration", "session-incomplete"]);

export type AllocatedId = {readonly ok: true; readonly botId: string} | {readonly ok: false; readonly code: "create-failed"; readonly detail: string} | {readonly ok: false; readonly code: "unavailable"};

export interface AllocateOptions {
    /** `<状态根>/bots`。 */
    readonly root: string;
    readonly presetId: string;
    /** bot 记录里有这个 id。 */
    readonly listed: (botId: string) => boolean;
    /** 读主对话的会话头（`agentKey.header`）。 */
    readonly header: AgentService["header"];
    readonly signal: AbortSignal;
}

/**
 * 新 bot 的 id（bots.md 输出 22）：基名取预设 id 的最后一段，依次试 `<基名>`、`<基名>-2`……，取第一个记录里没有、目录里没有它也没有它的
 * 墓碑、主对话的会话头不在的。删除保留主对话的日志，沿用旧 id 的新 bot 会认领旧主对话（main-conversation.md 输出 1 只比归属），没开过主对话
 * 就删掉的只剩墓碑能证明用过，所以三条都要看；不另存用过的 id。
 *
 * 查不清就停下，不往下试：会话头得别的码、目录读不了、id 超出规则时交回 `create-failed`。调用方在建、删的那一条写入链上，停下不让链卡住；
 * 每试一个之前看停止信号，已停止交回 `unavailable`。目录只读一次：同一条链上没有别的建、删在改它。
 */
export async function allocateBotId(options: AllocateOptions): Promise<AllocatedId> {
    const base = (options.presetId.split(".").at(-1) ?? "").replace(/[^a-z0-9-]/gu, "").slice(0, 36) || "bot";
    let names: ReadonlySet<string>;
    try {
        names = new Set(await readdir(options.root));
    } catch (error) {
        // 容器在激活时建好；不在就是空的，建 bot 时再建出来。
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") return {ok: false, code: "create-failed", detail: `bot 目录的容器读不了（${errnoText(error)}）`};
        names = new Set();
    }
    for (let attempt = 1; ; attempt += 1) {
        if (options.signal.aborted) return {ok: false, code: "unavailable"};
        const botId = attempt === 1 ? base : `${base}-${String(attempt)}`;
        if (!BOT_ID.test(botId)) return {ok: false, code: "create-failed", detail: `分配不出 bot id：${botId} 不合 bot id 的规则`};
        if (options.listed(botId) || names.has(botId) || names.has(tombstoneName(botId))) continue;
        const header = await options.header(mainSessionId(botId));
        if (header.ok || HEADER_TAKEN.has(header.code)) continue;
        if (header.code === "session-not-found") return {ok: true, botId};
        // 别的码先看停止信号：服务端停止时 `nbook.agent` 也在停，读会话头因此失败的是放手，不是分配不出。
        if (options.signal.aborted) return {ok: false, code: "unavailable"};
        return {ok: false, code: "create-failed", detail: `读主对话 ${mainSessionId(botId)} 的会话头得 ${header.code}，没有分配 id`};
    }
}

/** 系统错误给调用方看的部分：只有错误码，不带服务端路径（bots.md 输出 21 的 `create-failed`）。 */
export const errnoText = (error: unknown): string => (error as NodeJS.ErrnoException | null)?.code ?? (error instanceof Error ? error.name : "未知错误");

/**
 * 启动时（bots.md 输出 5 的第二段）：`<bot id>/` 在、记录不在的，凭据读得懂、bot id 对得上就补写记录，否则写 `bots.directory-unknown`、
 * 不登记不覆盖；`.staging-*` 里有凭据或是空的删掉，别的不动。上次写头像时留下的暂存文件 `.upload-*`（“副作用与数据”）删掉，删不掉写诊断、
 * 照常往下：头像写入等后台任务读完记录才开始，这时不会有在写的。只删普通文件，同名的目录与链接不是它留下的。交回补写之后的记录。
 *
 * 有删除标记的 bot 目录（bots.md 输出 23 的最后一段）先于别的处理：记录里还有就删记录，删不掉写 `bots.remove-failed`、这次照样不交出它
 * （目录留着，下次再收拾）；删掉了或本来没有就经 `retire` 让它的会话都退役，没做完同样留到下次；做完了改成墓碑，写 `bots.removed-recovered`（`inform`，info）。查不清有没有删除标记的目录写
 * `bots.remove-mark-unreadable`，只跳过这一个：已登记的照旧交出，未登记的不登记。
 */
export async function recoverBots(options: BotFilesOptions, bots: readonly BotRecord[], inform: BotFilesOptions["report"], retire: (botId: string) => Promise<boolean>): Promise<ReadBots> {
    let current: ReadBots = {ok: true, bots};
    /** 有删除标记、记录没删掉的：补写别的记录时读回的整份里还有它们，最后一并拿掉。 */
    const removed = new Set<string>();
    let names: string[];
    try {
        names = await readdir(options.root);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return current;
        throw error;
    }
    for (const name of names) {
        const path = join(options.root, name);
        if (name.startsWith(STAGING_PREFIX)) {
            const inside = await readdir(path).catch(() => null);
            if (inside !== null && (inside.length === 0 || inside.includes(RECEIPT_FILE))) await rm(path, {recursive: true, force: true});
            continue;
        }
        if (name.startsWith(UPLOAD_PREFIX)) {
            await dropStaleUpload(options, path);
            continue;
        }
        if (name.startsWith(".") || !BOT_ID.test(name) || !current.ok) continue;
        const mark = await removalMark(path);
        if (mark.state === "unknown") {
            // 查不清（目录进不去、I/O 错）只影响这一个目录，不让整个后台任务失败：已登记的照旧交出（删除标记查不清时宁可不删），
            // 未登记的这次不登记。下次启动再查。
            const {error} = mark;
            options.report("remove-mark-unreadable", `bot 目录 ${name} 查不清有没有删除标记：${error instanceof Error ? error.message : String(error)}`, {bot: name, detail: errnoText(error)});
            continue;
        }
        if (mark.state === "present") {
            const listed = current.bots.some((bot) => bot.id === name);
            const dropped = listed ? await options.store.remove(name) : {ok: true as const};
            if (!dropped.ok) {
                removed.add(name);
                options.report("remove-failed", `bot ${name} 有删除标记，记录删不掉：${dropped.detail}`, {bot: name, step: "record", detail: dropped.detail});
                continue;
            }
            if (listed) current = {ok: true, bots: current.bots.filter((bot) => bot.id !== name)};
            if (!(await retire(name))) {
                options.report("remove-failed", `bot ${name} was removed, but some of its sessions are not retired`, {bot: name, step: "retire"});
                continue;
            }
            try {
                await entomb(options.root, name);
            } catch (error) {
                options.report("remove-failed", `bot ${name} 的目录改不成墓碑：${error instanceof Error ? error.message : String(error)}`, {bot: name, step: "tombstone", detail: errnoText(error)});
                continue;
            }
            inform("removed-recovered", `做完了上次没删完的 bot ${name}`, {bot: name});
            continue;
        }
        if (current.bots.some((bot) => bot.id === name)) continue;
        const receipt = await readReceipt(path);
        if (receipt === null || receipt.botId !== name || receipt.record.id !== name) {
            options.report("directory-unknown", `bot 目录 ${name} 在、记录不在，又没有读得懂的创建凭据：不登记`, {bot: name});
            continue;
        }
        current = await options.store.add(receipt.record);
    }
    return current.ok && removed.size > 0 ? {ok: true, bots: current.bots.filter((bot) => !removed.has(bot.id))} : current;
}

/**
 * bot 目录里有没有删除标记：不在是 `absent`，上一级不是目录（与 bot id 同名的普通文件）也是，交给后面按没有凭据处理；查不了（权限、
 * I/O）是 `unknown`、带原错误，由调用方按这一个目录处理。
 */
async function removalMark(directory: string): Promise<{readonly state: "present" | "absent"} | {readonly state: "unknown"; readonly error: unknown}> {
    try {
        await lstat(join(directory, REMOVED_FILE));
        return {state: "present"};
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") return {state: "absent"};
        return {state: "unknown", error};
    }
}

/** 删掉一个留下的 `.upload-*`。删不掉只写诊断、不让启动失败：它不影响头像，也不影响 bot 的登记（bots.md“失败与恢复”）。 */
async function dropStaleUpload(options: BotFilesOptions, path: string): Promise<void> {
    try {
        if ((await lstat(path)).isFile()) await unlink(path);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        const detail = error instanceof Error ? error.message : String(error);
        options.report("avatar-stale-upload", `上次留下的头像暂存文件删不掉：${detail}`, {path, detail});
    }
}

async function readReceipt(directory: string): Promise<{readonly botId: string; readonly record: BotRecord} | null> {
    const text = await readFile(join(directory, RECEIPT_FILE), "utf8").catch(() => null);
    if (text === null) return null;
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return null;
    }
    return Value.Check(ReceiptSchema, value) ? value : null;
}
