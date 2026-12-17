import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {JsonValue} from "@notnotype/nb-workflow";

import {cosmosNetworkKey} from "cosmos/plugins/network/shared/contracts";
import {cosmosSecretsKey} from "cosmos/plugins/secrets/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import type {CosmosStorageService} from "cosmos/plugins/storage/shared/contracts";
import {cosmosWorkflowsKey} from "cosmos/plugins/workflows/shared/contracts";
import {clockKey} from "cosmos/shared/host";
import {apiError, intQuery, readBody} from "cosmos/shared/http";
import {registerWorkflowJob, startIntervalTimer} from "cosmos/shared/workflow-jobs";

import {descriptor} from "../plugin";
import {
    cosmosQqKey,
    QQ_SETTING_KEYS,
    QqConnectionBodySchema,
    QqGroupBodySchema,
    QqGroupPatchSchema,
    QqRuleBodySchema,
} from "../shared/contracts";
import type {CosmosQqService} from "../shared/contracts";
import {createQqService} from "./service";

function createQqRoutes(service: CosmosQqService, storage: CosmosStorageService): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);
    const db = storage.db;

    app.get("/connection", (c) => c.json(service.getConnection()));
    app.put("/connection", async (c) => {
        const body = await readBody(c, QqConnectionBodySchema);
        try {
            return c.json(await service.setConnection(body));
        } catch (error) {
            throw apiError(400, "invalid-connection", error instanceof Error ? error.message : "Invalid connection.");
        }
    });
    app.post("/probe", async (c) => c.json(await service.probe()));

    app.get("/groups", (c) => c.json({groups: service.listGroups()}));
    app.post("/groups", async (c) => c.json({group: await service.addGroup(await readBody(c, QqGroupBodySchema))}, 201));
    app.patch("/groups/:id", async (c) => {
        const group = service.updateGroup(c.req.param("id"), await readBody(c, QqGroupPatchSchema));
        if (group === null) throw apiError(404, "not-found", "Group not found.");
        return c.json({group});
    });
    app.delete("/groups/:id", async (c) => {
        if (!(await service.removeGroup(c.req.param("id")))) throw apiError(404, "not-found", "Group not found.");
        return c.json({removed: true});
    });
    app.post("/groups/:id/poll", async (c) => {
        const id = c.req.param("id");
        if (!service.listGroups().some((group) => group.id === id)) throw apiError(404, "not-found", "Group not found.");
        return c.json(await service.pollGroup(id));
    });

    // 供精读弹层的溯源列表与 Watchdog 脱敏上下文使用：只含别名、掩码账号与脱敏后的文字。
    app.get("/groups/:id/messages", (c) => {
        const id = c.req.param("id");
        const group = service.listGroups().find((entry) => entry.id === id);
        if (group === undefined) throw apiError(404, "not-found", "Group not found.");
        const limit = intQuery(c.req.query("limit"), 50, 1, 200);
        const rows = db.query<{id: string; author_name: string | null; author_handle: string | null; content_text: string; published_at: number | null}, [string, number]>(
            "SELECT id, author_name, author_handle, content_text, published_at FROM items WHERE source_id = ? ORDER BY published_at DESC, captured_at DESC, id DESC LIMIT ?",
        ).all(id, limit);
        return c.json({
            group: {id: group.id, alias: group.alias, maskedId: group.maskedId},
            messages: rows.reverse().map((row) => ({itemId: row.id, authorName: row.author_name, authorHandle: row.author_handle, text: row.content_text, publishedAt: row.published_at})),
        });
    });

    app.get("/rules", async (c) => c.json({rules: await service.listRules()}));
    app.post("/rules", async (c) => {
        const body = await readBody(c, QqRuleBodySchema);
        try {
            return c.json({rule: await service.addRule(body)}, 201);
        } catch (error) {
            throw apiError(400, "invalid-rule", error instanceof Error ? error.message : "Invalid rule.");
        }
    });
    app.delete("/rules/:id", async (c) => {
        if (!(await service.removeRule(c.req.param("id")))) throw apiError(404, "not-found", "Rule not found.");
        return c.json({removed: true});
    });
    app.post("/rules/:id/test", async (c) => {
        const id = c.req.param("id");
        const result = await service.deliver({ruleId: id, text: "Cosmos 测试消息：推送通道可用。", idempotencyKey: `test:${id}:${Date.now()}`, force: true});
        if (result.errorCode === "rule_not_found") throw apiError(404, "not-found", "Rule not found.");
        return c.json(result);
    });
    app.get("/deliveries", (c) => {
        const limit = intQuery(c.req.query("limit"), 50, 1, 200);
        const rows = db.query<{id: string; rule_id: string; status: string; error_code: string | null; sent_at: number | null; created_at: number}, [number]>(
            "SELECT id, rule_id, status, error_code, sent_at, created_at FROM delivery_logs ORDER BY created_at DESC, id DESC LIMIT ?",
        ).all(limit);
        return c.json({deliveries: rows.map((row) => ({id: row.id, ruleId: row.rule_id, status: row.status, errorCode: row.error_code, sentAt: row.sent_at, createdAt: row.created_at}))});
    });

    // OneBot 11 HTTP POST 事件上报入口：由 LLBot 主动推送群消息。
    app.post("/onebot/event", async (c) => {
        const outcome = await service.acceptEvent(await c.req.text(), {
            authorization: c.req.header("authorization") ?? null,
            signature: c.req.header("x-signature") ?? null,
        });
        if (outcome === "unauthorized") throw apiError(401, "unauthorized", "Event signature or token rejected.");
        return c.json({outcome});
    });

    return app;
}

