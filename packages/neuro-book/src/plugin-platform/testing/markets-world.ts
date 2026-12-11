/**
 * 市场客户端测试的场地：临时的 `plugin-sources` 目录、一个假市场，和按需建出的 `Markets`（可以建几个指向同一目录，
 * 像服务端与命令行同时在用）。时钟是手动的：测试推进 `clock.now`。
 */

import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {generateSigningKey} from "@notnotype/nb-plugin-format/signature";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createMarkets} from "../backend/markets/markets";
import type {Markets} from "../backend/markets/markets";
import type {Mirror} from "../shared/mirrors";
import type {PlatformProfile} from "../shared/profile";
import {ACME_PROFILE} from "./profile";
import {FakeMarket} from "./fake-market";

export interface MarketsWorld {
    readonly root: string;
    readonly market: FakeMarket;
    readonly clock: {now: number};
    /**
     * 把假市场里的一份索引当官方市场接入：给它签名，交回两个环境变量（地址与测试公钥）。`url` 缺省是假市场上的这个路径；
     * 经镜像表访问时给写在环境变量里的那个地址。
     */
    officialEnv(path: string, url?: string): Record<string, string>;
    /** 把任意主机的地址指到假市场：`https://<host>/` 前缀换成假市场的根。 */
    mirrorOf(...hosts: string[]): Mirror[];
    build(options?: {readonly profile?: PlatformProfile; readonly env?: Record<string, string | undefined>; readonly mirrors?: ReadonlyArray<Mirror>; readonly signal?: AbortSignal; readonly relaxRemote?: boolean; readonly report?: (event: string, error: unknown) => void}): Markets;
    cleanup(): Promise<void>;
}

export async function marketsWorld(): Promise<MarketsWorld> {
    const tmp = await createTestTmpRoot("plugin-markets", "markets");
    const root = join(tmp, "plugin-sources");
    await mkdir(tmp, {recursive: true});
    const market = new FakeMarket();
    const clock = {now: 1_000_000};
    return {
        root,
        market,
        clock,
        officialEnv: (path, url) => {
            const key = generateSigningKey();
            market.sign(path, {format: ACME_PROFILE.marketSignature, privateKeyPem: key.privateKeyPem, now: () => clock.now});
            return {ACME_OFFICIAL_MARKET_URL: url ?? `${market.origin}${path}`, ACME_OFFICIAL_MARKET_KEYS: JSON.stringify([{generation: 1, publicKey: key.publicKey.text}])};
        },
        mirrorOf: (...hosts) => hosts.map((host) => ({from: `https://${host}/`, to: `${market.origin}/`})),
        build: (options = {}) => createMarkets({
            root,
            profile: options.profile ?? ACME_PROFILE,
            fetch: (input, init) => fetch(input, init),
            mirrors: () => options.mirrors ?? [],
            env: options.env ?? {},
            now: () => clock.now,
            ...(options.signal === undefined ? {} : {signal: options.signal}),
            ...(options.relaxRemote === undefined ? {} : {relaxRemote: options.relaxRemote}),
            ...(options.report === undefined ? {} : {report: options.report}),
        }),
        cleanup: async () => {
            market.stop();
            await rm(tmp, {recursive: true, force: true});
        },
    };
}
