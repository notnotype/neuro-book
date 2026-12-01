/**
 * `bash` 方言（docs/specs/agent/permissions.md 的“命令与方言”）：把一段命令拆成单条命令，判断每条是不是只读。
 *
 * 解析交给 `unbash`，这里只把语法树压平成规则要看的样子。两条约定是整个判定的基础：
 * - 解析要么完整、要么 `{opaque: true}`，不交半棵树：`unbash` 是容错解析，出错时也给树，漏掉的命令规则就看不到；
 * - 只读是白名单，到子命令与选项，清单外一律不算。这不是安全边界，只覆盖模型通常的写法。
 */

import {forEachChild, parse} from "unbash";
import type {ArithmeticExpression, Command, Redirection, SyntaxNode, Word, WordPart} from "unbash";

import {expandBraces, expandOnDisk, globTokenOf} from "./bash-expansion.js";
import type {DirectoryReader} from "./bash-expansion.js";
import type {GlobPattern, GlobToken} from "./bash-expansion.js";

export interface CommandRedirect {
    readonly write: boolean;
    /** 目标的原文（引号已去掉）；有展开、或 shell 会把它换成别的路径（未加引号的 `~` 开头、通配符）时 `literal` 为假，这时它不是能拿去比对的地址。 */
    readonly target: string;
    readonly literal: boolean;
}

/**
 * `argv` 里一个词是怎么来的。shell 展开出来的词（花括号、通配符）可能就是被拦的选项，只读判断要看（输出 16）：
 * - `literal`：写什么就是什么（引号已去掉）；
 * - `dynamic`：有变量、命令替换这类运行时才知道的部分；
 * - `brace`：花括号展开出来的，解析时已经展开；
 * - `glob`：带未加引号的通配符，要按磁盘展开（`CommandDialect.expand`），`argv` 里先放原文；`pattern` 为 null 是认不出的写法；
 * - `matched`：通配符按磁盘展开出来的（没有匹配时是原文）。
 */
export type WordSource =
    | {readonly kind: "literal" | "dynamic" | "brace" | "matched"}
    | {readonly kind: "glob"; readonly pattern: GlobPattern | null};

export interface SimpleCommand {
    /** 剥完包装的命令与参数：引号已去掉，花括号已展开，通配符是原文（见 `sources`）。只有重定向的（`> f`、`{ a; } > f`）是空数组。 */
    readonly argv: readonly string[];
    /** 与 `argv` 一一对应。 */
    readonly sources: readonly WordSource[];
    readonly redirects: readonly CommandRedirect[];
    /**
     * 改了的变量名：环境变量前缀（`PATH=x cat a`）、单独成句的赋值、循环变量、算术与 `${X:=y}` 里的赋值。改过的变量管到后面的
     * 命令，只读判断要看；看不出名字的记成 `UNKNOWN_VARIABLE`。
     */
    readonly assignments: readonly string[];
    readonly hasExpansion: boolean;
}

export type ParsedCommand = {readonly commands: readonly SimpleCommand[]};
export type OpaqueCommand = {readonly opaque: true};

/** 一种命令语言。`parse` 抛错由调用方按 `opaque` 算。 */
export interface CommandDialect {
    readonly id: string;
    parse(text: string): ParsedCommand | OpaqueCommand;
    /** 按已知的展开判断；还要按磁盘展开的词（`glob`）只按原文看，`expand` 之后再判才是定论。 */
    readOnly(command: SimpleCommand): boolean;
    /**
     * 判定时要到磁盘上才知道的展开（bash 的通配符，输出 16）：相对路径按 `cwd` 展开，经 `reader` 读目录，交回展开之后的命令；没有要
     * 展开的原样交回。展不开、读目录出错、要相对路径而 `cwd` 为 null（工作目录算不出来）时交回 null，调用方按“算不出来”处理。
     */
    expand?(command: SimpleCommand, cwd: string | null, reader: DirectoryReader): Promise<SimpleCommand | null>;
}

