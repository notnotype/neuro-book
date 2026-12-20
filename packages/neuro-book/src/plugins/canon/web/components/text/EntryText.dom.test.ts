/**
 * EntryText（同名 .md，docs/specs/canon/author-ui.md 输出 10；canon.rendering 输出 7）：源文按条目文法排版，活的标签换成值表里对应的项；
 * 值是按钮，未知、不完整与“改过”标记；点值发 value（这一处），开着的那一处贴着一个浮层，里面是来历插槽（输出 11）；条目引用发 entry；
 * 条件只画生效的那一支；出错的块、值表对不上的块写纯文本与原因。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ComponentViewContext} from "../../component-views";
import {canonCatalogs} from "../../text";
import {failingView, TagProbe, tagScene} from "../../testing/tags";
import type {EntryTextBlock, EntryTextValue} from "./entry-text";
import EntryText from "./EntryText.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

/** 一块：源文与值表；值表每项的起点按它对应的标签在源文里第几次出现算。 */
function block(id: string, source: string, items: ReadonlyArray<readonly [string, Record<string, unknown>]>): EntryTextBlock {
    let cursor = 0;
    const values = items.map(([tag, item]) => {
        const start = source.indexOf(tag, cursor);
        if (start < 0) throw new Error(`no ${tag}`);
        cursor = start + 1;
        return {tag: /^<(\w+)/u.exec(tag)![1], start, ...item} as unknown as EntryTextValue;
    });
    return {id, source, values};
}
const value = (path: string, display: string, extra: Record<string, unknown> = {}) => ({path, entry: null, label: path.split(".")[1], raw: display, display, ...extra});

const blocks: EntryTextBlock[] = [
    block("b1", '## 近况\n\n她有 <V of="panel.存款" /> 元，<V of="panel.魔力" />。', [['<V of="panel.存款"', value("panel.存款", "900")], ['<V of="panel.魔力"', value("panel.魔力", "未知", {raw: null, unknown: true})]]),
    block("b2", '哥哥是 <Ref id="e2" />，<Ref id="e3" />。', [['<Ref id="e2"', {id: "e2", name: "星瑾", deleted: false}], ['<Ref id="e3"', {id: "e3", name: "旧人", deleted: true}]]),
    block("b3", '他的存款是 <V entry="e2" of="panel.存款" />', [["<V entry", value("panel.存款", "50", {entry: "e2"})]]),
    {id: "b4", error: {message: "不认识的写法"}, text: "<div>旧</div>"},
];

