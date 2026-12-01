/**
 * `bash` 方言（docs/specs/agent/permissions.md 的“命令与方言”）：把一段命令拆成单条命令，判断每条是不是只读。
 *
 * 解析交给 `unbash`，这里只把语法树压平成规则要看的样子。两条约定是整个判定的基础：
 * - 解析要么完整、要么 `{opaque: true}`，不交半棵树：`unbash` 是容错解析，出错时也给树，漏掉的命令规则就看不到；
 * - 只读是白名单，到子命令与选项，清单外一律不算。这不是安全边界，只覆盖模型通常的写法。
 */

import {forEachChild, parse} from "unbash";
import type {Command, Redirection, SyntaxNode, Word} from "unbash";

export interface CommandRedirect {
    readonly write: boolean;
    /** 目标的原文（引号已去掉）；有展开、或 shell 会把它换成别的路径（未加引号的 `~` 开头、通配符）时 `literal` 为假，这时它不是能拿去比对的地址。 */
    readonly target: string;
    readonly literal: boolean;
}

export interface SimpleCommand {
    /** 剥完包装的命令与参数，引号已去掉。只有重定向的（`> f`、`{ a; } > f`）是空数组。 */
    readonly argv: readonly string[];
    readonly redirects: readonly CommandRedirect[];
    /** 环境变量前缀的名字：`PATH=x cat a` 这样的前缀能改命令的行为，只读判断要看。 */
    readonly assignments: readonly string[];
    readonly hasExpansion: boolean;
}

export type ParsedCommand = {readonly commands: readonly SimpleCommand[]};
export type OpaqueCommand = {readonly opaque: true};

/** 一种命令语言。`parse` 抛错由调用方按 `opaque` 算。 */
export interface CommandDialect {
    readonly id: string;
    parse(text: string): ParsedCommand | OpaqueCommand;
    readOnly(command: SimpleCommand): boolean;
}

const OPAQUE: OpaqueCommand = {opaque: true};
/** `bash -c` 里套 `bash -c` 的层数上限：再深的不是模型通常的写法。 */
const MAX_DEPTH = 8;
/** 不写文件的“重定向目标”。 */
const DISCARD_TARGETS = new Set(["/dev/null", "/dev/stdout", "/dev/stderr"]);
/** 文件名就是命令的目录：`/bin/rm` 算 `rm`，`/home/x/cat` 不算 `cat`，那是别的程序。 */
const SYSTEM_BIN = /^\/(?:usr\/(?:local\/)?)?s?bin\/([^/]+)$/u;
/** 把别的命令当参数执行、这里跟不进去的。 */
const RUNS_OTHERS = new Set(["eval", "xargs", "source", ".", "parallel"]);
const FIND_RUNS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const SHELLS = new Set(["bash", "sh", "dash", "zsh"]);

/** 包装命令：选项认得的留下剥掉，认不出的算看不懂。`takesValue` 是带一个值的选项，`positionals` 是命令前面的位置参数个数。 */
const WRAPPERS: Readonly<Record<string, {readonly flags?: RegExp; readonly takesValue?: RegExp; readonly positionals?: number}>> = {
    time: {flags: /^-[pv]$/u},
    nohup: {},
    command: {flags: /^-p$/u},
    builtin: {},
    exec: {},
    nice: {flags: /^(?:-\d+|--adjustment=-?\d+)$/u, takesValue: /^-n$/u},
    timeout: {flags: /^(?:--foreground|--preserve-status|-v|--verbose|--signal=\S+|--kill-after=\S+)$/u, takesValue: /^-[ks]$/u, positionals: 1},
    stdbuf: {flags: /^(?:-[ioe]\S+|--(?:input|output|error)=\S+)$/u, takesValue: /^-[ioe]$/u},
};

const GLOB_PARTS: ReadonlySet<string> = new Set(["Glob", "ExtendedGlob"]);
const wordHasExpansion = (word: Word): boolean => (word.parts ?? []).some(function expands(part): boolean {
    switch (part.type) {
        case "Literal":
        case "SingleQuoted":
        case "AnsiCQuoted":
        case "LocaleString":
            return false;
        case "DoubleQuoted":
            return part.parts.some(expands);
        default:
            // 通配符不算展开：它只影响匹配哪些文件，命令名是通配符的不在白名单里。
            return !GLOB_PARTS.has(part.type);
    }
});

