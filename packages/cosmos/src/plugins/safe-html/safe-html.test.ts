import {describe, expect, test} from "bun:test";

import {
    buildSafeHtmlSrcDoc,
    parseSafeHtmlHeightMessage,
    SAFE_HTML_HEIGHT_MAX,
    SAFE_HTML_HEIGHT_MIN,
    SAFE_HTML_SANDBOX_CSP,
} from "cosmos/shared/safe-html/sandbox";

import {normalizeUntrustedHtml} from "./backend/normalizer";
import {validateSafeHtmlBrief} from "./backend/validator";

const SAMPLE_EVIDENCE = [{itemId: "item-1", quote: "Quoted evidence", sourceName: "SemiAnalysis RSS"}];

function makePayload(html: string) {
    return {
        headline: "Blackwell 液冷供应链简报",
        summary: "汇总近期液冷机柜与上游快接头供应商的交叉验证信息。",
        html,
        evidence: SAMPLE_EVIDENCE,
    };
}

describe("cosmos.safe-html — 资产 A（安全 HTML 简报 AST 攻防校验与沙箱）", () => {
    test("放行合规的自包含交互简报（内联 CSS、内联 SVG、页内锚点与 data:image）并计算 SHA-256", () => {
        const html = `
            <style>.card { padding: 12px; border: 1px solid var(--border); }</style>
            <div class="card">
                <h2><a href="#details">液冷异动</a></h2>
                <img src="data:image/png;base64,iVBORw0KGgo=" alt="chart" />
                <script>document.documentElement.dataset.ready = "1";</script>
            </div>
        `;
        const res = validateSafeHtmlBrief(makePayload(html));
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        expect(res.data.htmlSha256).toMatch(/^[0-9a-f]{64}$/u);
        expect(res.data.byteSize).toBeGreaterThan(0);

        // 静态模式 allowInlineScripts: false 必须拒绝内联脚本与 on* 事件属性
        const staticRes = validateSafeHtmlBrief(makePayload(html), {allowInlineScripts: false});
        expect(staticRes).toEqual({ok: false, reasonCode: "disallowed_script"});

        const onclickRes = validateSafeHtmlBrief(makePayload('<button onclick="alert(1)">x</button>'), {allowInlineScripts: false});
        expect(onclickRes).toEqual({ok: false, reasonCode: "disallowed_script"});
    });

    test("srcdoc 与校验用同一解析器：脚本文本与属性里的 head、body 字样不会吞掉合法内容", () => {
        const html = '<p>x</p><script>var a="<head>";</script><p>mid-content</p><script>var b="</head>";</script><p title="</body>">tail</p>';
        const res = validateSafeHtmlBrief(makePayload(html));
        expect(res.ok).toBe(true);
        const srcDoc = buildSafeHtmlSrcDoc({html, token: "token-12345678"});
        expect(srcDoc).toContain("mid-content");
        expect(srcDoc).toContain('var a="<head>";');
        expect(srcDoc).toContain('var b="</head>";');
        expect(srcDoc).toContain('title="</body>">tail</p>');
        // 宿主外壳的 CSP 仍排在 head 最前
        expect(srcDoc.indexOf("Content-Security-Policy")).toBeLessThan(srcDoc.indexOf("mid-content"));
    });

    test("钻入 <template>.content 拦截隐藏的 <iframe> 与外链资源绕过", () => {
        expect(
            validateSafeHtmlBrief(makePayload('<template><iframe src="https://evil.example"></iframe></template>')),
        ).toEqual({ok: false, reasonCode: "disallowed_tag"});

        expect(
            validateSafeHtmlBrief(makePayload('<template><img src="https://evil.example/pixel.png"></template>')),
        ).toEqual({ok: false, reasonCode: "external_url"});
    });

    test("拦截 CSS 反绕过（注释拆分、十六进制转义 @\\69mport 与外链 url()）", () => {
        expect(
            validateSafeHtmlBrief(makePayload("<style>@\\69mport 'https://evil.example/a.css';</style><p>hi</p>")),
        ).toEqual({ok: false, reasonCode: "disallowed_css"});

        expect(
            validateSafeHtmlBrief(makePayload("<style>/*x*/@import url('https://evil.example/b.css');</style><p>hi</p>")),
        ).toEqual({ok: false, reasonCode: "disallowed_css"});

        expect(
            validateSafeHtmlBrief(makePayload('<div style="background: url(https://evil.example/track.png)">x</div>')),
        ).toEqual({ok: false, reasonCode: "disallowed_css"});
    });

    test("拦截控制字符混淆（java&#x09;script:）、外链 <a href>、meta http-equiv 与超过 256 KiB 体积上限", () => {
        expect(
            validateSafeHtmlBrief(makePayload('<a href="java&#x09;script:alert(1)">click</a>')),
        ).toEqual({ok: false, reasonCode: "external_url"});

        expect(
            validateSafeHtmlBrief(makePayload('<a href="https://example.com">outbound</a>')),
        ).toEqual({ok: false, reasonCode: "external_url"});

        expect(
            validateSafeHtmlBrief(makePayload('<meta http-equiv="refresh" content="0;url=https://evil.example"><p>hi</p>')),
        ).toEqual({ok: false, reasonCode: "disallowed_tag"});

        const oversized = `<p>${"a".repeat(262_145)}</p>`;
        expect(validateSafeHtmlBrief(makePayload(oversized))).toEqual({
            ok: false,
            reasonCode: "size_exceeded",
        });
    });

    test("buildSafeHtmlSrcDoc 强制首位注入不可覆写 CSP，parseSafeHtmlHeightMessage 严格校源与钳制高度", () => {
        const token = "mount_token_12345678";
        const srcDoc = buildSafeHtmlSrcDoc({
            html: '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><style>.x{color:red}</style></head><body><p>ok</p></body></html>',
            token,
            appearance: "dark",
        });

        const cspIndex = srcDoc.indexOf(`<meta http-equiv="Content-Security-Policy" content="${SAFE_HTML_SANDBOX_CSP}">`);
        expect(cspIndex).toBeGreaterThan(0);
        expect(srcDoc).not.toContain("default-src *");
        expect(srcDoc).toContain('data-cosmos-appearance="dark"');

        const fakeWindow = {id: "iframe-win"};
        expect(
            parseSafeHtmlHeightMessage({origin: "null", source: fakeWindow, data: {type: "cosmos:custom-height", token, height: 640}}, fakeWindow, token),
        ).toBe(640);
        expect(
            parseSafeHtmlHeightMessage({origin: "null", source: fakeWindow, data: {type: "cosmos:custom-height", token, height: 50}}, fakeWindow, token),
        ).toBe(SAFE_HTML_HEIGHT_MIN);
        expect(
            parseSafeHtmlHeightMessage({origin: "null", source: fakeWindow, data: {type: "cosmos:custom-height", token, height: 99999}}, fakeWindow, token),
        ).toBe(SAFE_HTML_HEIGHT_MAX);
        // 非 null origin、伪造 source、错误 token 一律拒绝
        expect(
            parseSafeHtmlHeightMessage({origin: "http://127.0.0.1:4600", source: fakeWindow, data: {type: "cosmos:custom-height", token, height: 640}}, fakeWindow, token),
        ).toBeNull();
        expect(
            parseSafeHtmlHeightMessage({origin: "null", source: {id: "other"}, data: {type: "cosmos:custom-height", token, height: 640}}, fakeWindow, token),
        ).toBeNull();
        expect(
            parseSafeHtmlHeightMessage({origin: "null", source: fakeWindow, data: {type: "cosmos:custom-height", token: "wrong_token_999", height: 640}}, fakeWindow, token),
        ).toBeNull();
    });
});

describe("cosmos.safe-html — 资产 B（外部不可信 RSS HTML 结构化清洗）", () => {
    test("剥离 <script>/<style>/<iframe> 与 javascript: 链接，保留安全正文与相对链接补全", () => {
        const draft = normalizeUntrustedHtml(
            `
            <h1>标题</h1>
            <script>alert("xss")</script>
            <iframe src="https://evil.example"></iframe>
            <p>正文含 <a href="/posts/1">相对链接</a> 与 <a href="javascript:alert(1)">危险链接</a>。</p>
            <img src="/img/cover.png" alt="封面" />
            `,
            "https://news.example.com",
        );

        expect(draft.contentText).toContain("标题");
        expect(draft.contentText).toContain("相对链接");
        expect(draft.contentText).not.toContain("alert");
        expect(draft.blocks.some((b) => b.type === "image" && b.sourceUrl === "https://news.example.com/img/cover.png")).toBe(true);
        expect(draft.warnings.some((w) => w.includes("unsafe or invalid link"))).toBe(true);
    });
});
