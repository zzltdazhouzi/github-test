/* 七夜交班簿。这里只描述业务规则，不保存运行时进度，也不推进时钟。 */
(function () {
  'use strict';
  var NS = window.NS, M = NS.marketData;
  var titles = ['', '第一张小票', '买了两次的人', '少掉的一箱货', '分区停电', '值夜人的底账', '最后一次营业', '天亮以前'];
  var briefs = ['', '先到服务台领工牌。今天跟班，第一单不扣钱。',
    '凌晨零点，同一个会员在两台机上同时结了账。先封存原票。',
    '少了一箱货，卸货工的工钱也被扣了。别急着签字。',
    '冷链断了。走廊留着应急灯，找回三路电源。',
    '王警卫的巡查记录上有你的签名。你昨晚根本没签过。',
    '天亮后要封店。收车前，把能带走的东西送到正门。',
    '老板撕了排班表。拿到正门钥匙，把这六天的事带出去。'];
  var endings = ['', '打印机又吐出一张小票。会员号和刚才一样，日期却是明天。',
    '两个时间戳完全相同。多出来的那张单，付款人写着“夜班员工”。',
    '运单背面写着三路电源的复位顺序。有人把它当工资条发了。',
    '灯亮以后，监控里多了一把椅子。上面挂着王警卫的旧工牌。',
    '老板要在明晚结清所有库存。排班表的最后一列写的是员工姓名。',
    '凌晨五点五十九分，所有收银机一起打印了你的离职单。还差老板签字。'];
  function job(id, at, label, hold, data) {
    return Object.assign({ id: id, at: at, label: label, hold: hold || 0 }, data);
  }
  function choose(id, at, label, question, options) {
    return job(id, at, label, 0, { question: question, options: options });
  }
  function puzzle(id, at, label, question, answers, correct, why, extra) {
    return Object.assign(choose(id, at, label, question, answers.map(function (text, k) {
      return { text: text, wrong: k === correct ? '' : why };
    })), extra || {});
  }
  function pack(id, at, text, give) { return job(id, at, text, 1.15, { cargo: give }); }
  function shelf(id, at, label) { return job(id, at, label + M.stations[at].name, 0.85, { pick: at }); }
  function close(at) { return job('clockOut', at || 'serviceDesk', '盖章交班', 1.5, { close: true }); }
  function shuffle(list, seed) {
    list = list.slice();
    for (var i = list.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      var j = seed % (i + 1), tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    return list;
  }
  function sale(id, lines, paid, seed) {
    var total = lines.reduce(function (v, l) { return v + l[1]; }, 0), due = paid - total;
    var answers = shuffle([due, due + 2, due - 1], seed);
    return puzzle(id, 'register', '收银找零', lines.map(function (l) { return l[0] + ' ¥' + l[1]; }).join('　') +
      '　｜　实收 ¥' + paid + '，找多少？', answers.map(function (n) { return '找 ¥' + n; }),
      answers.indexOf(due), '重数一遍。实收减去两件商品的价款。', { pay: 2, sale: true });
  }
  var circuits = { freezerA: '冷链', register: '收银', paMic: '广播' };
  function schedule(day, run, night) {
    var seed = run.seed + day * 97;
    var order = shuffle(['gr_rice', 'dr_juice', 'sn_chips', 'hh_paper', 'dr_milk', 'sn_spicy'], seed);
    var sectors = shuffle(Object.keys(circuits), run.seed);
    var seq = sectors.map(function (s) { return circuits[s]; }).join(' → ');
    var missing = shuffle(['gr_rice', 'dr_milk', 'sn_chips'], seed)[0];
    var aisle = M.stations[missing].name;
    var f = run.flags;
    var tasks;
    switch (day) {
    case 1:
      tasks = [
        job('card','serviceDesk','领工牌和钥匙串',0,{ note:'值班员｜把后仓的苹果送到生鲜岛。搬货时走慢点，过道窄。' }),
        pack('box','stock','抱起苹果箱','苹果箱'),
        job('fill','fr_apple','放下货箱，补齐苹果',2.2,{ drop:'苹果箱', restock:'fresh', pay:2 }),
        job('mop','freshSpill','擦干生鲜区地面',3.8,{ clean:'freshSpill',pay:1 }),
        job('ticket','register','取一号顾客的代购单',0,{ note:'顾客｜我看着孩子，帮我拿两样东西好吗？' }),
        [shelf('basketA',order[0],'装袋 · '),shelf('basketB',order[1],'装袋 · ')],
        sale('change',[[M.stations[order[0]].name,7],[M.stations[order[1]].name,4]],20,seed),
        job('tidy','cart','把散落的购物车归位',1.6,{unlock:'cart',note:'以后可以用这辆车转运。轮子有点松，跑起来隔壁都能听见。'}),
        job('delivery','palletA','核对卸货封签',1.8,{note:'送货员｜白班的封签是蓝的，红色那联归夜班。'}),
        pack('return','dining','收走过期的试吃盘','试吃盘'),
        job('returnBin','wcSink','清洗试吃盘',2.8,{drop:'试吃盘',pay:1}),
        choose('receipt','bossDesk','核对本班小票','老板说多印了一张。第二张小票怎么办？',[
          {text:'留下副联',proof:'副联',link:['clown',-1],note:'小票夹在你的工牌里。'},
          {text:'交给老板，领 2 包',pay:2,link:['clown',1],note:'老板把两张都收进了抽屉。'}]),
        close()
      ];break;
    case 2:
      tasks = [
        job('duplicate','register','封存重号订单',1,{note:'收银记录里有两张 067。监控能查到另一台机器。'}),
        job('tape','cctvDesk','调取监控 · 查收银区',0,{camera:2,clue:'同一秒，顾客在两处扫码。看饮料区音箱。'}),
        choose('meet','rocket','找音箱旁的浣熊','它叼着一枚标签。愿意拿一包辣条换它吗？',[
          {text:'换标签 · 1 包',cost:1,link:['rocket',2],flag:'trusted',note:'标签背面有退货章。它愿意带路了。'},
          {text:'自己比价',link:['rocket',-1],note:'它把标签压在音箱下面。'}]),
        job('shelfA','dr_milk','抄下牛奶批号',1.35,{note:'冷藏奶 · 067 / 04。保质期只剩一天。'}),
        job('shelfB','fz_ice','查看冰柜夹缝',1.2,{note:'冰棍 · 067 / 04。同一条码，却是两件货。'}),
        [shelf('sampleA',order[0],'按订单取样 · '),shelf('sampleB',order[2],'按订单取样 · ')],
        job('weigh','freshScale','称量两件样品',2.5,{note:'电子秤的底纸上多了一行「员工代付」。'}),
        job('ledger','serviceDesk','查会员退货记录',1.6,{note:'会员卡被冻结，退款直接扣在当班人头上。'}),
        choose('refund','register','处理重复付款','后一单正在扣夜班员工的钱。',[
          {text:'退回多扣的钱',proof:'重号订单',link:['guard',1],flag:'refund',pay:1},
          {text:'照常结账 · 4 包',link:['guard',-1],link2:['clown',2],pay:4}]),
        job('log','lockerA','把记录收进储物柜',1.3,{unlock:'locker'}),
        close()
      ];break;
    case 3:
      tasks = [
        job('claim','van','听完卸货工的申诉',0,{note:'大禹治水鸭｜我搬了三箱，老板说只有两箱。你去看空位还在不在。'}),
        job('stockList','stock','抄下发货清单',1.7,{note:'大米、牛奶、薯片，各一箱。缺的那箱只剩价签。'}),
        ['gr_rice','dr_milk','sn_chips'].map(function (id) { return job('audit_'+id,id,'清点 · '+M.stations[id].name,1.8,{audit:id,missing:missing}); }),
        puzzle('short','register','填写缺货单','比对盘点结果。运单上哪一箱没有入库？',
          ['大米','牛奶','薯片'],['gr_rice','dr_milk','sn_chips'].indexOf(missing),'再看一遍手机里的盘点记录。',{pay:2}),
        job('evidence','cctvDesk','调取监控 · 查卸货区',0,{camera:8,clue:'封签没拆，整箱'+aisle+'被送到了餐厅。'}),
        pack('recover','dining','搬回失踪的'+aisle,'争议货箱'),
        job('replace',missing,'把'+aisle+'重新上架',2.4,{drop:'争议货箱',restoreItem:missing,pay:2}),
        choose('payroll','bossDesk','处理扣款单','老板把整箱货损都算在了卸货工头上。',[
          {text:'公开运单',proof:'运单',link:['duck',3],link2:['clown',-2],flag:'union'},
          {text:'替他垫付 · 2 包',cost:2,link:['duck',2],link2:['guard',2],flag:'settled'},
          {text:'照签，拿提成 · 4 包',pay:4,link:['duck',-2],link2:['clown',2]}]),
        job('relayNote','paMic','广播处理结果',1.6,{note:'值班电工｜复位次序是 '+seq+'。记在手机上了。',unlock:'sequence'}),
        close('palletA')
      ];break;
    case 4:
      tasks = [
        job('trip','breaker2','检查跳闸记录',2,{note:'应急照明还亮着。先找手动复位卡。T 打开手电，F 可以藏身。'}),
        job('key','lockerA','取下应急复位卡',1.6,{note:'卡背面写着 '+seq+'。'}),
        choose('plan','fire','分配应急电池','这块电池只能接一处。',[
          {text:'点亮员工通道',flag:'hallPower',link:['guard',1]},
          {text:'保住冷链',flag:'coldPower',link:['ironman',1],pay:2}]),
        job('meter','palletA','找到备用模块',1.6,{cargo:'备用模块'}),
        job('fit','breaker2','装入备用模块',2.2,{drop:'备用模块',note:'分路恢复顺序：'+seq}),
        sectors.map(function (s) { return job('line_'+s,s,'复位 · '+circuits[s],2.6,{circuit:sectors.indexOf(s)+1,sequence:seq}); }),
        job('inspect','cctvDesk','调取监控 · 查员工通道',0,{camera:7,clue:'王警卫把巡查卡藏在了洗手台后。'}),
        job('badge','wcSink','取出浸湿的巡查卡',1.8,{unlock:'badge',proof:'旧巡查卡'}),
        job('restore','breaker2','恢复总电源',3.1,{pay:3,flag:'repaired'}),
        close()
      ];break;
    case 5:
      tasks = [
        job('rotation','bossRoster','抄录巡查表',1.8,{note:'注意王警卫的视线。走廊有空车，可以制造动静。'}),
        job('archive','cctvDesk','调取监控 · 查入口',0,{camera:1,clue:'签字那一刻你还没进店。得找原始工时卡。'}),
        choose('badgeChoice','lockerA','处理旧巡查卡','把证件交给警卫，或者留下来进办公室？',[
          {text:'归还给王警卫',link:['guard',3],flag:'cleared',note:'警卫替你挡住了这一轮巡查。'},
          {text:'借卡调档',link:['guard',-2],flag:'borrowed',proof:'刷卡记录',note:'抄录加快，警卫发现证件不见了。'}]),
        [job('stubs','stock','找出仓库打卡联',1.8,{note:'后仓记录 · 23:48 下班。'}),
          job('receipts','register','查夜班签收时间',1.8,{note:'签收记录 · 00:17，签名是复印的。'})],
        job('tapeB','paMic','录下重复播放的点名声',2.2,{note:'广播里念到的最后一个名字是你。'}),
        job('safe','bossSafe','复制工时底账',f.borrowed ? 1.5 : 4,{proof:'底账'}),
        job('verify','dining','比对值班餐订单',1.4,{note:'订单签名也一模一样，连墨点都没变。'}),
        choose('release','serviceDesk','决定底账去向','账号只能发送一份副本。',[
          {text:'发给夜班群',link:['duck',2],flag:'shared',proof:'群回执'},
          {text:'交给维修员',link:['ironman',3],flag:'engineer',unlock:'bypass'},
          {text:'交回老板 · 5 包',link:['clown',3],pay:5,flag:'silence'}]),
        close('lockerA')
      ];break;
    case 6:
      tasks = [
        job('brief','paMic','接听闭店通知',0,{note:'三批物资要送去门厅。搭车省脚程，空手走路更安静。'}),
        choose('prep','cart','选择转运办法','购物车可以装两箱，经过货架会发出噪声。',[
          {text:'用车 · 每趟两箱',flag:'trolley'},
          {text:'徒手 · 安静搬运',flag:'quietCarry',link:['guard',1]}]),
        [pack('supplyCold','fz_dump','提取冷链箱','冷链箱'),pack('supplyTool','handTruck','取出维修箱','维修箱'),pack('supplyFood','stock','搬出干粮箱','干粮箱')],
        [job('sealCold','exit','接入门厅冷源',1.8,{drop:'冷链箱',flag:'coldReady'}), job('sealTool','cart','固定维修箱',2.1,{drop:'维修箱',flag:'toolsReady'}), job('sealFood','serviceDesk','分发干粮',1.6,{drop:'干粮箱',pay:3})],
        choose('cache','rocket','分配最后一笔班费','留给明晚的物资，现场领取。',[
          {text:'加厚围裙 · 4 包',cost:4,unlock:'apron'},
          {text:'备用应急灯 · 3 包',cost:3,unlock:'lamp'},
          {text:'保留辣条',flag:'reserve'}]),
        job('seal','fire','检查消防通道',2,{unlock:'route'}),
        job('call','bossPhone','回复最后一通电话',0,{note:'小丑老板｜明天不用打卡了。你已经在里面了。'}),
        close('frontdoor')
      ];break;
    case 7:
      tasks = [
        job('roll','serviceDesk','拆开最后一份交接单',0,{note:'钥匙在老板身上。先把门厅接上备用电源。'}),
        job('emergency','exit','启动应急灯',2.2,{flag:'exitReady'}),
        job('kit','cart','拆开昨天的维修箱',1.6,{note:'维修箱里还有一张备份许可。'}),
        choose('callHelp','paMic','从值班台呼叫支援','只有一次插播的机会。',[
          {text:'请警卫维持秩序',flag:'guardCall'},
          {text:'请维修员照亮餐厅',flag:'techCall'},
          {text:'请卸货工留条路',flag:'duckCall'}]),
        job('break','bossDesk','拒签离职单',1.35,{finale:true})
      ];break;
    }
    return tasks.map(function (t) { return Array.isArray(t) ? t : [t]; });
  }
  NS.nightBook = { titles: titles, briefs: briefs, endings: endings, schedule: schedule, circuits: circuits };
})();