const redirectOf = (redirect: Redirection): CommandRedirect | null => {
    if (redirect.type !== "Redirect" || !redirect.operator.includes(">")) return null;
    const target = redirect.target;
    if (target === undefined) return {write: true, target: "", literal: false};
    // 文件描述符之间的复制（`2>&1`、`>&2`）不写文件。
    if (redirect.operator.endsWith("&") && /^(?:\d+|-)$/u.test(target.value)) return null;
    if (DISCARD_TARGETS.has(target.value)) return null;
    return {write: true, target: target.value, literal: !wordHasExpansion(target) && !targetIsPattern(target)};
};

/**
 * 写重定向的目标会被 shell 换成别的路径（docs/specs/agent/permissions.md 输出 8）：带未加引号的通配符（`> a*`、`> [a]b`），或以
 * 未加引号的 `~` 开头（`> ~/f`、`> ~root/f`）。命令名里的通配符不算展开（见 `wordHasExpansion`），重定向目标要算：`> att*`
 * 可能落进宿主写的子目录。unbash 对 `~/f` 不给 parts，引号也只在原文里看得出（`"~/f"`、`\~/f` 是字面的 `~`），所以看原文开头。
 */
const targetIsPattern = (word: Word): boolean => word.text.startsWith("~") || (word.parts ?? []).some((part) => GLOB_PARTS.has(part.type));

const baseName = (word: string): string => SYSTEM_BIN.exec(word)?.[1] ?? word;

/** 剥一层包装，交回里面的命令；不是包装时交回原样；认不出时 null。 */
function peelWrapper(argv: readonly string[]): readonly string[] | null {
    const name = argv[0]!;
    if (name === "command" && (argv[1] === "-v" || argv[1] === "-V")) return argv;
    if (name === "env") return peelEnv(argv);
    const wrapper = WRAPPERS[name];
    if (wrapper === undefined) return argv;
    let at = 1;
    while (at < argv.length) {
        const word = argv[at]!;
        if (word === "--") {
            at += 1;
            break;
        }
        if (!word.startsWith("-")) break;
        if (wrapper.takesValue?.test(word) === true) at += 2;
        else if (wrapper.flags?.test(word) === true) at += 1;
        else return null;
    }
    at += wrapper.positionals ?? 0;
    return at >= argv.length ? (name === "exec" ? [] : argv) : argv.slice(at);
}

/** `env A=1 B=2 cmd`：`env` 本身不带命令时是读环境，留着；带选项的（`-S` 能拼出命令）算看不懂。 */
function peelEnv(argv: readonly string[]): readonly string[] | null {
    let at = 1;
    while (at < argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/u.test(argv[at]!)) at += 1;
    if (at >= argv.length) return argv;
    return argv[at]!.startsWith("-") ? null : argv.slice(at);
}

/** 反复剥包装到不是包装；命令名取文件名。`env` 写的变量一并交回：它和前缀赋值一样能改变后面命令的行为（`BASH_ENV`）。 */
function normalize(words: readonly string[]): {readonly argv: readonly string[]; readonly assignments: readonly string[]} | null {
    let argv = words;
    const assignments: string[] = [];
    for (;;) {
        if (argv.length === 0) return {argv, assignments};
        const named = [baseName(argv[0]!), ...argv.slice(1)];
        const peeled = peelWrapper(named);
        if (peeled === null) return null;
        if (peeled.length === named.length) return {argv: named, assignments};
        if (named[0] === "env") assignments.push(...named.slice(1, named.length - peeled.length).map((word) => word.slice(0, word.indexOf("="))));
        argv = peeled;
    }
}

/** `bash -c '<字面量>'` 的脚本；不是这个形状交回 null，形状对但不是字面量或带别的参数算看不懂。 */
function inlineScript(command: Command, argv: readonly string[]): string | typeof OPAQUE | null {
    if (!SHELLS.has(argv[0]!)) return null;
    if (argv.length === 1) return OPAQUE; // 从标准输入读脚本。
    const flag = argv[1]!;
    if (!/^-[elux]*c[elux]*$/u.test(flag)) return null;
    if (argv.length !== 3) return OPAQUE;
    const script = command.args[command.args.length - 1];
    return script?.type === "Word" && !wordHasExpansion(script) ? argv[2]! : OPAQUE;
}

