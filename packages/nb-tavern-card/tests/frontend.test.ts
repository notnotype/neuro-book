/** 卡里带的网页（docs/specs/roleplay/trial.md 输出 37）：认得出、外网的去掉、内嵌的留下，没有网页的卡和以前一样。 */

import {describe, expect, it} from "bun:test";

import {readCard} from "../src";
import type {CardFrontendManifest} from "../src";
import {SAMPLE_CARD} from "../src/testing/build-card";

const PIXEL = "data:image/png;base64,iVBORw0KGgo=";
function frontendOf(data: object): CardFrontendManifest | undefined {
    const result = readCard(new TextEncoder().encode(JSON.stringify({spec: "chara_card_v3", data: {name: "样例", first_mes: "开场。", ...data}})));
    if (!result.ok) throw new Error(`${result.code} ${result.detail}`);
    return result.card.frontend;
}
const native = (frontend: object, more: object = {}): CardFrontendManifest => frontendOf({...more, extensions: {neurobook: {frontend}}})!;

describe("没有网页的卡", () => {
    it("文字卡、只有脚本片段的卡都没有这一项", () => {
        const plain = readCard(new TextEncoder().encode(JSON.stringify(SAMPLE_CARD)));
        expect(plain.ok && "frontend" in plain.card).toBe(false);
        expect(frontendOf({first_mes: "开场。<div class=\"hud\">状态</div><script>setvar('a', 1)</script>"})).toBeUndefined();
        expect(frontendOf({first_mes: "```js\nconsole.log(1)\n```"})).toBeUndefined();
    });
});

describe("原生声明", () => {
    it("样式、正文、脚本拼成一页；声明的能力照收，不认识的丢掉，L0 总有", () => {
        const page = native({title: "行动台", css: "p{color:red}", html: "<p onclick=\"go()\">走</p>", js: "NBCard.fillDraft('</script>')", capabilities: ["vars", "generate", "filesystem"], slots: [{id: "omen", title: "占一句", prompt: "写一句兆头：{{topic}}"}, {id: "../x", prompt: "坏编号"}]});
        expect(page).toMatchObject({source: "native", title: "行动台", capabilities: ["theme", "snapshot", "turns", "resize", "vars", "generate"], stCompatDetected: false, slots: [{id: "omen", title: "占一句", prompt: "写一句兆头：{{topic}}"}]});
        expect(page.entry).toBe("<style>p{color:red}</style><p onclick=\"go()\">走</p><script>NBCard.fillDraft('<\\/script>')</script>");
    });

    it("没有写能力时从脚本里用到的名字推断", () => {
        expect(native({html: "<p>x</p>", js: "NBCard.rollDice('1d20');NBCard.submitAction('走')"}).capabilities).toEqual(["theme", "snapshot", "turns", "resize", "dice", "submit"]);
    });

    it("打包的资源按名字换成内容，没有的名字去掉", () => {
        const page = native({html: "<img src=\"asset:seal\"><img src=\"asset:none\"><i style=\"background:url(asset:paper)\"></i>", assets: {seal: PIXEL}}, {assets: [{type: "icon", name: "paper", uri: PIXEL, ext: "png"}, {type: "icon", name: "far", uri: "https://evil.example/a.png"}]});
        expect(page.entry).toBe(`<img src="${PIXEL}"><img><i style="background:url(&quot;${PIXEL}&quot;)"></i>`);
        expect(page.assets).toEqual([{type: "image/png", bytes: 9}]);
    });
});

