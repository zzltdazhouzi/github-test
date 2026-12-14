/* 可交互的秤、配电面板和工号锁。只保留未提交的本地输入，结果由主机按当前工单复核。 */
(function () {
  'use strict';
  var NS=window.NS;
  function check(task,value) {
    if(!Number.isInteger(value)||value<0)return false;
    if(task.panel==='scale')return value===task.grams;
    if(task.panel==='safe')return value===task.pin;
    if(task.panel==='relay')return value===7;
    return false;
  }
  function terminal(els,audio) {
    var t=null,num=0,digits='';
    function view() {
      var row=els('shift-options'),hint=els('shift-keys'),q=els('shift-question');
      row.replaceChildren();
      var read=document.createElement('output');
      read.id='shift-screen';
      read.className=t.panel;
      row.appendChild(read);
      if(t.panel==='scale') {
        q.textContent=t.question+'　目标净重 '+t.grams+' 克';
        read.textContent=(num/1000).toFixed(3)+' kg';
        hint.textContent='1 / 2　减 / 加 100 克　　 3 / 4　减 / 加 25 克　　空格 打印　 E 退出';
      } else if(t.panel==='relay'){
        q.textContent='把三盏指示灯都点亮。每次会同时翻转按键下方标出的灯。';
        ['①②','①②③','②③'].forEach(function(w,i){
          var sw=document.createElement('span');sw.className=(num&(1<<i))?'on':'off';
          sw.textContent=(i+1)+'　'+(sw.className==='on'?'亮':'灭')+'\n'+w;read.appendChild(sw);
        });
        hint.textContent='1 / 2 / 3 切换线路　　空格 合闸　　E 退出';
      } else {
        q.textContent=t.question;
        read.textContent=digits.padEnd(4,'–').split('').join(' ');
        hint.textContent='数字键输入　　退格 删除　　空格 确认　　E 退出';
      }
      read.dataset.value=num;
    }
    return {
      open:function(task){t=task;digits='';num=t.start||0;view();},
      input:function(code,finish) {
        var i=/^(Digit|Numpad)[0-9]$/.test(code)?+code.slice(-1):-1;
        if(code==='Space'||code==='Enter'){
          finish(t.panel==='safe'&&digits.length!==4?-1:num);return;
        }
        if(t.panel==='scale'&&i>=1&&i<=4)num=Math.min(2500,Math.max(0,num+[0,-100,100,-25,25][i]));
        if(t.panel==='relay'&&i>=1&&i<=3)num^=[0,3,7,6][i];
        if(t.panel==='safe'){
          if(code==='Backspace')digits=digits.slice(0,-1);
          if(i>=0&&digits.length<4)digits+=i;
          num=Number(digits);
        }
        audio.click();view();
      }
    };
  }
  NS.terminals={create:terminal,check:check};
})();
