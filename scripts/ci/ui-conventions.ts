/**
 * 弹窗用法的机检（packages/nb-ui/docs/ui-development-spec.md 的“4.2 同类零件的分工”）：由 `governance:check` 调用，违反即失败；
 * 也可以单独运行。
 *
 * 三条规则，都只看同一个 `.vue` 模板里写出来的东西：
 * 1. 挡页面要写理由：每个 `ModalDialog` 元素前面紧挨着一行 `<!-- 挡页面：<类别>，<理由> -->`，类别是确认、阻断、只看、网页表单、例外之一。
 * 2. 有输入要绑 `dirty`：`ModalDialog`、`FloatingWindow` 自己的子树里（不算里面再开的框）有输入控件时，元素上要绑 `dirty`（任何值，
 *    包括 `:dirty="false"`）。`v-bind="对象"` 展开时看不出里面有没有，不报。输入在子组件里时这里看不到，由组件在开发构建里的提醒兜住。
 * 3. 挡页面的框里不开窗口：`ModalDialog` 的子树里出现 `FloatingWindow`（窗口会落在遮罩之下，用不了）。
 *
 * 组件按 `<script>` 里的导入认（解析成语法树，注释与字符串里的 `import` 不算）：从 nb-ui 或插件 SDK 的组件入口具名导入的
 * `ModalDialog`、`FloatingWindow` 与输入组件（含 `as` 别名），`import * as ui` 之后模板里的 `<ui.ModalDialog>`，以及 nb-ui 自己按
 * 相对路径默认导入的同名文件。别的来源的同名组件不认；`<component :is>` 与本地再导出的包装不追。
 *
 * 解析模板必须传 `comments: true`：`NODE_ENV=production` 时编译器缺省丢掉注释，规则 1 会把每个框都报出来。
 */

import {readFileSync} from "node:fs";
import {dirname, join, normalize} from "node:path";

import {babelParse, parse} from "vue/compiler-sfc";
import type {SFCDescriptor, SFCScriptBlock} from "vue/compiler-sfc";

import {git} from "#scripts/ci/agent-governance-contract";

export type UiConventionRule = "modal-reason" | "dirty" | "window-in-modal";

export type UiConventionFinding = {path: string; line: number; rule: UiConventionRule; detail: string};

// 模板语法树的类型从 SFC 描述里推出来：编译器内核的节点类型没有从 `vue/compiler-sfc` 导出。
type TemplateRoot = NonNullable<NonNullable<SFCDescriptor["template"]>["ast"]>;
type TemplateChild = TemplateRoot["children"][number];
type TemplateElement = Extract<TemplateChild, {tag: string}>;

/** 编译器内核的节点种类编号（`NodeTypes`），只用到这两种。 */
const TEXT_NODE = 2;
const COMMENT_NODE = 3;

