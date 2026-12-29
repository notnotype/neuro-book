/**
 * 问题报告简述的脱敏（docs/specs/feedback/issue-reports.md 输出 5 与验收 2）：纯函数，直接调。
 * 每一步各有一条“只有这一步才换得出来”的用例：把该步改成恒等函数时，那一条变红（变异检查的依据）。
 */

import {describe, expect, it} from "bun:test";

import {redact} from "./backend/redact";
import type {KnownValues} from "./backend/redact";

function known(overrides: Partial<KnownValues> = {}): KnownValues {
    return {
        home: null,
        stateRoot: null,
        tmp: null,
        projectRoots: [],
        projectNames: [],
        login: null,
        complete: true,
        ...overrides,
    };
}

const WINDOWS_HOME = "C:\\Users\\陈雨";
const SPACED_PROJECT = "D:\\写作\\我的 书";

describe("验收 2 的正反例", () => {
    it("主目录给了几个写法（报的与 realpath 之后的）时都换", () => {
        const options = known({home: ["/home/alice", "/data/users/alice"]});
        expect(redact("读 /home/alice/a.md 与 /data/users/alice/b.md", options)).toEqual({text: "读 ~/<path> 与 ~/<path>", ok: true});
    });

    it("主目录之下的 Windows 路径换成 ~/<path>", () => {
        const result = redact("C:\\Users\\陈雨\\Documents\\我的书\\第一章.md", known({home: WINDOWS_HOME}));
        expect(result).toEqual({text: "~/<path>", ok: true});
    });

    it("带空格的 Windows 项目根整体匹配，之下的部分换成 <path>", () => {
        const result = redact("D:\\写作\\我的 书\\正文\\第一章.md", known({projectRoots: [SPACED_PROJECT]}));
        expect(result).toEqual({text: "<project>/<path>", ok: true});
    });

    it("projects:// 之后的部分换成 <path>", () => {
        const result = redact("projects://星夏/设定/人物.md", known({projectNames: ["星夏"]}));
        expect(result).toEqual({text: "projects://<path>", ok: true});
    });

    it("网址换成 <url>", () => {
        expect(redact("http://192.168.1.5:8080/v1", known())).toEqual({text: "<url>", ok: true});
    });

    it("工具名与 ask-form 不变", () => {
        const text = "调用 ask-form 与 nbook.agent.edit-replace 都正常";
        expect(redact(text, known({login: "agent", projectNames: ["星夏"]}))).toEqual({text, ok: true});
    });

    it("sk- 之后 20 位换成 <secret>", () => {
        expect(redact("sk-abcdefghij0123456789", known())).toEqual({text: "<secret>", ok: true});
    });

    it("25 个字的中文双引号引文换成引号加 <引文>", () => {
        const result = redact(`他说“${"字".repeat(25)}”然后走了`, known());
        expect(result).toEqual({text: "他说“<引文>”然后走了", ok: true});
    });

    it("英文撇号不当引号", () => {
        const text = "I don't know why this happens, but it's the same every time and again";
        expect(redact(text, known())).toEqual({text, ok: true});
    });
});

