/**
 * Watchdog 服务：规则、告警、处理动作、SSE 事件扇出与双通道通知。
 *
 * 时序与所有权：
 * - 对 QQ 渠道的入库订阅只把批次排进内部串行队列（`queue`），规则评估在队列里按序做，同一批消息里的告警顺序稳定；
 *   通知（QQ 回推、邮件）排进另一条串行队列（`notifyQueue`），慢的或卡住的 SMTP 只拖慢后续通知，不会拖停规则评估与告警入库；
 * - 正则规则在可强杀的子进程里匹配（`regex-runner`），超时的规则被停用并留下可见原因；
 * - 语义分诊每次都是一次模型调用，受每条消息与每个窗口的次数上限约束，超限只跳过语义规则；
 * - 告警一律落库（保留审计），通知受规则的冷却窗口约束，静默（snooze）则连告警都不产生；
 * - 机器人自己发出的消息（`fromSelf`）不参与评估，否则回推的告警会被拉回来再次触发；
 * - 告警、邮件正文里只有脱敏文字：别名、掩码账号，真实群号与令牌不进这里。
 */

import {newId} from "cosmos/shared/ids";

import type {CosmosQqService, IngestedQqMessage} from "cosmos/plugins/channels-qq/shared/contracts";
import type {CosmosSecretsService} from "cosmos/plugins/secrets/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";

import {SMTP_SECRET_REF, WATCHDOG_SETTING_KEYS} from "../shared/contracts";
import type {
    AlertContextView,
    CosmosWatchdogService,
    EmailConfigInput,
    EmailConfigView,
    WatchdogAlertStatus,
    WatchdogAlertView,
    WatchdogEvent,
    WatchdogNotify,
    WatchdogRuleInput,
    WatchdogRuleKind,
    WatchdogRuleView,
    WatchdogSeverity,
    WatchdogStatusView,
} from "../shared/contracts";
import {createRegexRunner} from "./regex-runner";
import type {RegexRunner} from "./regex-runner";
import {compileRulePattern, keywordList, matchRule} from "./rule-match";
import {DEFAULT_SMTP_LIMITS, isValidMailbox, probeSmtp, sendSmtpMail} from "./smtp-client";
import type {SmtpConnectionConfig, SmtpCredentials, SmtpLimits} from "./smtp-client";

/** `null`：模型不可用或调用失败；`"timeout"`：超过调用时限。两者都不命中。 */
export type SemanticClassifier = (text: string, criterion: string) => Promise<boolean | null | "timeout">;

export interface WatchdogDeps {
    readonly storage: CosmosStorageService;
    readonly secrets: CosmosSecretsService;
    readonly settings: CosmosSettingsService;
    readonly qq: CosmosQqService;
    readonly clock: {now(): number};
    readonly pollSeconds: () => number;
    /** 可选的语义分诊；缺省或返回 null（模型不可用）时语义规则不命中。 */
    readonly classify?: SemanticClassifier;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 取 SMTP 超时上限；缺省用默认值。每次发信与探活前读取，设置改动即时生效。 */
    readonly smtpLimits?: () => SmtpLimits;
    /** 取单条正则的匹配上限（毫秒）。 */
    readonly regexTimeoutMs?: () => number;
    /** 取语义分诊预算。 */
    readonly semanticBudget?: () => SemanticBudget;
}

export interface SemanticBudget {
    readonly perMessage: number;
    readonly perWindow: number;
    readonly windowSeconds: number;
}

export const DEFAULT_SEMANTIC_BUDGET: SemanticBudget = {perMessage: 3, perWindow: 60, windowSeconds: 60};
export const DEFAULT_REGEX_TIMEOUT_MS = 500;

interface RuleRow {
    id: string;
    name: string;
    enabled: number;
    kind: WatchdogRuleKind;
    pattern: string;
    source_id: string | null;
    severity: WatchdogSeverity;
    cooldown_seconds: number;
    notify_json: string;
    last_hit_at: number | null;
    snoozed_until: number | null;
}

interface AlertRow {
    id: string;
    rule_id: string;
    rule_name: string;
    item_id: string;
    source_id: string;
    group_alias: string;
    severity: WatchdogSeverity;
    status: WatchdogAlertStatus;
    reason: string;
    matched_excerpt: string;
    notified_json: string;
    created_at: number;
}

