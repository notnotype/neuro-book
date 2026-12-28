import {describe, expect, test} from "bun:test";
import {parse} from "parse5";
import {findCustomViewerImages} from "./page-viewers.js";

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
});
