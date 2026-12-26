/**
 * 内置的五个作品模板（docs/specs/runtime/projects.md 输出 30）：空白手稿、三个题材底稿与官方示例书《星瑕》。
 * 只是声明：题材底稿共用 canon 的 `world` 段，用固定选项 `preset` 区分；示例书用 canon 的 `sample-xingxia` 段。
 * 贡献 id 带插件前缀（`nbook.projects.<名>`），段 id 同样是提供它的插件 id 加名。
 */

import {PROJECT_TEMPLATES_POINT} from "./templates";
import type {TemplateDeclaration} from "./templates";

/** 世界段与示例书段的 id：提供方是 canon（`plugins/canon/backend/template-sections.ts`）；这里只引用字符串，不跨插件导入。 */
export const WORLD_SECTION = "nbook.canon.world";
export const SAMPLE_XINGXIA_SECTION = "nbook.canon.sample-xingxia";

const preview = (zh: string, en: string) => ({"zh-CN": zh, "en-US": en});

export const BUILTIN_TEMPLATES: ReadonlyArray<{readonly id: string; readonly declaration: TemplateDeclaration}> = [
    {
        id: "nbook.projects.blank",
        declaration: {
            title: {"zh-CN": "空白手稿", "en-US": "Blank manuscript"},
            summary: {"zh-CN": "什么都不预设，从第一页开始写。", "en-US": "Nothing preset; start on page one."},
            group: "novel",
            accent: {color: "#6b7280", mood: {"zh-CN": "纸与笔", "en-US": "Paper and pen"}},
            preview: [preview("一个空的作品目录", "An empty work folder")],
            sections: [],
            initialScene: "writing",
        },
    },
    {
        id: "nbook.projects.xianxia",
        declaration: {
            title: {"zh-CN": "东方仙侠", "en-US": "Eastern xianxia"},
            summary: {"zh-CN": "带干支纪年与修行常用设定的世界底稿。", "en-US": "A world scaffold with a sexagenary-style calendar and cultivation settings."},
            group: "novel",
            accent: {color: "#2f6f6a", mood: {"zh-CN": "云海与剑意", "en-US": "Sea of clouds, sword intent"}},
            preview: [preview("三十日一月、十二月一年的历法", "A 12 x 30-day calendar"), preview("宗门、功法两个示例条目", "Example entries: a sect and a technique")],
            sections: [{id: WORLD_SECTION, options: {preset: "xianxia"}}],
            initialScene: "world",
        },
    },
    {
        id: "nbook.projects.fantasy",
        declaration: {
            title: {"zh-CN": "西方奇幻", "en-US": "Western fantasy"},
            summary: {"zh-CN": "王国、种族与冒险团的世界底稿。", "en-US": "A world scaffold of kingdoms, species and adventuring parties."},
            group: "novel",
            accent: {color: "#7c3aed", mood: {"zh-CN": "古堡与魔法", "en-US": "Castles and magic"}},
            preview: [preview("十二个月的王历", "A twelve-month royal calendar"), preview("王国、种族两个示例条目", "Example entries: a kingdom and a species")],
            sections: [{id: WORLD_SECTION, options: {preset: "fantasy"}}],
            initialScene: "world",
        },
    },
    {
        id: "nbook.projects.urban",
        declaration: {
            title: {"zh-CN": "现代都市", "en-US": "Modern urban"},
            summary: {"zh-CN": "按公历写，带人物与地点的世界底稿。", "en-US": "A world scaffold on the Gregorian calendar with people and places."},
            group: "novel",
            accent: {color: "#c2410c", mood: {"zh-CN": "霓虹与烟火气", "en-US": "Neon and street life"}},
            preview: [preview("公历", "Gregorian calendar"), preview("主角、常去的地点两个示例条目", "Example entries: a protagonist and a regular haunt")],
            sections: [{id: WORLD_SECTION, options: {preset: "urban"}}],
            initialScene: "writing",
        },
    },
    {
        id: "nbook.projects.sample-xingxia",
        declaration: {
            title: {"zh-CN": "示例书《星瑕》", "en-US": "Sample book “Xingxia”"},
            summary: {"zh-CN": "官方示例书：三章正文与完整的设定条目，用来熟悉各项功能。", "en-US": "The official sample: three chapters and a full set of setting entries, for learning the features."},
            description: {
                "zh-CN": "灾变之后，星瑕瞒着妹妹做了魔法少女，靠一层认知滤镜扮回从前的哥哥。她想修补这个家，星瑾却早不信他了。",
                "en-US": "After the disaster, Xingxia hides a magical girl's life behind the face of the brother he used to be, and tries to win back a sister who stopped believing him.",
            },
            group: "sample",
            accent: {color: "#1d4ed8", mood: {"zh-CN": "星海", "en-US": "Starfield"}},
            preview: [preview("三章正文", "Three chapters"), preview("十一次世界修订与全部设定条目", "Eleven world revisions and all setting entries")],
            sections: [{id: SAMPLE_XINGXIA_SECTION}],
            initialScene: "writing",
        },
    },
];

/** 顶层声明：描述的 `contributions` 里直接带它们。 */
export const BUILTIN_TEMPLATE_CONTRIBUTIONS = BUILTIN_TEMPLATES.map(({id, declaration}) => ({capability: PROJECT_TEMPLATES_POINT, id, declaration}));
