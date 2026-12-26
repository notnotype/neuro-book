/**
 * 作品导出二进制下载 HTTP 路由（docs/specs/export/export.md 输出 11，挂载在 `/api/nbook.export/`）。
 *
 * 采用同源 `POST /download` 返回标准二进制字节流，避免大电子书与 ZIP 归档经 WebSocket RPC 做 Base64 膨胀；
 * 失败时按标准 HTTP 状态码返回结构化 `{code, detail}` JSON，供导出对话框原位呈现可读原因。
 */

import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {Value} from "typebox/value";

import {rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";

import type {ProjectsService} from "nbook/shared/projects";

import {ExportDownloadRequestSchema, isValidExportMime, sanitizeExportFileName} from "../shared/contracts";
import type {ExportDownloadRequest, ExportErrorCode} from "../shared/contracts";
import {buildExportGenerateContext} from "./manuscript";
import type {DeclaredExportFormat, ExportFormatRegistry} from "./registry";

export interface ExportRouteSources {
    readonly projects: Pick<ProjectsService, "list" | "readMetadata">;
    readonly registry: ExportFormatRegistry;
    readonly declaredFormats: () => ReadonlyArray<DeclaredExportFormat>;
    readonly activateFormats: () => Promise<unknown>;
    readonly nowIso: () => string;
    readonly pluginSignal: AbortSignal;
    readonly record: (input: Omit<DiagnosticInput, "source">) => void;
}

const MAX_REQUEST_BYTES = 512 * 1024;

function statusForErrorCode(code: ExportErrorCode | "invalid-request"): number {
    switch (code) {
        case "invalid-request":
        case "invalid-options":
        case "empty-selection":
            return 400;
        case "unknown-project":
        case "unknown-format":
            return 404;
        case "identity-invalid":
            return 409;
        case "binder-invalid":
        case "private-note-leak":
            return 422;
        case "registry-invalid":
        case "format-failed":
            return 500;
    }
}

function buildContentDisposition(fileName: string): string {
    const asciiFallback = fileName.replace(/[^\x20-\x7e]/gu, "_").replace(/["\\]/gu, "_");
    const encoded = encodeURIComponent(fileName).replace(/['()*]/gu, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
    return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function createExportRoutes(sources: ExportRouteSources): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);

    const limit = bodyLimit({
        maxSize: MAX_REQUEST_BYTES,
        onError: (c) => c.json({code: "invalid-request", detail: "Export request payload is too large"}, 413),
    });

    app.post("/download", limit, async (c) => {
        let rawBody: unknown;
        try {
            rawBody = await c.req.json();
        } catch {
            return Response.json({code: "invalid-request", detail: "Request body must be valid JSON"}, {status: 400});
        }

        if (!Value.Check(ExportDownloadRequestSchema, rawBody)) {
            const first = [...Value.Errors(ExportDownloadRequestSchema, rawBody)][0];
            const detail = first === undefined ? "Invalid export request" : `${first.instancePath || "/"}: ${first.message}`;
            return Response.json({code: "invalid-request", detail}, {status: 400});
        }
        const request = rawBody as ExportDownloadRequest;

        await sources.activateFormats();
        const resolved = sources.registry.resolve(sources.declaredFormats(), request.formatId, request.options);
        if (!resolved.ok) {
            if (resolved.reason === "unknown-format") {
                return Response.json(
                    {code: "unknown-format", detail: `Export format "${request.formatId}" is not available`},
                    {status: statusForErrorCode("unknown-format")},
                );
            }
            return Response.json(
                {code: "invalid-options", detail: resolved.problems.map((p) => `${p.key}: ${p.reason}`).join(", "), problems: resolved.problems},
                {status: statusForErrorCode("invalid-options")},
            );
        }

        // 若某布尔选项声明了 `requires: "cover"` 且用户显式将其关闭，则不向生成上下文传递封面字节。
        const coverRequiredOff = (resolved.declaration.options ?? []).some(
            (opt) => opt.kind === "boolean" && opt.requires === "cover" && resolved.options[opt.key] === false,
        );

        const controller = new AbortController();
        const abortFromRequest = (): void => controller.abort();
        const abortFromPlugin = (): void => controller.abort();
        c.req.raw.signal.addEventListener("abort", abortFromRequest, {once: true});
        sources.pluginSignal.addEventListener("abort", abortFromPlugin, {once: true});

        try {
            const prepared = await buildExportGenerateContext(
                {projects: sources.projects},
                request,
                resolved.options,
                {
                    coverRequiredOff,
                    exportedAt: sources.nowIso(),
                    signal: controller.signal,
                },
            );
            if (!prepared.ok) {
                return Response.json(
                    {code: prepared.code, detail: prepared.detail},
                    {status: statusForErrorCode(prepared.code)},
                );
            }

            let artifact;
            try {
                artifact = await resolved.implementation.generate(prepared.context);
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                sources.record({
                    level: "warn",
                    event: "export.format-failed",
                    message: `Export format ${resolved.id} failed`,
                    data: {formatId: resolved.id, detail},
                });
                return Response.json(
                    {code: "format-failed", detail: `Format generator failed: ${detail}`},
                    {status: statusForErrorCode("format-failed")},
                );
            }

            if (
                artifact === null ||
                typeof artifact !== "object" ||
                typeof artifact.fileName !== "string" ||
                typeof artifact.mime !== "string" ||
                !(artifact.bytes instanceof Uint8Array)
            ) {
                sources.record({
                    level: "warn",
                    event: "export.format-failed",
                    message: `Export format ${resolved.id} returned an invalid artifact shape`,
                    data: {formatId: resolved.id},
                });
                return Response.json(
                    {code: "format-failed", detail: "Format generator returned an invalid artifact"},
                    {status: statusForErrorCode("format-failed")},
                );
            }

            const rawMime = artifact.mime.trim();
            if (rawMime !== "" && !isValidExportMime(rawMime)) {
                sources.record({
                    level: "warn",
                    event: "export.format-failed",
                    message: `Export format ${resolved.id} returned an invalid MIME type`,
                    data: {formatId: resolved.id},
                });
                return Response.json(
                    {code: "format-failed", detail: "Format generator returned an invalid MIME type"},
                    {status: statusForErrorCode("format-failed")},
                );
            }

            const safeFileName = sanitizeExportFileName(artifact.fileName, resolved.declaration.extension);
            const mime = rawMime !== "" ? rawMime : resolved.declaration.mime;
            const bodyBuffer = artifact.bytes.buffer.slice(
                artifact.bytes.byteOffset,
                artifact.bytes.byteOffset + artifact.bytes.byteLength,
            ) as ArrayBuffer;

            return new Response(bodyBuffer, {
                status: 200,
                headers: {
                    "Content-Type": mime,
                    "Content-Length": String(artifact.bytes.byteLength),
                    "Content-Disposition": buildContentDisposition(safeFileName),
                    "X-Export-Filename": encodeURIComponent(safeFileName),
                    "Cache-Control": "no-store",
                },
            });
        } finally {
            c.req.raw.signal.removeEventListener("abort", abortFromRequest);
            sources.pluginSignal.removeEventListener("abort", abortFromPlugin);
        }
    });

    return app;
}
