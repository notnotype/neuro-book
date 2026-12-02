/**
 * 浏览器里的源图解码与画布（`avatar-crop.ts` 的 `AvatarSource`）。用 `<img>` 解码而不是 `createImageBitmap`：同一个元素既给对话框
 * 显示、又给画布取像素，两边都按 EXIF 方向摆正，看到的与导出的是同一张。
 *
 * 后端的类型检查也读这个文件（经 `page-host.ts`），那里没有 DOM 类型，所以浏览器对象从 `globalThis` 取，只声明用到的那几个成员。
 */

import type {AvatarCanvas, AvatarSource, SourceSquare} from "./avatar-crop";

interface ImageElement {
    src: string;
    readonly naturalWidth: number;
    readonly naturalHeight: number;
    decode(): Promise<void>;
}

interface Context2D {
    imageSmoothingEnabled: boolean;
    imageSmoothingQuality: "low" | "medium" | "high";
    drawImage(image: ImageElement, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
}

interface CanvasElement {
    width: number;
    height: number;
    getContext(kind: "2d"): Context2D | null;
    toBlob(done: (blob: Blob | null) => void, type: string, quality?: number): void;
}

interface Browser {
    readonly document: {createElement(tag: "img"): ImageElement; createElement(tag: "canvas"): CanvasElement};
    readonly URL: {createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void};
}

/** WebP 的编码质量：头像只有 256×256，取高一些也只有几十 KiB，远在服务端 1 MiB 的上限以内。 */
const WEBP_QUALITY = 0.92;

/** 解码选中的文件；解不出时放掉地址、交回 null（调用方写“浏览器解不出这张图”）。 */
export async function loadAvatarSource(file: Blob): Promise<AvatarSource | null> {
    const browser = globalThis as unknown as Browser;
    const url = browser.URL.createObjectURL(file);
    const image = browser.document.createElement("img");
    image.src = url;
    // decode 的失败只有“解不出”一种意思（浏览器给的是不带细节的 EncodingError），结果就是失败原因一行。
    const decoded = await image.decode().then(() => true, () => false);
    if (!decoded) {
        browser.URL.revokeObjectURL(url);
        return null;
    }
    return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        url,
        draw: (square, size) => drawSquare(browser, image, square, size),
        release: () => browser.URL.revokeObjectURL(url),
    };
}

function drawSquare(browser: Browser, image: ImageElement, square: SourceSquare, size: number): AvatarCanvas {
    const canvas = browser.document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context === null) return {toBlob: async () => null};
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, square.x, square.y, square.size, square.size, 0, 0, size, size);
    return {
        toBlob: (type) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, type === "image/webp" ? WEBP_QUALITY : undefined)),
    };
}