function text(props: Record<string, unknown> = {}) {
    const wrapper = mount(EntryText, {
        props: {blocks, self: "e1", marks: {"panel.存款": "第 2 章改过"}, ...props},
        slots: {origin: ({address}: {address: {entry: string; path: string}}) => h("p", {"data-slot": ""}, `来历 ${address.entry} ${address.path}`)},
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    return wrapper;
}

describe("EntryText", () => {
    it("排版与值：标题、段落；值是按钮，未知写“未知”用警告色，本条目改过的值后面有标记，别的条目的值没有", () => {
        const wrapper = text();
        // 页面的 h1 是条目名，文字里的标题降一级：`##` 画成 h3。
        expect(wrapper.get("h3").text()).toBe("近况");
        const values = wrapper.findAll("[data-value]");
        expect(values.map((item) => item.text())).toEqual(["900", "未知", "50"]);
        expect(values[0]!.attributes("aria-label")).toBe("存款：900");
        expect(values[1]!.classes()).toContain("text-[var(--status-warning)]");
        expect(wrapper.get("[data-block='b1']").text()).toContain("900第 2 章改过");
        expect(wrapper.get("[data-block='b3']").text()).not.toContain("改过");
    });

    it("没有主文字（输出 39）：能写时是一行淡字“写点什么…”（读屏名“开始写”），点了发 edit；写不了时不能点、悬停写原因；不能写的读者看到“还没有主文字”", async () => {
        const editable = text({blocks: [], editable: true});
        const prompt = editable.get("[data-text-empty]");
        expect(prompt.element.tagName).toBe("BUTTON");
        expect(prompt.text()).toBe("写点什么…");
        expect(prompt.attributes("aria-label")).toBe("开始写");
        expect(editable.text()).not.toContain("还没有主文字");
        await prompt.trigger("click");
        expect(editable.emitted("edit")).toHaveLength(1);
        await editable.setProps({editReason: "先不算计划"});
        expect((prompt.element as HTMLButtonElement).disabled).toBe(true);
        expect(prompt.attributes("title")).toBe("先不算计划");
        editable.unmount();

        const reader = text({blocks: []});
        expect(reader.get("[data-text-empty]").element.tagName).toBe("P");
        expect(reader.get("[data-text-empty]").text()).toBe("还没有主文字");
    });

    it("点值发 value（这一处）；开着的那一处贴着浮层，里面是来历插槽，读屏名字是“某某的来历”；同一字段出现两次时只按下被点的那一个", async () => {
        const twice = block("twice", '<V of="panel.存款" /> 又是 <V of="panel.存款" />', [['<V of="panel.存款"', value("panel.存款", "900")], ['<V of="panel.存款"', value("panel.存款", "900")]]);
        const closed = text({blocks: [twice]});
        await closed.findAll("[data-value]")[1]!.trigger("click");
        const place = closed.emitted("value")![0]![0] as string;
        expect(place).toBe(closed.findAll("[data-value]")[1]!.attributes("data-place"));
        // 被点的按钮带着焦点卸掉，焦点落到 body 时原语会当作焦点移到外面：先让它离开。
        (document.activeElement as HTMLElement | null)?.blur();
        closed.unmount();
        mounted.splice(mounted.indexOf(closed), 1);

        const wrapper = text({blocks: [twice], open: place});
        await flushPromises();
        await vi.waitFor(() => expect(document.body.querySelector("[data-origin-popover]")).not.toBeNull());
        expect(document.body.querySelector("[data-origin-popover] [data-slot]")?.textContent).toBe("来历 e1 panel.存款");
        expect(document.body.querySelector("[data-origin-popover]")?.closest("[role='dialog']")?.getAttribute("aria-label")).toBe("存款的来历");
        // 打开时焦点进浮层（读屏读出它的名字）。
        await vi.waitFor(() => expect(document.activeElement?.closest("[data-origin-popover]")).not.toBeNull());
        expect(wrapper.findAll("[data-value]").map((item) => item.attributes("aria-expanded"))).toEqual(["false", "true"]);
    });

    it("Esc 关上：发 close，焦点回到那个值；点页面里别处同样发 close；点到页面外只收起、不发 close，重新挂上时照记下的打开", async () => {
        const page = document.createElement("div");
        page.setAttribute("data-entry-page", "");
        const outside = document.createElement("button");
        document.body.append(page, outside);
        // 同宿主：收到 close 就清掉开着的那一处。
        const open = (place?: string) => {
            const wrapper = mount(EntryText, {props: {blocks, self: "e1", ...(place === undefined ? {} : {open: place}), onClose: () => void wrapper.setProps({open: undefined})}, slots: {origin: () => h("button", {"data-slot": ""}, "来历")}, global: {provide: provideText(port)}, attachTo: page});
            mounted.push(wrapper);
            return wrapper;
        };
        const place = open().findAll("[data-value]")[0]!.attributes("data-place")!;
        const wrapper = open(place);
        const popover = () => document.body.querySelector<HTMLElement>("[data-origin-popover]");
        await vi.waitFor(() => expect(popover()).not.toBeNull());
        popover()!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(wrapper.emitted("close")).toHaveLength(1));
        await vi.waitFor(() => expect(document.activeElement?.getAttribute("data-place")).toBe(place));

        // 记下的那一处还在（宿主还没清）时，点页面外：只收起。
        const kept = open(place);
        await vi.waitFor(() => expect(popover()).not.toBeNull());
        // 原语在浮层挂上之后用零延迟的定时器才装“点到外面”的监听：等同样的一个定时器再点。
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 0));
        outside.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await vi.waitFor(() => expect(popover()).toBeNull());
        expect(kept.emitted("close")).toBeUndefined();
        // 收起期间那个值不算展开；再点它：重新展开，不发 value（宿主收到会当作再点一下关上）。
        const keptValue = kept.findAll("[data-value]")[0]!;
        expect(keptValue.attributes("aria-expanded")).toBe("false");
        await keptValue.trigger("click");
        await vi.waitFor(() => expect(popover()).not.toBeNull());
        expect(kept.emitted("value")).toBeUndefined();
        expect(keptValue.attributes("aria-expanded")).toBe("true");
        kept.unmount();
        mounted.splice(mounted.indexOf(kept), 1);
        // 重新挂上（切到别的标签再回来）：照记下的打开。
        const again = open(place);
        await vi.waitFor(() => expect(popover()).not.toBeNull());
        // 点页面里别处：清掉。
        page.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await vi.waitFor(() => expect(again.emitted("close")).toHaveLength(1));
    });

    it("条目引用是链接，已删除的不可点；出错的块写纯文本与原因", async () => {
        const wrapper = text();
        const refs = wrapper.get("[data-block='b2']").findAll("button");
        expect(refs.map((item) => item.text())).toEqual(["星瑾"]);
        await refs[0]!.trigger("click");
        expect(wrapper.emitted("entry")).toEqual([["e2"]]);
        expect(wrapper.get("[data-block='b2']").text()).toContain("旧人");
        expect(wrapper.get("[data-block-error]").text()).toBe("<div>旧</div>这一块没有渲染出来：不认识的写法");
    });

    it("Markdown 的各种写法照章节的正文画：强调的两种写法、表格、有序列表、链接只留文字、图片写说明、换行", () => {
        const source = "**粗** *斜* ~~删~~ <strong>粗二</strong> <b>粗三</b> <em>斜二</em> <i>斜三</i> <del>删二</del> <s>删三</s>\n\n| 甲 | 乙 |\n| - | - |\n| 一 | 二 |\n\n1. 第一\n2. 第二\n\n[链接文字](http://x) ![图的说明](a.png) 前<br>后";
        const drawn = text({blocks: [block("md", source, [])]}).get("[data-block='md']");
        expect(["strong", "em", "del"].map((tag) => drawn.findAll(tag).map((item) => item.text()))).toEqual([["粗", "粗二", "粗三"], ["斜", "斜二", "斜三"], ["删", "删二", "删三"]]);
        expect(drawn.findAll("td").map((item) => item.text())).toEqual(["甲", "乙", "一", "二"]);
        expect(drawn.findAll("ol li").map((item) => item.text())).toEqual(["第一", "第二"]);
        expect(drawn.findAll("p").at(-1)!.text()).toBe("链接文字 图的说明 前后");
        expect(drawn.findAll("p").at(-1)!.findAll("br")).toHaveLength(1);
    });

    it("记下的那一处不在了（块改了、值在没生效的支里）：发 close；块还没读到时不算", async () => {
        const hidden = block("hidden", '<If test="a.x">甲<Else />乙 <V of="panel.存款" /></If>', [["<If", {result: true, taken: 0}], ['<V of="panel.存款"', value("panel.存款", "900")]]);
        const gone = text({blocks: [hidden], open: "hidden@20#e1|panel.存款"});
        await flushPromises();
        await vi.waitFor(() => expect(gone.emitted("close")).toHaveLength(1));
        const loading = text({blocks: [], open: "b1@5#e1|panel.存款"});
        await flushPromises();
        expect(loading.emitted("close")).toBeUndefined();
    });

    it("嵌套过深的块（前后端不是同一版时内核没有拦下）整块按出错显示，不去递归画", () => {
        // 150 层读得出来、超过层数上限；2500 层在 V8 里读的时候就栈溢出。
        const quotes = (levels: number) => `${"> ".repeat(levels)}字`;
        const wrapper = text({blocks: [block("deep", quotes(150), []), block("deeper", quotes(2500), []), block("after", "后面一块", [])]});
        expect(wrapper.findAll("[data-block-error]").map((item) => item.text().split("这一块没有渲染出来：")[1])).toEqual(["nested more than 100 levels deep", "nested too deeply to read"]);
        expect(wrapper.get("[data-block='after']").text()).toBe("后面一块");
    });

    it("条件只画生效的那一支；判断未知时写“未知”；都不成立又没有 Else 时什么都不画", () => {
        const source = '<If test="panel.存款 > 100">有钱<ElseIf test="panel.魔力 > 0" />有魔力<Else />都没有</If>';
        const at = (taken: number | null, results: readonly [boolean | null, boolean | null]) => block("c", source, [["<If", {result: results[0], taken}], ["<ElseIf", {result: results[1]}]]);
        expect(text({blocks: [at(0, [true, null])]}).get("[data-block='c']").text()).toBe("有钱");
        expect(text({blocks: [at(2, [false, false])]}).get("[data-block='c']").text()).toBe("都没有");
        expect(text({blocks: [at(null, [false, null])]}).get("[data-block='c']").text()).toBe("未知");
        const none = block("d", '前<If test="panel.存款 > 100">有钱</If>后', [["<If", {result: false, taken: null}]]);
        expect(text({blocks: [none]}).get("[data-block='d']").text()).toBe("前后");
    });

    it("字面的标签照原文；正文里的实体画成它表示的字；读不到的值写原因；没登记的标签写“需要插件”", () => {
        const source = '写法是 `<V of="panel.存款" />`，\\<Ref id="e2" />，a &lt; b，<V of="panel.不在" />，<Plot id="x" />';
        const wrapper = text({blocks: [block("e", source, [['<V of="panel.不在"', value("panel.不在", "未知", {raw: null, unknown: true, unavailable: "没有这个字段"})], ["<Plot", {needsPlugin: true}]])]});
        expect(wrapper.get("[data-block='e']").text()).toBe('写法是 <V of="panel.存款" />，<Ref id="e2" />，a < b，没有这个字段，需要插件');
        expect(wrapper.get("[data-block='e']").find("code").exists()).toBe(true);
    });

    it("值表与源文对不上（起点不同、多出一项）：整块按出错显示，不按位置猜", () => {
        const item = {tag: "V", start: 0, ...value("panel.存款", "900")} as unknown as EntryTextValue;
        const wrapper = text({blocks: [{id: "f", source: '她有 <V of="panel.存款" />', values: [item]}, {id: "g", source: "没有标签", values: [item]}]});
        expect(wrapper.findAll("[data-block-error]").map((found) => found.text().split("这一块")[0])).toEqual(['她有 <V of="panel.存款" />', "没有标签"]);
        expect(wrapper.findAll("[data-value]")).toHaveLength(0);
    });
});

