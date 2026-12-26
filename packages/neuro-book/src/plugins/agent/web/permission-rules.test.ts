/** “以后都允许”记什么、怎样加进用户规则（docs/specs/agent/permissions.md 输出 23）。 */

import {describe, expect, test} from "bun:test";

import type {Rule} from "../shared/permissions";
import {appendRules, rulesToRemember} from "./permission-rules";

describe("以后都允许（输出 23）", () => {
    const rule: Rule = {tool: "nbook.agent.shell", when: {type: "command", pattern: "git diff *"}, action: "allow"};

    test("命令工具记请求里的规则；别的工具记整个工具；不能记时什么也不写", () => {
        expect(rulesToRemember({tool: "nbook.agent.shell", remember: {label: "git diff *", rules: [rule]}})).toEqual([rule]);
        expect(rulesToRemember({tool: "nbook.agent.write"})).toEqual([{tool: "nbook.agent.write", action: "allow"}]);
        expect(rulesToRemember({tool: "nbook.agent.shell", remember: false})).toEqual([]);
    });

    test("加在末尾，不盖过已有的拒绝；一样的不重复写", () => {
        const deny: Rule = {tool: "nbook.agent.shell", when: {type: "command", pattern: "git *"}, action: "deny"};
        expect(appendRules([deny], [rule])).toEqual([deny, rule]);
        expect(appendRules([deny, rule], [{...rule, reason: "手写的理由"}])).toEqual([deny, rule]);
    });
});
