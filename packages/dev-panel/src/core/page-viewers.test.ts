import {describe, expect, test} from "bun:test";
import {parse} from "parse5";
import {findCustomViewerImages, findCustomViewerScriptHit, pageViewerFlags} from "./page-viewers.js";

const images = (html: string) => findCustomViewerImages(parse(html, {sourceCodeLocationInfo: true})).map((entry) => entry.src);

describe("页面自己做的看图层", () => {
    test("带放大用 data 属性的元素：指出那张图，同一张只报一次", () => {
        const html = `<div data-zoom-src="img/a.webp"><img src="img/a.webp"><button data-zoom-src="img/a.webp">放大</button></div>
<a href="img/b.png" data-lightbox="g"><img src="img/b-thumb.png"></a>
<div id="lightbox" class="hidden"><img alt=""></div>`;
        expect(images(html)).toEqual(["img/a.webp", "img/b-thumb.png"]);
    });

    test("图片或外层元素的点击处理名字像放大", () => {
        expect(images(`<img src="a.png" onclick="openLightbox(this.src)"><figure onclick="zoom(this)"><img src="b.png"></figure>`)).toEqual(["a.png", "b.png"]);
    });

    test("判断不准的不报：别的点击处理、普通图片、值不是图片的属性、作者已标不放大", () => {
        expect(images(`<img src="a.png"><img src="b.png" onclick="pick('b')"><div data-zoom="2"><img src="c.png"></div>
<div data-full-src="docs/full.html"></div><div data-nbdev-no-zoom><img src="d.png" onclick="openLightbox(this.src)"></div>
<script>document.querySelectorAll("img").forEach((img) => img.addEventListener("click", show));</script>`)).toEqual([]);
    });

    test("页面里有 <dialog>：看图层多半就是它，返回键关得掉，不报", () => {
        expect(images(`<img src="a.png" onclick="openLightbox(this.src)"><dialog id="viewer"><img></dialog>`)).toEqual([]);
    });

    test("脚本层扫描：同时有点击监听与看图遮罩词时报精确行号；仅注释或无点击监听不报", () => {
        const script = [
            "// lightbox 在注释里不算",
            "/* zoomModal 块注释也不算",
            "   多行注释保持行号对齐 */",
            'const el = document.getElementById("imageViewer");',
            'el.addEventListener("click", () => el.classList.remove("open"));',
        ].join("\n");
        expect(findCustomViewerScriptHit(script, "app.js", 1)).toEqual({file: "app.js", line: 4, keyword: "imageViewer"});
        expect(findCustomViewerScriptHit(script, "index.html", 10)).toEqual({file: "index.html", line: 13, keyword: "imageViewer"});
        expect(findCustomViewerScriptHit('const x = "lightbox"; // 没有点击监听', "app.js")).toBeNull();
        expect(findCustomViewerScriptHit('// addEventListener("click", openLightbox)\nconst y = 1;', "app.js")).toBeNull();
    });

    test("脚本层扫描按真实 JS 词法跳过正则字面量里的引号：复现 t29 review v1 prototype/app.js:187 不误报", () => {
        const script = [
            "function escapeHtml(s) {",
            '  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/\'/g, "&#39;");',
            "}",
            "// ---- Build Lightbox Gallery for gap-board ----",
            'document.body.addEventListener("click", () => {});',
        ].join("\n");
        expect(findCustomViewerScriptHit(script, "prototype/app.js", 1)).toBeNull();
    });

    test("pageViewerFlags：准确识别页面里的 <dialog> 与 data-nbdev-no-zoom", () => {
        expect(pageViewerFlags(parse('<div data-nbdev-no-zoom><img src="a.png"></div>'))).toEqual({hasDialog: false, hasNoZoom: true});
        expect(pageViewerFlags(parse('<dialog id="v"></dialog>'))).toEqual({hasDialog: true, hasNoZoom: false});
        expect(pageViewerFlags(parse('<img src="a.png">'))).toEqual({hasDialog: false, hasNoZoom: false});
    });
});
