/**
 * 外部链接的严格解析（docs/specs/runtime/plugin-sources.md 输出 22 的格式与拒收，plugin-marketplace.md 输出 17 的添加市场）：
 * 收与拒各一张表。链接是别人写的，每条拒收规则都单独有用例，改掉规则对应的用例要变红（交付前逐条变异过）。
 */

import {describe, expect, it} from "bun:test";

import {parseSourceSpec} from "nbook/plugin-platform/shared/source-spec";
import type {SourceSpec} from "nbook/plugin-platform/shared/source-spec";

import {parsePluginLink} from "./plugin-link";
import type {InvalidReason} from "./plugin-link";

const install = (source: string): string => `nbook://install?source=${source}`;
const marketAdd = (url: string): string => `nbook://market/add?url=${url}`;

describe("安装链接：收下并交回规范写法（plugin-sources 输出 22）", () => {
    const ACCEPTED: ReadonlyArray<readonly [name: string, link: string, source: string]> = [
        ["GitHub，写全 github: 前缀，编码过", install("github%3Ao%2Fr%401.0.0"), "github:o/r@1.0.0"],
        ["GitHub，冒号与斜杠不编码也收", install("github:o/r@1.0.0"), "github:o/r@1.0.0"],
        ["GitHub 简写 o/r 预填成 github:o/r", install("o/r"), "github:o/r"],
        ["GitHub 地址预填成 github:o/r", install("https%3A%2F%2Fgithub.com%2Fo%2Fr"), "github:o/r"],
        ["GitHub 地址带 @版本", install("https://github.com/o/r@2.1.0"), "github:o/r@2.1.0"],
        ["Release 页面地址原样交回（按标签原样取，不改成 @版本）", install("https://github.com/o/r/releases/tag/v1.0.0"), "https://github.com/o/r/releases/tag/v1.0.0"],
        ["git 来源：`+` 原样保留，不当作空格；`#` 要写成 %23", install("git+https://example.com/x/y.git%23v1.2.0"), "git+https://example.com/x/y.git#v1.2.0"],
        ["git 来源：不带 git+ 的 https 地址（.git 结尾）补上 git+", install("https://example.com/x/y.git"), "git+https://example.com/x/y.git"],
        ["git 来源：编码过的 `+`（%2B）同样收", install("git%2Bhttps%3A%2F%2Fexample.com%2Fx.git"), "git+https://example.com/x.git"],
        ["市场：带市场名与版本", install("acme:acme.tts@1.2.0"), "acme:acme.tts@1.2.0"],
        ["市场：只写 id", install("acme.tts"), "acme.tts"],
        ["市场：id 带版本", install("acme.tts@1.2.0"), "acme.tts@1.2.0"],
        ["git 来源：大写的协议与主机预填成小写的规范写法", install("GIT+HTTPS://EXAMPLE.COM/x/y.git%23v1"), "git+https://example.com/x/y.git#v1"],
        ["scheme 与主机不区分大小写", "NBOOK://Install?source=o/r", "github:o/r"],
        ["路径结尾的 / 忽略", "nbook://install/?source=o/r", "github:o/r"],
    ];
    for (const [name, link, source] of ACCEPTED) {
        it(name, () => {
            expect(parsePluginLink(link)).toEqual({kind: "install", source});
        });
    }

    it("规范写法放回链接再解析一遍结果不变（不动点，页面取焦点时就是这样再解析）", () => {
        for (const [, link, source] of ACCEPTED) {
            const first = parsePluginLink(link);
            expect(first).toEqual({kind: "install", source});
            expect(parsePluginLink(install(encodeURIComponent(source)))).toEqual(first);
        }
    });
});