describe("第 1 步：已知的根目录", () => {
    it("正反斜杠互换、不分大小写", () => {
        const options = known({home: "C:\\Users\\Alice"});
        expect(redact("C:/Users/Alice/a.md", options).text).toBe("~/<path>");
        expect(redact("c:\\users\\ALICE\\a.md", options).text).toBe("~/<path>");
    });

    it("根目录后面是空白、标点或结尾时只换根", () => {
        const options = known({home: "/home/alice"});
        expect(redact("在 /home/alice，里面", options)).toEqual({text: "在 ~，里面", ok: true});
        expect(redact("放在 /home/alice", options)).toEqual({text: "放在 ~", ok: true});
        expect(redact("(/home/alice)", options)).toEqual({text: "(~)", ok: true});
    });

    it("状态根与临时目录各有占位", () => {
        const options = known({home: "/home/alice", stateRoot: "/home/alice/.state", tmp: "/tmp"});
        expect(redact("读 /home/alice/.state/db.sqlite 和 /tmp/x.log 与 /home/alice/notes.md", options).text).toBe(
            "读 <state>/<path> 和 <tmp>/<path> 与 ~/<path>",
        );
    });

    it("JSON 转义的 Windows 路径（反斜杠成对）在任何位置都换，不要求前面是空白", () => {
        const home = known({home: "C:\\Users\\bob", projectRoots: [SPACED_PROJECT]});
        // 双反斜杠：前面紧贴 =、汉字、冒号时第 6 步的起点不成立，只有第 1 步认得出
        expect(redact("path=C:\\\\Users\\\\bob\\\\Documents", home)).toEqual({text: "path=~/<path>", ok: true});
        expect(redact("打开C:\\\\Users\\\\bob\\\\a.md", home)).toEqual({text: "打开~/<path>", ok: true});
        expect(redact("cwd:C:\\\\Users\\\\bob", home)).toEqual({text: "cwd:~", ok: true});
        expect(redact("打开D:\\\\写作\\\\我的 书\\\\正文.md", home)).toEqual({text: "打开<project>/<path>", ok: true});
        // 根目录后面接字母时不算匹配（留给第 6 步）；核对关卡认的是同一份写法
        expect(redact("C:\\\\Users\\\\bobby", home)).toEqual({text: "<path>", ok: true});
        expect(redact("x=C:\\\\Users\\\\bobby", home).ok).toBe(false);
    });

    it("WSL 写法 /mnt/<盘符>/ 同样认", () => {
        const options = known({home: "C:\\Users\\Alice"});
        expect(redact("/mnt/c/Users/Alice/Documents/书/第一章.md", options)).toEqual({text: "~/<path>", ok: true});
        expect(redact("在 /MNT/C/USERS/ALICE 里", options).text).toBe("在 ~ 里");
    });

    it("file:// 写法，含百分号编码", () => {
        const windows = known({home: WINDOWS_HOME});
        expect(redact("file:///C:/Users/%E9%99%88%E9%9B%A8/a.md", windows)).toEqual({text: "~/<path>", ok: true});
        expect(redact("file:///C:/Users/陈雨/a.md", windows).text).toBe("~/<path>");
        expect(redact("file:///C%3A/Users/%E9%99%88%E9%9B%A8/a.md", windows).text).toBe("~/<path>");
        expect(redact("file:///home/alice/doc.md", known({home: "/home/alice"})).text).toBe("~/<path>");
        const spaced = known({projectRoots: [SPACED_PROJECT]});
        expect(
            redact("file:///D:/%E5%86%99%E4%BD%9C/%E6%88%91%E7%9A%84%20%E4%B9%A6/a.md", spaced),
        ).toEqual({text: "<project>/<path>", ok: true});
    });

    it("几个根互相包含时先换最长的", () => {
        const options = known({
            home: "/home/alice",
            projectRoots: ["/home/alice/books", "/home/alice/books/novel"],
        });
        expect(redact("/home/alice/books/novel/a.md", options).text).toBe("<project>/<path>");
        expect(redact("/home/alice/books/b.md", options).text).toBe("<project>/<path>");
        expect(redact("/home/alice/other/c.md", options).text).toBe("~/<path>");
        // 较长的根边界不成立（后面接字母）时，退回同一起点上较短的根
        expect(redact("/home/alice/booksX/c.md", options).text).toBe("~/<path>");
    });

    it("/home/al 不匹配 /home/alice2：留给第 6 步按路径换，核对仍通过", () => {
        expect(redact("见 /home/alice2", known({home: "/home/al"}))).toEqual({text: "见 <path>", ok: true});
    });

    it("根目录末尾带分隔符也认；只剩盘符的根不认", () => {
        expect(redact("/home/alice/a.md", known({home: "/home/alice/"})).text).toBe("~/<path>");
        expect(redact("盘 C:\\x 与 D:", known({home: "C:\\"})).text).toBe("盘 <path> 与 D:");
    });

    it("同一个写法属于几个根时按主目录优先", () => {
        const options = known({home: "/data/x", tmp: "/data/x"});
        expect(redact("/data/x/y", options).text).toBe("~/<path>");
    });
});

