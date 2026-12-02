/**
 * 审批钩子（docs/specs/agent/permissions.md）：把一次调用整理成规则要看的样子，算出规则结果、闸门与“只写自有目录”，交给
 * `decide`；判出“交给审批者”的交给宿主给的审批者，要问人的交给宿主给的转问。内核只认 `ApproveHook`，这是它的一种实现；规则、
 * 判定对象与方言都在这里。询问与放行都带来源（`cause`，输出 27），由这里写，界面不从原因串反推。
 *
 * 地址只经宿主给的文件访问改写（docs/specs/harness/host-kit.md）；哪些根是自有目录、哪些写在 `auto` 下免问、哪些写总要问由布局给。
 * 自有目录先按地址判，通过了再按 `readPath` 的真实位置核一次（只在字面判断通过时才碰磁盘）；判定之后、执行之前链接被换掉不在
 * 保证之内（输出 26 的已知限制）。
 */

import {Value} from "typebox/value";

import type {ApprovalCtx, ApprovalVerdict, ApproveHook, JsonValue, ToolEffect, ToolSessionContext} from "../../kernel/contracts.js";
import type {Dialects} from "../commands/index.js";
import {ambiguousSegmentName, joinAddress, sameSegmentName} from "../files/index.js";
import type {SessionFiles, SessionFilesFactory} from "../files/index.js";
import {ApprovalCauseSchema, RulesSchema} from "../shapes.js";
import type {ApprovalCause, Rule, ToolSubject as Subject} from "../shapes.js";
import {decide} from "./judge.js";
import type {GateTexts, ModeWriteAction, RuleOutcome} from "./judge.js";
import {layerResult, matchesTool, mergeLayers, needsSubjects, ROOT_ABSENT} from "./rules.js";
import type {CallView, GlobExpander, PathSubject, RuleHit} from "./rules.js";
import type {Escalate, Reviewer} from "./types.js";

export interface ApprovalHookOptions {
    readonly files: SessionFilesFactory;
    readonly userRules: () => readonly Rule[];
    /** 宿主的项目层规则；没有项目为 `[]`，读不了为 `"invalid"`。 */
    readonly projectRules: (context: ToolSessionContext, signal: AbortSignal) => Promise<readonly Rule[] | "invalid">;
    /** 项目规则读不了时诊断 `permission-rules-invalid` 的消息（进日志，宿主定）。 */
    readonly projectRulesInvalidMessage: string;
    readonly dialects: Dialects;
    /**
     * 这一刻的模式闸门名（例如 Agent 处在只读的模式里时交回模式 id）；没有闸门时 null。闸门的询问把它原样放进来源
     * （`{kind: "gate", mode}`），界面按它写是哪个模式在问，不读会话此刻的模式。
     */
    readonly gated: (read: ApprovalCtx["read"]) => string | null;
    readonly modeWriteAction: () => ModeWriteAction;
    /** 闸门拒绝时给模型的话（进日志，宿主定）。 */
    readonly gate: GateTexts;
    /** 工具交出的判定对象。`activate` 为真时提供方没激活就先激活；取不到（激活失败、抛错）交回 null。 */
    readonly subjectsOf: (tool: string, args: Readonly<Record<string, unknown>>, activate: boolean) => Promise<readonly Subject[] | null>;
    /** `auto` 下判出“交给审批者”的调用交给它。 */
    readonly review: Reviewer;
    /** 要问人的调用交给它；缺省原样交回询问，由内核问用户。 */
    readonly escalate?: Escalate;
    /**
     * 这个工具的询问能不能记成“本会话都批准”“以后都允许”（permissions.md 输出 18、25）；缺省都能。执行任意代码的工具
     * （eval）交回 false：没有可判定的对象，记下来等于以后的任何代码都不问。
     */
    readonly rememberable?: (tool: string) => boolean;
    /**
     * 地址展开失败的这个错误码是不是“这个会话里确定没有这个根”（例如没有作品时的 `project://`）：是的话规则里带这个根的路径条件
     * 不匹配，不算“算不出来”（permissions.md 输出 8）。缺省没有这种码，展开失败都算不出来。
     */
    readonly rootAbsent?: (code: string) => boolean;
    readonly report: (code: string, message: string, params?: Record<string, unknown>) => void;
}

const inside = (address: string, root: string | null): boolean => root !== null && (address === root || address.startsWith(root.endsWith("/") ? root : `${root}/`));