describe("登记的标签（author-ui.md 输出 10、48）", () => {
    const BAR = '她的魔力 <StatBar of="panel.魔力" />。';
    const registered = (display: string) => ({registered: true, attributes: {of: "panel.魔力"}, values: {"panel.魔力": value("panel.魔力", display)}, description: `一条“魔力”进度条，${display}`});
    const tagButton = (wrapper: ReturnType<typeof text>) => wrapper.get<HTMLElement>("[data-chip-tag='StatBar']").element;
    const tagPopover = () => document.body.querySelector<HTMLElement>("[data-chip-popover='tag']");

    it("登记表还没读到是等值；读到了、界面没交写描述并悬停写原因；写法对不上悬停写第一个问题", async () => {
        const scene = tagScene();
        const wrapper = text({blocks: [block("b1", BAR, [["<StatBar", registered("3,110")]])], tags: scene.kit});
        expect(tagButton(wrapper).dataset.chipState).toBe("pending");
        scene.load();
        await flushPromises();
        expect([tagButton(wrapper).dataset.chipState, tagButton(wrapper).textContent, tagButton(wrapper).title]).toEqual(["view-missing", "一条“魔力”进度条，3,110", "插件没有交这个标签的界面"]);
        await wrapper.setProps({blocks: [block("b1", "她 <StatBar />。", [["<StatBar", {invalid: {code: "unknown-tag", message: "<StatBar> needs of", reason: "missing-attribute", attribute: "of"}}]])]});
        expect([tagButton(wrapper).dataset.chipState, tagButton(wrapper).textContent, tagButton(wrapper).title]).toEqual(["invalid", "进度条", "当前值还没填"]);
    });

    it("浮层里是它读的字段（不写给模型的描述），块变了跟着现取；标签不在了就关上，浮层里开着的来历一起清掉", async () => {
        const scene = tagScene();
        scene.load();
        scene.publish("StatBar", TagProbe);
        const wrapper = text({blocks: [block("b1", BAR, [["<StatBar", registered("3,110")]])], tags: scene.kit});
        await flushPromises();
        tagButton(wrapper).click();
        await flushPromises();
        expect(tagPopover()?.textContent).toContain("3,110");
        expect(tagPopover()?.textContent).not.toContain("进度条，");
        const place = tagPopover()!.querySelector<HTMLElement>("[data-place]")!.dataset.place!;
        await wrapper.setProps({blocks: [block("b1", BAR, [["<StatBar", registered("99")]])], open: place});
        await flushPromises();
        expect(tagPopover()?.querySelector("[data-value]")?.textContent).toBe("99");
        await wrapper.setProps({blocks: [block("b1", "她的魔力没了。", [])]});
        await flushPromises();
        await vi.waitFor(() => expect(tagPopover()).toBeNull());
        expect(wrapper.emitted("close")?.length ?? 0).toBeGreaterThan(0);
    });

    it("登记了、界面交了：整个是一个按钮，读屏名是描述，里面是插件的组件；块级声明的标签也照行内画", async () => {
        const scene = tagScene([{id: "acme.cast.Gauge", declaration: {title: "仪表", display: "block", attributes: {of: {label: "读数", kind: "address", required: true}}, describe: [{text: "仪表"}], usage: "读数", looks: "一块仪表", example: '<Gauge of="panel.魔力" />'}}]);
        scene.load();
        scene.publish("Gauge", TagProbe);
        const source = '<Gauge of="panel.魔力" />';
        const wrapper = text({blocks: [block("b1", source, [["<Gauge", {...registered("3"), description: "仪表 3"}]])], tags: scene.kit});
        await flushPromises();
        const button = wrapper.get<HTMLElement>("[data-chip-tag='Gauge']").element;
        expect([button.tagName, button.getAttribute("aria-label"), button.dataset.chipState]).toEqual(["BUTTON", "仪表 3", "value"]);
        expect(button.querySelector<HTMLElement>("[data-probe]")?.dataset.probeDisplay).toBe("inline");
    });

    it("界面加载失败、画的时候出错：写描述，悬停写“界面出错了”；值换了再试一次", async () => {
        const broken = tagScene();
        broken.load();
        broken.publish("StatBar", new Error("加载不了"));
        const first = text({blocks: [block("b1", BAR, [["<StatBar", registered("1")]])], tags: broken.kit});
        await flushPromises();
        expect([tagButton(first).dataset.chipState, tagButton(first).title]).toEqual(["view-missing", "插件的界面出错了"]);

        const scene = tagScene();
        scene.load();
        scene.publish("StatBar", failingView((props) => props.values["panel.魔力"]?.display === "1"));
        const wrapper = text({blocks: [block("b1", BAR, [["<StatBar", registered("1")]])], tags: scene.kit});
        await flushPromises();
        await flushPromises();
        expect([tagButton(wrapper).dataset.chipState, tagButton(wrapper).title, tagButton(wrapper).textContent]).toEqual(["view-missing", "插件的界面出错了", "一条“魔力”进度条，1"]);
        await wrapper.setProps({blocks: [block("b1", BAR, [["<StatBar", registered("2")]])]});
        await flushPromises();
        expect(tagButton(wrapper).dataset.chipState).toBe("value");
        expect(tagButton(wrapper).querySelector("[data-probe]")).not.toBeNull();
    });
});