describe("第 2 步：项目名称与短名", () => {
    it("不分大小写、紧贴中文也换", () => {
        const options = known({projectNames: ["Star Book", "星夏"]});
        expect(redact("《星夏》与 star BOOK 的设定", options)).toEqual({text: "《<project>》与 <project> 的设定", ok: true});
    });

    it("带重音符的名字，文字里写成 NFC 或 NFD 都换，核对关卡也认两种写法", () => {
        const nfc = "Caf\u00e9";
        const nfd = "Cafe\u0301";
        expect(nfc).not.toBe(nfd);
        // 已知值给哪一种写法都一样
        for (const name of [nfc, nfd]) {
            const options = known({projectNames: [name]});
            expect(redact(`见 ${nfc} 与 ${nfd} 的设定`, options)).toEqual({text: "见 <project> 与 <project> 的设定", ok: true});
        }
        // 根目录里的名字同理
        const root = known({projectRoots: [`/data/books/${nfc}`]});
        expect(redact(`读 /data/books/${nfd}/a.md`, root)).toEqual({text: "读 <project>/<path>", ok: true});
    });

    it("不足 2 个码点的名字不参与", () => {
        expect(redact("a cat 书", known({projectNames: ["a", "书"]}))).toEqual({text: "a cat 书", ok: true});
    });

    it("不在已经换上的占位里找：短名叫 path 或 state 时占位不变", () => {
        const options = known({home: "C:\\Users\\Alice", projectNames: ["path", "state", "project"]});
        expect(redact("C:\\Users\\Alice\\a.md", options)).toEqual({text: "~/<path>", ok: true});
    });
});

describe("第 3 步：登录名", () => {
    const options = known({login: "alice"});

    it("~<名>、-Users-<名>-、-home-<名>- 只换名字这一段", () => {
        expect(redact("看 ~alice 的目录", options).text).toBe("看 ~<user> 的目录");
        expect(redact("-Users-alice-code-book", options).text).toBe("-Users-<user>-code-book");
        expect(redact("-home-alice-code", options).text).toBe("-home-<user>-code");
    });

    it("反向域名里的那一段", () => {
        expect(redact("包名 com.alice.neurobook", options).text).toBe("包名 com.<user>.neurobook");
        expect(redact("包名 com.alicex.neurobook", options).text).toBe("包名 com.alicex.neurobook");
    });

    it("/home/<名>、/Users/<名>、C:\\Users\\<名> 交给第 6 步整段换成 <path>", () => {
        expect(redact("见 /home/alice/a.md 与 /Users/ALICE/b", options).text).toBe("见 <path> 与 <path>");
        expect(redact("见 C:\\Users\\alice\\c.md", options).text).toBe("见 <path>");
    });

    it("散文里的名字不换，登录名叫 user 时核对不误判", () => {
        expect(redact("alice 说好", options)).toEqual({text: "alice 说好", ok: true});
        const named = known({login: "user", home: "/home/user", projectNames: ["project"]});
        expect(redact("/home/user/a.md", named)).toEqual({text: "~/<path>", ok: true});
    });
});

describe("第 3a 步：邮箱", () => {
    it("换成 <email>", () => {
        expect(redact("联系 alice@example.com 或 a.b+c@mail.example.co.uk。", known())).toEqual({
            text: "联系 <email> 或 <email>。",
            ok: true,
        });
    });

    it("没有域名点的 @ 不当邮箱", () => {
        expect(redact("@alice 和 a@b", known()).text).toBe("@alice 和 a@b");
    });
});

describe("第 4 步：资源地址", () => {
    it("方案与单数地址之后换成 <path>，终止于引号等字符", () => {
        expect(redact('读 "docs://手册/a.md" 吧', known()).text).toBe('读 "docs://<path>" 吧');
        expect(redact("project://设定/人物.md 与 bot://self/x", known()).text).toBe("project://<path> 与 bot://<path>");
    });

    it("没被第 1 步认出的 file:// 也换", () => {
        expect(redact("file:///etc/passwd", known()).text).toBe("file://<path>");
    });

    it("://之后什么也没有时不动", () => {
        expect(redact("用 `projects://` 访问", known()).text).toBe("用 `projects://` 访问");
    });
});

