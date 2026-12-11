/**
 * 市场测试底座自己的核对：假 GitHub、造包与验签。它们错了，市场的用例会错着通过或错着失败。不起被测程序。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";

import {startFakeGithub, type FakeGithub, type FakeRepository} from "./testing/fake-github";
import {generateSigningKey, signedText, signSample, verifiesWith} from "./testing/market-signature";
import {buildPluginPackage, PACKAGE_INFO_FILE} from "./testing/plugin-package";

let github: FakeGithub;
let repository: FakeRepository;

beforeAll(() => {
    github = startFakeGithub();
    repository = github.repository("alice/demo", {id: 4242});
    repository.release("v1.0.0", buildPluginPackage({id: "alice.demo", version: "1.0.0"}).assets);
});

afterAll(async () => {
    await github.close();
});

/** 照市场的改发方式请求：原主机名放在 `X-Fake-Host`，路径与查询串不变。 */
function ask(address: string, init: {readonly method?: string; readonly headers?: Readonly<Record<string, string>>} = {}): Promise<Response> {
    const url = new URL(address);
    return fetch(`${github.url}${url.pathname}${url.search}`, {method: init.method ?? "GET", headers: {"X-Fake-Host": url.host, ...init.headers}, redirect: "manual"});
}

/** 跟着跳转取一个附件的字节。 */
async function download(address: string): Promise<{readonly status: number; readonly hosts: string[]; readonly bytes: Uint8Array}> {
    const hosts: string[] = [];
    let next = address;
    for (let hop = 0; hop < 5; hop++) {
        hosts.push(new URL(next).host);
        const response = await ask(next);
        const location = response.headers.get("location");
        if (response.status < 300 || response.status >= 400 || location === null) return {status: response.status, hosts, bytes: new Uint8Array(await response.arrayBuffer())};
        next = location;
    }
    throw new Error(`too many redirects from ${address}`);
}

describe("假 GitHub", () => {
    it("releases.atom 带数字仓库 id 与标签链接，只给最近 10 个、新的在前；带上次的 ETag 回 304", async () => {
        const many = github.repository("alice/many");
        for (let index = 1; index <= 12; index++) many.release(`v0.0.${String(index)}`);
        const response = await ask("https://github.com/alice/many/releases.atom");
        const text = await response.text();
        expect(response.status).toBe(200);
        expect(text.match(/<entry>/gu)?.length).toBe(10);
        expect(text.indexOf("releases/tag/v0.0.12")).toBeLessThan(text.indexOf("releases/tag/v0.0.11"));
        expect(text).not.toContain('releases/tag/v0.0.2"');
        expect(text).toContain(`tag:github.com,2008:Repository/${String(many.id)}/v0.0.12</id>`);
        const again = await ask("https://github.com/alice/many/releases.atom", {headers: {"If-None-Match": response.headers.get("etag")!}});
        expect(again.status).toBe(304);
    });

    it("附件先跳到 release-assets，取到的包与包说明里的大小、sha256、文件名一致", async () => {
        const info = await download(`https://github.com/alice/demo/releases/download/v1.0.0/${PACKAGE_INFO_FILE}`);
        expect(info.hosts).toEqual(["github.com", "release-assets.githubusercontent.com"]);
        const parsed = JSON.parse(new TextDecoder().decode(info.bytes)) as {file: string; size: number; sha256: string; id: string};
        expect(parsed.id).toBe("alice.demo");
        expect(parsed.file).toBe("alice.demo-1.0.0.nbook.zip");
        const zip = await download(`https://github.com/alice/demo/releases/download/v1.0.0/${parsed.file}`);
        expect(zip.bytes.byteLength).toBe(parsed.size);
        expect(createHash("sha256").update(zip.bytes).digest("hex")).toBe(parsed.sha256);
    });

    it("只有标签时包说明是 404，之后可以补上；换附件与删 Release 生效", async () => {
        const late = github.repository("alice/late");
        late.release("v1.0.0");
        const address = `https://github.com/alice/late/releases/download/v1.0.0/${PACKAGE_INFO_FILE}`;
        expect((await download(address)).status).toBe(404);
        late.upload("v1.0.0", PACKAGE_INFO_FILE, "first");
        expect(new TextDecoder().decode((await download(address)).bytes)).toBe("first");
        late.upload("v1.0.0", PACKAGE_INFO_FILE, "second");
        expect(new TextDecoder().decode((await download(address)).bytes)).toBe("second");
        late.removeRelease("v1.0.0");
        expect((await download(address)).status).toBe(404);
    });

    it("改名后旧路径 301 到新路径、数字 id 不变；换仓库时路径不变、id 变", async () => {
        const moved = github.repository("alice/before", {id: 7});
        moved.release("v1.0.0");
        moved.rename("bob/after");
        const old = await ask("https://github.com/alice/before/releases.atom");
        expect(old.status).toBe(301);
        expect(old.headers.get("location")).toBe("https://github.com/bob/after/releases.atom");
        expect(await (await ask("https://github.com/bob/after/releases.atom")).text()).toContain("Repository/7/v1.0.0");
        moved.setId(8);
        expect(await (await ask("https://github.com/bob/after/releases.atom")).text()).toContain("Repository/8/v1.0.0");
    });

    it("附件可以跳到别的主机；故障按匹配与次数注入；没带认得的主机名记进 unexpected", async () => {
        repository.release("v2.0.0", {[PACKAGE_INFO_FILE]: "x"});
        repository.redirectAsset("v2.0.0", PACKAGE_INFO_FILE, "https://evil.example/x");
        const redirected = await ask(`https://github.com/alice/demo/releases/download/v2.0.0/${PACKAGE_INFO_FILE}`);
        expect(redirected.headers.get("location")).toBe("https://evil.example/x");

        const restore = github.fail((request) => request.method === "HEAD", {status: 404});
        expect((await ask("https://github.com/alice/demo/releases.atom", {method: "HEAD"})).status).toBe(404);
        restore();
        expect((await ask("https://github.com/alice/demo/releases.atom", {method: "HEAD"})).status).toBe(200);

        github.fail((request) => request.path.endsWith("releases.atom"), {status: 429, retryAfterSeconds: 60}, 1);
        const limited = await ask("https://github.com/alice/demo/releases.atom");
        expect([limited.status, limited.headers.get("retry-after")]).toEqual([429, "60"]);
        expect((await ask("https://github.com/alice/demo/releases.atom")).status).toBe(200);

        expect(github.unexpected()).toEqual([]);
        expect((await fetch(`${github.url}/alice/demo/releases.atom`)).status).toBe(400);
        expect(github.unexpected().length).toBe(1);
    });
});