const opaqueUse = (argv: readonly string[]): boolean => RUNS_OTHERS.has(argv[0]!) || (argv[0] === "find" && argv.some((word) => FIND_RUNS.has(word)));

function collect(text: string, depth: number, commands: SimpleCommand[]): boolean {
    if (depth > MAX_DEPTH) return false;
    let understood = true;
    const visit = (node: SyntaxNode): void => {
        if (!understood) return;
        if ("errors" in node && node.errors !== undefined && node.errors.length > 0) {
            understood = false;
            return;
        }
        if (node.type === "Redirected") {
            const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
            if (redirects.length > 0) commands.push({argv: [], redirects, assignments: [], hasExpansion: false});
        }
        if (node.type === "Command" && !simple(node, depth, commands)) {
            understood = false;
            return;
        }
        forEachChild(node, visit);
    };
    visit(parse(text));
    return understood;
}

function simple(node: Command, depth: number, commands: SimpleCommand[]): boolean {
    const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
    const prefix = node.prefix.flatMap((item) => (item.type === "Assignment" && item.name !== undefined ? [item.name] : []));
    if (node.name === undefined) {
        // 单独成句的赋值（`HOME=x;`）同前缀赋值：改的变量管到后面的命令（`HOME`、`PATH` 本来就导出），只读判断要看（输出 16）。
        if (redirects.length > 0 || prefix.length > 0) commands.push({argv: [], redirects, assignments: prefix, hasExpansion: false});
        return true;
    }
    // 命令名里有展开：跑的是什么要到运行时才知道。
    if (wordHasExpansion(node.name)) return false;
    const words = [node.name, ...node.args.flatMap((item) => (item.type === "Word" ? [item] : []))];
    const normalized = normalize(words.map((word) => word.value));
    if (normalized === null) return false;
    const {argv} = normalized;
    const assignments = [...prefix, ...normalized.assignments];
    // 剥完之后的命令名同样要是字面量：`timeout 5 $cmd`。
    if (argv.length > 0 && words.some((word) => word.value === argv[0] && wordHasExpansion(word))) return false;
    if (argv.length > 0 && opaqueUse(argv)) return false;
    if (argv.length > 0) {
        const script = inlineScript(node, argv);
        if (script === OPAQUE) return false;
        if (typeof script === "string") {
            if (redirects.length > 0) commands.push({argv: [], redirects, assignments, hasExpansion: false});
            // 会先读启动文件的 shell 本身也是一条命令：`zsh` 每次都读 `~/.zshenv`，登录 shell（`-l`）读 `~/.profile` 一类，启动文件就是
            // 脚本。它不在只读清单里，这次调用就不算只读（输出 16）；规则照常看得到里面的命令。
            if (argv[0] === "zsh" || argv[1]!.includes("l")) commands.push({argv: argv.slice(0, 2), redirects: [], assignments, hasExpansion: false});
            const inner = commands.length;
            if (!collect(script, depth + 1, commands)) return false;
            // 外层 shell 的变量管到脚本里的每条命令；`BASH_ENV` 这类在脚本开始之前就起作用了。
            for (let at = inner; at < commands.length; at += 1) commands[at] = {...commands[at]!, assignments: [...assignments, ...commands[at]!.assignments]};
            return true;
        }
    }
    commands.push({argv, redirects, assignments, hasExpansion: words.some(wordHasExpansion)});
    return true;
}

/** 选项是否命中：`--output` 也认 `--output=x`；短选项认连写（`-Dv`）。 */
const hasOption = (args: readonly string[], options: readonly string[]): boolean => args.some((arg) => options.some((option) => {
    if (arg === option || (option.startsWith("--") && arg.startsWith(`${option}=`))) return true;
    return /^-[A-Za-z]$/u.test(option) && /^-[A-Za-z]+/u.test(arg) && !arg.startsWith("--") && arg.includes(option[1]!);
}));
const positionalsOf = (args: readonly string[]): readonly string[] => args.filter((arg) => !arg.startsWith("-"));

