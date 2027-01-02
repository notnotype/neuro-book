/**
 * 浏览器文件下载宿主能力：页面通过 `useSite().downloadFile(...)` 触发文本文件下载，组件测试在 `site-harness.ts` 注入捕获函数，
 * 避免直接依赖全局 `URL.createObjectURL` 与 DOM 锚点点击。
 *
 * 对象 URL 延迟 10 秒再回收：部分浏览器（如 Safari / Firefox）在异步接手大文件下载前如果同步或 0ms 回收 `blob:` URL，会中断下载。
 */

const REVOKE_OBJECT_URL_DELAY_MS = 10_000;

export interface DownloadFileRequest {
    readonly filename: string;
    readonly content: string;
    readonly mimeType: string;
}

export type DownloadFile = (file: DownloadFileRequest) => void;

export function browserDownloadFile(win: Window): DownloadFile {
    const urlApi = (win as Window & typeof globalThis).URL;
    return ({filename, content, mimeType}) => {
        const blob = new Blob([content], {type: mimeType});
        const url = urlApi.createObjectURL(blob);
        const link = win.document.createElement("a");
        link.href = url;
        link.download = filename;
        link.style.display = "none";
        win.document.body.append(link);
        try {
            link.click();
        } finally {
            link.remove();
            win.setTimeout(() => urlApi.revokeObjectURL(url), REVOKE_OBJECT_URL_DELAY_MS);
        }
    };
}