/** 缺省的转问：原样交回询问，原因串与来源照旧（审批记录与界面按它显示）。 */
const askUser: Escalate = async (escalation) => ({verdict: "ask", ...(escalation.reason === undefined ? {} : {reason: escalation.reason}), cause: escalation.cause});

/**
 * 这几种询问不能记（输出 18）：记下的放行规则盖不过闸门、写入总要问的根与读不了的规则文件，点了“本会话都批准”以后照样问，
 * 按钮就是骗人的。
 */
const UNREMEMBERABLE: ReadonlySet<ApprovalCause["kind"]> = new Set(["gate", "confirm-writes", "rules-invalid"]);

export function createApprovalHook(options: ApprovalHookOptions): ApproveHook {
    const escalate = options.escalate ?? askUser;
    return async (call, info, ctx) => {
        const context: ToolSessionContext = ctx.context;
        const files = options.files(context, null);
        const expandGlob: GlobExpander = (glob) => {
            if (!glob.includes("://")) return glob;
            const expanded = files.expand(glob);
            if (expanded.ok) return expanded.address;
            return options.rootAbsent?.(expanded.code) === true ? ROOT_ABSENT : null;
        };
        const reportRule = (rule: Rule): void => options.report("permission-rule-unevaluable", `a rule for ${rule.tool} could not be evaluated`, {tool: call.tool, rule: rule.tool});

        const gate = options.gated(ctx.read);
        const user = options.userRules();
        const project = await options.projectRules(context, ctx.signal);
        if (project === "invalid") options.report("permission-rules-invalid", options.projectRulesInvalidMessage, {session: ctx.sessionId});
        const projectRules = project === "invalid" ? [] : project.filter((rule) => {
            if (rule.action !== "allow") return true;
            options.report("permission-allow-ignored", "allow rules in a project's permissions file have no effect", {rule: rule.tool});
            return false;
        });
        // 记整个工具的是旧日志与不看命令的工具；记规则的来自 `remember`。
        const session: readonly Rule[] = [
            ...info.remembered.map((tool): Rule => ({tool, action: "allow"})),
            ...info.rememberedRules.flatMap((item) => {
                const rules = (item as {rules?: unknown} | null)?.rules;
                return Value.Check(RulesSchema, rules) ? rules : [];
            }),
        ];

        const identity = {tool: call.tool, ...(info.tool.providerName === undefined ? {} : {toolName: info.tool.providerName})};
        // 不是读的调用总取判定对象（输出 9）：闸门、只写自有目录、写入总要问的根与 `yolo` 的 `overrode` 都看它。放行写入与 `yolo`
        // 下执行时本来就要激活提供方，这里只是提前。
        const needed = info.effect !== "read" || [...user, ...projectRules].some((rule) => matchesTool(rule.tool, identity) && rule.when !== undefined && needsSubjects(rule.when));
        const subjects = await options.subjectsOf(call.tool, call.args, needed);

        const views = buildViews(call.args, identity, subjects, options.dialects, files);
        const hit = (rules: readonly Rule[]): RuleHit | null => (rules.length === 0 ? null : layerResult(rules, views.views, expandGlob, reportRule));
        const merged = mergeLayers({user: hit(user), project: hit(projectRules), session: hit(session)});
        // 只有会话层按规则记下的带 `label`：用户与作品的规则就在设置页上，来源写层就够了。
        let rules: RuleOutcome | null = merged === null ? null : {
            action: merged.hit.action,
            ...(merged.hit.reason === undefined ? {} : {reason: merged.hit.reason}),
            cause: {kind: "rule", layer: merged.layer, ...(merged.layer === "session" && merged.hit.label !== undefined ? {label: merged.hit.label} : {})},
        };
        // 下面两处把规则结果改成询问，都成立时记后改的那个。
        // 项目规则文件坏了：拦不下来的拒绝规则可能就在里面，写与执行都问（输出 6）。
        if (project === "invalid" && info.effect !== "read" && rules?.action !== "deny") rules = {action: "ask", cause: {kind: "rules-invalid"}};
        // 写入总要问的根（输出 7）：别的规则放行也要问，免得模型在放行写入下改掉用户设置里的规则。取不到判定对象的写入或执行
        // （提供方激活失败、`subjects` 抛错）说不清写不写这些根，按“算不出来”偏紧（输出 5），同样问。
        const confirmRoots = files.layout.confirmWrites.map((root) => address(files, root));
        const unknownWrites = info.effect !== "read" && subjects === null && confirmRoots.length > 0;
        if (rules?.action !== "deny" && (unknownWrites || writesOf(views).some((path) => confirmRoots.some((root) => inside(path.address, root))))) rules = {action: "ask", cause: {kind: "confirm-writes"}};

        const own = expandOwn(files);
        if (own === null) options.report("permission-layout-invalid", "the session layout has an own directory that cannot be expanded; no call counts as writing only the session's own directories", {session: ctx.sessionId});
        // 拒绝规则排在自有目录之前（判定顺序第 3 步），命中了就不用定位真实位置：宿主的定位可能有副作用（例如第一次取临时目录
        // 的路径时才建出它），被拒的调用不该留下它（agent/resources.md 输出 6）。
        const ownOnly = rules?.action !== "deny" && own !== null && writesOnlyOwn(info.effect, views, own) && await realLocationsInOwn(files, own, writesOf(views), ctx.signal);
        const autoRoots = files.layout.autoWrites.map((root) => address(files, root));
        const decided = decide({rules, gate, gateTexts: options.gate, modeWriteAction: options.modeWriteAction(), effect: info.effect, approvalMode: info.mode, own: ownOnly, autoWrite: isAutoWrite(info.effect, views, own, autoRoots)});
        // `others` 各视图共用一份（只有路径与命令按视图分）。
        const request = {call, effect: info.effect, paths: views.views.flatMap((view) => view.paths), subjects: views.views[0]?.others ?? []};
        let verdict: ApprovalVerdict;
        // 要问时的来源：记不记得住按它定，不按转问交回的结论（转问可以换掉来源）。
        let asked: ApprovalCause | null = null;
        if (decided.verdict === "review") {
            const reviewed = await options.review(request, ctx);
            if (reviewed.verdict === "ask") {
                asked = Value.Check(ApprovalCauseSchema, reviewed.cause) ? reviewed.cause : {kind: "reviewer", outcome: "escalated"};
                verdict = await escalate({...request, cause: asked, ...(reviewed.reason === undefined ? {} : {reason: reviewed.reason})}, ctx);
            } else {
                verdict = reviewed;
            }
        } else if (decided.verdict === "ask") {
            asked = decided.cause;
            verdict = await escalate({...request, cause: asked, ...(decided.reason === undefined ? {} : {reason: decided.reason})}, ctx);
        } else {
            verdict = decided;
        }
        if (verdict.verdict !== "ask") return verdict;
        if ((asked !== null && UNREMEMBERABLE.has(asked.kind)) || options.rememberable?.(call.tool) === false) return {...verdict, remember: false};
        if (!views.hasCommand) return verdict;
        return {...verdict, remember: rememberFor(call.tool, views) as unknown as JsonValue};
    };
}

