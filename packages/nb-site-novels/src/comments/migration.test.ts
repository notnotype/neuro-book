import {describe, expect, it} from "bun:test";

import {assignParagraphKeys, assignRollbackParagraphKeys, type ExistingRevisionBlock} from "./migration";
import {hashParagraphText, type SanitizedBlock} from "../content/sanitizer";

function makeOld(texts: string[]): ExistingRevisionBlock[] {
    return texts.map((text, idx) => ({
        blockIndex: idx,
        paragraphKey: `p_old_${String(idx)}`,
        commentable: text !== "",
        plainText: text,
        textHash: text === "" ? "" : hashParagraphText(text),
    }));
}

function makeNew(texts: string[]): SanitizedBlock[] {
    return texts.map((text, idx) => ({
        blockIndex: idx,
        commentable: text !== "",
        blockType: text === "" ? "hr" : "paragraph",
        renderedHtml: text === "" ? "<hr>" : `<p>${text}</p>`,
        plainText: text,
        textHash: text === "" ? "" : hashParagraphText(text),
    }));
}

describe("段落评论锚点迁移与一键回滚重锚", () => {
    it("插入新段、微调错别字与删段：未改段保键、微调段模糊保键、删段产生新键并脱钩", () => {
        const oldBlocks = makeOld([
            "夜雨敲打着老旧的青瓦，屋檐滴水不断。",
            "少年推开木门，望见街角微弱的灯火在风中摇曳。",
            "他握紧手里的长剑，低声道了一声保重。",
            "远方的钟声敲响了第三下，城门缓缓合拢。",
        ]);
        const newBlocks = makeNew([
            "这是一段新增的引子，交代风雪夜的背景。",
            "夜雨敲打着老旧的青瓦，屋檐滴水不断。",
            "少年推开木门，望见街角微弱的灯火在寒风中轻轻摇曳。", // 微调：高相似
            // 删除了第 3 段
            "远方的钟声敲响了第三下，城门缓缓合拢。",
        ]);

        const assigned = assignParagraphKeys(oldBlocks, newBlocks, "auto");
        expect(assigned[0]!.paragraphKey).not.toBe("p_old_0");
        expect(assigned[1]!.paragraphKey).toBe("p_old_0");
        expect(assigned[2]!.paragraphKey).toBe("p_old_1");
        expect(assigned[3]!.paragraphKey).toBe("p_old_3");
    });

    it("重复短句增删歧义宁脱不错挂，不交叉错配", () => {
        const oldBlocks = makeOld(["好。", "好。"]);
        const newBlocks = makeNew(["好。", "新增一段长正文把上下文完全改写。"]);
        const assigned = assignParagraphKeys(oldBlocks, newBlocks, "auto");
        // 两个孤立的重复短句缺少锚点约束，应分配全新键而非乱吸附
        expect(assigned[0]!.paragraphKey).not.toBe("p_old_0");
        expect(assigned[0]!.paragraphKey).not.toBe("p_old_1");
    });

    it("gpt-6.2-sol #8 回归：孤立短段删后在无上下文锚点的新位置重现时分配新键，有邻居佐证的未改短段仍保键", () => {
        // 反例：无全局锚点，旧开头“好。”被删、其余全改、新末尾另写“好。”，绝不复用旧键
        const oldIsolated = makeOld(["好。", "旧第一段很长用于充当对照背景内容。", "旧第二段也很长用于充当对照背景内容。"]);
        const newIsolated = makeNew(["完全不同的新开头段落内容很长。", "完全不同的新中间段落内容也很长。", "好。"]);
        const isolatedAssigned = assignParagraphKeys(oldIsolated, newIsolated, "auto");
        expect(isolatedAssigned[2]!.paragraphKey).not.toBe("p_old_0");

        // 正例：未改短段被两侧未改长段锚点夹住时保留原键
        const oldBounded = makeOld(["前文未改的长段落内容一模一样。", "好。", "后文未改的长段落内容一模一样。"]);
        const newBounded = makeNew(["前文未改的长段落内容一模一样。", "好。", "后文未改的长段落内容一模一样。"]);
        const boundedAssigned = assignParagraphKeys(oldBounded, newBounded, "auto");
        expect(boundedAssigned[1]!.paragraphKey).toBe("p_old_1");
    });
    it("reset 模式全部发放新键，一键回滚完整恢复目标修订的 paragraphKey", () => {
        const v1Old = makeOld([
            "第一段足够长的内容用于验证唯一键。",
            "第二段足够长的内容用于验证回滚。",
        ]);
        const v2Sanitized = makeNew([
            "第一段足够长的内容用于验证唯一键。",
            "第二段足够长的内容用于验证回滚。",
        ]);
        const resetAssigned = assignParagraphKeys(v1Old, v2Sanitized, "reset");
        expect(resetAssigned[0]!.paragraphKey).not.toBe("p_old_0");
        expect(resetAssigned[1]!.paragraphKey).not.toBe("p_old_1");

        const rolledBack = assignRollbackParagraphKeys(v1Old, v2Sanitized);
        expect(rolledBack[0]!.paragraphKey).toBe("p_old_0");
        expect(rolledBack[1]!.paragraphKey).toBe("p_old_1");
    });
});
