/**
 * e2e 里的假官方站（docs/specs/runtime/account-login.md）：Playwright 在 Node 里跑，假站点要 Bun 的 HTTP 服务与 jose 签名，所以另起一个 Bun
 * 进程（`src/plugins/account/testing/fake-site-process.ts`）。授权端点自动批准：真实的浏览器打开授权地址，被带回产品服务端的回调地址。
 * 用法：先 `startAccountSite()`，把它的 origin 写进状态根的 `settings.json`（`writeIssuerSettings`），再起产品服务端。
 */

import {spawn} from "node:child_process";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {PACKAGE_ROOT, track} from "../fixtures";

export interface AccountSite {
    readonly origin: string;
    stop(): Promise<void>;
}

export async function startAccountSite(): Promise<AccountSite> {
    const child = spawn("bun", [join("src", "plugins", "account", "testing", "fake-site-process.ts")], {cwd: PACKAGE_ROOT});
    const handle = track(child);
    const origin = (await handle.waitFor(/FAKE-SITE (\S+)/u))[1] as string;
    return {
        origin,
        async stop() {
            child.stdin.end("stop\n");
            await handle.exit;
        },
    };
}

/** 假站点登记的客户端 id（与 `fake-site.ts` 的 `CLIENT_ID` 同值；e2e 在 Node 里跑，不引应用源码）。 */
const FAKE_CLIENT_ID = "neurobook-desktop";

/** 状态根的用户设置里写上签发者（回环地址的 `http` 允许）与假站点登记的客户端 id；`extra` 是同一个文件里别的键。 */
export async function writeIssuerSettings(stateRoot: string, origin: string, extra: Readonly<Record<string, unknown>> = {}): Promise<void> {
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(stateRoot, "settings.json"), `${JSON.stringify({"nbook.account/issuer": origin, "nbook.account/clientId": FAKE_CLIENT_ID, ...extra})}\n`);
}
