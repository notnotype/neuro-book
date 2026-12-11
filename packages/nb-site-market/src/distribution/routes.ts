/**
 * `/packages/<id>/<version>/<文件名>`：只发当前对外索引里写着的副本地址，所以撤下、下架、切回外链后随下一次发布就 404。
 */

import {join} from "node:path";
import {Hono} from "hono";

import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {packageFileName} from "@notnotype/nb-plugin-format/package";
import {MARKET_PACKAGES_PREFIX} from "@notnotype/nb-site-market-contract";

import {MarketFailure, respondError} from "../errors";
import type {IndexPublisher} from "../publish/publisher";

export function hostedUrl(origin: string, pluginId: string, version: string): string {
    const part = encodeURIComponent;
    return `${origin}${MARKET_PACKAGES_PREFIX}/${part(pluginId)}/${part(version)}/${part(packageFileName(NEUROBOOK_DISTRIBUTION, pluginId, version))}`;
}

export function packageRoutes(input: {readonly origin: string; readonly directory: string; readonly publisher: IndexPublisher}): Hono {
    const app = new Hono();
    app.get("/:id/:version/:file", async (c) => {
        const {id, version, file} = c.req.param();
        const url = hostedUrl(input.origin, id, version);
        const sha256 = input.publisher.snapshot()?.downloads.get(url);
        const blob = sha256 === undefined ? null : Bun.file(join(input.directory, sha256));
        if (blob === null || !url.endsWith(`/${encodeURIComponent(file)}`) || !(await blob.exists())) {
            return respondError(c, new MarketFailure("not_found", "no such package"));
        }
        return new Response(blob, {
            headers: {"Content-Type": "application/zip", "Content-Length": String(blob.size), ETag: `"${sha256!}"`, "Cache-Control": "no-cache"},
        });
    });
    app.all("*", (c) => respondError(c, new MarketFailure("not_found", "no such package")));
    return app;
}
