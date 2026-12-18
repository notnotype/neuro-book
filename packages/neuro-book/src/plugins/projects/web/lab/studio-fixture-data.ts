/**
 * 模板建书台的夹具数据：内置五个模板的真实声明（与服务端 `templates()` 同形：声明去掉“初始化段”，加贡献 id），
 * 外加一个声明了三种选项的扩展模板——内置模板都没有选项，选项区只有它能看到。
 */

import {BUILTIN_TEMPLATES} from "nbook/plugins/projects/shared/builtin-templates";
import type {TemplateInfo} from "nbook/plugins/projects/shared/contracts";

export const BUILTIN_TEMPLATE_INFOS: ReadonlyArray<TemplateInfo> = BUILTIN_TEMPLATES.map(({id, declaration}) => {
    const {sections: _sections, ...shown} = declaration;
    return {id, ...shown};
});

export const EXTENSION_TEMPLATE_INFO: TemplateInfo = {
    id: "nbook.rp.campaign",
    title: {"zh-CN": "团跑战役底稿", "en-US": "Tabletop campaign"},
    summary: {"zh-CN": "为跑团叙事预设阵营、纪年与开场白。", "en-US": "Presets factions, an era and an opening line for tabletop-style stories."},
    group: "extension",
    accent: {color: "#0f766e", mood: {"zh-CN": "篝火与骰子", "en-US": "Campfire and dice"}},
    preview: [{"zh-CN": "阵营与纪年预设", "en-US": "Factions and an era preset"}, {"zh-CN": "一段开场白", "en-US": "An opening line"}],
    initialScene: "plot",
    options: {
        era: {kind: "choice", title: {"zh-CN": "纪年体系", "en-US": "Era system"}, choices: [{value: "dragon", title: {"zh-CN": "龙历", "en-US": "Dragon calendar"}}, {value: "gregorian", title: {"zh-CN": "公历", "en-US": "Gregorian"}}], default: "dragon"},
        factions: {kind: "boolean", title: {"zh-CN": "预置阵营", "en-US": "Preset factions"}, default: true},
        opening: {kind: "text", title: {"zh-CN": "开场白", "en-US": "Opening line"}},
    },
};
