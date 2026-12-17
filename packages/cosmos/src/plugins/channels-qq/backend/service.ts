/**
 * QQ 渠道服务：群监听配置、拉取与接收入库、推送规则与送达账本、探活。
 *
 * 数据边界（安全红线）：
 * - 真实群号存 `cosmos.secrets`（`sec_qq_listen_<sourceId>`，推送目标 `sec_qq_push_<ruleId>`），令牌存 `sec_llbot_conn_default`；
 * - SQLite（`sources`、`items`、`delivery_*`）只存别名、掩码与 `secret_ref`；
 * - 内存里的 `sensitive` 表（真实值到掩码）只用来给文字做 `redact`，从不出进程；
 * - 错误说明只写类别与码，不回显 LLBot 的响应正文。
 */

import {createHash, createHmac, timingSafeEqual} from "node:crypto";

import {isLoopbackHostname} from "cosmos/plugins/network/backend/egress";
import type {CosmosNetworkService} from "cosmos/plugins/network/shared/contracts";
import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";
import {computeContentFingerprint, deriveExternalKey} from "cosmos/plugins/storage/backend/keys";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {maskTail, newId} from "cosmos/shared/ids";

import {
    DEFAULT_LLBOT_BASE_URL,
    LLBOT_TOKEN_SECRET_REF,
    QQ_SETTING_KEYS,
} from "../shared/contracts";
import type {
    CosmosQqService,
    IngestedQqMessage,
    QqConnectionView,
    QqDeliveryResult,
    QqGroupView,
    QqPollResult,
    QqProbeResult,
    QqPushRuleInput,
    QqPushRuleView,
} from "../shared/contracts";
import {flattenMessage} from "./message-text";
import {createOneBotClient, toOneBotId} from "./onebot-client";
import type {OneBotFailureKind, OneBotMessage} from "./onebot-client";

export interface QqServiceDeps {
    readonly storage: CosmosStorageService;
    readonly secrets: CosmosSecretsService;
    readonly network: CosmosNetworkService;
    readonly settings: CosmosSettingsService;
    readonly clock: {now(): number};
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

interface GroupRow {
    id: string;
    name: string;
    enabled: number;
    config_json: string;
    secret_ref: string | null;
    last_run_at: number | null;
    last_error: string | null;
}

interface RuleRow {
    id: string;
    name: string;
    enabled: number;
    target_label: string;
    target_secret_ref: string;
    trigger_mode: "schedule" | "alert" | "both";
    min_signal_level: "normal" | "watch" | "alert";
    template_mode: "text_summary" | "brief_link" | "digest_card";
    cooldown_seconds: number;
    last_sent_at: number | null;
}

interface PushTarget {
    readonly kind: "group" | "private";
    readonly id: string;
}

const MIN_SENSITIVE_LENGTH = 5;
const MAX_MESSAGE_TITLE = 40;

function failureCode(kind: OneBotFailureKind, retcode: number | null): string {
    return kind === "api" && retcode !== null ? `api_${String(retcode)}` : kind;
}

/** 地址不合规的输入错误；调用方（引导接口）靠 `name` 区分“用户输入问题”与存储失败。 */
function invalidConnection(message: string): Error {
    const error = new Error(message);
    error.name = "InvalidConnectionError";
    return error;
}

function originOf(url: string): string | null {
    try {
        return new URL(url).origin;
    } catch {
        return null;
    }
}

/** 定长摘要后再做恒定时间比较：长度不同也不会因提前返回泄漏令牌长度。 */
function digestEquals(given: string, expected: string): boolean {
    return timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(expected).digest());
}

function oneLine(text: string, max: number): string {
    return text.replace(/\s+/gu, " ").trim().slice(0, max);
}

