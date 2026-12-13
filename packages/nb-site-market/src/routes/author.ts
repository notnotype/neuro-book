import type {Context, Hono} from "hono";

import type {AuthenticatedUser} from "@notnotype/nb-site-bff";
import {AuthorRemovalRequest, ChangeRepositoryRequest, CreatePublisherRequest, RegisterPluginRequest, type MarketMeResponse} from "@notnotype/nb-site-market-contract";

import {MarketFailure, readJsonBody, readOptionalJsonBody} from "../errors";
import {changeRepository, checkNow, recheckVersion} from "../manual-check";
import {delistPlugin, withdrawVersion} from "../moderation";
import {countsFor, pluginDetail, pluginSummary, readPlugin, versionCountsOf, type PluginRow} from "../plugin-views";
import {claimPublisher, publishersOf, publisherView, readPublisher} from "../publishers";
import {deleteUnverifiedPlugin, registerPlugin, requireOwnPlugin} from "../registration";
import type {RouteContext} from "./context";

export function mountAuthorRoutes(api: Hono, context: RouteContext): void {
    const {db, bff, clock} = context;
    const writer = async (c: Context): Promise<AuthenticatedUser> => {
        const user = await bff.requireUser(c);
        context.writeLimiter.checkBoth(context.clientIp(c), user.userId);
        return user;
    };

    const manual = (userId: number) => ({db, checker: context.checker, userId, now: clock.now()});
    const detail = (plugin: PluginRow) => pluginDetail(db, plugin, context.checker.isChecking(plugin.id), clock.now());

    api.get("/me", async (c) => {
        const user = await bff.requireUser(c);
        const plugins = db
            .query<PluginRow, [number]>(`SELECT p.* FROM plugins p JOIN publishers q ON q.name = p.publisher WHERE q.owner_user_id = ? ORDER BY p.id`)
            .all(user.userId);
        const counts = versionCountsOf(db, {ownerUserId: user.userId});
        const body: MarketMeResponse = {
            user: {id: user.userId, username: user.username, displayName: user.displayName, role: user.role},
            publishers: publishersOf(db, user.userId).map(publisherView),
            plugins: plugins.map((plugin) => pluginSummary(plugin, context.checker.isChecking(plugin.id), countsFor(counts, plugin.id), clock.now())),
        };
        c.header("Cache-Control", "private, no-store");
        return c.json(body);
    });

    api.post("/publishers", async (c) => {
        const user = await writer(c);
        const {name} = await readJsonBody(c, CreatePublisherRequest);
        return c.json(claimPublisher(db, user.userId, name, clock.now()), 201);
    });

    api.post("/plugins", async (c) => {
        const user = await writer(c);
        const input = await readJsonBody(c, RegisterPluginRequest);
        const plugin = registerPlugin(db, user.userId, input, clock.now());
        context.checker.request(plugin.id);
        return c.json(detail(plugin), 201);
    });

    /** 作者看自己的；管理员处置时也要看。 */
    api.get("/plugins/:id", async (c) => {
        const user = await bff.requireUser(c);
        const plugin = readPlugin(db, c.req.param("id"));
        if (plugin === null) throw new MarketFailure("not_found", "plugin not found");
        if (readPublisher(db, plugin.publisher)?.owner_user_id !== user.userId) await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(detail(plugin));
    });

    api.post("/plugins/:id/check", async (c) => {
        const user = await writer(c);
        checkNow(manual(user.userId), c.req.param("id"));
        return c.body(null, 202);
    });

    api.post("/plugins/:id/versions/:version/recheck", async (c) => {
        const user = await writer(c);
        recheckVersion(manual(user.userId), c.req.param("id"), c.req.param("version"));
        return c.body(null, 202);
    });

    api.post("/plugins/:id/repository", async (c) => {
        const user = await writer(c);
        const {repository} = await readJsonBody(c, ChangeRepositoryRequest);
        changeRepository(manual(user.userId), c.req.param("id"), repository);
        return c.json(detail(readPlugin(db, c.req.param("id"))!));
    });

    // 撤下与下架是收回自己的东西：冻结时也能做。
    api.post("/plugins/:id/versions/:version/withdraw", async (c) => {
        const {reason} = await readOptionalJsonBody(c, AuthorRemovalRequest);
        const user = await writer(c);
        const {id} = requireOwnPlugin(db, user.userId, c.req.param("id"));
        withdrawVersion(db, id, c.req.param("version"), user.userId, reason ?? null);
        context.publish();
        return c.body(null, 204);
    });

    api.post("/plugins/:id/delist", async (c) => {
        const body = await readOptionalJsonBody(c, AuthorRemovalRequest);
        const user = await writer(c);
        // 作者下架不进审计，理由记在插件上，给管理区的“已下架”列表。
        delistPlugin(db, requireOwnPlugin(db, user.userId, c.req.param("id")).id, {kind: "author", userId: user.userId, reason: body?.reason ?? null, at: clock.now()});
        context.publish();
        return c.body(null, 204);
    });

    api.delete("/plugins/:id", async (c) => {
        const user = await writer(c);
        deleteUnverifiedPlugin(db, user.userId, c.req.param("id"));
        return c.body(null, 204);
    });
}
