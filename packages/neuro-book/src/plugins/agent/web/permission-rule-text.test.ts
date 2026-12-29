/**
 * 权限规则人话翻译（`permission-rule-text.ts`）：
 * - 按 `op` 区分 `arg` 操作符（`eq` / `glob` / `contains` / `keywords` / `regex`）；
 * - `all` 内嵌多分支 `any` 时自动加括号消除优先级歧义；
 * - 未知匹配器、超深嵌套、空组合或非法参数操作符均回退为明确的自定义条件与紧凑 JSON，绝不伪装成无条件放行。
 */

import {describe, expect, it} from "bun:test";

import type {Rule} from "../shared/permissions";
import {formatPermissionRule} from "./permission-rule-text";

describe("formatPermissionRule", () => {
    it("按 op 准确区分 arg 的五种操作符（中英文对称）", () => {
        const eqRule: Rule = {action: "allow", tool: "canon_read", when: {type: "arg", path: "project", op: "eq", value: "xingxia"}};
        const globRule: Rule = {action: "allow", tool: "canon_read", when: {type: "arg", path: "project", op: "glob", value: "xing*"}};
        const containsRule: Rule = {action: "deny", tool: "nbook.agent.write", when: {type: "arg", path: "content", op: "contains", value: "secret"}};
        const keywordsRule: Rule = {action: "deny", tool: "canon_write", when: {type: "arg", path: "body", op: "keywords", value: ["剧透", "终局"]}};
        const regexRule: Rule = {action: "ask", tool: "nbook.agent.edit", when: {type: "arg", path: "path", op: "regex", value: "^chapters/"}};

        expect(formatPermissionRule(eqRule, "zh-CN").summary).toBe("允许读取世界设定（canon_read） · 参数 project = xingxia");
        expect(formatPermissionRule(eqRule, "en-US").summary).toBe("Allow reading canon entries (canon_read) when arg project = xingxia");

        expect(formatPermissionRule(globRule, "zh-CN").summary).toBe("允许读取世界设定（canon_read） · 参数 project 匹配 xing*");
        expect(formatPermissionRule(globRule, "en-US").summary).toBe("Allow reading canon entries (canon_read) when arg project matches xing*");

        expect(formatPermissionRule(containsRule, "zh-CN").summary).toBe("拒绝写入文件（write） · 参数 content 包含 secret");
        expect(formatPermissionRule(containsRule, "en-US").summary).toBe("Deny writing files (write) when arg content contains secret");

        expect(formatPermissionRule(keywordsRule, "zh-CN").summary).toBe("拒绝写入世界设定（canon_write） · 参数 body 含关键词 剧透, 终局");
        expect(formatPermissionRule(keywordsRule, "en-US").summary).toBe("Deny writing canon entries (canon_write) when arg body has keywords 剧透, 终局");

        expect(formatPermissionRule(regexRule, "zh-CN").summary).toBe("每次先问编辑文件（edit） · 参数 path 匹配正则 /^chapters//");
        expect(formatPermissionRule(regexRule, "en-US").summary).toBe("Always ask editing files (edit) when arg path matches regex /^chapters//");
    });

    it("all 嵌套多分支 any 时自动包裹括号，not 括号闭合对称", () => {
        const nested: Rule = {
            action: "allow",
            tool: "nbook.agent.edit",
            when: {
                all: [
                    {type: "path", access: "write", glob: "chapters/**"},
                    {
                        any: [
                            {type: "arg", path: "mode", op: "eq", value: "draft"},
                            {type: "arg", path: "mode", op: "eq", value: "outline"},
                        ],
                    },
                    {not: {type: "path", access: "write", glob: "chapters/locked/**"}},
                ],
            },
        };
        expect(formatPermissionRule(nested, "zh-CN").summary).toBe(
            "允许编辑文件（edit） · 修改路径：chapters/**，且 （参数 mode = draft 或 参数 mode = outline），且 非（修改路径：chapters/locked/**）",
        );
        expect(formatPermissionRule(nested, "en-US").summary).toBe(
            "Allow editing files (edit) when writing chapters/** and (arg mode = draft or arg mode = outline) and not (writing chapters/locked/**)",
        );
    });

    it("未知匹配器、空 all/any、超深嵌套、非法 arg.op 或复合子句部分未知时兜底显示自定义条件，绝不伪装为无条件规则", () => {
        const unknownRule: Rule = {action: "allow", tool: "nbook.agent.shell", when: {type: "future_matcher", level: 2}};
        expect(formatPermissionRule(unknownRule, "zh-CN").summary).toBe(
            '允许运行终端命令（shell） · 自定义条件：{"type":"future_matcher","level":2}',
        );
        expect(formatPermissionRule(unknownRule, "en-US").summary).toBe(
            'Allow running commands (shell) when custom condition: {"type":"future_matcher","level":2}',
        );

        const emptyAll: Rule = {action: "allow", tool: "nbook.agent.write", when: {all: []}};
        expect(formatPermissionRule(emptyAll, "zh-CN").summary).toBe('允许写入文件（write） · 自定义条件：{"all":[]}');

        const badArgOp: Rule = {action: "allow", tool: "canon_read", when: {type: "arg", path: "project", op: "unknown", value: "x"}};
        expect(formatPermissionRule(badArgOp, "zh-CN").summary).toContain("自定义条件：");

        const partialUnknownInAll: Rule = {
            action: "allow",
            tool: "nbook.agent.edit",
            when: {
                all: [
                    {type: "path", access: "write", glob: "chapters/**"},
                    {type: "unrecognized", flag: true},
                ],
            },
        };
        expect(formatPermissionRule(partialUnknownInAll, "zh-CN").summary).toContain("自定义条件：");

        // 嵌套深度 > 4（depth 0..5 共 6 层 not）
        let deep: unknown = {type: "command", pattern: "git status"};
        for (let i = 0; i < 6; i += 1) deep = {not: deep};
        const tooDeep: Rule = {action: "allow", tool: "nbook.agent.shell", when: deep};
        expect(formatPermissionRule(tooDeep, "zh-CN").summary).toContain("自定义条件：");
        expect(formatPermissionRule(tooDeep, "en-US").summary).toContain("custom condition: ");
    });
});
