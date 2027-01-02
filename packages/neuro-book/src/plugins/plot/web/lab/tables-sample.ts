/** 知情表与目标表的样本：带剧情数据的星瑕样本里的样子，手写。知情表、目标组与枢纽的夹具共用。 */
import type {AuthorAttitude, AuthorGoal} from "nbook/plugins/plot/core/author/goals";
import type {AuthorDegree} from "nbook/plugins/plot/core/author/knowing";
import type {SecretPerson, SecretRow} from "nbook/plugins/plot/core/author/secrets";

const name = (text: string, type = "人物") => ({name: text, type});
export const names = {
    xia: name("星瑕"), jin: name("星瑾"), hui: name("彗"), parents: name("父母"), sprite: name("魔法精灵（名字未定）"),
    k1: name("哥哥就是星瑕", "知识点"), k2: name("星瑕做过魔法少女", "知识点"), k3: name("那几年哥哥是被软禁", "知识点"), k4: name("父母没有死", "知识点"),
    g1: name("不让星瑾知道那几年的事", "目标"), g2: name("做个好哥哥", "目标"), g3: name("把星瑾接回家", "目标"), g4: name("弄清哥哥那几年去了哪", "目标"),
};
/** 一个人对一件事：给了章就带上“从哪一章起、怎么知道的”。 */
const cell = (degree: AuthorDegree, belief: string | null = null, since?: {readonly chapter: string; readonly how?: SecretPerson["how"]}): SecretPerson =>
    since === undefined ? {degree, belief} : {degree, belief, ...(since.how == null ? {} : {how: since.how}), turns: [{change: "c1", chapter: since.chapter, degree, belief}]};
export const rows: SecretRow[] = [
    {point: "k1", question: "彗的主人到底是谁？", secrecy: "secret", subject: "xia", people: {hui: cell("knows", null, {chapter: "1", how: "witnessed"}), xia: cell("knows"), jin: cell("none")}, others: [], othersTotal: 0, reader: {degree: "knows", suspects: {chapter: "1", paragraph: 8}, knows: {chapter: "1", paragraph: 8}}, reveals: [{plan: "p0", chapter: "1", mode: "explicit", done: true}], decisions: [], guards: []},
    {point: "k2", secrecy: "secret", subject: "xia", people: {hui: cell("knows"), xia: cell("knows"), jin: cell("forgot")}, others: [{person: "sprite", degree: "knows"}], othersTotal: 1, reader: {degree: "knows", suspects: {chapter: "1", paragraph: 13}, knows: {chapter: "1", paragraph: 13}}, reveals: [], decisions: [], guards: []},
    {point: "k3", question: "他那几年为什么不回家？", secrecy: "secret", subject: "xia", people: {hui: cell("knows"), xia: cell("knows"), jin: cell("misbelieves", "哥哥那几年不想回家，也不想管她", {chapter: "2", how: "inferred"})}, others: [], othersTotal: 0, reader: {degree: "suspects", suspects: {chapter: "2", paragraph: 10}, knows: null}, reveals: [], decisions: [{id: "d1", text: "什么时候让星瑾知道那几年的事", status: "pending", conclusion: null, due: "3"}], guards: []},
    {point: "k4", secrecy: "topSecret", subject: "parents", people: {hui: cell("none"), xia: cell("none"), jin: cell("none")}, others: [{person: "parents", degree: "knows"}, {person: "sprite", degree: "suspects"}], othersTotal: 2, reader: {degree: "unaware", suspects: null, knows: null}, reveals: [{plan: "p1", chapter: "3", mode: "explicit", done: false}], decisions: [{id: "d2", text: "父母以什么身份回来", status: "decided", conclusion: "双王", due: null}], guards: []},
];
export const people = ["hui", "xia", "jin"];
const goal = (id: string, holder: string, extra: Partial<AuthorGoal>): AuthorGoal => ({id, holder, name: names[id as keyof typeof names].name, 状态: "active", 轻重: "major", 层次: "want", 为什么: null, 基于: [], 冲突: [], 后继: null, 隐秘: null, conflicts: [], last: null, quiet: 2, stalled: false, ...extra});
export const goals: AuthorGoal[] = [
    goal("g1", "xia", {隐秘: "k3", 基于: ["k3"], conflicts: [{id: "g4", writtenOn: "other", holder: "jin"}]}),
    goal("g2", "xia", {隐秘: "k1", quiet: 31, stalled: true}),
    goal("g3", "xia", {状态: "achieved", last: {chapter: "2"}, quiet: 1}),
];
export const attitudes: AuthorAttitude[] = [
    {object: "jin", 态度: "想补偿她，又不知道怎么开口", notReduced: false, 起因: null, 称呼: "星瑾", 关系: "兄妹", 备注: null},
    {object: "hui", 态度: null, notReduced: true, 起因: null, 称呼: "彗", 关系: null, 备注: null},
];
export const candidates = [{id: "hui", name: "彗"}, {id: "xia", name: "星瑕"}, {id: "jin", name: "星瑾"}, {id: "parents", name: "父母"}, {id: "sprite", name: "魔法精灵（名字未定）"}];
