/**
 * 测试台播种：经真实的 RSS 采集链路把条目放进库（假订阅源 → 采集 → items 与 FTS），而不是直接写表，
 * 这样播种出的数据与线上采集的完全同形。
 */

import {rssXml} from "./fake-feed-server";
import type {FakeFeedServer} from "./fake-feed-server";
import type {TestApp} from "./test-app";

export interface SeedItem {
    readonly guid: string;
    readonly title: string;
    readonly description: string;
    readonly pubDate?: string;
}

export async function seedRssSource(app: TestApp, feeds: FakeFeedServer, input: {readonly name: string; readonly path: string; readonly items: readonly SeedItem[]; readonly tags?: readonly string[]}): Promise<string> {
    feeds.set(input.path, {body: rssXml(input.items, input.name), contentType: "application/rss+xml"});
    const created = await app.api<{source: {id: string}}>("cosmos.collectors.rss", "POST", "/sources", {
        name: input.name,
        url: `${feeds.url}${input.path}`,
        ...(input.tags === undefined ? {} : {tags: [...input.tags]}),
    });
    if (created.status !== 201) throw new Error(`seed source failed: ${JSON.stringify(created.body)}`);
    const sourceId = created.body.source.id;
    const collected = await app.api<{status: string}>("cosmos.collectors.rss", "POST", `/sources/${sourceId}/collect`);
    if (collected.body.status !== "succeeded") throw new Error(`seed collect failed: ${JSON.stringify(collected.body)}`);
    return sourceId;
}