export function createQqService(deps: QqServiceDeps): CosmosQqService & {initialize(): Promise<void>} {
    const {storage, secrets, settings, clock} = deps;
    const db = storage.db;
    const listeners = new Set<(messages: readonly IngestedQqMessage[]) => void>();
    /** 真实值到掩码：群号、推送目标、令牌。只在内存里，用来 `redact`。 */
    const sensitive = new Map<string, string>();
    const pollInFlight = new Map<string, Promise<QqPollResult>>();
    /** 每个推送目标的手动推送队尾。 */
    const pushTails = new Map<string, Promise<unknown>>();
    let selfId: string | null = null;

    const client = createOneBotClient({
        fetch: deps.network.fetchFor(),
        baseUrl: () => settings.get<string>(QQ_SETTING_KEYS.baseUrl, DEFAULT_LLBOT_BASE_URL),
        token: () => secrets.read(LLBOT_TOKEN_SECRET_REF),
        timeoutMs: 10_000,
    });

    const selectGroups = db.query<GroupRow, []>(
        "SELECT id, name, enabled, config_json, secret_ref, last_run_at, last_error FROM sources WHERE kind = 'qq_group' AND deleted_at IS NULL ORDER BY created_at, rowid",
    );
    const selectGroup = db.query<GroupRow, [string]>(
        "SELECT id, name, enabled, config_json, secret_ref, last_run_at, last_error FROM sources WHERE id = ? AND kind = 'qq_group' AND deleted_at IS NULL",
    );
    const selectRules = db.query<RuleRow, []>(
        "SELECT id, name, enabled, target_label, target_secret_ref, trigger_mode, min_signal_level, template_mode, cooldown_seconds, last_sent_at FROM delivery_rules WHERE channel = 'qq_onebot11' ORDER BY created_at, rowid",
    );
    const selectRule = db.query<RuleRow, [string]>(
        "SELECT id, name, enabled, target_label, target_secret_ref, trigger_mode, min_signal_level, template_mode, cooldown_seconds, last_sent_at FROM delivery_rules WHERE id = ? AND channel = 'qq_onebot11'",
    );

    const maskedOf = (row: GroupRow): string => (JSON.parse(row.config_json) as {maskedId?: string}).maskedId ?? "group_***";

    const messageCount = db.query<{n: number}, [string]>("SELECT count(*) AS n FROM items WHERE source_id = ?");
    const toGroupView = (row: GroupRow): QqGroupView => ({
        id: row.id,
        alias: row.name,
        maskedId: maskedOf(row),
        enabled: row.enabled === 1,
        lastPolledAt: row.last_run_at,
        lastError: row.last_error,
        messageCount: messageCount.get(row.id)?.n ?? 0,
    });

    const remember = (raw: string, mask: string): void => {
        if (raw.length >= MIN_SENSITIVE_LENGTH) sensitive.set(raw, mask);
    };

    const redact = (text: string): string => {
        let out = text;
        for (const raw of [...sensitive.keys()].sort((a, b) => b.length - a.length)) {
            out = out.replaceAll(raw, sensitive.get(raw)!);
        }
        return out;
    };

    const loadSensitive = async (): Promise<void> => {
        for (const row of selectGroups.all()) {
            if (row.secret_ref === null) continue;
            const raw = await secrets.read(row.secret_ref);
            if (raw !== null) remember(raw, maskedOf(row));
        }
        for (const rule of selectRules.all()) {
            const target = await readTarget(rule.target_secret_ref);
            if (target !== null) remember(target.id, maskTail(target.kind === "group" ? "group" : "qq", target.id));
        }
        const token = await secrets.read(LLBOT_TOKEN_SECRET_REF);
        if (token !== null) remember(token, "token_***");
    };

    const readTarget = async (ref: string): Promise<PushTarget | null> => {
        const raw = await secrets.read(ref);
        if (raw === null) return null;
        try {
            const parsed = JSON.parse(raw) as PushTarget;
            return parsed.id !== undefined && (parsed.kind === "group" || parsed.kind === "private") ? parsed : null;
        } catch {
            return null;
        }
    };

    const getSelfId = async (): Promise<string | null> => {
        if (selfId !== null) return selfId;
        const login = await client.call<{user_id?: number | string}>("get_login_info");
        if (login.ok && login.data.user_id !== undefined) selfId = String(login.data.user_id);
        return selfId;
    };

    // ---- 连接与探活 ----

    const getConnection = (): QqConnectionView => ({
        baseUrl: settings.get<string>(QQ_SETTING_KEYS.baseUrl, DEFAULT_LLBOT_BASE_URL),
        hasToken: tokenPresent,
    });
    let tokenPresent = false;

    const setConnection: CosmosQqService["setConnection"] = async (input) => {
        let originChanged = false;
        if (input.baseUrl !== undefined) {
            let parsed: URL;
            try {
                parsed = new URL(input.baseUrl);
            } catch {
                throw invalidConnection("LLBot address must be an absolute http(s) URL.");
            }
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw invalidConnection("LLBot address must be an absolute http(s) URL.");
            // LLBot 只支持本机部署：令牌每次请求都以 Bearer 发出，且 `cosmos.network` 只对回环地址保证不走代理，
            // 放开到任意主机就会把令牌明文交给别的机器或代理。
            if (!isLoopbackHostname(parsed.hostname)) throw invalidConnection("LLBot address must be a loopback address.");
            originChanged = parsed.origin !== originOf(getConnection().baseUrl);
            const result = await settings.set(QQ_SETTING_KEYS.baseUrl, parsed.origin);
            if (!result.ok) throw new Error("Could not save the LLBot address.");
        }
        if (input.token !== undefined) {
            await secrets.put(LLBOT_TOKEN_SECRET_REF, input.token);
            remember(input.token, "token_***");
            tokenPresent = true;
            selfId = null;
        } else if (input.clearToken === true || originChanged) {
            // 换了 origin 而没给新令牌：旧令牌属于旧地址上的那个 LLBot，不能随请求带去新地址。
            await secrets.delete(LLBOT_TOKEN_SECRET_REF);
            tokenPresent = false;
            selfId = null;
        }
        return getConnection();
    };

    const probe = async (): Promise<QqProbeResult> => {
        const empty = {botNickname: null, groups: [] as QqProbeResult["groups"]};
        const login = await client.call<{user_id?: number | string; nickname?: string}>("get_login_info");
        if (!login.ok) {
            const status = login.kind === "auth" ? "auth_failed" : login.kind === "network" || login.kind === "timeout" ? "unreachable" : "api_error";
            return {ok: false, status, latencyMs: login.latencyMs, ...empty, message: `LLBot probe failed (${failureCode(login.kind, login.retcode)}).`};
        }
        if (login.data.user_id !== undefined) selfId = String(login.data.user_id);
        const list = await client.call<ReadonlyArray<{group_id?: number | string}>>("get_group_list");
        const joinedIds = new Set<string>(list.ok ? list.data.map((entry) => String(entry.group_id)) : []);
        const groups: Array<QqProbeResult["groups"][number]> = [];
        for (const row of selectGroups.all()) {
            const raw = row.secret_ref === null ? null : await secrets.read(row.secret_ref);
            groups.push({sourceId: row.id, alias: row.name, maskedId: maskedOf(row), joined: raw !== null && joinedIds.has(raw)});
        }
        return {
            ok: true,
            status: "ok",
            latencyMs: login.latencyMs,
            botNickname: login.data.nickname ?? null,
            groups,
            message: list.ok ? "LLBot reachable and authenticated." : "LLBot reachable, but the group list could not be read.",
        };
    };

    // ---- 群监听配置 ----

    const addGroup: CosmosQqService["addGroup"] = async (input) => {
        const id = newId("src");
        const maskedId = maskTail("group", input.groupId);
        const secretRef = `sec_qq_listen_${id}`;
        await secrets.put(secretRef, input.groupId);
        remember(input.groupId, maskedId);
        const now = clock.now();
        db.query(
            `INSERT INTO sources (id, name, kind, enabled, config_json, secret_ref, created_at, updated_at)
             VALUES (?, ?, 'qq_group', ?, ?, ?, ?, ?)`,
        ).run(id, input.alias, input.enabled === false ? 0 : 1, JSON.stringify({maskedId}), secretRef, now, now);
        return toGroupView(selectGroup.get(id)!);
    };

    const updateGroup: CosmosQqService["updateGroup"] = (id, patch) => {
        const row = selectGroup.get(id);
        if (row === null) return null;
        db.query("UPDATE sources SET name = ?, enabled = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
            .run(patch.alias ?? row.name, patch.enabled === undefined ? row.enabled : patch.enabled ? 1 : 0, clock.now(), id);
        return toGroupView(selectGroup.get(id)!);
    };

    const removeGroup: CosmosQqService["removeGroup"] = async (id) => {
        const row = selectGroup.get(id);
        if (row === null) return false;
        if (row.secret_ref !== null) {
            // 脱敏表只增不减：同一个群号可能仍是某条推送规则的目标，删掉就会让它在之后入库的文字里明文出现。
            await secrets.delete(row.secret_ref);
        }
        db.query("UPDATE sources SET deleted_at = ?, enabled = 0, secret_ref = NULL, updated_at = ? WHERE id = ?").run(clock.now(), clock.now(), id);
        return true;
    };

    // ---- 拉取与入库 ----

    const insertRaw = db.query(
        "INSERT OR IGNORE INTO raw_items (id, source_id, external_key, idempotency_key, raw_excerpt, captured_at) VALUES (?, ?, ?, ?, ?, ?)",
    );

    /** 把一批 OneBot 消息入库（拉取与事件上报共用）。返回新增条目的脱敏视图。 */
    const ingestMessages = async (row: GroupRow, messages: readonly OneBotMessage[]): Promise<{created: IngestedQqMessage[]; duplicates: number}> => {
        const self = await getSelfId();
        const created: IngestedQqMessage[] = [];
        let duplicates = 0;
        const now = clock.now();
        const sorted = [...messages].sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
        for (const message of sorted) {
            if (message.message_id === undefined) continue;
            const flat = flattenMessage(message, self);
            const text = redact(flat.text);
            if (text === "") continue;
            const senderId = String(message.sender?.user_id ?? message.user_id ?? "");
            const authorName = message.sender?.card?.trim() || message.sender?.nickname?.trim() || null;
            const authorHandle = senderId === "" ? null : maskTail("qq", senderId);
            const fromSelf = self !== null && senderId === self;
            const externalKey = deriveExternalKey({externalId: `qq:${row.id}:${String(message.message_id)}`});
            const publishedAt = message.time === undefined ? null : message.time * 1000;
            const itemId = newId("item");
            const title = oneLine(text, MAX_MESSAGE_TITLE);
            const result = storage.upsertItemWithFts({
                id: itemId,
                sourceId: row.id,
                externalKey,
                contentFingerprint: computeContentFingerprint({title, contentText: text, contentKind: "chat_message", authorName}),
                sourceKind: "qq_group",
                contentKind: "chat_message",
                title,
                contentText: text,
                authorName,
                authorHandle,
                signalFlagsJson: JSON.stringify([...(flat.mentionsSelf ? ["mention_self"] : []), ...(fromSelf ? ["from_self"] : [])]),
                publishedAt,
                capturedAt: now,
                updatedAt: now,
            });
            if (!result.created) {
                duplicates += 1;
                continue;
            }
            insertRaw.run(newId("raw"), row.id, externalKey, `${row.id}:${externalKey}`, text.slice(0, 300), now);
            created.push({itemId: result.id, sourceId: row.id, alias: row.name, authorName, authorHandle, text, mentionsSelf: flat.mentionsSelf, fromSelf, publishedAt});
        }
        if (created.length > 0) {
            for (const listener of [...listeners]) {
                try {
                    listener(created);
                } catch (error) {
                    deps.report("cosmos.qq.listener-failed", "A QQ message listener threw", {error: error instanceof Error ? error.message : "unknown"});
                }
            }
        }
        return {created, duplicates};
    };

    const runPoll = async (sourceId: string): Promise<QqPollResult> => {
        const row = selectGroup.get(sourceId);
        const base = {sourceId, fetched: 0, created: 0, duplicates: 0};
        if (row === null) return {...base, status: "failed", reason: "source_not_found"};
        const raw = row.secret_ref === null ? null : await secrets.read(row.secret_ref);
        const markFailure = (reason: string): QqPollResult => {
            db.query("UPDATE sources SET last_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?").run(clock.now(), reason, clock.now(), sourceId);
            return {...base, status: "failed", reason};
        };
        if (raw === null) return markFailure("group_secret_missing");
        const count = Math.max(1, Math.min(200, settings.get<number>(QQ_SETTING_KEYS.historyCount, 50)));
        const history = await client.call<{messages?: readonly OneBotMessage[]}>("get_group_msg_history", {group_id: toOneBotId(raw), count});
        if (!history.ok) return markFailure(failureCode(history.kind, history.retcode));
        const messages = history.data.messages ?? [];
        const {created, duplicates} = await ingestMessages(row, messages);
        const newest = messages.reduce<string | null>((best, message) => (message.message_id === undefined ? best : String(message.message_id)), null);
        db.query("UPDATE sources SET last_run_at = ?, last_error = NULL, cursor = COALESCE(?, cursor), updated_at = ? WHERE id = ?")
            .run(clock.now(), newest, clock.now(), sourceId);
        return {...base, status: "succeeded", reason: null, fetched: messages.length, created: created.length, duplicates};
    };

    const pollGroup: CosmosQqService["pollGroup"] = (sourceId) => {
        const running = pollInFlight.get(sourceId);
        if (running !== undefined) return running;
        const task = runPoll(sourceId).finally(() => pollInFlight.delete(sourceId));
        pollInFlight.set(sourceId, task);
        return task;
    };

    const pollAll: CosmosQqService["pollAll"] = async () => {
        const results: QqPollResult[] = [];
        for (const row of selectGroups.all()) {
            if (row.enabled === 1) results.push(await pollGroup(row.id));
        }
        return results;
    };

    // ---- 发送与推送规则 ----

    /**
     * 推送文字里有被监听群成员写的原文（告警摘录）：以字符串发送时 OneBot 实现会把其中的 `[CQ:...]` 当 CQ 码解析，
     * 成员就能让推送带上 @全体成员、或让 LLBot 读本机文件当图片发出。消息段数组里的 text 段按字面发送，
     * 不经 CQ 解析；`auto_escape` 只在部分实现里生效，所以不用它。
     */
    const send = async (target: PushTarget, text: string): Promise<{ok: boolean; errorCode: string | null}> => {
        const message = [{type: "text", data: {text}}];
        const result = target.kind === "group"
            ? await client.call("send_group_msg", {group_id: toOneBotId(target.id), message})
            : await client.call("send_private_msg", {user_id: toOneBotId(target.id), message});
        return result.ok ? {ok: true, errorCode: null} : {ok: false, errorCode: failureCode(result.kind, result.retcode)};
    };

    const sendToGroup: CosmosQqService["sendToGroup"] = async (sourceId, text) => {
        const row = selectGroup.get(sourceId);
        const raw = row?.secret_ref == null ? null : await secrets.read(row.secret_ref);
        if (raw === null) return {ok: false, errorCode: "group_secret_missing"};
        return send({kind: "group", id: raw}, text);
    };

    const toRuleView = async (row: RuleRow): Promise<QqPushRuleView> => {
        const target = await readTarget(row.target_secret_ref);
        return {
            id: row.id,
            name: row.name,
            enabled: row.enabled === 1,
            targetKind: target?.kind ?? "group",
            targetLabel: row.target_label,
            triggerMode: row.trigger_mode,
            minSignalLevel: row.min_signal_level,
            cooldownSeconds: row.cooldown_seconds,
            templateMode: row.template_mode,
            lastSentAt: row.last_sent_at,
        };
    };

    const addRule: CosmosQqService["addRule"] = async (input: QqPushRuleInput) => {
        const id = newId("rule");
        let target: PushTarget;
        let label: string;
        if ("groupSourceId" in input.target) {
            const group = selectGroup.get(input.target.groupSourceId);
            const raw = group?.secret_ref == null ? null : await secrets.read(group.secret_ref);
            if (group === null || raw === null) throw new Error("Target group source not found.");
            target = {kind: "group", id: raw};
            label = group.name;
        } else if (input.target.kind === "group") {
            target = {kind: "group", id: input.target.groupId};
            label = input.target.alias;
        } else {
            target = {kind: "private", id: input.target.userId};
            label = input.target.alias;
        }
        const secretRef = `sec_qq_push_${id}`;
        await secrets.put(secretRef, JSON.stringify(target));
        remember(target.id, maskTail(target.kind === "group" ? "group" : "qq", target.id));
        const now = clock.now();
        db.query(
            `INSERT INTO delivery_rules (id, name, enabled, channel, target_label, target_secret_ref, trigger_mode, min_signal_level, template_mode, cooldown_seconds, created_at, updated_at)
             VALUES (?, ?, ?, 'qq_onebot11', ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, input.name, input.enabled === false ? 0 : 1, label, secretRef, input.triggerMode ?? "alert", input.minSignalLevel ?? "alert", input.templateMode ?? "text_summary", input.cooldownSeconds ?? 300, now, now);
        return toRuleView(selectRule.get(id)!);
    };

    const removeRule: CosmosQqService["removeRule"] = async (id) => {
        const row = selectRule.get(id);
        if (row === null) return false;
        await secrets.delete(row.target_secret_ref);
        db.query("DELETE FROM delivery_rules WHERE id = ?").run(id);
        return true;
    };

    /** 决定这次发送受哪种冷却约束、送达后记在哪里。 */
    interface CooldownPolicy {
        cooling(rule: RuleRow, now: number): boolean;
        sent(rule: RuleRow): void;
    }

    const ruleCooldown: CooldownPolicy = {
        cooling: (rule, now) => rule.last_sent_at !== null && now - rule.last_sent_at < rule.cooldown_seconds * 1000,
        sent: (rule) => {
            db.query("UPDATE delivery_rules SET last_sent_at = ?, updated_at = ? WHERE id = ?").run(clock.now(), clock.now(), rule.id);
        },
    };

    const manualCooldown: CooldownPolicy = {
        cooling: (rule, now) => db.query<{id: string}, [string, number]>(
            "SELECT id FROM delivery_logs WHERE rule_id = ? AND idempotency_key LIKE 'push:%' AND status = 'sent' AND sent_at > ? LIMIT 1",
        ).get(rule.id, now - rule.cooldown_seconds * 1000) !== null,
        // 送达时间已经在账本行上
        sent: () => undefined,
    };

    const dispatch = async (input: Parameters<CosmosQqService["deliver"]>[0], cooldown: CooldownPolicy): Promise<QqDeliveryResult> => {
        const rule = selectRule.get(input.ruleId);
        if (rule === null) return {status: "failed", logId: null, errorCode: "rule_not_found"};
        if (rule.enabled !== 1) return {status: "skipped", logId: null, errorCode: "rule_disabled"};
        const now = clock.now();
        const existing = db.query<{id: string; status: string}, [string]>("SELECT id, status FROM delivery_logs WHERE idempotency_key = ?").get(input.idempotencyKey);
        // 已送达或正在发送的同一幂等键不再发第二次；失败或被冷却跳过的可以重试，复用同一条账本行。
        if (existing !== null && (existing.status === "sent" || existing.status === "queued")) {
            return {status: "duplicate", logId: existing.id, errorCode: null};
        }
        const logId = existing?.id ?? newId("dlv");
        const settle = (status: "sent" | "failed" | "skipped", errorCode: string | null): QqDeliveryResult => {
            db.query("UPDATE delivery_logs SET status = ?, error_code = ?, error_message = ?, sent_at = ? WHERE id = ?")
                .run(status, errorCode, errorCode === null ? null : redact(errorCode), status === "sent" ? clock.now() : null, logId);
            return {status, logId, errorCode};
        };
        if (existing === null) {
            db.query(
                `INSERT INTO delivery_logs (id, rule_id, brief_id, story_id, idempotency_key, status, created_at) VALUES (?, ?, ?, ?, ?, 'queued', ?)`,
            ).run(logId, rule.id, input.briefId ?? null, input.storyId ?? null, input.idempotencyKey, now);
        } else {
            db.query("UPDATE delivery_logs SET status = 'queued', error_code = NULL, error_message = NULL WHERE id = ?").run(logId);
        }
        // queued 之后的任何步骤抛错（密钥库不可读等）都要收尾成 failed：停在 queued 会让同一幂等键永远被当作“正在发送”。
        try {
            if (input.force !== true && cooldown.cooling(rule, now)) return settle("skipped", "cooldown");
            const target = await readTarget(rule.target_secret_ref);
            if (target === null) return settle("failed", "target_secret_missing");
            const sent = await send(target, input.text);
            if (!sent.ok) return settle("failed", sent.errorCode);
            cooldown.sent(rule);
            return settle("sent", null);
        } catch (error) {
            deps.report("cosmos.qq.deliver-failed", "QQ delivery step threw", {error: error instanceof Error ? error.name : "unknown"});
            return settle("failed", "deliver_error");
        }
    };

    const deliver: CosmosQqService["deliver"] = (input) => dispatch(input, ruleCooldown);

    // 冷却靠读已送达的账本行判断，发送还在途时看不到：同一目标的手动推送排队执行，后一次能看到前一次的结果。
    const push: CosmosQqService["push"] = ({ruleId, contentKey, ...content}) => {
        const run = (pushTails.get(ruleId) ?? Promise.resolve()).then(
            () => dispatch({...content, ruleId, idempotencyKey: `push:${ruleId}:${contentKey}`}, manualCooldown),
        );
        pushTails.set(ruleId, run.catch(() => undefined));
        return run;
    };

    const acceptEvent: CosmosQqService["acceptEvent"] = async (rawBody, headers) => {
        const token = await secrets.read(LLBOT_TOKEN_SECRET_REF);
        if (token !== null) {
            const bearer = headers.authorization !== null && digestEquals(headers.authorization, `Bearer ${token}`);
            let signed = false;
            if (headers.signature?.startsWith("sha1=")) {
                const expected = createHmac("sha1", token).update(rawBody).digest();
                const given = Buffer.from(headers.signature.slice(5), "hex");
                signed = given.length === expected.length && timingSafeEqual(given, expected);
            }
            if (!bearer && !signed) return "unauthorized";
        }
        let event: OneBotMessage & {post_type?: string; message_type?: string; group_id?: number | string};
        try {
            event = JSON.parse(rawBody) as typeof event;
        } catch {
            return "ignored";
        }
        if (event.post_type !== "message" || event.message_type !== "group" || event.group_id === undefined) return "ignored";
        for (const row of selectGroups.all()) {
            if (row.enabled !== 1 || row.secret_ref === null) continue;
            if ((await secrets.read(row.secret_ref)) === String(event.group_id)) {
                if (event.self_id !== undefined) selfId = String(event.self_id);
                await ingestMessages(row, [event]);
                return "accepted";
            }
        }
        return "ignored";
    };

    return {
        getConnection,
        setConnection,
        probe,
        listGroups: () => selectGroups.all().map(toGroupView),
        addGroup,
        updateGroup,
        removeGroup,
        pollGroup,
        pollAll,
        listRules: () => Promise.all(selectRules.all().map(toRuleView)),
        addRule,
        removeRule,
        deliver,
        push,
        sendToGroup,
        acceptEvent,
        onMessages: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        redact,
        /** 启动期装载：把已配置的群号、目标与令牌读进脱敏表，并同步令牌是否存在。 */
        async initialize() {
            tokenPresent = await secrets.has(LLBOT_TOKEN_SECRET_REF);
            await loadSensitive();
            // 启动时还停在 queued 的，是上个进程没等到结果就退出了。不改成 failed，同一幂等键会一直被当作“正在发送”。
            // 那次请求可能已经到了 LLBot，重试会再发一条；宁可重发，也不让这条内容永远推不出去。
            db.query("UPDATE delivery_logs SET status = 'failed', error_code = 'interrupted', error_message = 'interrupted' WHERE status = 'queued'").run();
        },
    };
}
