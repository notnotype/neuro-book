import type {Context, Hono} from "hono";

import type {AuthenticatedUser} from "@notnotype/nb-site-bff";
import {CreatePublisherRequest, RegisterPluginRequest, type MarketMeResponse} from "@notnotype/nb-site-market-contract";

import {MarketFailure, readJsonBody} from "../errors";
import {pluginDetail, pluginSummary, readPlugin, type PluginRow} from "../plugin-views";
import {claimPublisher, publishersOf, publisherView, readPublisher} from "../publishers";
import {deleteUnverifiedPlugin, registerPlugin} from "../registration";
import type {RouteContext} from "./context";

export function mountAuthorRoutes(api: Hono, context: RouteContext): void {
    const {db, bff, clock} = context;
    const writer = async (c: Context): Promise<AuthenticatedUser> => {
        const user = await bff.requireUser(c);
        context.writeLimiter.checkBoth(context.clientIp(c), user.userId);
        return user;
    };

    api.get("/me", async (c) => {
        const user = await bff.requireUser(c);
        const plugins = db
            .query<PluginRow, [number]>(`SELECT p.* FROM plugins p JOIN publishers q ON q.name = p.publisher WHERE q.owner_user_id = ? ORDER BY p.id`)
            .all(user.userId);
        const body: MarketMeResponse = {
            user: {id: user.userId, username: user.username, displayName: user.displayName, role: user.role},
            publishers: publishersOf(db, user.userId).map(publisherView),
            plugins: plugins.map((plugin) => pluginSummary(plugin, context.isChecking(plugin.id))),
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
        return c.json(pluginDetail(db, plugin, context.isChecking(plugin.id)), 201);
    });

    /** 作者看自己的；管理员处置时也要看。 */
    api.get("/plugins/:id", async (c) => {
        const user = await bff.requireUser(c);
        const plugin = readPlugin(db, c.req.param("id"));
        if (plugin === null) throw new MarketFailure("not_found", "plugin not found");
        if (readPublisher(db, plugin.publisher)?.owner_user_id !== user.userId) await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(pluginDetail(db, plugin, context.isChecking(plugin.id)));
    });

    api.delete("/plugins/:id", async (c) => {
        const user = await writer(c);
        deleteUnverifiedPlugin(db, user.userId, c.req.param("id"));
        return c.body(null, 204);
    });
}
