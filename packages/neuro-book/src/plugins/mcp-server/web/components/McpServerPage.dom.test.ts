/**
 * McpServerPage（同名 .md；docs/specs/agent/mcp-server.md 输出 12）：总开关关着时收起、窗口的作品进了配置、换连接方式配置跟着变、
 * 复制交出的是显示的那份、复制的结果、书架读不到。配置的内容本身在 `../client-configs.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {mcpServerCatalogs} from "../text";
import McpServerPage from "./McpServerPage.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const XINGXIA = {id: "0b7c2f4e-8d51-4a8e-9f3a-2c6d1e5b7a90", title: "星瑕"};

type Props = {
    enabled?: boolean;
    origin?: string;
    current?: {id: string; title: string} | null;
    projects?: ReadonlyArray<{id: string; title: string}> | null;
    copyResult?: boolean;
    preferCommand?: boolean;
    defaultStateRoot?: boolean;
    commandStateRoot?: string | null;
    loadCommandTarget?: () => Promise<string | null>;
    portShifted?: boolean;
    serviceLabel?: string | null;
    onEnable?: () => Promise<void>;
};

async function render(options: Props = {}) {
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    engine.register("nbook.mcp-server", mcpServerCatalogs.catalogs, mcpServerCatalogs.source);
    const copied: string[] = [];
    const wrapper = mount(McpServerPage, {
        global: {provide: provideText(engine.port)},
        attachTo: document.body,
        props: {
            enabled: options.enabled ?? true,
            origin: options.origin ?? "http://127.0.0.1:4217",
            current: options.current === undefined ? XINGXIA : options.current,
            preferCommand: options.preferCommand ?? false,
            defaultStateRoot: options.defaultStateRoot ?? true,
            commandStateRoot: options.commandStateRoot ?? null,
            loadCommandTarget: options.loadCommandTarget,
            portShifted: options.portShifted ?? false,
            serviceLabel: options.serviceLabel ?? null,
            onEnable: options.onEnable,
            loadProjects: async () => options.projects === undefined ? [XINGXIA] : options.projects,
            copy: async (text: string) => {
                copied.push(text);
                return options.copyResult ?? true;
            },
        },
    });
    mounted.push(wrapper);
    await flushPromises();
    return {wrapper, copied};
}

const config = (client: string): string => document.querySelector(`[data-mcp-config="${client}"] code`)?.textContent ?? "";
const copyButton = (client: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`[data-mcp-config="${client}"] [data-mcp-copy]`)!;
/** 看得见的那段字：两种字叠在同一格里，藏起来的那段带 is-hidden。 */
const copyLabel = (client: string): string => [...copyButton(client).querySelectorAll(".mcp-server-page__swap > span")].find((span) => !span.classList.contains("is-hidden"))?.textContent ?? "";

