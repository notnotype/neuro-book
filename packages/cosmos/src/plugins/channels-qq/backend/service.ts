/**
 * QQ 渠道服务：群监听配置、拉取与接收入库、推送规则与送达账本、探活。
 *
 * 数据边界（安全红线）：
 * - 真实群号存 `cosmos.secrets`（`sec_qq_listen_<sourceId>`，推送目标 `sec_qq_push_<ruleId>`），令牌存 `sec_llbot_conn_default`；
 * - SQLite（`sources`、`items`、`delivery_*`）只存别名、掩码与 `secret_ref`；
 * - 内存里的 `sensitive` 表（真实值到掩码）只用来给文字做 `redact`，从不出进程；
 * - 错误说明只写类别与码，不回显 LLBot 的响应正文。
 */

import {createHmac, timingSafeEqual} from "node:crypto";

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
        if (input.baseUrl !== undefined) {
            let parsed: URL;
            try {
                parsed = new URL(input.baseUrl);
            } catch {
                throw new Error("LLBot address must be an absolute http(s) URL.");
            }
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("LLBot address must be an absolute http(s) URL.");
            const result = await settings.set(QQ_SETTING_KEYS.baseUrl, parsed.origin);
            if (!result.ok) throw new Error("Could not save the LLBot address.");
        }
        if (input.token !== undefined) {
            await secrets.put(LLBOT_TOKEN_SECRET_REF, input.token);
            remember(input.token, "token_***");
            tokenPresent = true;
            selfId = null;
        } else if (input.clearToken === true) {
            await secrets.delete(LLBOT_TOKEN_SECRET_REF);
            tokenPresent = false;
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
            const raw = await secrets.read(row.secret_ref);
            if (raw !== null) sensitive.delete(raw);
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

    const send = async (target: PushTarget, text: string): Promise<{ok: boolean; errorCode: string | null}> => {
        const result = target.kind === "group"
            ? await client.call("send_group_msg", {group_id: toOneBotId(target.id), message: text})
            : await client.call("send_private_msg", {user_id: toOneBotId(target.id), message: text});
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

    const deliver: CosmosQqService["deliver"] = async (input): Promise<QqDeliveryResult> => {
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
        if (input.force !== true && rule.last_sent_at !== null && now - rule.last_sent_at < rule.cooldown_seconds * 1000) {
            return settle("skipped", "cooldown");
        }
        const target = await readTarget(rule.target_secret_ref);
        if (target === null) return settle("failed", "target_secret_missing");
        const sent = await send(target, input.text);
        if (!sent.ok) return settle("failed", sent.errorCode);
        db.query("UPDATE delivery_rules SET last_sent_at = ?, updated_at = ? WHERE id = ?").run(clock.now(), clock.now(), rule.id);
        return settle("sent", null);
    };

    const acceptEvent: CosmosQqService["acceptEvent"] = async (rawBody, headers) => {
        const token = await secrets.read(LLBOT_TOKEN_SECRET_REF);
        if (token !== null) {
            const bearer = headers.authorization === `Bearer ${token}`;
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
        },
    };
}
