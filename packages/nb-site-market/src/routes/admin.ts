import type {Hono} from "hono";
import {Value} from "typebox/value";

import {AuditListQuery} from "@notnotype/nb-site-market-contract";

import {listAudit} from "../audit";
import {MarketFailure} from "../errors";
import {listNameAlerts} from "../publishers";
import type {RouteContext} from "./context";

export function mountAdminRoutes(api: Hono, context: RouteContext): void {
    const {db, bff} = context;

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
