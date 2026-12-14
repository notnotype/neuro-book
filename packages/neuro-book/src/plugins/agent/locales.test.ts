/**
 * `nbook.agent` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）里斜杠命令说明的两份目录：键相同、占位相同。
 * 命令交回的内容读不懂时界面说的这一句（conversation.md 输出 69）还要写明命令已经执行、不引导重试。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

const placeholders = (text: string): string[] => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]!).sort();
const slash = (catalog: unknown): Record<string, string> => Object.fromEntries(Object.entries(flattenCatalog(catalog as never)).filter(([key]) => key.startsWith("conversation.slash.")));

describe("斜杠命令说明（conversation.slash.*）的目录", () => {
    it("两份目录键相同，同一个键的占位相同；出错与读不懂两句的占位只有 name", () => {
        const zh = slash(zhCN);
        const en = slash(enUS);
        expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
        for (const [key, text] of Object.entries(zh)) expect([key, placeholders(en[key]!)]).toEqual([key, placeholders(text)]);
        for (const key of ["conversation.slash.invalidOutput", "conversation.slash.failed"]) expect([key, placeholders(zh[key]!)]).toEqual([key, ["name"]]);
    });

    it("输出 69：读不懂的效果说“结果没有显示”并指向检查或更新插件，不断言“已执行”（内核拦下的写入没有生效），不说“出错了”，也不引导重试", () => {
        expect(zhCN.conversation.slash.invalidOutput).toBe("/{{name}} 的结果没有显示：插件交回的内容有问题，可以检查或更新这个插件");
        expect(enUS.conversation.slash.invalidOutput).toBe("The result of /{{name}} isn't shown: the plugin returned something invalid. Check or update the plugin.");
        for (const text of [zhCN.conversation.slash.invalidOutput, enUS.conversation.slash.invalidOutput]) expect(text).not.toMatch(/已执行|ran,|再试|try again/u);
    });
});

// ui/agent-conversation-view 验收 55：待发消息的叫法（补充说明、稍后发送、待发消息）在插件目录里也统一。
describe("待发消息的叫法（设置项、暂停原因、会话状态）", () => {
    it("继续方式的标题、说明与三个选项、暂停原因“空闲时加的”、会话状态“暂停的待发消息”都用新叫法", () => {
        expect(zhCN.settings.resumeMode.title).toBe("继续时怎么发暂停的待发消息");
        expect(zhCN.settings.resumeMode.description).toBe("停下或出错后暂停的待发消息，点继续或回车时怎么发");
        expect(zhCN.settings.resumeMode.choices.keep.title).toBe("保留原补充说明与稍后发送");
        expect(zhCN.settings.resumeMode.choices.followups.title).toBe("按先后逐条发送");
        expect(enUS.settings.resumeMode.title).toBe("Sending paused messages when you continue");
        expect(enUS.settings.resumeMode.description).toBe("How pending messages paused after a stop or an error are sent when you press Continue or Enter");
        expect(enUS.settings.resumeMode.choices.keep.title).toBe("Keep notes and send-later messages as they were");
        expect(enUS.settings.resumeMode.choices.followups.title).toBe("Send one by one, in order");
        expect(zhCN.conversation.held.idle).toBe("空闲时加的");
        expect(enUS.conversation.held.idle).toBe("Added while idle");
        expect(zhCN.tasks.held).toBe("有暂停的待发消息等你放行");
        expect(enUS.tasks.held).toBe("Paused pending messages waiting for you to release");
    });

    it("两份目录的用户可见文字里不再出现旧叫法“排队”“排着”“留着的话”“插话”“排的”与 queue（键名除外）", () => {
        for (const [locale, catalog] of [["zh-CN", zhCN], ["en-US", enUS]] as const) {
            const stale = Object.entries(flattenCatalog(catalog as never)).filter(([, text]) => /排队|排着|留着的话|插话|排的|queue/iu.test(text));
            expect({locale, stale}).toEqual({locale, stale: []});
        }
    });

    it("Lab 场景里写的英文暂停原因都是真实目录里的文字（场景按近似文字量截图，证据就不算数了）", async () => {
        const dir = new URL("../lab/web/fixtures/nb-agent-ui/", import.meta.url);
        // 带 {{name}} 的文字按模板匹配（“未能开始”的原因文字是模板填上另一条目录文字）。
        const templates = Object.values(flattenCatalog(enUS as never)).map((text) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\\\{\\\{[^}]*\\\}\\\}/gu, ".+")}$`, "u"));
        const found: string[] = [];
        for (const file of ["composer.scenes.ts", "view.scenes.ts"]) {
            const source = await Bun.file(new URL(file, dir)).text();
            for (const match of source.matchAll(/reason: (?:locale === "zh-CN" \? "[^"]*" : )?"([A-Za-z][^"]*)"/gu)) found.push(match[1]!);
        }
        // 至少扫到了几条：正则失效时不会因为什么都没扫到而通过。
        expect(found.length).toBeGreaterThanOrEqual(5);
        expect(found.filter((text) => !templates.some((template) => template.test(text)))).toEqual([]);
    });
});