const SPEC = "packages/nb-ui/docs/ui-development-spec.md 的“4.2 同类零件的分工”";
const REASON = /^\s*挡页面：(?:确认|阻断|只看|网页表单|例外)，\S/u;
// nb-ui 里填值的组件：框里有它们就算有输入。
const NB_UI_INPUTS: ReadonlySet<string> = new Set(["Input", "Textarea", "Select", "SearchSelect", "NumberInput", "TagInput", "DateInput", "Checkbox", "CheckboxGroup", "RadioGroup", "Switch", "Slider"]);
const NATIVE_INPUTS: ReadonlySet<string> = new Set(["input", "textarea", "select"]);
// 组件只认从这些入口导入的：别的包可能有自己的同名组件。
const NB_UI_SOURCE = /^(?:@notnotype\/nb-ui(?:\/|$)|@notnotype\/nb-plugin-sdk\/components$|#sdk\/components$)/u;
const NB_UI_COMPONENTS_DIR = "packages/nb-ui/src/components/";

// 只读的旧应用不查；Lab 场景、草稿与测试不是产品里的调用处。
const SKIPPED = [/^packages\/neuro-book-legacy\//u, /\/lab\//u, /\/drafts\//u, /\.test\.vue$/u, /\/__tests__\//u];

type Kind = "modal" | "window" | "input";

const kindByName = (name: string): Kind | null => {
    if (name === "ModalDialog") return "modal";
    if (name === "FloatingWindow") return "window";
    return NB_UI_INPUTS.has(name) ? "input" : null;
};

/** 本文件里 nb-ui 组件的本地名到种类，以及整包导入的命名空间（模板里写成 `<ui.ModalDialog>`）。 */
type ComponentKinds = {readonly tags: ReadonlyMap<string, Kind>; readonly namespaces: ReadonlySet<string>};

function componentKinds(path: string, scripts: ReadonlyArray<SFCScriptBlock | null>): ComponentKinds {
    const tags = new Map<string, Kind>();
    const namespaces = new Set<string>();
    for (const script of scripts) {
        if (script === null) continue;
        let body;
        try {
            body = babelParse(script.content, {sourceType: "module", plugins: script.lang === "tsx" || script.lang === "jsx" ? ["typescript", "jsx"] : ["typescript"]}).program.body;
        } catch {
            // 脚本的语法错误由类型检查与构建报。
            continue;
        }
        for (const statement of body) {
            if (statement.type !== "ImportDeclaration" || statement.importKind === "type") continue;
            const source = statement.source.value;
            const relativeNbUi = source.startsWith(".") && normalize(join(dirname(path), source)).startsWith(NB_UI_COMPONENTS_DIR);
            if (!relativeNbUi && !NB_UI_SOURCE.test(source)) continue;
            for (const specifier of statement.specifiers) {
                if (specifier.type === "ImportNamespaceSpecifier") {
                    namespaces.add(specifier.local.name);
                    continue;
                }
                // 默认导入只认 nb-ui 自己按相对路径导入的同名 `.vue`。
                const name = specifier.type === "ImportSpecifier"
                    ? specifier.importKind === "type" ? null : specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value
                    : relativeNbUi ? /(\w+)\.vue$/u.exec(source)?.[1] ?? null : null;
                const kind = name === null ? null : kindByName(name);
                if (kind !== null) tags.set(specifier.local.name, kind);
            }
        }
    }
    return {tags, namespaces};
}

const pascal = (tag: string): string => tag.replace(/(?:^|-)([a-z])/gu, (_, letter: string) => letter.toUpperCase());

function isElement(node: TemplateChild): node is TemplateElement {
    return "tag" in node;
}

function childrenOf(node: TemplateChild): readonly TemplateChild[] {
    return isElement(node) ? node.children : [];
}

/** 元素上有没有绑 `dirty`：静态属性、`:dirty`，或看不出内容的 `v-bind="对象"`。 */
function bindsDirty(element: TemplateElement): boolean {
    return element.props.some((prop) => {
        if (!("arg" in prop)) return prop.name === "dirty";
        if (prop.name !== "bind") return false;
        return prop.arg === undefined || ("content" in prop.arg && prop.arg.content === "dirty");
    });
}

/** 模板里的 `.vue` 一处违规一条；没有模板或解析失败时没有发现（语法错误由类型检查与构建报）。 */
export function scanUiConventions(path: string, source: string): UiConventionFinding[] {
    const {descriptor, errors} = parse(source, {filename: path, templateParseOptions: {comments: true}});
    const root = descriptor.template?.ast;
    if (errors.length > 0 || root === undefined || root === null) return [];
    const kinds = componentKinds(path, [descriptor.script, descriptor.scriptSetup]);
    const kindOf = (node: TemplateChild): Kind | null => {
        if (!isElement(node)) return null;
        if (NATIVE_INPUTS.has(node.tag)) return "input";
        const dot = node.tag.indexOf(".");
        if (dot > 0) return kinds.namespaces.has(node.tag.slice(0, dot)) ? kindByName(node.tag.slice(dot + 1)) : null;
        return kinds.tags.get(node.tag) ?? kinds.tags.get(pascal(node.tag)) ?? null;
    };
    const findings: UiConventionFinding[] = [];
    const report = (node: TemplateElement, rule: UiConventionRule, detail: string): void => {
        findings.push({path, line: node.loc.start.line, rule, detail: `${detail}（${SPEC}）`});
    };

    /** 子树里第一个满足条件的元素；`stopAt` 为真的元素自己和它下面都不看。 */
    const find = (nodes: readonly TemplateChild[], match: (node: TemplateChild) => boolean, stopAt: (node: TemplateChild) => boolean): TemplateElement | null => {
        for (const node of nodes) {
            if (stopAt(node)) continue;
            if (isElement(node) && match(node)) return node;
            const inner = find(childrenOf(node), match, stopAt);
            if (inner !== null) return inner;
        }
        return null;
    };

    const visit = (nodes: readonly TemplateChild[]): void => {
        let previous: TemplateChild | null = null;
        for (const node of nodes) {
            if (node.type === TEXT_NODE && "content" in node && typeof node.content === "string" && node.content.trim() === "") continue;
            const kind = kindOf(node);
            if (isElement(node) && (kind === "modal" || kind === "window")) {
                const name = kind === "modal" ? "ModalDialog" : "FloatingWindow";
                if (kind === "modal") {
                    const comment = previous !== null && previous.type === COMMENT_NODE && "content" in previous && typeof previous.content === "string" ? previous.content : null;
                    if (comment === null || !REASON.test(comment)) report(node, "modal-reason", "ModalDialog 前面要紧挨着一行注释 <!-- 挡页面：<确认|阻断|只看|网页表单|例外>，<一句理由> -->；不属于这几类的改用 FloatingWindow 或 Popover");
                    const nestedWindow = find(node.children, (inner) => kindOf(inner) === "window", () => false);
                    if (nestedWindow !== null) report(nestedWindow, "window-in-modal", "ModalDialog 里不开 FloatingWindow：窗口会落在遮罩之下，用不了");
                }
                if (!bindsDirty(node)) {
                    const input = find(node.children, (inner) => kindOf(inner) === "input", (inner) => kindOf(inner) === "modal" || kindOf(inner) === "window");
                    if (input !== null) report(node, "dirty", `${name} 里有输入控件（第 ${String(input.loc.start.line)} 行的 <${input.tag}>），要绑 dirty：有改动时为真；确实不需要时写 :dirty="false"`);
                }
            }
            visit(childrenOf(node));
            previous = node;
        }
    };
    visit(root.children);
    return findings;
}

/** 仓库里要查的 `.vue`：各包 `src` 下的，去掉旧应用、Lab、草稿与测试。 */
function scannedFiles(repoRoot: string): string[] {
    return git(repoRoot, ["ls-files", "--cached", "--others", "--exclude-standard"])
        .split("\n")
        .filter((path) => /^packages\/[^/]+\/src\/.*\.vue$/u.test(path) && !SKIPPED.some((pattern) => pattern.test(path)))
        .sort();
}

export function uiConventionFindings(repoRoot: string): UiConventionFinding[] {
    const findings: UiConventionFinding[] = [];
    for (const path of scannedFiles(repoRoot)) {
        let source: string;
        try {
            source = readFileSync(join(repoRoot, path), "utf8");
        } catch {
            // 列在 Git 里但工作区已删的文件：没有可查的源码。
            continue;
        }
        findings.push(...scanUiConventions(path, source));
    }
    return findings;
}

/** `governance:check` 的失败条目：每处违规一条。 */
export function uiConventionFailures(repoRoot: string): string[] {
    return uiConventionFindings(repoRoot).map((finding) => `弹窗规则 ${finding.rule}：${finding.path}:${String(finding.line)} ${finding.detail}`);
}

if (import.meta.main) {
    // 单独运行：给了文件就只查这些文件（相对仓库根），否则查整个仓库。
    const repoRoot = process.cwd();
    const paths = process.argv.slice(2);
    const findings = paths.length > 0 ? paths.flatMap((path) => scanUiConventions(path, readFileSync(join(repoRoot, path), "utf8"))) : uiConventionFindings(repoRoot);
    console.log(JSON.stringify({schema: "nbook.ui-conventions-report/v1", findings}, null, 2));
}
