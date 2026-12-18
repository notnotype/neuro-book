/**
 * 选封面文件时在本地先做的核对（docs/specs/workbench/bookshelf.md 输出 11）：只收 PNG、JPEG、WebP，至多 5 MB。作品信息对话框与模板建书台共用，
 * 服务端仍按文件开头的字节再核一遍（`sniffCoverType`），这里只为让不合规的文件当场被拒、不等到提交。只读 `type` 与 `size`，不碰 DOM。
 */

import {PROJECT_COVER_MAX_BYTES} from "../shared/cover";

const COVER_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);

/** 文件不合规的原因：格式不对先于太大；合规为 null。 */
export function coverFileProblem(file: {readonly type: string; readonly size: number}): "type" | "size" | null {
    if (!COVER_TYPES.has(file.type)) return "type";
    return file.size > PROJECT_COVER_MAX_BYTES ? "size" : null;
}