type ReadOnlyCheck = (args: readonly string[]) => boolean;
const anyArgs: ReadOnlyCheck = () => true;
/**
 * `printf -v 名字` 给变量赋值，同单独成句的赋值（`HOME`、`PATH` 是导出的）。`-v` 只能写在第一个；第一个参数有展开时看不出是不是它。
 * 后面的参数有展开照样只读，所以它自己看展开（见 `SEES_EXPANSIONS`）。
 */
const printfReadOnly: ReadOnlyCheck = (args) => !(args[0] ?? "").startsWith("-v") && !/[$`]/u.test(args[0] ?? "");
/** 自己判断了展开的检查：参数有展开也照它的结论。其余要看选项的命令参数有展开就不算只读。 */
const SEES_EXPANSIONS: ReadonlySet<ReadOnlyCheck> = new Set([anyArgs, printfReadOnly]);
const unless = (...options: string[]): ReadOnlyCheck => (args) => !hasOption(args, options);

const SED_ADDRESS = /^(?:\d+|\$|\/(?:[^/\\]|\\.)*\/[IM]*)(?:\s*,\s*(?:\d+|\$|\+\d+|\/(?:[^/\\]|\\.)*\/[IM]*))?\s*!?\s*/u;
const SED_END = /^\s*(?:[;\n]|$)/u;

/**
 * `sed` 脚本能写文件（`w`）、跑命令（`e`），替换的标志里也能带，还能连着写（`ep`）。这里是白名单：只认 `p`、`d`、`q`、`n`、`=` 与标志
 * 只有 `gpiIm` 和数字的替换，别的（大括号、`y`、`r`）都不算只读。
 */
function sedScriptReadOnly(script: string): boolean {
    let rest = script;
    for (;;) {
        rest = rest.replace(/^[\s;]+/u, "");
        if (rest === "") return true;
        rest = rest.slice(SED_ADDRESS.exec(rest)?.[0].length ?? 0);
        if (rest[0] === "s") {
            const delimiter = rest[1];
            if (delimiter === undefined || delimiter === "\\" || /\s/u.test(delimiter)) return false;
            let at = 2;
            for (let parts = 0; parts < 2; parts += 1) {
                while (at < rest.length && rest[at] !== delimiter) at += rest[at] === "\\" ? 2 : 1;
                if (at >= rest.length) return false;
                at += 1;
            }
            rest = rest.slice(at).replace(/^[gpiIm\d]*/u, "");
        } else if (/^(?:p|d|n|=)/u.test(rest)) {
            rest = rest.slice(1);
        } else if (/^q\d*/u.test(rest)) {
            rest = rest.replace(/^q\d*/u, "");
        } else {
            return false;
        }
        if (!SED_END.test(rest)) return false;
    }
}

function sedReadOnly(args: readonly string[]): boolean {
    let script: string | null = null;
    const positionals: string[] = [];
    for (let at = 0; at < args.length; at += 1) {
        const arg = args[at]!;
        if (arg === "-e" || arg === "--expression") {
            const value = args[(at += 1)];
            if (value === undefined || !sedScriptReadOnly(value)) return false;
            script = value;
        } else if (arg.startsWith("--expression=")) {
            if (!sedScriptReadOnly(arg.slice("--expression=".length))) return false;
            script = arg;
        } else if (arg.startsWith("-") && arg !== "-") {
            if (!/^(?:-[nErsuz]+|--(?:quiet|silent|regexp-extended|separate|unbuffered|null-data))$/u.test(arg)) return false;
        } else {
            positionals.push(arg);
        }
    }
    // 没有 `-e` 时第一个位置参数是脚本，其余是文件。
    return script !== null || (positionals[0] !== undefined && sedScriptReadOnly(positionals[0]));
}

/**
 * 只读命令的白名单。选项能写文件或跑程序的写在 `unless` 里；能靠位置参数写文件的只认写法。
 *
 * 清单里的命令不能从模型免问就能写的地方（自有目录，docs/specs/agent/permissions.md 输出 26）读配置再按配置跑程序：模型能先免问
 * 写下配置、再跑“只读”命令，两步合起来就是免问执行。`git` 因此整个不在清单里：它从工作目录、`HOME`、`GIT_*` 与 `XDG_*` 指的地方
 * 读配置，配置能跑程序（`core.fsmonitor`、`diff.external`、`textconv`、`core.pager`），子命令与选项拦不全。往清单里加命令前按这条看。
 */
const READ_ONLY: Readonly<Record<string, ReadOnlyCheck>> = {
    cat: anyArgs, head: anyArgs, tail: anyArgs, wc: anyArgs, ls: anyArgs, stat: anyArgs, du: anyArgs, df: anyArgs, pwd: anyArgs,
    echo: anyArgs, printf: printfReadOnly, true: anyArgs, false: anyArgs, ":": anyArgs, test: anyArgs, "[": anyArgs, cd: anyArgs,
    which: anyArgs, whereis: anyArgs, type: anyArgs, basename: anyArgs, dirname: anyArgs, realpath: anyArgs, readlink: anyArgs,
    whoami: anyArgs, id: anyArgs, uname: anyArgs, printenv: anyArgs, cut: anyArgs, tr: anyArgs, grep: anyArgs, egrep: anyArgs, fgrep: anyArgs,
    cmp: anyArgs, comm: anyArgs, nl: anyArgs, tac: anyArgs, rev: anyArgs, seq: anyArgs, fold: anyArgs, column: anyArgs, od: anyArgs, hexdump: anyArgs,
    md5sum: anyArgs, sha1sum: anyArgs, sha256sum: anyArgs, strings: anyArgs, jq: anyArgs,
    // `file -C` 把 `-m` 给的魔数文件编译成 `.mgc`，写在工作目录里。
    file: unless("-C", "--compile"),
    env: (args) => args.length === 0,
    command: (args) => args[0] === "-v" || args[0] === "-V",
    date: unless("-s", "--set"),
    hostname: (args) => positionalsOf(args).length === 0 && !hasOption(args, ["-F", "--file", "-b", "--boot"]),
    sort: unless("-o", "--output", "--compress-program"),
    uniq: (args) => positionalsOf(args).length <= 1,
    diff: unless("--output"),
    tree: unless("-o"),
    // `--pre` 把每个文件交给一个程序；`--hostname-bin` 跑一个程序取主机名。
    rg: unless("--pre", "--hostname-bin"),
    find: unless("-delete", "-fprint", "-fprint0", "-fprintf", "-fls"),
    sed: sedReadOnly,
};

export interface BashDialectOptions {
    /** 设置里追加的只读命令，按词前缀比对（`npm ls`）。只能加，不能把清单里的删掉。 */
    readonly extraReadOnly?: readonly string[];
}

/** 环境变量前缀里不改变命令行为的：`LANG=C grep` 很常见。 */
const HARMLESS_ASSIGNMENTS = /^(?:LANG|LANGUAGE|LC_[A-Z]+|TZ|NO_COLOR|TERM|COLUMNS|LINES)$/u;

export function createBashDialect(options: BashDialectOptions = {}): CommandDialect {
    const extras = (options.extraReadOnly ?? []).map((prefix) => prefix.trim().split(/\s+/u));
    return {
        id: "bash",
        parse(text) {
            const commands: SimpleCommand[] = [];
            return collect(text, 0, commands) ? {commands} : OPAQUE;
        },
        readOnly(command) {
            if (command.redirects.some((redirect) => redirect.write)) return false;
            if (command.assignments.some((name) => !HARMLESS_ASSIGNMENTS.test(name))) return false;
            const [name, ...args] = command.argv;
            if (name === undefined) return true;
            if (extras.some((prefix) => prefix.every((word, index) => command.argv[index] === word))) return true;
            if (!Object.hasOwn(READ_ONLY, name)) return false;
            const check = READ_ONLY[name]!;
            // 展开之后才知道的参数可能就是那个选项（`find . "$(printf -- -delete)"`）：要看选项才算只读的命令，看不见就不算。
            return check(args) && (SEES_EXPANSIONS.has(check) || !command.hasExpansion);
        },
    };
}
