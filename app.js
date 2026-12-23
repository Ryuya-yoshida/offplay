'use strict';
const $=id=>document.getElementById(id);
const icon=name=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');const u=document.createElementNS(s.namespaceURI,'use');u.setAttribute('href','#i-'+name);s.append(u);s.setAttribute('aria-hidden','true');return s};
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
let db,items=[],page='library',listMode=false,editId=null,playURL=null,downloadController=null,toastTimer=null;
const urls=[];
function toast(msg,error=false){const t=$('toast');t.textContent=msg;t.hidden=false;t.className=error?'error':'';clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,4800)}
function bytes(n){return n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(0)+' KB':n+' B'}
function duration(s){if(!Number.isFinite(s)||s<0)return '';const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=Math.floor(s%60);return (h?h+':':'')+String(m).padStart(h?2:1,'0')+':'+String(sec).padStart(2,'0')}
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('offplay-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('videos',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
function tx(mode,task){return new Promise((resolve,reject)=>{if(!db){reject(Error('保存領域を利用できません'));return}const t=db.transaction('videos',mode),r=task(t.objectStore('videos'));t.oncomplete=()=>resolve(r.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)})}
async function reload(){items=await tx('readonly',s=>s.getAll());render()}
function switchPage(next){if(!['library','add','settings'].includes(next))return;page=next;for(const n of ['library','add','settings'])$(n).hidden=n!==page;document.querySelectorAll('[data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===page);if(b.closest('nav')){if(b.dataset.page===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}});window.scrollTo(0,0);document.title='OFFPLAY — '+({library:'マイライブラリ',add:'動画を追加',settings:'設定'})[page]}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>switchPage(b.dataset.page)));
function emptyState(searched){const o=el('div','empty'),i=el('span','empty-icon');i.append(icon('film'));o.append(i,el('h3','',searched?'動画が見つかりません':'まだ動画がありません'),el('p','',searched?'別のキーワードで検索してください。':'動画を追加して、オフラインで楽しみましょう。'));if(!searched){const b=el('button','primary');b.append(icon('plus'),document.createTextNode('動画を追加'));b.onclick=()=>switchPage('add');o.append(b)}return o}
function render(){
 for(const u of urls.splice(0))URL.revokeObjectURL(u);
 $('count').replaceChildren(document.createTextNode(items.length),el('span','',' 本'));
 $('size').textContent=bytes(items.reduce((n,v)=>n+v.blob.size,0));
 const q=$('search').value.trim().toLocaleLowerCase(),sort=$('sort').value;
 const visible=items.filter(v=>v.name.toLocaleLowerCase().includes(q)).sort((a,b)=>sort==='old'?a.date-b.date:sort==='title'?a.name.localeCompare(b.name,'ja'):sort==='size'?b.blob.size-a.blob.size:b.date-a.date);
 const c=$('collection');c.classList.toggle('list',listMode);c.replaceChildren();
 if(!visible.length){c.append(emptyState(items.length>0));return}
 for(const v of visible){
 const card=el('article','video-card'),thumb=el('button','thumb');thumb.setAttribute('aria-label',v.name+'を再生');thumb.onclick=()=>play(v);
 if(v.thumbnail){const img=el('img');const u=URL.createObjectURL(v.thumbnail);urls.push(u);img.src=u;img.alt='';thumb.append(img)}else thumb.append(icon('film'));
 const bubble=el('span','play-bubble');bubble.append(icon('play'));thumb.append(bubble);if(Number.isFinite(v.duration))thumb.append(el('span','duration',duration(v.duration)));
 const info=el('div','video-info'),left=el('div');left.append(el('div','video-title',v.name),el('div','video-meta',bytes(v.blob.size)+' · '+new Date(v.date).toLocaleDateString('ja-JP')));const more=el('button','iconbtn');more.append(icon('more'));more.setAttribute('aria-label',v.name+'の管理');more.onclick=()=>edit(v);info.append(left,more);card.append(thumb,info);c.append(card)
 }
}
$('search').oninput=render;$('sort').onchange=render;
function setView(list){listMode=list;$('gridView').classList.toggle('selected',!list);$('listView').classList.toggle('selected',list);$('gridView').setAttribute('aria-pressed',String(!list));$('listView').setAttribute('aria-pressed',String(list));render()}
$('gridView').onclick=()=>setView(false);$('listView').onclick=()=>setView(true);
function metadata(blob){return new Promise(resolve=>{const v=document.createElement('video'),url=URL.createObjectURL(blob);let done=false;const finish=(thumbnail=null)=>{if(done)return;done=true;clearTimeout(timer);const d=Number.isFinite(v.duration)?v.duration:null;v.removeAttribute('src');v.load();URL.revokeObjectURL(url);resolve({thumbnail,duration:d})};const timer=setTimeout(()=>finish(),3500);v.muted=true;v.playsInline=true;v.preload='auto';v.onloadeddata=()=>{try{const c=document.createElement('canvas');c.width=320;c.height=Math.max(1,Math.round(320*v.videoHeight/v.videoWidth));c.getContext('2d').drawImage(v,0,0,c.width,c.height);c.toBlob(b=>finish(b),'image/jpeg',.77)}catch{finish()}};v.onerror=()=>finish();v.src=url})}
async function add(blob,name){if(!blob.size)throw Error('空の動画ファイルです。');if(!db)throw Error('ローカル保存領域を開けません。');const m=await metadata(blob);const record={id:crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random(),name:name.replace(/\.(mp4|mov|webm|m4v)$/i,'')||'動画',blob,date:Date.now(),...m};await tx('readwrite',s=>s.put(record));await reload()}
$('fileButton').onclick=$('quickImport').onclick=()=>$('file').click();
$('file').onchange=async e=>{const files=Array.from(e.target.files);e.target.value='';let n=0;for(const f of files){try{toast('保存中：'+f.name);await add(f,f.name);n++}catch(err){toast('保存できませんでした。容量・ファイル形式を確認してください。',true)}}if(n){switchPage('library');toast(n+'本の動画を保存しました。')}};
function isYouTube(host){return /(^|\.)(youtube\.com|youtu\.be|googlevideo\.com|youtube-nocookie\.com)$/.test(host)}
$('urlForm').onsubmit=async e=>{e.preventDefault();let url;try{url=new URL($('url').value);if(url.protocol!=='https:')throw Error()}catch{toast('HTTPSの動画URLを入力してください。',true);return}if(isYouTube(url.hostname)){toast('YouTubeの視聴ページから直接保存する機能には対応していません。',true);return}
 downloadController=new AbortController();$('download').disabled=true;$('cancelDownload').hidden=false;$('progress').hidden=false;$('bar').removeAttribute('value');$('progressText').textContent='取得中…';
 try{const r=await fetch(url.href,{credentials:'omit',referrerPolicy:'no-referrer',signal:downloadController.signal});if(!r.ok||isYouTube(new URL(r.url).hostname))throw Error();const type=(r.headers.get('Content-Type')||'').split(';')[0];const path=new URL(r.url).pathname;if(!type.startsWith('video/')&&!(type==='application/octet-stream'&&/\.(mp4|mov|webm|m4v)$/i.test(path)))throw Error();const len=Number(r.headers.get('Content-Length'));let blob;if(r.body){const reader=r.body.getReader(),parts=[];let received=0;while(true){const {done,value}=await reader.read();if(done)break;parts.push(value);received+=value.byteLength;if(len)$('bar').value=Math.min(100,received/len*100);$('progressText').textContent=bytes(received)+(len?' / '+bytes(len):'')}blob=new Blob(parts,{type:type.startsWith('video/')?type:'video/mp4'})}else blob=await r.blob();$('progressText').textContent='端末内に保存中…';const name=decodeURIComponent(path.split('/').pop()||'動画');await add(blob,name);$('url').value='';switchPage('library');toast('動画を端末に保存しました。')}catch(err){toast(err.name==='AbortError'?'保存をキャンセルしました。':'取得できません。配信元が直接保存を許可しているか確認してください。',err.name!=='AbortError')}finally{downloadController=null;$('download').disabled=false;$('cancelDownload').hidden=true;$('progress').hidden=true}
};
$('cancelDownload').onclick=()=>downloadController?.abort();
function play(v){if(playURL)URL.revokeObjectURL(playURL);playURL=URL.createObjectURL(v.blob);$('playerTitle').textContent=v.name;$('playerMeta').textContent=bytes(v.blob.size)+' · 端末内に保存済み';$('video').src=playURL;$('player').showModal();$('video').play().catch(()=>{})}
$('closePlayer').onclick=()=>$('player').close();$('player').addEventListener('close',()=>{$('video').pause();$('video').removeAttribute('src');$('video').load();if(playURL)URL.revokeObjectURL(playURL);playURL=null});$('video').onerror=()=>{if($('player').open)toast('この端末では動画形式を再生できない場合があります。',true)};
function edit(v){editId=v.id;$('editName').value=v.name;$('editDialog').showModal()}
$('closeEdit').onclick=()=>$('editDialog').close();
$('editForm').onsubmit=async e=>{e.preventDefault();const v=items.find(i=>i.id===editId);if(!v)return;const name=$('editName').value.trim();if(!name){toast('動画名を入力してください。',true);return}try{await tx('readwrite',s=>s.put({...v,name}));await reload();$('editDialog').close();toast('動画名を変更しました。')}catch{toast('変更を保存できませんでした。',true)}};
$('delete').onclick=async()=>{const v=items.find(i=>i.id===editId);if(!v||!confirm('「'+v.name+'」を削除しますか？'))return;try{await tx('readwrite',s=>s.delete(v.id));await reload();$('editDialog').close();toast('動画を削除しました。')}catch{toast('削除できませんでした。',true)}};
$('export').onclick=()=>{const v=items.find(i=>i.id===editId);if(!v)return;const a=el('a');const u=URL.createObjectURL(v.blob);a.href=u;a.download=v.name+({ 'video/quicktime':'.mov','video/webm':'.webm','video/x-m4v':'.m4v'}[v.blob.type]||'.mp4');document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)};
function net(){$('netStatus').textContent=navigator.onLine?'オンライン':'オフライン'}
window.addEventListener('online',net);window.addEventListener('offline',net);net();
(async()=>{try{db=await openDB();await reload();if(navigator.storage?.persist)await navigator.storage.persist().catch(()=>false)}catch{toast('端末内ストレージを開けません。通常のSafariで開いてください。',true);render()}})();
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('swStatus').textContent='準備完了'}).catch(()=>{$('swStatus').textContent='未準備'})}else $('swStatus').textContent='未対応';
