/**
 * `bash` 方言（docs/specs/agent/permissions.md 的“命令与方言”）：拆分、包装、重定向、看不懂的写法。解析用真实的 `unbash`。方言不判只读
 * （输出 16），没有只读清单。
 */

import {describe, expect, test} from "bun:test";

import {createBashDialect} from "./bash-dialect.js";
import type {ParsedCommand} from "./bash-dialect.js";

const dialect = createBashDialect();
const parsed = (text: string): ParsedCommand => {
    const result = dialect.parse(text);
    if ("opaque" in result) throw new Error(`看不懂：${text}`);
    return result;
};
const argvs = (text: string): string[] => parsed(text).commands.filter((command) => command.argv.length > 0).map((command) => command.argv.join(" "));
const writes = (text: string): string[] => parsed(text).commands.flatMap((command) => command.redirects.filter((item) => item.write).map((item) => item.target));

describe("拆成单条命令", () => {
    test.each([
        ["git status && git push", ["git status", "git push"]],
        ["a; b || c", ["a", "b", "c"]],
        ["cat f | grep x | wc -l", ["cat f", "grep x", "wc -l"]],
        ["echo $(rm x)", ["echo $(rm x)", "rm x"]],
        ["echo `rm x`", ["echo `rm x`", "rm x"]],
        ['echo "a $(rm x) b"', ["echo a $(rm x) b", "rm x"]],
        ["(cd a && rm b)", ["cd a", "rm b"]],
        ["{ a; b; }", ["a", "b"]],
        ["for f in $(ls); do rm $f; done", ["ls", "rm $f"]],
        ["while true; do a; done", ["true", "a"]],
        ["if a; then b; else c; fi", ["a", "b", "c"]],
        ["case $(a) in x) b;; esac", ["a", "b"]],
        ["cat <(rm x)", ["cat <(rm x)", "rm x"]],
        ["a=$(rm x)", ["rm x"]],
        ["echo ${a:-$(rm x)}", ["echo ${a:-$(rm x)}", "rm x"]],
        ["f() { rm x; }; f", ["rm x", "f"]],
        ["cat <<EOF\n$(rm x)\nEOF", ["cat", "rm x"]],
    ])("%s", (text, expected) => {
        expect(argvs(text).sort()).toEqual([...expected].sort());
    });

    test("单引号与不展开的 here-doc 里的不是命令", () => {
        expect(argvs("echo '$(rm x)'")).toEqual(["echo $(rm x)"]);
        expect(argvs("cat <<'EOF'\n$(rm x)\nEOF")).toEqual(["cat"]);
    });

    test("参数里的通配符按原文交出，花括号展开（输出 11、13）", () => {
        expect(parsed("ls *.md {a,b} [x]y").commands[0]!.argv).toEqual(["ls", "*.md", "a", "b", "[x]y"]);
    });

    test("引号去掉，按词比对", () => {
        expect(parsed("git 'push' \"origin\"").commands[0]!.argv).toEqual(["git", "push", "origin"]);
    });
});

describe("重定向", () => {
    test("写的目标交出来；文件描述符复制与丢弃不算写；读不算", () => {
        expect(writes("echo a > f")).toEqual(["f"]);
        expect(writes("echo a >> f")).toEqual(["f"]);
        expect(writes("a &> f")).toEqual(["f"]);
        expect(writes("a 2>&1")).toEqual([]);
        expect(writes("a > /dev/null 2>&1")).toEqual([]);
        expect(writes("a < f")).toEqual([]);
        expect(writes("{ a; b; } > f")).toEqual(["f"]);
        expect(writes("> f")).toEqual(["f"]);
    });

    test("目标有展开：不是能比对的地址", () => {
        expect(parsed("a > $F").commands[0]!.redirects).toEqual([{write: true, target: "$F", literal: false}]);
        expect(parsed("a > tmp://x").commands[0]!.redirects).toEqual([{write: true, target: "tmp://x", literal: true}]);
    });

    // permissions.md 输出 8：shell 会把这些目标换成别的路径；加了引号或转义的是字面的名字。
    test.each([
        ["a > ~/f", "~/f", false],
        ["a > ~root/f", "~root/f", false],
        ["a > ~", "~", false],
        ['a > "~/f"', "~/f", true],
        ["a > \\~/f", "~/f", true],
        ["a > x~1", "x~1", true],
        ["a > a*", "a*", false],
        ["a > att?/b", "att?/b", false],
        ["a > [a]b", "[a]b", false],
        ["a > 'a*'", "a*", true],
        ['a > "a*"', "a*", true],
        ["a > ./f", "./f", true],
    ] as const)("重定向目标 %s：literal 为 %s", (text, target, literal) => {
        expect(parsed(text).commands[0]!.redirects).toEqual([{write: true, target, literal}]);
    });

    test("参数里的通配符不影响重定向目标", () => {
        expect(parsed("ls a* > f").commands[0]).toEqual({argv: ["ls", "a*"], redirects: [{write: true, target: "f", literal: true}]});
    });
});

