/** 外部 Agent 审批卡的 Lab 样本：`one` 一个、`several` 三个（不同客户端与作品）、`long` 改动很长的一份，其余场景同 `one`。 */

import type {PendingApprovalView} from "@notnotype/nb-agent-ui";

const write = (id: string, client: string, place: string, file: string, before: string, after: string): PendingApprovalView => ({
    kind: "approval",
    id,
    toolCallId: id,
    tool: "write",
    toolId: "nbook.agent.write",
    args: {path: file},
    preview: {state: "ready", files: [{address: file, kind: "diff", before, after}]},
    source: {sessionId: `${client}\n${place}`, name: client, icon: "i-lucide-plug", kind: "external", place},
});

const BEFORE = "雨停的时候，林默在码头上站了很久。灯塔的光一圈一圈扫过水面，像有人在找一样丢了很久的东西。";
const AFTER = "雨停的时候，林默在码头上站了很久。灯塔的光一圈圈扫过黑沉沉的水面，像有人提着灯，在找一样丢了很多年的东西。";
const LONG_BEFORE = Array.from({length: 40}, (_, index) => `第 ${String(index + 1)} 段：${BEFORE}`).join("\n\n");
const LONG_AFTER = Array.from({length: 40}, (_, index) => `第 ${String(index + 1)} 段：${index % 3 === 0 ? AFTER : BEFORE}`).join("\n\n");

export function externalApprovalSamples(scene: string): PendingApprovalView[] {
    if (scene === "several") {
        return [
            write("a", "codex", "星瑕", "projects://xingxia/正文/第三章.md", BEFORE, AFTER),
            write("b", "claude-code", "雾港", "projects://wugang/正文/序章.md", "开头。", "改过的开头。"),
            write("c", "codex", "星瑕", "projects://xingxia/正文/第四章.md", "", AFTER),
        ];
    }
    if (scene === "long") return [write("a", "codex", "星瑕", "projects://xingxia/正文/第三章.md", LONG_BEFORE, LONG_AFTER)];
    return [write("a", "codex", "星瑕", "projects://xingxia/正文/第三章.md", BEFORE, AFTER)];
}
