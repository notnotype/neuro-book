/**
 * 换头像的取图与裁切（docs/specs/bots/bots.md 输出 16）：选中的文件先查大小与类型、解出来再查像素；“调整头像”的初始位置、拖动与缩放的
 * 夹紧、取景框对应原图的哪一块；导出 256×256，编不出 WebP 时用 PNG。浏览器的解码与画布换成替身（形状同 `avatar-image.ts`），那一层在
 * e2e 里经真实浏览器测。
 */

import {describe, expect, test} from "bun:test";

import {
    AVATAR_OUTPUT_SIZE, AVATAR_SOURCE_MAX_BYTES, AVATAR_SOURCE_MAX_PIXELS, AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN,
    checkSourceFile, encodeAvatar, exportAvatar, initialView, panBy, prepareAvatarSource, sourceSquare, zoomTo,
} from "./avatar-crop";
import type {AvatarCanvas, AvatarSource, CropView} from "./avatar-crop";

const VIEWFINDER = 240;
const LANDSCAPE = {width: 1200, height: 800};
const PORTRAIT = {width: 600, height: 1800};

describe("选中的文件（输出 16）", () => {
    const file = (size: number, type: string) => ({size, type});

    test("PNG、JPEG、WebP 且不超过 20 MiB 才往下走；超过写 file-too-large，别的类型写 unsupported-type", () => {
        expect(AVATAR_SOURCE_MAX_BYTES).toBe(20 * 1024 * 1024);
        for (const type of ["image/png", "image/jpeg", "image/webp"]) expect(checkSourceFile(file(AVATAR_SOURCE_MAX_BYTES, type))).toBeNull();
        expect(checkSourceFile(file(AVATAR_SOURCE_MAX_BYTES + 1, "image/png"))).toBe("file-too-large");
        expect(checkSourceFile(file(1024, "image/gif"))).toBe("unsupported-type");
        expect(checkSourceFile(file(1024, ""))).toBe("unsupported-type");
    });

    /** 解码的替身：记下调用，交回给定尺寸的图；`null` 是解不出。 */
    function loader(size: {readonly width: number; readonly height: number} | null) {
        const calls = {loads: 0, released: 0};
        const load = async (): Promise<AvatarSource | null> => {
            calls.loads += 1;
            if (size === null) return null;
            return {...size, url: "blob:sample", draw: () => ({toBlob: async () => null}), release: () => void (calls.released += 1)};
        };
        return {load, calls};
    }

    test("大小或类型不合时不解码（不开“调整头像”）", async () => {
        const {load, calls} = loader(LANDSCAPE);
        expect(await prepareAvatarSource({size: 30 * 1024 * 1024, type: "image/png"}, load)).toEqual({ok: false, code: "file-too-large"});
        expect(await prepareAvatarSource({size: 10, type: "image/gif"}, load)).toEqual({ok: false, code: "unsupported-type"});
        expect(calls.loads).toBe(0);
    });

    test("解不出写 undecodable；超过 4000 万像素写 too-many-pixels 并放掉解出来的图；合格时交回解出来的图", async () => {
        const png = {size: 1024, type: "image/png"};
        expect(await prepareAvatarSource(png, loader(null).load)).toEqual({ok: false, code: "undecodable"});
        expect(AVATAR_SOURCE_MAX_PIXELS).toBe(40_000_000);
        const huge = loader({width: 8000, height: 5001});
        expect(await prepareAvatarSource(png, huge.load)).toEqual({ok: false, code: "too-many-pixels"});
        expect(huge.calls.released).toBe(1);
        const edge = loader({width: 8000, height: 5000});
        const ready = await prepareAvatarSource(png, edge.load);
        expect(ready.ok && ready.source.width * ready.source.height).toBe(40_000_000);
        expect(edge.calls.released).toBe(0);
    });
});