describe("安装链接：规范写法与原始写法被服务端读成同一个来源（plugin-sources 输出 22）", () => {
    /** 服务端读来源用的就是 `parseSourceSpec`；页面预填的规范写法若被读成别的种类或别的地址，用户点“安装”装的就不是链接里的那个。 */
    const read = (source: string): SourceSpec => {
        const result = parseSourceSpec(source, {exists: () => false});
        if (!result.ok) throw new Error(`parseSourceSpec 读不出 ${source}：${result.detail}`);
        return result.spec;
    };
    /** git 的地址按解析后的形式比：规范写法把大写协议、`\\`、缺斜杠这类写成标准形式，文字不同、连接的地方相同。 */
    const essence = (spec: SourceSpec): unknown => (spec.kind === "git" ? {...spec, url: new URL(spec.url).href} : spec);

    const SOURCES: ReadonlyArray<string> = [
        "o/r", "O/R", "o/r@1.0.0", "o/r@a@b:c", "o/r@v1", "github:o/r", "GitHub:o/r@2", "github:o/r@a@b",
        "https://github.com/o/r", "https://github.com/o/r@2.1.0", "https://github.com/o/r/releases/tag/v1.0.0",
        "git+https://example.com/x.git", "git+HTTPS://Example.com/x.git", "git+https://example.com/x.git#v1", "git+https://example.com/x.git#a#b",
        "https://example.com/x.git", "https://example.com/x.git#main", "git+https://example.com:8443/x.git",
        "acme.tts", "acme.tts@1.0", "acme.tts@1.2.0", "acme:acme.tts", "acme:acme.tts@1.2.0",
    ];
    for (const source of SOURCES) {
        it(`${source}`, () => {
            const parsed = parsePluginLink(install(encodeURIComponent(source)));
            if (parsed.kind !== "install") throw new Error(`链接没有收下 ${source}：${JSON.stringify(parsed)}`);
            expect(essence(read(parsed.source))).toEqual(essence(read(source)));
        });
    }
});

