/**
 * 来源写法的解析（source-spec.ts，plugin-sources 输入里的“来源写法”表）：路径是否存在由注入的集合回答，不碰文件系统。
 */

import {describe, expect, it} from "bun:test";

import {parseSourceSpec} from "./source-spec";
import type {SourceSpec} from "./source-spec";

const present = new Set(["./plugins/hello", "plugins/hello", "acme/tts", "/home/me/hello", "C:\\plugins\\hello", "D:/x/hello-1.0.0.nbook.zip", "hello-1.0.0.nbook.zip", "acme.tts"]);
const options = {exists: (path: string) => present.has(path), packageExtension: ".nbook.zip"};

function spec(text: string): SourceSpec {
    const result = parseSourceSpec(text, options);
    if (!result.ok) throw new Error(`没有解析成功：${text}：${result.detail}`);
    return result.spec;
}

function invalid(text: string): string {
    const result = parseSourceSpec(text, options);
    if (result.ok) throw new Error(`应该被拒绝：${text}`);
    expect(result.code).toBe("source-invalid");
    return result.detail;
}

describe("本地", () => {
    it("盘符与绝对路径、本机存在的相对路径；插件包按扩展名认", () => {
        expect(spec("/home/me/hello")).toEqual({kind: "local", path: "/home/me/hello", file: false});
        expect(spec("C:\\plugins\\hello")).toEqual({kind: "local", path: "C:\\plugins\\hello", file: false});
        expect(spec("D:/x/hello-1.0.0.nbook.zip")).toEqual({kind: "local", path: "D:/x/hello-1.0.0.nbook.zip", file: true});
        expect(spec("./plugins/hello")).toEqual({kind: "local", path: "./plugins/hello", file: false});
        expect(spec("hello-1.0.0.nbook.zip")).toEqual({kind: "local", path: "hello-1.0.0.nbook.zip", file: true});
    });

    it("盘符与绝对路径写法的路径不存在时直接报找不到路径，不去猜别的写法", () => {
        expect(invalid("/nope/x")).toContain("找不到路径");
        expect(invalid("E:\\nope")).toContain("找不到路径");
        expect(invalid("\\\\server\\share\\hello")).toContain("找不到路径");
        expect(invalid("./nope")).toContain("找不到路径");
        expect(invalid("../nope")).toContain("找不到路径");
        expect(invalid("missing.nbook.zip")).toContain("找不到路径");
    });

    it("o/r 与存在的相对路径撞上：路径优先，并提示可以写 github:", () => {
        const result = parseSourceSpec("acme/tts", options);
        expect(result).toMatchObject({ok: true, spec: {kind: "local", path: "acme/tts"}});
        expect(result.ok && result.hint).toContain("github:acme/tts");
        expect(spec("acme.tts")).toEqual({kind: "local", path: "acme.tts", file: false});
    });
});

describe("GitHub", () => {
    it("github:o/r[@sel]、o/r[@sel]、https://github.com/o/r[@sel]", () => {
        expect(spec("github:acme/nbook-tts")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: null});
        expect(spec("github:acme/nbook-tts@1.2.0")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "1.2.0"});
        expect(spec("acme/nbook-tts@v1.2.0-beta.1")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "v1.2.0-beta.1"});
        expect(spec("a/b.c_d-e")).toEqual({kind: "github", repo: "a/b.c_d-e", sel: null});
        expect(spec("https://github.com/acme/nbook-tts")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: null});
        expect(spec("https://github.com/acme/nbook-tts/")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: null});
        expect(spec("https://github.com/acme/nbook-tts@1.2.0")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "1.2.0"});
        expect(spec("https://www.github.com/acme/nbook-tts")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: null});
    });

    it("Release 页面地址：tag 页等于 @标签，列表与 latest 页不指定版本，查询串与锚点不算", () => {
        expect(spec("https://github.com/acme/nbook-tts/releases/tag/v1.2.0")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "v1.2.0", exactTag: true});
        expect(spec("https://github.com/acme/nbook-tts/releases/tag/v1.2.0?expanded=true#x")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "v1.2.0", exactTag: true});
        expect(spec("https://github.com/acme/nbook-tts/releases/tag/feature%2Fx")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "feature/x", exactTag: true});
        expect(spec("https://github.com/acme/nbook-tts/releases")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: null});
        expect(spec("https://github.com/acme/nbook-tts/releases/latest")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: null});
    });

    it("/tree/<x> 不安装，提示改写成 git+https 加 #<x>", () => {
        expect(invalid("https://github.com/acme/nbook-tts/tree/main")).toContain("git+https://github.com/acme/nbook-tts#main");
        expect(invalid("https://github.com/acme/nbook-tts/tree/feature/x")).toContain("git+https://github.com/acme/nbook-tts#feature/x");
    });

    it("Release 附件地址与别的页面给出可操作的说明；写不全的地址被拒", () => {
        expect(invalid("https://github.com/acme/nbook-tts/releases/download/v1/a.zip")).toContain("github:acme/nbook-tts@");
        expect(invalid("https://github.com/acme/nbook-tts/issues/3")).toContain("Release");
        expect(invalid("https://github.com/acme")).toContain("仓库");
        expect(invalid("github:acme")).toContain("owner/仓库名");
        expect(invalid("github:acme/x@")).toContain("版本");
    });
});

