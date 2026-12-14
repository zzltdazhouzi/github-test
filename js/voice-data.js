/* 夜班 · 语音注册表：角色、台词、变体、滤镜、混响、事件与素材路径
   正式素材（灵光AI 生成，经 tools/voice-import.js 导入）：assets/voice/<角色>/<台词ID>.mp3
   开发期临时素材（MiniMax TTS，仅在地址带 ?devvoice=1 时启用）：assets/voice_dev/<角色>/<台词ID>.mp3
   变体：<台词ID>_2.mp3、<台词ID>_3.mp3 …… 由系统随机挑一个，且不会连着重复同一个。
   缺文件时：静音运行、字幕照常、控制台如实报告一次；不用静音片段、蜂鸣或占位音冒充。

   台词来源标记（src）：
     '原梗'     —— 能在 MJ宇宙资料里查到原句，措辞不改
     '原梗改写' —— 原梗句式按本作场景微调（如「67餐厅」→「67超市」）
     '原创'     —— 本作原创演绎，不是 MJ宇宙原梗
   「达里奥」在 MJ宇宙资料里查不到，所以只留接口（needsSource），不写台词。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var dev = /[?&]devvoice=1/.test(location.search) || !!window.NS_VOICE_DEV;
  var V = {
    dev: dev,
    dir: dev ? 'assets/voice_dev/' : 'assets/voice/',
    manifest: dev ? 'assets/voice_dev/manifest.json' : 'assets/voice/manifest.json',
    /* 缺省参数 */
    defaults: { maxD: 16, wall: 0.55, gain: 1, queueMax: 2, gap: 0.3 },
    /* 角色声线设定（写进灵光AI 提示词，也写进文档） */
    chars: {
      rocket:   { name: '火箭浣熊', voice: 'clever_boy', speed: 1.05, pitch: 2, style: '机灵、嘴欠、爱凑热闹的少年音，带一点鼻音和坏笑；贪吃、得意时会拖长音', look: 'MJ宇宙最强信息位；浮木＝它的爸爸和妈妈；爱吃棍母辣条；常用 BGM《落泪》', planned: false },
      monster:  { name: '无面的人', voice: 'bingjiao_didi', speed: 0.92, pitch: -5, style: '压着嗓子、发抖的少年音，像被抓住把柄的小孩；不咆哮，委屈大于愤怒', look: '本作原创造型（不是 MJ宇宙角色）；浮木名「无建国」为本游戏原创扩写', planned: false },
      clown:    { name: '小丑（67超市老板）', style: '马戏团吆喝式的热情，尾音夸张上扬；笑着说话，但笑里没有温度；说到「配你」时咬字清楚', look: '又称67小丑；后期固定为 DC 小丑的绿发紫衣，早期是白脸黑睑红鼻红唇的马戏团小丑；体型肥胖，与 MJ蜘蛛侠对齐；开巡回面包车用大喇叭宣传', planned: true },
      mj:       { name: 'MJ（爱慕杰，玩家）', style: '憨厚、气息重的男声，受惊时短促破音；喘息与惊叫要真实，不要表演腔', look: 'MJ蜘蛛侠（艾慕杰/爱慕杰）；喜欢大喊「MJ」「67」；和小丑一起找工作但总搞砸', planned: true },
      guard:    { name: '王警卫', style: '低沉、缓慢、一字一顿的保安腔，像在念规定；没有情绪起伏才瘆人', look: '67餐厅的王姓保安，身穿蝙蝠衣，阻止顾客离开，吃不完的顾客会被他制裁', planned: true },
      lecturer: { name: '讲解师', style: '字正腔圆的讲解腔，语速平稳，像在录节目；越平静越不对劲', look: '67餐厅的讲解师，身穿军装、坐轮椅战斗的光头男子，武器为手枪，「他的兵会在意想不到的地方出现」', planned: true },
      poodle:   { name: '贵宾犬', style: '平板、贴近耳边的女声，没有任何起伏地复读同一句话；不要演成搞笑', look: '白色贵宾犬，站起来与成年人身高相仿，模仿人类举动，不停复读「我等着你回来」；配乐《等着你回来》', planned: true },
      duck:     { name: '大禹治水鸭', style: '委屈巴巴的打工鸭腔，带一点鸭叫的扁音；像在念歌词一样数落', look: '头戴安全帽的鸭子，每次出场都说「我怀疑大禹治水治没了我的薪水」', planned: true },
      thanos:   { name: '灭霸', style: '憨厚老实的低沉男声，被欺负时带哭腔；说话慢，尾音发虚', look: '泰坦星人，有无限手套（打一次扣 30 级原神或 50 点王者信用分）；被欺负后丢下手套边跑边说「你们老是欺负我，我不跟你们玩了」；爸爸叫灭建国', planned: true },
      ironman:  { name: '钢铁侠', style: '轻佻、抖机灵的公子腔，习惯性地下命令', look: '喜欢捉弄灭霸，高度依赖贾基巴；迷因「贾基巴指令」；贾基巴经常和他对着干', planned: true },
      strange:  { name: '奇异博士', style: '慢条斯理、故作高深的学者腔，喜欢吊人胃口', look: '又称也够博士、奇异硕士/本科/大专/中专；智囊团，喜欢捉弄灭霸、玩疯狂水世界', planned: true },
      antman:   { name: '蚁人', style: '很小的声音，像从很远的地方传来；说话短促', look: '「哦对了，蚁人去哪了？」；常待在灭霸肠道；会在绿色或紫色的隧道里奔跑，被紫薯或黄瓜追；浮木名：蚁福根、蚁狗蛋、蚁大勇、蚁志强、蚁翠花、蚁秀华', planned: true },
      dario:    { name: '达里奥', style: '待确认（原梗未核实，暂不设计声线）', look: '在 MJ宇宙资料里查不到这个角色；只保留接口，不编造台词与形象', planned: true, needsSource: true }
    },
    /* 滤镜：广播喇叭 / 电话 / 对讲机（角色滤镜之外，还有遮挡低通与距离衰减） */
    filters: {
      none:     { label: '原声' },
      speaker:  { label: '广播喇叭', hp: 320, lp: 3800, drive: 2.2, noise: 0.012 },
      phone:    { label: '电话', hp: 380, lp: 3100, drive: 1.4, noise: 0.008 },
      intercom: { label: '对讲机', hp: 520, lp: 2600, drive: 3.0, noise: 0.02 }
    },
    /* 区域混响（衰减秒数 / 湿声比例 / 高频阻尼）：货架吸音、瓷砖空旷、后仓最响 */
    reverb: {
      default:   { decay: 0.7, wet: 0.14, damp: 5000 },
      cashier:   { decay: 0.8, wet: 0.16, damp: 5200 },
      snacks:    { decay: 0.6, wet: 0.12, damp: 5500 },
      daily:     { decay: 0.6, wet: 0.12, damp: 5500 },
      drinks:    { decay: 0.7, wet: 0.14, damp: 5200 },
      dairy:     { decay: 0.9, wet: 0.18, damp: 4800 },
      receiving: { decay: 1.3, wet: 0.24, damp: 4200 },
      corridor:  { decay: 1.6, wet: 0.30, damp: 3800 },
      wc:        { decay: 1.5, wet: 0.34, damp: 6500 },
      warehouse: { decay: 2.2, wet: 0.38, damp: 3200 },
      fresh:     { decay: 1.0, wet: 0.20, damp: 6000 },
      frozen:    { decay: 0.5, wet: 0.10, damp: 7000 },
      service:   { decay: 1.4, wet: 0.28, damp: 3600 },
      cctv:      { decay: 0.4, wet: 0.08, damp: 6000 },
      backhall:  { decay: 1.5, wet: 0.30, damp: 3800 },
      lounge:    { decay: 0.5, wet: 0.10, damp: 5200 },
      office:    { decay: 0.6, wet: 0.12, damp: 5200 },
      unloading: { decay: 2.0, wet: 0.34, damp: 3400 }
    },
    lines: {},
    /* 浣熊 / 怪物原有台词的表演与触发说明（台词正文在 rocket-data.js） */
    meta: {},
    /* 事件注册表：超市地图接入时按这些 ID 绑定；本仓库里只有部分事件有真实触发点 */
    events: {
      'opening': '开场演出（小丑介绍工作）',
      'shift:start': '夜班开始', 'shift:hour': '整点', 'shift:end': '夜班结束',
      'task:assign': '小丑发布任务', 'task:urgent': '任务催办', 'task:done': '任务完成', 'task:fail': '任务搞砸',
      'wage:settle': '工资结算',
      'hunt:start': '猎杀预警（灯闪、电流声）', 'hunt:chase': '怪物发现玩家', 'hunt:end': '猎杀结束', 'hunt:escape': '玩家脱险',
      'noise': '异常声响（捣乱 / 掉落 / 关门）', 'item:broken': '商品被打碎', 'item:vanish': '灭霸响指：商品消失',
      'player:spotted': '玩家被发现', 'player:hidden': '玩家躲藏', 'player:caught': '玩家被配',
      'npc:meet': 'NPC 相遇', 'npc:talk': 'NPC 对话', 'npc:anger': 'NPC 愤怒', 'npc:flee': 'NPC 逃跑',
      'boss:domain': '67餐厅领域开启', 'boss:domainEnd': '领域结束',
      'portal:open': '奇异博士传送门', 'repair:done': '设施修好', 'antman:rumor': '蚁人话题', 'antman:cameo': '蚁人彩蛋'
    },
    /* 自主对话脚本（数据）：steps 依次播放，位置由 NPC 框架给出 */
    conversations: {},
    /* 闲聊（数据）：由 NPC 框架按角色状态调度 */
    idle: {},
    /* 事件反应（数据）：引擎在 emit 时按 cooldown / chance 触发；没有行为模块的角色靠它说话 */
    reactions: {}
  };
  V.file = function (char, id, n) { return V.dir + char + '/' + id + (n && n > 1 ? '_' + n : '') + '.mp3'; };

  /* 估算时长：中文配音约每秒 4.5 字，再加起止停顿；正式素材导入后以实际时长为准 */
  function est(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) if (/[^\s，。！？、…—「」“”~～·,.!?]/.test(text.charAt(i))) n++;
    return Math.round((0.9 + n * 0.22) * 10) / 10;
  }
  V.est = est;

  /* 注册一批台词：已有同名条目时只补字段，不覆盖正文 */
  V.addLines = function (obj) {
    Object.keys(obj).forEach(function (id) {
      var l = obj[id], cur = V.lines[id] || {};
      for (var k in l) if (cur[k] === undefined) cur[k] = l[k];
      if (!cur.char) cur.char = l.who || 'rocket';
      if (!cur.say) cur.say = cur.text;
      if (!cur.file) cur.file = V.file(cur.char, id);
      if (cur.variants === undefined) cur.variants = 1;
      if (cur.cooldown === undefined) cur.cooldown = 0;
      if (cur.filter === undefined) cur.filter = 'none';
      if (cur.dur === undefined) cur.dur = est(cur.say);
      if (cur.src === undefined) cur.src = '原创';
      if (cur.batch === undefined) cur.batch = 2;
      V.lines[id] = cur;
    });
  };
  /* 把 meta 里的表演 / 触发 / 场景说明并进台词 */
  V.applyMeta = function () {
    Object.keys(V.meta).forEach(function (id) {
      var l = V.lines[id], m = V.meta[id];
      if (!l) return;
      if (!l.act) l.act = m.act;
      if (!l.trigger) l.trigger = m.trigger;
      if (!l.scene) l.scene = m.scene;
    });
  };

  /* ---------- 浣熊 / 怪物的表演与触发说明 ---------- */
  var M = V.meta;
  function m(id, act, trigger, scene) { M[id] = { act: act, trigger: trigger, scene: scene }; }
  m('meet_1', '热情、得意，边跳边说，尾音上扬', '首次交谈', '首遇：货架中间的音箱旁');
  m('meet_2', '装老练，说到「棍母辣条」时加重', '首次交谈后自动接续', '首遇');
  m('snack_1', '夸张的满足感，带一点咀嚼音', '玩家递辣条', '任意');
  m('snack_2', '咂嘴、挑眉的感觉', '玩家递辣条', '任意');
  m('snack_3', '先兴奋再假装正经', '玩家递辣条', '任意');
  m('rel_up_1', '装作不在意，其实很受用', '关系升到「肯搭把手」', '任意');
  m('rel_up_2', '认真一点，语速放慢', '关系升到「挺熟了」', '任意');
  m('rel_low', '阴阳怪气，带一声哼', '关系低于 30 时被问情报', '任意');
  m('intel_zone_1', '压低声音，神秘兮兮', '它看见怪物后 2~4 秒主动报告', '猎杀中');
  m('intel_zone_2', '更紧张，语速加快', '同上', '猎杀中');
  m('intel_heard', '侧耳听的样子，气声', '只听见脚步时', '猎杀中');
  m('intel_approach', '急促、警告', '怪物朝玩家移动', '猎杀中');
  m('intel_urgent', '短促，几乎是喊', '怪物离玩家不足 6.5 米', '猎杀中');
  m('intel_old', '迟疑、含糊', '玩家询问且情报已变旧', '任意');
  m('intel_none', '轻松、敷衍', '玩家询问且没有新发现', '任意');
  m('intel_sign', '不安，盯着灯', '猎杀预警期（灯闪、电流声）', '猎杀预警');
  m('refuse_rel', '冷脸，拖长音', '关系不足时请求救场', '猎杀中');
  m('refuse_cd', '清嗓子、抱怨', '冷却中请求救场', '猎杀中');
  m('refuse_far', '摊手，喊不动', '怪物太远', '猎杀中');
  m('refuse_busy', '不耐烦', '它正在忙或正在喊', '猎杀中');
  m('refuse_grab', '短促、惊慌', '怪物已经开始抓人', '处决演出');
  m('refuse_used', '无奈、提醒', '本轮猎杀已经用过一次', '猎杀中');
  m('call_name', '用尽全力喊出来，允许破音', '救场发动', '猎杀中，面向怪物');
  m('after_rescue_1', '喘着气，得意', '怪物离开后', '救场后');
  m('after_rescue_2', '嗓子发哑，抱怨', '怪物离开后', '救场后');
  m('alert', '突然停住，压低', '危险靠近', '猎杀中');
  m('flee', '惊叫，边跑边喊', '开始撤离', '猎杀中');
  m('mischief_caught', '心虚、甩锅', '捣乱被玩家看见', '捣乱');
  m('quiet_ok', '不情愿地答应', '关系够好时劝它安静', '任意');
  m('quiet_refuse', '顶嘴', '关系不够时劝它安静', '任意');
  m('stay_ok', '懒洋洋', '被要求停留', '任意');
  m('leave_1', '随口道别', '离开', '任意');
  m('m_react', '震惊、破防，声音发抖', '听到浮木名字', '救场');
  m('m_tattle', '委屈、愤怒，边跑边喊', '决定去告老师', '救场');
  m('m_return', '垂头丧气', '告老师失败返回', '救场');
  /* 区域名短音频：与情报句拼接使用 */
  ['cashier', 'drinks', 'dairy', 'snacks', 'daily', 'receiving', 'corridor', 'wc', 'warehouse'].forEach(function (z) {
    m('zone_' + z, '清晰、干脆，像报站', '情报句前缀', '情报句拼接');
  });

  /* ---------- 新增：火箭浣熊 / 无面的人 ---------- */
  V.addLines({
    /* 首遇的「我真的特别爱你~」由舞曲原声承载（assets/audio/rocket_dance.mp3），不再单独配音 */
    idle_1:       { who: 'rocket', text: '这世上没有一根棍母辣条解决不了的事。', emo: 'happy', src: '原创', batch: 2, ambient: true, act: '摇头晃脑，像在讲人生道理', trigger: '平静时的随机闲聊', scene: '卖场 / 新翼' },
    idle_2:       { who: 'rocket', text: '我跟你讲，每个世界线的厕所里都有黄金巨蟒，我是第一个发现的。', emo: 'neutral', src: '原梗', batch: 2, ambient: true, act: '压低声音，神秘兮兮，说完自己得意', trigger: '平静时的随机闲聊', scene: '靠近卫生间时更容易触发' },
    idle_3:       { who: 'rocket', text: '这曲子叫《落泪》，别问我为什么在超市里放。', emo: 'happy', src: '原梗', batch: 2, ambient: true, act: '跟着节拍说，带一点坏笑', trigger: '舞曲响起时的闲聊', scene: '首遇 / 跳舞时' },
    idle_4:       { who: 'rocket', text: '67 广场那边说是有马戏团演出，去了只有 67 餐厅。', emo: 'neutral', src: '原梗', batch: 2, ambient: true, act: '学小丑的大喇叭腔，然后自己笑出来', trigger: '平静时的随机闲聊', scene: '卖场 / 新翼' },
    idle_5:       { who: 'rocket', text: '我那哥们儿又搞砸了，工作又没了。', emo: 'neutral', src: '原梗', batch: 2, ambient: true, act: '叹气，又有点幸灾乐祸', trigger: '玩家搞砸任务后 / 闲聊', scene: '任意' },
    idle_6:       { who: 'rocket', text: '我见过灭霸的手套，一巴掌扣我三十级。', emo: 'fearful', src: '原梗', batch: 2, ambient: true, act: '比划着手掌，语气夸张', trigger: '灭霸在店里时 / 闲聊', scene: '卖场' },
    idle_rare_1:  { who: 'rocket', text: '杂鱼杂鱼，欧尼酱~', emo: 'happy', src: '原梗改写', batch: 3, ambient: true, rare: true, act: '突然换了一副腔调，翘着二郎腿说，说完自己恢复正常', trigger: '极低概率的闲聊（人设切换）', scene: '任意', note: '词条原文记作「杂口杂口欧尼酱」，疑为「杂鱼杂鱼」；请确认后再定稿' },
    rk_pass_1:    { who: 'rocket', text: '巧了，我爸妈也叫浮木。', emo: 'neutral', src: '原梗', batch: 2, act: '小声嘀咕，略带得意', trigger: '怪物在附近念叨浮木时', scene: '猎杀中，与怪物相距不远' },
    rk_pass_2:    { who: 'rocket', text: '别哭，你一哭灯就闪。', emo: 'neutral', src: '原创', batch: 2, act: '嫌弃地压低声音', trigger: '怪物在附近念叨时', scene: '猎杀中' },
    rk_pass_3:    { who: 'rocket', text: '离我远点，这包不给你。', emo: 'angry', src: '原创', batch: 2, act: '护着辣条，警惕', trigger: '怪物在附近念叨时', scene: '猎杀中' },
    rk_job_done:  { who: 'rocket', text: '活儿干完了？辣条呢？', emo: 'happy', src: '原创', batch: 2, event: 'task:done', act: '伸手，理所当然', trigger: '玩家完成一件工作', scene: '任意' },
    rk_hunt_end:  { who: 'rocket', text: '它走了。呼——', emo: 'neutral', src: '原创', batch: 2, event: 'hunt:end', act: '长出一口气', trigger: '猎杀结束', scene: '任意' },
    rk_antman:    { who: 'rocket', text: '蚁人去哪了？我知道，但我不说。', emo: 'happy', src: '原梗', batch: 3, event: 'antman:rumor', act: '神秘地笑', trigger: '有人提起蚁人', scene: '任意' },
    rk_thanos_buy: { who: 'rocket', text: '灭霸在地摊上把我买走过一回了，别让我再看见他。', emo: 'angry', src: '原梗', batch: 3, act: '压着怒气', trigger: '灭霸靠近时', scene: '卖场' },
    m_pass_1:     { who: 'monster', text: '……浮木。我要找浮木。', emo: 'sad', src: '原创', batch: 2, act: '含糊地念叨，像在梦游', trigger: '巡逻途中经过火箭浣熊附近', scene: '猎杀中' },
    m_pass_2:     { who: 'monster', text: '……他们不要我了。', emo: 'sad', src: '原创', batch: 2, act: '委屈，声音发抖', trigger: '同上', scene: '猎杀中' },
    m_pass_3:     { who: 'monster', text: '……你身上有辣条味。', emo: 'neutral', src: '原创', batch: 2, act: '突然凑近，嗅', trigger: '同上', scene: '猎杀中' }
  });

  /* ---------- 小丑（67超市老板 / 幕后 Boss） ---------- */
  V.addLines({
    clown_open_1:   { who: 'clown', text: '爱慕杰，我给你找到工作了！', emo: 'happy', src: '原梗', batch: 1, event: 'opening', act: '马戏团吆喝式的热情，尾音夸张上扬，像终于甩掉一个包袱', trigger: '开场演出第一句', scene: '开场：67超市门口' },
    clown_open_2:   { who: 'clown', text: '这里是67超市，你必须在这里值夜班，不然王警卫和讲解师会配你。', emo: 'happy', src: '原梗改写', batch: 1, event: 'opening', act: '笑着把话说死，「配你」两个字咬清楚，尾音上扬', trigger: '开场演出第二句', scene: '开场：67超市门口', note: '用户指定台词；词条里 67 系原文是「67餐厅…否则会被讲解师还有王警卫赔」，并注明「赔」是「配」的通假' },
    clown_open_3:   { who: 'clown', text: '工资用棍母辣条结算。干得多，拿得多。', emo: 'happy', src: '原创', batch: 1, event: 'opening', act: '拍肩，热络', trigger: '开场演出第三句', scene: '开场' },
    clown_task_1:   { who: 'clown', text: '新任务：把生鲜区的货补齐。', emo: 'neutral', src: '原创', batch: 1, event: 'task:assign', variants: 2, vact: ['公事公办', '带着笑意，尾音上扬'], act: '像念任务单一样', trigger: '发布任务（生鲜理货）', scene: '电话 / 广播 / 办公室' },
    clown_task_2:   { who: 'clown', text: '冷冻区缺货了，去补。', emo: 'neutral', src: '原创', batch: 2, event: 'task:assign', act: '简短，不容商量', trigger: '发布任务（冷冻补货）', scene: '电话 / 广播' },
    clown_task_3:   { who: 'clown', text: '收银台没人，你去看着。', emo: 'neutral', src: '原创', batch: 2, event: 'task:assign', act: '简短，不容商量', trigger: '发布任务（收银）', scene: '电话 / 广播' },
    clown_task_4:   { who: 'clown', text: '卸货区来了一车货，去搬。', emo: 'neutral', src: '原创', batch: 2, event: 'task:assign', act: '随口使唤', trigger: '发布任务（卸货）', scene: '电话 / 广播' },
    clown_task_urgent: { who: 'clown', text: '还没干完？我在监控里看着呢。', emo: 'angry', src: '原创', batch: 1, event: 'task:urgent', filter: 'phone', act: '电话里的声音，笑着催', trigger: '任务超时催办', scene: '电话' },
    clown_task_done: { who: 'clown', text: '干得行。辣条拿着。', emo: 'happy', src: '原创', batch: 2, event: 'task:done', act: '大方，但像在施舍', trigger: '任务完成', scene: '电话 / 广播' },
    clown_task_fail: { who: 'clown', text: '这点活都干不好？你又搞砸了。', emo: 'angry', src: '原梗改写', batch: 2, event: 'task:fail', act: '损友式的数落，失望多于生气', trigger: '任务失败 / 商品损失过多', scene: '电话 / 广播', note: '原梗：小丑是 MJ蜘蛛侠的损友，常一起找工作，但 MJ 几乎每次都搞砸' },
    clown_wage:     { who: 'clown', text: '工资条：扣掉货损、扣掉迟到、扣掉你打翻的那瓶——到头来你还欠我一顿 67 餐厅。', emo: 'happy', src: '原创', batch: 1, event: 'wage:settle', act: '慢条斯理地念，念到「67 餐厅」时笑出声', trigger: '工资结算', scene: '老板办公室' },
    clown_wage_bonus: { who: 'clown', text: '今晚没出岔子，多给你两包。', emo: 'happy', src: '原创', batch: 2, event: 'wage:settle', act: '难得地痛快', trigger: '工资结算（无货损）', scene: '老板办公室' },
    clown_van_ad:   { who: 'clown', text: '各位顾客请注意，67 广场有马戏团演出！猴子抠皮炎、猪咪咪大战黄金巨蟒、讲解石大战王警卫——去了只有 67 餐厅！', emo: 'happy', src: '原梗', batch: 2, filter: 'speaker', act: '车载大喇叭的吆喝腔，一口气喊完，最后一句压低又上扬', trigger: '超市广播 / 巡回面包车', scene: '广播喇叭', note: '节目名与「去了只有 67 餐厅」均为原梗原文' },
    clown_welcome_67: { who: 'clown', text: '欢迎来到 67 号餐厅，不吃完不许走。', emo: 'happy', src: '原梗', batch: 1, event: 'boss:domain', filter: 'speaker', act: '广播里的热情，尾音上扬', trigger: '67餐厅领域开启', scene: 'Boss 遭遇：全店广播' },
    clown_must_eat: { who: 'clown', text: '这里是 67 餐厅，你必须吃完这些东西，不然王警卫会来陪你。', emo: 'happy', src: '原梗', batch: 1, event: 'boss:domain', act: '当面说，笑着', trigger: '领域内玩家试图离开', scene: 'Boss 遭遇' },
    clown_noodle:   { who: 'clown', text: '今日特供：巧克力酱拌面，红肠酱拌面。都要吃完。', emo: 'happy', src: '原梗', batch: 1, event: 'boss:domain', act: '端上桌，热情推荐', trigger: '领域内端上拌面', scene: 'Boss 遭遇' },
    clown_domain_warn: { who: 'clown', text: '吃不完？王警卫会来陪你。', emo: 'happy', src: '原梗', batch: 1, event: 'boss:domain', act: '提醒，像在好心劝告', trigger: '领域内进度过慢', scene: 'Boss 遭遇' },
    clown_domain_done: { who: 'clown', text: '吃完了？……行吧，你可以走了。', emo: 'neutral', src: '原梗改写', batch: 1, event: 'boss:domainEnd', act: '失望，兴趣索然', trigger: '玩家吃完', scene: 'Boss 遭遇', note: '原梗：吃完没奖励，浪费有惩罚' },
    clown_domain_fail: { who: 'clown', text: '浪费有惩罚。', emo: 'happy', src: '原梗', batch: 1, event: 'player:caught', act: '轻快地说，像在宣布一件小事', trigger: '领域内没吃完', scene: '失败演出' },
    clown_boss_taunt_1: { who: 'clown', text: '爱慕杰，你又搞砸了。', emo: 'happy', src: '原梗改写', batch: 2, event: 'boss:domain', act: '摇头，笑', trigger: 'Boss 遭遇开场', scene: 'Boss 遭遇' },
    clown_boss_taunt_2: { who: 'clown', text: '我给你找到工作，你就这样报答我？', emo: 'angry', src: '原梗改写', batch: 2, event: 'boss:domain', act: '收起笑，压低', trigger: '玩家工作表现差', scene: 'Boss 遭遇 / 办公室' },
    clown_fire:     { who: 'clown', text: '你被开除了。工资？没有。', emo: 'happy', src: '原创', batch: 3, event: 'shift:end', act: '干脆利落', trigger: '夜班结束且表现极差', scene: '结局' },
    clown_friend:   { who: 'clown', text: '咱俩一起找的工作，你每次都搞砸。行吧，回来上班。', emo: 'neutral', src: '原梗改写', batch: 3, act: '无奈，像在照顾一个老朋友', trigger: '玩家连续失败后回到岗位', scene: '任意' },
    clown_pa_closing: { who: 'clown', text: '本店即将打烊，请顾客尽快结账。', emo: 'neutral', src: '原创', batch: 3, filter: 'speaker', act: '广播腔，礼貌而空洞', trigger: '临近下班', scene: '广播喇叭' },
    /* 异常广播：深夜的卖场广播自己响起来，语气还是那套礼貌的营业用语，内容却不对劲。
       触发在 js/tension.js（只挑玩家听不清来源的时段放，不与角色对话抢通道）。 */
    clown_pa_glitch_1: { who: 'clown', text: '欢迎光临 67 超市。本店……本店……（电流声）', emo: 'neutral', src: '原创', filter: 'speaker', act: '广播腔，说到一半卡住，像磁带被扯断', trigger: '深夜异常广播', scene: '广播喇叭' },
    clown_pa_glitch_2: { who: 'clown', text: '温馨提示：货架之间的通道，请不要数。', emo: 'happy', src: '原创', filter: 'speaker', act: '播音腔，一字不差地念完，尾音照旧上扬', trigger: '深夜异常广播', scene: '广播喇叭' },
    clown_pa_glitch_3: { who: 'clown', text: '本店即将打烊。……本店从未打烊。', emo: 'neutral', src: '原创', filter: 'speaker', act: '前半句是营业广播，后半句压低、拖慢', trigger: '深夜异常广播', scene: '广播喇叭' },
    clown_task_clean: { who: 'clown', text: '新任务：地上有水，去拖干净。', emo: 'neutral', src: '原创', batch: 2, event: 'task:assign', act: '简短，不容商量', trigger: '发布任务（清洁）', scene: '电话 / 广播' },
    clown_task_fix: { who: 'clown', text: '新任务：设施坏了，去修。我不想再看到它坏着。', emo: 'neutral', src: '原创', batch: 2, event: 'task:assign', act: '笑着说，但不容商量', trigger: '发布任务（维修）', scene: '电话 / 广播' },
    clown_task_door: { who: 'clown', text: '新任务：监控室的门卡死了，去弄开。', emo: 'neutral', src: '原创', batch: 2, event: 'task:assign', act: '随口使唤', trigger: '发布任务（电子门）', scene: '电话 / 广播' },
    clown_task_settle: { who: 'clown', text: '快下班了，来办公室把工资结了。', emo: 'happy', src: '原创', batch: 2, event: 'task:assign', act: '像在叫一个总忘事的熟人', trigger: '发布任务（工资结算）', scene: '电话 / 广播' }
  });

  /* ---------- MJ（爱慕杰，玩家） ---------- */
  V.addLines({
    mj_startle_1:  { who: 'mj', text: '啊——！', emo: 'fearful', src: '原创', batch: 1, event: 'hunt:start', variants: 3, vact: ['短促的惊叫', '被吓到破音', '压着嗓子的一声'], act: '真实的惊吓，不要表演腔', trigger: '猎杀预警 / 突然的巨响', scene: '玩家自身' },
    mj_startle_2:  { who: 'mj', text: '什么声音？！', emo: 'fearful', src: '原创', batch: 1, act: '压低声音，紧张', trigger: '听见异常声响', scene: '玩家自身' },
    mj_startle_3:  { who: 'mj', text: '谁？！谁在那儿？', emo: 'fearful', src: '原创', batch: 1, act: '壮着胆子喊，尾音发抖', trigger: '看见人影 / 黑暗中', scene: '玩家自身' },
    mj_pant_1:     { who: 'mj', text: '呼……呼……跑不动了……', emo: 'fearful', src: '原创', batch: 1, act: '真实的喘息，体力耗尽', trigger: '体力耗尽 / 被追', scene: '玩家自身' },
    mj_pant_2:     { who: 'mj', text: '等一下……喘口气……', emo: 'neutral', src: '原创', batch: 2, act: '喘，边说边喘', trigger: '长时间奔跑后', scene: '玩家自身' },
    mj_flee_1:     { who: 'mj', text: '别追我！别追我！', emo: 'fearful', src: '原创', batch: 1, event: 'hunt:chase', act: '边跑边喊，气息不稳', trigger: '被追逐', scene: '玩家自身' },
    mj_flee_2:     { who: 'mj', text: '67！67！67！', emo: 'fearful', src: '原梗', batch: 1, act: '大喊，像在喊救命', trigger: '被追逐 / 极度惊慌', scene: '玩家自身', note: '原梗：MJ蜘蛛侠喜欢大喊「MJ」「67」' },
    mj_shout_mj:   { who: 'mj', text: 'MJ！', emo: 'happy', src: '原梗', batch: 2, act: '莫名其妙地大喊一声', trigger: '特殊互动（喊 MJ）', scene: '玩家自身' },
    mj_shout_67:   { who: 'mj', text: '67！', emo: 'happy', src: '原梗', batch: 2, act: '莫名其妙地大喊一声', trigger: '特殊互动（喊 67）', scene: '玩家自身' },
    mj_hide:       { who: 'mj', text: '它看不见我……它看不见我……', emo: 'fearful', src: '原创', batch: 1, event: 'player:hidden', act: '气声，几乎听不见', trigger: '躲进藏身处', scene: '玩家自身' },
    mj_job_fail:   { who: 'mj', text: '完了完了，又搞砸了……', emo: 'sad', src: '原梗改写', batch: 2, event: 'task:fail', act: '懊恼，自言自语', trigger: '任务失败', scene: '玩家自身' },
    mj_call_boss:  { who: 'mj', text: '老板？老板你在哪？', emo: 'neutral', src: '原创', batch: 2, act: '小心翼翼地喊', trigger: '找不到小丑 / 任务卡住', scene: '玩家自身' },
    mj_snack:      { who: 'mj', text: '棍母辣条……先吃一根压压惊。', emo: 'neutral', src: '原创', batch: 2, act: '自我安慰', trigger: '拿到辣条 / 害怕时吃辣条', scene: '玩家自身' },
    mj_thanks:     { who: 'mj', text: '谢、谢谢……', emo: 'neutral', src: '原创', batch: 2, act: '结巴的感谢', trigger: '被 NPC 帮了一把', scene: '玩家自身' },
    mj_caught:     { who: 'mj', text: '不——！', emo: 'fearful', src: '原创', batch: 1, event: 'player:caught', act: '被抓住瞬间的惊叫', trigger: '被配', scene: '失败演出' }
  });

  /* ---------- 王警卫（巡逻型怪物） ---------- */
  V.addLines({
    guard_patrol_1: { who: 'guard', text: '……巡逻中。', emo: 'neutral', src: '原创', batch: 1, act: '低沉、缓慢、一字一顿', trigger: '巡逻途中', scene: '巡逻路线' },
    guard_patrol_2: { who: 'guard', text: '……一切正常。', emo: 'neutral', src: '原创', batch: 1, act: '像在念规定', trigger: '巡逻途中', scene: '巡逻路线' },
    guard_patrol_3: { who: 'guard', text: '……还没吃完的，出来。', emo: 'neutral', src: '原梗改写', batch: 1, act: '平板，没有起伏', trigger: '巡逻途中', scene: '巡逻路线', note: '原梗：王警卫阻止顾客离开，吃不完的顾客会被他制裁' },
    guard_spot:     { who: 'guard', text: '站住。你还没吃完。', emo: 'neutral', src: '原梗改写', batch: 1, event: 'hunt:chase', act: '突然开口，一字一顿', trigger: '发现玩家', scene: '追逐开始' },
    guard_warn_1:   { who: 'guard', text: '不许走。', emo: 'neutral', src: '原梗改写', batch: 1, act: '平板，短促', trigger: '玩家试图离开 / 第一次警告', scene: '警告' },
    guard_warn_2:   { who: 'guard', text: '再走一步，我陪你。', emo: 'neutral', src: '原梗', batch: 1, act: '平板，缓慢', trigger: '第二次警告', scene: '警告', note: '贴吧原文：「这里是67餐厅，你必须吃完这些东西，不然王警卫会来陪你」' },
    guard_chase_1:  { who: 'guard', text: '站住——！', emo: 'angry', src: '原创', batch: 1, event: 'hunt:chase', act: '唯一一句提高音量的话', trigger: '开始追逐', scene: '追逐' },
    guard_chase_2:  { who: 'guard', text: '别跑。跑也算没吃完。', emo: 'neutral', src: '原创', batch: 1, act: '边走边说，不喘', trigger: '追逐中', scene: '追逐' },
    guard_catch:    { who: 'guard', text: '你没吃完。按规矩，制裁。', emo: 'neutral', src: '原梗改写', batch: 1, event: 'player:caught', act: '平静地宣布', trigger: '抓住玩家', scene: '失败演出' },
    guard_caught:   { who: 'guard', text: '你被配了。', emo: 'neutral', src: '原创', batch: 1, event: 'player:caught', act: '平板，像在盖章', trigger: '失败演出', scene: '失败演出' },
    guard_idle_1:   { who: 'guard', text: '……', emo: 'neutral', src: '原创', batch: 3, act: '只有呼吸声', trigger: '站岗', scene: '站岗' },
    guard_idle_2:   { who: 'guard', text: '……我在看着。', emo: 'neutral', src: '原创', batch: 2, act: '极慢', trigger: '站岗 / 玩家在附近', scene: '站岗' },
    guard_intercom: { who: 'guard', text: '各岗位注意，有顾客没吃完。', emo: 'neutral', src: '原创', batch: 2, filter: 'intercom', act: '对讲机里的报告腔', trigger: '发现异常后报告', scene: '对讲机' },
    guard_investigate: { who: 'guard', text: '……这里有声音。', emo: 'neutral', src: '原创', batch: 1, event: 'noise', act: '平板', trigger: '听到异常声响前往调查', scene: '调查' },
    guard_found_nothing: { who: 'guard', text: '……没人。', emo: 'neutral', src: '原创', batch: 2, act: '平板', trigger: '调查结束没发现', scene: '调查' },
    guard_duck:     { who: 'guard', text: '……鸭子，你的工资不归我管。', emo: 'neutral', src: '原创', batch: 3, act: '平板', trigger: '鸭子来讨薪', scene: 'NPC 互动' },
    guard_rocket:   { who: 'guard', text: '……浣熊，你又打碎东西。', emo: 'neutral', src: '原创', batch: 3, act: '平板', trigger: '火箭浣熊打碎商品后', scene: 'NPC 互动' },
    guard_ironman:  { who: 'guard', text: '……贾基巴，闭嘴。', emo: 'neutral', src: '原创', batch: 3, act: '平板', trigger: '钢铁侠在场', scene: 'NPC 互动' },
    guard_tattle_react: { who: 'guard', text: '……浮木。规定里没有这一条。', emo: 'neutral', src: '原创', batch: 3, act: '僵住，一字一顿，头一抽一抽', trigger: '被火箭浣熊叫出浮木名字', scene: '猎杀中' },
    guard_tattle_go: { who: 'guard', text: '……我去报告老师。', emo: 'neutral', src: '原创', batch: 3, act: '平板，说完转身就走', trigger: '决定去告老师', scene: '猎杀中' },
    guard_tattle_return: { who: 'guard', text: '……老师不在。', emo: 'neutral', src: '原创', batch: 3, act: '垂头丧气，但语气没有起伏', trigger: '告老师失败返回', scene: '猎杀中' }
  });

  /* ---------- 讲解师（声音与纠缠型怪物） ---------- */
  V.addLines({
    lecturer_welcome: { who: 'lecturer', text: '各位顾客，欢迎光临 67 超市。现在开始讲解。', emo: 'neutral', src: '原创', batch: 1, act: '字正腔圆，像在录节目', trigger: '开始讲解', scene: '货架之间' },
    lecturer_item_1: { who: 'lecturer', text: '这是矿泉水。水，是生命之源。', emo: 'neutral', src: '原创', batch: 1, act: '讲解腔，停顿在「水」后面', trigger: '讲解商品', scene: '饮料区' },
    lecturer_item_2: { who: 'lecturer', text: '这是薯片。薯片，是土豆的另一种形态。', emo: 'neutral', src: '原创', batch: 1, act: '讲解腔', trigger: '讲解商品', scene: '货架区' },
    lecturer_item_3: { who: 'lecturer', text: '这是关东煮。关东煮，是关东的煮。', emo: 'neutral', src: '原创', batch: 2, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '收银台' },
    lecturer_item_4: { who: 'lecturer', text: '这是牛奶。牛奶，是牛的奶。', emo: 'neutral', src: '原创', batch: 2, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '生鲜区' },
    lecturer_item_5: { who: 'lecturer', text: '这是红肠。红肠，是红色的肠。', emo: 'neutral', src: '原创', batch: 2, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '生鲜区' },
    lecturer_item_6: { who: 'lecturer', text: '这是速冻水饺。水饺，是冻住的水饺。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔', trigger: '讲解商品', scene: '冷冻区' },
    lecturer_item_7: { who: 'lecturer', text: '这是苹果。苹果，是苹果树的苹果。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '生鲜区' },
    lecturer_item_8: { who: 'lecturer', text: '这是鸡蛋。鸡蛋，是鸡下的蛋。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '生鲜区' },
    lecturer_item_9: { who: 'lecturer', text: '这是冰棍。冰棍，是冰做的棍。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '冷冻区' },
    lecturer_item_10: { who: 'lecturer', text: '这是货箱。货箱，是装货的箱。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '卸货区' },
    lecturer_item_11: { who: 'lecturer', text: '这是罐头。罐头，是罐装的肉。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔，一本正经', trigger: '讲解商品', scene: '卸货区' },
    lecturer_anomaly_1: { who: 'lecturer', text: '灯灭了。这是正常现象。', emo: 'neutral', src: '原创', batch: 1, event: 'hunt:start', act: '越平静越不对劲', trigger: '停电 / 灯闪', scene: '任意' },
    lecturer_anomaly_2: { who: 'lecturer', text: '这位顾客，请不要惊慌。惊慌，是不礼貌的。', emo: 'neutral', src: '原创', batch: 2, act: '讲解腔', trigger: '玩家惊慌 / 奔跑', scene: '任意' },
    lecturer_soldiers: { who: 'lecturer', text: '我的兵，会在你想不到的地方出现。', emo: 'neutral', src: '原梗', batch: 1, act: '平静地预告', trigger: '召唤 / 追逐前', scene: '任意', note: '原梗：他的兵会在意想不到的地方出现' },
    lecturer_chase_1: { who: 'lecturer', text: '请留步，讲解还没结束。', emo: 'neutral', src: '原创', batch: 1, event: 'hunt:chase', act: '礼貌，轮椅加速', trigger: '发现玩家后纠缠', scene: '追逐' },
    lecturer_chase_2: { who: 'lecturer', text: '这位顾客，你走得比讲解快。', emo: 'neutral', src: '原创', batch: 1, act: '礼貌地指出问题', trigger: '追逐中', scene: '追逐' },
    lecturer_catch:  { who: 'lecturer', text: '讲解到此结束。请留步。', emo: 'neutral', src: '原创', batch: 1, event: 'player:caught', act: '平静', trigger: '抓住玩家', scene: '失败演出' },
    lecturer_caught: { who: 'lecturer', text: '你被配了。讲解，结束了。', emo: 'neutral', src: '原创', batch: 1, event: 'player:caught', act: '讲解腔收尾', trigger: '失败演出', scene: '失败演出' },
    lecturer_boss:   { who: 'lecturer', text: '王警卫，这一局，是讲解石大战王警卫。', emo: 'happy', src: '原梗', batch: 3, act: '难得地有兴趣', trigger: '与王警卫对峙', scene: 'NPC 互动', note: '原梗节目名：讲解石大战王警卫' },
    lecturer_thanos: { who: 'lecturer', text: '这位顾客，请把手套收起来。', emo: 'neutral', src: '原创', batch: 3, act: '讲解腔', trigger: '灭霸准备打响指', scene: 'NPC 互动' }
  });

  /* ---------- 贵宾犬（埋伏型怪物） ---------- */
  V.addLines({
    poodle_wait:     { who: 'poodle', text: '我等着你回来。', emo: 'neutral', src: '原梗', batch: 1, variants: 4, cooldown: 8,
      vact: ['远距离：平板，没有起伏，像在念', '中距离：语速略慢，尾音不收', '贴近耳边：气声，几乎听不见', '语气变冷，像在数数'],
      act: '没有任何起伏地复读', trigger: '在玩家曾经经过的位置等待；距离决定变体', scene: '埋伏点 / 玩家身后', note: '原梗：不停复读「我等着你回来」，相当瘆人' },
    poodle_wait_repeat: { who: 'poodle', text: '我等着你回来。我等着你回来。', emo: 'neutral', src: '原梗', batch: 2, act: '连着念两遍，中间不停顿', trigger: '玩家没有回应时', scene: '埋伏点' },
    poodle_hum:      { who: 'poodle', text: '哼……哼哼……', emo: 'neutral', src: '原梗', batch: 2, act: '哼《等着你回来》的调子，只哼不唱词', trigger: '埋伏时提示位置', scene: '埋伏点附近', note: '旋律有版权，只哼不唱词；如需正式旋律请自行取得授权' },
    poodle_mimic_hello: { who: 'poodle', text: '你好。', emo: 'neutral', src: '原梗改写', batch: 2, act: '模仿人类说话，平板', trigger: '模仿人类举动', scene: '任意', note: '原梗：模仿人类举动' },
    poodle_mimic_welcome: { who: 'poodle', text: '欢迎光临。', emo: 'neutral', src: '原梗改写', batch: 2, act: '模仿收银员，平板', trigger: '站在收银台附近', scene: '收银台' },
    poodle_mimic_pay: { who: 'poodle', text: '一共三包。', emo: 'neutral', src: '原梗改写', batch: 3, act: '模仿收银员报数', trigger: '顾客排队时', scene: '收银台' },
    poodle_leave:    { who: 'poodle', text: '……你回来了。', emo: 'neutral', src: '原创', batch: 2, act: '平板，缓慢', trigger: '玩家离开后又回到同一区域', scene: '埋伏点' },
    poodle_caught:   { who: 'poodle', text: '我等着你回来。', emo: 'neutral', src: '原梗', batch: 1, event: 'player:caught', act: '贴近耳边，平板', trigger: '失败演出', scene: '失败演出' }
  });

  /* ---------- 大禹治水鸭（讨薪型怪物） ---------- */
  V.addLines({
    duck_salary:    { who: 'duck', text: '我怀疑大禹治水治没了我的薪水。', emo: 'sad', src: '原梗', batch: 1, act: '委屈巴巴，像在念歌词', trigger: '每次出场', scene: '任意', note: '原梗：每次出场都说这句' },
    duck_sunday:    { who: 'duck', text: '后羿射日射没了我的周日。', emo: 'sad', src: '原梗', batch: 1, act: '接着数落', trigger: '讨薪时', scene: '任意' },
    duck_backing:   { who: 'duck', text: '愚公移山移走了我的靠山。', emo: 'sad', src: '原梗', batch: 1, act: '接着数落', trigger: '讨薪时', scene: '任意' },
    duck_small:     { who: 'duck', text: '女娲造人给我造的小人。', emo: 'sad', src: '原梗', batch: 2, act: '接着数落', trigger: '讨薪时', scene: '任意' },
    duck_savings:   { who: 'duck', text: '我怀疑凿壁偷光偷光了我的积蓄。', emo: 'sad', src: '原梗', batch: 1, act: '加重语气', trigger: '讨薪时', scene: '任意' },
    duck_partner:   { who: 'duck', text: '曹冲称象称走了我的对象。', emo: 'sad', src: '原梗', batch: 2, act: '委屈', trigger: '讨薪时', scene: '任意' },
    duck_resign:    { who: 'duck', text: '孔融让梨就是让我离职。', emo: 'angry', src: '原梗', batch: 2, act: '有点生气', trigger: '讨薪时', scene: '任意' },
    duck_3k:        { who: 'duck', text: '孟母三迁，我月薪也是三千。', emo: 'sad', src: '原梗', batch: 1, act: '叹气', trigger: '讨薪时', scene: '任意' },
    duck_ask_pay:   { who: 'duck', text: '老板，这个月工资……', emo: 'neutral', src: '原创', batch: 1, act: '小心翼翼，陪着笑', trigger: '找到小丑讨薪', scene: '老板办公室 / 收银台' },
    duck_ask_pay_2: { who: 'duck', text: '工资条呢？我要我的三千。', emo: 'angry', src: '原创', batch: 1, act: '壮着胆子', trigger: '讨薪被敷衍', scene: '老板办公室' },
    duck_ask_mj:    { who: 'duck', text: '爱慕杰，你工资发了吗？', emo: 'neutral', src: '原创', batch: 1, event: 'wage:settle', act: '凑近，盯着', trigger: '工资结算前后向 MJ 索要', scene: '收银台 / 办公室' },
    duck_angry:     { who: 'duck', text: '不发工资，我就住在这儿了。', emo: 'angry', src: '原创', batch: 2, event: 'npc:anger', act: '赌气', trigger: '讨薪失败', scene: '任意' },
    duck_paid:      { who: 'duck', text: '……这还差不多。', emo: 'neutral', src: '原创', batch: 2, act: '不情愿地消气', trigger: '拿到工资', scene: '任意' },
    duck_caught:    { who: 'duck', text: '我怀疑大禹治水治没了我的薪水……你也别想走。', emo: 'angry', src: '原创', batch: 1, event: 'player:caught', act: '委屈又凶狠', trigger: '失败演出', scene: '失败演出' }
  });

  /* ---------- 灭霸（特殊顾客） ---------- */
  V.addLines({
    thanos_shop_1:  { who: 'thanos', text: '老板，这个怎么卖？', emo: 'neutral', src: '原创', batch: 2, act: '憨厚，慢吞吞', trigger: '挑商品', scene: '货架前' },
    thanos_shop_2:  { who: 'thanos', text: '我……我想买这个。', emo: 'neutral', src: '原创', batch: 2, act: '有点害羞', trigger: '挑商品', scene: '货架前' },
    thanos_queue:   { who: 'thanos', text: '我排队，我排队还不行吗……', emo: 'sad', src: '原创', batch: 2, act: '委屈', trigger: '排队被挤', scene: '收银台' },
    thanos_pay:     { who: 'thanos', text: '给你，五包。', emo: 'neutral', src: '原创', batch: 2, act: '老实', trigger: '结账', scene: '收银台' },
    thanos_glove:   { who: 'thanos', text: '别碰我手套。碰一下，扣你三十级。', emo: 'neutral', src: '原梗改写', batch: 1, act: '护着手套，认真地警告', trigger: '有人碰无限手套', scene: '任意', note: '原梗：打一次原神等级扣 30 级' },
    thanos_glove_credit: { who: 'thanos', text: '这一下，扣你五十点王者信用分。', emo: 'neutral', src: '原梗改写', batch: 2, act: '认真', trigger: '打响指 / 手套被碰', scene: '任意', note: '原梗：或扣 50 点王者信用分' },
    thanos_faceid:  { who: 'thanos', text: '要用人脸识别。得扫我爹灭建国的脸。', emo: 'neutral', src: '原梗', batch: 2, act: '一本正经', trigger: '手套需要人脸识别', scene: '任意', note: '原梗：有的版本需灭建国人脸识别' },
    thanos_snap_warn: { who: 'thanos', text: '我要打响指了。', emo: 'neutral', src: '原梗', batch: 1, event: 'item:vanish', act: '举起手套，缓慢', trigger: '情绪失控准备打响指', scene: '卖场', note: '原梗弹幕：「我要打响指了」' },
    thanos_snap_done: { who: 'thanos', text: '……好了。', emo: 'neutral', src: '原创', batch: 2, event: 'item:vanish', act: '看着消失的商品，发愣', trigger: '打响指之后', scene: '卖场' },
    thanos_bullied: { who: 'thanos', text: '你们老是欺负我，我不跟你们玩了。', emo: 'sad', src: '原梗', batch: 1, event: 'npc:anger', act: '带哭腔，边跑边说', trigger: '被欺负后丢下手套', scene: '卖场 → 店外', note: '用户确认的原梗写法' },
    thanos_bullied_alt: { who: 'thanos', text: '你们总是这样，我不和你们玩儿了。', emo: 'sad', src: '原梗', batch: 3, act: '带哭腔', trigger: '被欺负（备选写法）', scene: '卖场', note: '词条「无限手套篇」的写法；与上一句并存，按需二选一' },
    thanos_glove_drop: { who: 'thanos', text: '还是你懂我，无限手套我不要了。', emo: 'happy', src: '原梗', batch: 2, act: '感动，主动扔下手套', trigger: '被贿赂 / 被安抚', scene: '卖场', note: '原梗弹幕；原场景是见到女装绿巨人后' },
    thanos_ask_antman: { who: 'thanos', text: '……蚁人去哪了？', emo: 'neutral', src: '原梗', batch: 2, event: 'antman:rumor', act: '停下手里的事，自问', trigger: '有人提起蚁人', scene: '任意', note: '原梗片例：灭霸停笔自问蚁人去哪了' },
    thanos_antman_nervous: { who: 'thanos', text: '他、他在哪儿我怎么会知道。', emo: 'fearful', src: '原创', batch: 3, act: '心虚，支支吾吾', trigger: '被追问蚁人', scene: '任意' },
    thanos_caught:  { who: 'thanos', text: '你们老是欺负我，我不跟你们玩了。', emo: 'sad', src: '原梗', batch: 2, event: 'player:caught', act: '带哭腔', trigger: '灭霸转为敌对并抓住玩家', scene: '失败演出' }
  });

  /* ---------- 钢铁侠（技术型顾客） ---------- */
  V.addLines({
    iron_jarvis_cmd: { who: 'ironman', text: '贾基巴，指令。', emo: 'neutral', src: '原梗', batch: 1, act: '习惯性地下命令', trigger: '需要贾基巴时', scene: '任意', note: '原梗迷因：「贾基巴指令」' },
    iron_jarvis_scan: { who: 'ironman', text: '贾基巴，扫描一下他。', emo: 'neutral', src: '原梗改写', batch: 2, act: '随意', trigger: '打量某人', scene: '任意' },
    iron_jarvis_no:  { who: 'ironman', text: '贾基巴说不行。贾基巴，你又跟我对着干。', emo: 'angry', src: '原梗改写', batch: 2, act: '无奈，转头抱怨', trigger: '贾基巴拒绝', scene: '任意', note: '原梗：贾基巴经常和钢铁侠对着干' },
    iron_tease_1:   { who: 'ironman', text: '灭霸，你手套借我玩一下。', emo: 'happy', src: '原创', batch: 1, act: '轻佻', trigger: '捉弄灭霸', scene: '卖场' },
    iron_tease_2:   { who: 'ironman', text: '灭霸，你爸呢？叫灭建国出来。', emo: 'happy', src: '原梗', batch: 2, act: '坏笑', trigger: '捉弄灭霸', scene: '卖场', note: '原梗：灭霸的爸爸叫灭建国' },
    iron_antman:    { who: 'ironman', text: '哦对了，蚁人去哪了？', emo: 'neutral', src: '原梗', batch: 1, event: 'antman:rumor', act: '像突然想起来一样随口问', trigger: '与灭霸 / 奇异博士对话时', scene: '任意', note: '蚁人条目的引语；用户指定必须还原' },
    iron_bribe_thanos: { who: 'ironman', text: '灭霸你先别打响指，我给你你想要的，我给你十个女仆装浩克。', emo: 'happy', src: '原梗', batch: 2, act: '一本正经地谈判', trigger: '灭霸准备打响指', scene: '卖场', note: '原梗弹幕' },
    iron_digest:    { who: 'ironman', text: '快，加速他的消化系统！', emo: 'angry', src: '原梗', batch: 3, act: '急中生智', trigger: '阻止灭霸', scene: '卖场', note: '原梗弹幕：「加速灭霸的消化系统」' },
    iron_shop:      { who: 'ironman', text: '老板，把那个给我包起来。', emo: 'neutral', src: '原创', batch: 2, act: '财大气粗', trigger: '购物', scene: '货架前' },
    iron_repair:    { who: 'ironman', text: '修好了。贾基巴，记一笔。', emo: 'happy', src: '原创', batch: 1, event: 'repair:done', act: '轻松', trigger: '修好设施', scene: '监控室 / 配电箱' },
    iron_offer:     { who: 'ironman', text: '要修东西？拿辣条来。', emo: 'happy', src: '原创', batch: 1, act: '谈生意', trigger: '玩家请求维修', scene: '任意' }
  });

  /* ---------- 奇异博士（空间异常型中立 NPC） ---------- */
  V.addLines({
    strange_worldline: { who: 'strange', text: '你们就在这里等着吧，我去下一话已经播出的世界线了。', emo: 'happy', src: '原梗', batch: 1, act: '慢条斯理，说完转身', trigger: '打开传送门 / 离场', scene: '任意', note: '原梗迷因' },
    strange_also_enough: { who: 'strange', text: '也够一条啊，奇异硕士。', emo: 'happy', src: '原梗', batch: 2, variants: 4,
      vtext: ['也够一条啊，奇异硕士。', '也够一条啊，奇异本科。', '也够一条啊，奇异大专。', '也够一条啊，奇异中专。'],
      act: '自得其乐', trigger: '被夸 / 自夸', scene: '任意', note: '原梗迷因「也够一条啊奇异硕士/本科/大专/中专」；四个变体文字不同，字幕随变体切换' },
    strange_thanks: { who: 'strange', text: '谢谢你，奇异博导。', emo: 'happy', src: '原梗', batch: 2, act: '满意地点头', trigger: '被感谢', scene: '任意', note: '原梗迷因' },
    strange_waterworld: { who: 'strange', text: '走，玩疯狂水世界去。', emo: 'happy', src: '原梗', batch: 2, act: '兴致勃勃', trigger: '闲聊', scene: '任意', note: '原梗：喜欢玩疯狂水世界' },
    strange_tease_thanos: { who: 'strange', text: '灭霸，把手套给我看看。', emo: 'happy', src: '原创', batch: 2, act: '笑里藏刀', trigger: '捉弄灭霸', scene: '卖场' },
    strange_portal:  { who: 'strange', text: '门开了。走不走？', emo: 'neutral', src: '原创', batch: 1, event: 'portal:open', act: '手掌一翻', trigger: '开启传送门', scene: '任意' },
    strange_portal_cost: { who: 'strange', text: '传送不是白开的。两包辣条。', emo: 'neutral', src: '原创', batch: 1, act: '谈条件', trigger: '玩家请求传送', scene: '任意' },
    strange_anomaly: { who: 'strange', text: '这里的空间……有点不对劲。', emo: 'neutral', src: '原创', batch: 2, event: 'npc:meet', act: '皱眉，环顾', trigger: '触发空间异常事件', scene: '任意' },
    strange_shop:    { who: 'strange', text: '老板，这个多少钱？', emo: 'neutral', src: '原创', batch: 2, act: '慢条斯理', trigger: '购物', scene: '货架前' }
  });

  /* ---------- 蚁人（隐藏事件角色） ---------- */
  V.addLines({
    antman_hell:    { who: 'antman', text: '这里是地狱吗？', emo: 'fearful', src: '原梗', batch: 3, event: 'antman:cameo', act: '很小声，像从隧道里传来', trigger: '隧道彩蛋', scene: '绿色 / 紫色隧道', note: '原梗片例：蚁人问这里是否是地狱' },
    antman_run:     { who: 'antman', text: '灭霸可以去跑。', emo: 'neutral', src: '原梗', batch: 3, event: 'antman:cameo', act: '边跑边说', trigger: '隧道彩蛋', scene: '隧道', note: '原梗片例：他亲口说可以让灭霸去跑' },
    antman_porridge: { who: 'antman', text: '……这粥不错。', emo: 'happy', src: '原梗改写', batch: 3, act: '很小声，满足', trigger: '被发现躲在灭霸的杯子里', scene: '灭霸身边', note: '原梗片例：钻进灭霸杯子喝粥' },
    antman_msg:     { who: 'antman', text: '灭霸忘了屏蔽我。', emo: 'happy', src: '原梗', batch: 3, act: '得意', trigger: '替人转发消息', scene: '任意', note: '原梗片例：灭霸忘了屏蔽蚁人，蚁人承担消息中转' }
  });

  /* ---------- 自主对话脚本（数据） ---------- */
  V.conversations = {
    rocket_monster_1: { cooldown: 75, steps: [{ char: 'monster', id: 'm_pass_1' }, { char: 'rocket', id: 'rk_pass_1' }] },
    rocket_monster_2: { cooldown: 75, steps: [{ char: 'monster', id: 'm_pass_2' }, { char: 'rocket', id: 'rk_pass_2' }] },
    rocket_monster_3: { cooldown: 75, steps: [{ char: 'monster', id: 'm_pass_3' }, { char: 'rocket', id: 'rk_pass_3' }] },
    iron_thanos_1:    { cooldown: 90, steps: [{ char: 'ironman', id: 'iron_tease_1' }, { char: 'thanos', id: 'thanos_glove' }, { char: 'ironman', id: 'iron_antman' }, { char: 'thanos', id: 'thanos_antman_nervous' }] },
    iron_thanos_2:    { cooldown: 120, steps: [{ char: 'ironman', id: 'iron_tease_2' }, { char: 'thanos', id: 'thanos_faceid' }, { char: 'ironman', id: 'iron_jarvis_no' }] },
    iron_thanos_3:    { cooldown: 100, steps: [{ char: 'ironman', id: 'iron_antman' }, { char: 'thanos', id: 'thanos_ask_antman' }] },
    strange_thanos_1: { cooldown: 110, steps: [{ char: 'strange', id: 'strange_tease_thanos' }, { char: 'thanos', id: 'thanos_bullied' }, { char: 'strange', id: 'strange_also_enough' }] },
    iron_strange_1:   { cooldown: 100, steps: [{ char: 'ironman', id: 'iron_antman' }, { char: 'strange', id: 'strange_worldline' }, { char: 'ironman', id: 'iron_jarvis_cmd' }] },
    duck_clown_1:     { cooldown: 80, steps: [{ char: 'duck', id: 'duck_ask_pay' }, { char: 'clown', id: 'clown_wage' }, { char: 'duck', id: 'duck_3k' }] },
    duck_guard_1:     { cooldown: 90, steps: [{ char: 'duck', id: 'duck_salary' }, { char: 'guard', id: 'guard_duck' }, { char: 'duck', id: 'duck_resign' }] },
    guard_poodle_1:   { cooldown: 120, steps: [{ char: 'poodle', id: 'poodle_wait' }, { char: 'guard', id: 'guard_idle_2' }, { char: 'poodle', id: 'poodle_wait_repeat' }] },
    lecturer_guard_1: { cooldown: 150, steps: [{ char: 'lecturer', id: 'lecturer_boss' }, { char: 'guard', id: 'guard_warn_1' }, { char: 'lecturer', id: 'lecturer_soldiers' }] },
    rocket_thanos_1:  { cooldown: 140, steps: [{ char: 'rocket', id: 'rk_thanos_buy' }, { char: 'thanos', id: 'thanos_shop_1' }, { char: 'rocket', id: 'idle_6' }] },
    iron_thanos_bribe: { cooldown: 200, steps: [{ char: 'ironman', id: 'iron_bribe_thanos' }, { char: 'thanos', id: 'thanos_glove_drop' }, { char: 'ironman', id: 'iron_jarvis_cmd' }] },
    duck_poodle_1:     { cooldown: 150, steps: [{ char: 'poodle', id: 'poodle_mimic_pay' }, { char: 'duck', id: 'duck_3k' }] },
    lecturer_iron_1:   { cooldown: 160, steps: [{ char: 'lecturer', id: 'lecturer_anomaly_2' }, { char: 'ironman', id: 'iron_jarvis_scan' }, { char: 'lecturer', id: 'lecturer_item_3' }] },
    strange_duck_1:    { cooldown: 170, steps: [{ char: 'strange', id: 'strange_waterworld' }, { char: 'duck', id: 'duck_salary' }, { char: 'strange', id: 'strange_thanks' }] }
  };

  /* ---------- 闲聊（数据）：由 NPC 框架按角色状态调度 ---------- */
  V.idle = {
    rocket:   { ids: ['idle_1', 'idle_2', 'idle_3', 'idle_4', 'idle_5', 'idle_6'], rare: ['idle_rare_1'], gap: [40, 80] },
    guard:    { ids: ['guard_patrol_1', 'guard_patrol_2', 'guard_patrol_3', 'guard_idle_2'], gap: [25, 50] },
    lecturer: { ids: ['lecturer_item_1', 'lecturer_item_2', 'lecturer_item_3', 'lecturer_item_4', 'lecturer_item_5', 'lecturer_item_6'], gap: [18, 36] },
    poodle:   { ids: ['poodle_wait', 'poodle_hum', 'poodle_mimic_hello'], gap: [12, 26] },
    duck:     { ids: ['duck_salary', 'duck_sunday', 'duck_backing', 'duck_small', 'duck_savings', 'duck_partner', 'duck_resign', 'duck_3k'], gap: [22, 45] },
    thanos:   { ids: ['thanos_shop_1', 'thanos_shop_2', 'thanos_queue'], gap: [30, 60] },
    ironman:  { ids: ['iron_jarvis_cmd', 'iron_jarvis_scan', 'iron_shop'], gap: [30, 60] },
    strange:  { ids: ['strange_waterworld', 'strange_anomaly', 'strange_shop'], gap: [35, 70] }
  };

  /* ---------- 事件反应（数据）：没有独立行为模块的角色靠它说话 ---------- */
  V.reactions = {
    'hunt:start':  [{ char: 'mj', ids: ['mj_startle_1'], cooldown: 20 }, { char: 'lecturer', ids: ['lecturer_anomaly_1'], cooldown: 60 }],
    'hunt:chase':  [{ char: 'mj', ids: ['mj_flee_1', 'mj_flee_2'], cooldown: 25 }],
    'player:hidden': [{ char: 'mj', ids: ['mj_hide'], cooldown: 45 }],
    'noise':       [{ char: 'mj', ids: ['mj_startle_2'], cooldown: 40, chance: 0.5 }],
    'item:broken': [{ char: 'guard', ids: ['guard_rocket'], cooldown: 40, when: 'rocket' }],
    'task:done':   [{ char: 'rocket', ids: ['rk_job_done'], cooldown: 60 }, { char: 'clown', ids: ['clown_task_done'], cooldown: 90, when: 'market', filter: 'phone' }],
    'task:fail':   [{ char: 'mj', ids: ['mj_job_fail'], cooldown: 30 }, { char: 'clown', ids: ['clown_task_fail'], cooldown: 60, filter: 'phone' }],
    'hunt:end':    [{ char: 'rocket', ids: ['rk_hunt_end'], cooldown: 60 }],
    'antman:rumor': [{ char: 'rocket', ids: ['rk_antman'], cooldown: 120 }],
    'repair:done': [{ char: 'ironman', ids: ['iron_repair'], cooldown: 30 }],
    'npc:anger':   [{ char: 'thanos', ids: ['thanos_bullied'], cooldown: 60, when: 'thanos' }],
    'clown:slime': [{ char: 'clown', ids: ['clown_slime'], cooldown: 8 }],
    'lecturer:spin': [{ char: 'lecturer', ids: ['lecturer_spin'], cooldown: 10 }]
  };

  /* 67超市大改版新增台词：小丑 Boss 三阶段、飘移讲师、火箭黑市、MJ 蜘蛛侠轮盘与救援 */
  V.addLines({
    clown_chase_1:   { who: 'clown', text: '不准下班！货架还没舔干净呢，回来干活！', emo: 'angry', act: 'act2', trigger: '追逐阶段', scene: '追击' },
    clown_chase_2:   { who: 'clown', text: '敢跑？！我今天就让你见识一下什么叫67连锁老板的压迫感！', emo: 'furious', act: 'act2', trigger: '追逐加速', scene: '追击' },
    clown_boss_p1:   { who: 'clown', text: '收银台清场。站在红线上的，算你加班！', emo: 'arrogant', act: 'act4', trigger: 'BossP1', scene: 'Boss战' },
    clown_boss_p2:   { who: 'clown', text: '那碗面谁都别动！今天的营业额全押在里面了。', emo: 'manic', act: 'act4', trigger: 'BossP2', scene: 'Boss战' },
    clown_boss_p3:   { who: 'clown', text: '最后一次广播。没打卡的，给我站好了！', emo: 'furious', act: 'act4', trigger: 'BossP3', scene: 'Boss战' },
    clown_slime:     { who: 'clown', text: '哎呀滑了滑了！这啥牌子酸奶这么粘啊！', emo: 'panic', act: 'act4', trigger: '粘液失衡', scene: 'Boss战' },
    clown_surrender: { who: 'clown', text: '行行行，姑奶奶算我怕了！大门钥匙给你，快骑你那小电驴滚蛋吧！', emo: 'defeated', act: 'act4', trigger: 'Boss投降', scene: 'Boss战' },

    lecturer_drift:  { who: 'lecturer', text: '注意前方盲区！老夫轮椅二档起步，涡轮飘移直接锁喉！', emo: 'wild', act: 'act2', trigger: '涡轮飘移', scene: '追击' },
    lecturer_bite:   { who: 'lecturer', text: '咔嚓！让你不交周报，先咬一口再说！', emo: 'manic', act: 'act2', trigger: '咬人', scene: '追击' },
    lecturer_spin:   { who: 'lecturer', text: '哪个缺德鬼地上倒奶？！我轮椅打滑原地转圈啦！', emo: 'panic', act: 'act3', trigger: '轮椅打滑', scene: '战斗' },

    rk_cage_hint:    { who: 'rocket', text: '仓库那铁笼子锁锈透了，直接拿东西撬开！里面有把老伙计M870！', emo: 'excited', act: 'act3', trigger: '第三幕指引', scene: '反击' },
    rk_market_open:  { who: 'rocket', text: '波间休整20秒！火箭军火黑市开张，有零食的全都掏出来！', emo: 'smug', act: 'endless', trigger: '黑市开张', scene: '无尽模式' },
    rk_escape:       { who: 'rocket', text: '钥匙到手了！去正门一脚踹开，骑上小电驴直接冲锋！', emo: 'cheer', act: 'act5', trigger: '第五幕撤离', scene: '大逃亡' },

    mj_meme_67:      { who: 'mj', text: '67牛逼！这班我是上不了一点了！', emo: 'cheer', act: 'mp', trigger: '表情轮盘1', scene: '联机' },
    mj_meme_mj:      { who: 'mj', text: '我叫MJ，正宗蜘蛛侠披红围裙上早班，怎么了？！', emo: 'proud', act: 'mp', trigger: '表情轮盘2', scene: '联机' },
    mj_meme_help:    { who: 'mj', text: '救命啊哥们！胖小丑和轮椅讲师全冲我来了！', emo: 'panic', act: 'mp', trigger: '表情轮盘3', scene: '联机' },
    mj_meme_friendly:{ who: 'mj', text: '自己人别开枪！再喷我一屏幕都是奶了喂！', emo: 'annoyed', act: 'mp', trigger: '表情轮盘4', scene: '联机' },
    mj_milkface:     { who: 'mj', text: '我靠！哪个缺德队友拿过期牛奶糊我一脸？！', emo: 'annoyed', act: 'mp', trigger: '友军糊脸', scene: '联机' },
    mj_rescue_call:  { who: 'mj', text: '我倒了！快按E拉我一把，还有20秒就变配料了！', emo: 'panic', act: 'mp', trigger: '倒地求救', scene: '联机' },
    mj_rescue_ok:    { who: 'mj', text: '谢啦兄弟！反手就是一发M870！', emo: 'cheer', act: 'mp', trigger: '拉起感谢', scene: '联机' }
  });

  /* ---------- 灵光AI 提示词生成 ---------- */
  V.promptFor = function (id, n) {
    var l = V.lines[id];
    if (!l) return '';
    var c = V.chars[l.char] || {}, k = (n || 1) - 1;
    var text = (l.vtext && l.vtext[k]) || l.text;
    var say = (l.vsay && l.vsay[k]) || l.say || text;
    var act = (l.vact && l.vact[k]) || l.act || '自然';
    var filter = V.filters[l.filter] ? V.filters[l.filter].label : '原声';
    return [
      '【角色】' + (c.name || l.char) + (c.look ? '（' + c.look + '）' : ''),
      '【声线】' + (c.style || '待定'),
      '【台词】' + say,
      '【情绪】' + (l.emo || 'neutral'),
      '【表演】' + act,
      '【时长】约 ' + (l.dur || est(say)) + ' 秒',
      '【用途】' + (l.trigger || '') + '；' + (l.scene || '') + '；播放方式：' + filter,
      '【要求】真人表演感：自然的停顿、呼吸和情绪变化；保留原句用词、口癖和语气，不要书面化、不要改字；只输出人声，不加配乐、不加罐头笑声、不加综艺音效；不要机械朗读腔。'
    ].join('\n');
  };

  NS.voiceData = V;
})();