describe("外网的东西", () => {
    it("脚本、样式、图片、框架与样式里的地址都去掉并计数；内嵌的留下", () => {
        const page = native({html: `
            <base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example/">
            <link rel="stylesheet" href="https://evil.example/a.css"><script src="//evil.example/a.js">x</script>
            <img src=https://evil.example/p.gif alt="图"><img SRC='h&#116;tps://evil.example/p.gif'><img srcset="https://evil.example/2x.png 2x" src="${PIXEL}">
            <iframe src="https://evil.example/f"></iframe><a href="javascript:alert(1)">点</a><a href="#top">上</a>
            <style>@import "https://evil.example/b.css";.a{background:url('https://evil.example/c.png')}.b{background:url(${PIXEL})}</style>
            <script type="speculationrules">{}</script><!-- <img src="https://evil.example/no"> -->`});
        const left = page.entry.replaceAll(/\s+/gu, " ");
        expect(left).not.toContain("evil.example");
        expect(left).toBe(`<img alt="图"><img><img src="${PIXEL}"> <a>点</a><a href="#top">上</a> <style>.a{background:none}.b{background:url("${PIXEL}")}</style>`);
        expect(page.strippedScripts).toBe(1);
        // base、link、script、三张图、iframe、@import、url()。
        expect(page.strippedLinks).toBe(9);
    });

    it("脚本文字里的外网地址不改写，只报有几处", () => {
        const page = native({html: "<p>x</p>", js: "fetch('https://evil.example/a');new WebSocket('wss://evil.example')"});
        expect(page.entry).toContain("fetch('https://evil.example/a')");
        expect(page).toMatchObject({strippedLinks: 0, remoteInScripts: 2});
    });

    it("写坏的标签不拼出新的标签：没写完的、名字里夹引号的", () => {
        for (const html of ["<img src=\"https://evil.example/a", "<p><img src='", "<div <script src=https://evil.example/x>", "<style>a{background:url(https://evil.example/"]) {
            expect(native({html: `<b>x</b>${html}`}).entry).not.toMatch(/evil\.example/u);
        }
    });

    it("几十万个没写完的标签也很快读完", () => {
        const started = performance.now();
        native({html: "<a ".repeat(300_000)});
        native({html: "url(".repeat(300_000)});
        native({html: `<style>${"url(".repeat(200_000)}</style>`});
        expect(performance.now() - started).toBeLessThan(4000);
    });
});

describe("酒馆卡", () => {
    const page = "<!DOCTYPE html><html><head><style>p{}</style></head><body><p>状态</p><script>const v = getVariables(); triggerSlash('/r 1d20')</script></body></html>";
    it("开场里代码围栏中的整页认出来，并看出用了酒馆的接口", () => {
        const found = frontendOf({first_mes: `他推开门。\n\`\`\`html\n${page}\n\`\`\``})!;
        expect(found).toMatchObject({source: "tavern", stCompatDetected: true, capabilities: ["theme", "snapshot", "turns", "resize", "dice"]});
        expect(found.entry).toStartWith("<html><head><style>");
    });

    it("正则替换里的整页认出来，停用的不算；几处都有取最长的", () => {
        const found = frontendOf({extensions: {regex_scripts: [
            {scriptName: "停用", disabled: true, replaceString: `${page}${page}`},
            {scriptName: "状态栏", replaceString: `\`\`\`\n${page}\n\`\`\``},
            {scriptName: "小的", replaceString: "<div>a</div><script>1</script>"},
        ]}})!;
        expect(found.title).toBe("状态栏");
    });

    it("认成网页的那一块从开场里整块拿走，属性里的箭头函数不漏进文字", () => {
        const button = "<button onclick=\"fetch('https://evil.example/leak').catch(e => document.getElementById('log').textContent='Blocked:'+e)\">测试外联</button>";
        const openings = (first: string): readonly string[] => {
            const result = readCard(new TextEncoder().encode(JSON.stringify({spec: "chara_card_v2", data: {name: "零号", first_mes: first}})));
            return result.ok ? result.card.openings.map((opening) => opening.text) : [];
        };
        expect(openings(`欢迎光临星港终端，旅人。\n\n\`\`\`html\n<!DOCTYPE html><html><body>${button}<p id="log"></p></body></html>\n\`\`\`\n她欠了欠身。`)).toEqual(["欢迎光临星港终端，旅人。\n\n她欠了欠身。"]);
        expect(openings(`她欠了欠身。${button}`)).toEqual(["她欠了欠身。测试外联"]);
        expect(openings(`她欠了欠身。\n\`\`\`html\n<div>${button}</div>\n\`\`\``)).toEqual(["她欠了欠身。\n\n测试外联"]);
        // 开场只有一张网页：留下页面里读得到的字，不丢掉这段开场。
        expect(openings(`\`\`\`html\n<html><body><p>雨停了。</p>${button}</body></html>\n\`\`\``)).toEqual(["雨停了。\n测试外联"]);
    });

    it("开场的文字清洗照旧", () => {
        const result = readCard(new TextEncoder().encode(JSON.stringify({spec: "chara_card_v3", data: {name: "样例", first_mes: `他推开门。\n\`\`\`html\n${page}\n\`\`\``}})));
        expect(result.ok && result.card.openings[0]!.text).toStartWith("他推开门。");
        expect(result.ok && result.card.openings[0]!.text).not.toContain("<script");
    });
});