describe("git", () => {
    it("git+<url>[#ref]：https、ssh 与显式的 file", () => {
        expect(spec("git+https://example.com/o/r")).toEqual({kind: "git", url: "https://example.com/o/r", ref: null});
        expect(spec("git+https://github.com/o/r#v1.2.0")).toEqual({kind: "git", url: "https://github.com/o/r", ref: "v1.2.0"});
        expect(spec("git+https://github.com/o/r#feature/x")).toEqual({kind: "git", url: "https://github.com/o/r", ref: "feature/x"});
        expect(spec("git+ssh://git@example.com/o/r.git#main")).toEqual({kind: "git", url: "ssh://git@example.com/o/r.git", ref: "main"});
        expect(spec("git+file:///tmp/repo#abcdef0123456789abcdef0123456789abcdef01")).toEqual({kind: "git", url: "file:///tmp/repo", ref: "abcdef0123456789abcdef0123456789abcdef01"});
        expect(spec("git+git@example.com:o/r.git")).toEqual({kind: "git", url: "git@example.com:o/r.git", ref: null});
    });

    it("不带 git+ 的写法：ssh://、git@host:path、以 .git 结尾的 https 地址", () => {
        expect(spec("ssh://git@example.com/o/r")).toEqual({kind: "git", url: "ssh://git@example.com/o/r", ref: null});
        expect(spec("git@github.com:o/r.git#v1.0.0")).toEqual({kind: "git", url: "git@github.com:o/r.git", ref: "v1.0.0"});
        expect(spec("https://gitlab.com/o/r.git")).toEqual({kind: "git", url: "https://gitlab.com/o/r.git", ref: null});
        expect(spec("https://github.com/o/r.git#v1.0.0")).toEqual({kind: "git", url: "https://github.com/o/r.git", ref: "v1.0.0"});
    });

    it("git+ 写在 GitHub 地址前时走本机 git，不当成 GitHub 来源", () => {
        expect(spec("git+https://github.com/o/r").kind).toBe("git");
    });

    it("只放行 https、ssh 与 git+file://", () => {
        expect(invalid("git+http://example.com/o/r")).toContain("http");
        expect(invalid("git+git://example.com/o/r")).toContain("git");
        expect(invalid("git+ftp://example.com/o/r")).toContain("ftp");
        expect(invalid("git+ext::sh -c touch% /tmp/pwned")).toContain("git+");
        expect(invalid("ext::sh -c touch% /tmp/pwned")).toBeTruthy();
        expect(invalid("file:///tmp/repo")).toContain("git+file://");
        expect(invalid("http://example.com/o/r.git")).toBeTruthy();
    });

    it("https 与 http 地址带用户名或口令一律拒绝（含 GitHub 与 git 的 https 地址），说明里不回显凭据；ssh 的用户名照收，口令不收", () => {
        for (const text of ["https://user:secret@github.com/acme/nbook-tts", "https://secret@github.com/acme/nbook-tts", "git+https://user:secret@example.com/o/r.git#v1", "https://user:secret@gitlab.com/o/r.git", "http://user:secret@127.0.0.1/o/r.git", "git+http://secret@example.com/o/r"]) {
            const detail = invalid(text);
            expect(detail).toContain("用户名或口令");
            expect(detail).not.toContain("secret");
        }
        expect(spec("git+ssh://git@example.com/o/r.git")).toEqual({kind: "git", url: "ssh://git@example.com/o/r.git", ref: null});
        expect(spec("git@example.com:o/r.git")).toEqual({kind: "git", url: "git@example.com:o/r.git", ref: null});
        const password = invalid("ssh://git:secret@example.com/o/r.git");
        expect(password).toContain("口令");
        expect(password).not.toContain("secret");
        // `@` 在路径或片段里不是凭据。
        expect(spec("https://github.com/acme/nbook-tts@1.2.0")).toEqual({kind: "github", repo: "acme/nbook-tts", sel: "1.2.0"});
        expect(spec("git+https://example.com/o/r#v1@x")).toEqual({kind: "git", url: "https://example.com/o/r", ref: "v1@x"});
    });

    it("主机、用户段或 ref 以 - 开头一律拒绝", () => {
        expect(invalid("git+https://-oProxyCommand=x/o/r")).toContain("-");
        expect(invalid("git+ssh://-oProxyCommand=touch/tmp/x/o/r")).toContain("-");
        expect(invalid("ssh://git@-oProxyCommand/o/r")).toContain("-");
        expect(invalid("git@-oProxyCommand=x:o/r")).toContain("-");
        expect(invalid("git+-x@host:o/r")).toContain("-");
        expect(invalid("git+https://example.com/o/r#--upload-pack=x")).toContain("#");
        expect(invalid("git+https://example.com/o/r#")).toContain("#");
    });
});

describe("市场与认不出", () => {
    it("<id>[@版本]、<市场>:<id>[@版本]", () => {
        expect(spec("acme.tts@1.2.0")).toEqual({kind: "market", market: null, id: "acme.tts", version: "1.2.0"});
        expect(spec("official:acme.tts")).toEqual({kind: "market", market: "official", id: "acme.tts", version: null});
        expect(spec("official:acme.tts@^1.0.0")).toEqual({kind: "market", market: "official", id: "acme.tts", version: "^1.0.0"});
        expect(invalid("acme.tts@")).toContain("版本");
    });

    it.each(["", "   ", "hello", "x:y", "acme.tts.extra", "https://example.com/page", "https://example.com/o/r", "a b/c", "owner//repo", "ftp://x/y.git"])("%j 认不出，说明可以怎么写", (text) => {
        expect(invalid(text)).not.toBe("");
    });

    it("两头的空白不影响", () => {
        expect(spec("  github:acme/tts  ")).toEqual({kind: "github", repo: "acme/tts", sel: null});
    });
});
