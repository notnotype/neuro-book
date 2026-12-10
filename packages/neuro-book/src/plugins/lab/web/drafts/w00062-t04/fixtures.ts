/**
 * w00062 t04 小说站“作者公开主页”第 1 轮原型的 Component Lab 场景登记。
 * 桌面建议 `vp=1440x900`，手机建议 `vp=390x844`；同时为各核心状态登记 `-mobile` 场景便于评审直达。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsAuthorPage from "./NovelsAuthorPage.vue";

type AuthorPageProps = InstanceType<typeof NovelsAuthorPage>["$props"];
const authorScene = (id: string, label: string, props: AuthorPageProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof NovelsAuthorPage>({
        component: "NovelsAuthorPage",
        scenes: [
            authorScene("r1-default", "r1 正常 · 12 部作品有简介", {
                initialViewer: "guest",
                initialWorkCount: 12,
                initialHasBio: true,
            }),
            authorScene("r1-no-bio", "r1 正常 · 无简介", {
                initialViewer: "guest",
                initialWorkCount: 12,
                initialHasBio: false,
            }),
            authorScene("r1-single-work", "r1 边界 · 只有一部作品", {
                initialViewer: "guest",
                initialWorkCount: 1,
                initialHasBio: true,
            }),
            authorScene("r1-owner", "r1 本人 · 带编辑主页入口", {
                initialViewer: "owner",
                initialWorkCount: 12,
                initialHasBio: true,
            }),
            authorScene("r1-not-found-empty", "r1 404 · 无公开作品", {
                initialViewer: "guest",
                initialWorkCount: 0,
                initialHasBio: true,
            }),
            authorScene("r1-not-found-missing", "r1 404 · 用户名不存在", {
                initialViewer: "guest",
                initialUnknownAuthor: true,
            }),
            authorScene("r1-loading", "r1 加载中 · 等高骨架", {
                initialLoadState: "loading",
            }),
            authorScene("r1-error", "r1 加载失败 · 可重试", {
                initialLoadState: "error",
            }),
            authorScene("r1-long-profile", "r1 边界 · 长笔名与近 160 字简介", {
                initialViewer: "owner",
                initialWorkCount: 6,
                initialHasBio: true,
                initialProfileVariant: "long",
            }),
            authorScene("r1-default-mobile", "r1 手机 · 12 部作品有简介", {
                initialViewer: "guest",
                initialWorkCount: 12,
                initialHasBio: true,
            }),
            authorScene("r1-no-bio-mobile", "r1 手机 · 无简介", {
                initialViewer: "guest",
                initialWorkCount: 12,
                initialHasBio: false,
            }),
            authorScene("r1-single-work-mobile", "r1 手机 · 只有一部作品", {
                initialViewer: "guest",
                initialWorkCount: 1,
                initialHasBio: true,
            }),
            authorScene("r1-owner-mobile", "r1 手机 · 本人查看", {
                initialViewer: "owner",
                initialWorkCount: 12,
                initialHasBio: true,
            }),
            authorScene("r1-not-found-mobile", "r1 手机 · 404 不存在", {
                initialViewer: "guest",
                initialWorkCount: 0,
            }),
            authorScene("r1-loading-mobile", "r1 手机 · 加载骨架", {
                initialLoadState: "loading",
            }),
            authorScene("r1-error-mobile", "r1 手机 · 加载失败", {
                initialLoadState: "error",
            }),
            authorScene("r1-long-profile-mobile", "r1 手机 · 长笔名与近 160 字简介", {
                initialViewer: "owner",
                initialWorkCount: 6,
                initialHasBio: true,
                initialProfileVariant: "long",
            }),
        ],
        load: async () => (await import("./NovelsAuthorFixture.vue")).default as never,
    }),
];