describe("第 5 步：网址", () => {
    it("http、https、ws、wss 换成 <url>，终点同第 4 步", () => {
        const text = "a https://example.com/p?q=1 b (wss://x.io/s) c ws://h:1 d HTTP://X.COM/Y";
        expect(redact(text, known()).text).toBe("a <url> b (<url>) c <url> d <url>");
    });
});

describe("第 6 步：剩下的绝对路径", () => {
    it("盘符、UNC、至少两段的 / 开头、字面的 ~/ 都换成 <path>", () => {
        expect(redact("见 D:\\data\\x.md 与 E:/y/z", known()).text).toBe("见 <path> 与 <path>");
        expect(redact("见 \\\\server\\share\\a", known()).text).toBe("见 <path>");
        expect(redact("见 /usr/local/bin/foo里面", known()).text).toBe("见 <path>");
        expect(redact("见 ~/Documents/书/a.md", known()).text).toBe("见 <path>");
    });

    it("起点在行首、引号或括号之后；一段的路径、相对路径不动", () => {
        expect(redact("/a/b 开头", known()).text).toBe("<path> 开头");
        expect(redact('"/a/b" 与 (/c/d)', known()).text).toBe('"<path> 与 (<path>');
        expect(redact("看 /etc 目录与 /ask-form 与 src/a/b 与 a/b", known()).text).toBe(
            "看 /etc 目录与 /ask-form 与 src/a/b 与 a/b",
        );
    });
});

describe("第 7 步：像密钥的串", () => {
    it("sk- 前面要是行首、空白或标点", () => {
        const secret = "sk-abcdefghij0123456789";
        expect(redact(`key ${secret} 用`, known()).text).toBe("key <secret> 用");
        expect(redact(`(${secret})`, known()).text).toBe("(<secret>)");
        expect(redact(`ask-abcdefghij0123456789`, known()).text).toBe("ask-abcdefghij0123456789");
        expect(redact("sk-short", known()).text).toBe("sk-short");
        expect(redact("sk-abcdefghij01234", known()).text).toBe("sk-abcdefghij01234");
        expect(redact("sk-abcdefghij012345", known()).text).toBe("<secret>");
    });

    it("Bearer 之后的一段", () => {
        expect(redact("Authorization: Bearer abc.def-123 结束", known()).text).toBe("Authorization: Bearer <secret> 结束");
    });

    it("单独成段的 32 个以上十六进制字符", () => {
        const hex = "d41d8cd98f00b204e9800998ecf8427e";
        expect(redact(`hash=${hex} 完`, known()).text).toBe("hash=<secret> 完");
        expect(redact(hex.slice(1), known()).text).toBe(hex.slice(1));
        expect(redact(`x${hex}`, known()).text).toBe(`x${hex}`);
    });

    it("单独成段、40 个以上、含数字与大小写字母的 Base64", () => {
        const mixed = "Zm9vYmFyMTIzNDU2Nzg5MEFCQ0RFRkdISUpLTE1OT1BR";
        expect(redact(`token ${mixed}`, known()).text).toBe("token <secret>");
        expect(redact("a".repeat(39) + "B1", known()).text).toBe("<secret>");
        expect(redact("a".repeat(45).replace(/a/gu, "x") + "B", known()).text).toBe("x".repeat(45) + "B");
        expect(redact("abcdEFGH".repeat(6), known()).text).toBe("abcdEFGH".repeat(6));
    });
});

describe("第 8 步：成对引号里的长文字", () => {
    it("各种引号里超过 20 个码点才换，刚好 20 个不换", () => {
        const long = "字".repeat(21);
        expect(redact(`“${long}”`, known()).text).toBe("“<引文>”");
        expect(redact(`「${long}」`, known()).text).toBe("「<引文>」");
        expect(redact(`『${long}』`, known()).text).toBe("『<引文>』");
        expect(redact(`"${long}"`, known()).text).toBe('"<引文>"');
        expect(redact(`“${"字".repeat(20)}”`, known()).text).toBe(`“${"字".repeat(20)}”`);
        expect(redact("“短句”与「更短」", known()).text).toBe("“短句”与「更短」");
    });

    it("英文撇号与单引号不当引号", () => {
        const text = `don't ${"x ".repeat(20)}it's 'quoted ${"y ".repeat(20)}'`;
        expect(redact(text, known()).text).toBe(text);
    });
});

