/**
 * Agent 交回的主文字（backend/agent-entry-text.ts；docs/specs/canon/agent-tools.md 输出 6、7）：工具测试里造不出的几支（出错的块、
 * 读的时候栈溢出）在这里按纯函数测；其余经真实工具的在 agent-tools.test.ts。
 */

import {describe, expect, it} from "bun:test";

import {agentBlockText} from "./agent-entry-text";
import {failureText, WRITE_OPS} from "./agent-text";
import {CANON_OBJECT_DOCS} from "../shared/agent-object-docs";

const keys = new Map([["jin", "tmp:jin"]]);

describe("Agent 交回的一块主文字", () => {
    it("出错的块（读到的就是源文）原样写，不去值、不改写法；$代号照换", () => {
        const source = '<div>旧</div>\n\n<V  of="a.b"/> 与 <Ref id="$jin" />';
        expect(agentBlockText(source, keys, {tags: null, verbatim: true})).toEqual({source: '<div>旧</div>\n\n<V  of="a.b"/> 与 <Ref id="tmp:jin" />', notes: []});
        expect(agentBlockText('<div>旧</div>', keys, {tags: null, verbatim: true, current: '<div>旧</div>'})).toEqual({source: "<div>旧</div>", notes: [], unchanged: true});
    });

    it("不是这一批 create 的代号拒收；去值后写成规范写法", () => {
        expect(agentBlockText('<Ref id="$nobody" />', keys, {tags: null})).toEqual({problem: expect.stringContaining("$nobody 不是这一批 create 的代号")});
        expect(agentBlockText('<V  of="a.b">3</V>', keys, {tags: null})).toEqual({source: '<V of="a.b" />', notes: []});
    });

    it("开头的 BOM 先去掉再读：缩进代码块里的标签照原文；当时的文字里已有的 $ 写法按次数原样留着，多出来的才当代号；换完代号再比长度", () => {
        const bom = String.fromCharCode(0xfeff);
        expect(agentBlockText(`${bom}    <V of="a.b">3</V>`, keys, {tags: null})).toEqual({source: '    <V of="a.b">3</V>', notes: []});
        const current = '作者写的 <Ref id="$jin" name="已删除的条目" />';
        expect(agentBlockText('作者写的 <Ref id="$jin" />，新写的 <Ref id="$jin" />', keys, {tags: null, current})).toEqual({source: '作者写的 <Ref id="$jin" />，新写的 <Ref id="tmp:jin" />', notes: [], unchanged: false});
        expect(agentBlockText('作者写的 <Ref id="$jin" />', keys, {tags: null, current})).toEqual({source: '作者写的 <Ref id="$jin" />', notes: [], unchanged: true});
        const full = `${"字".repeat(50_000 - '<Ref id="$jin" />'.length)}<Ref id="$jin" />`;
        expect(agentBlockText(full, keys, {tags: null})).toEqual({problem: "一块主文字最多 50000 字，拆成几块（addBlock）。"});
    });

    it("嵌套深到读的时候栈溢出：回一句话，不抛", () => {
        expect(agentBlockText(`${"> ".repeat(30_000)}字`, keys, {tags: null})).toEqual({problem: "这一块嵌套太深，读不出结构：把引用、列表、强调展开一些再写。"});
    });
});

describe("世界是旧格式时给模型的话（docs/specs/canon/agent-tools.md 失败表）", () => {
    it("写明转换命令、先关闭与备份，不禁止模型运行", () => {
        const text = failureText({code: "world-format-outdated"});
        expect(text).toStartWith("world-format-outdated");
        for (const part of ["nbook migrate <作品目录>", "关掉", "备份", "直接运行"]) expect(text).toContain(part);
        expect(text).not.toContain("不要替");
    });
});

describe("write-failed 与兜底失败文案（保留底层 message）", () => {
    it("write-failed 带 message 时透出底层落盘原因，不丢失成笼统的“没有成功”", () => {
        const withMsg = failureText({code: "write-failed", message: "EPERM: operation not permitted, fsync"});
        expect(withMsg).toStartWith("write-failed：");
        expect(withMsg).toContain("EPERM: operation not permitted, fsync");
        expect(withMsg).toContain("原世界未改动");
        expect(withMsg).not.toContain("没有成功");

        const withoutMsg = failureText({code: "write-failed"});
        expect(withoutMsg).toStartWith("write-failed：");
        expect(withoutMsg).toContain("写入世界日志失败");
    });

    it("其它未专列失败码：优先取 message 再取 detail，都没有时回落“没有成功”；validation-failed 支持 invalid-tree 提示", () => {
        expect(failureText({code: "custom-err", message: "disk full", detail: "route wrapper"})).toBe("custom-err：disk full");
        expect(failureText({code: "custom-err", detail: "route closed"})).toBe("custom-err：route closed");
        expect(failureText({code: "custom-err"})).toBe("custom-err：没有成功");
        expect(failureText({code: "validation-failed", problems: [{code: "invalid-tree", message: "raw"}]})).toContain("上级条目不存在、已删除，或上下级连成了环");
    });
});

describe("工具说明准确写明同批 create $代号 支持前向与互引", () => {
    it("WRITE_OPS 与 eval 文档都写明同批 create 的 $代号 支持前向与互引", () => {
        const opsText = WRITE_OPS.join("\n");
        expect(opsText).toContain("同批任意 create");
        expect(opsText).toContain("前向");
        expect(opsText).not.toContain("不能前向引用");
        expect(CANON_OBJECT_DOCS).toContain("支持前向引用与双向互引");
        expect(CANON_OBJECT_DOCS).not.toContain("不能前向引用");
    });
});