describe("假 GitHub 的挡住与跳转", () => {
    it("挡住的请求先记进 requests、放开后才应答；别的请求照常", async () => {
        github.repository("alice/held").release("v1.0.0");
        github.repository("alice/free").release("v1.0.0");
        github.clearRequests();
        const release = github.hold((request) => request.path === "/alice/held/releases.atom");
        let answered = false;
        const held = ask("https://github.com/alice/held/releases.atom").then((response) => {
            answered = true;
            return response.status;
        });
        // 走同一个服务的另一个请求做屏障：它答完时，先发的那个早已到达。
        expect((await ask("https://github.com/alice/free/releases.atom")).status).toBe(200);
        expect(answered).toBe(false);
        expect(github.requests().map((request) => request.path)).toContain("/alice/held/releases.atom");
        release();
        expect(await held).toBe(200);
    });

    it("注入的故障可以带 Location", async () => {
        const restore = github.fail((request) => request.path === "/alice/demo/releases.atom", {status: 302, location: "https://evil.invalid/feed"});
        const response = await ask("https://github.com/alice/demo/releases.atom");
        restore();
        expect([response.status, response.headers.get("location")]).toEqual([302, "https://evil.invalid/feed"]);
    });
});

describe("造包", () => {
    it("同样的输入打出同样的字节；info 改了 id 或版本时 file 跟着改，改 sha256 只改包说明", () => {
        const good = buildPluginPackage({id: "alice.demo", version: "1.0.0"});
        expect(buildPluginPackage({id: "alice.demo", version: "1.0.0"}).sha256).toBe(good.sha256);
        expect(buildPluginPackage({id: "alice.demo", version: "1.0.0", info: {version: "2.0.0"}}).fileName).toBe("alice.demo-2.0.0.nbook.zip");
        const wrong = buildPluginPackage({id: "alice.demo", version: "1.0.0", info: {sha256: "0".repeat(64)}});
        expect(wrong.info.sha256).toBe("0".repeat(64));
        expect(wrong.sha256).toBe(good.sha256);
    });

    it("越界的条目名原样写进 zip", () => {
        const bytes = buildPluginPackage({id: "alice.demo", version: "1.0.0", files: {"../escape.txt": "x"}}).bytes;
        expect(Buffer.from(bytes).includes("../escape.txt")).toBe(true);
    });
});

describe("验签", () => {
    const key = generateSigningKey();
    const signed = signSample(key, new TextEncoder().encode("{}"), new Date("2026-01-01T00:00:00Z"));

    it("照五行文字签出的能验过", () => {
        expect(signedText(signed).split("\n")).toEqual(["nbook-marketplace-signature/v1", key.keyId, signed.indexSha256, "2026-01-01T00:00:00.000Z", "2026-01-08T00:00:00.000Z", ""]);
        expect(verifiesWith(signed, key)).toBe(true);
    });

    it("任何一行改了、换一把钥或签名长度不对都验不过", () => {
        expect(verifiesWith({...signed, validUntil: "2027-01-08T00:00:00.000Z"}, key)).toBe(false);
        expect(verifiesWith({...signed, indexSha256: "0".repeat(64)}, key)).toBe(false);
        expect(verifiesWith(signed, generateSigningKey())).toBe(false);
        expect(verifiesWith({...signed, signature: "AAAA"}, key)).toBe(false);
    });
});