const OPAQUE: OpaqueCommand = {opaque: true};
/** `bash -c` 里套 `bash -c` 的层数上限：再深的不是模型通常的写法。 */
const MAX_DEPTH = 8;
/** 不写文件的“重定向目标”。 */
const DISCARD_TARGETS = new Set(["/dev/null", "/dev/stdout", "/dev/stderr"]);
/** 文件名就是命令的目录：`/bin/rm` 算 `rm`，`/home/x/cat` 不算 `cat`，那是别的程序。 */
const SYSTEM_BIN = /^\/(?:usr\/(?:local\/)?)?s?bin\/([^/]+)$/u;
/** 把别的命令或代码当参数执行、这里跟不进去的：`trap`、`alias` 的参数是之后会跑的代码，`enable -f` 装载共享库。 */
const RUNS_OTHERS = new Set(["eval", "xargs", "source", ".", "parallel", "trap", "alias", "enable"]);
const FIND_RUNS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const FIND_WRITES = new Set(["-delete", "-fprint", "-fprint0", "-fprintf", "-fls"]);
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

/** shell 展开之后的一个词。 */
interface Field {
    readonly value: string;
    readonly source: WordSource;
}
const LITERAL: WordSource = {kind: "literal"};
const DYNAMIC: WordSource = {kind: "dynamic"};
/** 一个词最多展开成多少个：超过的不是模型通常的写法。 */
const MAX_FIELDS = 1_000;

/**
 * 一个参数词展开成的词：花括号按写法展开，通配符留给磁盘（`glob`）。有变量、命令替换的整个是 `dynamic`；它和花括号写在一起、或花括号
 * 认不出时交回 null（看不懂）。
 */
function fieldsOf(word: Word): readonly Field[] | null {
    const parts = word.parts ?? [];
    if (parts.length === 0) return [{value: word.value, source: LITERAL}];
    const braced = parts.some((part) => part.type === "BraceExpansion");
    if (parts.some((part) => part.type !== "BraceExpansion" && wordHasExpansion({...word, parts: [part]}))) return braced ? null : [{value: word.value, source: DYNAMIC}];
    // 每个片段的几种可能（只有花括号有多种），逐个做笛卡儿积；每种结果是一串模式片段与它的原文。
    let results: {tokens: GlobToken[]; text: string; unknown: boolean}[] = [{tokens: [], text: "", unknown: false}];
    for (const part of parts) {
        const options = partOptions(part);
        if (options === null) return null;
        if (options.length === 1) {
            // 只有一种可能时原地接上：嵌套的 `bash -c` 一个词能有上万段，逐段复制是平方级的。各个结果互不共用数组（下面分叉时复制）。
            const option = options[0]!;
            for (const result of results) {
                if (option.token !== null) result.tokens.push(option.token);
                result.text += option.text;
                result.unknown ||= option.unknown;
            }
            continue;
        }
        const next: typeof results = [];
        for (const result of results) for (const option of options) next.push({tokens: option.token === null ? [...result.tokens] : [...result.tokens, option.token], text: result.text + option.text, unknown: result.unknown || option.unknown});
        if (next.length > MAX_FIELDS) return null;
        results = next;
    }
    return results.map((result): Field => {
        if (result.unknown) return {value: result.text, source: {kind: "glob", pattern: null}};
        if (result.tokens.some((token) => !("text" in token))) return {value: result.text, source: {kind: "glob", pattern: {source: result.text, tokens: result.tokens}}};
        return {value: result.text, source: braced ? {kind: "brace"} : LITERAL};
    });
}

/** 一个片段的几种可能。`unknown` 是认不出的通配符写法（扩展通配符、带转义的方括号）：仍是通配符，只是展不开。 */
function partOptions(part: WordPart): readonly {readonly token: GlobToken | null; readonly text: string; readonly unknown: boolean}[] | null {
    if (part.type === "BraceExpansion") {
        // 花括号里有引号、展开或通配符的认不出（`expandBraces` 只认不带这些的正文）。
        if ((part.parts ?? []).some((child) => child.type !== "Literal")) return null;
        return expandBraces(part.text)?.map((text) => ({token: {text}, text, unknown: false})) ?? null;
    }
    if (part.type === "ExtendedGlob") return [{token: null, text: part.text, unknown: true}];
    const token = globTokenOf(part);
    const text = part.type === "Glob" ? part.value : token !== null && "text" in token ? token.text : "";
    if (token === null) return part.type === "Glob" ? [{token: null, text, unknown: true}] : null;
    return [{token, text, unknown: false}];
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

/** 看不出改的是哪个变量时记的名字：不在无害名单里，所在的调用就不算只读。 */
const UNKNOWN_VARIABLE = "?";
const ARITHMETIC_ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "<<=", ">>=", "&=", "^=", "|="]);
/** 当算术算的文字里有赋值或自增自减（`${a[HOME=1]}`、`${x:HOME=1}`）。 */
const ASSIGNS_IN_TEXT = /\+\+|--|<<=|>>=|(?<![=!<>])=(?!=)/u;

