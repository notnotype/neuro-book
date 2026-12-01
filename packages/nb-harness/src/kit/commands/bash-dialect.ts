/**
 * `bash` 方言（docs/specs/agent/permissions.md 的“命令与方言”）：把一段命令拆成规则要看的单条命令与写重定向。
 *
 * 解析交给 `unbash`，这里只把语法树压平成规则要看的样子。解析要么完整、要么 `{opaque: true}`，不交半棵树：`unbash` 是容错解析，
 * 出错时也给树，漏掉的命令规则就看不到。
 *
 * 不判只读（输出 16）：靠解析命令行判只读，三轮审查每轮都找到新的免问执行的写法（长选项缩写、通配符展开成选项、`${x@P}`），
 * 而且 `shell` 跑在 brush 里，`sort`、`jq` 这些是它自带的实现，选项与 GNU 工具不同。只读的事交给 `read`、`grep`、`glob`。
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
    /** 剥完包装的命令与参数，引号已去掉，按原文（花括号与通配符不展开）。只有重定向的（`> f`、`{ a; } > f`）是空数组。 */
    readonly argv: readonly string[];
    readonly redirects: readonly CommandRedirect[];
}

export type ParsedCommand = {readonly commands: readonly SimpleCommand[]};
export type OpaqueCommand = {readonly opaque: true};

/** 一种命令语言。`parse` 抛错由调用方按 `opaque` 算。 */
export interface CommandDialect {
    readonly id: string;
    parse(text: string): ParsedCommand | OpaqueCommand;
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
            // 参数里的通配符不算展开：规则按原文比对（输出 11）。命令名与重定向目标里的另算，见 `nameIsDynamic`、`targetIsPattern`。
            return !GLOB_PARTS.has(part.type);
    }
});
const hasGlob = (word: Word): boolean => (word.parts ?? []).some((part) => GLOB_PARTS.has(part.type));
/** 命令名有展开或通配符（`$cmd`、`ca*`）：跑的是什么要到运行时才知道，按原文比对时拒绝规则 `cat *` 也拦不住 `ca* x`（输出 14）。 */
const nameIsDynamic = (word: Word): boolean => wordHasExpansion(word) || hasGlob(word);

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
 * 未加引号的 `~` 开头（`> ~/f`、`> ~root/f`）。参数里的通配符不算展开（见 `wordHasExpansion`），重定向目标要算：`> att*`
 * 可能落进宿主写的子目录。unbash 对 `~/f` 不给 parts，引号也只在原文里看得出（`"~/f"`、`\~/f` 是字面的 `~`），所以看原文开头。
 */
const targetIsPattern = (word: Word): boolean => word.text.startsWith("~") || hasGlob(word);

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

/** 反复剥包装到不是包装；命令名取文件名。 */
function normalize(words: readonly string[]): readonly string[] | null {
    let argv = words;
    for (;;) {
        if (argv.length === 0) return argv;
        const named = [baseName(argv[0]!), ...argv.slice(1)];
        const peeled = peelWrapper(named);
        if (peeled === null) return null;
        if (peeled.length === named.length) return named;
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

/**
 * 把变量的值再当代码或名字展开的参数展开（输出 12）：`${x@P}` 按提示符再展开一遍，值里的 `$(...)` 会执行；`${!x}` 间接引用，值当
 * 变量名（带下标时下标按算术求值）。值不用赋值就拿得到（`$_` 是上一条命令的最后一个参数），规则看不到里面跑了什么，整段算看不懂。
 * 其余的变换（`@Q`、`@E` 等）与带 `!` 的键名、变量名列表（`${!a[@]}`、`${!pre*}`）一并算：模型很少写，逐个辨认不划算。
 */
const reExpands = (node: SyntaxNode): boolean => node.type === "ParameterExpansion" && (node.prefix === "!" || node.operation?.type === "Transform");

function collect(text: string, depth: number, commands: SimpleCommand[]): boolean {
    if (depth > MAX_DEPTH) return false;
    let understood = true;
    const visit = (node: SyntaxNode): void => {
        if (!understood) return;
        if (("errors" in node && node.errors !== undefined && node.errors.length > 0) || reExpands(node)) {
            understood = false;
            return;
        }
        if (node.type === "Redirected") {
            const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
            if (redirects.length > 0) commands.push({argv: [], redirects});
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
    if (node.name === undefined) {
        if (redirects.length > 0) commands.push({argv: [], redirects});
        return true;
    }
    if (nameIsDynamic(node.name)) return false;
    const words = [node.name, ...node.args.flatMap((item) => (item.type === "Word" ? [item] : []))];
    const argv = normalize(words.map((word) => word.value));
    if (argv === null) return false;
    // 剥完之后的命令名同样要是字面量：`timeout 5 $cmd`。剥包装只去掉开头的词，剩下的是 `words` 的后缀（命令名可能取过文件名）。
    if (argv.length > 0 && nameIsDynamic(words[words.length - argv.length]!)) return false;
    if (argv.length > 0 && opaqueUse(argv)) return false;
    if (argv.length > 0) {
        const script = inlineScript(node, argv);
        if (script === OPAQUE) return false;
        if (typeof script === "string") {
            if (redirects.length > 0) commands.push({argv: [], redirects});
            return collect(script, depth + 1, commands);
        }
    }
    commands.push({argv, redirects});
    return true;
}

export function createBashDialect(): CommandDialect {
    return {
        id: "bash",
        parse(text) {
            const commands: SimpleCommand[] = [];
            return collect(text, 0, commands) ? {commands} : OPAQUE;
        },
    };
}
