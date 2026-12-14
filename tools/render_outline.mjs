// Purposefully small renderer for the headings, lists and tables maintained in GAME_DESIGN_OUTLINE.md.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir=new URL('../docs/',import.meta.url);
const raw=readFileSync(new URL('GAME_DESIGN_OUTLINE.md',dir),'utf8').trim().replaceAll('\r','');
const clean=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\x60([^\x60]+)\x60/g,'<code>$1</code>');
const sections=raw.split('\n## ').slice(1);
const links=[];
function block(s){
  if(s.startsWith('|')){
    const rows=s.split('\n').map(r=>r.slice(1,-1).split('|').map(c=>clean(c.trim())));
    const row=(r,tag)=>'<tr>'+r.map(c=>'<'+tag+'>'+c+'</'+tag+'>').join('')+'</tr>';
    assert(rows.length>=3&&rows.every(r=>r.length===rows[0].length));
    return '<table><thead>'+row(rows[0],'th')+'</thead><tbody>'+rows.slice(2).map(r=>row(r,'td')).join('\n')+'</tbody></table>';
  }
  if(s.startsWith('- '))return '<ul>'+s.split('\n').map(t=>'<li>'+clean(t.slice(2))+'</li>').join('\n')+'</ul>';
  return '<p>'+clean(s)+'</p>';
}
const html=sections.map((s,i)=>{
  const [title,...parts]=s.trim().split(/\n\n+/);
  links.push('<a href="#s'+i+'">'+clean(title)+'</a>');
  return '<section id="s'+i+'"><h2>'+clean(title)+'</h2>\n'+parts.map(block).join('\n')+'</section>';
}).join('\n');
assert.equal(links.length,8);
const style=[
  '*{box-sizing:border-box}body{margin:0;background:#f4f1e6;color:#192f2b;font:16px/1.85 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif}',
  'header{background:#143b35;color:#faf3db;border-bottom:7px solid #d9a649}header div,main,footer{max-width:1140px;margin:auto;padding:34px 4vw}',
  'header div:after{display:block;content:"";height:18px;width:100px;background:repeating-linear-gradient(90deg,#eee6cd 0 1px,transparent 1px 4px,#eee6cd 4px 7px,transparent 7px 9px);margin-top:24px}',
  'h1{font:900 clamp(2rem,5.2vw,4rem)/1.27 "Microsoft YaHei UI",sans-serif;margin:.25em 0}header b{color:#ecbb61;letter-spacing:3px}header p{margin:0;color:#d2e8da}',
  'main{display:grid;grid-template-columns:205px minmax(0,1fr);gap:4.5vw}nav{position:sticky;top:20px;height:max-content}a{display:block;color:#215248;padding:8px 0;font-size:14px;text-decoration:none;border-bottom:1px dashed #95a399}a:hover,a:focus{color:#a03421;text-decoration:underline}',
  'section{padding:8px 0 22px;scroll-margin-top:8px}h2{margin:0 0 .9em;color:#164b43;font-size:23px;border-top:2px solid #235749;padding-top:12px}p{margin:.7em 0}ul{padding-left:21px}li{margin:.8em 0}li::marker,strong{color:#963e2a}',
  'table{border-collapse:collapse;width:100%;font-size:15px;line-height:1.75}th,td{padding:12px 14px;border-bottom:1px solid #b8bcb1;text-align:left;vertical-align:top}th{background:#205447;color:#fffbe7}td:first-child{width:22%;font-weight:700}tr:nth-child(even){background:#e8e7d9}tr:hover{background:#eee2c8}code{overflow-wrap:anywhere}',
  'footer{border-top:1px dashed #68766f;font-size:13px}footer a{display:inline} @media(max-width:820px){main{display:block}nav{position:relative;top:0;display:grid;grid-template-columns:1fr 1fr;gap:3px 16px;margin-bottom:28px}th,td{padding:8px;font-size:14px}}',
  '@media print{nav{display:none}body,header,th{background:#fff;color:#111}main{display:block;padding:0}header b,header p{color:#222}h2{break-after:avoid}tr,li{break-inside:avoid}table{font-size:12px}}'
].join('\n');
const page='<!doctype html>\n<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>67超市 · 七夜异变　玩法大纲</title><style>'+style+'</style><header id="top"><div><b>67 超市　/　值班手册　V6.0</b><h1>夜班 · 七夜异变</h1><p>剧情与玩法大纲　｜　含线索、店长战和结局剧透</p></div></header><main><nav aria-label="目录">'+links.join('\n')+'</nav><article>'+html+'</article></main><footer>67 超市　/　营业终了　06:00　　<a href="#top">回到页首 ↑</a></footer></html>\n';
const out=new URL('夜班67超市_剧情与玩法大纲.html',dir);
if(process.argv.includes('--check'))assert.equal(readFileSync(out,'utf8').replaceAll('\r',''),page,'regenerate with node tools/render_outline.mjs');
else writeFileSync(out,page);
console.log('OK  '+links.length+' printable sections and '+page.match(/<table>/g).length+' tables');
