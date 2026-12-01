/**
 * 换头像的取图与裁切（docs/specs/bots/bots.md 输出 16）：选中的文件查不查得过、“调整头像”里图片怎么摆、取景框对应原图的哪一块、
 * 导出成什么格式。这里只有几何与流程；浏览器的解码与画布在 `avatar-image.ts`，经 `AvatarSource` 交进来，测试换成替身。
 *
 * 坐标约定：取景框是边长 `viewfinder` 的正方形（圆是它的内切圆），`CropView` 的 `x`、`y` 是图片中心相对取景框中心的偏移，单位是
 * 屏幕像素；`zoom` 为 1 时图片的短边刚好等于取景框边长。
 */

/** 选的源图上限：只在浏览器里解码，所以比服务端收的 1 MiB 宽（Task 决定第 4 条）。 */
export const AVATAR_SOURCE_MAX_BYTES = 20 * 1024 * 1024;
export const AVATAR_SOURCE_MAX_PIXELS = 40_000_000;
export const AVATAR_SOURCE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
/** 导出的头像边长。 */
export const AVATAR_OUTPUT_SIZE = 256;
export const AVATAR_ZOOM_MIN = 1;
export const AVATAR_ZOOM_MAX = 3;
/** “调整头像”的取景区与取景框边长（屏幕像素）：取景框四周各留 20px 压暗的边。 */
export const CROP_STAGE = 280;
export const CROP_VIEWFINDER = 240;

export interface ImageSize {
    readonly width: number;
    readonly height: number;
}

export interface CropView {
    readonly zoom: number;
    readonly x: number;
    readonly y: number;
}

/** 原图上的一块正方形，单位是原图像素。 */
export interface SourceSquare {
    readonly x: number;
    readonly y: number;
    readonly size: number;
}

/** 画好的画布：按类型编码，编不出时 null。浏览器编不出所要的类型时会交回别的类型（通常是 PNG），调用方要看 `Blob.type`。 */
export interface AvatarCanvas {
    toBlob(type: string): Promise<Blob | null>;
}

/** 解出来的源图：尺寸、给 `<img>` 用的地址、把一块画成边长 `size` 的画布；`release` 放掉地址。 */
export interface AvatarSource extends ImageSize {
    readonly url: string;
    draw(square: SourceSquare, size: number): AvatarCanvas;
    release(): void;
}

/** 换头像在上传之前没做成的原因（失败原因一行按它写，见 `failure-text.ts`）。 */
export type AvatarPickProblem = "file-too-large" | "unsupported-type" | "undecodable" | "too-many-pixels";

/** 选中的文件：大小与类型不合时不往下解码。 */
export function checkSourceFile(file: {readonly size: number; readonly type: string}): AvatarPickProblem | null {
    if (file.size > AVATAR_SOURCE_MAX_BYTES) return "file-too-large";
    if (!AVATAR_SOURCE_TYPES.includes(file.type)) return "unsupported-type";
    return null;
}

/**
 * 选中的文件到可以裁切的源图：先查文件，再解码，再查像素；像素超了放掉解出来的图。
 *
 * 像素上限是在完整解码之后才判的：尺寸要等 `<img>` 解完才拿得到（`avatar-image.ts`），所以它挡不住解码本身占的内存，只挡住之后的裁切与
 * 导出。20 MiB 的字节上限先挡掉大部分大图；高压缩的巨幅图（纯色 PNG 之类）仍会被整张解开。要在解码前拒绝，得先读文件头里的尺寸
 * （PNG 的 IHDR、JPEG 的 SOF、WebP 的 VP8 头）；没有这样做，是已知限制。
 */
