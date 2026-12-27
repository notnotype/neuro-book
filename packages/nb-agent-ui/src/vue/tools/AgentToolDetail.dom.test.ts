/**
 * 工具详情的放行来源（docs/specs/ui/agent-conversation-view.md“消息”里工具详情的 `approvedBy`，验收 46）：不论详情走哪一支，
 * 有 `approvedBy` 时最后一行是它，没有时没有这一行；详情根带调用的唯一身份（`invocation`，没有时取调用 id），e2e 按它找详情。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";

import {createAgentContext} from "../../context";
import {createAgentViewRegistry} from "../../registry";
import type {ToolCallView} from "../../types";
import {builtinToolsContribution} from "../builtin-tools";
import AgentToolDetail from "./AgentToolDetail.vue";

const registry = createAgentViewRegistry([builtinToolsContribution]);
const ctx = createAgentContext();

function detail(call: ToolCallView) {
    return mount(AgentToolDetail, {props: {call, ctx, services: {}, registry}, attachTo: document.body});
}

/** 放行来源一行排在各分支之后：详情的最后一个子元素就是它，或是包着它的过渡（测试里 Transition 是替身元素）。 */
const isLast = (view: ReturnType<typeof detail>) => view.get("[data-tool-call-id]").element.lastElementChild?.contains(view.get("[data-tool-approved-by]").element) === true;

describe("AgentToolDetail 的放行来源", () => {
    const approvedBy = "放行：会话自己的目录";

    it("成功、走详情组件的调用：最后一行是放行来源，根上是调用 id", () => {
        const view = detail({id: "c1", name: "read", status: "success", args: {path: "session://a.md"}, result: {text: "一\n二", truncated: false}, approvedBy});
        expect(view.get("[data-tool-call-id]").attributes("data-tool-call-id")).toBe("c1");
        const line = view.get("[data-tool-approved-by]");
        expect(line.text()).toBe(approvedBy);
        expect(isLast(view)).toBe(true);
        view.unmount();
    });

    it("根上取调用的唯一身份：不同回复里调用 id 相同的两个调用，各按自己的 invocation 找到自己的那一行", () => {
        const first = detail({id: "c1", invocation: "inv-1", name: "read", status: "success", args: {path: "session://a.md"}, result: {text: "一", truncated: false}, approvedBy: "放行：会话自己的目录"});
        const second = detail({id: "c1", invocation: "inv-2", name: "read", status: "success", args: {path: "session://b.md"}, result: {text: "二", truncated: false}, approvedBy: "放行：你批准的"});
        expect(document.querySelectorAll("[data-tool-call-id='c1']")).toHaveLength(0);
        expect(document.querySelectorAll("[data-tool-call-id='inv-1'] [data-tool-approved-by]")).toHaveLength(1);
        expect(document.querySelector("[data-tool-call-id='inv-1'] [data-tool-approved-by]")?.textContent).toBe("放行：会话自己的目录");
        expect(document.querySelector("[data-tool-call-id='inv-2'] [data-tool-approved-by]")?.textContent).toBe("放行：你批准的");
        first.unmount();
        second.unmount();
    });

    it("出错的、结果还没到的、没有适配的调用：最后一行同样是放行来源", () => {
        const failed = detail({id: "c2", name: "read", status: "error", args: {path: "session://a.md"}, error: "读不了", approvedBy});
        expect(isLast(failed)).toBe(true);
        failed.unmount();
        const waiting = detail({id: "c3", name: "lab.tool", status: "running", args: {x: 1}, approvedBy});
        expect(waiting.text()).toContain("还没有结果");
        expect(isLast(waiting)).toBe(true);
        waiting.unmount();
        const generic = detail({id: "c4", name: "lab.tool", status: "success", args: {x: 1}, result: {text: "好了", truncated: false, details: {n: 1}}, approvedBy});
        expect(isLast(generic)).toBe(true);
        generic.unmount();
    });

    it("带 failure 时先写这一句，工具的原文在它下面；没有时只有原文", () => {
        const call: ToolCallView = {id: "c7", name: "read", status: "error", args: {path: "session://a.md"}, error: "raw reason", failure: "宿主写的一句"};
        const view = detail(call);
        const failure = view.get("[data-tool-failure]");
        const raw = view.get("[data-tool-error]");
        expect(failure.text()).toBe("宿主写的一句");
        expect(raw.text()).toBe("raw reason");
        expect(failure.element.compareDocumentPosition(raw.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        view.unmount();
        const bare = detail({id: "c8", name: "read", status: "error", args: {path: "session://a.md"}, error: "raw reason"});
        expect(bare.find("[data-tool-failure]").exists()).toBe(false);
        expect(bare.get("[data-tool-error]").text()).toBe("raw reason");
        bare.unmount();
    });

    it("没有 approvedBy 时没有这一行", () => {
        const view = detail({id: "c5", name: "read", status: "success", args: {path: "session://a.md"}, result: {text: "一", truncated: false}});
        expect(view.find("[data-tool-approved-by]").exists()).toBe(false);
        view.unmount();
    });

    it("详情开着时放行来源才到：这一行跟着出现", async () => {
        const call: ToolCallView = {id: "c6", name: "read", status: "running", args: {path: "session://a.md"}};
        const view = detail(call);
        expect(view.find("[data-tool-approved-by]").exists()).toBe(false);
        await view.setProps({call: {...call, approvedBy}});
        await flushPromises();
        expect(view.get("[data-tool-approved-by]").text()).toBe(approvedBy);
        // 出现连高度一起过渡：行放在 nb-ui 折叠内容里（高度与透明度的关键帧、时长取 `--motion-move`）。减弱动效时该令牌为 0，
        // happy-dom 不求值 `@media`，这一半写在 AgentToolDetail.md 里，不在这里断言。
        expect(view.get("[data-tool-approved-by]").element.closest(".nb-collapsible-content")?.getAttribute("data-state")).toBe("open");
        view.unmount();
    });

    it("read、view_image 与通用工具结果带图片时渲染缩略图，点击发出 image.preview", async () => {
        const services = {resolveAttachmentUrl: (locator: string) => `/media/${encodeURIComponent(locator)}`};
        const readCall: ToolCallView = {
            id: "img-read",
            name: "read",
            status: "success",
            args: {path: "project://cover.png"},
            result: {
                text: "Read image file [image/png]",
                truncated: false,
                images: [{locator: "extchat-media://chat-1/abc.png", mimeType: "image/png", name: "cover.png"}],
            },
        };
        const readView = mount(AgentToolDetail, {props: {call: readCall, ctx, services, registry}, attachTo: document.body});
        const thumb = readView.get("[data-tool-image]");
        expect(thumb.get("img").attributes("src")).toBe("/media/extchat-media%3A%2F%2Fchat-1%2Fabc.png");
        await thumb.trigger("click");
        expect(readView.emitted("action")?.[0]?.[0]).toEqual({
            type: "image.preview",
            image: {locator: "extchat-media://chat-1/abc.png", name: "cover.png"},
        });
        readView.unmount();

        const genericView = mount(AgentToolDetail, {
            props: {
                call: {
                    id: "img-generic",
                    name: "mcp.screenshot",
                    status: "success",
                    args: {},
                    result: {
                        text: "",
                        truncated: false,
                        images: [{locator: "extchat-media://chat-1/shot.webp", mimeType: "image/webp"}],
                    },
                },
                ctx,
                services,
                registry,
            },
            attachTo: document.body,
        });
        expect(genericView.get("[data-tool-image] img").attributes("src")).toContain("shot.webp");
        genericView.unmount();
    });
});