export const qqBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: cosmosStorageKey},
            {key: cosmosSecretsKey},
            {key: cosmosNetworkKey},
            {key: cosmosSettingsKey},
            {key: cosmosWorkflowsKey},
            {key: clockKey},
        ],
        provides: [cosmosQqKey],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const storage = context.services.require(cosmosStorageKey);
            const settings = context.services.require(cosmosSettingsKey);
            const workflows = context.services.require(cosmosWorkflowsKey);
            const clock = context.services.require(clockKey);

            const service = createQqService({
                storage,
                secrets: context.services.require(cosmosSecretsKey),
                network: context.services.require(cosmosNetworkKey),
                settings,
                clock,
                report: (event, message, data) => diagnostics.record({
                    level: "warn",
                    event,
                    message,
                    ...(data ? {data} : {}),
                    source: {plugin: descriptor.id},
                }),
            });
            await service.initialize();

            const pollJob = registerWorkflowJob<{tick: number}, JsonValue>(
                workflows,
                "cosmos.qq.poll-all",
                async () => ({results: (await service.pollAll()).map((result) => ({...result}))}),
            );
            const pollSeconds = Math.max(1, settings.get<number>(QQ_SETTING_KEYS.pollSeconds, 30));
            const timer = startIntervalTimer(
                clock,
                pollSeconds * 1000,
                async () => {
                    // 没有启用的监听群时拉取什么都不做；每次 tick 都落一条持久工作流运行，空转会把运行记录刷满。
                    if (!service.listGroups().some((group) => group.enabled)) return;
                    await pollJob.run({tick: clock.now()});
                },
                (error) => diagnostics.record({
                    level: "warn",
                    event: "cosmos.qq.poll-failed",
                    message: "Scheduled QQ poll pass failed",
                    error,
                    source: {plugin: descriptor.id},
                }),
            );
            context.scope.register({
                kind: "qq-timer",
                label: `${descriptor.id} poller`,
                value: timer,
                release: (value) => value.stop(),
            });

            return {
                services: [provideService(cosmosQqKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createQqRoutes(service, storage)}},
            };
        },
    })],
};