describe("外部 Agent 设置页", () => {
    it("总开关关着时没有接法，提供 onEnable 时顶部给明确提示与一键开启入口；无底槽切换不使用 SegmentedControl", async () => {
        let enableCalls = 0;
        const {wrapper} = await render({
            enabled: false,
            onEnable: async () => {
                enableCalls += 1;
            },
        });
        expect(document.querySelectorAll("[data-mcp-config], [data-mcp-project]")).toHaveLength(0);
        expect(document.querySelector("[data-mcp-disabled-notice]")?.textContent).toContain("外部读写总开关已关闭");
        document.querySelector<HTMLButtonElement>("[data-mcp-enable]")!.click();
        await flushPromises();
        expect(enableCalls).toBe(1);

        await wrapper.setProps({enabled: true});
        await flushPromises();
        expect(document.querySelectorAll("[data-mcp-config]")).toHaveLength(3);
        expect(document.querySelectorAll("[data-mcp-project]")).toHaveLength(1);
        expect(document.querySelectorAll(".nb-ui-segmented")).toHaveLength(0);
    });

    it("缺省绑窗口打开的作品；没有打开作品时配置里不带作品", async () => {
        await render();
        expect(config("codex")).toContain(`project=${XINGXIA.id}`);
        expect(config("antigravity")).toContain(`project=${XINGXIA.id}`);
        expect(config("claude-code")).toContain(`project=${XINGXIA.id}`);
        mounted.splice(0).forEach((wrapper) => wrapper.unmount());
        await render({current: null});
        expect(config("codex")).not.toContain("project=");
        expect(config("codex")).toContain("client=codex");
        expect(config("antigravity")).toContain("client=antigravity");
    });

    it("换成 nbook 命令，三段配置都换成命令", async () => {
        await render();
        const command = [...document.querySelectorAll<HTMLElement>("[data-mcp-connection] [role=radio]")].find((radio) => radio.textContent?.includes("nbook"))!;
        command.click();
        await flushPromises();
        expect(config("codex")).toContain(`command = "nbook"`);
        expect(config("codex")).not.toContain("url =");
        expect(config("antigravity")).toContain(`-- nbook mcp --client antigravity --project ${XINGXIA.id}`);
        expect(config("claude-code")).toContain(`-- nbook mcp --client claude-code --project ${XINGXIA.id}`);
    });

    it("复制交出显示的那份；成功写“已复制”，只对复制的那段，配置一变就复原", async () => {
        const {copied} = await render();
        copyButton("codex").click();
        await flushPromises();
        expect(copied).toEqual([config("codex")]);
        expect(copyLabel("codex")).toBe("已复制");
        expect(copyLabel("claude-code")).toBe("复制");
        [...document.querySelectorAll<HTMLElement>("[data-mcp-connection] [role=radio]")].find((radio) => radio.textContent?.includes("nbook"))!.click();
        await flushPromises();
        expect(copyLabel("codex")).toBe("复制");
    });

    it("复制失败时在那段下面请用户手动复制，按钮还是“复制”", async () => {
        await render({copyResult: false});
        copyButton("claude-code").click();
        await flushPromises();
        expect(document.querySelector("[data-mcp-config=\"claude-code\"] [role=status]")?.textContent).toContain("手动复制");
        expect(document.querySelector("[data-mcp-config=\"codex\"] [role=status]")?.textContent).toBe("");
        expect(copyLabel("claude-code")).toBe("复制");
    });

    it("书架读不到：行下写出来，窗口的作品照样在配置里", async () => {
        await render({projects: null});
        expect(document.querySelector("[data-mcp-server-page]")?.textContent).toContain("读不到书架上的作品");
        expect(config("codex")).toContain(`project=${XINGXIA.id}`);
    });

    it("preferCommand 为真时默认选中 nbook 命令；地址档遇到端口顺延时提醒改用 nbook 命令", async () => {
        await render({preferCommand: true});
        expect(config("codex")).toContain(`command = "nbook"`);
        expect(config("claude-code")).toContain("nbook mcp --client claude-code");

        mounted.splice(0).forEach((wrapper) => wrapper.unmount());
        await render({origin: "http://127.0.0.1:4317", portShifted: true});
        expect(document.querySelector("[data-mcp-server-page]")?.textContent).toContain("默认端口组（4217/4218）被占用");
        const command = [...document.querySelectorAll<HTMLElement>("[data-mcp-connection] [role=radio]")].find((radio) => radio.textContent?.includes("nbook"))!;
        command.click();
        await flushPromises();
        expect(document.querySelector("[data-mcp-server-page]")?.textContent).not.toContain("默认端口组（4217/4218）被占用");
    });

    it("非缺省状态根：默认保留地址连接；切到 nbook 命令时按需读取状态根并显式带上 --state-root，读取失败绝不退化为指向缺省根的裸命令", async () => {
        let targetLoads = 0;
        await render({
            origin: "http://127.0.0.1:4517",
            preferCommand: true,
            defaultStateRoot: false,
            loadCommandTarget: async () => {
                targetLoads += 1;
                return "/tmp/books/custom root";
            },
        });
        // 初始即使 preferCommand=true 也保持地址档，且未主动请求完整路径
        expect(targetLoads).toBe(0);
        expect(config("codex")).toContain("http://127.0.0.1:4517");

        const commandRadio = () =>
            [...document.querySelectorAll<HTMLElement>("[data-mcp-connection] [role=radio]")].find((radio) => radio.textContent?.includes("nbook"))!;
        commandRadio().click();
        await flushPromises();
        expect(targetLoads).toBe(1);
        expect(config("codex")).toContain('"--state-root", "/tmp/books/custom root", "mcp"');
        expect(config("antigravity")).toContain('-- nbook --state-root "/tmp/books/custom root" mcp --client antigravity');
        expect(config("claude-code")).toContain('-- nbook --state-root "/tmp/books/custom root" mcp --client claude-code');
        expect(document.querySelector("[data-mcp-server-page]")?.textContent).toContain("--state-root");

        // 读不到状态根路径时保留在地址档并给出错误提示，绝不生成裸 nbook mcp
        mounted.splice(0).forEach((wrapper) => wrapper.unmount());
        await render({
            origin: "http://127.0.0.1:4517",
            defaultStateRoot: false,
            loadCommandTarget: async () => null,
        });
        commandRadio().click();
        await flushPromises();
        expect(config("codex")).toContain("url = \"http://127.0.0.1:4517");
        expect(config("codex")).not.toContain('command = "nbook"');
        expect(document.querySelector("[data-mcp-server-page]")?.textContent).toContain("没能读取当前服务的数据目录");
    });
});