describe("调整头像的几何（输出 16）", () => {
    test("打开时居中、短边刚好填满取景框：横图取中间的正方形，竖图同样", () => {
        expect(initialView()).toEqual({zoom: 1, x: 0, y: 0});
        expect(sourceSquare(LANDSCAPE, VIEWFINDER, initialView())).toEqual({x: 200, y: 0, size: 800});
        expect(sourceSquare(PORTRAIT, VIEWFINDER, initialView())).toEqual({x: 0, y: 600, size: 600});
    });

    test("拖不出空白：平移夹在图片边缘与取景框边缘对齐的范围里，短边方向拖不动", () => {
        // 1200×800 在 1 倍时显示为 360×240：横向能移 ±60，纵向不能移。
        const right = panBy(LANDSCAPE, VIEWFINDER, initialView(), 1000, 50);
        expect(right).toEqual({zoom: 1, x: 60, y: 0});
        expect(sourceSquare(LANDSCAPE, VIEWFINDER, right)).toEqual({x: 0, y: 0, size: 800});
        const left = panBy(LANDSCAPE, VIEWFINDER, initialView(), -1000, -50);
        expect(sourceSquare(LANDSCAPE, VIEWFINDER, left)).toEqual({x: 400, y: 0, size: 800});
        expect(panBy(LANDSCAPE, VIEWFINDER, initialView(), 30, 0)).toEqual({zoom: 1, x: 30, y: 0});
    });

    test("缩放 1 到 3 倍，超出的夹回去", () => {
        expect(AVATAR_ZOOM_MIN).toBe(1);
        expect(AVATAR_ZOOM_MAX).toBe(3);
        expect(zoomTo(LANDSCAPE, VIEWFINDER, initialView(), 5).zoom).toBe(3);
        expect(zoomTo(LANDSCAPE, VIEWFINDER, initialView(), 0.5).zoom).toBe(1);
    });

    test("缩放以取景框中心为准：中心对着的原图那一点不变，取景框里的原图边长按倍数缩小", () => {
        const moved: CropView = {zoom: 1, x: 30, y: 0};
        const before = sourceSquare(LANDSCAPE, VIEWFINDER, moved);
        const zoomed = zoomTo(LANDSCAPE, VIEWFINDER, moved, 2);
        expect(zoomed).toEqual({zoom: 2, x: 60, y: 0});
        const after = sourceSquare(LANDSCAPE, VIEWFINDER, zoomed);
        expect(after.size).toBe(before.size / 2);
        expect(after.x + after.size / 2).toBe(before.x + before.size / 2);
        expect(after.y + after.size / 2).toBe(before.y + before.size / 2);
    });

    test("缩小时把平移夹回去：放大后拖到边上再缩回 1 倍，仍然不露空白", () => {
        const edge = panBy(LANDSCAPE, VIEWFINDER, zoomTo(LANDSCAPE, VIEWFINDER, initialView(), 2), 1000, 1000);
        // 2 倍时显示为 720×480：横向 ±240，纵向 ±120。
        expect(edge).toEqual({zoom: 2, x: 240, y: 120});
        expect(sourceSquare(LANDSCAPE, VIEWFINDER, edge)).toEqual({x: 0, y: 0, size: 400});
        expect(zoomTo(LANDSCAPE, VIEWFINDER, edge, 1)).toEqual({zoom: 1, x: 60, y: 0});
    });

    test("极小的图也放大到短边填满取景框", () => {
        const tiny = {width: 40, height: 20};
        expect(sourceSquare(tiny, VIEWFINDER, initialView())).toEqual({x: 10, y: 0, size: 20});
        expect(panBy(tiny, VIEWFINDER, initialView(), 1000, 0)).toEqual({zoom: 1, x: 120, y: 0});
    });
});

describe("导出（输出 16）", () => {
    /** 画布的替身：`webp` 为假时像编不出 WebP 的浏览器那样交回 PNG。 */
    function canvas(options: {readonly webp: boolean; readonly png?: boolean}) {
        const asked: string[] = [];
        const target: AvatarCanvas = {
            toBlob: async (type) => {
                asked.push(type);
                if (type === "image/webp" && options.webp) return new Blob(["w"], {type: "image/webp"});
                return options.png === false ? null : new Blob(["p"], {type: "image/png"});
            },
        };
        return {target, asked};
    }

    test("编得出 WebP 时用 WebP", async () => {
        const {target, asked} = canvas({webp: true});
        expect((await encodeAvatar(target))?.type).toBe("image/webp");
        expect(asked).toEqual(["image/webp"]);
    });

    test("编不出 WebP（浏览器交回别的格式）时用 PNG；都编不出时交回 null", async () => {
        const fallback = canvas({webp: false});
        expect((await encodeAvatar(fallback.target))?.type).toBe("image/png");
        expect(fallback.asked).toEqual(["image/webp", "image/png"]);
        expect(await encodeAvatar(canvas({webp: false, png: false}).target)).toBeNull();
    });

    test("把取景框外接的正方形按原图像素画成 256×256", async () => {
        const drawn: unknown[] = [];
        const source: AvatarSource = {
            ...LANDSCAPE, url: "blob:sample", release: () => undefined,
            draw: (square, size) => {
                drawn.push([square, size]);
                return canvas({webp: true}).target;
            },
        };
        const view = panBy(LANDSCAPE, VIEWFINDER, zoomTo(LANDSCAPE, VIEWFINDER, initialView(), 2), 1000, 0);
        const blob = await exportAvatar(source, VIEWFINDER, view);
        expect(AVATAR_OUTPUT_SIZE).toBe(256);
        expect(drawn).toEqual([[{x: 0, y: 200, size: 400}, 256]]);
        expect(blob?.type).toBe("image/webp");
    });
});