/**
 * 循环变量的名字带小写字母时不记（输出 16）：`for f in *.md` 很常见，而会被下游读的变量（`HOME`、`PATH`、`XDG_*`、`GIT_*`、
 * `BASH_ENV`）都是大写的。全大写的循环变量照其它赋值算。
 */
const localLoopVariable = (name: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/u.test(name) && /[a-z]/u.test(name);

/** 算术里被赋值的名字：`HOME`、`a[1]` 取 `a`；带展开的（`$n`）看不出。 */
function arithmeticTarget(node: ArithmeticExpression): string {
    if (node.type !== "ArithmeticWord" || (node.parts ?? []).length > 0) return UNKNOWN_VARIABLE;
    return /^[A-Za-z_][A-Za-z0-9_]*/u.exec(node.value)?.[0] ?? UNKNOWN_VARIABLE;
}

function collect(text: string, depth: number, commands: SimpleCommand[]): boolean {
    if (depth > MAX_DEPTH) return false;
    let understood = true;
    /** 改变量的写法不产生 `Command` 节点，记成一条只有赋值的空命令，与 `HOME=x;` 同样判断。 */
    const assigned = (name: string, loop: boolean): void => {
        if (loop && localLoopVariable(name)) return;
        commands.push({argv: [], sources: [], redirects: [], assignments: [name], hasExpansion: false});
    };
    /** `loop` 为真时在 `for ((…))` 的三段里：那里赋值的是循环变量。 */
    const visit = (node: SyntaxNode, loop = false): void => {
        if (!understood) return;
        if ("errors" in node && node.errors !== undefined && node.errors.length > 0) {
            understood = false;
            return;
        }
        switch (node.type) {
            case "Redirected": {
                const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
                if (redirects.length > 0) commands.push({argv: [], sources: [], redirects, assignments: [], hasExpansion: false});
                break;
            }
            case "Command":
                if (!simple(node, depth, commands)) {
                    understood = false;
                    return;
                }
                break;
            // 函数定义能换掉同名命令（`cat() { …; }`），之后的 `cat` 跑的是什么要看定义的先后，这里不跟（输出 16）。
            case "Function":
                understood = false;
                return;
            case "For":
            case "Select":
                assigned(node.name.value, true);
                break;
            // `coproc NAME` 把文件描述符写进数组变量 `NAME`（没写名字是 `COPROC`）。
            case "Coproc":
                assigned(node.name?.value ?? "COPROC", false);
                break;
            case "ArithmeticFor":
                forEachChild(node, (child) => visit(child, child !== node.body));
                return;
            case "ArithmeticBinary":
                if (ARITHMETIC_ASSIGN.has(node.operator)) assigned(arithmeticTarget(node.left), loop);
                break;
            case "ArithmeticUnary":
                if (node.operator === "++" || node.operator === "--") assigned(arithmeticTarget(node.operand), loop);
                break;
            // 算术里的变量与命令替换的值会当表达式再算一遍，里面的赋值看不到。
            case "ArithmeticCommandExpansion":
                assigned(UNKNOWN_VARIABLE, false);
                break;
            case "ArithmeticWord":
                if (node.value.includes("$")) assigned(UNKNOWN_VARIABLE, false);
                break;
            case "ParameterExpansion": {
                const operation = node.operation;
                if (operation?.type === "Default" && (operation.operator === "=" || operation.operator === ":=")) assigned(node.parameter, false);
                // 下标与截取的位置当算术算。
                const arithmetic = [node.index, operation?.type === "Slice" ? operation.offset : undefined, operation?.type === "Slice" ? operation.length : undefined];
                if (arithmetic.some((word) => word !== undefined && ASSIGNS_IN_TEXT.test(word.text))) assigned(UNKNOWN_VARIABLE, false);
                break;
            }
            default:
                break;
        }
        forEachChild(node, (child) => visit(child, loop));
    };
    visit(parse(text));
    return understood;
}

function simple(node: Command, depth: number, commands: SimpleCommand[]): boolean {
    const redirects = node.redirects.flatMap((redirect) => redirectOf(redirect) ?? []);
    const prefix = node.prefix.flatMap((item) => (item.type === "Assignment" && item.name !== undefined ? [item.name] : []));
    if (node.name === undefined) {
        // 单独成句的赋值（`HOME=x;`）同前缀赋值：改的变量管到后面的命令（`HOME`、`PATH` 本来就导出），只读判断要看（输出 16）。
        if (redirects.length > 0 || prefix.length > 0) commands.push({argv: [], sources: [], redirects, assignments: prefix, hasExpansion: false});
        return true;
    }
    // 命令名里有展开（含花括号）：跑的是什么要到运行时才知道。
    if (wordHasExpansion(node.name)) return false;
    const fields: Field[] = [];
    for (const word of [node.name, ...node.args.flatMap((item) => (item.type === "Word" ? [item] : []))]) {
        const expanded = fieldsOf(word);
        if (expanded === null) return false;
        fields.push(...expanded);
    }
    const normalized = normalize(fields.map((field) => field.value));
    if (normalized === null) return false;
    const {argv} = normalized;
    // 包装只从前面剥，`argv` 是展开后的词的后缀。
    const peeled = fields.slice(0, fields.length - argv.length);
    const sources = fields.slice(fields.length - argv.length).map((field) => field.source);
    // 包装的参数里有通配符：剥到哪里要看磁盘。
    if (peeled.some((field) => field.source.kind === "glob")) return false;
    const assignments = [...prefix, ...normalized.assignments];
    // 剥完之后的命令名同样要是字面量：`timeout 5 $cmd`。名字是通配符的不在只读清单里，照常判。
    if (argv.length > 0 && (sources[0]!.kind === "dynamic" || sources[0]!.kind === "brace")) return false;
    if (argv.length > 0 && opaqueUse(argv)) return false;
    if (argv.length > 0) {
        const script = inlineScript(node, argv);
        if (script === OPAQUE) return false;
        if (typeof script === "string") {
            if (redirects.length > 0) commands.push({argv: [], sources: [], redirects, assignments, hasExpansion: false});
            // 会先读启动文件的 shell 本身也是一条命令：`zsh` 每次都读 `~/.zshenv`，登录 shell（`-l`）读 `~/.profile` 一类，启动文件就是
            // 脚本。它不在只读清单里，这次调用就不算只读（输出 16）；规则照常看得到里面的命令。
            if (argv[0] === "zsh" || argv[1]!.includes("l")) commands.push({argv: argv.slice(0, 2), sources: sources.slice(0, 2), redirects: [], assignments, hasExpansion: false});
            const inner = commands.length;
            if (!collect(script, depth + 1, commands)) return false;
            // 外层 shell 的变量管到脚本里的每条命令；`BASH_ENV` 这类在脚本开始之前就起作用了。
            for (let at = inner; at < commands.length; at += 1) commands[at] = {...commands[at]!, assignments: [...assignments, ...commands[at]!.assignments]};
            return true;
        }
    }
    commands.push({argv, sources, redirects, assignments, hasExpansion: fields.some((field) => field.source.kind === "dynamic")});
    return true;
}

const positionalsOf = (args: readonly string[]): readonly string[] => args.filter((arg) => !arg.startsWith("-"));

/** `dynamic(i)`：第 i 个参数有运行时才知道的部分。 */
type ReadOnlyCheck = (args: readonly string[], dynamic: (index: number) => boolean) => boolean;
const anyArgs: ReadOnlyCheck = () => true;
/**
 * `printf -v 名字` 给变量赋值，同单独成句的赋值（`HOME`、`PATH` 是导出的）。`-v` 只能写在第一个；第一个参数有展开时看不出是不是它
 * （展开出来以 `-` 开头的另由 `startsWithDash` 管）。后面的参数有展开照样只读，所以它自己看展开（见 `SEES_EXPANSIONS`）；单引号里的
 * `$` 是字面的，不算。
 */
const printfReadOnly: ReadOnlyCheck = (args, dynamic) => !(args[0] ?? "").startsWith("-v") && !dynamic(0);
/** 自己判断了展开的检查：参数有展开也照它的结论。其余要看选项的命令参数有展开就不算只读。 */
const SEES_EXPANSIONS: ReadonlySet<ReadOnlyCheck> = new Set([anyArgs, printfReadOnly]);

/**
 * 要看选项的命令（输出 16）。长选项只认 `long` 里写全的，带值的写成 `--名字=值` 也认：GNU 的 getopt_long 接受不歧义的前缀，
 * `--compress` 就是 `--compress-program`，按全名拦拦不住，所以清单外的长选项（含缩写）一律不算只读，不维护缩写表。短选项不能缩写，
 * 排除 `deniedShort` 里的字母（认连写 `-rT`）。`also` 是另外的条件。
 */
function options(spec: {readonly long: string; readonly deniedShort?: string; readonly also?: (args: readonly string[]) => boolean}): ReadOnlyCheck {
    const long = new Set(spec.long.split(/\s+/u).filter((name) => name !== ""));
    const denied = spec.deniedShort ?? "";
    return (args) => args.every((arg) => {
        if (arg.startsWith("--") && arg !== "--") return long.has(arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg);
        return !/^-[A-Za-z]/u.test(arg) || ![...denied].some((letter) => arg.includes(letter));
    }) && (spec.also?.(args) ?? true);
}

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
 * 只读命令的白名单。要看选项的用 `options`：长选项只认写全的，短选项排除写文件、跑程序的；能靠位置参数写文件的只认写法。会写文件
 * 而选项拦不全的不放进来：`tree -R` 在每个子目录写 `00Tree.html`，所以 `tree` 不在清单里。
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
    // 下面的长选项清单照 file 5.48、coreutils 9.12、diffutils 3.12、ripgrep 15.2 的 `--help` 抄，去掉写文件、跑程序的。
    // `file -C`（`--compile`）把魔数文件编译成 `.mgc` 写进工作目录；`-p`（`--preserve-date`）改回被读文件的时间；`--no-sandbox` 关掉
    // 它自己的沙箱。
    file: options({deniedShort: "Cp", long: `--apple --brief --checking-printout --debug --dereference --exclude --exclude-quiet --extension --files-from --help
        --keep-going --list --magic-file --mime --mime-encoding --mime-type --no-buffer --no-dereference --no-pad --parameter --print0 --raw --separator
        --special-files --uncompress --uncompress-noreport --version`}),
    env: (args) => args.length === 0,
    command: (args) => args[0] === "-v" || args[0] === "-V",
    date: options({deniedShort: "s", long: "--date --debug --file --help --iso-8601 --reference --resolution --rfc-3339 --rfc-email --universal --utc --version"}),
    hostname: options({deniedShort: "Fb", long: "--alias --all-fqdns --all-ip-addresses --domain --fqdn --help --ip-address --long --short --version", also: (args) => positionalsOf(args).length === 0}),
    // `-o` 写结果；`--compress-program` 把临时块交给一个程序；`-T` 往别的目录写临时文件。
    sort: options({deniedShort: "oT", long: `--batch-size --buffer-size --check --debug --dictionary-order --field-separator --files0-from --general-numeric-sort --help
        --human-numeric-sort --ignore-case --ignore-leading-blanks --ignore-nonprinting --key --merge --month-sort --numeric-sort --parallel --random-sort
        --random-source --reverse --sort --stable --unique --version --version-sort --zero-terminated`}),
    // 第二个位置参数是输出文件。
    uniq: options({long: "--all-repeated --check-chars --count --group --help --ignore-case --repeated --skip-chars --skip-fields --unique --version --zero-terminated", also: (args) => positionalsOf(args).length <= 1}),
    diff: options({long: `--brief --changed-group-format --color --context --ed --exclude --exclude-from --expand-tabs --from-file --help --horizon-lines --ifdef
        --ignore-all-space --ignore-blank-lines --ignore-case --ignore-file-name-case --ignore-matching-lines --ignore-space-change --ignore-tab-expansion
        --ignore-trailing-space --initial-tab --label --left-column --line-format --minimal --new-file --new-group-format --new-line-format --no-dereference
        --no-ignore-file-name-case --normal --old-group-format --old-line-format --paginate --palette --rcs --recursive --report-identical-files
        --show-c-function --show-function-line --side-by-side --speed-large-files --starting-file --strip-trailing-cr --suppress-blank-empty
        --suppress-common-lines --tabsize --text --to-file --unchanged-group-format --unchanged-line-format --unidirectional-new-file --unified --version --width`}),
    // `--pre` 把每个文件交给一个程序；`--hostname-bin` 跑一个程序取主机名。
    rg: options({long: `--after-context --auto-hybrid-regex --before-context --binary --block-buffered --byte-offset --case-sensitive --color --colors --column
        --context --context-separator --count --count-matches --crlf --debug --dfa-size-limit --encoding --engine --field-context-separator
        --field-match-separator --file --files --files-with-matches --files-without-match --fixed-strings --follow --generate --glob
        --glob-case-insensitive --heading --help --hidden --hyperlink-format --iglob --ignore --ignore-case --ignore-dot --ignore-exclude --ignore-file
        --ignore-file-case-insensitive --ignore-files --ignore-global --ignore-messages --ignore-parent --ignore-vcs --include-zero --invert-match --json
        --line-buffered --line-number --line-regexp --max-columns --max-columns-preview --max-count --max-depth --maxdepth --max-filesize --messages --mmap
        --multiline --multiline-dotall --no-auto-hybrid-regex --no-binary --no-block-buffered --no-byte-offset --no-column --no-config
        --no-context-separator --no-crlf --no-encoding --no-filename --no-fixed-strings --no-follow --no-glob-case-insensitive --no-heading --no-hidden
        --no-ignore --no-ignore-dot --no-ignore-exclude --no-ignore-file-case-insensitive --no-ignore-files --no-ignore-global --no-ignore-messages
        --no-ignore-parent --no-ignore-vcs --no-include-zero --no-invert-match --no-json --no-line-buffered --no-line-number --no-max-columns-preview
        --no-messages --no-mmap --no-multiline --no-multiline-dotall --no-one-file-system --no-pcre2 --no-pcre2-unicode --no-pre --no-require-git
        --no-search-zip --no-sort-files --no-stats --no-text --no-trim --no-unicode --null --null-data --one-file-system --only-matching --passthrough
        --passthru --path-separator --pcre2 --pcre2-unicode --pcre2-version --pre-glob --pretty --print0 --quiet --regexp --regex-size-limit --replace
        --require-git --search-zip --smart-case --sort --sort-files --sortr --stats --stop-on-nonmatch --text --threads --trace --trim --type --type-add
        --type-clear --type-list --type-not --unicode --unrestricted --version --vimgrep --with-filename --word-regexp`}),
    // find 的动作是单横线的整词（不认缩写）；会写文件的排除，跑程序的在 `opaqueUse` 里算看不懂。
    find: options({long: "--help --version", also: (args) => !args.some((arg) => FIND_WRITES.has(arg))}),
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
            // shell 展开出以 `-` 开头的词：可能就是被拦的选项（`printf {-v,HOME,x}`、`find . -[d]elete`），不论哪条命令都不算（输出 16）。
            if (command.sources.some((source, at) => at > 0 && startsWithDash(source, command.argv[at]!))) return false;
            if (extras.some((prefix) => prefix.every((word, index) => command.argv[index] === word))) return true;
            if (!Object.hasOwn(READ_ONLY, name)) return false;
            const check = READ_ONLY[name]!;
            // 展开之后才知道的参数可能就是那个选项（`find . "$(printf -- -delete)"`）：要看选项才算只读的命令，看不见就不算。
            return check(args, (index) => command.sources[index + 1]?.kind === "dynamic") && (SEES_EXPANSIONS.has(check) || !command.hasExpansion);
        },
        async expand(command, cwd, reader) {
            if (!command.sources.some((source) => source.kind === "glob")) return command;
            const argv: string[] = [];
            const sources: WordSource[] = [];
            for (const [at, source] of command.sources.entries()) {
                // 命令名是通配符的不在只读清单里，不用展开。
                if (source.kind !== "glob" || at === 0) {
                    argv.push(command.argv[at]!);
                    sources.push(source);
                    continue;
                }
                if (source.pattern === null) return null;
                const matched = await expandOnDisk(source.pattern, cwd, reader);
                if (matched === null) return null;
                for (const word of matched) {
                    argv.push(word);
                    sources.push({kind: "matched"});
                }
            }
            return {...command, argv, sources};
        },
    };
}

/**
 * 展开出来的词以 `-` 开头（单独的 `-` 是标准输入，不算）。还没按磁盘展开的通配符只看原文：`-[d]elete` 不论匹配与否都以 `-` 开头，
 * `[?-]v` 要等 `expand`。
 */
function startsWithDash(source: WordSource, word: string): boolean {
    if (source.kind === "literal" || source.kind === "dynamic") return false;
    return word.startsWith("-") && word !== "-";
}