const address = (files: SessionFiles, text: string): string | null => {
    const expanded = files.expand(text);
    return expanded.ok ? expanded.address : null;
};

const writesOf = (views: Views): PathSubject[] => views.views.flatMap((view) => view.paths.filter((path) => path.access === "write"));

/** 展开过的自有目录。 */
interface Own {
    readonly roots: readonly string[];
    readonly except: readonly string[];
}

/** 布局的自有目录全部展开；有一项展开不了时这次调用没有自有目录（偏紧，host-kit.md 输出 10），不跳过那一条。 */
function expandOwn(files: SessionFiles): Own | null {
    const roots = files.layout.own.roots.map((root) => address(files, root));
    const except = files.layout.own.except.map((item) => address(files, item));
    if (roots.includes(null) || except.includes(null)) return null;
    return {roots: roots as string[], except: except as string[]};
}

/** `address` 在 `root` 之下（含相等）时交回根之后的路径段，否则 null。 */
function below(target: string, root: string): string[] | null {
    if (target === root) return [];
    const prefix = root.endsWith("/") ? root : `${root}/`;
    if (!target.startsWith(prefix)) return null;
    const rest = target.slice(prefix.length);
    return rest === "" ? [] : rest.split("/");
}

/**
 * 地址落在自有目录里（输出 26）：在某个根下，不等于也不在任何例外下；例外只比根之后的段，段名用 `sameSegmentName`。根可以互相嵌套
 * （host-kit.md 输出 10 没有给根排先后）：包含目标的每个根都看一遍，结论与根的顺序无关。
 */
function inOwn(own: Own, target: string): boolean {
    const containing = own.roots.flatMap((root) => {
        const rest = below(target, root);
        return rest === null ? [] : [{root, rest}];
    });
    if (containing.length === 0) return false;
    return containing.every(({root, rest}) => !rest.some(ambiguousSegmentName) && !own.except.some((except) => {
        const excluded = below(except, root);
        return excluded !== null && excluded.length <= rest.length && excluded.every((segment, index) => sameSegmentName(segment, rest[index]!));
    }));
}

