/**
 * `bash` 方言（docs/specs/agent/permissions.md 的“命令与方言”）：把一段命令拆成规则要看的单条命令与写重定向。
 *
 * 解析交给 `unbash`，这里只把语法树压平成规则要看的样子。解析要么完整、要么 `{opaque: true}`，不交半棵树：`unbash` 是容错解析，
 * 出错时也给树，漏掉的命令规则就看不到。
 *
 * 不判只读（输出 16）：靠解析命令行判只读，三轮审查每轮都找到新的免问执行的写法（长选项缩写、通配符展开成选项、`${x@P}`），
 * 而且 `shell` 跑在 `pi-natives` 内嵌的引擎里，`sort`、`jq` 这些是它自带的实现，选项与 GNU 工具不同。只读的事交给 `read`、`grep`、`glob`。
 *
 * 不判只读之后仍要看展开与赋值（输出 13）：花括号先于命令展开，不展开时拒绝规则看不到 `git {init,-q}` 里的 `git init`；改过的变量
 * 会让后面的程序读别处的配置或启动文件（`HOME=tmp://; git diff`、`BASH_ENV=… bash -c`），放行规则看命令名放不住它们。
 */

import {forEachChild, parse} from "unbash";
import type {Command, Redirection, SyntaxNode, Word, WordPart} from "unbash";

import {expandBraces, MAX_BRACE_FIELDS} from "./bash-braces.js";

export interface CommandRedirect {
    readonly write: boolean;
    /** 目标的原文（引号已去掉）；有展开、或 shell 会把它换成别的路径（未加引号的 `~` 开头、通配符）时 `literal` 为假，这时它不是能拿去比对的地址。 */
    readonly target: string;
    readonly literal: boolean;
}

export interface SimpleCommand {
    /** 剥完包装的命令与参数：引号已去掉，花括号已展开，通配符是原文。只有重定向的（`> f`、`{ a; } > f`）是空数组。 */
    readonly argv: readonly string[];
    readonly redirects: readonly CommandRedirect[];
}

export interface ParsedCommand {
    readonly commands: readonly SimpleCommand[];
    /**
     * 这段命令里有改变量的写法（输出 13）：环境变量前缀、单独成句的赋值、循环变量、算术赋值、`${X:=y}`、`coproc`，以及
     * `export`、`read` 这类命令。按整段算，不按单条：改过的变量管到后面的每条命令。
     */
    readonly changesVariables: boolean;
}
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

const QUOTED_PARTS: ReadonlySet<string> = new Set(["SingleQuoted", "DoubleQuoted", "AnsiCQuoted"]);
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

/** shell 展开之后的一个词。`literal` 为假时它有展开、通配符或来自花括号：不能当命令名，也不能当 `bash -c` 的脚本。 */
interface Field {
    readonly value: string;
    readonly literal: boolean;
}

/**
 * 一个参数词展开成的词：只展开花括号，别的展开与通配符按原文留着（输出 11、13）。花括号与变量、命令替换写在同一个词里，或花括号
 * 里有引号、变量、通配符时认不出，交回 null（看不懂）。
 */
function fieldsOf(word: Word): readonly Field[] | null {
    const parts = word.parts ?? [];
    if (!parts.some((part) => part.type === "BraceExpansion")) return [{value: word.value, literal: !nameIsDynamic(word)}];
    let values = [""];
    for (const part of parts) {
        const options = braceWordPart(part);
        if (options === null) return null;
        values = values.flatMap((value) => options.map((option) => value + option));
        if (values.length > MAX_BRACE_FIELDS) return null;
    }
    // 空分支展开成的空词，词里没有引号时 shell 会丢掉它（`git {push,}` 就是 `git push`），留着会让拒绝规则对不上。
    const quoted = parts.some((part) => QUOTED_PARTS.has(part.type));
    return values.filter((value) => value !== "" || quoted).map((value) => ({value, literal: false}));
}

