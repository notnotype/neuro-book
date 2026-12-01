/**
 * `bash` 方言（docs/specs/agent/permissions.md 的“命令与方言”）：拆分、包装、看不懂的写法、只读清单。解析用真实的 `unbash`。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {diskReader} from "../approval/disk.js";
import {createBashDialect} from "./bash-dialect.js";
import type {ParsedCommand, SimpleCommand} from "./bash-dialect.js";

const dialect = createBashDialect();
const parsed = (text: string): ParsedCommand => {
    const result = dialect.parse(text);
    if ("opaque" in result) throw new Error(`看不懂：${text}`);
    return result;
};
const argvs = (text: string): string[] => parsed(text).commands.filter((command) => command.argv.length > 0).map((command) => command.argv.join(" "));
const writes = (text: string): string[] => parsed(text).commands.flatMap((command) => command.redirects.filter((item) => item.write).map((item) => item.target));
/** 整段都只读：逐条只读，且不是看不懂的。 */
const readOnly = (text: string, on = dialect): boolean => {
    const result = on.parse(text);
    return !("opaque" in result) && result.commands.every((command) => on.readOnly(command));
};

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
        ["cat <<EOF\n$(rm x)\nEOF", ["cat", "rm x"]],
    ])("%s", (text, expected) => {
        expect(argvs(text).sort()).toEqual([...expected].sort());
    });

    test("单引号与不展开的 here-doc 里的不是命令", () => {
        expect(argvs("echo '$(rm x)'")).toEqual(["echo $(rm x)"]);
        expect(argvs("cat <<'EOF'\n$(rm x)\nEOF")).toEqual(["cat"]);
    });

    test("参数里的通配符不算展开（留给磁盘，见 sources），变量与命令替换算", () => {
        expect(parsed("ls *.md").commands[0]!.hasExpansion).toBe(false);
        expect(parsed("ls *.md").commands[0]!.sources[1]!.kind).toBe("glob");
        expect(parsed("ls $d").commands[0]!.hasExpansion).toBe(true);
        expect(parsed('ls "$d"').commands[0]!.hasExpansion).toBe(true);
    });

    test("引号去掉，按词比对", () => {
        expect(parsed("git 'push' \"origin\"").commands[0]!.argv).toEqual(["git", "push", "origin"]);
    });

    test("花括号按写法展开：逗号、嵌套、序列；最外层没有逗号的原样留着", () => {
        expect(parsed("echo {a,b{c,d}}x{1..3}").commands[0]!.argv).toEqual(["echo", ..."ax1 ax2 ax3 bcx1 bcx2 bcx3 bdx1 bdx2 bdx3".split(" ")]);
        expect(parsed("echo {a..c} {3..1} {a} {a,}x").commands[0]!.argv).toEqual(["echo", "a", "b", "c", "3", "2", "1", "{a}", "ax", "x"]);
        expect(parsed("printf {-v,HOME,/x}").commands[0]).toMatchObject({argv: ["printf", "-v", "HOME", "/x"], hasExpansion: false});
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

    test("命令名与参数里的通配符照旧不算展开", () => {
        expect(parsed("ls a* > f").commands[0]).toMatchObject({argv: ["ls", "a*"], hasExpansion: false, redirects: [{write: true, target: "f", literal: true}]});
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
        // 先读启动文件的 shell（zsh、登录 shell）本身也交出来：它不只读，里面的命令规则照样看得到。
        expect(argvs("sh -lc 'bash -c \"rm x\"'")).toEqual(["sh -lc", "rm x"]);
        expect(argvs("zsh -c 'rm x'")).toEqual(["zsh -c", "rm x"]);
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
        // 函数定义能换掉同名命令；trap、alias 的参数是之后会跑的代码；enable -f 装载共享库（输出 16）。
        "f() { rm x; }; f",
        "cat() { echo a; }; cat a",
        "trap 'rm x' EXIT; cat a",
        "alias ls=rm; ls a",
        "builtin trap 'rm x' EXIT",
        "enable -f ./x.so cat",
        // 花括号里有引号、展开，或和变量写在一起：认不出展开成什么。
        "printf {'-v',HOME,x}",
        "echo a{b,$x}",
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

describe("只读清单", () => {
    test.each([
        "cat a", "ls -la", "cd a && ls",
        "grep -rn a .", "rg a", "find . -name '*.md'", "sed -n '1,10p' a", "sed 's/a/b/g' a", "sed -e 's/a/b/' -e 2d a", "sed -nE '/a/,/b/p' a", "sed 's|a;b|c|g' a", "sed '$d' a", "sed '1!d' a", "sed 's/\\//x/;q5' a", "cat \"$f\"", "LANG=C bash -c 'cat x'", "env LANG=C grep a b", "sort a", "uniq a", "wc -l a", "head -5 a | tail -1", "echo a", "date", "hostname",
        "LANG=C grep a b", "LANG=C; grep a b", "command -v git", "env", "printf '%s\\n' \"$f\"", "printf -- -v", "file a", "rg --pre-glob '*.md' a", "cat a > /dev/null", "cat a 2>&1", "timeout 5 cat a", "bash -c 'cat a'", "for f in *.md; do wc -l $f; done",
        // 单引号里的 $ 是字面的；循环变量带小写字母的不算改环境（输出 16）；花括号展开成普通的词。
        "printf 'cost $5\\n'", "printf '%s$\\n' x", "for f in *.md; do wc -l \"$f\"; done", "for ((i = 0; i < 3; i++)); do cat a; done", "echo $((1 + 2))",
        "cat {a,b}.md", "sort {a,b}", "grep x *.md", "echo ${x:-y}", "echo ${#a[@]}",
        // 写全的长选项。
        "sort --numeric-sort --key=2 a", "sort --reverse a", "uniq --count a", "diff --unified a b", "rg --files-with-matches --hidden a", "date --iso-8601", "file --mime-type a",
    ])("算只读：%s", (text) => {
        expect(readOnly(text)).toBe(true);
    });

    test.each([
        "rm a", "cp a b", "mv a b", "mkdir a", "touch a", "tee a", "python a.py", "node a.js", "awk '{print}' a", "curl a", "npm install", "./run.sh", "less a",
        "echo a > f", "cat a >> f", "cat a | tee f", "cat a; rm b", "echo $(rm a)",
        // git 整个不算只读：它读的配置（工作目录、HOME、GIT_* 与 XDG_* 指的地方）能跑程序，模型能免问写自有目录（输出 16、26）。
        "git status", "git log --oneline -5", "git diff", "git diff --no-index a b", "git show HEAD:a.md", "git -C sub log", "git --no-pager log", "git branch", "git config --get user.name",
        "git push", "git commit -m a", "git -c core.pager=x log", "git log --output=f", "git diff --ext-diff",
        "env BASH_ENV=/tmp/rc bash -c 'cat x'", "BASH_ENV=/tmp/rc bash -c 'cat x'", "env A=1 cat x", "env LD_PRELOAD=x cat a",
        "sed 's/x/touch a/ep' f", "sed 's/x/y/pe' f", "sed 's/x/y/e' f", "sed -e 's/a/b/' -e 'w out' f", "sed --expression='s/a/b/w out' f", "sed -f s f", "sed '/a/{w out' f", "sed 'y/a/b/' f", "sed f",
        "find . \"$(printf -- -delete)\"", "sort $X", "sed $S f",
        "find . -delete", "find . -fprint f", "sed -i s/a/b/ f", "sed --in-place s/a/b/ f", "sed -ni p f", "sed 's/a/b/w out' f", "sed -n 'w out' f", "sed '1e rm x' f", "sed -f s.sed f",
        "sort -o f a", "sort --output=f a", "uniq a b", "date -s now", "hostname a", "diff --output=f a b", "rg --pre x a", "env A=1", "command a",
        // tree 会写文件：-o 写结果，-R 在每个到达层数的子目录写 00Tree.html，整个不在清单里。
        "tree", "tree a", "tree -o f", "tree -R -L 1 x", "tree -RL1 -H. /x",
        // 长选项的缩写（getopt_long 认不歧义的前缀）与清单外的长选项一律不算；sort 往别处写临时文件、file 改回读过文件的时间也不算。
        "sort -S 4K --compress=sh p", "sort --compress-program=sh a", "sort --outp=/x a", "sort --rev a", "file --comp -m x", "file -p a", "file --preserve-date a",
        "date --se=now", "hostname --fil=x", "uniq --cou a", "diff --outp=x a b", "rg --pr=sh x", "find . --newer x", "sort -T /x a", "sort --temporary-directory=/x a",
        // shell 展开出以 - 开头的词：花括号，或原文就以 - 开头的通配符（匹配不匹配都以 - 开头）。
        "printf {-v,HOME,/x}", "find . -name zz -[d]elete", "sort -[o] /x a", "cat {-n,a}", "grep {-r,x} .",
        // 从模型免问能写的地方读配置再跑程序、给变量赋值、写文件的：zsh 每次读 ~/.zshenv，登录 shell 读 ~/.profile。
        "zsh -c 'cat a'", "bash -lc 'cat a'", "sh -l -c 'cat a'", "printf -v HOME %s /x", "printf -vHOME x", "printf \"$o\" HOME x", "printf \"$o\"",
        // 循环变量、算术、${X:=y} 改变量（输出 16）：全大写的循环变量、算术里的赋值与自增、下标与截取里的赋值、算术里值要再算一遍的展开。
        "for HOME in /x; do cat a; done", "select HOME in a; do cat a; done", "for FILE in *.md; do cat a; done", "for ((HOME = 0; HOME < 1; HOME++)); do cat a; done",
        // 改变量的内建命令不在清单里。
        "declare HOME=/x; cat a", "typeset -x PATH=/x; cat a", "local HOME=/x; cat a", "read HOME < a; cat a", "mapfile -t PATH < a; cat a", "readarray HOME < a", "getopts ab HOME", "let HOME=1; cat a",
        "((HOME=1)); cat a", "(( HOME=0 )); jq . a", "echo $((HOME+=5))", "echo $[HOME=1]", "((n++)); cat a", ": ${HOME:=x}; cat a", "echo ${HOME=x}",
        "echo ${a[HOME=1]}", "echo ${x:HOME=1:2}", "echo $(( $(cat f) )); cat a", "echo $(( $n + 1 ))", "coproc HOME { cat a; }", "coproc { cat a; }",
        "rg --hostname-bin=x a", "rg --hostname-bin x a", "file -C -m m", "file --compile -m m",
        "PATH=x cat a", "HOME=/x; cat a", "PATH=/x\ncat a", "X=1", "a[0]=1; cat a", "HOME+=x; cat a", "export HOME=/x", "(HOME=/x; cat a)", "/home/x/cat a", "./cat a", "eval cat a",
    ])("不算只读：%s", (text) => {
        expect(readOnly(text)).toBe(false);
    });

    test("设置里追加的按词前缀比对；不能把清单外的前缀放宽到别的子命令", () => {
        const extended = createBashDialect({extraReadOnly: ["npm ls", "make -n"]});
        expect(readOnly("npm ls --depth 0", extended)).toBe(true);
        expect(readOnly("npm install", extended)).toBe(false);
        expect(readOnly("npm ls > f", extended)).toBe(false);
        expect(readOnly("make -n all", extended)).toBe(true);
        expect(readOnly("rm a", extended)).toBe(false);
    });
});

/**
 * 参数里的通配符按磁盘展开（输出 16）：工作目录里放着以 `-` 开头的文件（模型能免问写进自有目录），展开出它们的命令不算只读；普通的
 * `grep x *.md` 照旧只读。语义照真实 shell（brush）对过：没有匹配时原样、不匹配以 `.` 开头的名字、按码位排序。
 */
describe("按磁盘展开通配符", () => {
    let root = "";
    beforeAll(async () => {
        root = await createTestTmpRoot("nb-harness-kit", "bash-glob");
        await mkdir(join(root, "sub"));
        for (const name of ["-v", "x-v", "-delete", "a.md", "b.md", ".hid.md", "sub/c.md"]) await writeFile(join(root, name), "");
    });
    afterAll(async () => {
        if (root !== "") await rm(root, {recursive: true, force: true});
    });

    const only = (text: string): SimpleCommand => {
        const commands = parsed(text).commands;
        expect(commands).toHaveLength(1);
        return commands[0]!;
    };
    const expanded = async (text: string, cwd: string | null = root): Promise<SimpleCommand | null> => (await dialect.expand!(only(text), cwd, diskReader));
    const readOnlyOnDisk = async (text: string, cwd: string | null = root): Promise<boolean> => {
        const command = await expanded(text, cwd);
        return command !== null && dialect.readOnly(command);
    };

    test("照 shell 的写法交回各个词：目录前缀留着，没有匹配时原样，. 开头的只有模式也以 . 开头时才匹配", async () => {
        expect((await expanded("grep x *.md"))?.argv).toEqual(["grep", "x", "a.md", "b.md"]);
        expect((await expanded("cat */*.md"))?.argv).toEqual(["cat", "sub/c.md"]);
        expect((await expanded("cat ./*v"))?.argv).toEqual(["cat", "./-v", "./x-v"]);
        expect((await expanded("cat .*.md"))?.argv).toEqual(["cat", ".hid.md"]);
        expect((await expanded("cat zz*"))?.argv).toEqual(["cat", "zz*"]);
        expect((await expanded("cat [!a].md"))?.argv).toEqual(["cat", "b.md"]);
        expect((await expanded("cat {a,b}*.md"))?.argv).toEqual(["cat", "a.md", "b.md"]);
        expect((await expanded(`cat ${root}/[ab].md`))?.argv).toEqual(["cat", join(root, "a.md"), join(root, "b.md")]);
    });

    test("普通的通配符照旧只读；展开出以 - 开头的名字就不算", async () => {
        for (const text of ["grep x *.md", "cat ./*", "wc -l */*.md", "cat zz*", "sort *.md"]) expect([text, await readOnlyOnDisk(text)]).toEqual([text, true]);
        for (const text of ["printf [?-]v HOME %s /etc", "cat *", "grep x *v", "find /x -[d]elete", "find /x -delet?", "sort -[o] /x a"]) expect([text, await readOnlyOnDisk(text)]).toEqual([text, false]);
    });

    test("按原文判断时 [?-]v 看不出是 -v，展开之后才看得出", async () => {
        expect(dialect.readOnly(only("printf [?-]v HOME %s /etc"))).toBe(true);
        expect(await readOnlyOnDisk("printf [?-]v HOME %s /etc")).toBe(false);
    });

    test("展不开的按算不出来：工作目录不知道时的相对路径、~ 开头、扩展通配符、带转义的方括号", async () => {
        expect(await expanded("cat *.md", null)).toBeNull();
        expect((await expanded(`cat ${root}/*.md`, null))?.argv).toEqual(["cat", join(root, "a.md"), join(root, "b.md")]);
        expect(await expanded("cat ~/*.md")).toBeNull();
        expect(await expanded("cat @(a|b).md")).toBeNull();
        expect(await expanded("cat [a\\-z]v")).toBeNull();
        expect(await expanded(`cat ${join(root, "missing")}/*`)).toEqual(expect.objectContaining({argv: ["cat", `${join(root, "missing")}/*`]}));
    });

    test("没有通配符的命令原样交回", async () => {
        const command = only("cat a.md");
        expect(await dialect.expand!(command, root, diskReader)).toBe(command);
    });

    test("读目录出错（不是不存在）按算不出来", async () => {
        const failing = {names: async () => { throw Object.assign(new Error("denied"), {code: "EACCES"}); }, kind: diskReader.kind};
        expect(await dialect.expand!(only("grep x *.md"), root, failing)).toBeNull();
    });
});