/**
 * 只写自有目录的字面判断（输出 26）：写入等级的工具交出了写路径、全部在自有目录里、没有路径以外的判定对象。看整次调用；算不出来的
 * 写路径、没交出判定对象的都不算。
 *
 * 交出命令的调用（`shell`）不算，即使它的写重定向都在自有目录里：命令不判只读（输出 16），说不清它除了重定向还写了什么、跑了什么。
 * `shell` 的等级本来就是执行，这里另按命令排除，免得交出命令的写入工具钻空子。`exec` 工具同样说不清它还做了什么。
 */
function writesOnlyOwn(effect: ToolEffect, views: Views, own: Own): boolean {
    if (effect !== "write" || views.hasCommand) return false;
    if (views.views.some((view) => view.unresolvedPaths || !view.subjectsAvailable || view.others.length > 0)) return false;
    const writes = writesOf(views);
    return writes.length > 0 && writes.every((path) => inOwn(own, path.address));
}

/**
 * `path` 在真实路径 `root` 之下（含相等）时交回相对部分（按 `/` 分隔），否则 null。分隔符按本机：Windows 两种都认，别处只认 `/`，
 * 反斜杠是文件名里的普通字符（`home\x` 是 `home` 旁边的另一个目录，不是它下面的 `x`）。
 */
function relativeInside(root: string, path: string): string | null {
    const windows = process.platform === "win32";
    if (path === root) return "";
    for (const separator of windows ? ["/", "\\"] : ["/"]) {
        const prefix = root.endsWith(separator) ? root : `${root}${separator}`;
        if (path.startsWith(prefix)) return windows ? path.slice(prefix.length).split(/[\\/]/u).join("/") : path.slice(prefix.length);
    }
    return null;
}

/**
 * 按真实位置再核一次（输出 26）：每个写路径解析链接之后仍落在同一个根的真实路径下，接回根的地址之后仍在自有目录里（链接落进
 * 例外同样不算）。不存在的目标看父目录的真实位置加上名字；父目录也取不到、读路径失败都不算。
 */
async function realLocationsInOwn(files: SessionFiles, own: Own, writes: readonly PathSubject[], signal: AbortSignal): Promise<boolean> {
    for (const write of writes) {
        if (!(await realLocationInOwn(files, own, write.address, signal))) return false;
    }
    return true;
}

async function realLocationInOwn(files: SessionFiles, own: Own, target: string, signal: AbortSignal): Promise<boolean> {
    // 根嵌套时取最外层的那个：真实位置只要落在它下面、接回地址之后再按全部根与例外判（`inOwn`），结论不随根的顺序变。
    const root = own.roots.filter((item) => below(target, item) !== null).sort((a, b) => a.length - b.length)[0];
    if (root === undefined) return false;
    const rootPath = await files.readPath(root, {signal});
    if (!rootPath.ok) return false;
    const backToAddress = (real: string): string | null => {
        const relative = relativeInside(rootPath.value.path, real);
        return relative === null ? null : relative === "" ? root : joinAddress(root, relative);
    };
    const located = await files.readPath(target, {signal});
    if (located.ok) {
        const mapped = backToAddress(located.value.path);
        return mapped !== null && inOwn(own, mapped);
    }
    if (located.code !== "not-found") return false;
    // 父地址：根下第一层的父是根本身（`session://a.md` 的父是 `session://`），保留 `://`。
    const schemeEnd = target.indexOf("://") + 3;
    const cut = target.lastIndexOf("/");
    const parent = cut < schemeEnd ? target.slice(0, schemeEnd) : target.slice(0, cut);
    const name = target.slice(cut + 1);
    if (name === "" || target === root) return false;
    const parentPath = await files.readPath(parent, {signal});
    if (!parentPath.ok) return false;
    // 名字在目录里、读路径却说不存在：是断开的链接，shell 往它写会建出链接指向的文件，可能在根外。段名不分大小写地比：
    // 大小写不敏感的卷上 `LINK` 就是 `link`。
    const listed = await files.list(parent, {signal});
    if (!listed.ok || listed.value.kind === "virtual") return false;
    if (listed.value.entries.some((entry) => sameSegmentName(entry.name, name))) return false;
    const mappedParent = backToAddress(parentPath.value.path);
    return mappedParent !== null && inOwn(own, joinAddress(mappedParent, name));
}

