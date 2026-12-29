/**
 * 问题报告简述的脱敏（docs/specs/feedback/issue-reports.md 输出 5）：纯函数，无 IO、无随机、无时钟。
 *
 * 做法：每一步把要换的片段换成一个私用区字符（见 `MARK`），全部换完再统一展开成 `~`、`<path>` 这类可读的占位。
 * 这样“已换上的占位不被后面步骤再改”由字符本身保证：后面的正则认不得私用区字符，不用逐步记哪一段是占位；
 * 同时第 6 步仍能把第 3 步换过名字的路径（`/home/<user>/x`）整段当路径换掉，因为占位在中间时路径照样连续。
 * 输入里本来就有的私用区字符先换成 U+FFFD，免得被展开成占位。
 *
 * 正则的最坏情况：输入至多几千个码点，所有带不定长重复的模式都用后行断言把起点限制在“一段连续同类字符的开头”，
 * 一次扫描不回头，没有嵌套的不定长重复。
 */

/**
 * 脱敏要认的已知值，由调用方在记下报告时从运行时与项目登记表里收集；本文件不做收集。
 * 字符串都原样给（带不带末尾分隔符都行）；`projectRoots` 里调用方已经把解析符号链接之后的真实路径一并给了，重复无妨，
 * 本函数不读文件系统，所以不会自己解析符号链接。
 */
export interface KnownValues {
    /** 主目录；读不到时 null（这一项不参与，`complete` 由调用方另行置假）。给几个值时（报的写法与 `realpath` 之后的）都参与。 */
    readonly home: string | readonly string[] | null;
    readonly stateRoot: string | readonly string[] | null;
    /** 系统临时目录。 */
    readonly tmp: string | readonly string[] | null;
    /** 各已登记项目的根目录。 */
    readonly projectRoots: readonly string[];
    /** 各已登记项目的名称与短名；不足 2 个码点的不参与（第 2 步的下限）。 */
    readonly projectNames: readonly string[];
    /** 登录名，第 3 步只在固定的几种结构里换。 */
    readonly login: string | null;
    /** 项目登记表或运行时的值没读全时为 false：这时无论文字如何，`ok` 都为假。 */
    readonly complete: boolean;
}

export interface RedactResult {
    /** 脱敏并截断之后的文字。`ok` 为假时调用方不得存原文，这里的文字也不应当发出去。 */
    readonly text: string;
    /** 核对通过：`complete` 为真，且结果里没有第 1、2 步的已知值。 */
    readonly ok: boolean;
}

/** 换完之后的缺省上限（`format: 2` 简述 2000 码点），含末尾的省略号；各可选字段可传入更短上限。 */
const DEFAULT_MAX_CODE_POINTS = 2000;
const ELLIPSIS = "…";

type Placeholder = "home" | "state" | "tmp" | "project" | "user" | "email" | "path" | "url" | "secret" | "quote";

/** 占位的最终写法。 */
const PLACEHOLDER_TEXT: Readonly<Record<Placeholder, string>> = {
    home: "~",
    state: "<state>",
    tmp: "<tmp>",
    project: "<project>",
    user: "<user>",
    email: "<email>",
    path: "<path>",
    url: "<url>",
    secret: "<secret>",
    quote: "<引文>",
};

/** 处理过程中占位的替身：私用区里一个字符一种占位，正则里的字符类都不含它们。 */
const MARK: Readonly<Record<Placeholder, string>> = {
    home: "\ue000",
    state: "\ue001",
    tmp: "\ue002",
    project: "\ue003",
    user: "\ue004",
    email: "\ue005",
    path: "\ue006",
    url: "\ue007",
    secret: "\ue008",
    quote: "\ue009",
};

const MARK_PATTERN = /[\ue000-\ue009]/gu;
const TEXT_BY_MARK: ReadonlyMap<string, string> = new Map(
    (Object.keys(MARK) as Placeholder[]).map((kind) => [MARK[kind], PLACEHOLDER_TEXT[kind]]),
);

/** 最后核对时先去掉的占位记号（项目短名叫 `project`、登录名叫 `user` 时不被占位词误判）。 */
const PLACEHOLDER_TEXT_PATTERN = /~|<state>|<tmp>|<project>|<user>|<email>|<path>|<url>|<secret>|<引文>/gu;

/** 单个字符之后算“词断开”的条件：空白、标点、符号（根目录后面接这些才算整段匹配）。 */
const AFTER_WORD = String.raw`[\s\p{P}\p{S}]`;

/**
 * 先按已知的值换，再按形状换，次序与 Spec 的表一致，每步一个函数。
 * `maxCodePoints` 为换完后的截断上限（缺省 2000，供 `issue` 用；`expected` 传 500、`steps` 传 800、`errorCode` 传 64）。
 */
