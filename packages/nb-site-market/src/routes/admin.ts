import type {Context, Hono} from "hono";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import {assertAdminTxFresh} from "@notnotype/nb-site-bff";
import {AdminListQuery, AdminPublisherListQuery, AdminReasonRequest, ApproveSourceRequest, ApproveVersionsRequest, AuditListQuery, CreateBanRequest, ReplaceFeaturedRequest, TransferPublisherRequest} from "@notnotype/nb-site-market-contract";

import {listDelistedPlugins, listHostedProblems, listPublishers} from "../admin-lists";
import {listAudit} from "../audit";
import {readFeatured, replaceFeatured} from "../catalog/featured";
import {failBff, MarketFailure, readJsonBody} from "../errors";
import {
    addBan,
    adminDelist,
    adminWithdraw,
    clearHostedProblem,
    freezePublisher,
    listBans,
    releasePlugin,
    restorePlugin,
    revokeBan,
    transferPublisher,
    unfreezePublisher,
    type Operator,
} from "../moderation";
import {listNameAlerts} from "../publishers";
import {approveSource, approveVersions, rejectSource, rejectVersion, reviewQueue, type Review} from "../review";
import type {RouteContext} from "./context";

export function mountAdminRoutes(api: Hono, context: RouteContext): void {
    const {db, bff, clock} = context;
    /** 实时复核；写事务里再核对复核刚做完（`assertAdminTxFresh`），所以请求体要在它之前读完。 */
    const reviewer = async (c: Context): Promise<Review> => {
        const admin = await bff.requireAdmin(c);
        context.writeLimiter.checkBoth(context.clientIp(c), admin.userId);
        return {db, admin, now: clock.now()};
    };

    api.get("/admin/queue", async (c) => {
        await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(reviewQueue(db));
    });

    api.post("/admin/plugins/:id/approve", async (c) => {
        const {versions} = await readJsonBody(c, ApproveVersionsRequest);
        approveVersions(await reviewer(c), c.req.param("id"), versions);
        context.publish();
        return c.body(null, 204);
    });

    api.post("/admin/plugins/:id/versions/:version/reject", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        rejectVersion(await reviewer(c), c.req.param("id"), c.req.param("version"), reason);
        return c.body(null, 204);
    });

    api.post("/admin/plugins/:id/source/approve", async (c) => {
        const source = await readJsonBody(c, ApproveSourceRequest);
        const id = c.req.param("id");
        if (approveSource(await reviewer(c), id, source)) context.publish();
        context.checker.restart(id);
        return c.body(null, 204);
    });

    api.post("/admin/plugins/:id/source/reject", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        rejectSource(await reviewer(c), c.req.param("id"), reason);
        return c.body(null, 204);
    });

    /** 处置接口共用：复核管理员、执行、发布、回 204。 */
    const act = async (c: Context, work: (operator: Operator, userId: number) => void): Promise<Response> => {
        const {admin, now} = await reviewer(c);
        work({db, now, actor: {kind: "admin", userId: admin.userId}, confirm: () => assertAdminTxFresh(db, admin, failBff)}, admin.userId);
        context.publish();
        return c.body(null, 204);
    };

    api.post("/admin/plugins/:id/versions/:version/withdraw", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        return act(c, (operator, userId) => adminWithdraw(operator, c.req.param("id"), c.req.param("version"), userId, reason));
    });

    api.post("/admin/plugins/:id/versions/:version/hosted-problem/clear", (c) => act(c, (operator) => clearHostedProblem(operator, c.req.param("id"), c.req.param("version"))));

    api.post("/admin/plugins/:id/delist", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        return act(c, (operator) => adminDelist(operator, c.req.param("id"), reason));
    });

    api.post("/admin/plugins/:id/restore", (c) => act(c, (operator) => restorePlugin(operator, c.req.param("id"))));

    api.post("/admin/plugins/:id/release", (c) => act(c, (operator) => releasePlugin(operator, c.req.param("id"))));

    api.get("/admin/bans", async (c) => {
        await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(listBans(db));
    });

    api.post("/admin/bans", async (c) => {
        const input = await readJsonBody(c, CreateBanRequest);
        const {admin, now} = await reviewer(c);
        const ban = addBan({db, now, actor: {kind: "admin", userId: admin.userId}, confirm: () => assertAdminTxFresh(db, admin, failBff)}, input);
        context.publish();
        return c.json(ban, 201);
    });

    api.post("/admin/bans/:id/revoke", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        const id = c.req.param("id");
        if (!/^[1-9][0-9]{0,14}$/u.test(id)) throw new MarketFailure("not_found", "ban not found");
        return act(c, (operator) => revokeBan(operator, Number(id), reason));
    });

    api.post("/admin/publishers/:name/freeze", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        return act(c, (operator, userId) => freezePublisher(operator, c.req.param("name"), userId, reason));
    });

    api.post("/admin/publishers/:name/unfreeze", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        return act(c, (operator) => unfreezePublisher(operator, c.req.param("name"), reason));
    });

    api.post("/admin/publishers/:name/transfer", async (c) => {
        const {username} = await readJsonBody(c, TransferPublisherRequest);
        return act(c, (operator) => transferPublisher(operator, c.req.param("name"), username));
    });

    api.get("/admin/name-alerts", async (c) => {
        await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(listNameAlerts(db));
    });

    /** 三个列表共用：复核管理员、检查查询串、`private, no-store`。 */
    const listing = <Q extends typeof AdminListQuery | typeof AdminPublisherListQuery>(path: string, schema: Q, read: (query: Static<Q>) => object): void => {
        api.get(path, async (c) => {
            await bff.requireAdmin(c);
            const query = c.req.query();
            if (!Value.Check(schema, query)) throw new MarketFailure("bad_request", "invalid query");
            c.header("Cache-Control", "private, no-store");
            return c.json(read(query as Static<Q>));
        });
    };
    listing("/admin/publishers", AdminPublisherListQuery, (query) => listPublishers(db, context.catalog.current(), query, clock.now()));
    listing("/admin/delisted-plugins", AdminListQuery, (query) => listDelistedPlugins(db, query, clock.now()));
    listing("/admin/hosted-problems", AdminListQuery, (query) => listHostedProblems(db, query, clock.now()));

    api.get("/admin/featured", async (c) => {
        await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(readFeatured(db, context.catalog.current()));
    });

    // 精选不进索引，所以不触发发布。
    api.put("/admin/featured", async (c) => {
        const input = await readJsonBody(c, ReplaceFeaturedRequest);
        const {admin, now} = await reviewer(c);
        const body = replaceFeatured({db, now, actor: {kind: "admin", userId: admin.userId}, confirm: () => assertAdminTxFresh(db, admin, failBff)}, context.catalog, input);
        return c.json(body);
    });

    api.get("/admin/audit", async (c) => {
        await bff.requireAdmin(c);
        const query = c.req.query();
        if (!Value.Check(AuditListQuery, query)) throw new MarketFailure("bad_request", "invalid query");
        c.header("Cache-Control", "private, no-store");
        return c.json(listAudit(db, query));
    });
}
