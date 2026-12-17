/** 格式化 B 站与 X 的播放量、点赞数与视频时长（供卡片与精读页共用）。 */

export function formatVideoDuration(seconds: number | null | undefined): string {
    if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return "";
    const total = Math.round(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) return `${String(hours)}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    return `${String(minutes)}:${String(secs).padStart(2, "0")}`;
}

export function formatCompactCount(value: number | null | undefined, locale: string): string {
    if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return "0";
    if (locale.startsWith("zh")) {
        if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
        if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`;
        return String(Math.round(value));
    }
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
    return String(Math.round(value));
}

/** 仅允许本机受控媒体代理路径作为真实条目图片地址，防止前端意外渲染外链防盗链或非法协议。 */
export function safeLocalMediaUrl(url: string | null | undefined): string | null {
    if (typeof url !== "string") return null;
    return url.startsWith("/api/cosmos.media/assets/") ? url : null;
}
