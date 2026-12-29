import {describe, expect, test} from "bun:test";
import {parseComponentRefTarget, scanComponentRefs, stripComponentRefSyntax} from "./component-ref.js";
import {parseQuestionMarkup} from "./questions.js";

describe("组件引用语法与选择器解析（component-ref）", () => {
    test("解析无作用域选择器、<scope>::<selector>、可选 ref: 前缀与 |tab=<tabId>", () => {
        expect(parseComponentRefTarget('[data-title-action="nbook.plot.title.cheat"]')).toEqual({
            raw: '[data-title-action="nbook.plot.title.cheat"]',
            scope: null,
            selector: '[data-title-action="nbook.plot.title.cheat"]',
            tab: null,
        });

        expect(parseComponentRefTarget("ref:WorkbenchSurface::[data-workbench-aux-header]")).toEqual({
            raw: "WorkbenchSurface::[data-workbench-aux-header]",
            scope: "WorkbenchSurface",
            selector: "[data-workbench-aux-header]",
            tab: null,
        });

        expect(parseComponentRefTarget("WorkflowRunsView::[data-workflow-runs]|tab=wf-panel")).toEqual({
            raw: "WorkflowRunsView::[data-workflow-runs]",
            scope: "WorkflowRunsView",
            selector: "[data-workflow-runs]",
            tab: "wf-panel",
        });

        // 显式 data-nbdev-tab 优先于行内 |tab=
        expect(parseComponentRefTarget("r2/demo-unified.html::.toolbar > button:nth-child(2)|tab=inline", "full")).toEqual({
            raw: "r2/demo-unified.html::.toolbar > button:nth-child(2)",
            scope: "r2/demo-unified.html",
            selector: ".toolbar > button:nth-child(2)",
            tab: "full",
        });
    });

    test("区分 CSS 伪元素、属性内竖线 [attr|=val] 与非法未闭合括号，不抛异常", () => {
        expect(parseComponentRefTarget('div[data-lang|="zh-CN"] > button::before')).toEqual({
            raw: 'div[data-lang|="zh-CN"] > button::before',
            scope: null,
            selector: 'div[data-lang|="zh-CN"] > button::before',
            tab: null,
        });

        expect(parseComponentRefTarget("")).toBeNull();
        expect(parseComponentRefTarget("ref:")).toBeNull();
        expect(parseComponentRefTarget("WorkbenchSurface::")).toBeNull();
        expect(parseComponentRefTarget('[data-unclosed="abc')).toBeNull();
        expect(parseComponentRefTarget("[data-unclosed")).toBeNull();
        expect(parseComponentRefTarget(":nth-child(2")).toBeNull();
        expect(parseComponentRefTarget(".btn\u0000")).toBeNull();
    });

    test("线性扫描 @[显示名称](ref:<target>)：不干扰普通链接与图片，支持复杂平衡选择器与转义跳过", () => {
        const prose = [
            "请对比 [设计规范](docs/spec.md) 与 ![示意图](shot.png)，重点核验",
            '@[本章剧情分屏钮](ref:[data-title-action="nbook.plot.title.cheat"])、',
            "@[自适应右栏 [第 1 层]](ref:WorkbenchSurface::.aux-head > button:not([hidden])) 以及",
            "@[工作流列表](ref:WorkflowRunsView::[data-workflow-runs]|tab=wf-panel)；",
            "转义写法 \\@[字面示例](ref:.literal) 与未闭合 @[坏引用](ref:[bad) 保持原样。",
        ].join(" ");

        const tokens = scanComponentRefs(prose);
        expect(tokens.map((t) => ({label: t.label, raw: t.target.raw, scope: t.target.scope, selector: t.target.selector, tab: t.target.tab}))).toEqual([
            {
                label: "本章剧情分屏钮",
                raw: '[data-title-action="nbook.plot.title.cheat"]',
                scope: null,
                selector: '[data-title-action="nbook.plot.title.cheat"]',
                tab: null,
            },
            {
                label: "自适应右栏 [第 1 层]",
                raw: "WorkbenchSurface::.aux-head > button:not([hidden])",
                scope: "WorkbenchSurface",
                selector: ".aux-head > button:not([hidden])",
                tab: null,
            },
            {
                label: "工作流列表",
                raw: "WorkflowRunsView::[data-workflow-runs]",
                scope: "WorkflowRunsView",
                selector: "[data-workflow-runs]",
                tab: "wf-panel",
            },
        ]);

        const stripped = stripComponentRefSyntax("点击 @[本章剧情分屏钮](ref:[data-title-action=\"nbook.plot.title.cheat\"]) 查看");
        expect(stripped).toBe("点击 本章剧情分屏钮 查看");
    });

    test("parseQuestionMarkup 兼容 data-nbdev-ref 与 @[...](ref:...)：0 误报问题、0 误收文件集引用，题面与选项标签干净还原显示名", async () => {
        const html = `<!doctype html>
<html>
<head><title>组件引用静态检查验证</title></head>
<body>
<section data-nbdev-question="q-shell" data-nbdev-type="single" data-nbdev-layout="ribbon">
    <h2>右栏 @[自适应第一层](ref:WorkbenchSurface::[data-workbench-aux-header]) 与分屏验收</h2>
    <p data-nbdev-desc>
        悬停 @[本章剧情分屏钮](ref:[data-title-action="nbook.plot.title.cheat"]) 或
        <button type="button" data-nbdev-ref="WorkflowRunsView::[data-workflow-runs]" data-nbdev-tab="wf-panel">工作流列表</button>
    </p>
    <div data-nbdev-option="pass">通过（含 @[本章剧情分屏钮](ref:[data-title-action="nbook.plot.title.cheat"])）</div>
    <div data-nbdev-option="revise">需调整 <span data-nbdev-ref="WorkbenchSurface::.aux-bar">右栏顶条</span></div>
    <div data-nbdev-lab="WorkbenchSurface" data-scene="default" data-nbdev-id="main-wb"></div>
</section>
</body>
</html>`;

        const parsed = await parseQuestionMarkup(html, "index.html");
        expect(parsed.problems).toEqual([]);
        expect(parsed.references).toEqual([]);
        expect(parsed.questions).toEqual([
            {
                id: "q-shell",
                type: "single",
                label: "右栏 自适应第一层 与分屏验收",
                options: [
                    {value: "pass", label: "通过（含 本章剧情分屏钮）"},
                    {value: "revise", label: "需调整 右栏顶条"},
                ],
                required: false,
                recommend: [],
                page: "index.html",
                line: 5,
            },
        ]);
    });
});
