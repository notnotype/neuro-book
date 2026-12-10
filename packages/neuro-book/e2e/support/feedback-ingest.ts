/**
 * e2e 用的问卷收件端（由 Bun 跑；Playwright 在 Node 里，`Bun.serve` 与 `bun:sqlite` 用不了）：问卷插件的测试收件端
 * （`plugins/feedback/testing/ingest.ts`，官方站反馈模块的真实实现）加一个控制接口，用例经 HTTP 发布问卷、停开监听、读收到的请求。
 * 用法：`bun e2e/support/feedback-ingest.ts <数据目录>`；启动后打印 `READY <收件地址> <控制地址>`，收到 stdin 结束就关掉模块并退出。
 *
 * 控制接口：`POST /publish`（正文是问卷内容，回 `{id}`）、`POST /close`（正文 `{surveyId}`）、`POST /stop`、`POST /listen`、
 * `GET /requests`、`GET /stored?surveyId=`（模块库里记下的答卷编号）；反馈与报告：`GET /messages`、`GET /issues`（库里记下的反馈与报告）、
 * `POST /lose`（下一个请求记入库、回应丢掉）、`POST /script`（正文 `{responses}`：之后的请求不交给模块、按给的回应回）。
 */

import type {SurveyContent} from "@notnotype/nb-site-feedback-contract";

import {startTestFeedbackIngest} from "nbook/plugins/feedback/testing/ingest";

const dir = process.argv[2];
if (dir === undefined) throw new Error("usage: feedback-ingest.ts <data dir>");

const ingest = startTestFeedbackIngest(dir, {now: () => Date.now()});
const control = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/publish") return Response.json({id: await ingest.publish(await request.json() as SurveyContent)});
        if (url.pathname === "/close") {
            await ingest.close(((await request.json()) as {surveyId: string}).surveyId);
            return Response.json({ok: true});
        }
        if (url.pathname === "/stop") {
            await ingest.stop();
            return Response.json({ok: true});
        }
        if (url.pathname === "/listen") {
            ingest.listen();
            return Response.json({ok: true});
        }
        if (url.pathname === "/requests") return Response.json(ingest.requests);
        if (url.pathname === "/messages") return Response.json(ingest.storedMessages());
        if (url.pathname === "/issues") return Response.json(ingest.storedIssues());
        if (url.pathname === "/lose") {
            ingest.loseNextResponse();
            return Response.json({ok: true});
        }
        if (url.pathname === "/script") {
            ingest.script(...((await request.json()) as {responses: Parameters<typeof ingest.script>}).responses);
            return Response.json({ok: true});
        }
        if (url.pathname === "/stored") return Response.json(ingest.storedResponseIds(url.searchParams.get("surveyId") ?? ""));
        return new Response(null, {status: 404});
    },
});
console.log(`READY ${ingest.origin} http://127.0.0.1:${String(control.port)}`);
process.stdin.on("end", () => {
    void ingest.shutdown().then(() => {
        void control.stop(true);
        process.exit(0);
    });
});
process.stdin.resume();