interface StoredSmtp {
    host: string;
    port: number;
    security: "none" | "starttls" | "tls";
    from: string;
    to: string[];
    ca?: string;
}

/** 加密存储里的凭据：连同它登录的服务器一起存，服务器变了就不再认。 */
interface StoredCredentials extends SmtpCredentials {
    readonly binding: string;
}

/** 只有回环主机允许 `security: "none"` 带凭据：明文 AUTH 发到别处等于把密码送给链路上的任何人。 */
function isLoopbackHost(host: string): boolean {
    const bare = host.replace(/^\[|\]$/gu, "").toLowerCase();
    return bare === "localhost" || bare === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(bare);
}

const bindingOf = (smtp: {readonly host: string; readonly port: number; readonly security: string}): string => `${smtp.host.toLowerCase()}:${String(smtp.port)}:${smtp.security}`;

const SEVERITY_LABEL: Readonly<Record<WatchdogSeverity, string>> = {normal: "提示", watch: "关注", alert: "告警"};
const EXCERPT_LENGTH = 160;

export function createWatchdogService(deps: WatchdogDeps): CosmosWatchdogService & {initialize(): Promise<void>; attach(): () => void; close(): void} {
    const {storage, secrets, settings, qq, clock} = deps;
    const db = storage.db;
    const listeners = new Set<(event: WatchdogEvent) => void>();
    let queue: Promise<unknown> = Promise.resolve();
    let notifyQueue: Promise<unknown> = Promise.resolve();
    let hasCredentials = false;
    const regexRunner: RegexRunner = createRegexRunner();
    const semanticWindow = {startedAt: Number.NEGATIVE_INFINITY, used: 0, reported: new Set<string>()};

    const selectRules = db.query<RuleRow, []>(
        "SELECT id, name, enabled, kind, pattern, source_id, severity, cooldown_seconds, notify_json, last_hit_at, snoozed_until FROM watchdog_rules ORDER BY created_at, rowid",
    );
    const selectRule = db.query<RuleRow, [string]>(
        "SELECT id, name, enabled, kind, pattern, source_id, severity, cooldown_seconds, notify_json, last_hit_at, snoozed_until FROM watchdog_rules WHERE id = ?",
    );
    const alertSelect = `SELECT a.id, a.rule_id, r.name AS rule_name, a.item_id, a.source_id, s.name AS group_alias, a.severity, a.status,
            a.reason, a.matched_excerpt, a.notified_json, a.created_at
         FROM watchdog_alerts a JOIN watchdog_rules r ON r.id = a.rule_id JOIN sources s ON s.id = a.source_id`;

    const emit = (event: WatchdogEvent): void => {
        for (const listener of [...listeners]) {
            try {
                listener(event);
            } catch (error) {
                deps.report("cosmos.watchdog.listener-failed", "A watchdog listener threw", {error: error instanceof Error ? error.message : "unknown"});
            }
        }
    };

    // 系统停用原因存在 connector_state 里，不动业务表结构；规则被删或模式改过时一并清掉。
    const disabledKey = (ruleId: string): string => `disabled:${ruleId}`;
    const readDisabledReason = (ruleId: string): WatchdogRuleView["disabledReason"] => {
        const row = db.query<{value_json: string}, [string]>("SELECT value_json FROM connector_state WHERE namespace = 'watchdog' AND key = ?").get(disabledKey(ruleId));
        return row === null ? null : (JSON.parse(row.value_json) as WatchdogRuleView["disabledReason"]);
    };
    const clearDisabledReason = (ruleId: string): void => {
        db.query("DELETE FROM connector_state WHERE namespace = 'watchdog' AND key = ?").run(disabledKey(ruleId));
    };
    const disableRule = (ruleId: string, reason: NonNullable<WatchdogRuleView["disabledReason"]>): void => {
        const now = clock.now();
        db.query("UPDATE watchdog_rules SET enabled = 0, updated_at = ? WHERE id = ?").run(now, ruleId);
        db.query(
            `INSERT INTO connector_state (namespace, key, value_json, version, updated_at) VALUES ('watchdog', ?, ?, 1, ?)
             ON CONFLICT(namespace, key) DO UPDATE SET value_json = excluded.value_json, version = version + 1, updated_at = excluded.updated_at`,
        ).run(disabledKey(ruleId), JSON.stringify(reason), now);
        emit({type: "status", status: status()});
    };

    const toRuleView = (row: RuleRow): WatchdogRuleView => ({
        id: row.id,
        name: row.name,
        enabled: row.enabled === 1,
        kind: row.kind,
        pattern: row.pattern,
        sourceId: row.source_id,
        severity: row.severity,
        cooldownSeconds: row.cooldown_seconds,
        notify: JSON.parse(row.notify_json) as WatchdogNotify,
        lastHitAt: row.last_hit_at,
        snoozedUntil: row.snoozed_until,
        disabledReason: row.enabled === 1 ? null : readDisabledReason(row.id),
    });

    const toAlertView = (row: AlertRow): WatchdogAlertView => ({
        id: row.id,
        ruleId: row.rule_id,
        ruleName: row.rule_name,
        itemId: row.item_id,
        sourceId: row.source_id,
        groupAlias: row.group_alias,
        severity: row.severity,
        status: row.status,
        reason: row.reason,
        excerpt: row.matched_excerpt,
        notified: JSON.parse(row.notified_json) as Record<string, string>,
        createdAt: row.created_at,
    });

    const alertById = (id: string): WatchdogAlertView | null => {
        const row = db.query<AlertRow, [string]>(`${alertSelect} WHERE a.id = ?`).get(id);
        return row === null ? null : toAlertView(row);
    };

    // ---- 规则 ----

    const validateRule = (input: {kind: WatchdogRuleKind; pattern: string; sourceId: string | null}): void => {
        if (input.kind !== "mention" && input.pattern.trim() === "") throw new Error("Rule pattern is required for this rule kind.");
        if (input.kind === "keyword" && keywordList(input.pattern).length === 0) throw new Error("Keyword rule needs at least one keyword.");
        if (input.kind === "regex") {
            const compiled = compileRulePattern(input.pattern);
            if (!compiled.ok) throw new Error(compiled.reason);
        }
        if (input.sourceId !== null) {
            const source = db.query<{id: string}, [string]>("SELECT id FROM sources WHERE id = ? AND kind = 'qq_group' AND deleted_at IS NULL").get(input.sourceId);
            if (source === null) throw new Error("Rule source must be an existing QQ group source.");
        }
    };

    const addRule: CosmosWatchdogService["addRule"] = (input: WatchdogRuleInput) => {
        const pattern = input.pattern ?? "";
        const sourceId = input.sourceId ?? null;
        validateRule({kind: input.kind, pattern, sourceId});
        const id = newId("wd");
        const now = clock.now();
        db.query(
            `INSERT INTO watchdog_rules (id, name, enabled, kind, pattern, source_id, severity, cooldown_seconds, notify_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, input.name, input.enabled === false ? 0 : 1, input.kind, pattern, sourceId, input.severity ?? "watch", input.cooldownSeconds ?? 300, JSON.stringify(input.notify ?? {}), now, now);
        emit({type: "status", status: status()});
        return toRuleView(selectRule.get(id)!);
    };

    const updateRule: CosmosWatchdogService["updateRule"] = (id, patch) => {
        const row = selectRule.get(id);
        if (row === null) return null;
        const next = {
            kind: patch.kind ?? row.kind,
            pattern: patch.pattern ?? row.pattern,
            sourceId: patch.sourceId === undefined ? row.source_id : patch.sourceId,
        };
        validateRule(next);
        // 模式、类型改了或被重新启用，之前“匹配超时”的结论不再适用。
        if (patch.pattern !== undefined || patch.kind !== undefined || patch.enabled === true) clearDisabledReason(id);
        db.query(
            `UPDATE watchdog_rules SET name = ?, enabled = ?, kind = ?, pattern = ?, source_id = ?, severity = ?, cooldown_seconds = ?, notify_json = ?, updated_at = ? WHERE id = ?`,
        ).run(
            patch.name ?? row.name,
            patch.enabled === undefined ? row.enabled : patch.enabled ? 1 : 0,
            next.kind,
            next.pattern,
            next.sourceId,
            patch.severity ?? row.severity,
            patch.cooldownSeconds ?? row.cooldown_seconds,
            patch.notify === undefined ? row.notify_json : JSON.stringify(patch.notify),
            clock.now(),
            id,
        );
        emit({type: "status", status: status()});
        return toRuleView(selectRule.get(id)!);
    };

    const removeRule: CosmosWatchdogService["removeRule"] = (id) => {
        const removed = db.query("DELETE FROM watchdog_rules WHERE id = ?").run(id).changes > 0;
        if (removed) clearDisabledReason(id);
        if (removed) emit({type: "status", status: status()});
        return removed;
    };

    const snoozeRule: CosmosWatchdogService["snoozeRule"] = (id, minutes) => {
        if (selectRule.get(id) === null) return null;
        db.query("UPDATE watchdog_rules SET snoozed_until = ?, updated_at = ? WHERE id = ?").run(minutes === 0 ? null : clock.now() + minutes * 60_000, clock.now(), id);
        return toRuleView(selectRule.get(id)!);
    };

    // ---- 告警处理 ----

    const listAlerts: CosmosWatchdogService["listAlerts"] = (filter = {}) => {
        const limit = Math.max(1, Math.min(200, filter.limit ?? 50));
        const rows = filter.status === undefined
            ? db.query<AlertRow, [number]>(`${alertSelect} ORDER BY a.created_at DESC, a.rowid DESC LIMIT ?`).all(limit)
            : db.query<AlertRow, [string, number]>(`${alertSelect} WHERE a.status = ? ORDER BY a.created_at DESC, a.rowid DESC LIMIT ?`).all(filter.status, limit);
        return rows.map(toAlertView);
    };

    const changeStatus = (ids: readonly string[], from: readonly WatchdogAlertStatus[], to: WatchdogAlertStatus): number => {
        let changed = 0;
        for (const id of ids) {
            const result = db.query(`UPDATE watchdog_alerts SET status = ?, updated_at = ? WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`).run(to, clock.now(), id, ...from);
            if (result.changes > 0) {
                changed += 1;
                const view = alertById(id);
                if (view !== null) emit({type: "alert", alert: view});
            }
        }
        if (changed > 0) emit({type: "status", status: status()});
        return changed;
    };

    const markRead: CosmosWatchdogService["markRead"] = (ids) => changeStatus(ids, ["open"], "read");

    const resolve: CosmosWatchdogService["resolve"] = (target) => {
        let ids: string[];
        if (target.all === true) {
            ids = db.query<{id: string}, []>("SELECT id FROM watchdog_alerts WHERE status != 'resolved'").all().map((row) => row.id);
        } else if (target.ruleId !== undefined) {
            ids = db.query<{id: string}, [string]>("SELECT id FROM watchdog_alerts WHERE rule_id = ? AND status != 'resolved'").all(target.ruleId).map((row) => row.id);
        } else {
            ids = [...(target.ids ?? [])];
        }
        return changeStatus(ids, ["open", "read"], "resolved");
    };

    const context: CosmosWatchdogService["context"] = (alertId, radius = 8) => {
        const alert = alertById(alertId);
        if (alert === null) return null;
        const hit = db.query<{published_at: number | null; captured_at: number}, [string]>("SELECT published_at, captured_at FROM items WHERE id = ?").get(alert.itemId);
        const anchor = hit?.published_at ?? hit?.captured_at ?? 0;
        const columns = "id, author_name, author_handle, content_text, published_at";
        type Row = {id: string; author_name: string | null; author_handle: string | null; content_text: string; published_at: number | null};
        const before = db.query<Row, [string, number, number]>(`SELECT ${columns} FROM items WHERE source_id = ? AND COALESCE(published_at, captured_at) < ? ORDER BY COALESCE(published_at, captured_at) DESC, id DESC LIMIT ?`).all(alert.sourceId, anchor, radius).reverse();
        const atOrAfter = db.query<Row, [string, number, number]>(`SELECT ${columns} FROM items WHERE source_id = ? AND COALESCE(published_at, captured_at) >= ? ORDER BY COALESCE(published_at, captured_at), id LIMIT ?`).all(alert.sourceId, anchor, radius + 1);
        const messages: AlertContextView["messages"] = [...before, ...atOrAfter].map((row) => ({
            itemId: row.id,
            authorName: row.author_name,
            authorHandle: row.author_handle,
            text: row.content_text,
            publishedAt: row.published_at,
            isHit: row.id === alert.itemId,
        }));
        return {alert, group: {alias: alert.groupAlias}, messages};
    };

    // ---- 状态 ----

    const status = (): WatchdogStatusView => {
        const groups = qq.listGroups().filter((group) => group.enabled);
        const enabledRules = selectRules.all().filter((rule) => rule.enabled === 1).length;
        const failing = groups.filter((group) => group.lastError !== null);
        const open = db.query<{n: number}, []>("SELECT count(*) AS n FROM watchdog_alerts WHERE status = 'open'").get()?.n ?? 0;
        const smtp = readSmtp();

        const channels: Array<{id: string; name: string; status: "healthy" | "standby" | "degraded"; detail: string}> = [
            {id: "qq", name: "QQ", status: groups.length === 0 ? "standby" : failing.length > 0 ? "degraded" : "healthy", detail: groups.length === 0 ? "未配置监听群" : `${String(groups.length - failing.length)}/${String(groups.length)} 个群正常`},
            {id: "email", name: "邮件", status: smtp === null ? "standby" : "healthy", detail: smtp === null ? "未配置 SMTP" : `${smtp.host}:${String(smtp.port)}`},
        ];

        const extraSources = db.query<{kind: string; enabled: number; last_error: string | null}, []>(
            "SELECT kind, enabled, last_error FROM sources WHERE kind IN ('bilibili', 'x') AND deleted_at IS NULL",
        ).all();
        const biliSources = extraSources.filter((row) => row.kind === "bilibili" && row.enabled === 1);
        if (biliSources.length > 0) {
            const biliFailing = biliSources.find((row) => row.last_error !== null);
            channels.push({
                id: "bilibili",
                name: "B 站",
                status: biliFailing ? "degraded" : "healthy",
                detail: biliFailing?.last_error ?? `${String(biliSources.length)} 条采集流正常`,
            });
        }

        const xMetaRow = db.query<{value_json: string}, []>(
            "SELECT value_json FROM connector_state WHERE namespace = 'x' AND key = 'meta'",
        ).get();
        let xPausedReason: string | null = null;
        if (xMetaRow !== null) {
            try {
                const parsed = JSON.parse(xMetaRow.value_json) as {paused?: boolean; pausedReason?: string | null};
                if (parsed.paused === true) xPausedReason = parsed.pausedReason ?? "登录态失效/触发风控，请重新同步";
            } catch {
                // 忽略损坏状态
            }
        }
        const xSources = extraSources.filter((row) => row.kind === "x" && row.enabled === 1);
        if (xSources.length > 0 || xPausedReason !== null) {
            const xFailing = xSources.find((row) => row.last_error !== null);
            channels.push({
                id: "x",
                name: "X",
                status: xPausedReason !== null || xFailing ? "degraded" : "healthy",
                detail: xPausedReason ?? xFailing?.last_error ?? `${String(xSources.length)} 条采集流正常`,
            });
        }

        const extraDegraded = channels.some((entry) => (entry.id === "bilibili" || entry.id === "x") && entry.status === "degraded");
        const activeCount = groups.length + biliSources.length + xSources.length;
        const state = (groups.length === 0 || enabledRules === 0) && !extraDegraded
            ? "idle"
            : failing.length > 0 || extraDegraded
                ? "degraded"
                : "watching";

        return {
            state,
            summary: state === "idle"
                ? "未启用值守"
                : xPausedReason !== null
                    ? `X 通道已暂停：${xPausedReason}`
                    : `值守中 · ${String(groups.length)} 个群 · ${String(enabledRules)} 条规则`,
            activeSources: activeCount,
            lastBeatIso: new Date(clock.now()).toISOString(),
            nextCheckSeconds: deps.pollSeconds(),
            openAlerts: open,
            channels,
        };
    };

    // ---- 邮件通道 ----

    const readSmtp = (): StoredSmtp | null => {
        const raw = settings.get<StoredSmtp | null>(WATCHDOG_SETTING_KEYS.smtp, null);
        return raw !== null && typeof raw === "object" && typeof raw.host === "string" ? raw : null;
    };

    /**
     * 只返回绑定在当前 `host:port:security` 上、且连接方式允许发送的凭据。
     * 密码不能因为用户改了服务器地址就悄悄发往新主机，也不能在非回环的明文连接上发送。
     */
    const readCredentials = async (smtp: StoredSmtp): Promise<SmtpCredentials | null> => {
        const raw = await secrets.read(SMTP_SECRET_REF);
        if (raw === null) return null;
        try {
            const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
            if (typeof parsed.username !== "string" || typeof parsed.password !== "string") return null;
            if (parsed.binding !== bindingOf(smtp)) return null;
            if (smtp.security === "none" && !isLoopbackHost(smtp.host)) return null;
            return {username: parsed.username, password: parsed.password};
        } catch {
            return null;
        }
    };

    const smtpLimits = (): SmtpLimits => deps.smtpLimits?.() ?? DEFAULT_SMTP_LIMITS;

    const connectionOf = (smtp: StoredSmtp): SmtpConnectionConfig => ({host: smtp.host, port: smtp.port, security: smtp.security, ...(smtp.ca === undefined ? {} : {ca: smtp.ca})});

    const getEmailConfig = (): EmailConfigView => {
        const smtp = readSmtp();
        return {configured: smtp !== null, host: smtp?.host ?? null, port: smtp?.port ?? null, security: smtp?.security ?? "starttls", from: smtp?.from ?? null, to: smtp?.to ?? [], hasCredentials};
    };

    const setEmailConfig = async (input: EmailConfigInput): Promise<EmailConfigView> => {
        if (![input.from, ...input.to].every(isValidMailbox)) throw new Error("From and To must be plain ASCII mailbox addresses.");
        const stored: StoredSmtp = {host: input.host, port: input.port, security: input.security, from: input.from, to: [...input.to], ...(input.ca === undefined ? {} : {ca: input.ca})};
        const providesCredentials = input.username !== undefined && input.password !== undefined;
        if (input.security === "none" && !isLoopbackHost(input.host) && providesCredentials) {
            throw new Error("Credentials may only be sent unencrypted to a loopback host; use starttls or tls.");
        }
        const previous = readSmtp();
        const written = await settings.set(WATCHDOG_SETTING_KEYS.smtp, stored);
        if (!written.ok) throw new Error("Could not save the SMTP settings.");
        if (input.username !== undefined && input.password !== undefined) {
            const credentials: StoredCredentials = {username: input.username, password: input.password, binding: bindingOf(stored)};
            await secrets.put(SMTP_SECRET_REF, JSON.stringify(credentials));
            hasCredentials = true;
        } else if (hasCredentials && (previous === null || bindingOf(previous) !== bindingOf(stored))) {
            // 服务器变了又没给新密码：旧密码是为旧服务器存的，直接清掉，要求重新填写。
            await secrets.delete(SMTP_SECRET_REF);
            hasCredentials = false;
        }
        emit({type: "status", status: status()});
        return getEmailConfig();
    };

    const probeEmail = async () => {
        const smtp = readSmtp();
        if (smtp === null) return {ok: false, code: "not_configured", latencyMs: 0, starttls: false, authMethods: [], authenticated: false};
        return probeSmtp(connectionOf(smtp), await readCredentials(smtp), smtpLimits());
    };

    const sendMail = async (subject: string, text: string): Promise<{ok: boolean; code: string | null}> => {
        const smtp = readSmtp();
        if (smtp === null) return {ok: false, code: "not_configured"};
        try {
            await sendSmtpMail(connectionOf(smtp), await readCredentials(smtp), {from: smtp.from, to: smtp.to, subject, text}, smtpLimits());
            return {ok: true, code: null};
        } catch (error) {
            return {ok: false, code: error instanceof Error && "code" in error ? String((error as {code: unknown}).code) : "protocol_error"};
        }
    };

    // ---- 评估与通知 ----

    const lastNotifiedKey = (ruleId: string): string => `notified:${ruleId}`;
    const readLastNotified = (ruleId: string): number | null => {
        const row = db.query<{value_json: string}, [string]>("SELECT value_json FROM connector_state WHERE namespace = 'watchdog' AND key = ?").get(lastNotifiedKey(ruleId));
        return row === null ? null : (JSON.parse(row.value_json) as number);
    };
    const writeLastNotified = (ruleId: string, at: number): void => {
        db.query(
            `INSERT INTO connector_state (namespace, key, value_json, version, updated_at) VALUES ('watchdog', ?, ?, 1, ?)
             ON CONFLICT(namespace, key) DO UPDATE SET value_json = excluded.value_json, version = version + 1, updated_at = excluded.updated_at`,
        ).run(lastNotifiedKey(ruleId), JSON.stringify(at), clock.now());
    };

    const notify = async (rule: RuleRow, alert: WatchdogAlertView, now: number): Promise<Record<string, string>> => {
        const settings_ = JSON.parse(rule.notify_json) as WatchdogNotify;
        const notified: Record<string, string> = {};
        if (settings_.qqRuleId === undefined && settings_.email !== true) return notified;
        const lastNotified = readLastNotified(rule.id);
        if (lastNotified !== null && now - lastNotified < rule.cooldown_seconds * 1000) {
            if (settings_.qqRuleId !== undefined) notified["qq"] = "cooldown";
            if (settings_.email === true) notified["email"] = "cooldown";
            return notified;
        }
        const body = `来源：${alert.groupAlias}\n原因：${alert.reason}\n内容：${alert.excerpt}`;
        let delivered = false;
        if (settings_.qqRuleId !== undefined) {
            const result = await qq.deliver({
                ruleId: settings_.qqRuleId,
                text: `【Cosmos ${SEVERITY_LABEL[alert.severity]}】${rule.name}\n${body}`,
                idempotencyKey: `alert:${alert.id}:qq`,
            });
            notified["qq"] = result.errorCode === null ? result.status : `${result.status}:${result.errorCode}`;
            if (result.status === "sent" || result.status === "duplicate") delivered = true;
        }
        if (settings_.email === true) {
            const sent = await sendMail(`[Cosmos][${SEVERITY_LABEL[alert.severity]}] ${rule.name}`, `${body}\n\n告警 ID：${alert.id}`);
            notified["email"] = sent.ok ? "sent" : `failed:${sent.code ?? "unknown"}`;
            if (sent.ok) delivered = true;
        }
        // 冷却只在至少一个通道真的送达后才开始：一次瞬时故障不该吞掉冷却窗口内所有后续通知。
        if (delivered) writeLastNotified(rule.id, now);
        return notified;
    };

    /** 通知排进独立串行队列：冷却读写仍是单写者，而 SMTP 或 LLBot 慢时评估与入库不受影响。 */
    const enqueueNotify = (rule: RuleRow, alert: WatchdogAlertView, now: number): void => {
        notifyQueue = notifyQueue.then(async () => {
            const notified = await notify(rule, alert, now);
            if (Object.keys(notified).length > 0) {
                db.query("UPDATE watchdog_alerts SET notified_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(notified), clock.now(), alert.id);
                const updated = alertById(alert.id);
                if (updated !== null) emit({type: "alert", alert: updated});
            }
        }).catch((error: unknown) => {
            deps.report("cosmos.watchdog.notify-failed", "Watchdog notification failed", {ruleId: rule.id, error: error instanceof Error ? error.name : "unknown"});
        });
    };

    /** 申请一次语义分诊名额；超限时只跳过语义规则，确定性规则不受影响，并在每个窗口里为每种超限记一次诊断。 */
    const takeSemanticSlot = (usedForMessage: number): boolean => {
        const budget = deps.semanticBudget?.() ?? DEFAULT_SEMANTIC_BUDGET;
        const now = clock.now();
        if (now - semanticWindow.startedAt >= budget.windowSeconds * 1000) {
            semanticWindow.startedAt = now;
            semanticWindow.used = 0;
            semanticWindow.reported.clear();
        }
        const exhausted = usedForMessage >= budget.perMessage ? "message" : semanticWindow.used >= budget.perWindow ? "window" : null;
        if (exhausted !== null) {
            if (!semanticWindow.reported.has(exhausted)) {
                semanticWindow.reported.add(exhausted);
                deps.report("cosmos.watchdog.semantic-budget", "Semantic triage skipped: budget exhausted", {scope: exhausted, perMessage: budget.perMessage, perWindow: budget.perWindow, windowSeconds: budget.windowSeconds});
            }
            return false;
        }
        semanticWindow.used += 1;
        return true;
    };

    interface EvaluationState {
        semanticCalls: number;
    }

    const matches = async (rule: RuleRow, message: IngestedQqMessage, state: EvaluationState): Promise<string | null> => {
        if (rule.kind === "semantic") {
            if (deps.classify === undefined || message.text.length < 6) return null;
            if (!takeSemanticSlot(state.semanticCalls)) return null;
            state.semanticCalls += 1;
            const verdict = await deps.classify(message.text, rule.pattern);
            if (verdict === "timeout") {
                // 评估队列在等模型：端点挂住时让本窗口剩下的语义判断全部跳过，否则每条消息都要再等一个超时。
                semanticWindow.used = Number.POSITIVE_INFINITY;
                deps.report("cosmos.watchdog.semantic-timeout", "Semantic triage timed out; skipped for the rest of the window", {ruleId: rule.id});
                return null;
            }
            return verdict === true ? `语义命中「${rule.pattern}」` : null;
        }
        const result = await matchRule({kind: rule.kind, pattern: rule.pattern, text: message.text, mentionsSelf: message.mentionsSelf}, regexRunner, deps.regexTimeoutMs?.() ?? DEFAULT_REGEX_TIMEOUT_MS);
        switch (result.status) {
            case "hit":
                return result.reason;
            case "regex_timeout":
                // 这条正则在硬时限内没跑完，继续留着只会让每条消息都等一个超时：停用并让用户在规则列表里看到原因。
                disableRule(rule.id, "regex_timeout");
                deps.report("cosmos.watchdog.regex-timeout", "Regex rule disabled: matching exceeded the time limit", {ruleId: rule.id});
                return null;
            case "regex_unavailable":
                deps.report("cosmos.watchdog.regex-unavailable", "Regex matcher process is unavailable", {ruleId: rule.id});
                return null;
            case "miss":
                return null;
        }
    };

    const runEvaluate = async (messages: readonly IngestedQqMessage[]): Promise<WatchdogAlertView[]> => {
        const created: WatchdogAlertView[] = [];
        for (const message of messages) {
            if (message.fromSelf) continue;
            const state: EvaluationState = {semanticCalls: 0};
            for (const rule of selectRules.all()) {
                if (rule.enabled !== 1) continue;
                if (rule.source_id !== null && rule.source_id !== message.sourceId) continue;
                if (rule.snoozed_until !== null && rule.snoozed_until > clock.now()) continue;
                let reason: string | null;
                try {
                    reason = await matches(rule, message, state);
                } catch (error) {
                    deps.report("cosmos.watchdog.match-failed", "Rule evaluation failed", {ruleId: rule.id, error: error instanceof Error ? error.name : "unknown"});
                    continue;
                }
                if (reason === null) continue;
                const alertId = newId("alert");
                const now = clock.now();
                const inserted = db.query(
                    `INSERT OR IGNORE INTO watchdog_alerts (id, rule_id, item_id, source_id, severity, reason, matched_excerpt, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                ).run(alertId, rule.id, message.itemId, message.sourceId, rule.severity, reason, message.text.slice(0, EXCERPT_LENGTH), now, now);
                if (inserted.changes === 0) continue;
                db.query("UPDATE watchdog_rules SET last_hit_at = ?, updated_at = ? WHERE id = ?").run(now, now, rule.id);
                const initial = alertById(alertId)!;
                emit({type: "alert", alert: initial});
                emit({type: "status", status: status()});
                enqueueNotify(rule, initial, now);
                created.push(initial);
            }
        }
        return created;
    };

    const evaluate: CosmosWatchdogService["evaluate"] = (messages) => {
        const task = queue.then(() => runEvaluate(messages));
        queue = task.catch((error: unknown) => {
            deps.report("cosmos.watchdog.evaluate-failed", "Watchdog evaluation failed", {error: error instanceof Error ? error.name : "unknown"});
        });
        return task;
    };

    return {
        listRules: () => selectRules.all().map(toRuleView),
        addRule,
        updateRule,
        removeRule,
        snoozeRule,
        listAlerts,
        markRead,
        resolve,
        context,
        status,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        evaluate,
        idle: async () => {
            await queue;
            await notifyQueue;
        },
        getEmailConfig,
        setEmailConfig,
        probeEmail,
        sendTestEmail: () => sendMail("[Cosmos] 测试邮件", "这是一封来自 Cosmos 的测试邮件：SMTP 告警通道可用。"),
        /** 强杀正则子进程；之后的正则匹配不再可用。 */
        close() {
            regexRunner.close();
        },
        async initialize() {
            hasCredentials = await secrets.has(SMTP_SECRET_REF);
        },
        /** 订阅 QQ 渠道的入库消息；返回取消订阅函数。评估失败只记诊断，不反压消息入库。 */
        attach: () => qq.onMessages((messages) => {
            void evaluate(messages).catch(() => undefined);
        }),
    };
}
