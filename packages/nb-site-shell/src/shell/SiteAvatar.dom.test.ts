import {mount, enableAutoUnmount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";

import SiteAvatar from "./SiteAvatar.vue";

enableAutoUnmount(afterEach);

/** 页面自己的地址：相对地址与同源地址按它解析，组件不能因为同源放行。 */
function visit(url: string): void {
    (window as unknown as {happyDOM: {setURL(next: string): void}}).happyDOM.setURL(url);
}

function shown(wrapper: ReturnType<typeof mount<typeof SiteAvatar>>): {image: string | null; text: string} {
    const image = wrapper.find("img");
    return {image: image.exists() ? image.attributes("src")! : null, text: wrapper.text()};
}

describe("SiteAvatar", () => {
    beforeEach(() => visit("http://site.test/account"));

    it("绝对的 https 地址显示图片，本站自己的也一样", () => {
        for (const src of ["https://pic.test/a.png", "HTTPS://pic.test/a.png", "https://site.test/avatars/a.png"]) {
            expect(shown(mount(SiteAvatar, {props: {name: "linxi", src}}))).toEqual({image: src, text: ""});
        }
    });

    it("明文 http（含同源）、data、相对地址、别的协议、解析不了的地址与没有地址时只显示首字，不放图片元素", () => {
        for (const src of [
            "http://pic.test/a.png",
            "http://site.test/a.png",
            "//pic.test/a.png",
            "/avatars/a.png",
            "a.png",
            "https:a.png",
            "data:image/png;base64,AAAA",
            "javascript:void 0",
            "ftp://pic.test/a.png",
            "https://[",
            "",
            null,
        ]) {
            expect({src, ...shown(mount(SiteAvatar, {props: {name: "linxi", src}}))}).toEqual({src, image: null, text: "l"});
        }
    });

    it("首字按码点取，扩展汉字与表情不被切成半个；名字为空时没有字", () => {
        expect(mount(SiteAvatar, {props: {name: "𠮷野"}}).text()).toBe("𠮷");
        expect(mount(SiteAvatar, {props: {name: "🪶羽"}}).text()).toBe("🪶");
        expect(mount(SiteAvatar, {props: {name: ""}}).text()).toBe("");
    });

    it("图片加载失败回退首字；地址换了重新试，换回失败过的地址也重新试", async () => {
        const wrapper = mount(SiteAvatar, {props: {name: "linxi", src: "https://pic.test/broken.png"}});
        await wrapper.get("img").trigger("error");
        expect(shown(wrapper)).toEqual({image: null, text: "l"});

        await wrapper.setProps({src: "https://pic.test/a.png"});
        expect(shown(wrapper)).toEqual({image: "https://pic.test/a.png", text: ""});

        await wrapper.setProps({src: "https://pic.test/broken.png"});
        expect(shown(wrapper)).toEqual({image: "https://pic.test/broken.png", text: ""});
    });

    it("换过地址后，上一张图迟到的失败不影响新图", async () => {
        const wrapper = mount(SiteAvatar, {props: {name: "linxi", src: "https://pic.test/slow.png"}});
        const previous = wrapper.get("img").element;
        await wrapper.setProps({src: "https://pic.test/a.png"});

        previous.dispatchEvent(new Event("error"));
        await wrapper.vm.$nextTick();
        expect(shown(wrapper)).toEqual({image: "https://pic.test/a.png", text: ""});
    });
});