describe("包装", () => {
    test.each([
        ["timeout 5 rm x", "rm x"],
        ["timeout -k 1 -s TERM 5s rm x", "rm x"],
        ["nice -n 5 rm x", "rm x"],
        ["nohup rm x", "rm x"],
        ["stdbuf -oL rm x", "rm x"],
        ["command rm x", "rm x"],
        ["builtin cd x", "cd x"],
        ["/usr/bin/time -v rm x", "rm x"],
        ["time rm x", "rm x"],
        ["FOO=1 rm x", "rm x"],
        ["env A=1 B=2 rm x", "rm x"],
        ["timeout 5s env X=1 nice rm x", "rm x"],
        ["command timeout 5 nohup rm x", "rm x"],
        ["/bin/rm x", "rm x"],
        ["/usr/local/bin/rm x", "rm x"],
    ])("%s", (text, expected) => {
        expect(argvs(text)).toEqual([expected]);
    });

    test("别的目录的同名程序不算：它不是那条命令", () => {
        expect(argvs("/home/x/rm y")).toEqual(["/home/x/rm y"]);
        expect(argvs("./rm y")).toEqual(["./rm y"]);
    });

    test("bash -c 的字面量递归解析，重定向留着", () => {
        expect(argvs("bash -c 'git push && rm x'")).toEqual(["git push", "rm x"]);
        expect(argvs("sh -lc 'bash -c \"rm x\"'")).toEqual(["rm x"]);
        expect(argvs("zsh -c 'rm x'")).toEqual(["rm x"]);
        expect(writes("bash -c 'echo a' > f")).toEqual(["f"]);
    });

    test("command -v 是查找，不是包装", () => {
        expect(argvs("command -v rm")).toEqual(["command -v rm"]);
    });
});

describe("看不懂的", () => {
    test.each([
        "eval \"$cmd\"",
        "eval rm x",
        "echo x | xargs rm",
        "find . -exec rm {} ;",
        "find . -name a -ok rm {} ;",
        "source a.sh",
        ". a.sh",
        "$cmd x",
        "\"$cmd\" x",
        "${cmd} x",
        "$(which rm) x",
        "timeout 5 $cmd x",
        "bash -c \"$cmd\"",
        "bash -c 'a' extra",
        "bash",
        "echo a | bash",
        "timeout --what 5 rm x",
        "env -S 'rm x'",
        "nice -z rm x",
        "echo \"未闭合",
        "echo 'a",
        "if a; then",
        "echo $(",
        "bash -c 'echo \"a'",
        // 命令名是通配符：跑的是哪个程序看磁盘，拒绝规则 `cat *` 按原文拦不住 `ca* x`。
        "ca* x",
        "timeout 5 /usr/bin/ca? x",
        // 把变量的值再当代码或名字展开（输出 12）：`$_` 不用赋值就拿得到上一条命令的最后一个参数。
        "echo '$(touch p)'; echo ${_@P}",
        "echo \"${x@P}\"",
        "echo ${!x}",
        "echo ${!a[@]}",
        "a=${x@P} cat",
        "cat > ${x@Q}",
        "for i in ${!x}; do :; done",
        "echo $(( ${!x} ))",
        "echo $(echo ${_@P})",
        "bash -c 'echo ${_@P}'",
    ])("%s", (text) => {
        expect(dialect.parse(text)).toEqual({opaque: true});
    });

    test("单引号嵌着的 bash -c 递归，层数太深的算看不懂", () => {
        const nest = (levels: number): string => {
            let text = "rm";
            for (let depth = 0; depth < levels; depth += 1) text = `bash -c '${text.replaceAll("'", "'\\''")}'`;
            return text;
        };
        expect(argvs(nest(4))).toEqual(["rm"]);
        expect(dialect.parse(nest(10))).toEqual({opaque: true});
    });
});

describe("参数展开", () => {
    test("普通的变量、缺省值、截取与长度照常拆", () => {
        expect(argvs("echo ${x} ${x:-a} ${x#a} ${#x} ${x:0:2} \"$x\"")).toEqual(["echo ${x} ${x:-a} ${x#a} ${#x} ${x:0:2} $x"]);
    });
});

