import {describe, expect, it} from "bun:test";

import {pluginIdProblem, publisherNameProblem, repositoryProblem} from "../src/console/validate";

describe("控制台表单的本地检查", () => {
    it("发布者名：小写字母开头，只含小写字母、数字与连字符，保留名不能占", () => {
        expect(publisherNameProblem("acme")).toBeNull();
        expect(publisherNameProblem("a-1")).toBeNull();
        expect(publisherNameProblem("")).toBe("empty");
        expect(publisherNameProblem("Acme")).toBe("segment");
        expect(publisherNameProblem("1acme")).toBe("segment");
        expect(publisherNameProblem("a.b")).toBe("segment");
        expect(publisherNameProblem("nbook")).toBe("reserved");
        expect(publisherNameProblem("a".repeat(65))).toBe("tooLong");
    });

    it("插件 id：两段、发布者必须是自己名下的", () => {
        expect(pluginIdProblem("acme.demo", ["acme"])).toBeNull();
        expect(pluginIdProblem("acme.demo", ["other"])).toBe("idPublisher");
        expect(pluginIdProblem("acme", ["acme"])).toBe("idShape");
        expect(pluginIdProblem("acme.demo.x", ["acme"])).toBe("idShape");
        expect(pluginIdProblem("acme.Demo", ["acme"])).toBe("idShape");
        expect(pluginIdProblem("", ["acme"])).toBe("empty");
    });

    it("仓库：owner/repo，仓库名不收 .、.. 与 .git 结尾", () => {
        expect(repositoryProblem("acme/demo")).toBeNull();
        expect(repositoryProblem("Acme-1/my.repo_x")).toBeNull();
        expect(repositoryProblem("acme")).toBe("repository");
        expect(repositoryProblem("acme/demo.git")).toBe("repository");
        expect(repositoryProblem("acme/..")).toBe("repository");
        expect(repositoryProblem("-acme/demo")).toBe("repository");
        expect(repositoryProblem("https://github.com/acme/demo")).toBe("repository");
        expect(repositoryProblem("")).toBe("empty");
    });
});
