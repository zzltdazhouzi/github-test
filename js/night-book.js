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
  function weigh(id,title,grams,start,note) {
    return job(id,'freshScale',title,0,{panel:'scale',grams:grams,start:start,question:'去皮后再打印。',
      retry:'电子秤响了两声。先加减 100 克，最后用 25 克微调。',note:note,pay:1});
  }
  function price(id){
    var p=M.shelves.find(function(s){return s.id===id;});
    return p.price*3+1;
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
    var grams=575+Math.abs(seed%11)*25;
    var off=36+Math.abs((seed>>2)%20),stamp=11+Math.abs(seed%13);
    var ticketCode=11+Math.abs(seed%79),fork=shuffle(['A','B','C'],seed)[0];
    var labels=['A','B','C'].map(function(k){return '封签 '+k;});
    var priceA=price(order[0]),priceB=price(order[1]);
    var tasks;
    switch (day) {
    case 1:
      tasks = [
        job('card','serviceDesk','领工牌和钥匙串',0,{ note:'值班员｜把后仓的苹果送到生鲜岛。搬货时走慢点，过道窄。' }),
        pack('box','stock','抱起苹果箱','苹果箱'),
        job('fill','fr_apple','放下货箱，补齐苹果',2.2,{ drop:'苹果箱', restock:'fresh', pay:2 }),
        weigh('apples','称苹果打价签',grams,500,'一斤是 500 克。称重小票放在苹果袋口。'),
        job('mop','freshSpill','擦干生鲜区地面',3.8,{ clean:'freshSpill',pay:1,note:'工单可以分头做。Z 换一件，按住 Tab 看队友和工位。' }),
        job('ticket','register','取一号顾客的代购单',0,{ note:'顾客｜还得去接孩子，能帮忙拿两样东西吗？' }),
        [shelf('basketA',order[0],'装袋 · '),shelf('basketB',order[1],'装袋 · ')],
        sale('change',[[M.stations[order[0]].name,priceA],[M.stations[order[1]].name,priceB]],priceA+priceB>=19?30:20,seed),
        job('tidy','cart','把散落的购物车归位',1.6,{unlock:'cart',note:'以后可以用这辆车转运。轮子有点松，跑起来隔壁都能听见。'}),
        job('delivery','palletA','核对卸货封签',1.8,{note:'送货员｜白班的封签是蓝的，红色那联归夜班。'}),
        pack('chilled','handTruck','接下常温车上的冷藏箱','待检冷藏箱'),
        job('tempCheck','freezerA','读出冷柜温度',1.4,{note:'冷冻柜 −18°C　冷藏箱上写着 2–6°C。送错了会冻坏。'}),
        puzzle('temp','dr_milk','处理冷藏箱','去向确认 · 保存温度 2–6°C',['冷冻柜 −18°C','冷藏柜 4°C','常温货架 22°C'],1,'再看一眼箱子上的温度。',{drop:'待检冷藏箱',pay:1}),
        job('docket','serviceDesk','盖冷藏验收章',1.4,{note:'送货员陈师傅｜试吃盘要洗干净。白班查得严。'}),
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
        job('doorTape','cctvDesk','比对监控 · 查入口',0,{camera:1,clue:'00:17:08　林姐刚进门。收银台里的林姐是谁？'}),
        job('scanIn','directory','查入口感应记录',1.85,{note:'00:17:08　只进了一个人。柱子上的物品标签被撕了一半。'}),
        choose('meet','rocket','找音箱旁的浣熊','它叼着一枚标签。愿意拿一包辣条换它吗？',[
          {text:'换标签 · 1 包',cost:1,link:['rocket',2],flag:'trusted',note:'标签背面有退货章。它愿意带路了。'},
          {text:'自己比价',link:['rocket',-1],note:'它把标签压在音箱下面。'}]),
        job('shelfA','dr_milk','抄下牛奶批号',1.35,{torch:true,note:'冷藏奶 · 067 / '+ticketCode+'。保质期只剩一天。'}),
        job('shelfB','fz_ice','查看冰柜夹缝',1.2,{torch:true,note:'冰棍 · 067 / '+ticketCode+'。同一条码，却是两件货。'}),
        job('code','register','补全重复条码',0,{panel:'safe',pin:6700+ticketCode,question:'输入两张标签共同的后四位。斜线不算。',retry:'Q 查看两段货号。从末尾往前数四位。'}),
        job('testSlip','bossPhone','接听异常复核电话',0,{note:'电话那头一直在报货名。取两份对应样品，核对重量。'}),
        [shelf('sampleA',order[0],'按订单取样 · '),shelf('sampleB',order[2],'按订单取样 · ')],
        weigh('weigh','按订单校准样品重量',grams+250,1200,'电子秤的底纸上多了一行「员工代付」。'),
        job('counterfeit','dining','核对外卖取餐号码',1.3,{note:'餐单 067。付款方式也是员工代付。'}),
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
        [job('sealA','un_box','看卸货箱上的封签',1.6,{torch:true,note:'原件 · 盖红印的是封签 '+fork+'。'}),
          job('sealB','wh_box','核对后仓箱号',1.2,{note:'仓库联压着两张蓝签，少了一张红签。'})],
        puzzle('stamp','paMic','广播找货','Q 查手机记录。哪张封签盖了红印？',labels,['A','B','C'].indexOf(fork),'去手机翻一下卸货记录。',{note:'餐厅退回来一箱没有打开的货。'}),
        pack('recover','dining','搬回失踪的'+aisle,'争议货箱'),
        job('replace',missing,'把'+aisle+'重新上架',2.4,{drop:'争议货箱',restoreItem:missing,pay:2}),
        job('clockCard','lockerA','拿到扣薪打卡联',1.45,{note:'签收人写着“餐厅”。实际卸货人被涂黑了。'}),
        job('friend','van','和卸货工核对签名',1.4,{note:'大禹治水鸭｜我没去过餐厅！'}),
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
        job('lamp','exit','照亮门厅应急示意图',1.5,{torch:true,note:'柜号 67｜复位卡放在更衣室。每路开关会改变相邻灯的状态。'}),
        job('key','lockerA','取下应急复位卡',1.6,{note:'卡背面写着 '+seq+'。'}),
        choose('plan','fire','分配应急电池','这块电池只能接一处。',[
          {text:'点亮员工通道',flag:'hallPower',link:['guard',1]},
          {text:'保住冷链 · 运输多 21 秒',flag:'coldPower',link:['ironman',1],pay:2}]),
        job('meter','palletA','找到备用模块',1.6,{cargo:'备用模块'}),
        job('fit','breaker2','装入备用模块',2.2,{drop:'备用模块',note:'分路恢复顺序：'+seq}),
        job('testRelay','bossPA','试通三路指示灯',0,{panel:'relay',start:[1,2,4,5][Math.abs(seed)%4],retry:'线路保护。按键可以重复切换，目标是三灯全亮。'}),
        sectors.map(function (s) { return job('line_'+s,s,'复位 · '+circuits[s],2.6,{circuit:sectors.indexOf(s)+1,sequence:seq}); }),
        job('inspect','cctvDesk','调取监控 · 查员工通道',0,{camera:7,clue:'王警卫把巡查卡藏在了洗手台后。'}),
        job('badge','wcSink','取出浸湿的巡查卡',1.8,{unlock:'badge',proof:'旧巡查卡'}),
        job('surge','serviceDesk','关闭前台故障蜂鸣器',1.85,{note:'有人在这里改过工时记录。电工说总闸可以合上了。'}),
        job('restore','breaker2','恢复总电源',3.1,{pay:3,flag:'repaired'}),
        close()
      ];break;
    case 5:
      tasks = [
        job('rotation','bossRoster','抄录巡查表',1.8,{note:'注意王警卫的视线。走廊有空车，可以制造动静。'}),
        job('archive','cctvDesk','调取监控 · 查入口',0,{camera:1,clue:'签字那一刻你还没进店。得找原始工时卡。'}),
        job('dario','cctvDesk','追查工牌 · 员工通道',0,{camera:7,clue:'通道录像有一名未登记者。旧档案标签写着「达里奥」。'}),
        job('quiet','bossPhone','蹲下关灯，偷听办公室电话',2.4,{stealth:true,note:'听筒漏音｜财务柜密码用下班和签收的分钟数。先后仓，后收银。'}),
        choose('badgeChoice','lockerA','处理旧巡查卡','把证件交给警卫，或者留下来进办公室？',[
          {text:'归还给王警卫',link:['guard',3],flag:'cleared',note:'警卫替你挡住了这一轮巡查。'},
          {text:'借卡调档',link:['guard',-2],flag:'borrowed',proof:'刷卡记录',note:'抄录加快，警卫发现证件不见了。'}]),
        [job('stubs','stock','找出仓库打卡联',1.8,{note:'后仓记录 · 23:'+off+' 下班。'}),
          job('receipts','register','查夜班签收时间',1.8,{note:'签收记录 · 00:'+stamp+'，签名是复印的。'})],
        job('tapeB','paMic','录下重复播放的点名声',2.2,{note:'广播里念到的最后一个名字是你。'}),
        job('copy','stock','蹲下关灯，取出工时底纸',1.65,{stealth:true,cargo:'工时底纸'}),
        job('unlock','bossSafe','解开四位工号锁',0,{panel:'safe',pin:off*100+stamp,drop:'工时底纸',question:'先下班，再签收，分别取两位分钟。',retry:'查看 Q 里的两份时间。下班的两位分钟排在签收前。'}),
        job('safe','bossSafe','复制工时底账',f.borrowed ? 1.5 : 4,{proof:'底账'}),
        job('verify','dining','比对值班餐订单',1.4,{note:'订单签名也一模一样，连墨点都没变。'}),
        job('checkName','dining','核对餐厅打卡人',0,{note:'餐牌背面有半张工号，收银区能读出另一半。'}),
        job('backup','register','用收银机打印副本',1.75,{note:'打印人是你，时间却是明晚。'}),
        choose('release','serviceDesk','决定底账去向','账号只能发送一份副本。',[
          {text:'发给夜班群',link:['duck',2],flag:'shared',proof:'群回执'},
          {text:'交给维修员',link:['ironman',3],flag:'engineer',unlock:'bypass'},
          {text:'交回老板 · 5 包',link:['clown',3],pay:5,flag:'silence'}]),
        close('lockerA')
      ];break;
    case 6:
      tasks = [
        job('brief','paMic','接听闭店通知',0,{note:'三批物资要送去门厅。搭车省脚程，空手走路更安静。'}),
        job('routeMap','directory','翻出撤场路线图',1.45,{note:'维修箱固定在购物车，冷链箱接门厅冷源，干粮送服务台。'}),
        job('powerBox','breaker2','检查门厅电源负载',1.7,{note:'门厅最多接一台设备。取出冷链箱之后要留心箱体温度。'}),
        choose('prep','cart','选择转运办法','购物车可以装两箱，经过货架会发出噪声。',[
          {text:'用车 · 每趟两箱 · 噪声大',flag:'trolley'},
          {text:'徒手 · 安静搬运',flag:'quietCarry',link:['guard',1]}]),
        [pack('supplyCold','fz_dump','提取冷链箱','冷链箱'),pack('supplyTool','handTruck','取出维修箱','维修箱'),pack('supplyFood','stock','搬出干粮箱','干粮箱')],
        [job('sealCold','exit','接入门厅冷源',1.8,{drop:'冷链箱',flag:'coldReady'}), job('sealTool','cart','固定维修箱',2.1,{drop:'维修箱',flag:'toolsReady'}), job('sealFood','serviceDesk','分发干粮',1.6,{drop:'干粮箱',pay:3})],
        job('routeCheck','rollup','查看货运出口',2.1,{note:'卷帘门焊死了。唯一能出去的地方还是正门。'}),
        job('address','cctvDesk','调取监控 · 查入口',0,{camera:1,clue:'车头朝南。玻璃门外的蓝车还能用。'}),
        choose('cache','rocket','分配最后一笔班费','留给明晚的物资，现场领取。',[
          {text:'加厚围裙 · 挡 2 次撞击 · 6 包',cost:6,unlock:'apron'},
          {text:'应急灯 · 提前预警 · 5 包',cost:5,unlock:'lamp'},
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
        job('counter','cctvDesk','检查危险区 · 查收银区',0,{camera:2,clue:'一号通道被封。桌下能躲，餐厅里有一只不该出现的碗。'}),
        job('learn','dining','查餐厅免单条款',1.7,{note:'餐盘上写着：掀翻那只碗，老板才会撤掉护罩。'}),
        job('lastLocker','lockerA','取回六天的凭证',1.8,{note:'把凭证装好。先找人接应，再去找老板。'}),
        choose('callHelp','paMic','从值班台呼叫支援','只有一次插播的机会。',[
          {text:'请警卫维持秩序',flag:'guardCall'},
          {text:'请维修员照亮餐厅',flag:'techCall'},
          {text:'请卸货工留条路',flag:'duckCall'}]),
        job('break','bossDesk','拒签离职单',1.35,{finale:true})
      ];break;
    }
    return tasks.map(function (t) { return Array.isArray(t) ? t : [t]; });
  }
  // 留下过凭证还不够，最后一晚要有人能拿到它。
  // A row is a barrier inside a branch. Independent branches share an entry and a join.
  // Keep the printed order as the solo route, but allow team members to split up.
  var branches = {
    1: [['ticket','basketA','basketB','change'],['tidy','delivery','chilled','tempCheck','temp','docket'],['return','returnBin']],
    2: [['shelfA'],['shelfB']],
    3: [['audit_gr_rice','audit_dr_milk','audit_sn_chips','short'],['evidence','sealA','sealB','stamp']],
    4: [['lamp','key'],['plan'],['meter']],
    5: [['stubs','receipts','tapeB'],['copy']],
    7: [['emergency','kit'],['counter','learn'],['lastLocker']]
  };
  function offers(day,rows,done,page) {
    var group=branches[day],current=rows[page];
    if(!current)return [];
    function unfinished(t){return !done[t.id];}
    if(!group||!group.some(function(ids){return ids.includes(current[0].id);}))return current.filter(unfinished);
    var result=[];
    group.forEach(function(ids){
      var batch=rows.find(function(row){return ids.includes(row[0].id)&&row.some(unfinished);});
      if(batch)result.push.apply(result,batch.filter(unfinished));
    });
    return result;
  }
  // Thermal paper found away from the normal route. Two matching ends make
  // the duplicate personnel number legible in the fifth night's recording.
  var scraps={
    2:{after:'doorTape',at:'hh_soap',where:'日用品区最外排',text:'洗洁精瓶底压着一截热敏纸。工号 067 下面还有一个小写的 a。'},
    3:{after:'stockList',at:'fr_veg',where:'生鲜岛青菜筐',text:'菜筐里的标签背面有一排指纹。签收时间 23:67，末尾好像是个 a。'},
    4:{after:'key',at:'sofa',where:'休息室沙发缝',text:'坐垫里夹着半张打卡单。被折掉的那一栏透出一个字，达。'}
  };
  function pieces(run){return [2,3,4].filter(function(d){return run.unlock['stub'+d];}).length;}
  function sideWork(d,run,n) {
    var out=[],u=run.unlock,row=scraps[d];
    if(row&&n.done[row.after]&&!u['stub'+d]){
      out.push(job('stub'+d,row.at,'对光读半张打卡纸',1.6,{optional:true,torch:true,
        unlock:'stub'+d,note:row.text}));
    }
    if((d===2&&n.done.meet||d===3&&n.done.claim||d===5&&n.done.rotation)&&!n.done.outfit){
      var gear=[];
      if(!u.softSoles)gear.push({text:'软底鞋 · 跑动声减半 · 5 包',cost:5,unlock:'softSoles',
        note:'软底鞋已经发给全班同事，跑动声只传 3 米。装货的购物车还是很响。'});
      if(!u.grip)gear.push({text:'防滑手套 · 搬放加快四分之一 · 5 包',cost:5,unlock:'grip',
        note:'全班领到防滑手套，搬放货物和处理围笼少花四分之一的时间。'});
      if(gear.length){
        gear.push({text:'这班先不领'});
        out.push(Object.assign(choose('outfit','sofa','领用劳保用品','每班限领一种，班费共用，之后几晚都能用。',gear),{optional:true}));
      }
    }
    return out;
  }
  function cartAt(now,n) {
    var home=M.stations.cart.point,elapsed=now-((n.cartReady||0)-18);
    var out=elapsed>=0&&elapsed<9,k=out?Math.min(1,elapsed/2.1):0,j=out?Math.min(1,(9-elapsed)/2.4):0;
    return {x:home[0]-.39*k*j,z:home[2]-3.05*k*(2-k)*j,yaw:out?Math.PI+.10*Math.sin(elapsed*6)*j:-.3,
      rolling:out&&elapsed<2.1};
  }
  function ending(r) {
    var f=r.flags, l=r.links;
    var first=r.proof.includes('副联'), returned=r.proof.includes('重号订单');
    if (f.silence) return {
      id:'promoted', title:'代班店长',
      text:'你收到一笔结清款。备注写着“全勤”。群里没人说话，只有你的头像换成了老板的笑脸。'
    };
    if (first && returned && f.union && f.shared && l.guard>=2) return {
      id:'daylight', title:'早班来接人了',
      text:'小票上的双份扣款，正好抵上那箱被扣的工钱。警卫开了员工通道。早班的人进来时，第一次看清了夜班所有人的脸。'
    };
    if (f.engineer && r.unlock.dario) return {
      id:'restore', title:'最后一条备份',
      text:'维修员接通了旧机器。监控里那个人终于转过身，胸牌上写着“达里奥”。屏幕上，最后一条没能签退的工号变成了灰色。'
    };
    if (f.shared && l.duck>0) return {
      id:'paid', title:'一人一张工资条',
      text:'群里的第一条回复是张签收照。接下来是第二张、第三张。最后一张来自你自己，签名时间是明天。'
    };
    return {
      id:'again', title:'还有一份交接单',
      text:'你骑出了停车场。手机里多了一份班表，第一格空着，第二格是你的名字。收银机还在响。'
    };
  }

  NS.nightBook = { scraps:scraps,pieces:pieces,sideWork:sideWork,cartAt:cartAt, price:price, offers:offers, ending: ending, titles: titles, briefs: briefs, endings: endings, schedule: schedule, circuits: circuits };
})();