export function redact(text: string, known: KnownValues, maxCodePoints: number = DEFAULT_MAX_CODE_POINTS): RedactResult {
    let work = text.replace(MARK_PATTERN, "\ufffd");
    work = replaceKnownRoots(work, known);
    work = replaceProjectNames(work, known);
    work = replaceLogin(work, known);
    work = replaceEmail(work);
    work = replaceResourceAddresses(work);
    work = replaceUrls(work);
    work = replaceAbsolutePaths(work);
    work = replaceSecrets(work);
    work = replaceQuotes(work);
    const result = truncate(expand(work), maxCodePoints);
    return {text: result, ok: known.complete && !stillContainsKnownValue(result, known)};
}

// ---------------------------------------------------------------------------------------------
// 第 1 步：已知的根目录

type RootLabel = "home" | "state" | "tmp" | "project";

interface RootVariant {
    readonly label: RootLabel;
    readonly value: string;
}

/**
 * 去掉末尾分隔符。空串与只剩盘符（`C:\`）的根不认：认了会把整个盘上的路径都当成这个根。
 */
function normalizeRoot(root: string | null): string | null {
    if (root === null) {
        return null;
    }
    const base = root.replace(/[\\/]+$/u, "");
    if (base.length < 2 || /^[A-Za-z]:$/u.test(base)) {
        return null;
    }
    return base;
}

/**
 * 带重音符的西文名字有两种等价的写法：NFC（`é`）与 NFD（`e` 加组合符）。文件系统与拖放路径常给 NFD，输入法给 NFC，
 * 同一份报告里两种都可能出现，而字符串比较不认它们相等，所以已知值两种写法都要认（第 1、2 步与核对关卡）。
 */
function unicodeForms(value: string): string[] {
    return [...new Set([value, value.normalize("NFC"), value.normalize("NFD")])];
}

/**
 * 一个根目录在文字里可能的写法：原样、正反斜杠互换、`file://`（含百分号编码）、Windows 路径的 WSL 写法，
 * 以及反斜杠各写成两个的 JSON 转义写法（模型从 JSON 工具结果或报错里整段抄路径时常见，前面可以紧贴 `=`、汉字，
 * 第 6 步管不到，所以要在这一步认；核对关卡用同一份写法）。
 */
function rootSpellings(base: string): string[] {
    const forward = base.replaceAll("\\", "/");
    const spellings = [base, forward, base.replaceAll("/", "\\")];
    const drive = /^([A-Za-z]):\/(.+)$/u.exec(forward);
    if (drive !== null || base.includes("\\")) {
        spellings.push(forward.replaceAll("/", "\\\\"));
    }
    if (drive !== null) {
        const [, letter = "", rest = ""] = drive;
        spellings.push(`/mnt/${letter.toLowerCase()}/${rest}`);
    }
    let fileUrl: string | null = null;
    if (drive !== null) {
        fileUrl = `file:///${forward}`;
    } else if (forward.startsWith("//")) {
        fileUrl = `file:${forward}`;
    } else if (forward.startsWith("/")) {
        fileUrl = `file://${forward}`;
    }
    if (fileUrl !== null) {
        spellings.push(fileUrl);
        try {
            const encoded = encodeURI(fileUrl);
            spellings.push(encoded, encoded.replace(/^(file:\/\/\/[A-Za-z]):/u, "$1%3A"));
        } catch {
            // 根目录里有孤立的代理项时 encodeURI 抛错；这时只剩未编码的写法可认。
        }
    }
    return spellings;
}

function collectRoots(known: KnownValues): Array<{label: RootLabel; base: string}> {
    const roots: Array<{label: RootLabel; base: string}> = [];
    const add = (label: RootLabel, value: string | readonly string[] | null): void => {
        for (const root of typeof value === "string" || value === null ? [value] : value) {
            const base = normalizeRoot(root);
            if (base !== null) {
                roots.push({label, base});
            }
        }
    };
    add("home", known.home);
    add("state", known.stateRoot);
    add("tmp", known.tmp);
    for (const root of known.projectRoots) {
        add("project", root);
    }
    return roots;
}

/** 同一写法属于几个根时按主目录、状态根、临时目录、项目的次序取第一个；其余按写法长度从长到短，保证先换最长的。 */
function collectRootVariants(known: KnownValues): RootVariant[] {
    const seen = new Set<string>();
    const variants: RootVariant[] = [];
    for (const {label, base} of collectRoots(known)) {
        for (const value of rootSpellings(base).flatMap(unicodeForms)) {
            const key = value.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                variants.push({label, value});
            }
        }
    }
    return variants.sort((a, b) => b.value.length - a.value.length);
}

/**
 * 根目录后面是分隔符：连同到下一个空白之前的部分一起换，有部分时加 `/<path>`；后面是空白、标点、符号或结尾：只换根；
 * 其余（`/home/al` 之于 `/home/alice2`）不算匹配。长的写法排在备选前面，且边界断言写在正则里：长的写法边界不成立时，
 * 回溯会试同一起点上较短的写法。
 */