describe("安装链接：拒收各一例，原因码固定（plugin-sources 输出 22）", () => {
    const REJECTED: ReadonlyArray<readonly [name: string, link: string, reason: InvalidReason]> = [
        // 链接本身
        ["不是 nbook 链接", "https://example.com/install?source=o/r", "not-link"],
        ["空串", "", "not-link"],
        ["超过 2048 个字符", install(`o/${"r".repeat(2100)}`), "too-long"],
        ["链接里有换行", `${install("o/r")}\n`, "invalid-chars"],
        ["链接里有空字符", install("o/r\u0000"), "invalid-chars"],
        ["链接里有双向控制字符 U+202E", install("o/r\u202e"), "invalid-chars"],
        ["链接里有 U+2066（双向隔离）", install("o/r\u2066"), "invalid-chars"],
        ["链接里有空格", install("o/ r"), "invalid-chars"],
        ["链接里有零宽空格 U+200B", install("o/r\u200b"), "invalid-chars"],
        ["动作名里有空格（整个链接的检查，不只看参数值）", "nbook://install ?source=o/r", "invalid-chars"],
        ["动作名里有零宽字符（看起来是 install，实际不是）", "nbook://ins\u200btall?source=o/r", "invalid-chars"],
        // 解码后的值
        ["解码后有换行（%0A）", install("o/r%0A"), "invalid-chars"],
        ["解码后有空字符（%00）", install("o/r%00"), "invalid-chars"],
        ["解码后有双向控制字符 U+202E（%E2%80%AE）", install("o/r%E2%80%AE"), "invalid-chars"],
        ["解码后有零宽空格（%E2%80%8B）", install("o/r%E2%80%8B"), "invalid-chars"],
        ["解码后有空格（%20）", install("o/r%20x"), "invalid-chars"],
        // 片段
        ["git 的 ref 没编码：# 截断固定的版本", install("git+https://example.com/x.git#v1"), "fragment"],
        ["只有片段", `${install("o/r")}#x`, "fragment"],
        // 动作与路径
        ["不认识的动作", "nbook://other?source=o/r", "unknown-action"],
        ["market 没写 add", "nbook://market?url=https://example.com/i.json", "unknown-action"],
        ["不认识的 market 动作", "nbook://market/remove?url=https://example.com/i.json", "unknown-action"],
        ["scheme 后没有 //", "nbook:install?source=o/r", "unknown-action"],
        ["install 后多一段路径", "nbook://install/extra?source=o/r", "unknown-action"],
        ["install 后两个斜杠", "nbook://install//?source=o/r", "unknown-action"],
        ["path 大小写不对", "nbook://market/ADD?url=https://example.com/i.json", "unknown-action"],
        // 参数
        ["没有查询串", "nbook://install", "bad-params"],
        ["查询串为空", "nbook://install?", "bad-params"],
        ["值为空", install(""), "bad-params"],
        ["重复的 source", "nbook://install?source=o/r&source=o/r", "bad-params"],
        ["多出别的参数", "nbook://install?source=o/r&x=1", "bad-params"],
        ["参数名不对", "nbook://install?src=o/r", "bad-params"],
        ["参数名大小写不对", "nbook://install?Source=o/r", "bad-params"],
        ["install 用了 url 参数", "nbook://install?url=o/r", "bad-params"],
        ["没有等号", "nbook://install?source", "bad-params"],
        ["末尾多一个 &", "nbook://install?source=o/r&", "bad-params"],
        ["未编码的 & 把来源拆成两个参数", install("git+https://example.com/x.git?a=1&b=2"), "bad-params"],
        ["百分号编码不完整", install("o/r%E0%A4%A"), "bad-params"],
        // 来源种类
        ["相对本地路径", install("./plugins/hello"), "source-rejected"],
        ["绝对本地路径", install("/etc/passwd"), "source-rejected"],
        ["Windows 盘符路径", install("C%3A%5Cplugins%5Chello"), "source-rejected"],
        ["插件包", install("hello-1.0.0.zip"), "source-rejected"],
        ["file: 地址", install("file:///etc/passwd"), "source-rejected"],
        ["git+file:", install("git+file:///tmp/repo"), "source-rejected"],
        ["git+ssh:", install("git+ssh://git@github.com/o/r.git"), "source-rejected"],
        ["ssh://", install("ssh://git@example.com/o/r.git"), "source-rejected"],
        ["scp 写法 git@host:path", install("git@github.com:o/r.git"), "source-rejected"],
        ["git+http:", install("git+http://example.com/x.git"), "source-rejected"],
        ["http 地址", install("http://example.com/x.git"), "source-rejected"],
        ["不是 .git 结尾的 https 地址", install("https://example.com/x"), "source-rejected"],
        ["https 的 git 地址带用户名口令", install("git+https://user:pw@example.com/x.git"), "source-rejected"],
        ["不认识的写法", install("not%20a%20source"), "invalid-chars"],
        ["以 - 开头的主机（git 选项注入）", install("git+https://-oProxyCommand=x/y.git"), "source-rejected"],
        // 主机与规范写法（S3：用户看到的主机必须就是将要连接的主机）
        ["git 主机含西里尔同形字（а 不是 a）", install("git+https://\u0430pple.com/x.git"), "address-rejected"],
        ["git 主机含全角字母", install("git+https://\uff45xample.com/x.git"), "address-rejected"],
        ["git 主机是 IDN（中文域名）", install("git+https://\u4f8b\u3048.jp/x.git"), "address-rejected"],
        ["git 地址写成 `\\@`（主机其实是前面那段）", install("git+https://example.com\\@127.0.0.1/x.git"), "source-rejected"],
        ["git 地址只有一个斜杠 https:/x", install("git+https:/example.com/x.git"), "source-rejected"],
        ["git 地址的反斜杠主机指向回环", install("git+https://127.0.0.1\\@example.com/x.git"), "source-rejected"],
        // 地址
        ["git 地址指向回环 IP", install("git+https://127.0.0.1:8443/x.git"), "address-rejected"],
        ["git 地址指向私网 IP（不带 git+）", install("https://192.168.1.1/x.git"), "address-rejected"],
        ["git 地址指向 localhost", install("git+https://localhost/x.git"), "address-rejected"],
        ["git 地址指向 IPv6 回环", install("git+https://[::1]/x.git"), "address-rejected"],
        ["git 地址指向云元数据地址", install("git+https://169.254.169.254/x.git"), "address-rejected"],
    ];
    for (const [name, link, reason] of REJECTED) {
        it(name, () => {
            expect(parsePluginLink(link)).toEqual({kind: "invalid", reason});
        });
    }

    it("不认识的写法有固定原因：认不出的来源", () => {
        expect(parsePluginLink(install("%21%21"))).toEqual({kind: "invalid", reason: "source-rejected"});
    });

    it("无效结果只有原因码，不含链接里的任何文字", () => {
        const secret = "SECRET-TOKEN-0451";
        for (const link of [install(`${secret}/x%0A`), install(`ftp://${secret}.example.com/x`), `nbook://${secret}?source=o/r`, install(`${secret}`.repeat(300))]) {
            expect(JSON.stringify(parsePluginLink(link))).not.toContain(secret);
        }
    });
});