/** 带花括号的词里一个片段的几种写法（只有花括号有多种）。 */
function braceWordPart(part: WordPart): readonly string[] | null {
    switch (part.type) {
        case "BraceExpansion":
            return (part.parts ?? []).some((child) => child.type !== "Literal") ? null : expandBraces(part.text);
        case "Literal":
        case "SingleQuoted":
        case "AnsiCQuoted":
            return [part.value];
        case "DoubleQuoted":
            return part.parts.every((child) => child.type === "Literal") ? [part.parts.map((child) => (child.type === "Literal" ? child.value : "")).join("")] : null;
        case "Glob":
        case "ExtendedGlob":
            return [part.text];
        default:
            return null;
    }
}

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

/** 反复剥包装到不是包装；命令名取文件名。`env A=1 cmd` 的 `A=1` 和前缀赋值一样改了变量（输出 13），交回 `assigns`。 */
function normalize(words: readonly string[]): {readonly argv: readonly string[]; readonly assigns: boolean} | null {
    let argv = words;
    let assigns = false;
    for (;;) {
        if (argv.length === 0) return {argv, assigns};
        const named = [baseName(argv[0]!), ...argv.slice(1)];
        const peeled = peelWrapper(named);
        if (peeled === null) return null;
        if (peeled.length === named.length) return {argv: named, assigns};
        if (named[0] === "env" && named.length - peeled.length > 1) assigns = true;
        argv = peeled;
    }
}

/**
 * `bash -c '<字面量>'` 的脚本；不是这个形状交回 null，形状对但不是字面量或带别的参数算看不懂。`script` 是最后一个词展开之后的
 * 样子：`argv` 有三个词时脚本就是它。
 */
function inlineScript(argv: readonly string[], script: Field): string | typeof OPAQUE | null {
    if (!SHELLS.has(argv[0]!)) return null;
    if (argv.length === 1) return OPAQUE; // 从标准输入读脚本。
    const flag = argv[1]!;
    if (!/^-[elux]*c[elux]*$/u.test(flag)) return null;
    if (argv.length !== 3) return OPAQUE;
    return script.literal ? script.value : OPAQUE;
}

const opaqueUse = (argv: readonly string[]): boolean => RUNS_OTHERS.has(argv[0]!) || (argv[0] === "find" && argv.some((word) => FIND_RUNS.has(word)));

/**
 * 把变量的值再当代码或名字展开的参数展开（输出 12）：`${x@P}` 按提示符再展开一遍，值里的 `$(...)` 会执行；`${!x}` 间接引用，值当
 * 变量名（带下标时下标按算术求值）。值不用赋值就拿得到（`$_` 是上一条命令的最后一个参数），规则看不到里面跑了什么，整段算看不懂。
 * 其余的变换（`@Q`、`@E` 等）与带 `!` 的键名、变量名列表（`${!a[@]}`、`${!pre*}`）一并算：模型很少写，逐个辨认不划算。
 */
const reExpands = (node: SyntaxNode): boolean => node.type === "ParameterExpansion" && (node.prefix === "!" || node.operation?.type === "Transform");

/** 一段命令（含 `bash -c` 递归进去的）收集到的结果。 */
interface Collected {
    readonly commands: SimpleCommand[];
    changesVariables: boolean;
}

const ARITHMETIC_ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "<<=", ">>=", "&=", "^=", "|="]);
/** 当算术算的文字里有赋值或自增自减（`${a[HOME=1]}`、`${x:HOME=1}`）。 */
const ASSIGNS_IN_TEXT = /\+\+|--|<<=|>>=|(?<![=!<>])=(?!=)/u;
/**
 * 改变量的命令（输出 13）。`read`、`mapfile`、`readarray`、`let` 与 `printf -v`（见 `assignsByCommand`）输出 13 没有列出，同样能把
 * 任意文字写进 `HOME` 这类已导出的变量（`read HOME < tmp://x; git diff`），一并算。`hash` 与 `alias` 同类：`hash -p /bin/rm git` 让
 * 后面的 `git` 跑的是 `rm`，按命令名记下的放行规则放出的是别的程序。
 */
const ASSIGNING_COMMANDS = new Set(["export", "declare", "typeset", "local", "readonly", "unset", "set", "alias", "hash", "read", "mapfile", "readarray", "let"]);

/** 这条命令本身改变量：上面的命令，或 `printf -v`（`-v` 只能写在第一个；第一个参数有展开时看不出是不是它，一并算）。 */
const assignsByCommand = (argv: readonly string[], first: Field | undefined): boolean =>
    ASSIGNING_COMMANDS.has(argv[0] ?? "") || (argv[0] === "printf" && first !== undefined && (!first.literal || first.value.startsWith("-v")));