/**
 * `auto` 不问审批者的写（输出 19）：写入工具（不是命令），交出了写路径、没有别的判定对象、没有算不出来的路径，每个写路径各自落在
 * 自有目录或布局的 `autoWrites` 里（两组的并集）。只看地址：写入工具的写经文件服务，执行时按真实路径再授权。
 */
function isAutoWrite(effect: ToolEffect, views: Views, own: Own | null, autoRoots: readonly (string | null)[]): boolean {
    if (effect !== "write" || views.hasCommand || views.views.some((view) => view.unresolvedPaths || !view.subjectsAvailable || view.others.length > 0)) return false;
    const writes = writesOf(views);
    return writes.length > 0 && writes.every((path) => (own !== null && inOwn(own, path.address)) || autoRoots.some((root) => inside(path.address, root)));
}

interface Views {
    readonly views: readonly CallView[];
    /** 有看不懂的命令，或命令没有方言。 */
    readonly opaque: boolean;
    /** 有改变量的写法（输出 13）。 */
    readonly changesVariables: boolean;
    readonly hasCommand: boolean;
}

/** 改工作目录的命令：同一段里有它时，相对路径的重定向不知道从哪个目录算（输出 8）。 */
const CHANGES_DIRECTORY = new Set(["cd", "pushd", "popd"]);

/**
 * 写重定向的目标换成全局地址。相对路径从布局的工作目录算，开头的 `./` 先去掉（`./f` 就是 `f`）；同一段里改过工作目录时相对路径
 * 算不出来，交回 null。磁盘路径没有地址，原样比对（不会落进自有目录）。
 */
function redirectTarget(target: string, files: SessionFiles, movedDirectory: boolean): string | null {
    if (target.startsWith("/")) return target;
    if (target.includes("://")) return address(files, target);
    if (movedDirectory) return null;
    let relative = target;
    while (relative.startsWith("./")) relative = relative.slice(2);
    return relative === "" || relative === "." ? null : address(files, joinAddress(files.layout.working, relative));
}

function buildViews(
    args: Readonly<Record<string, unknown>>,
    identity: Pick<CallView, "tool" | "toolName">,
    subjects: readonly Subject[] | null,
    dialects: Dialects,
    files: SessionFiles,
): Views {
    const base = {...identity, args, others: [] as {kind: string; value: string}[], subjectsAvailable: subjects !== null};
    const paths: PathSubject[] = [];
    let unresolved = false;
    const commandSubjects: {dialect: string; text: string}[] = [];
    for (const subject of subjects ?? []) {
        if (subject.kind === "path") {
            const {access, address: raw} = subject as Extract<Subject, {kind: "path"}>;
            const expanded = address(files, raw);
            if (expanded === null) unresolved = true;
            else paths.push({access, address: expanded});
        } else if (subject.kind === "command") {
            commandSubjects.push(subject as Extract<Subject, {kind: "command"}>);
        } else {
            base.others.push(subject as {kind: string; value: string});
        }
    }
    if (commandSubjects.length === 0) return {views: [{...base, paths, unresolvedPaths: unresolved, argv: null, opaqueText: null, redirectWrites: false, changesVariables: false}], opaque: false, changesVariables: false, hasCommand: false};

    const views: CallView[] = [];
    let opaque = false;
    // 先把所有命令解析出来再算重定向：`cd` 写在哪一段都可能影响别处的相对路径（`(cd x; ...) > f` 也算），按整次调用偏紧地算。
    const parsedSubjects = commandSubjects.map(({dialect: id, text}) => {
        const dialect = dialects(id);
        if (dialect === undefined) return {text, dialect: null, commands: null, changesVariables: false};
        try {
            const result = dialect.parse(text);
            if ("opaque" in result) return {text, dialect, commands: null, changesVariables: false};
            return {text, dialect, commands: result.commands.length === 0 ? [{argv: [], redirects: []}] : result.commands, changesVariables: result.changesVariables};
        } catch {
            // 原有行为：方言抛错按看不懂算（偏紧），这次调用照样会问或被拒。
            return {text, dialect, commands: null, changesVariables: false};
        }
    });
    // 改过的变量管到同一次调用里的每条命令（输出 13），不只是写着赋值的那一段。
    const changesVariables = parsedSubjects.some((item) => item.changesVariables);
    const movedDirectory = parsedSubjects.some((item) => item.commands?.some((command) => CHANGES_DIRECTORY.has(command.argv[0] ?? "")) === true);
    for (const {text, dialect, commands} of parsedSubjects) {
        if (dialect === null || commands === null) {
            opaque = true;
            views.push({...base, paths, unresolvedPaths: unresolved, argv: null, opaqueText: text, redirectWrites: false, changesVariables});
            continue;
        }
        for (const command of commands) {
            let viewUnresolved = unresolved;
            const redirects = command.redirects.filter((item) => item.write).flatMap((item): PathSubject[] => {
                const target = item.literal ? redirectTarget(item.target, files, movedDirectory) : null;
                if (target === null) {
                    viewUnresolved = true;
                    return [];
                }
                return [{access: "write", address: target}];
            });
            views.push({...base, paths: [...paths, ...redirects], unresolvedPaths: viewUnresolved, argv: command.argv, opaqueText: null, redirectWrites: command.redirects.some((item) => item.write), changesVariables});
        }
    }
    return {views, opaque, changesVariables, hasCommand: true};
}

