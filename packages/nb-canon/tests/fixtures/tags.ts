/**
 * 测试用的标签登记表（docs/specs/canon/tags.md）：照真实的声明走 `buildTagRegistry`，不手拼登记表的对象。
 */

import {buildTagRegistry} from "../../src/components/tags";
import type {TagDeclaration, TagRegistry} from "../../src/grammar/registry";

/** 进度条的声明，与 canon 插件内置的同形（属性：of 必填地址、max 地址、label 文字）。 */
export const STAT_BAR: TagDeclaration = {
    title: "进度条",
    attributes: {
        of: {label: "当前值", kind: "address", required: true},
        max: {label: "上限", kind: "address"},
        label: {label: "名字", kind: "text", maxLength: 40},
    },
    usage: "把一个数和它的上限画成进度条。",
    looks: "一条横向的进度条。",
    example: '<StatBar of="panel.魔力" max="panel.魔力上限" />',
};

/** 按 `{名字: 声明}` 建一张登记表；贡献 id 是 `test.<名字>`。 */
export function testTags(declarations: Readonly<Record<string, TagDeclaration>>): TagRegistry {
    return buildTagRegistry(Object.entries(declarations).map(([name, declaration]) => ({plugin: "test", declaration: {id: `test.${name}`, ...declaration}})));
}

export const STAT_BAR_TAGS: TagRegistry = testTags({StatBar: STAT_BAR});
