import type {Context, Hono} from "hono";
import {Value} from "typebox/value";

import {AdminReasonRequest, ApproveSourceRequest, ApproveVersionsRequest, AuditListQuery} from "@notnotype/nb-site-market-contract";

import {listAudit} from "../audit";
import {MarketFailure, readJsonBody} from "../errors";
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
        context.checker.request(id);
        return c.body(null, 204);
    });

    api.post("/admin/plugins/:id/source/reject", async (c) => {
        const {reason} = await readJsonBody(c, AdminReasonRequest);
        rejectSource(await reviewer(c), c.req.param("id"), reason);
        return c.body(null, 204);
    });

    api.get("/admin/name-alerts", async (c) => {
        await bff.requireAdmin(c);
        c.header("Cache-Control", "private, no-store");
        return c.json(listNameAlerts(db));
    });

    api.get("/admin/audit", async (c) => {
        await bff.requireAdmin(c);
        const query = c.req.query();
        if (!Value.Check(AuditListQuery, query)) throw new MarketFailure("bad_request", "invalid query");
        c.header("Cache-Control", "private, no-store");
        return c.json(listAudit(db, query));
    });
}
