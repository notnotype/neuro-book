import {describe, expect, it} from "bun:test";

import {createReaderPrefs, DEFAULT_READER_PREFS, FONT_FAMILY_VALUES, isDefaultReaderPrefs, nextThemeMode, parseReaderPrefs, stepFontSize, type ReaderPrefs, type ReaderPrefsStorage} from "./prefs";

const KEY = "nb-site-novels.reader-prefs";

function memoryStorage(initial: Record<string, string> = {}): ReaderPrefsStorage & {readonly data: Map<string, string>} {
    const data = new Map(Object.entries(initial));
    return {data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value)};
}

describe("createReaderPrefs", () => {
    it("没有存档时是缺省值，写入后能原样读回", () => {
        const store = createReaderPrefs(memoryStorage(), KEY);
        expect(store.read()).toEqual(DEFAULT_READER_PREFS);
        const prefs: ReaderPrefs = {...DEFAULT_READER_PREFS, fontSize: 21, measure: 760, theme: "dark", mode: "paged-spread", folio: "left", showParagraphComments: false};
        store.write(prefs);
        expect(store.read()).toEqual(prefs);
    });

    it("兼容旧版只存四个字段的存档：旧的 showBubbles 对应现在的 showParagraphComments，其余取缺省", () => {
        const storage = memoryStorage({[KEY]: JSON.stringify({mode: "paged-single", folio: "left", fontSize: 19, showBubbles: false})});
        expect(createReaderPrefs(storage, KEY).read()).toEqual({...DEFAULT_READER_PREFS, mode: "paged-single", folio: "left", fontSize: 19, showParagraphComments: false});
    });

    it("读到旧存档后再写，存下的是完整的新形状", () => {
        const storage = memoryStorage({[KEY]: JSON.stringify({mode: "paged-single", folio: "left", fontSize: 19, showBubbles: false})});
        const store = createReaderPrefs(storage, KEY);
        store.write(store.read());
        const saved = JSON.parse(storage.data.get(KEY)!) as Record<string, unknown>;
        expect(Object.keys(saved).sort()).toEqual(Object.keys(DEFAULT_READER_PREFS).sort());
        expect(saved.showBubbles).toBeUndefined();
    });

    it("坏字段只让自己回到缺省，别的字段保留", () => {
        const storage = memoryStorage({[KEY]: JSON.stringify({fontSize: 18, lineHeight: 2.05, theme: "sepia", mode: "paged-spread", showParagraphComments: "yes"})});
        expect(createReaderPrefs(storage, KEY).read()).toEqual({...DEFAULT_READER_PREFS, lineHeight: 2.05, mode: "paged-spread"});
    });

    it("字体三选：旧存档的 serif、sans 照旧有效，新增的 kai 可读可写，不认识的值回到缺省宋体", () => {
        for (const fontFamily of ["serif", "kai", "sans"] as const) {
            const store = createReaderPrefs(memoryStorage(), KEY);
            store.write({...DEFAULT_READER_PREFS, fontFamily});
            expect(store.read().fontFamily).toBe(fontFamily);
        }
        expect(createReaderPrefs(memoryStorage({[KEY]: JSON.stringify({fontFamily: "sans"})}), KEY).read().fontFamily).toBe("sans");
        expect(createReaderPrefs(memoryStorage({[KEY]: JSON.stringify({fontFamily: "script"})}), KEY).read().fontFamily).toBe(DEFAULT_READER_PREFS.fontFamily);
        expect(FONT_FAMILY_VALUES).toEqual(["serif", "kai", "sans"]);
    });

    it("存档不是 JSON 或不是对象时回到缺省值", () => {
        for (const text of ["{坏的", "null", "42", "\"x\""]) {
            expect(createReaderPrefs(memoryStorage({[KEY]: text}), KEY).read()).toEqual(DEFAULT_READER_PREFS);
        }
    });

    it("没有存储，或存储读写都抛错时静默降级", () => {
        expect(createReaderPrefs(null, KEY).read()).toEqual(DEFAULT_READER_PREFS);
        expect(() => createReaderPrefs(null, KEY).write(DEFAULT_READER_PREFS)).not.toThrow();
        const broken: ReaderPrefsStorage = {
            getItem: () => {
                throw new Error("denied");
            },
            setItem: () => {
                throw new Error("quota");
            },
        };
        const store = createReaderPrefs(broken, KEY);
        expect(store.read()).toEqual(DEFAULT_READER_PREFS);
        expect(() => store.write(DEFAULT_READER_PREFS)).not.toThrow();
    });
});

describe("偏好的小函数", () => {
    it("字号逐档增减，到头停住，不在档位里时回缺省", () => {
        expect(stepFontSize(17, 1)).toBe(19);
        expect(stepFontSize(17, -1)).toBe(16);
        expect(stepFontSize(16, -1)).toBe(16);
        expect(stepFontSize(21, 1)).toBe(21);
        expect(stepFontSize(18 as never, 1)).toBe(DEFAULT_READER_PREFS.fontSize);
    });

    it("主题按钮循环：跟随、浅色、深色", () => {
        expect([nextThemeMode("follow"), nextThemeMode("light"), nextThemeMode("dark")]).toEqual(["light", "dark", "follow"]);
    });

    it("isDefaultReaderPrefs 逐字段比较", () => {
        expect(isDefaultReaderPrefs(parseReaderPrefs({}))).toBe(true);
        expect(isDefaultReaderPrefs({...DEFAULT_READER_PREFS, paraSpacing: 1.35})).toBe(false);
    });
});