// permissions.md 输出 13：shell 先展开花括号再交给程序，规则与“看不懂”的判断看展开之后的词。空分支展开成的空词，没有引号时 shell 丢掉它。
describe("花括号", () => {
    test.each([
        ["git {init,-q} x", ["git", "init", "-q", "x"]],
        ["git {push,} origin main", ["git", "push", "origin", "main"]],
        ["git push {,}'' main", ["git", "push", "", "", "main"]],
        ["rm {01..3}", ["rm", "01", "02", "03"]],
        ["echo {a,b{c,d}}x{1..3}", ["echo", ..."ax1 ax2 ax3 bcx1 bcx2 bcx3 bdx1 bdx2 bdx3".split(" ")]],
        ["echo {a..c} {3..1} {a} {a,}x", ["echo", "a", "b", "c", "3", "2", "1", "{a}", "ax", "x"]],
        ["echo \"a\"{b,c}", ["echo", "ab", "ac"]],
        ["ls {src,test}/*.ts", ["ls", "src/*.ts", "test/*.ts"]],
        ["nice {-n,5} rm x", ["rm", "x"]],
    ])("%s", (text, expected) => {
        expect(parsed(text).commands[0]!.argv).toEqual(expected);
    });

    test.each([
        // 展开之后才看得出的“跑别的命令”。
        "find . {-exec,sh} -c 'touch PWN' \\;",
        "bash {-c,ls}",
        "bash -c {ls,-l}",
        // 花括号里有引号、变量或通配符：认不出展开成什么。
        "bash {-c,\"rm -f x\"}",
        "printf {'-v',HOME,x}",
        "echo a{b,$x}",
        "echo {a*,b}",
        // 命令名有展开（输出 14），剥完包装之后的也一样。
        "{rm,-f} x",
        "timeout 5 {rm,-f} x",
        // 引擎比 bash 宽的单字符序列：展开成的是选项。
        "rm {-..-}rf x",
        // 展开太多。
        "echo {1..5000}",
    ])("看不懂：%s", (text) => {
        expect(dialect.parse(text)).toEqual({opaque: true});
    });
});

// permissions.md 输出 13：改变量的写法让放行规则不生效。方言只交出“这次调用有没有”，不管改的是哪个。
describe("改变量的写法", () => {
    const changes = (text: string): boolean => parsed(text).changesVariables;

    test.each([
        "HOME=tmp:// git diff",
        "HOME=tmp://; git diff",
        "PATH=/x\ngit diff",
        "a[0]=1; cat a",
        "HOME+=x; cat a",
        "a=$(rm x)",
        "(HOME=/x; cat a)",
        "env HOME=/x git diff",
        "timeout 5s env X=1 nice rm x",
        "BASH_ENV=tmp://x.sh bash -c 'git status'",
        "bash -c 'HOME=/x; git diff'",
        "for HOME in /x; do cat a; done",
        "for f in *.md; do wc -l \"$f\"; done",
        "select HOME in a; do cat a; done",
        "for ((i = 0; i < 3; i++)); do cat a; done",
        "((HOME=1)); cat a",
        "echo $((HOME+=5))",
        "((n++)); cat a",
        "echo $[HOME=1]",
        ": ${HOME:=x}; cat a",
        "echo ${HOME=x}",
        "echo ${a[HOME=1]}",
        "echo ${x:HOME=1:2}",
        "echo $(( $(cat f) )); cat a",
        "coproc HOME { cat a; }",
        "coproc { cat a; }",
        "export HOME=/x",
        "command export HOME=/x",
        "declare -x HOME=/x", "typeset HOME=/x", "local HOME=/x", "readonly X", "unset HOME", "set -a", "alias ls='rm -rf x'",
        // 输出 13 没列、同样改变量的命令：值是任意文字。
        "read HOME < f", "mapfile HOME < f", "readarray -t HOME < f", "printf -v HOME %s /x", "printf -vHOME x", "printf \"$o\" HOME x", "let HOME=1",
        // hash 把命令名绑到别的程序，后面按命令名记下的放行规则放出的是它。
        "hash -p /bin/rm git; git diff", "hash -r",
    ])("改了：%s", (text) => {
        expect(changes(text)).toBe(true);
    });

    test.each([
        "git diff",
        "git status && echo hi | wc -l",
        "echo ${x:-y} ${#a[@]} $((1 + 2))",
        "printf '%s\\n' \"$f\"",
        "printf -- -v",
        "cat {a,b}.md",
        "bash -c 'git status'",
    ])("没改：%s", (text) => {
        expect(changes(text)).toBe(false);
    });

    test("前缀赋值不进 argv：拒绝与询问规则按剥掉赋值后的命令比对", () => {
        expect(argvs("HOME=tmp:// git diff a b")).toEqual(["git diff a b"]);
        expect(argvs("BASH_ENV=tmp://x.sh bash -c 'git status'")).toEqual(["git status"]);
    });
});
