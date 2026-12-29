import {ref, type Ref} from "vue";
import {MAX_ATTACHMENTS_PER_ANSWER} from "../../core/attachments.js";
import {ApiError, sendImage} from "./api.js";
import {removeDraftImagePlaceholder, type AnswerDraft, type DraftAttachment} from "./answers.js";
import {localImageProblem, planAttachmentSeqs, resolveDraftAttachmentSeqs, sortByAttachmentSeq} from "./attachment-placeholders.js";

export {localImageProblem};

/**
 * 答复草稿里贴图的上传（事项 #86、Item 206）：开发者粘贴、拖进来或点“附图片”选的图，立刻暂存到面板（`POST /api/answer-uploads`），
 * 成功后作为一条 `DraftAttachment`（保留预先分配的草稿序号 `seq` 并按 `seq` 升序落位）进草稿；还在传的与传失败的只在这里（`jobs`），
 * 不进草稿、不存本机：刷新之后它们本来也传不完。上传被取消或服务端拒收时同步清掉草稿里对应的 `[图 N]` 占位符。
 *
 * 只有页面（宿主）调它，零件经 props 拿 `jobs`、经事件要求添加与去掉。合同见 docs/panel.md 的“写接口”的“答复的图片”。
 */

export type UploadJob = {
    key: string;
    questionId: string | null;
    name: string;
    state: "uploading" | "failed";
    /** 上传中的本地预览（`data:` 地址：面板的 CSP 不放 `blob:`）；读不出或文件不是图片时为 null。 */
    preview: string | null;
    error: string | null;
    /** 预先分配的草稿序号（1 起），与立刻插入输入框的 `[图 N]` 一致；校验拦截或上传失败时为 null。 */
    seq: number | null;
};

let jobSequence = 0;

function readPreview(file: Blob): Promise<string | null> {
    return new Promise((resolve) => {
        // 预览只是锦上添花：没有 FileReader 的环境（测试）里就不给预览，格子先画占位图标。
        if (typeof FileReader === "undefined") return resolve(null);
        const reader = new FileReader();
        reader.addEventListener("load", () => resolve(typeof reader.result === "string" ? reader.result : null));
        reader.addEventListener("error", () => resolve(null));
        reader.readAsDataURL(file);
    });
}

type UploadResponse = {upload: {uploadId: string; name: string; mime: string; size: number; width: number | null; height: number | null}};

function insertAttachmentInSeqOrder(attachments: readonly DraftAttachment[], incoming: DraftAttachment): DraftAttachment[] {
    const combined = [...attachments, incoming];
    const seqMap = resolveDraftAttachmentSeqs(combined);
    return sortByAttachmentSeq(combined.map((item) => ({item, seq: seqMap.get(item) ?? null}))).map((entry) => entry.item);
}

export function useAnswerUploads(draft: Ref<AnswerDraft>): {
    jobs: Ref<UploadJob[]>;
    add: (questionId: string | null, files: readonly File[], plannedSeqs?: readonly (number | null)[]) => Promise<void>;
    dismiss: (key: string) => void;
    reset: () => void;
} {
    const jobs = ref<UploadJob[]>([]);
    /**
     * 草稿被整份换掉（提交成功、关闭评审）时加一：那之前开始的上传回来时不再写进新草稿，否则刚提交完的图又出现在空表单里。
     */
    let generation = 0;

    function update(key: string, change: Partial<UploadJob>): void {
        jobs.value = jobs.value.map((job) => (job.key === key ? {...job, ...change} : job));
    }

    async function runUpload(job: UploadJob, file: File, started: number): Promise<void> {
        if (job.state === "failed") return;
        void readPreview(file).then((preview) => {
            if (jobs.value.some((entry) => entry.key === job.key && entry.state === "uploading")) update(job.key, {preview});
        });
        try {
            const body = await sendImage<UploadResponse>("/api/answer-uploads", file, job.name);
            if (started !== generation || !jobs.value.some((entry) => entry.key === job.key)) return;
            const {upload} = body.data;
            const attachment: DraftAttachment = {
                uploadId: upload.uploadId,
                questionId: job.questionId,
                name: upload.name,
                mime: upload.mime,
                size: upload.size,
                width: upload.width,
                height: upload.height,
                key: job.key,
                ...(job.seq !== null ? {seq: job.seq} : {}),
            };
            jobs.value = jobs.value.filter((entry) => entry.key !== job.key);
            draft.value = {...draft.value, attachments: insertAttachmentInSeqOrder(draft.value.attachments, attachment)};
        } catch (error) {
            if (started !== generation) return;
            const liveJob = jobs.value.find((entry) => entry.key === job.key);
            if (!liveJob) return;
            if (liveJob.seq !== null) {
                draft.value = removeDraftImagePlaceholder(draft.value, liveJob.questionId, liveJob.seq);
            }
            update(job.key, {
                state: "failed",
                seq: null,
                error: error instanceof ApiError ? error.message : error instanceof Error ? error.message : String(error),
            });
        }
    }

    /** 逐张检查后并发上传；超过一份答复的张数上限的直接记成失败，不发请求。 */
    async function add(questionId: string | null, files: readonly File[], plannedSeqs?: readonly (number | null)[]): Promise<void> {
        const started = generation;
        const autoSeqs = planAttachmentSeqs(draft.value.attachments, jobs.value, files);
        let room = MAX_ATTACHMENTS_PER_ANSWER - draft.value.attachments.length - jobs.value.filter((job) => job.state === "uploading").length;
        const created: Array<{job: UploadJob; file: File}> = [];

        for (let index = 0; index < files.length; index += 1) {
            const file = files[index]!;
            const problem = localImageProblem(file) ?? (room <= 0 ? `一份答复最多 ${MAX_ATTACHMENTS_PER_ANSWER} 张图片` : null);
            let seq: number | null = null;
            if (problem === null) {
                room -= 1;
                const planned = plannedSeqs && plannedSeqs.length === files.length ? plannedSeqs[index] : undefined;
                seq = typeof planned === "number" && Number.isInteger(planned) && planned >= 1 ? planned : autoSeqs[index] ?? null;
            }
            jobSequence += 1;
            const key = `upload-${jobSequence}`;
            const name = file.name || "粘贴的图片";
            created.push({
                job: {key, questionId, name, state: problem ? "failed" : "uploading", preview: null, error: problem, seq},
                file,
            });
        }
        // 同步批量写入 jobs，保证连续两次贴图（即使在同一个 tick 内）都能立刻看到已占用的序号与名额。
        jobs.value = [...jobs.value, ...created.map((entry) => entry.job)];
        await Promise.all(created.map(({job, file}) => runUpload(job, file, started)));
    }

    return {
        jobs,
        add,
        dismiss: (key) => {
            const target = jobs.value.find((job) => job.key === key);
            if (target && target.seq !== null) {
                draft.value = removeDraftImagePlaceholder(draft.value, target.questionId, target.seq);
            }
            jobs.value = jobs.value.filter((job) => job.key !== key);
        },
        reset: () => {
            generation += 1;
            jobs.value = [];
        },
    };
}