function replaceKnownRoots(text: string, known: KnownValues): string {
    const variants = collectRootVariants(known);
    if (variants.length === 0) {
        return text;
    }
    const alternatives = variants.map((variant) => `(${escapeRegExp(variant.value)})`).join("|");
    const pattern = new RegExp(String.raw`(?:${alternatives})(?:([\\/])(\S*)|(?=${AFTER_WORD}|$))`, "giu");
    return replaceMatches(text, pattern, (match) => {
        const index = variants.findIndex((_, i) => match[i + 1] !== undefined);
        const label = variants[index]?.label;
        if (label === undefined) {
            return match[0];
        }
        const separator = match[variants.length + 1];
        const rest = match[variants.length + 2] ?? "";
        const tail = separator === undefined ? "" : rest === "" ? "/" : `/${MARK.path}`;
        return MARK[label] + tail;
    });
}

// ---------------------------------------------------------------------------------------------
// 第 2 步：项目名称与短名

/** 第 2 步与核对关卡共用的名字：不足 2 个码点的不参与，其余各取 NFC 与 NFD 两种写法。 */
function knownNames(known: KnownValues): string[] {
    return [...new Set(known.projectNames.filter((name) => [...name].length >= 2).flatMap(unicodeForms))];
}

/** 子串匹配、不分大小写、不要求词边界（名字常常紧贴中文）；占位已是私用区字符，不会被再换。 */
function replaceProjectNames(text: string, known: KnownValues): string {
    const names = knownNames(known).sort((a, b) => b.length - a.length);
    if (names.length === 0) {
        return text;
    }
    const pattern = new RegExp(names.map(escapeRegExp).join("|"), "giu");
    return text.replace(pattern, MARK.project);
}

// ---------------------------------------------------------------------------------------------
// 第 3 步：登录名

/** 只在固定的几种结构里换名字这一段，余下的路径留给第 6 步；`-home-<名>-` 是 Spec 没列、与 `-Users-<名>-` 同类的 Linux 写法。 */
function replaceLogin(text: string, known: KnownValues): string {
    const login = known.login;
    if (login === null || login === "") {
        return text;
    }
    const name = escapeRegExp(login);
    const topLevelDomains = "com|org|net|io|dev|app|me|cn|co|ai|edu|gov|xyz|cc|uk|de|jp|us|info|tech";
    const patterns = [
        // /home/<名>、/Users/<名>、C:\Users\<名>
        new RegExp(String.raw`([\\/](?:home|Users)[\\/])${name}(?=[\\/]|${AFTER_WORD}|$)`, "giu"),
        // -Users-<名>-
        new RegExp(String.raw`(-(?:Users|home)-)${name}(?=-)`, "giu"),
        // ~<名>
        new RegExp(String.raw`(~)${name}(?=[\\/]|${AFTER_WORD}|$)`, "giu"),
        // 反向域名：以常见顶级域名开头的点分名字里恰好等于登录名的一段
        new RegExp(
            String.raw`((?<![\p{L}\p{N}_.-])(?:${topLevelDomains})\.(?:[\p{L}\p{N}_-]+\.)*)${name}(?![\p{L}\p{N}_-])`,
            "giu",
        ),
    ];
    let result = text;
    for (const pattern of patterns) {
        result = result.replace(pattern, (_match, prefix: string) => prefix + MARK.user);
    }
    return result;
}

// ---------------------------------------------------------------------------------------------
// 第 3a 步：邮箱

/** 本地部分的起点用后行断言限制在一段连续字符的开头，长串没有 `@` 时只扫一遍。 */
function replaceEmail(text: string): string {
    const pattern =
        /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
    return text.replace(pattern, MARK.email);
}

// ---------------------------------------------------------------------------------------------
// 第 4、5 步：资源地址与网址

/**
 * 第 4 步：`方案://` 之后到终止字符之前换成 `<path>`。不查方案表：插件注册的方案查不全，漏查就是泄露，
 * 所以除第 5 步的四个网址方案外，任何 `方案://` 都当资源地址（含没被第 1 步认出的 `file://`）。`://` 后什么也没有时不动，没有东西可泄露。
 */
function replaceResourceAddresses(text: string): string {
    const pattern = /(?<![A-Za-z0-9+.-])(?!(?:https?|wss?):\/\/)([A-Za-z][A-Za-z0-9+.-]*:\/\/)([^\s)\]"'`”」]+)/gu;
    return text.replace(pattern, (_match, scheme: string) => scheme + MARK.path);
}

function replaceUrls(text: string): string {
    const pattern = /(?<![A-Za-z0-9+.-])(?:https?|wss?):\/\/[^\s)\]"'`”」]*/giu;
    return text.replace(pattern, MARK.url);
}

