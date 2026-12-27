/**
 * Chrome CDP 端点回环校验与三平台浏览器可执行路径探测（radar.data-layer 输入与前置条件 4、输出 10）。
 *
 * 硬安全边界：CDP 端口具有完整浏览器控制能力，仅允许连接本机 `127.0.0.1` 或 `localhost`；
 * 任何非回环地址、`0.0.0.0`、内网 IP 或带凭据的地址一律以 `invalid-endpoint` 拒绝。
 */

import {existsSync} from "node:fs";
import {delimiter, join} from "node:path";

import {RadarError} from "../errors";

export interface ParsedLoopbackCdpEndpoint {
    readonly host: "127.0.0.1" | "localhost";
    readonly port: number;
    readonly httpBaseUrl: string;
}

export function validateLoopbackCdpEndpoint(endpointOrPort: string | number): ParsedLoopbackCdpEndpoint {
    if (typeof endpointOrPort === "number") {
        if (!Number.isInteger(endpointOrPort) || endpointOrPort < 1 || endpointOrPort > 65535) {
            throw new RadarError("invalid-endpoint", `CDP port ${String(endpointOrPort)} must be an integer between 1 and 65535`);
        }
        return {
            host: "127.0.0.1",
            port: endpointOrPort,
            httpBaseUrl: `http://127.0.0.1:${String(endpointOrPort)}`,
        };
    }

    const raw = endpointOrPort.trim();
    if (/^\d+$/u.test(raw)) {
        return validateLoopbackCdpEndpoint(Number(raw));
    }

    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//iu.test(raw) ? raw : `http://${raw}`;
    let parsed: URL;
    try {
        parsed = new URL(withScheme);
    } catch {
        throw new RadarError("invalid-endpoint", `malformed CDP endpoint: ${raw}`);
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "ws:") {
        throw new RadarError("invalid-endpoint", `CDP endpoint must use http:// or ws:// loopback scheme (got ${parsed.protocol})`);
    }
    if (parsed.username !== "" || parsed.password !== "") {
        throw new RadarError("invalid-endpoint", "CDP endpoint must not contain credentials");
    }
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
        throw new RadarError("invalid-endpoint", `CDP endpoint host must be 127.0.0.1 or localhost (rejected ${parsed.hostname})`);
    }

    const port = parsed.port !== "" ? Number(parsed.port) : 9222;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new RadarError("invalid-endpoint", `invalid CDP port in endpoint: ${raw}`);
    }

    return {
        host: parsed.hostname,
        port,
        httpBaseUrl: `http://${parsed.hostname}:${String(port)}`,
    };
}

/**
 * 跨平台（Windows / macOS / Linux）探测本机安装的 Chromium 内核浏览器（Chrome / Edge / Chromium）。
 * 不依赖外部 CLI，支持注入 `exists` 与 `env` 进行离线单元测试。
 */
export function discoverLocalBrowserExecutable(options: {
    readonly platform?: NodeJS.Platform;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly exists?: (filePath: string) => boolean;
} = {}): string | null {
    const platform = options.platform ?? process.platform;
    const env = options.env ?? process.env;
    const exists = options.exists ?? existsSync;

    if (typeof env.NBOOK_RADAR_CHROME_PATH === "string" && env.NBOOK_RADAR_CHROME_PATH.trim() !== "") {
        const explicit = env.NBOOK_RADAR_CHROME_PATH.trim();
        if (exists(explicit)) return explicit;
    }

    const candidates: string[] = [];
    if (platform === "win32") {
        const roots = [
            env.PROGRAMFILES,
            env["PROGRAMFILES(X86)"],
            env.LOCALAPPDATA,
        ].filter((v): v is string => typeof v === "string" && v.length > 0);
        for (const root of roots) {
            candidates.push(
                join(root, "Google", "Chrome", "Application", "chrome.exe"),
                join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
                join(root, "Chromium", "Application", "chrome.exe"),
            );
        }
    } else if (platform === "darwin") {
        candidates.push(
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        );
        if (typeof env.HOME === "string" && env.HOME.length > 0) {
            candidates.push(join(env.HOME, "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"));
        }
    } else {
        candidates.push(
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
            "/usr/bin/microsoft-edge-stable",
            "/snap/bin/chromium",
        );
        const pathDirs = (env.PATH ?? "").split(delimiter).filter(Boolean);
        for (const dir of pathDirs) {
            for (const bin of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]) {
                candidates.push(join(dir, bin));
            }
        }
    }

    for (const candidate of candidates) {
        if (exists(candidate)) return candidate;
    }
    return null;
}
