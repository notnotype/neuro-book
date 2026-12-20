/**
 * 贡献点 workbench.themes（docs/specs/theme/skins.md 验收 1）：真实内核按声明结构与校验接受或拒绝。
 */

import {describe, expect, it} from "bun:test";
import {readFileSync, statSync} from "node:fs";
import {basename, join} from "node:path";

import {Value} from "typebox/value";

import {createApplication} from "nbook/application";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {BUILTIN_THEME_CONTRIBUTIONS, ignoredThemeFields, SceneProviderDeclarationSchema, themesPoint, WORKBENCH_THEMES_POINT} from "./shared/themes";
import type {ThemeDeclaration} from "./shared/themes";
import {SWITCH_THEME_COMMAND, themeCommands} from "./web/commands/theme-commands";
import {ThemeCatalog, themeVars} from "./web/themes";
import type {ThemeEntry} from "./web/themes";
import {descriptor} from "../theme-study/plugin";
import {builtinPluginAssets} from "nbook/web/plugins";

const plain = (extra: Partial<ThemeDeclaration> = {}): ThemeDeclaration => ({title: "x", base: "nbook", light: {}, dark: {}, ...extra});

async function accepted(plugins: ReadonlyArray<PluginDefinition>) {
    let list: ReadonlyArray<{readonly id: string; readonly plugin: string; readonly declaration: ThemeDeclaration}> = [];
    const owner: PluginDefinition = {
        id: "nbook.workbench",
        contributionPoints: [themesPoint],
        contributions: BUILTIN_THEME_CONTRIBUTIONS,
        entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], receives: [WORKBENCH_THEMES_POINT], activate: (context) => {
            list = context.declarations.list<ThemeDeclaration>(WORKBENCH_THEMES_POINT);
            return {receivers: {[WORKBENCH_THEMES_POINT]: {}}};
        }})],
    };
    const application = createApplication(
        {identity: {location: "browser", instanceId: "themes"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {plugins: [owner, ...plugins], requiredPlugins: ["nbook.workbench"], gates: [], observers: {}},
    );
    await application.startup;
    const ids = list.map((item) => item.id);
    await application.stop();
    return {ids, list};
}

const provider = (id: string, themes: Readonly<Record<string, unknown>>): PluginDefinition => ({id, entries: [], contributions: Object.entries(themes).map(([theme, declaration]) => ({capability: WORKBENCH_THEMES_POINT, id: theme, declaration}))});

describe("workbench.themes", () => {
    it("内置的是裸 id；第三方的 id 要带插件前缀", async () => {
        const {ids} = await accepted([provider("acme.skin", {"acme.skin.study": plain(), "macos2": plain(), "other.study": plain()})]);
        expect(ids.sort()).toEqual(["acme.skin.study", "eye-green", "eye-sepia", "macos", "moon-gray", "nbook", "xiang"]);
    });

    it.each([
        ["vars 不在白名单", plain({light: {vars: {"--anything": "red"}}})],
        ["colors 不是配色变量", plain({light: {colors: {"--panel-surface": "red"}}})],
        ["取值含 url()", plain({light: {colors: {"--bg-main": "url(https://example.com/x.png)"}}})],
        ["字体里藏 url()", plain({fonts: {display: "url(x)"}})],
        ["CSS 转义的 url()", plain({light: {activityBar: {surface: "u\\72l(https://x)", foreground: "#111", active: "#222"}}})],
        ["vars 里的 url()", plain({light: {vars: {"--divider": "URL (https://x)"}}})],
        ["裁切里的 image-set()", plain({crop: {marginLeft: {size: "auto", position: "image-set(x)"}}})],
        ["画框颜色里的 url()", plain({light: {frame: {line: "url(https://x)"}}})],
        ["右栏下角裁切里的 url()", plain({crop: {auxiliaryCorner: {size: "auto", position: "url(x)"}}})],
        ["contentX 太小，内容会被挤没", plain({crop: {empty: {contentX: 0.1}}})],
        ["contentX 往右偏，还不支持", plain({crop: {empty: {contentX: 0.6}}})],
        ["scene 是远程地址", plain({dark: {scene: "https://example.com/x.webp"}})],
        ["scene 从根开始", plain({dark: {scene: "/etc/x.webp"}})],
        ["scene 往上走", plain({dark: {scene: "assets/../../x.webp"}})],
        ["workingScene 是远程地址", plain({light: {workingScene: "https://example.com/x.webp"}})],
        ["workingScene 往上走", plain({light: {workingScene: "../x.webp"}})],
        ["sceneProvider 不是点分的贡献 id", plain({sceneProvider: "Clock Provider"})],
        ["图标名带大写或斜杠", plain({light: {icons: {"Files/x": "assets/a.svg"}}})],
        ["图标名想闭合选择器", plain({light: {icons: {"files{}x": "assets/a.svg"}}})],
        ["图标不是 svg", plain({light: {icons: {files: "assets/a.png"}}})],
        ["图标是远程地址", plain({dark: {icons: {files: "https://example.com/a.svg"}}})],
        ["图标往上走", plain({dark: {icons: {files: "../a.svg"}}})],
        ["图标超过 64 个", plain({dark: {icons: Object.fromEntries(Array.from({length: 65}, (_, index) => [`icon-${String(index)}`, "a.svg"]))}})],
        ["加载页的进度样式不认识", {...plain(), light: {loading: {indicator: "spinner"}}}],
        ["加载页的 scene 不是布尔", {...plain(), light: {loading: {scene: "assets/day.webp"}}}],
        ["base 不认识", {...plain(), base: "other"}],
    ])("%s：这一条不接受，别的照常", async (_name, declaration) => {
        const {ids} = await accepted([provider("acme.skin", {"acme.skin.bad": declaration, "acme.skin.good": plain()})]);
        expect(ids).toContain("acme.skin.good");
        expect(ids).not.toContain("acme.skin.bad");
    });

    // 宽容读取（theme.skins 的“输入与前置条件”）：分叉版的主题多出自家宿主才有的字段时，照常接受，接收者看到的声明里没有它们。
    it("任何一层不认识的字段被去掉，主题照常接受，接收者拿得到被去掉的字段路径", async () => {
        const forked = {
            ...plain({light: {colors: {"--bg-main": "#101820"}, frame: {line: "#334"}}}),
            stageProvider: "acme.skin.stage",
            light: {colors: {"--bg-main": "#101820"}, frame: {line: "#334", glow: 2}, glass: {blur: 12, tint: "url(x)"}},
            dark: {loading: {indicator: "pulse", speed: 3}},
        };
        const {ids, list} = await accepted([provider("acme.skin", {"acme.skin.winter": forked})]);
        expect(ids).toContain("acme.skin.winter");
        const declaration = list.find((item) => item.id === "acme.skin.winter")!.declaration;
        expect(declaration).toEqual({title: "x", base: "nbook", light: {colors: {"--bg-main": "#101820"}, frame: {line: "#334"}}, dark: {loading: {indicator: "pulse"}}});
        expect([...ignoredThemeFields(declaration)].sort()).toEqual(["dark.loading.speed", "light.frame.glow", "light.glass", "stageProvider"]);
    });

    it("没有不认识的字段时，被去掉的字段为空", async () => {
        const {list} = await accepted([provider("acme.skin", {"acme.skin.plain": plain()})]);
        expect(ignoredThemeFields(list.find((item) => item.id === "acme.skin.plain")!.declaration)).toEqual([]);
    });

    it("认识的字段取值不合格时仍整条拒绝，不因多出别的字段而放过", async () => {
        const {ids} = await accepted([provider("acme.skin", {
            "acme.skin.shape": {...plain(), glass: {}, light: {loading: {indicator: "spinner"}}},
            "acme.skin.remote": {...plain(), glass: {}, light: {frame: {line: "url(https://x)"}}},
        })]);
        expect(ids).not.toContain("acme.skin.shape");
        expect(ids).not.toContain("acme.skin.remote");
    });
});

describe("主题的取值", () => {
    const study: ThemeDeclaration = plain({
        fonts: {display: "serif", prose: "serif"},
        crop: {empty: {position: "center 70%", contentX: 0.44}, marginLeft: {size: "auto 118%", position: "0% 100%"}, auxiliaryCorner: {size: "1000px auto", position: "0% 100%"}},
        light: {colors: {"--bg-main": "#fff"}, vars: {"--divider": "#eee"}, activityBar: {surface: "#111", foreground: "#222", active: "#333", ornament: "#444"}, scene: "assets/day.webp", workingScene: "assets/day-working.webp", frame: {line: "#abc"}, icons: {files: "assets/icons/files.svg", search: "assets/icons/search.svg"}},
        dark: {colors: {"--bg-main": "#000"}},
    });
    const entry = {id: "acme.skin.study", plugin: "acme.skin", declaration: study};

    it("按明暗取，场景经素材解析成 URL，裁切只在有图时写", () => {
        const light = themeVars(entry, "light", (plugin, path) => `/files/${plugin}/${path}`);
        expect(light.scene).toBe(true);
        expect(light.vars).toMatchObject({"--bg-main": "#fff", "--divider": "#eee", "--font-prose": "serif", "--skin-scene": 'url("/files/acme.skin/assets/day.webp")', "--skin-activitybar-ornament": "#444", "--skin-empty-position": "center 70%", "--skin-margin-left-size": "auto 118%", "--skin-auxiliary-corner-size": "1000px auto", "--skin-auxiliary-corner-position": "0% 100%", "--skin-frame-line": "#abc"});
        expect(light.vars["--skin-empty-shift"]).toBe(`${String((1 - 2 * 0.44) * 100)}%`);
        const dark = themeVars(entry, "dark", () => "/x");
        expect(dark.scene).toBe(false);
        expect(dark.vars["--bg-main"]).toBe("#000");
        expect(dark.vars["--skin-scene"]).toBeUndefined();
        expect(dark.vars["--skin-empty-position"]).toBeUndefined();
        expect(dark.vars["--skin-frame-line"]).toBeUndefined();
    });

    it("素材解析不出来时没有场景，配色照旧", () => {
        const {scene, vars, icons} = themeVars(entry, "light", () => null);
        expect(scene).toBe(false);
        expect(vars["--bg-main"]).toBe("#fff");
        expect(icons).toEqual({});
    });

    it("工作中且写了工作态场景时换那一张，其余情形仍是平常的场景图；工作态场景解析不出来时退回平常的", () => {
        const url = (plugin: string, path: string): string => `/files/${plugin}/${path}`;
        expect(themeVars(entry, "light", url).vars["--skin-scene"]).toBe('url("/files/acme.skin/assets/day.webp")');
        expect(themeVars(entry, "light", url, true).vars["--skin-scene"]).toBe('url("/files/acme.skin/assets/day-working.webp")');
        expect(themeVars(entry, "light", (plugin, path) => (path.includes("working") ? null : url(plugin, path)), true).vars["--skin-scene"]).toBe('url("/files/acme.skin/assets/day.webp")');
        // 暗色没写工作态场景，也没有平常的场景图：工作中也没有场景。
        expect(themeVars(entry, "dark", url, true).scene).toBe(false);
    });

    it("加载页：写了 loading.scene 且静态场景图解析得出才写场景变量，提供者的图与工作态场景都不算；进度样式缺省（bar）时不写", () => {
        const url = (plugin: string, path: string): string => `/files/${plugin}/${path}`;
        const declared = (loading: NonNullable<ThemeDeclaration["light"]["loading"]>): ThemeEntry => ({id: "acme.skin.loading", plugin: "acme.skin", declaration: plain({light: {scene: "assets/day.webp", workingScene: "assets/day-working.webp", loading}})});
        const vars = (entry: ThemeEntry, working = false, override?: string) => themeVars(entry, "light", url, working, override).vars;
        expect(vars(declared({scene: true, indicator: "page"}))).toMatchObject({"--skin-loading-scene": 'url("/files/acme.skin/assets/day.webp")', "--skin-loading-indicator": "page"});
        // 工作中、提供者画了图：加载页仍取静态的那一张，页面里的场景变量才是换了的。
        const busy = vars(declared({scene: true}), true, "blob:http://x/1");
        expect(busy["--skin-scene"]).toBe('url("blob:http://x/1")');
        expect(busy["--skin-loading-scene"]).toBe('url("/files/acme.skin/assets/day.webp")');
        expect(vars(declared({scene: false}))["--skin-loading-scene"]).toBeUndefined();
        expect(vars(declared({indicator: "bar"}))["--skin-loading-indicator"]).toBeUndefined();
        expect(vars(declared({indicator: "dots"}))["--skin-loading-indicator"]).toBe("dots");
        expect(themeVars(declared({scene: true}), "light", () => null).vars["--skin-loading-scene"]).toBeUndefined();
        // 暗色没有场景图：写了 loading.scene 也没有效果（不报错）。
        const noScene: ThemeEntry = {id: "acme.skin.none", plugin: "acme.skin", declaration: plain({dark: {loading: {scene: true, indicator: "pulse"}}})};
        expect(themeVars(noScene, "dark", url).vars).toMatchObject({"--skin-loading-indicator": "pulse"});
        expect(themeVars(noScene, "dark", url).vars["--skin-loading-scene"]).toBeUndefined();
    });

    it("图标集按名解析成 URL，解析不出的那个不换，没写的明暗没有", () => {
        expect(themeVars(entry, "light", (plugin, path) => (path.endsWith("search.svg") ? null : `/files/${plugin}/${path}`)).icons).toEqual({files: "/files/acme.skin/assets/icons/files.svg"});
        expect(themeVars(entry, "dark", () => "/x").icons).toEqual({});
    });

    it("目录里没有的 id 用缺省主题", () => {
        const catalog = new ThemeCatalog([], () => null, () => undefined);
        expect(catalog.resolve("gone", "light")).toEqual({base: "nbook", skin: "nbook", vars: {}, scene: false, icons: {}});
    });

    it("退回：项目层不认识取用户层，都不认识取缺省；没认出的 id 只报一次", () => {
        const reported: string[] = [];
        const declared = (id: string) => ({capability: WORKBENCH_THEMES_POINT, id, plugin: "acme.skin", location: null, declaration: plain()}) as unknown as Parameters<typeof catalogOf>[0][number];
        const catalogOf = (initial: ConstructorParameters<typeof ThemeCatalog>[0]) => new ThemeCatalog(initial, () => null, (id) => reported.push(id));
        const catalog = catalogOf([declared("acme.skin.study")]);
        expect(catalog.effectiveId(["gone", "acme.skin.study"])).toBe("acme.skin.study");
        expect(catalog.effectiveId(["gone", "also-gone"])).toBe("nbook");
        expect(catalog.effectiveId(["gone", undefined])).toBe("nbook");
        expect(reported).toEqual(["gone", "also-gone"]);
    });

    it("宽容读取去掉过字段的主题：建目录与再发布时报一次被忽略的字段，同一组不重复报", () => {
        const ignored: Array<[string, string, ReadonlyArray<string>]> = [];
        const declaration = themesPoint.complete!({id: "acme.skin.winter", plugin: "acme.skin", declaration: {...plain(), light: {glass: {}}}} as never) as ThemeDeclaration;
        const item = {capability: WORKBENCH_THEMES_POINT, id: "acme.skin.winter", plugin: "acme.skin", location: null, declaration} as unknown as ConstructorParameters<typeof ThemeCatalog>[0][number];
        const catalog = new ThemeCatalog([item, {...item, id: "acme.skin.plain", declaration: plain()}], () => null, () => undefined, {ignoredFields: (id, plugin, fields) => ignored.push([id, plugin, fields])});
        catalog.receiver().published!({id: "acme.skin.winter", plugin: "acme.skin", declaration} as never, undefined as never);
        expect(ignored).toEqual([["acme.skin.winter", "acme.skin", ["light.glass"]]]);
    });
});

describe("切换主题的命令", () => {
    const declared = (id: string) => ({capability: WORKBENCH_THEMES_POINT, id, plugin: "acme.skin", declaration: plain()}) as unknown as ConstructorParameters<typeof ThemeCatalog>[0][number];
    it("传目录里没有的 id：invalid-args，不写设置", async () => {
        const writes: unknown[] = [];
        const settings = {update: async (_setting: unknown, value: unknown) => {
            writes.push(value);
            return {ok: true as const};
        }} as unknown as Parameters<typeof themeCommands>[0];
        const text = {t: (value: unknown) => String(value)} as unknown as Parameters<typeof themeCommands>[2];
        const commands = themeCommands(settings, {} as Parameters<typeof themeCommands>[1], text, new ThemeCatalog([declared("acme.skin.study")], () => null, () => undefined));
        const run = (theme: string) => commands[SWITCH_THEME_COMMAND].run({theme});
        const failed = await run("gone");
        expect(failed).toMatchObject({ok: false, code: "invalid-args"});
        expect(writes).toEqual([]);
        expect(await run("acme.skin.study")).toEqual({ok: true, value: null});
        expect(writes).toEqual(["acme.skin.study"]);
    });
});

describe("场景提供者的声明（theme.skins 输出 18）", () => {
    it("可以不写 title，也可以写字符串或语言映射；文本引用、别的字段都被拒绝", () => {
        expect(Value.Check(SceneProviderDeclarationSchema, {})).toBe(true);
        expect(Value.Check(SceneProviderDeclarationSchema, {title: "天空"})).toBe(true);
        expect(Value.Check(SceneProviderDeclarationSchema, {title: {"zh-CN": "天空", "en-US": "Sky"}})).toBe(true);
        // 这个贡献点没有 complete，不写 ns 的文本引用宿主不会补命名空间，所以不收。
        expect(Value.Check(SceneProviderDeclarationSchema, {title: {kind: "text", key: "sky.title"}})).toBe(false);
        expect(Value.Check(SceneProviderDeclarationSchema, {title: 3})).toBe(false);
        expect(Value.Check(SceneProviderDeclarationSchema, {name: "x"})).toBe(false);
    });
});

describe("书房的素材", () => {
    const assets = join(import.meta.dir, "../theme-study/assets");
    /** 有损 WebP（`VP8 ` 块）的宽高：位图头在第 26 字节起，各 14 位。 */
    const size = (name: string): readonly [number, number] => {
        const header = readFileSync(join(assets, name));
        return [header.readUInt16LE(26) & 0x3fff, header.readUInt16LE(28) & 0x3fff];
    };

    it.each(["study-day.webp", "study-night.webp", "study-day-working.webp", "study-night-working.webp"])("%s 不超过 300 KB", (name) => {
        expect(statSync(join(assets, name)).size).toBeLessThanOrEqual(300 * 1024);
    });

    it("声明里写的每个素材路径，浏览器侧的内置素材登记表里都有（构建只打进登记过的文件）", () => {
        const declaration = descriptor.contributions?.find((c) => c.id === "nbook.theme-study.study")?.declaration as ThemeDeclaration;
        const registered = Object.keys(builtinPluginAssets["nbook.theme-study"] ?? {});
        for (const look of [declaration.light, declaration.dark]) {
            const referenced = [look.scene, look.workingScene, ...Object.values(look.icons ?? {})].filter((path): path is string => path !== undefined);
            expect(referenced.length).toBeGreaterThan(0);
            for (const path of referenced) expect(registered).toContain(path);
        }
    });

    it("亮暗两套都写了工作态场景，文件存在，尺寸与同一明暗的场景图一致（切换时各位置的裁切才对得上）", () => {
        const declaration = descriptor.contributions?.find((c) => c.id === "nbook.theme-study.study")?.declaration as ThemeDeclaration;
        for (const look of [declaration.light, declaration.dark]) {
            expect(look.scene).toBeDefined();
            expect(look.workingScene).toBeDefined();
            expect(size(basename(look.workingScene!))).toEqual(size(basename(look.scene!)));
        }
    });
});