// ---------------------------------------------------------------------------------------------
// 第 6 步：剩下的绝对路径

/**
 * 起点在行首、空白、引号或括号之后：盘符开头、`\\` 开头、`/` 开头且至少两段；终点是下一个空白（紧跟的中文与收尾的括号、引号一起换掉）。
 * 另认字面的 `~/…`：Spec 没列，但它是主目录之下的相对写法，书名做了文件夹名时一样泄露。
 */
function replaceAbsolutePaths(text: string): string {
    const pattern =
        /(?<=^|[\s"'“”‘’「」『』()（）\[\]【】<>《》`])(?:[A-Za-z]:[\\/]\S*|\\\\\S+|\/[^\s/]+\/\S+|~[\\/]\S+)/gu;
    return text.replace(pattern, MARK.path);
}

// ---------------------------------------------------------------------------------------------
// 第 7 步：像密钥的串

function replaceSecrets(text: string): string {
    return text
        .replace(/(?<=^|[\s\p{P}\p{S}])sk-[A-Za-z0-9_-]{16,}/giu, MARK.secret)
        .replace(/(?<![\p{L}\p{N}_])(Bearer\s+)\S+/giu, (_match, head: string) => head + MARK.secret)
        .replace(/(?<![\p{L}\p{N}_])[0-9a-f]{32,}(?![\p{L}\p{N}_])/giu, MARK.secret)
        .replace(/(?<![A-Za-z0-9+/_=-])[A-Za-z0-9+/_=-]{40,}(?![A-Za-z0-9+/_=-])/gu, (run) =>
            /\d/u.test(run) && /[a-z]/u.test(run) && /[A-Z]/u.test(run) ? MARK.secret : run,
        );
}

// ---------------------------------------------------------------------------------------------
// 第 8 步：成对引号里的长文字

/** 成对的引号：开、闭各一个字符，里面不含开闭字符，所以不同对之间不嵌套回溯。英文撇号与单引号不当引号。 */
const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
    ["“", "”"],
    ["「", "」"],
    ["『", "』"],
    ['"', '"'],
];

/** 引号里超过这么多个码点才换（按展开后的占位写法算长度）。 */
const QUOTE_THRESHOLD = 20;

function replaceQuotes(text: string): string {
    let result = text;
    for (const [open, close] of QUOTE_PAIRS) {
        const pattern = new RegExp(`${escapeRegExp(open)}([^${escapeRegExp(open + close)}]*)${escapeRegExp(close)}`, "gu");
        result = result.replace(pattern, (whole, inner: string) =>
            [...expand(inner)].length > QUOTE_THRESHOLD ? open + MARK.quote + close : whole,
        );
    }
    return result;
}

// ---------------------------------------------------------------------------------------------
// 展开、截断、核对

function expand(text: string): string {
    return text.replace(MARK_PATTERN, (mark) => TEXT_BY_MARK.get(mark) ?? mark);
}

/** 超过上限时截到 `maxCodePoints` 个码点（含末尾省略号），按码点算，不会切开代理对。 */
function truncate(text: string, maxCodePoints: number): string {
    let offset = 0;
    let cutAt = 0;
    let count = 0;
    for (const char of text) {
        if (count === maxCodePoints - ELLIPSIS.length) {
            cutAt = offset;
        }
        if (count === maxCodePoints) {
            return text.slice(0, cutAt) + ELLIPSIS;
        }
        offset += char.length;
        count += 1;
    }
    return text;
}

/**
 * 核对：先去掉所有占位记号，再不分大小写地找第 1、2 步的已知值（根目录的各种写法与项目名称）。
 * 先去记号是为了项目短名叫 `project`、登录名叫 `user` 这类与占位同名的值不被占位词误判。
 */
function stillContainsKnownValue(text: string, known: KnownValues): boolean {
    const rest = text.replace(PLACEHOLDER_TEXT_PATTERN, " ").toLowerCase();
    const values = [
        ...collectRootVariants(known).map((variant) => variant.value),
        ...knownNames(known),
    ];
    return values.some((value) => rest.includes(value.toLowerCase()));
}

// ---------------------------------------------------------------------------------------------

/** `u` 标志下只有语法字符可以转义（`-` 不行），所以字符类里的 `-` 由调用方自己避开。 */
function escapeRegExp(value: string): string {
    return value.replace(/[\\^$.*+?()[\]{}|/]/gu, "\\$&");
}

function replaceMatches(text: string, pattern: RegExp, build: (match: RegExpMatchArray) => string): string {
    let result = "";
    let last = 0;
    for (const match of text.matchAll(pattern)) {
        const at = match.index ?? 0;
        result += text.slice(last, at) + build(match);
        last = at + match[0].length;
    }
    return result + text.slice(last);
}
