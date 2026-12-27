/** 没写完的开书草稿：每个客户端一份，关掉页面再来接着写；成书或清空后为空。 */

import {Type} from "typebox";
import {watch} from "vue";

import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import {DraftSchema} from "./draft";
import type {Draft} from "./draft";

const RecordSchema = Type.Object({draft: Type.Union([DraftSchema, Type.Null()])}, {additionalProperties: false});

export const OPENING_DRAFT_RECORD = defineRecord({key: "book-opening.draft", scope: "user", locality: "local", version: 1, schema: RecordSchema});

export const openingDraftStore = defineStore("book-opening-draft", ({persist}) => {
    const record = persist(OPENING_DRAFT_RECORD, {initial: {draft: null}});
    /** 上次没存上而停着的时候只记最后一份，不排长队：草稿只有最新的有用。 */
    let latest: {readonly draft: Draft | null} | null = null;
    const flush = (): void => {
        if (latest === null || record.queue > 1) return;
        const value = latest;
        latest = null;
        void record.commit(() => value).then(flush);
    };
    const waitReady = async (): Promise<void> => {
        if (record.ready) return;
        await new Promise<void>((resolve) => {
            const stop = watch(() => record.ready, (ready) => {
                if (!ready) return;
                stop();
                resolve();
            }, {flush: "sync"});
        });
    };
    return {
        state: {record},
        actions: {
            save: (draft: Draft | null): void => {
                latest = {draft};
                if (record.save.state === "failed" || record.save.state === "unknown") record.discardAll();
                flush();
            },
            /** 串行提交并等待持久化落盘完成，供跨插件交接确认真实写入结果。 */
            saveAndWait: async (draft: Draft | null): Promise<{readonly ok: true} | {readonly ok: false; readonly message: string}> => {
                await waitReady();
                if (record.failure !== null) {
                    await record.reopen();
                    if (record.failure !== null) {
                        return {ok: false, message: record.failure};
                    }
                }
                latest = null;
                if (record.save.state === "failed" || record.save.state === "unknown") {
                    record.discardAll();
                }
                const outcome = await record.commit(() => ({draft}));
                if (outcome === "saved" || outcome === "unchanged") {
                    return {ok: true};
                }
                const code = record.save.state === "failed" || record.save.state === "unknown"
                    ? record.save.code
                    : outcome;
                return {ok: false, message: code};
            },
            /** 首个快照到了（或确定读不到）再给：早给的是空的，会让人以为草稿没了。 */
            load: async (): Promise<Draft | null> => {
                await waitReady();
                return record.failure === null ? JSON.parse(JSON.stringify(record.display.draft)) as Draft | null : null;
            },
            /** 区分记录读取失败与尚无草稿，避免在存储故障时把旧草稿当空记录覆盖。 */
            loadChecked: async (): Promise<{readonly ok: true; readonly draft: Draft | null} | {readonly ok: false; readonly message: string}> => {
                await waitReady();
                if (record.failure !== null) {
                    await record.reopen();
                    if (record.failure !== null) {
                        return {ok: false, message: record.failure};
                    }
                }
                return {
                    ok: true,
                    draft: JSON.parse(JSON.stringify(record.display.draft)) as Draft | null,
                };
            },
        },
    };
});

export type OpeningDraftStore = ReturnType<typeof openingDraftStore.create>;
