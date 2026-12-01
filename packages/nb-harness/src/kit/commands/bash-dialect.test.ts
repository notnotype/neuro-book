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

    test("参数按原文交出：花括号与通配符不展开", () => {
        expect(parsed("ls *.md {a,b} [x]y").commands[0]!.argv).toEqual(["ls", "*.md", "{a,b}", "[x]y"]);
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