describe("版式（w00055 t08）：视图标签与模块里能就地改的值", () => {
    const VIEW = {title: "人物资料", display: "block" as const, component: "acme.cast.person", usage: "资料卡。", looks: "立绘与资料。", example: "<PersonFacts />"};
    /** 人物模块的读写入口（`ComponentViewContext` 里版式用到的几项）；`edit` 记下调用，编辑器与字段表画成可查的元素。 */
    function moduleContext(extra: Record<string, unknown> = {}) {
        const edits: unknown[] = [];
        const FieldEditor = defineComponent({props: {path: {type: String, required: true}, layout: {type: String, default: "popover"}, anchor: {type: Object, default: null}}, setup: (editor) => () => h("span", {"data-editor": editor.path, "data-layout": editor.layout, "data-anchored": editor.anchor === null ? "no" : "yes"})});
        const FieldTable = defineComponent({setup: () => () => h("div", {"data-field-table": ""})});
        const context = {
            entry: "xingxia", namespace: "character", blocked: null,
            declarations: [
                {id: "性格", label: "性格", kind: "text", hint: "遇事怎么反应，最在意什么"},
                {id: "说话方式", label: "说话方式", kind: "text"},
                {id: "现在的状态", label: "现在的状态", kind: "text", precision: "semantic"},
                {id: "立绘", label: "立绘", kind: "image"},
            ],
            edit: (path: string, options: unknown) => void edits.push([path, options]),
            FieldEditor, FieldTable, ...extra,
        };
        return {context: context as unknown as ComponentViewContext, edits};
    }
    const facts = {registered: true, attributes: {}, values: {}, description: "人物资料"};

    it("视图标签单独占一块：画成占满一行的块、不套按钮，界面收到这个模块的入口；写在行内时只是标题小块、不挂界面", async () => {
        const scene = tagScene([{id: "acme.cast.PersonFacts", declaration: VIEW}]);
        scene.load();
        scene.publish("PersonFacts", TagProbe);
        const {context} = moduleContext();
        const wrapper = text({blocks: [block("l1", "<PersonFacts />", [["<PersonFacts", facts]]), block("l2", "资料 <PersonFacts /> 在这", [["<PersonFacts", facts]])], tags: scene.kit, viewContext: (type: string) => (type === "acme.cast.person" ? context : null)});
        await flushPromises();
        const [alone, inline] = wrapper.findAll<HTMLElement>("[data-chip-tag='PersonFacts']").map((found) => found.element);
        expect([alone!.tagName, alone!.classList.contains("canon-tag--block"), alone!.closest("button"), alone!.querySelector<HTMLElement>("[data-probe]")?.dataset.probeContext]).toEqual(["DIV", true, null, "character:writable"]);
        expect([inline!.tagName, inline!.dataset.chipState, inline!.querySelector("[data-probe]"), inline!.textContent]).toEqual(["SPAN", "view-inline", null, "人物资料"]);
    });

    it("视图标签没交界面、加载失败：写原因，下面是这个模块的通用字段表；条目上没有这个模块写一句", async () => {
        const scene = tagScene([{id: "acme.cast.PersonFacts", declaration: VIEW}]);
        scene.load();
        const {context} = moduleContext();
        const wrapper = text({blocks: [block("l1", "<PersonFacts />", [["<PersonFacts", facts]])], tags: scene.kit, viewContext: () => context});
        await flushPromises();
        const missing = wrapper.get<HTMLElement>("[data-chip-tag='PersonFacts']");
        expect([missing.attributes("data-chip-state"), missing.text(), missing.find("[data-field-table]").exists()]).toEqual(["view-missing", "人物资料：插件没有交这个标签的界面", true]);
        scene.publish("PersonFacts", new Error("加载失败"));
        await flushPromises();
        expect(wrapper.get("[data-tag-fallback]").find("[data-field-table]").exists()).toBe(true);
        expect(wrapper.get("[data-tag-fallback]").text()).toContain("人物资料：插件的界面出错了");
        // 交了界面、画的时候抛错：同样写原因、下面是字段表。
        scene.publish("PersonFacts", failingView());
        await flushPromises();
        await flushPromises();
        expect([wrapper.get("[data-tag-fallback]").text(), wrapper.get("[data-tag-fallback]").find("[data-field-table]").exists()]).toEqual([expect.stringContaining("人物资料：插件的界面出错了"), true]);
        await wrapper.setProps({viewContext: () => null});
        expect(wrapper.get<HTMLElement>("[data-chip-tag='PersonFacts']").text()).toBe("这个条目上没有“人物资料”");
    });

    it("模块里能就地改的值：按钮带 data-edit、读屏名是“改某某”，点了开这个字段的编辑器；段落里只有它时用成段的编辑区；空着写提示", async () => {
        const {context, edits} = moduleContext();
        const source = '### 性格\n\n<V of="character.性格" />\n\n说话 <V of="character.说话方式" /> 呢';
        const wrapper = text({blocks: [block("l1", source, [['<V of="character.性格"', value("character.性格", "", {raw: null, unknown: true})], ['<V of="character.说话方式"', value("character.说话方式", "很冲")]])], module: "acme.cast.person", viewContext: () => context});
        await flushPromises();
        const [temper, speech] = wrapper.findAll<HTMLButtonElement>("[data-module-value]");
        expect([temper!.attributes("data-edit"), temper!.attributes("aria-label"), temper!.text()]).toEqual(["character.性格", "改性格：遇事怎么反应，最在意什么", "遇事怎么反应，最在意什么"]);
        expect(speech!.text()).toBe("很冲");
        // 空着、字段声明里没写提示：写“写点什么…”。
        await wrapper.setProps({blocks: [block("l1", '<V of="character.说话方式" />', [['<V of="character.说话方式"', value("character.说话方式", "", {raw: null, unknown: true})]])]});
        expect(wrapper.get("[data-module-value]").text()).toBe("写点什么…");
        await wrapper.setProps({blocks: [block("l1", source, [['<V of="character.性格"', value("character.性格", "", {raw: null, unknown: true})], ['<V of="character.说话方式"', value("character.说话方式", "很冲")]])]});
        expect(wrapper.findAll<HTMLElement>("[data-editor]").map((editor) => [editor.attributes("data-editor"), editor.attributes("data-layout"), editor.attributes("data-anchored")])).toEqual([["性格", "block", "yes"], ["说话方式", "popover", "yes"]]);
        await speech!.trigger("click");
        expect(edits).toEqual([["说话方式", {inline: true}]]);
        expect(wrapper.emitted("value")).toBeUndefined();
    });

    it("不能就地改的：同一字段的第二处、语义档与图片、别的命名空间与别的条目的值照主文字，点了看来历；写不了时值按钮不可用", async () => {
        const {context} = moduleContext({blocked: "先不算计划"});
        const source = '<V of="character.性格" /> <V of="character.性格" /> <V of="character.现在的状态" /> <V of="panel.魔力" /> <V entry="e2" of="character.性格" />';
        const wrapper = text({blocks: [block("l1", source, [
            ['<V of="character.性格"', value("character.性格", "迟钝")],
            ['<V of="character.性格"', value("character.性格", "迟钝")],
            ['<V of="character.现在的状态"', value("character.现在的状态", "在家")],
            ['<V of="panel.魔力"', value("panel.魔力", "3")],
            ['<V entry="e2"', {...value("character.性格", "开朗"), entry: "e2"}],
        ])], module: "acme.cast.person", viewContext: () => context});
        await flushPromises();
        const editable = wrapper.findAll<HTMLButtonElement>("[data-module-value]");
        expect(editable.map((button) => [button.attributes("data-edit"), button.element.disabled, button.attributes("title")])).toEqual([["character.性格", true, "先不算计划"]]);
        // 能改的是页面上先出现的那一处。
        expect(wrapper.findAll("[data-module-value], [data-value]").map((found) => found.attributes("data-module-value") ?? "")).toEqual(["character.性格", "", "", "", ""]);
        expect(wrapper.findAll("[data-value]").map((found) => found.attributes("data-value"))).toEqual(["e1|character.性格", "e1|character.现在的状态", "e1|panel.魔力", "e2|character.性格"]);
        await wrapper.findAll("[data-value]")[2]!.trigger("click");
        expect(wrapper.emitted("value")).toHaveLength(1);
    });

    it("条件里生效的那一支只有一个视图标签：照单独成段画成整块；没生效的支里同一字段先写的那一处不占“能改”，看得见的那一处能改", async () => {
        const scene = tagScene([{id: "acme.cast.PersonFacts", declaration: VIEW}]);
        scene.load();
        scene.publish("PersonFacts", TagProbe);
        const {context} = moduleContext();
        const shown = '<If test="character.性格 = 1">\n<PersonFacts />\n</If>';
        const hidden = '<If test="character.性格 = 1"><V of="character.性格" /><Else />性格 <V of="character.性格" /></If>';
        const wrapper = text({blocks: [
            block("l1", shown, [["<If", {result: true, taken: 0}], ["<PersonFacts", facts]]),
            block("l2", hidden, [["<If", {result: false, taken: 1}], ['<V of="character.性格"', value("character.性格", "迟钝")], ['<V of="character.性格"', value("character.性格", "迟钝")]]),
        ], tags: scene.kit, module: "acme.cast.person", viewContext: () => context});
        await flushPromises();
        const card = wrapper.get<HTMLElement>("[data-chip-tag='PersonFacts']");
        expect([card.element.tagName, card.classes("canon-tag--block"), card.find("[data-probe]").exists()]).toEqual(["DIV", true, true]);
        expect(wrapper.findAll("[data-module-value]").map((found) => found.attributes("data-module-value"))).toEqual(["character.性格"]);
    });
});