/**
 * 不产生 `Command` 节点的改变量写法（输出 13）：循环变量、`coproc` 的名字、算术里的赋值与自增自减、`${X=y}` 与 `${X:=y}`。算术里
 * 变量与命令替换的值会当表达式再算一遍（`$(( $(cat f) ))`），里面的赋值看不到，一并算。
 */
function assignsByNode(node: SyntaxNode): boolean {
    switch (node.type) {
        case "For":
        case "Select":
        case "Coproc":
        case "ArithmeticCommandExpansion":
            return true;
        case "ArithmeticBinary":
            return ARITHMETIC_ASSIGN.has(node.operator);
        case "ArithmeticUnary":
            return node.operator === "++" || node.operator === "--";
        case "ArithmeticWord":
            return node.value.includes("$");
        case "ParameterExpansion": {
            const operation = node.operation;
            if (operation?.type === "Default" && (operation.operator === "=" || operation.operator === ":=")) return true;
            // 下标与截取的位置当算术算。
            const arithmetic = [node.index, operation?.type === "Slice" ? operation.offset : undefined, operation?.type === "Slice" ? operation.length : undefined];
            return arithmetic.some((word) => word !== undefined && ASSIGNS_IN_TEXT.test(word.text));
        }
        default:
            return false;
    }
}

function collect(text: string, depth: number, out: Collected): boolean {
    if (depth > MAX_DEPTH) return false;
    let understood = true;
    const visit = (node: SyntaxNode): void => {
        if (!understood) return;
        if (("errors" in node && node.errors !== undefined && node.errors.length > 0) || reExpands(node)) {
            understood = false;
            return;
        }
        if (assignsByNode(node)) out.changesVariables = true;
        if (node.type === "Redirected") {
            const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
            if (redirects.length > 0) out.commands.push({argv: [], redirects});
        }
        if (node.type === "Command" && !simple(node, depth, out)) {
            understood = false;
            return;
        }
        forEachChild(node, visit);
    };
    visit(parse(text));
    return understood;
}

function simple(node: Command, depth: number, out: Collected): boolean {
    const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
    // 前缀赋值（`HOME=x git diff`）与单独成句的赋值（`HOME=x;`）：改的变量管到这条或后面的命令。
    if (node.prefix.some((item) => item.type === "Assignment")) out.changesVariables = true;
    if (node.name === undefined) {
        if (redirects.length > 0) out.commands.push({argv: [], redirects});
        return true;
    }
    if (nameIsDynamic(node.name)) return false;
    const fields: Field[] = [];
    for (const word of [node.name, ...node.args.flatMap((item) => (item.type === "Word" ? [item] : []))]) {
        const expanded = fieldsOf(word);
        if (expanded === null) return false;
        fields.push(...expanded);
    }
    const normalized = normalize(fields.map((field) => field.value));
    if (normalized === null) return false;
    const {argv} = normalized;
    if (normalized.assigns) out.changesVariables = true;
    // 剥包装只去掉开头的词，`argv` 是 `fields` 的后缀（命令名可能取过文件名）。剥完之后的命令名同样要是字面量：`timeout 5 $cmd`、
    // `timeout 5 {rm,-f} x`（输出 14 的“命令名有展开”）。
    const own = fields.slice(fields.length - argv.length);
    if (argv.length > 0 && !own[0]!.literal) return false;
    if (argv.length > 0 && opaqueUse(argv)) return false;
    if (assignsByCommand(argv, own[1])) out.changesVariables = true;
    if (argv.length > 0) {
        const script = inlineScript(argv, own.at(-1)!);
        if (script === OPAQUE) return false;
        if (typeof script === "string") {
            if (redirects.length > 0) out.commands.push({argv: [], redirects});
            return collect(script, depth + 1, out);
        }
    }
    out.commands.push({argv, redirects});
    return true;
}

export function createBashDialect(): CommandDialect {
    return {
        id: "bash",
        parse(text) {
            const out: Collected = {commands: [], changesVariables: false};
            return collect(text, 0, out) ? {commands: out.commands, changesVariables: out.changesVariables} : OPAQUE;
        },
    };
}