/**
 * 这些记成前缀等于放开任意代码或任意删除，不给“本会话都批准”（名单参照 Codex）。后一行是参数就能让它删、写或执行别的程序的
 * （`find -delete`、`sed -i` 与 `e`、`awk` 的 `system()`、`tar --to-command`，输出 18）：命令不判只读之后，读命令也要问、也带这个
 * 按钮，用户在 `find -name` 上点了它，记下的 `find *` 就放开了 `find -delete`。`sort`、`uniq`、`jq`、`file`、`tree` 同理（`sort
 * --compress=sh` 执行文件内容、`uniq` 写第二个参数、`jq -i` 原地改写、`tree -R` 与 `file -C` 写文件）；`hash -p` 把命令名绑到别的程序。
 */
const TOO_WIDE = new Set([
    "bash", "sh", "dash", "zsh", "fish", "pwsh", "powershell", "python", "python3", "node", "bun", "deno", "perl", "ruby", "php", "lua", "osascript", "sudo", "su", "doas", "rm", "dd", "chmod", "chown", "ssh", "scp", "curl", "wget", "env", "exec",
    "find", "sed", "awk", "gawk", "mawk", "nawk", "tar", "sort", "uniq", "jq", "file", "tree", "hash",
]);
/** 第二个词是子命令的：前缀到子命令；没有子命令（`git --help`）不记。 */
const HAS_SUBCOMMAND = new Set(["git", "npm", "pnpm", "yarn", "cargo", "go", "docker", "kubectl", "gh", "uv", "pip", "pip3"]);

/**
 * 命令名还是路径（系统目录下的已取成文件名）：`./x.sh`、`tmp://x.sh` 是模型免问就能改写的文件（自有目录，输出 26），记成前缀
 * 等于以后改了内容照样放行（输出 18）。Windows 写法（`C:\tools\x.cmd`、`.\x.cmd`、盘符相对的 `C:x.cmd`）同样是路径：桌面版发 Windows，
 * 那里不要执行位，写进自有目录的 `.cmd` 就能跑。
 */
const isPath = (name: string): boolean => name.includes("/") || name.includes("\\") || /^[A-Za-z]:/u.test(name);

function commandPrefix(argv: readonly string[]): string | null {
    const [name, sub] = argv;
    if (name === undefined || TOO_WIDE.has(name) || isPath(name)) return null;
    if (!HAS_SUBCOMMAND.has(name)) return `${name} *`;
    return sub === undefined || sub.startsWith("-") || sub.includes("$") ? null : `${name} ${sub} *`;
}

/**
 * “本会话都批准”要记的规则（permissions.md 输出 18）：每条命令一条前缀。规则合并时每条命令都要命中放行（输出 12），所以复合命令里
 * 的每一条都要记，`cd a && touch b` 记 `cd *` 与 `touch *`。看不懂、改了变量（记下的放行规则对它不生效，输出 13）、有写重定向、
 * 前缀太宽时不能记。
 */
function rememberFor(tool: string, views: Views): {readonly label: string; readonly rules: readonly Rule[]} | false {
    if (views.opaque || views.changesVariables) return false;
    const list = views.views;
    if (list.some((view) => view.redirectWrites)) return false;
    const prefixes = list.map((view) => commandPrefix(view.argv ?? []));
    if (prefixes.length === 0 || prefixes.some((prefix) => prefix === null)) return false;
    const unique = [...new Set(prefixes as string[])];
    return {label: unique.join("、"), rules: unique.map((pattern) => ({tool, when: {type: "command", pattern}, action: "allow"}))};
}
