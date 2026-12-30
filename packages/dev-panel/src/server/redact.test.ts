import {describe, expect, test} from "bun:test";
import {publicText, redactSecrets} from "./redact.js";

describe("脱敏", () => {
    test.each([
        ["password：hunter2", "hunter2"],
        ["数据库密码：hunter2，已经改好", "hunter2"],
        ["**密码**: hunter2", "hunter2"],
        ["API_KEY＝hunter2", "hunter2"],
        ["password: \"hunter2 没有收尾", "hunter2"],
        ["{\"password\": \"a\\\"hunter2\"}", "hunter2"],
        ["mysql --password hunter2 db", "hunter2"],
        ["tool --api-key 'hunter2 plus'", "hunter2"],
        ["curl -u bob:hunter2 https://host/x", "hunter2"],
        ["curl -ubob:hunter2 https://host/x", "hunter2"],
        ["curl --user \"bob:hunter2 plus\" https://host/x", "hunter2"],
        ["Authorization: token hunter2", "hunter2"],
        ["Authorization: Digest username=\"bob\", response=\"hunter2\"", "hunter2"],
        ["Cookie: theme=dark; sid=hunter2", "hunter2"],
        ["Set-Cookie: sid=hunter2; Path=/", "hunter2"],
        ["用 gsk_abcdefgh1234 调", "gsk_"],
        ["用 glpat-abcdefgh_1234 推", "glpat-"],
        ["git clone https://bob:p@hunter2@host/x", "hunter2"],
        ["前文\n~~~sh\nexport A=hunter2\n~~~\n后文", "hunter2"],
        ["前文\n~~~\nhunter2 没有闭合", "hunter2"],
    ])("隐去 %s", (input, leaked) => {
        expect(redactSecrets(input)).not.toContain(leaked);
    });

    test("只盖值：前后的话与键名留着", () => {
        expect(redactSecrets("数据库密码：hunter2，已经改好")).toBe("数据库密码：（已隐去），已经改好");
        expect(redactSecrets("前文\n~~~\nx\n~~~\n后文")).toBe("前文\n（代码块略）\n后文");
        expect(redactSecrets("curl -u bob:hunter2 https://host/x")).toBe("curl -u （已隐去） https://host/x");
    });

    test.each([
        "好的~~~ 密码框的样式改完了",
        "看 https://host/a/b.html 与 src/web/App.vue:12",
        "给 tokenizer 加了 --watch 选项，sort -u 去重",
        "改了 cookie 的读取与 authorization 模块",
    ])("普通的话不动：%s", (input) => {
        expect(redactSecrets(input)).toBe(input);
    });

    // 平方级的规则在这个长度上要几秒到十几秒，会卡住整个面板；线性的只要几毫秒。
    test.each([
        ["同一个字母", "a", ""],
        ["点分的串", "a.", ""],
        ["连字符", "-", ""],
        ["连字符分的串", "a-", ""],
        ["重复的键名", "token", ""],
        ["连字符分的键名", "--password-", ""],
        ["空格分的键名", "password ", ""],
        ["键名后面全是空白", " ", "token"],
        ["冒号后面全是空白", " ", "token:"],
        ["没有收尾的 JWT 开头", "eyJabcdefgh-", ""],
        ["请求头开头", "Cookie:", ""],
        ["没有收尾的私钥开头", "-----BEGIN A ", ""],
        ["网址开头", "a://", ""],
        ["账号参数", "-u 'a -u \"b ", ""],
        ["波浪线", "~", ""],
        ["分行的波浪线", " > \n", ""],
        ["未收尾的引号", "\\\"", "password=\""],
        ["大小写与下划线", "aB_", ""],
        ["中文键名", "密码", ""],
    ])("60000 字符的%s在 100 毫秒内处理完", (_name, unit, prefix) => {
        const input = (prefix + unit.repeat(60_000)).slice(0, 60_000);
        const startedAt = performance.now();
        publicText(input, 280);
        expect(performance.now() - startedAt).toBeLessThan(100);
    });
});
