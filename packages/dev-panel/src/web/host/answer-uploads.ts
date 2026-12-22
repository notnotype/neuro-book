import {ref, type Ref} from "vue";
import {ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_ANSWER} from "../../core/attachments.js";
import {ApiError, sendImage} from "./api.js";
import type {AnswerDraft, DraftAttachment} from "./answers.js";

/**
 * 答复草稿里贴图的上传（事项 #86）：开发者粘贴、拖进来或点“附图片”选的图，立刻暂存到面板（`POST /api/answer-uploads`），
 * 成功后作为一条 `DraftAttachment` 进草稿；还在传的与传失败的只在这里（`jobs`），不进草稿、不存本机：刷新之后它们本来也传不完。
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
};

let jobSequence = 0;

/** 上传前在本地挡掉的：不是白名单里的图片、超过上限。服务端还会按文件头再认一遍。 */
export function localImageProblem(file: Pick<File, "type" | "size">): string | null {
    if (file.type !== "" && !Object.hasOwn(ATTACHMENT_TYPES, file.type)) return "不是 PNG、JPEG、WebP 或 GIF 图片";
    if (file.size === 0) return "是空文件";
    if (file.size > MAX_ATTACHMENT_BYTES) return `超过 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`;
    return null;
}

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

export function useAnswerUploads(draft: Ref<AnswerDraft>): {
    jobs: Ref<UploadJob[]>;
    add: (questionId: string | null, files: readonly File[]) => Promise<void>;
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

    async function uploadOne(questionId: string | null, file: File, problem: string | null): Promise<void> {
        jobSequence += 1;
        const key = `upload-${jobSequence}`;
        const name = file.name || "粘贴的图片";
        const started = generation;
        jobs.value = [...jobs.value, {key, questionId, name, state: problem ? "failed" : "uploading", preview: null, error: problem}];
        if (problem) return;
        void readPreview(file).then((preview) => {
            if (jobs.value.some((job) => job.key === key && job.state === "uploading")) update(key, {preview});
        });
        try {
            const body = await sendImage<UploadResponse>("/api/answer-uploads", file, name);
            if (started !== generation || !jobs.value.some((job) => job.key === key)) return;
            const {upload} = body.data;
            const attachment: DraftAttachment = {uploadId: upload.uploadId, questionId, name: upload.name, mime: upload.mime, size: upload.size, width: upload.width, height: upload.height, key};
            jobs.value = jobs.value.filter((job) => job.key !== key);
            draft.value = {...draft.value, attachments: [...draft.value.attachments, attachment]};
        } catch (error) {
            if (started !== generation) return;
            update(key, {state: "failed", error: error instanceof ApiError ? error.message : error instanceof Error ? error.message : String(error)});
        }
    }

    /** 逐张检查后并发上传；超过一份答复的张数上限的直接记成失败，不发请求。 */
    async function add(questionId: string | null, files: readonly File[]): Promise<void> {
        let room = MAX_ATTACHMENTS_PER_ANSWER - draft.value.attachments.length - jobs.value.filter((job) => job.state === "uploading").length;
        const started = files.map((file) => {
            const problem = localImageProblem(file) ?? (room <= 0 ? `一份答复最多 ${MAX_ATTACHMENTS_PER_ANSWER} 张图片` : null);
            if (problem === null) room -= 1;
            return uploadOne(questionId, file, problem);
        });
        await Promise.all(started);
    }

    return {
        jobs,
        add,
        dismiss: (key) => (jobs.value = jobs.value.filter((job) => job.key !== key)),
        reset: () => {
            generation += 1;
            jobs.value = [];
        },
    };
}