describe("添加市场链接（plugin-marketplace 输出 17）", () => {
    it("收 https 地址；大小写与结尾斜杠同安装链接", () => {
        expect(parsePluginLink(marketAdd("https://example.com/index.json"))).toEqual({kind: "market-add", url: "https://example.com/index.json"});
        expect(parsePluginLink(marketAdd("https%3A%2F%2Fexample.com%2Findex.json%3Fv%3D2"))).toEqual({kind: "market-add", url: "https://example.com/index.json?v=2"});
        expect(parsePluginLink("NBOOK://Market/add/?url=https://example.com/i.json")).toEqual({kind: "market-add", url: "https://example.com/i.json"});
    });

    /** 预填的是解析后的规范形式：用户读到的主机就是将要连接的主机。 */
    const CANONICAL: ReadonlyArray<readonly [name: string, link: string, url: string]> = [
        ["`\\@`：主机是前面那段，反斜杠与后面的写成路径", marketAdd("https://example.com\\@127.0.0.1/x"), "https://example.com/@127.0.0.1/x"],
        ["只有一个斜杠 https:/x", marketAdd("https:/example.com/x"), "https://example.com/x"],
        ["大写的协议与主机", marketAdd("HTTPS://EXAMPLE.COM/X"), "https://example.com/X"],
        ["没有路径时补 /", marketAdd("https://example.com"), "https://example.com/"],
        ["默认端口去掉", marketAdd("https://example.com:443/i.json"), "https://example.com/i.json"],
        ["路径里的非 ASCII 字符百分号编码", marketAdd("https://example.com/\u4e2d"), "https://example.com/%E4%B8%AD"],
    ];
    for (const [name, link, url] of CANONICAL) {
        it(`规范写法：${name}`, () => {
            expect(parsePluginLink(link)).toEqual({kind: "market-add", url});
        });
    }

    const REJECTED: ReadonlyArray<readonly [name: string, link: string, reason: InvalidReason]> = [
        ["主机含西里尔同形字（а 不是 a）", marketAdd("https://\u0430pple.com/index.json"), "address-rejected"],
        ["主机含全角字母", marketAdd("https://\uff45xample.com/i.json"), "address-rejected"],
        ["主机是 IDN（中文域名）", marketAdd("https://\u4f8b\u3048.jp/i.json"), "address-rejected"],
        ["反斜杠写法的主机是回环（规范化后再判）", marketAdd("https://127.0.0.1\\@example.com/x"), "address-rejected"],
        ["http 地址", marketAdd("http://example.com/i.json"), "address-rejected"],
        ["http 回环地址（手动添加才行）", marketAdd("http://127.0.0.1:8080/i.json"), "address-rejected"],
        ["https 回环地址", marketAdd("https://127.0.0.1/i.json"), "address-rejected"],
        ["https 私网地址", marketAdd("https://10.0.0.5/i.json"), "address-rejected"],
        ["https localhost", marketAdd("https://localhost/i.json"), "address-rejected"],
        ["GitHub 简写 o/r", marketAdd("o/r"), "address-rejected"],
        ["带用户名口令", marketAdd("https://user:pw@example.com/i.json"), "address-rejected"],
        ["file: 地址", marketAdd("file:///etc/passwd"), "address-rejected"],
        ["重复的 url", "nbook://market/add?url=https://a.example/i.json&url=https://b.example/i.json", "bad-params"],
        ["多出别的参数", "nbook://market/add?url=https://a.example/i.json&x=1", "bad-params"],
        ["带公钥（链接不能替用户指定信任哪把钥，公钥只能自己填）", "nbook://market/add?url=https://a.example/i.json&key=ed25519:AAAA", "bad-params"],
        ["值为空", marketAdd(""), "bad-params"],
        ["参数名是 source", "nbook://market/add?source=https://a.example/i.json", "bad-params"],
        ["带 # 片段", marketAdd("https://example.com/i.json#x"), "fragment"],
        ["解码后有换行", marketAdd("https://example.com/i.json%0A"), "invalid-chars"],
        ["解码后有双向控制字符", marketAdd("https://example.com/i.json%E2%80%AE"), "invalid-chars"],
        ["解码后有软连字符 U+00AD（URL 解析会悄悄去掉它）", marketAdd("https://exam%C2%ADple.com/i.json"), "invalid-chars"],
        ["超长", marketAdd(`https://example.com/${"a".repeat(2100)}`), "too-long"],
    ];
    for (const [name, link, reason] of REJECTED) {
        it(`拒收：${name}`, () => {
            expect(parsePluginLink(link)).toEqual({kind: "invalid", reason});
        });
    }
});
