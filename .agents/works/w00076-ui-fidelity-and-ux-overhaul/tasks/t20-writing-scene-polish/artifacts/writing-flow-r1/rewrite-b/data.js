/**
 * NeuroBook 写作场景底稿数据与假模型（真实样例：《星瑕》）
 * 供下游设计者直接读取 `window.NBData` 与调用 `window.NBBase.mockModel`。
 * 离线可用，零外部依赖。
 */
(function (global) {
  "use strict";

  const BOOK = {
    id: "xingxia",
    title: "星瑕",
    description: "灾变之后，星瑕瞒着妹妹做了魔法少女，靠一层认知滤镜扮回从前的哥哥。她想修补这个家，星瑾却早不信他了。",
    color: "#1d4ed8",
    style: {
      configured: false,
      genre: "都市奇幻 · 轻悬疑",
      stance: "克制第三人称自然叙事，重视动作与感官细节，不代替读者下结论。",
      axes: ["句式长短交错，动作与心理分离", "克制形容词堆砌，优先写具体物象"],
      taboos: [{ forbid: "空洞情绪总结句（如“心中五味杂陈”）", replaceWith: "用停顿、眼神或手部小动作落地" }],
      excerpts: [],
    },
  };

  /* ── 人物与设定（来自真实《星瑕》样本） ── */
  const PEOPLE = [
    {
      id: "p_xia",
      name: "星瑕",
      short: "瑕",
      colorVar: "--cp-tint-2",
      role: "主角 · 隐退魔法少女（扮作哥哥）",
      look: "银白长发及腰，浅灰蓝的眼睛，个子娇小（滤镜下为瘦高少年）",
      stats: { 存款: "19,800 联邦币", 魔力: "3,110", 样子: "哥哥（滤镜中）" },
      goals: [
        { id: "g1", text: "做个好哥哥", status: "进行中", conflict: null },
        { id: "g2", text: "不让星瑾知道那几年的事", status: "进行中", conflict: "与星瑾相撞" },
        { id: "g3", text: "把星瑾接回家", status: "已达成", conflict: null },
      ],
      misbeliefs: [],
      beatCount: 6,
    },
    {
      id: "p_jin",
      name: "星瑾",
      short: "瑾",
      colorVar: "--cp-tint-5",
      role: "妹妹 · 高中生",
      look: "黑色齐肩发，眼神冷淡，常背旧帆布书包",
      stats: { 态度: "冷淡、戒备，不肯领情" },
      goals: [
        { id: "g4", text: "弄清哥哥那几年去了哪", status: "受挫", conflict: "与星瑕相撞" },
      ],
      misbeliefs: ["哥哥那几年不想回家，也不想管她"],
      beatCount: 5,
    },
    {
      id: "p_hui",
      name: "彗",
      short: "彗",
      colorVar: "--cp-tint-0",
      role: "挚友 · 魔偶制作者",
      look: "常戴细框眼镜，手指沾着松香与金属屑",
      stats: { 关系: "挚友，嘴上看热闹、真有事第一个到" },
      goals: [
        { id: "g5", text: "帮星瑕当好姐姐", status: "进行中", conflict: null },
      ],
      misbeliefs: [],
      beatCount: 1,
    },
  ];

  const SECRETS = [
    { id: "k1", name: "哥哥就是星瑕", level: "保密", reader: "knows", xia: "knows", jin: "unaware", hui: "knows" },
    { id: "k2", name: "星瑕做过魔法少女", level: "保密", reader: "knows", xia: "knows", jin: "forgot", hui: "knows" },
    { id: "k3", name: "那几年哥哥是被软禁", level: "保密", reader: "suspects", xia: "knows", jin: "misbelieves", hui: "knows", jinNote: "误以为哥哥不想回家" },
    { id: "k5", name: "软禁处留着的是魔偶", level: "保密", reader: "unaware", xia: "knows", jin: "unaware", hui: "knows" },
    { id: "k4", name: "父母没有死", level: "绝密", reader: "unaware", xia: "unaware", jin: "unaware", hui: "unaware" },
  ];

  const FORESHADOWS = [
    { id: "f2", name: "那张卡", status: "待回收", importance: "主线", steps: [{ ch: "第2章埋", done: true }, { ch: "第2章提", done: true }, { ch: "第3章收", done: false }] },
    { id: "f4", name: "彗做的魔偶", status: "计划埋下", importance: "主线", steps: [{ ch: "第3章埋", done: false }, { ch: "提", done: false }, { ch: "第5章收", done: false }] },
    { id: "f6", name: "淡金色的头发", status: "已埋下", importance: "支线", steps: [{ ch: "第2章埋", done: true }, { ch: "提", done: false }, { ch: "收", done: false }] },
    { id: "f1", name: "星瑾不吃煎蛋", status: "久未提起", importance: "次要", gap: "已隔 2 章", steps: [{ ch: "第1章埋", done: true }, { ch: "提", done: false }, { ch: "收", done: false }] },
  ];

  const DECISIONS = [
    { id: "d1", text: "什么时候让星瑾知道那几年的事", badge: "第3章到期", urgent: true },
    { id: "d2", text: "父母以什么身份回来", badge: "待定", urgent: false },
  ];

  /* ── 第 3 章三版真实不同正文（均 > 620 字，风格、切入、节奏与细节真有差别） ── */
  const CH3_VERSIONS = [
    {
      id: "ch3_v1",
      label: "第 1 版",
      source: "按节拍直出",
      createdAt: "刚刚",
      cut: false,
      wordCount: 753,
      summary: "清晨餐桌冷场切入，克制白描；星瑾推回银行卡，留出魔偶异常与周姨旧信两条钩子。",
      paragraphs: [
        "天刚蒙蒙亮，厨房里的抽油烟机还没开。那只草莓蛋糕在餐桌正中放了一整夜，奶油从纸托边缘塌下去一小块，沾在塑料叉子的柄上。星瑕拿湿抹布把桌面擦干净，蛋糕连盒子一起放进冰箱下层，那张还没拆封套的银行卡仍压在杯垫底下。",
        "六点四十，星瑾推开卧室门出来。她已经换好校服，帆布书包斜挎在肩上，走到桌边停了一步，把那张卡从杯垫底下抽出来，轻轻推过半张桌面，停在星瑕手肘前。",
        "“卡拿回去。”她垂着眼看水杯，“我不需要你拿钱补账。”",
        "星瑕没立刻去接，指尖在桌沿停了一瞬：“卡里不是补账，只是零花钱。”",
        "“都一样。”星瑾转回卧室拿落在椅背上的校服外套。弯腰时，书桌最底下那层抽屉没关严，一道暗银色的金属边从旧练习册缝里露出来。她皱了皱眉，伸手把那只巴掌大的木偶模样的魔偶拎了出来——关节处缠着极细的魔力丝，胸口还嵌着半枚暗下去的星纹晶片。",
        "“这东西什么时候放进我抽屉里的？”她捏着魔偶走回客厅，声音里头一次带了点发紧的冷意，“你房里搬过来的？”",
        "星瑕胸口微微一沉。那是当年彗替她留在软禁处的代身魔偶，前几天搬家时不知怎么混进了杂物箱。她维持着哥哥的声线，尽量不让指节发僵：“旧手作，以前托朋友修的，收拾屋子时大概放错屋了。”",
        "星瑾盯着她看了两秒，又低头打量魔偶关节上那道陌生的星纹，没再追问，把魔偶放回茶几上，拎起书包出了门。",
        "门锁咔哒合上，楼道里脚步声远去。星瑕靠着门背站了片刻，回房反锁上门，松开了认知滤镜。镜面水纹般晃散，淡金色的长发披散在肩头，她揉了揉发胀的太阳穴——刚才那一瞬间魔力又掉了一截，账面上的魔力只剩两千九百四十。",
        "玄关门缝底下忽然滑进一只没有邮票的牛皮纸信封。星瑕披上外套开门，走廊里空无一人，只有楼梯拐角传来隔壁周姨提着菜篮下楼的脚步声。她在门口站了一会儿，回头把信封拆开，里面只夹着一张印着旧城西巷修表铺地址的泛黄收据。",
      ],
    },
    {
      id: "ch3_v2",
      label: "第 2 版",
      source: "照第 1 版改：对话再硬一点，把魔偶的压迫感往前拉",
      createdAt: "2 分钟前",
      cut: false,
      wordCount: 652,
      summary: "直接从星瑾把卡推回桌面开场，加快对峙节奏；对话更冲，星瑾对哥哥那几年的怀疑当面挑明。",
      paragraphs: [
        "那张银行卡滑过餐桌漆面，磕在玻璃水杯底座上，发出清脆的一声响。星瑕抬起头，星瑾已经背好书包站在桌对过，袖口扣得严严实实。",
        "“密码我都懒得问。”星瑾把目光从冰箱门上收回——昨天那只草莓蛋糕连同盒子都不见了，“你要是觉得两万联邦币就能抵消六年音讯全无，那你未免太小看我了。”",
        "“我没有想拿钱抵什么。”星瑕把手里的吐司放回盘中，声音压得很稳，“你上高二，资料费和晚自习后的车钱总要备着。”",
        "“我这六年怎么过来的，你连问都没问过一句。”星瑾冷笑了一声，转身回房间拿钥匙，却在拉抽屉时动作骤然顿住。几秒后，她拎着一只巴掌大的魔偶走出来，直接放在了银行卡旁边。",
        "魔偶通体是旧象牙色，关节处用细银丝绞合，胸口嵌着半枚暗淡的星纹晶片。星瑾指着那道裂纹：“别告诉我这是路边买的模型。昨晚它在我衣柜底下的纸箱里，差点把我手划破。哥哥，你失踪那几年，到底在跟什么人打交道？”",
        "客厅安静得能听见墙上挂钟的走针声。星瑕认出那是彗当年用来顶替自己留在软禁处的代身魔偶，后背渗出一层冷汗，嘴上却只能绕开：“一个旧朋友落在我这儿的道具。我这就收走，以后不会乱放进你屋里。”",
        "星瑾没接话，眼神却明显变了——不再是单纯的赌气，而是真正起了疑心。她看了眼桌上的卡与魔偶，什么也没拿，推门走了。",
        "直到防盗门落锁，星瑕才敢撑着桌沿缓过一口气。她快步回房关门，撤去认知滤镜，镜子里淡金色的长发滑落下来，魔力槽无声跌到了两千九百四十。她正要把魔偶装回铁盒，门外却传来两声轻敲，隔壁周姨隔着门缝塞进一张旧城西巷修表铺的泛黄单据，说刚才看见有个穿灰风衣的人留在信箱口。",
      ],
    },
    {
      id: "ch3_v3",
      label: "第 3 版",
      source: "另写一版：从雨声与旧物切入，节奏放慢、多留白",
      createdAt: "5 分钟前",
      cut: false,
      wordCount: 627,
      summary: "清晨细雨氛围开篇，侧重两人不肯先低头的沉默细节，魔偶由星瑾无意踢到纸箱带出，尾声留白更重。",
      paragraphs: [
        "夜里落了一场细雨，清晨窗玻璃上挂着斜斜的水痕。星瑕起得比平时早，把桌上放了一夜、奶油已经塌掉一角的草莓蛋糕收进冰箱，又在煤气灶上温了两杯牛奶。那张压在杯垫下的银行卡她没动，只是往桌角挪了半寸。",
        "星瑾出来时，客厅里飘着一点牛奶煮热的气味。她没有坐下，只绕过椅背，伸手把那张银行卡拾起来，顺手放回了星瑕面前的托盘边。",
        "“卡留着你自己用吧。”她的语气比昨晚淡了些，反倒更像隔着一堵玻璃墙，“我平时的开销够。”",
        "星瑕张了张嘴，话到嘴边又咽了回去，只低声说了句：“外面下雨，伞在玄关。”",
        "星瑾应也没应，回房找雨伞时，脚尖在衣柜最里侧碰倒了一只没封口的旧纸箱。滚出来的不是杂物，而是一只巴掌大小的魔偶——漆面已经磨旧，关节处绕着细细的银线，胸口那半枚星纹晶片在晨光里泛出一丝极淡的蓝。",
        "她捡起来捏在掌心看了足足十秒，才拿着它走到客厅门口：“这是什么？”",
        "星瑕端着牛奶杯的手稳了半拍才放下。那是彗当年替她留在软禁处掩人耳目的代身魔偶，绝不该出现在这间屋子里。她勉强扯出一句“以前帮朋友保管的旧摆件”，接过来收进了外套口袋。",
        "星瑾垂眸盯着她的口袋，忽然轻声问：“你那几年……真的只是在外面忙吗？”不等回答，她拿过玄关的折叠伞推门走进雨里。",
        "屋里重新安静下来。星瑕反锁房门松开滤镜，镜中淡金色的长发散落肩头，疲惫感一下子涌上来，魔力又消耗到只剩两千九百四十。她在信箱里顺手取晨报时，指尖摸到一张陌生的旧城西巷修表铺收据——楼下周姨正撑伞经过，抬头冲她喊了一句，说清早有人把这纸塞进了门缝。",
      ],
    },
  ];

  /* ── 第 4 章：作者手写的正文，没有节拍（供“从手写正文补出节拍”和手动记账使用） ── */
  const CH4_HANDWRITTEN = [
    "周三下午三点，一中教学楼三楼走廊挤满了撑着伞赶来的家长。星瑕穿着那件借来的浅灰衬衫，把认知滤镜调到最稳的一档，沿着墙根排进高二三班门口的队伍。",
    "签完到刚进教室，星瑾就从后排抬头瞥了她一眼，很快又把视线移回桌角的草稿纸。班主任讲完期中分段线，把月考成绩单发了下来——星瑾的物理比上回提了十二分，名字排在年级前三十。",
    "散会后家长三三两两往楼梯口走。星瑕刚收好成绩单，身后忽然有人低声叫了一句：“代号白昼？”",
    "她脊背一紧，没立刻回头，只借着整理袖口的动作偏过半张脸。走廊窗边站着个穿深蓝风衣的年轻男人，左眉骨有一道浅疤——是当年对策委员会档案科的林澄。",
    "“果然是你。”林澄走近两步，声音压得只有两人听得见，“虽然换了副男生的皮囊，可你拿纸时小指习惯翘起来，六年了都没改。上面昨天重新调了旧址软禁室的封存记录，有人怀疑里面留着的不是你本人。”",
    "星瑕指节扣紧了成绩单的边角：“我已经隐退了，档案早结了。”",
    "“结没结，不是我说了算。”林澄递过来一张折成方块的便签，目光越过她肩头往教室后门看了一眼，“那位是你妹妹吧？巡检组下周会来这片区复核魔力残留，最好把屋里不该留的东西清干净。别怪我没提醒你，旧账他们真要翻，谁也挡不住。”",
    "林澄说完转身下了楼梯。星瑕站在走廊风口里，把便签攥进掌心，转头看见星瑾正背着书包站在后门边，眉头微微拧着，显然看见了刚才那个陌生男人凑近说话的一幕。",
  ];

  /* ── 完整章节数据 ── */
  const CHAPTERS = [
    {
      id: "1",
      num: "01",
      vol: "第一卷 · 伪装日常",
      title: "好哥哥真难当",
      wordCount: 501,
      draft: "早上星瑕煎焦了蛋，星瑾不吃出门上学。星瑕回房关掉认知滤镜变回银白长发原身，看《如何做个好哥哥》，收到银行余额 41,800 提醒，向彗请教怎么当好姐姐并划掉第五条。",
      prose: [
        "锅里的蛋煎得有点焦。星瑕把边上那圈黑的切掉，装进星瑾的盘子，又倒了一杯热牛奶放在旁边。",
        "“吃完再走，今天降温。”",
        "星瑾坐下来，看了一眼盘子，没动筷子。“我说过不吃煎蛋。”",
        "“上周你还说想吃。”",
        "“上周是上周。”她把牛奶喝了一半，拎起书包往门口走，“晚上不用等我。”",
        "门关得不重，屋里却一下子静了。星瑕站在桌边，看着那只没动过的煎蛋。",
        "哥哥真难当啊。",
        "等楼道里的脚步声走远，星瑕回到自己房间，反锁上门，松开了维持一早上的认知滤镜。镜子里那个瘦高的少年像水面一样晃了晃，散开了。银白的长发垂到腰际，肩膀窄了一圈，睡衣的袖子长出一截。",
        "维持哥哥的样子不难，难在一刻也不能松。一早上下来，魔力又少了一点。",
        "书桌上放着一本《如何做个好哥哥》，书脊还是新的。星瑕把它抱到阳台，在藤椅上坐下。风把几缕银白的头发吹到书页上，她拨开，翻到折了角的那一页：",
        "“第三条：不要和青春期的妹妹讲道理。”",
        "……已经讲过了。",
        "手机震了一下，是银行的月度提醒：账户余额 41,800 联邦币。做魔法少女那几年赚的钱，大半砸进了研究，剩下这些，过日子够用。",
        "她想了想，点开和彗的对话框。",
        "“问你个事。怎么做一个好姐姐？”",
        "彗回得很快：“？你不是哥哥吗”",
        "“你就按姐姐说。”",
        "过了一会儿，屏幕上跳出一串：",
        "1. 适度示弱  2. 用钱说话，用行动办事  3. 给面子，但别惯  4. 说心里话  5. 被抱着哭，钻被窝说悄悄话",
        "星瑕盯着第五条看了很久，把它划掉了。这条哥哥做不了。剩下四条，看着都不难。",
      ],
      beats: [
        { id: "b1_1", text: "早餐，星瑾还在生气，不吃煎蛋，出门上学", written: true, highlight: false, people: ["p_xia", "p_jin"], chips: [{ kind: "fs", text: "埋·星瑾不吃煎蛋" }], quote: "我说过不吃煎蛋", notes: [] },
        { id: "b1_2", text: "回房松开认知滤镜，变回银白长发原身", written: true, highlight: true, people: ["p_xia"], chips: [{ kind: "secret", text: "揭示·哥哥就是星瑕" }, { kind: "stat", text: "魔力 3200 ↘ 3110" }], quote: "镜子里那个瘦高的少年像水面一样晃了晃，散开了", notes: [] },
        { id: "b1_3", text: "在阳台读《如何做个好哥哥》，收到银行余额 41,800 提醒", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "secret", text: "揭示·星瑕做过魔法少女" }], quote: "做魔法少女那几年赚的钱", notes: [] },
        { id: "b1_4", text: "问彗怎么做一个好姐姐，得到五条建议，划掉第五条", written: true, highlight: false, people: ["p_xia", "p_hui"], chips: [{ kind: "fs", text: "埋·彗的五条建议" }], quote: "星瑕盯着第五条看了很久，把它划掉了", notes: [] },
      ],
      chapterNotes: [],
      versions: [],
      bookkeeping: null,
      checks: [],
    },
    {
      id: "2",
      num: "02",
      vol: "第一卷 · 伪装日常",
      title: "用钱说话",
      wordCount: 335,
      draft: "星瑕照彗的第二条去办卡存两万，又到街角蛋糕店订了星瑾小时候喜欢的草莓蛋糕。晚上星瑾回家不肯碰卡，冷冷说起那几年一个电话都没有，甩门回房。星瑕收到余额 19,800 提醒，意识到第二条也搞砸了。",
      prose: [
        "星瑕决定从第二条开始。用钱说话，这条最简单。",
        "下午她出了一趟门。先去银行办了一张卡，存进两万联邦币，又绕到街角那家蛋糕店。那是星瑾小时候最喜欢的店，橱窗换过了，招牌还是原来那块。她订了一个草莓蛋糕，店员问要不要写字，她想了半天，写了“给星瑾”。",
        "回家前，她在楼道的镜子里把淡金色的长发拢进帽子，重新罩上滤镜。哥哥的样子回来了。",
        "晚上七点，星瑾进门，看见桌上的蛋糕，和压在蛋糕旁边的那张卡。",
        "“这是什么？”",
        "“零花钱。”星瑕说，“以后想买什么就买，不够再跟我说。”",
        "星瑾没去碰那张卡。她看着蛋糕上的字，看了很久。",
        "“你以为钱能买到什么？”",
        "“我不是——”",
        "“你走的那几年，一个电话都没有。”她的声音很平，“现在回来了，给我两万块，就当什么都没发生过？”",
        "她回了房间，门又关上了。蛋糕在桌上放到半夜，奶油塌了一角。",
        "星瑕坐在餐桌边，手机亮了一下，是消费提醒：余额 19,800。",
        "她这才想起来，蛋糕店的价目表，她根本没看。",
        "第二条，好像也不太对。",
      ],
      proseNotes: [
        { match: "淡金色的长发拢进帽子", label: "埋下：淡金色的头发", kind: "foreshadow" },
        { match: "压在蛋糕旁边的那张卡", label: "埋下，第 3 章回收", kind: "foreshadow" },
        { match: "星瑾没去碰那张卡", label: "提到，第 3 章回收", kind: "foreshadow" },
        { match: "你走的那几年，一个电话都没有", label: "星瑾以为哥哥那几年不想回家，也不想管她", kind: "knowing" },
        { match: "第二条，好像也不太对", label: "回收第 1 章埋下的五条建议", kind: "foreshadow" },
      ],
      beats: [
        { id: "b2_1", text: "办了一张卡，存进两万给星瑾当零花钱", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "stat", text: "存款 4.18万 ↘ 2.18万" }, { kind: "link", text: "← 第1章" }], quote: "先去银行办了一张卡，存进两万联邦币", notes: [] },
        { id: "b2_2", text: "订了星瑾小时候最喜欢的那家店的草莓蛋糕，写了“给星瑾”", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "stat", text: "存款 2.18万 ↘ 1.98万" }], quote: "她订了一个草莓蛋糕", notes: [] },
        { id: "b2_3", text: "回家前变回哥哥的样子", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "stat", text: "原身 → 哥哥" }], quote: "重新罩上滤镜。哥哥的样子回来了", notes: [] },
        { id: "b2_4", text: "星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间", written: true, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "stat", text: "态度变了" }, { kind: "link", text: "→ 第3章" }], quote: "你走的那几年，一个电话都没有", notes: [] },
        { id: "b2_5", text: "星瑾以为哥哥那几年是不想回家，目标受挫", written: true, highlight: false, people: ["p_jin", "p_xia"], chips: [{ kind: "secret", text: "知情·误信" }, { kind: "stat", text: "目标·受挫" }], quote: "她回了房间，门又关上了", notes: [] },
      ],
      chapterNotes: [],
      versions: [],
      bookkeeping: null,
      checks: [],
    },
    {
      id: "3",
      num: "03",
      vol: "第一卷 · 伪装日常",
      title: "夜雨与旧卡",
      wordCount: 753,
      targetWords: 2200,
      draft: "第二天一早，昨夜那只没动过的草莓蛋糕还塌在桌上。星瑾换好校服出来，把两万块的银行卡原样推回星瑕面前，不肯领情。回房拿东西时，星瑾在抽屉/杂物箱里翻出了彗当年留在软禁处的代身魔偶，起疑追问哥哥那几年去了哪；星瑕只能搪塞过去。星瑾出门后，星瑕回房撤掉认知滤镜喘口气，魔力再跌。门缝下塞进一张旧城西巷修表铺的泛黄收据，隔壁周姨似乎见过送纸的人。最后顺带点出父母下落的一丝线索。",
      prose: CH3_VERSIONS[0].paragraphs.slice(),
      proseNotes: [
        { match: "把那张卡从杯垫底下抽出来，轻轻推过半张桌面", label: "回收：那张卡", kind: "foreshadow" },
        { match: "把那只巴掌大的木偶模样的魔偶拎了出来", label: "埋下：彗做的魔偶", kind: "foreshadow" },
        { match: "淡金色的长发披散在肩头", label: "设定核对：与银白长发冲突", kind: "knowing" },
      ],
      beats: [
        {
          id: "b3_1",
          text: "次日清晨星瑕收拾塌掉的草莓蛋糕，银行卡仍留在桌上",
          written: true,
          highlight: false,
          people: ["p_xia"],
          chips: [{ kind: "link", text: "← 第2章" }],
          quote: "那只草莓蛋糕在餐桌正中放了一整夜，奶油从纸托边缘塌下去一小块",
          notes: [{ id: "n3_1", text: "开头克制一点，不要写星瑕心理独白，只写收拾桌面的动作。" }],
        },
        {
          id: "b3_2",
          text: "星瑾出门上学前把银行卡推回给星瑕，拒绝拿钱补账",
          written: true,
          highlight: true,
          people: ["p_jin", "p_xia"],
          chips: [{ kind: "fs", text: "收·那张卡" }],
          quote: "把那张卡从杯垫底下抽出来，轻轻推过半张桌面，停在星瑕手肘前",
          notes: [],
        },
        {
          id: "b3_3",
          text: "星瑾在自己房间翻出彗做的代身魔偶，起疑追问来历",
          written: true,
          highlight: true,
          people: ["p_jin", "p_xia"],
          chips: [{ kind: "fs", text: "埋·彗做的魔偶" }, { kind: "secret", text: "知情·怀疑" }],
          quote: "伸手把那只巴掌大的木偶模样的魔偶拎了出来",
          notes: [{ id: "n3_2", text: "魔偶胸口的星纹晶片要写出来，星瑾不能立刻认出是魔法，只觉得怪。" }],
        },
        {
          id: "b3_4",
          text: "星瑕用“朋友修的旧手作”勉强搪塞，星瑾带着怀疑出门",
          written: true,
          highlight: false,
          people: ["p_xia", "p_jin"],
          chips: [{ kind: "secret", text: "守住·软禁处留着的是魔偶" }],
          quote: "旧手作，以前托朋友修的，收拾屋子时大概放错屋了",
          notes: [],
        },
        {
          id: "b3_5",
          text: "星瑕回房撤掉认知滤镜喘息，收到门缝下塞进的旧城西巷修表铺收据",
          written: true,
          highlight: false,
          people: ["p_xia"],
          chips: [{ kind: "stat", text: "魔力 3110 ↘ 2940" }],
          quote: "里面只夹着一张印着旧城西巷修表铺地址的泛黄收据",
          notes: [],
        },
        {
          id: "b3_6",
          text: "星瑕认出收据背面的家徽暗记，确认父母当年并没有死",
          written: false,
          highlight: false,
          people: ["p_xia"],
          chips: [{ kind: "secret", text: "揭示·父母没有死（绝密）" }],
          quote: null,
          notes: [],
        },
      ],
      chapterNotes: [
        { id: "cn3_1", text: "全章保持清晨冷清感，星瑾的对话简短克制，不要吵成家庭伦理剧。" },
      ],
      versions: CH3_VERSIONS,
      activeVersionId: "ch3_v1",
      /* 记账单：按主人 2027-01-01 最新定案——节拍已写自动标上，设定变化/知情/伏笔/新人物新地点一律先列单子，作者点头才写进去 */
      bookkeeping: {
        chapterId: "3",
        status: "pending_approval", // auto_done_pending_ledger | approved | undone
        autoMatchedBeats: [
          { beatId: "b3_1", title: "次日清晨收拾草莓蛋糕与银行卡", matched: true, quote: "那只草莓蛋糕在餐桌正中放了一整夜，奶油从纸托边缘塌下去一小块" },
          { beatId: "b3_2", title: "星瑾把银行卡推回，拒绝拿钱补账", matched: true, quote: "把那张卡从杯垫底下抽出来，轻轻推过半张桌面，停在星瑕手肘前" },
          { beatId: "b3_3", title: "星瑾翻出代身魔偶，追问来历", matched: true, quote: "伸手把那只巴掌大的木偶模样的魔偶拎了出来" },
          { beatId: "b3_4", title: "星瑕搪塞过去，星瑾带着怀疑出门", matched: true, quote: "旧手作，以前托朋友修的，收拾屋子时大概放错屋了" },
          { beatId: "b3_5", title: "撤掉滤镜喘息，收到修表铺泛黄收据", matched: true, quote: "里面只夹着一张印着旧城西巷修表铺地址的泛黄收据" },
          { beatId: "b3_6", title: "认出家徽暗记，确认父母没有死", matched: false, quote: null, note: "正文尚未写到这一条，仍保留为未写" },
        ],
        pendingEntries: [
          {
            id: "bk_3_conflict",
            category: "setting",
            conflict: true,
            title: "星瑕 · 外貌发色与已有设定对不上",
            detail: "已有设定为「银白长发及腰」，正文写成了「淡金色的长发」",
            quote: "镜面水纹般晃散，淡金色的长发披散在肩头",
            checked: false,
            conflictChoices: ["保留旧设定（银白长发）", "按正文改成淡金色"],
          },
          {
            id: "bk_3_mana",
            category: "setting",
            conflict: false,
            title: "星瑕 · 魔力 3,110 → 2,940",
            detail: "强撑滤镜应对魔偶盘问后魔力消耗 170",
            quote: "账面上的魔力只剩两千九百四十",
            checked: true,
          },
          {
            id: "bk_3_know",
            category: "knowledge",
            conflict: false,
            title: "星瑾 · 对「那几年哥哥是被软禁」态度变化",
            detail: "见到带星纹的魔偶后，从单纯「误信」转为「起疑」",
            quote: "星瑾盯着她看了两秒，又低头打量魔偶关节上那道陌生的星纹",
            checked: true,
          },
          {
            id: "bk_3_fs1",
            category: "foreshadow",
            conflict: false,
            title: "伏笔「那张卡」· 回收",
            detail: "星瑾将第 2 章留下的银行卡原样推回",
            quote: "把那张卡从杯垫底下抽出来，轻轻推过半张桌面，停在星瑕手肘前",
            checked: true,
          },
          {
            id: "bk_3_fs2",
            category: "foreshadow",
            conflict: false,
            title: "伏笔「彗做的魔偶」· 埋下",
            detail: "代身魔偶意外混入星瑾卧室抽屉被她翻出",
            quote: "关节处缠着极细的魔力丝，胸口还嵌着半枚暗下去的星纹晶片",
            checked: true,
          },
          {
            id: "bk_3_new_person",
            category: "new_entity",
            conflict: false,
            title: "新人物 · 周姨",
            detail: "隔壁邻居，清早提着菜篮下楼（可选建为人物条目或仅作路人留字）",
            quote: "只有楼梯拐角传来隔壁周姨提着菜篮下楼的脚步声",
            checked: true,
          },
          {
            id: "bk_3_new_place",
            category: "new_entity",
            conflict: false,
            title: "新地点 · 旧城西巷修表铺",
            detail: "出现在匿名牛皮纸信封内的泛黄收据地址",
            quote: "里面只夹着一张印着旧城西巷修表铺地址的泛黄收据",
            checked: true,
          },
        ],
      },
      checks: [
        {
          id: "chk_3_1",
          group: "设定冲突",
          severity: "pending",
          summary: "星瑕原身发色在设定与第 1 章均为「银白长发」，此处写成「淡金色的长发」",
          quote: "镜面水纹般晃散，淡金色的长发披散在肩头",
          suggestion: "把“淡金色的长发”改回“银白的长发”，与第 1 章保持一致",
        },
        {
          id: "chk_3_2",
          group: "违反写作指示",
          severity: "pending",
          summary: "第 6 条节拍「父母没有死」为绝密且本章尚未写到，当前结尾停在修表铺收据处",
          quote: "里面只夹着一张印着旧城西巷修表铺地址的泛黄收据",
          suggestion: "如本意留到第 4 章再揭，可将第 6 条节拍移去下一章或标为有意为之",
        },
      ],
    },
    {
      id: "4",
      num: "04",
      vol: "第二卷 · 穹顶之下",
      title: "家长会与旧账",
      wordCount: 575,
      handwritten: true,
      draft: "",
      prose: CH4_HANDWRITTEN.slice(),
      proseNotes: [],
      beats: [], // 刻意没有节拍：用于设计“从手写的正文补出节拍”与手写章记账
      chapterNotes: [],
      versions: [],
      /* 点“从正文补节拍 / 记账”后，假模型可返回这份与正文逐句严丝合缝的补拍+记账结果 */
      bookkeeping: {
        chapterId: "4",
        status: "not_run",
        extractedBeats: [
          { id: "eb4_1", text: "星瑕扮作哥哥参加高二三班家长会，星瑾物理提了十二分进年级前三十", quote: "星瑕穿着那件借来的浅灰衬衫，把认知滤镜调到最稳的一档，沿着墙根排进高二三班门口的队伍", people: ["p_xia", "p_jin"] },
          { id: "eb4_2", text: "散会后走廊撞见档案科旧部下林澄，凭小指习惯被认出“代号白昼”", quote: "走廊窗边站着个穿深蓝风衣的年轻男人，左眉骨有一道浅疤——是当年对策委员会档案科的林澄", people: ["p_xia"] },
          { id: "eb4_3", text: "林澄警告上面重调软禁室封存记录，巡检组下周将复核片区魔力残留", quote: "上面昨天重新调了旧址软禁室的封存记录，有人怀疑里面留着的不是你本人", people: ["p_xia"] },
          { id: "eb4_4", text: "星瑾站在后门边撞见陌生男人与哥哥密谈，心生疑虑", quote: "转头看见星瑾正背着书包站在后门边，眉头微微拧着，显然看见了刚才那个陌生男人凑近说话的一幕", people: ["p_jin", "p_xia"] },
        ],
        pendingEntries: [
          {
            id: "bk_4_person",
            category: "new_entity",
            conflict: false,
            title: "新人物 · 林澄",
            detail: "对策委员会档案科旧部下，左眉骨有浅疤，知晓星瑕代号“白昼”",
            quote: "走廊窗边站着个穿深蓝风衣的年轻男人，左眉骨有一道浅疤——是当年对策委员会档案科的林澄",
            checked: true,
          },
          {
            id: "bk_4_place",
            category: "new_entity",
            conflict: false,
            title: "新地点 · 一中教学楼三楼走廊",
            detail: "星瑾所在学校高二三班外走廊，家长会后星瑕与林澄碰面处",
            quote: "周三下午三点，一中教学楼三楼走廊挤满了撑着伞赶来的家长",
            checked: true,
          },
          {
            id: "bk_4_know",
            category: "knowledge",
            conflict: false,
            title: "林澄 · 得知「哥哥就是星瑕」",
            detail: "从拿纸翘小指的习惯认出扮作哥哥的星瑕",
            quote: "虽然换了副男生的皮囊，可你拿纸时小指习惯翘起来，六年了都没改",
            checked: true,
          },
          {
            id: "bk_4_fs",
            category: "foreshadow",
            conflict: false,
            title: "伏笔「彗做的魔偶」· 呼应",
            detail: "上面重调软禁室封存记录，怀疑留在里面的是替身",
            quote: "上面昨天重新调了旧址软禁室的封存记录，有人怀疑里面留着的不是你本人",
            checked: true,
          },
          {
            id: "bk_4_conflict",
            category: "setting",
            conflict: true,
            title: "星瑕 · 隐退年限细节核对",
            detail: "正文林澄说「六年了都没改」，需核对星瑕 6 岁觉醒至星瑾高二的跨度是否一致",
            quote: "虽然换了副男生的皮囊，可你拿纸时小指习惯翘起来，六年了都没改",
            checked: false,
            conflictChoices: ["保留「六年」并对齐时间线", "先记为待核对，稍后改正文"],
          },
        ],
      },
      checks: [
        {
          id: "chk_4_1",
          group: "可能穿帮",
          severity: "pending",
          summary: "林澄在公共走廊直接喊出「代号白昼」，需留意周围刚散会的家长是否可能听见",
          quote: "身后忽然有人低声叫了一句：“代号白昼？”",
          suggestion: "补一句走廊人已散尽或雨声盖过说话声，免得路人听见代号",
        },
      ],
    },
    {
      id: "5",
      num: "05",
      vol: "第二卷 · 穹顶之下",
      title: "暗流初动",
      wordCount: 0,
      draft: "",
      prose: [],
      proseNotes: [],
      beats: [
        { id: "b5_1", text: "魔法少女部巡检组突然下令重查旧址魔偶", written: false, highlight: true, people: ["p_xia", "p_hui"], chips: [{ kind: "link", text: "← 第3章" }], quote: null, notes: [] },
      ],
      chapterNotes: [],
      versions: [],
      bookkeeping: null,
      checks: [],
    },
  ];

  /* ── 没头绪时给几个方向（供“题目三”设计者直接调用） ── */
  const DIRECTIONS_BY_CHAPTER = {
    "5": [
      {
        id: "dir_1",
        title: "先手清理魔偶，顺带向星瑾坦白半句",
        summary: "趁巡检组下周进片区前，星瑕约彗深夜销毁魔偶残留，却被晚归的星瑾堵在楼道里；这一次她决定不再编谎，只承认当年身不由己。",
        hooks: ["推进「彗做的魔偶」", "回应到期决策 d1"],
      },
      {
        id: "dir_2",
        title: "循着修表铺收据先查父母线索",
        summary: "星瑕按第 3 章门缝塞进的收据摸到旧城西巷修表铺，从老掌柜口中套出灾变前夜有人寄放过一枚同款星纹晶片，却意外撞上巡检组便衣。",
        hooks: ["接续「旧城西巷修表铺」", "逼近绝密「父母没有死」"],
      },
      {
        id: "dir_3",
        title: "日常缓口气：帮星瑾补物理错题的雨夜",
        summary: "先压下外部危机，写一场平静的雨夜书桌戏；星瑾嘴硬不收银行卡，却默许哥哥替她抄整理好的物理题型，兄妹关系出现第一道松动。",
        hooks: ["回收「星瑾不吃煎蛋」日常感", "缓和节奏"],
      },
    ],
  };

  /* ── 假模型（供下游所有设计稿直接调用，支持逐字出稿 / 停下 / 再来一版 / 失败 / 没接模型） ── */
  function createMockModel() {
    let modelStatus = "ready"; // "ready" | "unconfigured" | "quota" | "network" | "rate-limit"
    let charDelayMs = 16;
    let versionCursor = 0;

    function getStatus() {
      return modelStatus;
    }

    function setStatus(next) {
      modelStatus = next;
    }

    function setSpeed(ms) {
      charDelayMs = Math.max(2, Number(ms) || 16);
    }

    /**
     * 逐字出稿：返回一个带 `stop()` 与 `rush()` 的控制器。
     * @param {object} opts - { chapterId, versionIndex?, instruction?, untilBeatIndex?, onChunk, onDone, onError, onStop }
     */
    function streamProse(opts) {
      const o = opts || {};
      const ch = CHAPTERS.find((c) => c.id === String(o.chapterId || "3")) || CHAPTERS[2];
      const pool = ch.versions && ch.versions.length ? ch.versions : CH3_VERSIONS;

      if (modelStatus !== "ready") {
        const map = {
          unconfigured: { code: "no-model", message: "还没有配置可用的写手模型，去设置里接好模型就能开写。", settings: "roles" },
          quota: { code: "quota", message: "当前模型额度已用完，请更换模型或检查余额。", settings: "providers" },
          network: { code: "network", message: "暂时连不上模型服务，请检查网络后再试一次。", settings: null },
          "rate-limit": { code: "rate-limit", message: "模型那边此刻太忙，稍等几秒再试一次。", settings: null },
        };
        const err = map[modelStatus] || map.network;
        const timer = setTimeout(() => { if (o.onError) o.onError(err); }, 280);
        return { stop: () => clearTimeout(timer), rush: () => {} };
      }

      const idx = typeof o.versionIndex === "number" ? (o.versionIndex % pool.length) : (versionCursor++ % pool.length);
      const picked = pool[idx];
      let paras = picked.paragraphs.slice();

      // 支持“只写到某一条”模拟裁剪
      if (typeof o.untilBeatIndex === "number" && o.untilBeatIndex >= 0 && o.untilBeatIndex < 5) {
        const keep = Math.max(2, Math.min(paras.length, (o.untilBeatIndex + 1) * 2));
        paras = paras.slice(0, keep);
      }

      // 支持“写前交代 / 照这版说一句再改”生成可感知的变化标注
      let fullText = paras.join("\n\n");
      if (o.instruction && o.instruction.trim()) {
        const hint = o.instruction.trim();
        if (/短|精简|紧凑/.test(hint)) {
          fullText = paras.slice(0, Math.max(4, paras.length - 3)).join("\n\n");
        } else if (/对话|冲|硬/.test(hint)) {
          fullText = pool[1].paragraphs.join("\n\n");
        } else if (/慢|留白|雨/.test(hint)) {
          fullText = pool[2].paragraphs.join("\n\n");
        }
      }

      let pos = 0;
      let stopped = false;
      let timer = null;

      function tick() {
        if (stopped) return;
        const step = Math.min(fullText.length - pos, 3 + Math.floor(Math.random() * 4));
        pos += step;
        const current = fullText.slice(0, pos);
        if (o.onChunk) o.onChunk(current, pos / fullText.length);
        if (pos >= fullText.length) {
          stopped = true;
          if (o.onDone) {
            o.onDone({
              id: `gen_${Date.now()}_${idx}`,
              label: `第 ${idx + 1} 版`,
              source: o.instruction ? `照要求改：${o.instruction}` : picked.source,
              text: fullText,
              paragraphs: fullText.split(/\n\n+/),
              cut: false,
              wordCount: fullText.replace(/\s+/g, "").length,
            });
          }
          return;
        }
        timer = setTimeout(tick, charDelayMs);
      }

      timer = setTimeout(tick, 180);

      return {
        stop() {
          if (stopped) return;
          stopped = true;
          clearTimeout(timer);
          const partial = fullText.slice(0, pos);
          if (o.onStop) {
            o.onStop({
              id: `cut_${Date.now()}`,
              label: `半截稿`,
              source: "中途停下",
              text: partial,
              paragraphs: partial ? partial.split(/\n\n+/) : [],
              cut: true,
              wordCount: partial.replace(/\s+/g, "").length,
            });
          }
        },
        rush() {
          if (stopped) return;
          clearTimeout(timer);
          pos = fullText.length;
          stopped = true;
          if (o.onChunk) o.onChunk(fullText, 1);
          if (o.onDone) {
            o.onDone({
              id: `gen_${Date.now()}_${idx}`,
              label: `第 ${idx + 1} 版`,
              source: o.instruction ? `照要求改：${o.instruction}` : picked.source,
              text: fullText,
              paragraphs: fullText.split(/\n\n+/),
              cut: false,
              wordCount: fullText.replace(/\s+/g, "").length,
            });
          }
        },
      };
    }

    /** 模拟记账（自动对节拍 + 产出待点头记账单；手写章同时产出补出节拍） */
    function runBookkeeping(chapterId, cb) {
      if (modelStatus !== "ready") {
        setTimeout(() => cb && cb({ ok: false, code: modelStatus, message: modelStatus === "unconfigured" ? "还没接模型" : "模型请求失败" }), 260);
        return;
      }
      const ch = CHAPTERS.find((c) => c.id === String(chapterId));
      const data = ch && ch.bookkeeping ? JSON.parse(JSON.stringify(ch.bookkeeping)) : {
        chapterId: String(chapterId),
        status: "pending_approval",
        autoMatchedBeats: [],
        pendingEntries: [],
      };
      data.status = "pending_approval";
      setTimeout(() => cb && cb({ ok: true, data }), 650);
    }

    /** 模拟写完查毛病（章节体检） */
    function runCheck(chapterId, cb) {
      if (modelStatus !== "ready") {
        setTimeout(() => cb && cb({ ok: false, code: modelStatus, message: modelStatus === "unconfigured" ? "还没接模型，去设置里配好后再体检。" : "体检中断，请稍后重试。" }), 260);
        return;
      }
      const ch = CHAPTERS.find((c) => c.id === String(chapterId));
      const findings = ch && ch.checks ? JSON.parse(JSON.stringify(ch.checks)) : [];
      setTimeout(() => cb && cb({ ok: true, findings, calls: 8, cost: "$0.018" }), 850);
    }

    /** 模拟没头绪时给几个方向 */
    function suggestDirections(chapterId, hint, cb) {
      if (modelStatus !== "ready") {
        setTimeout(() => cb && cb({ ok: false, code: modelStatus, message: "还没接模型" }), 240);
        return;
      }
      const list = DIRECTIONS_BY_CHAPTER[String(chapterId)] || DIRECTIONS_BY_CHAPTER["5"];
      setTimeout(() => cb && cb({ ok: true, directions: JSON.parse(JSON.stringify(list)), hint: hint || "" }), 550);
    }

    return {
      getStatus,
      setStatus,
      setSpeed,
      streamProse,
      runBookkeeping,
      runCheck,
      suggestDirections,
    };
  }

  global.NBData = {
    book: BOOK,
    people: PEOPLE,
    secrets: SECRETS,
    foreshadows: FORESHADOWS,
    decisions: DECISIONS,
    chapters: CHAPTERS,
    directionsByChapter: DIRECTIONS_BY_CHAPTER,
    createMockModel,
  };

  /* ── 题目三（改了再写）专用真实《星瑕》拓展素材 ── */
  global.NBTopic3Data = {
    // 第 3 章未动笔前（6 条全未写），专门供“只写到某一条”演示与交互
    ch3UnwrittenBeats: [
      { id: "u3_1", text: "次日清晨星瑕收拾塌掉的草莓蛋糕，银行卡仍留在桌上", written: false, highlight: false, people: ["p_xia"], chips: [{ kind: "link", text: "← 第2章" }], quote: null, notes: [{ id: "un3_1", text: "开头克制一点，不要写星瑕心理独白，只写收拾桌面的动作。" }] },
      { id: "u3_2", text: "星瑾出门上学前把银行卡推回给星瑕，拒绝拿钱补账", written: false, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "fs", text: "收·那张卡" }], quote: null, notes: [] },
      { id: "u3_3", text: "星瑾在自己房间翻出彗做的代身魔偶，起疑追问来历", written: false, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "fs", text: "埋·彗做的魔偶" }, { kind: "secret", text: "知情·怀疑" }], quote: null, notes: [{ id: "un3_2", text: "魔偶胸口的星纹晶片要写出来，星瑾不能立刻认出是魔法。" }] },
      { id: "u3_4", text: "星瑕用“朋友修的旧手作”勉强搪塞，星瑾带着怀疑出门", written: false, highlight: false, people: ["p_xia", "p_jin"], chips: [{ kind: "secret", text: "守住·软禁处留着的是魔偶" }], quote: null, notes: [] },
      { id: "u3_5", text: "星瑕回房撤掉认知滤镜喘息，收到门缝下塞进的旧城西巷修表铺收据", written: false, highlight: false, people: ["p_xia"], chips: [{ kind: "stat", text: "魔力 3110 ↘ 2940" }], quote: null, notes: [] },
      { id: "u3_6", text: "星瑕认出收据背面的家徽暗记，确认父母当年并没有死", written: false, highlight: false, people: ["p_xia"], chips: [{ kind: "secret", text: "揭示·父母没有死（绝密）" }], quote: null, notes: [] },
    ],

    // 改写节拍后的多版本局部重写剧本（贴合《星瑕》白描克制文风）
    rewriteVariants: {
      // 针对第 3 章第 2 条（默认改成“星瑾盯着银行卡犹豫片刻，没推回去，只冷着脸塞进书包夹层”）
      b3_2: [
        {
          label: "第 1 版",
          note: "按新节拍改写",
          paragraphs: [
            "六点四十，星瑾推开卧室门出来。她已经换好校服，帆布书包斜挎在肩上，走到桌边停了一步，垂眼盯着杯垫底下露出一角的银行卡，沉默了好几秒。",
            "她伸手把卡抽出来，却没有推过桌面，只是指尖摩挲了一下冰凉的卡面，拉开书包最外侧的夹层塞了进去，拉链拉得又急又响。",
            "“卡我先收着。”她没抬头看星瑕，“不是领情，高二下学期的竞赛资料要自己垫钱，以后记账还你。”",
          ],
          newQuote: "她伸手把卡抽出来，却没有推过桌面，只是指尖摩挲了一下冰凉的卡面",
        },
        {
          label: "第 2 版",
          note: "换一版：更克制、少说一句",
          paragraphs: [
            "六点四十，星瑾换好校服走出卧室。帆布书包挂在肩头，她在餐桌前站定，视线落在杯垫下那张没拆封套的银行卡上。",
            "屋里安静得只听见冰箱压缩机的低鸣。片刻后，她把卡捏起来直接塞进了校服内袋，连看都没往星瑕这边看一眼。",
            "“等我以后赚钱还你。”丢下这一句，她转身回了卧室。",
          ],
          newQuote: "片刻后，她把卡捏起来直接塞进了校服内袋",
        },
      ],
      // 针对第 3 章第 3 条（魔偶改写）
      b3_3: [
        {
          label: "第 1 版",
          note: "按新节拍改写",
          paragraphs: [
            "“先这样。”星瑾转回卧室拿落在椅背上的校服外套。弯腰时，书桌底下的抽屉滑开半寸，她原本只是想顺手推回去，却在缝隙里摸到一只冰凉的木质小盒——盒盖松着，里面静静躺着一只巴掌大的旧魔偶，胸口那半枚星纹晶片正极轻地闪了一下暗蓝微光。",
            "星瑾没有立刻拿出去质问，而是盯着那缕微光看了两秒，把木盒原样合上推回抽屉最里侧，走回客厅时神色已经冷得像结了一层霜：“你昨晚进过我房间？”",
          ],
          newQuote: "里面静静躺着一只巴掌大的旧魔偶，胸口那半枚星纹晶片正极轻地闪了一下暗蓝微光",
        },
        {
          label: "第 2 版",
          note: "换一版：直接拍在茶几上",
          paragraphs: [
            "星瑾回屋拎书包时，脚尖碰响了床底那只没封口的杂物箱。一只巴掌大的旧魔偶滚了出来，关节缠着细银丝，胸口裂开的星纹晶片在晨光里泛着怪异的青光。",
            "她拾起魔偶走出卧室，重重搁在茶几正中，盯着星瑕的眼睛一字一顿地问：“别跟我说这是夜市买的摆件，这上面的纹路怎么跟当年灾变新闻里的东西一模一样？”",
          ],
          newQuote: "她拾起魔偶走出卧室，重重搁在茶几正中",
        },
      ],
      // 针对第 3 章第 5 条（修表铺收据改写）
      b3_5: [
        {
          label: "第 1 版",
          note: "按新节拍改写",
          paragraphs: [
            "门锁咔哒合上，楼道里的脚步声渐渐消失。星瑕靠着门背站了片刻，回房反锁上门，松开了认知滤镜。镜面水纹般晃散，银白的长发披散在肩头，她揉了揉发胀的太阳穴——刚才那一瞬间魔力又掉了一截，账面上只剩两千九百四十。",
            "玄关门缝底下忽然滑进一只没有邮票的牛皮纸信封。她拉开门，走廊里空无一人，只剩楼下传来周姨提菜篮的招呼声。拆开信封，里面除了旧城西巷修表铺的泛黄收据，还多压着半枚断掉的铜制表冠。",
          ],
          newQuote: "里面除了旧城西巷修表铺的泛黄收据，还多压着半枚断掉的铜制表冠",
        },
      ],
    },

    // 第 5 章多批次走向（支持“换一批”与带偏好词真实变化）
    directionBatches: {
      default: [
        {
          id: "dir_1",
          title: "先手清理魔偶，顺带向星瑾坦白半句",
          summary: "趁巡检组下周进片区前，星瑕约彗深夜销毁魔偶残留，却被晚归的星瑾堵在楼道里；这一次她决定不再编谎，只承认当年身不由己。",
          hooks: ["接续 彗做的魔偶", "回应 什么时候让星瑾知道那几年的事"],
        },
        {
          id: "dir_2",
          title: "循着修表铺收据先查父母线索",
          summary: "星瑕按第 3 章门缝塞进的收据摸到旧城西巷修表铺，从老掌柜口中套出灾变前夜有人寄放过一枚同款星纹晶片，却意外撞上巡检组便衣。",
          hooks: ["接续 旧城西巷修表铺", "逼近 父母没有死"],
        },
        {
          id: "dir_3",
          title: "日常缓口气：帮星瑾补物理错题的雨夜",
          summary: "先压下外部危机，写一场平静的雨夜书桌戏；星瑾嘴硬不收银行卡，却默许哥哥替她抄整理好的物理题型，兄妹关系出现第一道松动。",
          hooks: ["呼应 星瑾不吃煎蛋的日常感", "缓和前两章紧绷节奏"],
        },
      ],
      daily: [
        {
          id: "dir_d1",
          title: "一顿没煎焦的早饭：把煎蛋换成热粥",
          summary: "星瑕记起星瑾不吃煎蛋的习惯，清早去巷口买了温热的皮蛋瘦肉粥和葱油饼；星瑾没夸一句，却第一次坐下来吃完才背书包出门。",
          hooks: ["回收 久未提起的「星瑾不吃煎蛋」", "偏日常，不急着揭秘密"],
        },
        {
          id: "dir_d2",
          title: "周末大扫除与旧相册的一角",
          summary: "趁周末两人一起收拾阳台的杂物箱，翻出灾变前兄妹俩在老街拍的合影；星瑾顺口问起相片背面的修表铺印章，气氛平和却埋下暗线。",
          hooks: ["日常过渡", "轻带 旧城西巷修表铺"],
        },
        {
          id: "dir_d3",
          title: "彗拎着外卖上门蹭饭，顺手给魔偶做屏蔽壳",
          summary: "彗借口蹭晚饭登门，嘴上调侃星瑕当哥哥太笨拙，背地里在厨房帮她把代身魔偶封进隔绝盒，顺便帮星瑕和星瑾搭了一回话。",
          hooks: ["引入 彗的轻快互动", "暂压 彗做的魔偶危机"],
        },
      ],
      tense: [
        {
          id: "dir_t1",
          title: "巡检组提前一天进楼道测魔力残留",
          summary: "原定下周的复核突然提前，仪器在楼梯间响起低频警报；星瑕必须在三分钟内转移魔偶并把滤镜波动压到阈值以下，而星瑾恰好推门回家。",
          hooks: ["紧接 林澄警告", "拉满 彗做的魔偶 悬念"],
        },
        {
          id: "dir_t2",
          title: "星瑾独自摸去旧城西巷修表铺",
          summary: "星瑾悄悄抄下了桌上收据的地址，放学后自己去了旧城西巷；星瑕发现妹妹晚归一路追去，在雨巷口撞见老掌柜正把一只旧怀表递给星瑾。",
          hooks: ["推进 父母没有死 暗线", "兄妹正面摊牌前夜"],
        },
        {
          id: "dir_t3",
          title: "匿名电话打到家里的座机",
          summary: "深夜响起一通没有来电显示的座机电话，对方只报出了魔偶编号和一句“三天后旧址见”，星瑕意识到当年把她关起来的人从未离开这座城。",
          hooks: ["推进 那几年哥哥是被软禁", "开启第二卷主冲突"],
        },
      ],
    },

    // “很多条（15 条节拍）”演示数据，用于验证第 7 条/第 11 条改动时的归拢与滚屏体验
    manyBeats15: [
      { id: "m1", text: "清晨天微亮，星瑕收拾餐桌上塌掉一角的草莓蛋糕", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "link", text: "← 第2章" }], quote: "那只草莓蛋糕在餐桌正中放了一整夜", notes: [] },
      { id: "m2", text: "星瑕把蛋糕放进冰箱下层，银行卡仍留在杯垫下", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "那张还没拆封套的银行卡仍压在杯垫底下", notes: [] },
      { id: "m3", text: "六点四十星瑾换好校服走出卧室，停在餐桌边", written: true, highlight: false, people: ["p_jin"], chips: [], quote: "六点四十，星瑾推开卧室门出来", notes: [] },
      { id: "m4", text: "星瑾把银行卡推回给星瑕，冷淡拒绝拿钱补账", written: true, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "fs", text: "收·那张卡" }], quote: "把那张卡从杯垫底下抽出来，轻轻推过半张桌面", notes: [] },
      { id: "m5", text: "星瑕解释只是零花钱，星瑾并不领情", written: true, highlight: false, people: ["p_xia", "p_jin"], chips: [], quote: "卡里不是补账，只是零花钱", notes: [] },
      { id: "m6", text: "星瑾回卧室拿校服外套，发现书桌最底层抽屉没关严", written: true, highlight: false, people: ["p_jin"], chips: [], quote: "书桌最底下那层抽屉没关严", notes: [] },
      { id: "m7", text: "星瑾在抽屉里翻出彗做的代身魔偶，看清胸口星纹晶片", written: true, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "fs", text: "埋·彗做的魔偶" }], quote: "伸手把那只巴掌大的木偶模样的魔偶拎了出来", notes: [] },
      { id: "m8", text: "星瑾捏着魔偶走回客厅，声音发紧追问来历", written: true, highlight: false, people: ["p_jin", "p_xia"], chips: [{ kind: "secret", text: "知情·怀疑" }], quote: "这东西什么时候放进我抽屉里的", notes: [] },
      { id: "m9", text: "星瑕压下慌乱，用“朋友修的旧手作”勉强搪塞", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "secret", text: "守住·魔偶真相" }], quote: "旧手作，以前托朋友修的", notes: [] },
      { id: "m10", text: "星瑾没有追问到底，把魔偶放回茶几拎书包出门", written: true, highlight: false, people: ["p_jin"], chips: [], quote: "把魔偶放回茶几上，拎起书包出了门", notes: [] },
      { id: "m11", text: "门锁合上后星瑕回房撤掉认知滤镜，魔力跌到 2,940", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "stat", text: "魔力 3110 ↘ 2940" }], quote: "账面上的魔力只剩两千九百四十", notes: [] },
      { id: "m12", text: "门缝底下悄悄滑进一只没有邮票的牛皮纸信封", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "玄关门缝底下忽然滑进一只没有邮票的牛皮纸信封", notes: [] },
      { id: "m13", text: "星瑕开门张望，只听见隔壁周姨提菜篮下楼的声音", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "只有楼梯拐角传来隔壁周姨提着菜篮下楼的脚步声", notes: [] },
      { id: "m14", text: "拆开信封发现一张旧城西巷修表铺的泛黄收据", written: true, highlight: true, people: ["p_xia"], chips: [{ kind: "fs", text: "新地点·修表铺" }], quote: "里面只夹着一张印着旧城西巷修表铺地址的泛黄收据", notes: [] },
      { id: "m15", text: "星瑕认出收据背面的家徽暗记，确认父母当年没有死", written: false, highlight: false, people: ["p_xia"], chips: [{ kind: "secret", text: "揭示·父母没有死" }], quote: null, notes: [] },
    ],
  };
})(window);