export async function prepareAvatarSource(
    file: {readonly size: number; readonly type: string},
    load: () => Promise<AvatarSource | null>,
): Promise<{readonly ok: true; readonly source: AvatarSource} | {readonly ok: false; readonly code: AvatarPickProblem}> {
    const problem = checkSourceFile(file);
    if (problem !== null) return {ok: false, code: problem};
    const source = await load();
    if (source === null) return {ok: false, code: "undecodable"};
    if (source.width * source.height > AVATAR_SOURCE_MAX_PIXELS) {
        source.release();
        return {ok: false, code: "too-many-pixels"};
    }
    return {ok: true, source};
}

export const initialView = (): CropView => ({zoom: 1, x: 0, y: 0});

/**
 * 图片在屏幕上的显示尺寸。先乘后除：倍数是取景框边长除以短边，常不是二进制能精确表示的小数，先除会让整数结果带上尾差。
 */
export function displayedSize(image: ImageSize, viewfinder: number, zoom: number): ImageSize {
    const short = Math.min(image.width, image.height);
    return {width: (image.width * viewfinder * zoom) / short, height: (image.height * viewfinder * zoom) / short};
}

/** 夹紧：缩放在 1 到 3 倍之间；平移不让图片边缘进到取景框里（不露空白）。 */
export function clampView(image: ImageSize, viewfinder: number, view: CropView): CropView {
    const zoom = Math.min(AVATAR_ZOOM_MAX, Math.max(AVATAR_ZOOM_MIN, view.zoom));
    const shown = displayedSize(image, viewfinder, zoom);
    const limitX = (shown.width - viewfinder) / 2;
    const limitY = (shown.height - viewfinder) / 2;
    // `+ 0` 把 -0 变成 0：短边方向的界限是 0，往负方向拖时夹出来的是 -0。
    return {zoom, x: Math.min(limitX, Math.max(-limitX, view.x)) + 0, y: Math.min(limitY, Math.max(-limitY, view.y)) + 0};
}

/** 拖动或方向键：移动后夹紧。 */
export function panBy(image: ImageSize, viewfinder: number, view: CropView, dx: number, dy: number): CropView {
    return clampView(image, viewfinder, {zoom: view.zoom, x: view.x + dx, y: view.y + dy});
}

/** 缩放以取景框中心为准：偏移按倍数等比变，中心对着的原图那一点不动；再夹紧（缩小时平移可能越界）。 */
export function zoomTo(image: ImageSize, viewfinder: number, view: CropView, zoom: number): CropView {
    const next = Math.min(AVATAR_ZOOM_MAX, Math.max(AVATAR_ZOOM_MIN, zoom));
    const ratio = next / view.zoom;
    return clampView(image, viewfinder, {zoom: next, x: view.x * ratio, y: view.y * ratio});
}

/** 取景框（圆的外接正方形）对应原图的哪一块。 */
export function sourceSquare(image: ImageSize, viewfinder: number, view: CropView): SourceSquare {
    const short = Math.min(image.width, image.height);
    const size = short / view.zoom;
    // 屏幕上的偏移换成原图像素：乘短边、除以（取景框边长 × 倍数），同样先乘后除。
    const centerX = image.width / 2 - (view.x * short) / (viewfinder * view.zoom);
    const centerY = image.height / 2 - (view.y * short) / (viewfinder * view.zoom);
    return {x: centerX - size / 2, y: centerY - size / 2, size};
}

/** 编成 WebP；浏览器编不出 WebP（交回的不是 WebP）时编成 PNG；都编不出时 null。 */
export async function encodeAvatar(canvas: AvatarCanvas): Promise<Blob | null> {
    const webp = await canvas.toBlob("image/webp");
    if (webp?.type === "image/webp") return webp;
    const png = await canvas.toBlob("image/png");
    return png?.type === "image/png" ? png : null;
}

/** “使用”：取景框那一块画成 256×256 再编码。画是同步的，之后源图就可以放掉了。 */
export function exportAvatar(source: AvatarSource, viewfinder: number, view: CropView): Promise<Blob | null> {
    const canvas = source.draw(sourceSquare(source, viewfinder, view), AVATAR_OUTPUT_SIZE);
    return encodeAvatar(canvas);
}