describe("核对与截断", () => {
    it("complete 为 false 时 ok 一律为假，文字照样脱敏", () => {
        expect(redact("普通的一句话", known({complete: false}))).toEqual({text: "普通的一句话", ok: false});
        expect(redact("见 http://a.b/c", known({complete: false}))).toEqual({text: "见 <url>", ok: false});
    });

    it("结果里仍有已知根（没有任何一步换得掉）时 ok 为假", () => {
        // 前面紧贴字符，第 1 步不认；也不是起在边界上的路径，第 6 步不认
        const result = redact("相对 a/srv/datax 这里", known({home: "/srv/data"}));
        expect(result).toEqual({text: "相对 a/srv/datax 这里", ok: false});
    });

    it("已知值与文字只差 NFC 与 NFD 时，核对关卡同样认得出", () => {
        const result = redact("相对 a/srv/data/Cafe\u0301x 这里", known({home: "/srv/data/Caf\u00e9"}));
        expect(result.ok).toBe(false);
    });

    it("超过 2000 个码点时截到 2000 个码点并以省略号结尾；支持字段自定义上限", () => {
        const result = redact("这".repeat(2100), known());
        expect([...result.text]).toHaveLength(2000);
        expect(result.text).toBe("这".repeat(1999) + "…");
        expect(result.ok).toBe(true);

        const expectedField = redact("这".repeat(600), known(), 500);
        expect([...expectedField.text]).toHaveLength(500);
        expect(expectedField.text).toBe("这".repeat(499) + "…");
        expect(expectedField.ok).toBe(true);

        const stepsField = redact("这".repeat(900), known(), 800);
        expect([...stepsField.text]).toHaveLength(800);
        expect(stepsField.text).toBe("这".repeat(799) + "…");
    });

    it("按码点截，不切开代理对；刚好 2000 个码点不动", () => {
        const emoji = "𠮷";
        const cut = redact(emoji.repeat(2100), known()).text;
        expect([...cut]).toHaveLength(2000);
        expect(cut.endsWith(`${emoji}…`)).toBe(true);
        const exact = emoji.repeat(2000);
        expect(redact(exact, known()).text).toBe(exact);
    });

    it("占位展开之后再截断：换出来的占位计入长度", () => {
        const text = "http://a.b/c ".repeat(400);
        const result = redact(text, known());
        expect([...result.text]).toHaveLength(2000);
        expect(result.text.endsWith("…")).toBe(true);
    });

    it("输入里自带的私用区字符不被当成占位", () => {
        expect(redact("a\ue000b\ue006c", known()).text).toBe("a\ufffdb\ufffdc");
    });

    it("已换上的占位不被后面的步骤再改", () => {
        const options = known({home: "/home/alice", projectRoots: ["/srv/book"], projectNames: ["book"], login: "alice"});
        const text = "见 /home/alice/a.md 与 /srv/book/b.md 与 alice@example.com 与 projects://book/c";
        expect(redact(text, options)).toEqual({
            text: "见 ~/<path> 与 <project>/<path> 与 <email> 与 projects://<path>",
            ok: true,
        });
    });
});

describe("最坏输入不会卡住", () => {
    const options = known({
        home: "/home/alice",
        projectRoots: ["/srv/book"],
        projectNames: ["星夏"],
        login: "alice",
    });
    const shapes: Record<string, string> = {
        点分的长串: "ab.".repeat(7000),
        没有分隔的长串: "a".repeat(20_000),
        斜杠重复: "/a".repeat(10_000),
        未闭合的引号: "“".repeat(10_000),
        直引号交错: '"a'.repeat(10_000),
        邮箱字符加at: "x@".repeat(10_000),
        重复的Bearer: "Bearer ".repeat(3000),
        冒号斜杠: "ab://".repeat(4000),
        很长的路径: `/home/alice/${"b/".repeat(9000)}`,
    };
    for (const [name, text] of Object.entries(shapes)) {
        it(name, () => {
            expect(redact(text, options).text.length).toBeGreaterThan(0);
        });
    }
});
