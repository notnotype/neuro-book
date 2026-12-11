import {describe, expect, it} from "bun:test";

import {sanitizeNextPath} from "./oidc";

describe("登录后跳回的路径", () => {
    it.each(["/", "/studio", "/works/a?b=1#c"])("站内路径原样保留：%s", (path) => {
        expect(sanitizeNextPath(path)).toBe(path);
    });

    it.each([undefined, "", "https://evil.example/", "//evil.example", "/\\evil.example", "studio", "/a\nSet-Cookie: x", `/${"a".repeat(600)}`, "/..//evil.example"])(
        "跳得出本站或写法可疑的退回首页：%j",
        (path) => {
            expect(sanitizeNextPath(path)).toBe("/");
        },
    );
});
