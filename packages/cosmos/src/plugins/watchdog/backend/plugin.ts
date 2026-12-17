import {Hono} from "hono";

import {HTTP_ROUTES_POINT, rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {cosmosQqKey, QQ_SETTING_KEYS} from "cosmos/plugins/channels-qq/shared/contracts";
import {cosmosSecretsKey} from "cosmos/plugins/secrets/shared/contracts";
import {cosmosSettingsKey} from "cosmos/plugins/settings/shared/contracts";
import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import {clockKey} from "cosmos/shared/host";
import {apiError, intQuery, readBody} from "cosmos/shared/http";

import {descriptor} from "../plugin";
import {
    AlertIdsBodySchema,
    cosmosWatchdogKey,
    EmailConfigBodySchema,
    ResolveBodySchema,
    SnoozeBodySchema,
    WatchdogRuleBodySchema,
    WatchdogRulePatchSchema,
} from "../shared/contracts";
import type {CosmosWatchdogService, WatchdogAlertStatus} from "../shared/contracts";
import {createWatchdogService} from "./service";

const ALERT_STATUSES: readonly WatchdogAlertStatus[] = ["open", "read", "resolved"];

function createWatchdogRoutes(service: CosmosWatchdogService): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    app.get("/status", (c) => c.json(service.status()));

    // 顶栏 Watchdog 活体胶囊的实时通道：`watchdog` 事件带状态快照，`alert` 事件带告警（按 id 覆盖更新）。
    app.get("/events", (c) => {
        const encoder = new TextEncoder();
        let closed = false;
        let unsubscribe: (() => void) | null = null;
        let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
        const closeStream = (): void => {
            if (closed) return;
            closed = true;
            unsubscribe?.();
            try {
                controllerRef?.close();
            } catch {
                // 客户端可能已先断开
            }
        };
        const write = (event: string, data: unknown): void => {
            if (closed) return;
            controllerRef?.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controllerRef = controller;
                c.env.registerEventStream(closeStream);
                write("watchdog", service.status());
                unsubscribe = service.subscribe((event) => {
                    if (event.type === "alert") write("alert", event.alert);
                    else write("watchdog", event.status);
                });
            },
            cancel: closeStream,
        });
        return new Response(stream, {
            headers: {"content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive"},
        });
    });

    app.get("/rules", (c) => c.json({rules: service.listRules()}));
    app.post("/rules", async (c) => {
        const body = await readBody(c, WatchdogRuleBodySchema);
        try {
            return c.json({rule: service.addRule(body)}, 201);
        } catch (error) {
            throw apiError(400, "invalid-rule", error instanceof Error ? error.message : "Invalid rule.");
        }
    });
    app.patch("/rules/:id", async (c) => {
        const patch = await readBody(c, WatchdogRulePatchSchema);
        try {
            const rule = service.updateRule(c.req.param("id"), patch);
            if (rule === null) throw apiError(404, "not-found", "Rule not found.");
            return c.json({rule});
        } catch (error) {
            if (error instanceof Error && "getResponse" in error) throw error;
            throw apiError(400, "invalid-rule", error instanceof Error ? error.message : "Invalid rule.");
        }
    });
    app.delete("/rules/:id", (c) => {
        if (!service.removeRule(c.req.param("id"))) throw apiError(404, "not-found", "Rule not found.");
        return c.json({removed: true});
    });
    app.post("/rules/:id/snooze", async (c) => {
        const {minutes} = await readBody(c, SnoozeBodySchema);
        const rule = service.snoozeRule(c.req.param("id"), minutes);
        if (rule === null) throw apiError(404, "not-found", "Rule not found.");
        return c.json({rule});
    });

    app.get("/alerts", (c) => {
        const rawStatus = c.req.query("status");
        const status = ALERT_STATUSES.find((value) => value === rawStatus);
        if (rawStatus !== undefined && status === undefined) throw apiError(400, "invalid-status", "Unknown alert status.");
        return c.json({alerts: service.listAlerts({...(status === undefined ? {} : {status}), limit: intQuery(c.req.query("limit"), 50, 1, 200)})});
    });
    app.post("/alerts/read", async (c) => c.json({changed: service.markRead((await readBody(c, AlertIdsBodySchema)).ids)}));
    app.post("/alerts/resolve", async (c) => {
        const body = await readBody(c, ResolveBodySchema);
        if (body.all !== true && body.ruleId === undefined && (body.ids ?? []).length === 0) throw apiError(400, "invalid-body", "Give ids, ruleId or all.");
        return c.json({changed: service.resolve(body)});
    });
    app.get("/alerts/:id/context", (c) => {
        const view = service.context(c.req.param("id"), intQuery(c.req.query("radius"), 8, 1, 30));
        if (view === null) throw apiError(404, "not-found", "Alert not found.");
        return c.json(view);
    });

    app.get("/email", (c) => c.json(service.getEmailConfig()));
    app.put("/email", async (c) => {
        const body = await readBody(c, EmailConfigBodySchema);
        if ((body.username === undefined) !== (body.password === undefined)) throw apiError(400, "invalid-body", "Give username and password together.");
        try {
            return c.json(await service.setEmailConfig(body));
        } catch (error) {
            throw apiError(400, "invalid-email-config", error instanceof Error ? error.message : "Invalid email config.");
        }
    });
    app.post("/email/probe", async (c) => c.json(await service.probeEmail()));
    app.post("/email/test", async (c) => c.json(await service.sendTestEmail()));

    return app;
}

export const watchdogBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [
            {key: diagnosticsKey},
            {key: cosmosStorageKey},
            {key: cosmosSecretsKey},
            {key: cosmosSettingsKey},
            {key: cosmosQqKey},
            {key: clockKey},
        ],
        provides: [cosmosWatchdogKey],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const settings = context.services.require(cosmosSettingsKey);
            const service = createWatchdogService({
                storage: context.services.require(cosmosStorageKey),
                secrets: context.services.require(cosmosSecretsKey),
                settings,
                qq: context.services.require(cosmosQqKey),
                clock: context.services.require(clockKey),
                pollSeconds: () => Math.max(1, settings.get<number>(QQ_SETTING_KEYS.pollSeconds, 30)),
                report: (event, message, data) => diagnostics.record({
                    level: "warn",
                    event,
                    message,
                    ...(data ? {data} : {}),
                    source: {plugin: descriptor.id},
                }),
            });
            await service.initialize();
            const detach = service.attach();
            context.scope.register({kind: "watchdog-subscription", label: `${descriptor.id} qq subscription`, value: detach, release: (value) => value()});
            return {
                services: [provideService(cosmosWatchdogKey, service)],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createWatchdogRoutes(service)}},
            };
        },
    })],
};
