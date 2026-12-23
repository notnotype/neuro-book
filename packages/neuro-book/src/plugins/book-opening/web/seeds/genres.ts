/**
 * 题材星图的骨架：每个题材一颗星，写明它在星海里的位置、属于哪个世界组、用哪种地貌、落盘时配哪个真实模板。名字与开场句按语言放在
 * `zh-CN.ts`、`en-US.ts`；这里只有不随语言变的东西。
 */

export type Biome = "cloud-isles" | "tidal-mist" | "night-spire" | "amber-desert" | "frost-jade";
export const BIOMES: readonly Biome[] = ["cloud-isles", "tidal-mist", "night-spire", "amber-desert", "frost-jade"];

export type WorldGroup = "eastern" | "western" | "future" | "history" | "romance" | "modern" | "mystery" | "derivative" | "form";

export const GROUP_BIOME: Readonly<Record<WorldGroup, Biome>> = {
    eastern: "cloud-isles",
    western: "frost-jade",
    future: "night-spire",
    history: "amber-desert",
    romance: "cloud-isles",
    modern: "night-spire",
    mystery: "tidal-mist",
    derivative: "frost-jade",
    form: "tidal-mist",
};

export type Relation = "none" | "pair" | "two-heroines" | "two-heroes" | "ensemble";
export type Device = "rebirth" | "crossing" | "system" | "infinite";
export type Tone = "restrained" | "brisk" | "dark" | "healing" | "suspense";
export const RELATIONS: readonly Relation[] = ["none", "pair", "two-heroines", "two-heroes", "ensemble"];
export const DEVICES: readonly Device[] = ["rebirth", "crossing", "system", "infinite"];
export const TONES: readonly Tone[] = ["restrained", "brisk", "dark", "healing", "suspense"];

export interface Genre {
    readonly id: string;
    readonly group: WorldGroup;
    /** 内置模板的 id；没装或停用时落盘退回空白手稿。 */
    readonly template: string;
    readonly x: number;
    readonly y: number;
    /** 星等：大的那几颗常显名字，其余悬停才显。 */
    readonly size: number;
    /** 选了这些口吻时更亮。 */
    readonly tones: readonly Tone[];
}

const BLANK = "nbook.projects.blank";
const XIANXIA = "nbook.projects.xianxia";
const FANTASY = "nbook.projects.fantasy";
const URBAN = "nbook.projects.urban";

export const BLANK_TEMPLATE = BLANK;
export const SAMPLE_TEMPLATE = "nbook.projects.sample-xingxia";

/** 主星：第一眼看得见名字的几颗。 */
export const MAJOR_SIZE = 1.05;

export const GENRES: readonly Genre[] = [
    {id: "xianxia", group: "eastern", template: XIANXIA, x: -250, y: 78, size: 1.18, tones: ["restrained", "brisk"]},
    {id: "xuanhuan", group: "eastern", template: XIANXIA, x: -455, y: 142, size: 0.82, tones: ["brisk", "dark"]},
    {id: "wuxia", group: "eastern", template: BLANK, x: -330, y: -128, size: 0.88, tones: ["restrained"]},
    {id: "western-fantasy", group: "western", template: FANTASY, x: -178, y: -212, size: 0.86, tones: ["dark", "brisk"]},
    {id: "urban-aura", group: "western", template: URBAN, x: 300, y: 82, size: 1.1, tones: ["brisk", "suspense"]},
    {id: "game-system", group: "western", template: FANTASY, x: 232, y: 222, size: 0.84, tones: ["brisk"]},
    {id: "scifi-space", group: "future", template: BLANK, x: 84, y: -222, size: 0.9, tones: ["restrained", "suspense"]},
    {id: "apocalypse", group: "future", template: BLANK, x: -352, y: 244, size: 0.82, tones: ["dark"]},
    {id: "real-history", group: "history", template: BLANK, x: -520, y: -46, size: 0.8, tones: ["restrained"]},
    {id: "alt-history", group: "history", template: BLANK, x: 34, y: 164, size: 1.08, tones: ["suspense", "restrained"]},
    {id: "palace-intrigue", group: "romance", template: BLANK, x: -44, y: -138, size: 0.8, tones: ["dark", "suspense"]},
    {id: "ancient-farming", group: "romance", template: BLANK, x: -128, y: 236, size: 0.82, tones: ["healing"]},
    {id: "ceo-romance", group: "romance", template: URBAN, x: 498, y: 152, size: 0.78, tones: ["brisk"]},
    {id: "campus-youth", group: "romance", template: URBAN, x: 468, y: -40, size: 0.84, tones: ["healing", "restrained"]},
    {id: "modern-urban", group: "modern", template: URBAN, x: -98, y: 92, size: 0.84, tones: ["restrained", "healing"]},
    {id: "era-story", group: "modern", template: BLANK, x: -438, y: 30, size: 0.82, tones: ["healing"]},
    {id: "urban-power", group: "modern", template: URBAN, x: 560, y: 60, size: 0.76, tones: ["brisk"]},
    {id: "literary-realism", group: "modern", template: BLANK, x: 252, y: -232, size: 0.8, tones: ["restrained"]},
    {id: "mystery-detective", group: "mystery", template: BLANK, x: 168, y: -92, size: 1.14, tones: ["suspense", "restrained"]},
    {id: "supernatural-horror", group: "mystery", template: BLANK, x: 542, y: -168, size: 0.78, tones: ["dark", "suspense"]},
    {id: "rule-horror", group: "mystery", template: BLANK, x: 384, y: -142, size: 0.86, tones: ["dark", "suspense"]},
    {id: "fanfic", group: "derivative", template: BLANK, x: 152, y: 44, size: 0.84, tones: ["healing"]},
    {id: "short-story", group: "form", template: BLANK, x: -560, y: 214, size: 0.76, tones: ["restrained"]},
    {id: "screenplay", group: "form", template: BLANK, x: -468, y: -212, size: 0.78, tones: ["suspense"]},
    {id: "interactive-fiction", group: "form", template: BLANK, x: 402, y: 236, size: 0.78, tones: ["suspense"]},
    {id: "trpg", group: "form", template: BLANK, x: 374, y: -250, size: 0.76, tones: ["suspense", "dark"]},
];

export const genreOf = (id: string): Genre | null => GENRES.find((genre) => genre.id === id) ?? null;
export const biomeOf = (id: string): Biome => {
    const genre = genreOf(id);
    return genre === null ? "cloud-isles" : GROUP_BIOME[genre.group];
};
