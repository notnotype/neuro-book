/** 对外的两个文件：从内存快照发，带 ETag 与条件请求；客户端每次都回源核对。 */

import {Hono, type Context} from "hono";

import {MarketFailure, respondError} from "../errors";
import type {IndexPublisher, PublishedFile} from "./publisher";

function send(c: Context, file: PublishedFile | undefined, contentType: string): Response {
    // 启动以来从没发布成功过：客户端当作取不到，沿用它的缓存。
    if (file === undefined) return respondError(c, new MarketFailure("unavailable", "the index has not been published yet"));
    c.header("ETag", file.etag);
    c.header("Cache-Control", "no-cache");
    const matches = c.req.header("If-None-Match")?.split(",").some((tag) => tag.trim().replace(/^W\//u, "") === file.etag) === true;
    if (matches) return c.body(null, 304);
    c.header("Content-Type", contentType);
    return c.body(file.bytes.slice());
}

/** 挂在市场入口根上的两个固定地址。 */
export function publishedFileRoutes(publisher: IndexPublisher): {readonly index: Hono; readonly signature: Hono} {
    const index = new Hono();
    index.get("/", (c) => send(c, publisher.snapshot()?.index, "application/json; charset=utf-8"));
    const signature = new Hono();
    signature.get("/", (c) => send(c, publisher.snapshot()?.signature, "application/json; charset=utf-8"));
    return {index, signature};
}
