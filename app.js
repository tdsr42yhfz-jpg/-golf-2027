'use strict';
const $ = id => document.getElementById(id);
const ranks = ['大吉','中吉','小吉','吉'];
const topics = ['総合運','健康運','金運','ゴルフ運','ラッキーカラー','ラッキーアイテム'];
const initialStock = [10,20,30,30];
const presets = [[25,30,25,15],initialStock,[5,10,20,35]].map(normalizeWeights);
const defaults = {
  volume:60, weights:presets[1], messages:initialFortunes(),
  eventName:'新春ゴルフおみくじ', storeName:'', prizesEnabled:false, sounds:true, motion:true, seconds:0, theme:'light',
  stock:ranks.map((rank,i)=>({name:rank+'賞',initial:initialStock[i],left:initialStock[i],won:0}))
};
const key='golf2027:'+new URL('.',location.href).pathname;
const configKey=key+'settings', historyKey=key+'history', legacyKey=key+'event-v2', stateKey=key+'event-v3';
const copy=value=>JSON.parse(JSON.stringify(value));
let config=copy(defaults),records=[],last=[],snapshot=null,muted=false,busy=false;
function warn(message) {
  $('alert').textContent=message;
  $('alert').hidden=!message;
}
// 旧版には景品名がないため、在庫には運勢別の仮称、履歴には当時の数量を残す。
function migratePrizes(state) {
  const {balls,stock,...settings}=state.config;
  state.config={...settings,prizesEnabled:balls,stock:stock.slice(0,ranks.length).map(({initial,left,won},i)=>
    ({name:defaults.stock[i].name,initial,left,won}))};
  for (const row of state.records) row[2]=row[2] ? '旧景品（'+row[2]+'）' : '';
}
// 新版の最初の保存までは旧版を読み取り専用で参照する。
function savedState() {
  return localStorage.getItem(stateKey) ?? localStorage.getItem(legacyKey);
}
function load() {
  const raw=savedState();
  let migrate=false;
  if (raw!==null) {
    const state=JSON.parse(raw);
    if ('balls' in state.config) migratePrizes(state);
    config=state.config; records=state.records; last=state.last || [];
    if ([config.weights,config.messages,config.stock,last].some(list=>list.length>ranks.length)) {
      config.weights=normalizeWeights(config.weights);
      config.messages=config.messages.slice(0,ranks.length);
      config.stock=config.stock.slice(0,ranks.length);
      last=last.slice(0,ranks.length);
      migrate=true;
    }
  } else {
    const old=JSON.parse(localStorage.getItem(configKey));
    config=copy(defaults);
    if (old) {
      config.volume=old.volume;
      config.weights=normalizeWeights(old.weights);
      old.messages.slice(0,ranks.length).forEach(([golf,money,health],i)=>{
        config.messages[i][0].splice(1,3,health,money,golf);
      });
    }
    records=JSON.parse(localStorage.getItem(historyKey))||[];
    migrate=!!old || records.length>0;
    last=[];
  }
  snapshot=raw;
  // 旧履歴の運勢番号は書き換えず、設定と直前の文章だけを一度移行する。
  if (migrate) persistState(config,records,last);
}
function persistState(next,history,previous) {
  if (savedState()!==snapshot) throw Error('別画面で更新されました。開き直してください。');
  const raw=JSON.stringify({config:next,records:history,last:previous});
  localStorage.setItem(stateKey,raw);
  snapshot=raw; config=next; records=history; last=previous;
}
try { load(); } catch { warn('保存設定を確認してください。データを読み込めません。'); }

// 最大剰余法で整数％に丸め、同率の端数は表示順に配る。
function split(weights,total,eligible) {
  const sum=eligible.reduce((n,i)=>n+weights[i],0);
  const parts=weights.map(()=>0);
  const rest=eligible.map(i=>{
    const exact=sum ? total*weights[i]/sum : total/eligible.length;
    parts[i]=Math.floor(exact);
    return {i,fraction:exact-parts[i]};
  }).sort((a,b)=>b.fraction-a.fraction);
  const left=total-parts.reduce((a,b)=>a+b,0);
  rest.slice(0,left).forEach(({i})=>parts[i]++);
  return parts;
}
function normalizeWeights(weights) {
  return split(weights.slice(0,ranks.length),100,ranks.map((_,i)=>i));
}
function redistribute(weights,i,value) {
  const result=split(weights,100-value,ranks.map((_,j)=>j).filter(j=>j!==i));
  result[i]=value;
  return result;
}
function available(c) {
  return ranks.map((_,i)=>i).filter(i=>!c.prizesEnabled || c.stock[i].left>0);
}
function chances(c) {
  const ids=available(c);
  const sum=ids.reduce((n,i)=>n+c.weights[i],0);
  return ranks.map((_,i)=>ids.includes(i) ? (sum ? c.weights[i]/sum : 1/ids.length) : 0);
}
function choose(weights,random=Math.random()) {
  let point=random*weights.reduce((a,b)=>a+b,0);
  for (let i=0;i<weights.length;i++) if ((point-=weights[i])<0) return i;
  for (let i=weights.length-1;i>=0;i--) if (weights[i]>0) return i;
  return -1;
}
let offline = 'オフライン準備中';
function statusText(message) {
  offline = message;
  $('status').textContent = offline;
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg => {
    reg.installing?.addEventListener('statechange', e => {
      if (e.target.state === 'redundant' && !reg.active) statusText('オフライン準備失敗・通信を確認して再読み込みしてください');
    });
    return navigator.serviceWorker.ready;
  }).then(() => statusText('オフライン利用可能')).catch(() => statusText('オフライン準備失敗・通信を確認してください'));
} else statusText('オフライン未対応・HTTPSで開いてください');

// 抽選アニメーションと発表の鈴は同じ時間を基準にする。
const DRAW_MS = 2470;
let audio, currentMix;

function stopSound() {
  if (!currentMix) return;
  currentMix.gain.setTargetAtTime(0, audio.currentTime, .008);
  currentMix = null;
}

// 入力は Web Audio の発振器と、端末で作る短いノイズのみ。
function shrineSound(ctx, volume, effect, animate = true) {
  const mix = ctx.createGain();
  mix.gain.value = volume / 100;
  mix.connect(ctx.destination);
  const room = ctx.createGain();
  room.connect(mix);
  // 直接音に、木の社殿を想定した淡い反射音を加える。
  const wall = ctx.createBiquadFilter();
  wall.frequency.value = 3400;
  room.connect(wall);
  for (const [seconds, level] of [[.037,.12],[.071,.075],[.129,.043]]) {
    const delay = ctx.createDelay();
    delay.delayTime.value = seconds;
    const echo = ctx.createGain();
    echo.gain.value = level;
    wall.connect(delay).connect(echo).connect(mix);
  }

  const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate*.16), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i=0; i<data.length; i++) data[i] = Math.random()*2-1;
  const start = ctx.currentTime + .012;
  function strike(source, output, time, peak, length, attack) {
    const t = start + time;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(peak,t+attack);
    env.gain.exponentialRampToValueAtTime(peak*.001,t+length);
    output.connect(env).connect(room);
    source.start(t);
    source.stop(t+length+.002);
  }
  function tone(time,hz,peak,length,bend=1,attack=.002) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(hz*bend,start+time);
    if (bend!==1) osc.frequency.setTargetAtTime(hz,start+time,.024);
    strike(osc,osc,time,peak,length,attack);
  }
  function rustle(time,hz,peak,length) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = hz;
    band.Q.value = .9;
    src.connect(band);
    strike(src,band,time,peak,length,.001);
  }

  // 箱が切り返すたびに、筒の共鳴と竹のくじ棒がずれて当たる音を重ねる。
  function shake(t, strength) {
    rustle(t,1350,.082*strength,.142);
    tone(t+.023,390,.115*strength,.107,1.08);
    for (const offset of [.009,.026,.035,.057,.075]) {
      const hit = t+offset+Math.random()*.005;
      const f = 710+Math.random()*570;
      const v = strength*(.55+Math.random()*.45);
      tone(hit,f,.12*v,.055,1.04,.0008);
      tone(hit,f*2.38,.045*v,.032);
      rustle(hit,3100,.113*v,.022);
    }
  }
  // 太鼓の張りが打撃直後に緩む音。小型スピーカー用に胴の中域も残す。
  function taiko(t, v) {
    tone(t,95,.245*v,.74,1.74,.005);
    tone(t,155,.15*v,.48,1.36);
    tone(t,212,.09*v,.34,1.21);
    tone(t,327,.047*v,.18,1.08);
    rustle(t,740,.205*v,.11);
  }
  // 鈴のわずかなうなりと、高い金属音から先に消える余韻。
  function suzu(t, f, v) {
    rustle(t,5100,.066*v,.046);
    tone(t,f,.115*v,2.24,1,.006);
    tone(t,f+3.1,.048*v,1.63);
    tone(t,f*1.509,.067*v,1.33);
    tone(t,f*2.71,.039*v,.81);
    tone(t,f*3.94,.017*v,.46);
  }
  function koto(t, f, v) {
    rustle(t,2350,.081*v,.052);
    tone(t,f,.126*v,1.36,1.015);
    tone(t,f*2.002,.071*v,.68);
    tone(t,f*3.011,.044*v,.43);
    tone(t,f*5.03,.018*v,.23);
  }
  const preview = effect === 'preview' || !animate;
  if (!preview) {
    [.93,.62,.85,.58,1,.73,.83,.48].forEach((v,i)=>shake(.16*i,v));
    taiko(.24,.72);
    taiko(.87,.51);
    taiko(1.24,.84);
    // 一本の棒が縁を擦って止まる音。
    [1.42,1.52,1.62,1.71].forEach(t=>rustle(t,1550,.048,.14));
    tone(1.92,745,.12,.12);
    tone(1.935,1290,.063,.075);
  }
  const end = preview ? 0 : DRAW_MS/1000;
  suzu(end,1174.66,1);
  suzu(end+.072,1760,.51);
  suzu(end+.174,1174.66,.46);
  if (effect === '大吉') {
    // 大吉だけ、律音階の箏を駆け上がり、高い鈴で結ぶ。
    [293.66,329.63,392,440,493.88,587.33,880].forEach((f,i)=>
      koto(end+.18+i*.107,f,i===6 ? 1 : .78));
    suzu(end+.89,2349.32,.42);
  }
  return mix;
}

function play(volume, effect = 'preview',animate=true) {
  try {
    stopSound();
    if (!volume) return;
    // Safariの再生許可を得るため、タップの処理中に開始・再開し、発音を予約する。
    if (!audio || audio.state === 'closed') {
      audio = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audio.state !== 'running') audio.resume().catch(() => {});
    currentMix = shrineSound(audio,volume,effect,animate);
  } catch { /* 音声非対応でも抽選を続ける */ }
}
function updateSound() {
  $('sound').setAttribute('aria-pressed',String(muted || !config.volume || !config.sounds));
}
$('sound').onclick=()=>{
  if (busy) return;
  if (!config.volume || !config.sounds) return openAdmin();
  muted=!muted;
  updateSound();
  if (muted) stopSound();
  else play(config.volume);
};
const systemDark=matchMedia('(prefers-color-scheme:dark)');
function appearance(c) {
  const dark=c.theme==='dark'||(c.theme==='auto'&&systemDark.matches);
  document.documentElement.classList.toggle('dark',dark);
  $('title').replaceChildren();
  const accent=document.createElement('span');
  const title=Array.from(c.eventName);
  accent.textContent=title.slice(0,2).join('');
  $('title').append(accent,title.slice(2).join(''));
  $('title').style.setProperty('--title-scale',Math.min(1,9/c.eventName.length));
  $('shop').textContent=c.storeName;
  $('resultTitle').textContent=c.eventName;
  $('resultStore').textContent=c.storeName;
  document.title=c.eventName;
  const sold=!available(c).length;
  $('draw').disabled=busy||sold;
  $('draw').setAttribute('aria-label',sold?'抽選終了':'おみくじ箱をタップして抽選');
  $('home').classList.toggle('sold',sold);
  $('prompt').textContent=sold?'抽選終了':'箱をタップして抽選';
  updateSound();
}
appearance(config);
systemDark.addEventListener('change',()=>{ if(!busy) appearance(config); });
window.addEventListener('storage',e=>{
  if ((e.key===stateKey || e.key===legacyKey) && !busy && !$('panel').open) { load(); appearance(config); }
});
let autoTimer,unlockTimer,confettiTimer,returning=false,canFade=true;
function scatter() {
  for(let i=0;i<38;i++) {
    const piece=document.createElement('i');
    piece.style.cssText='left:'+Math.random()*96+'%;background:'+
      ['#c99123','#e54a29','#ffda72'][i%3]+';animation-delay:'+Math.random()*1.5+'s';
    $('confetti').append(piece);
  }
  confettiTimer=setTimeout(()=>$('confetti').replaceChildren(),4600);
}
async function goHome() {
  const background=$('backdrop'),card=$('result'),home=$('home');
  if (returning || card.hidden) return;
  returning=true;
  clearTimeout(unlockTimer); clearTimeout(autoTimer); clearTimeout(confettiTimer);
  background.disabled=true;
  if (canFade) await Promise.all([card,$('confetti')].map(element=>
    element.animate([{opacity:1},{opacity:0}],{duration:320,easing:'ease-in'}).finished));
  card.hidden=background.hidden=true;
  $('confetti').replaceChildren();
  home.classList.remove('busy');
  try { load(); } catch { warn('端末の保存設定を確認してください。'); }
  appearance(config);
  home.inert=true;
  home.hidden=false;
  if (canFade) await home.animate([{opacity:0},{opacity:1}],{duration:420,easing:'ease-out'}).finished;
  home.inert=false;
  busy=returning=false;
  appearance(config);
}
$('backdrop').onclick=()=>{if (!$('backdrop').hidden) goHome();};
function reveal(c,index,pattern,trial) {
  $('rank').textContent=ranks[index];
  $('trialMark').hidden=!trial;
  $('prize').hidden=!c.prizesEnabled;
  $('prize').textContent=c.prizesEnabled?c.stock[index].name:'';
  $('fortunes').replaceChildren();
  topics.forEach((topic,i)=>{
    const row=document.createElement('div');
    row.innerHTML='<dt>'+topic+'</dt><dd></dd>';
    row.lastChild.textContent=pattern[i];
    $('fortunes').append(row);
  });
  $('home').hidden=true;
  $('result').hidden=false;
  $('result').scrollTop=0;
  $('result').classList.toggle('instant',!canFade);
  if (canFade) scatter();
  $('returnHint').textContent='画面の余白をタップして戻る'+(c.seconds?'　／　'+c.seconds+'秒で自動復帰':'');
  unlockTimer=setTimeout(()=>{
    $('backdrop').disabled=false;
    $('backdrop').hidden=false;
  },3000);
  if (c.seconds) autoTimer=setTimeout(goHome,c.seconds*1000);
}
let testLast=[];
function draw(testConfig=null) {
  if (busy || $('panel').open || $('pinDialog').open) return;
  busy=true;
  const trial=!!testConfig;
  try {
    if (!trial) load();
    const c=testConfig || config;
    const index=choose(chances(c));
    if (index<0) { busy=false; appearance(config); return; }
    const pool=c.messages[index], previous=trial?testLast:last;
    const choices=pool.filter(row=>JSON.stringify(row)!==previous[index]);
    const pattern=choices[Math.floor(Math.random()*choices.length)] || pool[0];
    const nextLast=previous.slice();
    nextLast[index]=JSON.stringify(pattern);
    if (trial) testLast=nextLast;
    else {
      const next=copy(c);
      const prize=next.stock[index];
      if (c.prizesEnabled) { prize.left--; prize.won++; }
      persistState(next,records.concat([[Date.now(),index,c.prizesEnabled?prize.name:'',pool.indexOf(pattern)+1]]),nextLast);
    }
    warn('');
    appearance(c);
    canFade=c.motion && !matchMedia('(prefers-reduced-motion:reduce)').matches;
    play(c.sounds && !muted ? c.volume : 0,ranks[index],canFade);
    if (canFade) {
      $('home').classList.add('busy');
      $('prompt').textContent=trial?'テスト抽選中…':'抽選中…';
      setTimeout(()=>reveal(c,index,pattern,trial),DRAW_MS);
    } else reveal(c,index,pattern,trial);
  } catch (e) {
    busy=false;
    appearance(config);
    warn('抽選を中止しました。保存容量や他のタブを確認してください。');
  }
}
$('draw').onclick=()=>draw();
// PIN確認後のみ下書きを操作する。テストから戻った時も再認証する。
let draft,editorRank=0,editorIndex=0,resumeDraft=null,sectionIndex=0;
const pages=Array.from($('workspace').children);
const sections=Array.from($('sections').children);
const fields=['prizesEnabled','sounds','motion','volume','seconds','theme','eventName','storeName'];
const stockKeys=['initial','left','won'];
const stockLabels=['初期在庫','残り在庫','当選済み'];
function intValue(value,max=99999,min=0) {
  return Math.min(max,Math.max(min,Math.round(Number(value)||0)));
}
function button(text,action) {
  const b=document.createElement('button');
  b.textContent=text;
  b.onclick=action;
  return b;
}
function selectSection(i) {
  sectionIndex=i;
  sections.forEach((b,j)=>{
    b.setAttribute('aria-pressed',String(i===j));
    pages[j].hidden=i!==j;
  });
  $('workspace').scrollTop=0;
  $('error').textContent='';
  refreshNumbers();
}
sections.forEach((b,i)=>b.onclick=()=>selectSection(i));
function numeric(label,max=99999,min=0) {
  const input=document.createElement('input');
  Object.assign(input,{type:'number',inputMode:'numeric',min,max});
  input.setAttribute('aria-label',label);
  return input;
}
const weights=[],counters=[],prizeNames=[];
ranks.forEach((rank,i)=>{
  const row=document.createElement('div');
  row.innerHTML='<b>'+rank+'</b><input type="range" min="0" max="100" aria-label="'+rank+'のスライダー">';
  const slider=row.lastChild, number=numeric(rank+'の確率',100), actual=document.createElement('small');
  row.append(number,'％',actual);
  $('weights').append(row);
  weights.push({slider,number,actual});
  // 同じつまみを動かす間は元の比率を保持し、丸め誤差の累積を防ぐ。
  let base;
  for (const control of [slider,number]) {
    control.oninput=()=>{
      base ||= draft.weights.slice();
      const value=intValue(control.value,100);
      draft.weights=redistribute(base,i,value);
      refreshNumbers(control.value===''?control:null);
    };
    control.onchange=control.onblur=()=>{ base=null; refreshNumbers(); };
  }
  const group=document.createElement('div');
  group.className='stockRow';
  group.setAttribute('role','group');
  group.setAttribute('aria-label',rank);
  group.innerHTML='<b>'+rank+'</b>';
  // 一覧では長い名前を折り返し、タップすると通常のテキスト欄で編集する。
  const field=document.createElement('label');
  field.className='prizeName';
  const name=document.createElement('input');
  Object.assign(name,{type:'text',placeholder:'景品名を入力',enterKeyHint:'done'});
  name.setAttribute('aria-label',rank+'の景品名');
  name.oninput=()=>{
    draft.stock[i].name=name.value;
    field.dataset.name=name.value;
  };
  name.onblur=()=>{
    draft.stock[i].name=name.value.trim();
    field.dataset.name=name.value=draft.stock[i].name;
  };
  field.append(name);
  prizeNames.push(name);
  group.append(field);
  counters.push(stockKeys.map((key,j)=>{
    const cell=document.createElement('div');
    const label=rank+stockLabels[j];
    const input=numeric(label);
    const adjust=step=>{
      draft.stock[i][key]=intValue(draft.stock[i][key]+step);
      refreshNumbers();
    };
    const minus=button('−',()=>adjust(-1)),plus=button('＋',()=>adjust(1));
    minus.setAttribute('aria-label',label+'を減らす');
    plus.setAttribute('aria-label',label+'を増やす');
    input.oninput=()=>{
      draft.stock[i][key]=intValue(input.value);
      refreshNumbers(input.value===''?input:null);
    };
    input.onblur=()=>refreshNumbers();
    cell.innerHTML='<small>'+stockLabels[j]+'</small>';
    cell.append(minus,input,plus);
    group.append(cell);
    return {input,minus,plus};
  }));
  $('stockGrid').append(group);
});
function refreshNumbers(skip) {
  const actual=chances(draft);
  weights.forEach(({slider,number,actual:label},i)=>{
    slider.value=draft.weights[i];
    if (number!==skip) number.value=draft.weights[i];
    label.textContent=draft.prizesEnabled && !draft.stock[i].left ? '終了' : '実効 '+ +(actual[i]*100).toFixed(2)+'%';
    counters[i].forEach(({input,minus,plus},j)=>{
      const value=draft.stock[i][stockKeys[j]];
      if (input!==skip) input.value=value;
      minus.disabled=value===0;
      plus.disabled=value===Number(input.max);
    });
    prizeNames[i].closest('.stockRow').classList.toggle('empty',!draft.stock[i].left);
  });
  $('total').textContent='合計 '+draft.weights.reduce((a,b)=>a+b)+'％';
  const active=available(draft);
  $('stockNote').textContent=!draft.prizesEnabled?'運勢のみ表示し、在庫を消費しません。':
    !active.length?'全景品の抽選終了。景品を補充してください。':
    '残り '+draft.stock.reduce((n,s)=>n+s.left,0)+'　／　当選済み '+draft.stock.reduce((n,s)=>n+s.won,0);
  $('fallback').hidden=!active.length || active.some(i=>draft.weights[i]>0);
  $('trial').disabled=!active.length;
  $('level').textContent=draft.volume+'％';
}
Array.from($('presets').children).forEach((b,i)=>b.onclick=()=>{
  draft.weights=(presets[i]||defaults.weights).slice();
  refreshNumbers();
});
$('refill').onclick=()=>{
  if (confirm('全運勢の残り在庫を初期在庫に戻しますか？')) {
    draft.stock.forEach(s=>s.left=s.initial); refreshNumbers();
  }
};
$('zeroWins').onclick=()=>{
  if (confirm('当選済みの件数をすべて0にしますか？ 残り在庫と履歴は維持されます。')) {
    draft.stock.forEach(s=>s.won=0); refreshNumbers();
  }
};
const editors=topics.map((topic,i)=>{
  const label=document.createElement('label');
  label.innerHTML='<span>'+topic+'</span><input maxlength="'+(i<4?36:16)+'">';
  const field=label.lastChild;
  field.oninput=()=>{
    draft.messages[editorRank][editorIndex][i]=field.value;
    if (i===0) $('pattern').selectedOptions[0].textContent=optionLabel(field.value,editorIndex);
  };
  $('messages').append(label);
  return field;
});
function optionLabel(title,i) {return (i+1)+' / '+draft.messages[editorRank].length+'　'+title;}
function edit(rank,index) {
  editorRank=rank; editorIndex=index;
  Array.from($('tabs').children).forEach((tab,i)=>tab.setAttribute('aria-pressed',String(rank===i)));
  const set=draft.messages[rank];
  $('pattern').replaceChildren(...set.map(([title],i)=>new Option(optionLabel(title,i),i)));
  $('pattern').selectedIndex=index;
  editors.forEach((field,i)=>field.value=set[index][i]);
  $('remove').disabled=set.length<=2;
}
ranks.forEach((rank,i)=>$('tabs').append(button(rank,()=>edit(i,0))));
$('pattern').onchange=()=>edit(editorRank,$('pattern').selectedIndex);
$('add').onclick=()=>{
  const rows=draft.messages[editorRank];
  rows.push(topics.map(()=>''));
  edit(editorRank,rows.length-1);
  editors[0].focus();
};
$('remove').onclick=()=>{
  const rows=draft.messages[editorRank];
  if (rows.length>2 && confirm(ranks[editorRank]+'の'+(editorIndex+1)+'番を削除しますか？')) {
    rows.splice(editorIndex,1); edit(editorRank,Math.min(editorIndex,rows.length-1));
  }
};
fields.forEach(id=>{
  const input=$(id);
  input.oninput=()=>{
    draft[id]=input.type==='checkbox'?input.checked : ['range','number'].includes(input.type)?+input.value:input.value;
    refreshNumbers();
  };
});
$('test').onclick=()=>play(draft.volume);
function fill(c,section=0) {
  draft=copy(c);
  prizeNames.forEach((field,i)=>field.parentElement.dataset.name=field.value=draft.stock[i].name);
  fields.forEach(id=>{
    const el=$(id);
    if (el.type==='checkbox') el.checked=draft[id]; else el.value=draft[id];
  });
  edit(0,0);
  selectSection(section);
}
function validateDraft() {
  function invalid(section,text) {
    selectSection(section);
    $('error').textContent=text;
    return false;
  }
  for (const [i,item] of draft.stock.entries()) {
    item.name=item.name.trim();
    if (draft.prizesEnabled && item.left && !item.name) {
      invalid(0,ranks[i]+'の景品名を入力してください。');
      prizeNames[i].focus();
      return false;
    }
  }
  draft.eventName=draft.eventName.trim();
  draft.storeName=draft.storeName.trim();
  if (!draft.eventName) return invalid(3,'イベント名を入力してください。');
  if (!$('seconds').value || !Number.isInteger(draft.seconds) || (draft.seconds!==0 && (draft.seconds<3||draft.seconds>600))) {
    return invalid(4,'秒数は0または3〜600の整数で指定してください。');
  }
  for (const [i,rows] of draft.messages.entries()) {
    const seen=new Set();
    for (const [j,row] of rows.entries()) {
      rows[j]=row.map(s=>s.trim());
      const signature=JSON.stringify(rows[j]);
      if (rows[j].includes('')||seen.has(signature)) {
        edit(i,j);
        return invalid(2,ranks[i]+'の'+(j+1)+'番に空欄または重複があります。');
      }
      seen.add(signature);
    }
  }
  return true;
}
function formatTime(time) {return new Date(time).toLocaleString('ja-JP',{hour12:false});}
function csvPrize(name='') {
  // 表計算ソフトが景品名を数式として実行しないようにする。
  const safe=/^[=+@\-＝＋＠－]/.test(name) ? "'"+name : name;
  return '"'+safe.replace(/"/g,'""')+'"';
}
function historyRank(i) {return ranks[i] ?? '旧運勢';}
function historyView() {
  $('count').textContent=records.length.toLocaleString('ja-JP');
  $('summary').replaceChildren(...ranks.map((rank,i)=>{
    const label=document.createElement('div');
    label.innerHTML=rank+'<strong>'+records.filter(r=>r[1]===i).length+'回</strong>';
    return label;
  }));
  const archived=records.filter(row=>!ranks[row[1]]).length;
  $('history').textContent=(archived?'累計には旧運勢の'+archived+'回を含みます。\n':'')+'直近30件\n'+records.slice(-30).reverse().map(([time,i,name])=>
    formatTime(time)+'　'+historyRank(i)+(name?'　'+name:'')).join('\n');
  $('export').disabled=$('clear').disabled=!records.length;
}
// 管理者の認証状態は開いているダイアログ内に限る。設定と履歴のキーは変更しない。
const openAdmin = (() => {
  const panel = $('panel'), dialog = $('pinDialog'), pad = $('pinPad');
  const pinKey = key + 'pin';
  const iterations = 600000;
  const prompts = {
    setup:['PINコードを登録','この端末で使う4桁の数字を決めてください'],
    login:['PINコードを入力','4桁の数字で管理画面を開きます'],
    change:['現在のPINコードを入力','確認後、新しいPINコードを登録します'],
    newPin:['新しいPINコードを入力','新しい4桁の数字を決めてください'],
    repeat:['もう一度入力','確認のため同じ4桁を入力してください'],
    disable:['現在のPINコードを入力','認証をオフにすると誰でも設定を開けます'],
    enable:['現在のPINコードを入力','この端末のPINコード認証をオンにします']
  };
  const wrong = 'PINコードが正しくありません';
  const unavailable = 'PINを確認できません。HTTPS接続と端末の保存設定をご確認ください。';
  let flow = null, timer, session = null;

  function readPin() {
    const raw = localStorage.getItem(pinKey);
    if (raw === null) return null;
    const record = JSON.parse(raw);
    if (record?.version !== 1 || typeof record.enabled !== 'boolean' ||
        !/^[a-f0-9]{32}$/.test(record.salt) || !/^[a-f0-9]{64}$/.test(record.hash) ||
        !Number.isInteger(record.failures) || record.failures<0 || record.failures>4 ||
        !Number.isSafeInteger(record.until) || record.until<0) throw Error('Invalid PIN record');
    return record;
  }
  const hex = bytes => Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
  async function derive(digits, salt) {
    const input = await crypto.subtle.importKey('raw',new TextEncoder().encode(digits),
      'PBKDF2',false,['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
      name:'PBKDF2',hash:'SHA-256',iterations,
      salt:Uint8Array.from(salt.match(/../g),pair=>parseInt(pair,16))
    },input,256);
    return hex(new Uint8Array(bits));
  }
  function renderDots() {
    const n = flow?.digits.length || 0;
    Array.from($('pinDots').children).forEach((dot,i)=>dot.classList.toggle('filled',i<n));
    $('pinDots').setAttribute('aria-label',n+'桁入力済み');
  }
  function secondsLeft() {
    return Math.max(0,Math.ceil(((flow?.record?.until || 0)-Date.now())/1000));
  }
  function refresh() {
    clearTimeout(timer);
    if (!flow) return;
    const left = secondsLeft();
    $('pinTimer').textContent = left ? 'あと'+left+'秒で再入力できます' : '';
    for (const button of pad.children) {
      button.disabled = button.id!=='pinCancel' && !!(left || flow.pending);
    }
    if (left) timer=setTimeout(refresh,250);
  }
  function step(name, message='') {
    flow.stage = name;
    flow.pending = false;
    flow.digits = '';
    [$('pinTitle').textContent,$('pinHelp').textContent] = prompts[name];
    $('pinError').textContent = message;
    renderDots();
    refresh();
  }
  function cancelPin() {
    clearTimeout(timer);
    flow = null;
    renderDots();
    dialog.close();
  }
  function lock() {
    cancelPin();
    session = null;
    panel.classList.remove('unlocked');
    panel.close();
  }
  function failClosed() {
    lock();
    warn(unavailable);
  }
  function canManage() {
    return !!session && panel.open && !dialog.open && panel.classList.contains('unlocked');
  }
  function showState(message) {
    $('pinToggle').setAttribute('aria-checked',String(session.enabled));
    $('pinToggle').firstElementChild.textContent = session.enabled ? 'オン' : 'オフ';
    $('pinNotice').textContent = message;
  }
  function unlock(record, message='') {
    if (busy || panel.open) return;
    session = record;
    load();
    historyView();
    if (resumeDraft && resumeDraft.snapshot===snapshot) {
      fill(resumeDraft.value,resumeDraft.section);
      $('error').textContent='テスト時の設定です。本番に反映するには保存してください。';
    } else fill(config);
    resumeDraft=null;
    showState(message);
    $('status').textContent = offline;

    panel.classList.add('unlocked');
    panel.showModal();
    panel.scrollTop = 0;
  }
  function request(action='login') {
    if (busy || dialog.open || (action==='login' ? panel.open : !canManage())) return;
    try {
      const record = readPin();
      if (action==='login' && record?.enabled===false) return unlock(record);
      if (!window.crypto?.subtle || (!record && action!=='login')) return failClosed();
      flow = {action,record,candidate:null};
      step(record ? action : 'setup',secondsLeft() ? wrong : '');
      dialog.showModal();
      dialog.scrollTop=0;
    } catch { failClosed(); }
  }

  // キャンセルや別タブの更新後に、古い検証結果で画面を開かない。
  function current(attempt) {
    if (flow!==attempt || !dialog.open) return false;
    if (JSON.stringify(readPin())!==JSON.stringify(attempt.record)) {
      lock();
      return false;
    }
    return true;
  }
  function persist(record) {
    localStorage.setItem(pinKey,JSON.stringify(record));
    flow.record = record;
    if (session) session = record;
  }
  function complete(message) {
    const {record,action} = flow;
    cancelPin();
    if (action==='login') unlock(record,message);
    else showState(message);
  }
  async function verify(attempt) {
    const {digits,stage,record,candidate} = attempt;
    attempt.pending = true;
    refresh();
    try {
      if (stage==='setup' || stage==='newPin') {
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await derive(digits,salt);
        if (!current(attempt)) return;
        attempt.candidate = {salt,hash};
        step('repeat');
        return;
      }
      const expected = stage==='repeat' ? candidate : record;
      const hash = await derive(digits,expected.salt);
      if (!current(attempt)) return;
      if (stage==='repeat') {
        if (hash!==candidate.hash) {
          attempt.candidate = null;
          step(record ? 'newPin' : 'setup','入力が一致しません。もう一度お試しください');
          return;
        }
        persist({version:1,...candidate,enabled:record?.enabled ?? true,failures:0,until:0});
        complete(record ? 'PINコードを変更しました' : 'PINコードを登録しました');
        return;
      }
      if (hash!==record.hash) {
        const failures = record.failures+1;
        persist({...record,failures:failures%5,until:failures===5 ? Date.now()+30000 : 0});
        step(stage,wrong);
        return;
      }
      const enabled = stage==='enable' || (stage!=='disable' && record.enabled);
      const verified = {...record,enabled,failures:0,until:0};
      if (record.failures || record.until || record.enabled!==enabled) persist(verified);
      if (stage==='change') step('newPin');
      else complete(stage==='login' ? '' : 'PINコード認証を'+(enabled?'オン':'オフ')+'にしました');
    } catch { if (flow===attempt) failClosed(); }
  }
  function enter(value) {
    if (!flow || flow.pending || secondsLeft()) return;
    if (value==='Backspace') flow.digits = flow.digits.slice(0,-1);
    else if (/^[0-9]$/.test(value)) flow.digits += value;
    else return;
    $('pinError').textContent = '';
    renderDots();
    if (flow.digits.length===4) verify(flow);
  }
  pad.onclick = event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.id==='pinCancel') cancelPin();
    else enter(button.id==='pinDelete' ? 'Backspace' : button.textContent);
  };
  document.addEventListener('keydown',event => {
    if (!dialog.open) return;
    if (/^[0-9]$/.test(event.key) || event.key==='Backspace') {
      event.preventDefault();
      if (!event.repeat) enter(event.key);
    }
  });
  dialog.oncancel = e => { e.preventDefault(); cancelPin(); };
  panel.oncancel = e => { e.preventDefault(); lock(); };
  panel.onclose = () => { if (session && !panel.open) lock(); };
  $('close').onclick = lock;
  $('pinChange').onclick = () => request('change');
  $('pinToggle').onclick = () => request(session.enabled ? 'disable' : 'enable');
  window.addEventListener('pagehide',lock);
  window.addEventListener('storage',e=>{ if (e.key===pinKey || e.key===null) lock(); });

  $('trial').onclick=()=>{
    if (!canManage() || !validateDraft() || !available(draft).length) return;
    resumeDraft={value:draft,section:sectionIndex,snapshot};
    lock();
    draw(draft);
  };
  $('clear').onclick = () => {
    if (!canManage()) return;
    if (!confirm('この端末の抽選履歴をすべて消去し、累計を0回にします。元には戻せません。')) return;
    try {
      persistState(config,[],last);
      historyView();
      warn('');
    } catch { alert('履歴を消去できませんでした。'); }
  };
  $('export').onclick = () => {
    if (!canManage()) return;
    const rows = records.map(([t,i,name,id],n)=>[n+1,formatTime(t),historyRank(i),csvPrize(name),id||''].join(','));
    const file = new Blob(['\uFEFF回数,抽選日時,結果,景品名,文章番号\r\n'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'omikuji-'+Date.now()+'.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  };
  $('save').onclick=()=>{
    if (!canManage() || !validateDraft()) return;
    try {
      persistState(copy(draft),records,last);
    } catch {
      $('error').textContent='保存できません。他の画面での変更と端末の空き容量を確認してください。';
      return;
    }
    stopSound();
    muted=false;
    appearance(config);
    lock();
  };
  return () => request();
})();
$('admin').onclick=openAdmin;

// 各行は総合運とゴルフ運の組。ほかの4項目も初期化時に固定し、編集単位を1枚にする。
function initialFortunes() {
  const pairs = [
`新年の一歩に追い風。大きな夢を口にして。|狙った先へ白球が伸び、自己ベストの予感！
ずっと描いた目標に手が届く年。|朝一番のティーショットが会心の一打に。
思い切った挑戦が実を結びます。|越えたかった池の向こうへ堂々のオン。
心を込めた準備が最高の形で花開きます。|磨いたウェッジがピンそばにぴたり。
うれしい知らせが仲間から届きそう。|チーム戦で勝利を呼ぶパットが決まる予感。
初めて訪れる場所に大きな福が待ちます。|初コースで相性ぴったりのホールを発見。
あなたのひと言が幸運の始まりに。|仲間への声援が自分の好プレーにもつながります。
得意なことを披露する絶好の機会です。|十八番のクラブでバーディーチャンス到来。
心が弾む誘いにはぜひ応じて。|久々のラウンドで忘れられない一打が出そう。
新しい習慣が大きな自信に変わります。|毎朝の素振りが飛距離の壁を越える鍵。
笑顔の輪が広がり、良縁に恵まれる年。|理想の練習仲間との出会いに期待。
迷いが晴れ、進むべき道が見えてきます。|難しいラインも一筋に見える日が来ます。
こつこつ続けたことに光が当たります。|地道な寄せの練習がチップインを招きそう。
新たな才能が目を覚ます一年です。|苦手だったバンカーが得意技に変わるかも。
温めてきた計画を動かすなら今です。|憧れの大会で実力を発揮できそう。
視野を広げると大きな好機が訪れます。|風を読んだ一打がベストポジションへ。
福を分けるほど豊かな一年になります。|仲間に教えるうちに自分のスイングも開眼。
肩の力が抜けたときに最高の成果が。|軽く振ったドライバーで今年一番の飛び。
古い縁から新しい扉が開きます。|昔の相棒のパターが再び大活躍しそう。
締めくくりに格別の喜びが待っています。|最終ホールの一打で目標スコアに到達！`,
`願いがひとつずつ形になりそうです。|寄せの感覚が冴えます。得意な一本を味方に。
小さな工夫が思わぬ成果を生みます。|ティーの高さを見直すと弾道が安定しそう。
気軽な相談から良いヒントが得られます。|レッスンで長年の疑問が解ける予感。
一緒に喜べる仲間に恵まれます。|気の合う人と回ればナイスショットが続きそう。
新しい道具を試す好機が訪れます。|試打でしっくりくる一本が見つかりそう。
続けた努力が目に見えてくる頃です。|練習記録を見返すとミスの減少に気づけます。
遠くからうれしい便りが届きそう。|少し遠い練習場で新鮮な発見がありそう。
順調なときほど基本に福があります。|いつもの構えでフェアウェイをとらえます。
穏やかなひとときに良い案が浮かびます。|待ち時間に次の一打を描くと好結果に。
先輩のひと言が背中を押してくれます。|上手な人のテンポをまねると芯に当たりそう。
一番好きなことに時間を使うと吉。|好きな番手から始めると練習がはかどります。
気になったことを調べると道が開けます。|コース図の下調べが好スコアにつながります。
少し早めの行動で余裕が生まれます。|早めに到着してグリーンの速さをつかんで。
自分らしい選択が良い結果を招きます。|得意な距離を残す作戦がはまりそう。
心強い味方が現れる一年です。|ダブルスで互いの良さを引き出せます。
日々の積み重ねに手応えを感じます。|短い振り幅の練習で打点がそろいそう。
柔らかな発想で行き詰まりが解けます。|転がしのアプローチに新しい発見が。
新しい景色が気分を明るくします。|打席の階を変えると弾道がよく見えます。
集中した時間が実りをもたらします。|最後の十球で狙いを絞ると上達の近道に。
一年の後半に楽しみが増えそうです。|後半の連続パーに向けて余力を残して。`,
`小さな成功を一つずつ祝うと吉。|短いパットから練習の成果が見えてきます。
予定に少し余白をつくると福が訪れます。|一球ごとに構え直す余裕が芯を呼びます。
身近な人の優しさに気づける日です。|同伴者の球筋にコース攻略のヒントが。
手元を整えると心が軽くなります。|グリップを拭いて滑りを確かめましょう。
目の前の一歩に幸運が宿ります。|まずは十ヤード先を狙う練習から。
いつもの景色に新しい発見がありそう。|足元の向きを見直すだけで方向性に変化が。
気持ちの良い挨拶が一日を変えます。|打席を譲り合えば良いリズムで練習できます。
気に入ったことを少しずつ続けて。|一日五分のパター練習が後で効きます。
身軽になると動きやすくなります。|バッグを整理して迷わずクラブを選んで。
好奇心が小さな喜びを運びます。|普段使わない番手を三球だけ試してみて。
丁寧に書き留めたメモが役立ちます。|パット数を記録すると課題が見えてきます。
笑ってやり直せば流れが変わります。|ミスの後は短いクラブで感覚を取り戻して。
少しの寄り道で気持ちが弾みます。|練習後にグリーンを眺めて次の目標を。
一番簡単なことから始めると順調です。|平らなライで基本の打ち方を確かめて。
何げない会話にひらめきがあります。|仲間の練習法を一つ取り入れると吉。
ひと手間が明日の自分を助けます。|前夜にボールとティーをそろえておきましょう。
慣れた道にも楽しみが増える年。|いつものホールで違う攻め方を試して。
つい後回しにしたことを片づける好機。|古いグローブの替え時を確認しましょう。
静かな朝に小さな福が舞い込みます。|朝の打席でゆっくりハーフスイングを。
控えめな目標が長続きの秘訣です。|今日は一つのミスを減らすことに集中。`,
`いつものペースに幸運が宿ります。|深呼吸してからいつものティーショットを。
当たり前のことを丁寧に行うと吉。|ボールの位置を毎回確かめましょう。
落ち着いた判断が実を結びます。|迷ったらグリーン中央を目標に。
良いご縁は身近なところにあります。|練習仲間との距離感クイズで腕試し。
気持ちを整える時間を大切に。|素振りは一度。決めたら気持ちよく振って。
日々の楽しみを予定に入れてみて。|次のラウンドを決めると練習に張りが出ます。
感謝を言葉にすると縁が深まります。|プレー後の挨拶が次のお誘いにつながりそう。
流れに逆らわない柔軟さが吉。|風に合わせて番手を一つ調整しましょう。
丁寧な準備で心配事が減ります。|スタート前にロングパットで距離感を確認。
焦らず手順を守れば道は開けます。|後方から狙いを決めて打席に入りましょう。
自分の持ち味を大事にする一年に。|持ち球を生かした狙い方で安定を。
穏やかな笑顔が周りを和ませます。|良い一打には惜しみなく拍手を。
日常の中の心地よい音に耳を澄ませて。|インパクトの音で芯に当たる感触を覚えて。
無理のない計画が良い結果を生みます。|長いホールは三打で乗せる作戦が吉。
足元を固めると自信が生まれます。|靴ひもを結び直して安定した構えに。
一つずつ確かめる姿勢に福あり。|練習場の距離表示を頼りに飛距離を確認。
休みと集中の切り替えを上手に。|打つ直前だけ狙いに意識を集めて。
自分のための時間を確保すると吉。|練習の最後は好きな一打で締めくくって。
素直に受け取った助言が力になります。|スイング動画を見ながら一つだけ修正を。
穏やかな一日を大切に過ごして。|スコアと一緒に今日の良い一打も記録して。`
  ];
  const tips = `朝の散歩で足腰を軽やかに。|人とのご縁が福を呼びます。|朱色|紅白のティー
肩をゆっくり回してから練習へ。|長く使える道具に良い出会いが。|若竹色|ボールマーカー
練習の合間にこまめな水分補給を。|小銭貯金が次のコース代に。|金色|小銭入れ
湯船でゆっくり一日の疲れをほぐして。|愛用の道具を磨くと金運上昇。|紺色|クラブ用タオル
今夜は少し早めの就寝を。|大きな買い物は一晩考えると吉。|白|ヘッドカバー
冷える日は首元を暖かく。|買い物リストで無駄を減らせそう。|山吹色|ネックウォーマー
遠くの緑を眺めて目を休めましょう。|財布の整理で忘れていた券を発見。|松葉色|チケットケース
朝食をゆっくり味わう時間を。|早めの予約にお得な縁があります。|空色|手帳
長く座った後は背伸びを。|今ある品の使い道をもう一度探して。|桜色|鉛筆
息を長く吐いて気分転換。|予算を決めてからお店へ向かうと吉。|藍色|スコアカード
手を暖めてからクラブを握って。|消耗品のまとめ買いに好機あり。|茜色|カイロ
こまめに日陰で休みましょう。|使っていない会費の見直しに福あり。|銀色|水筒
軽く膝を曲げ伸ばしして準備を。|少額でも積み立てを始める好機。|藤色|靴下
食事に旬の野菜を添えて。|家計簿をつけると意外な発見が。|橙色|ハンドタオル
早起きした朝は窓を開けて深呼吸。|友人のお得な情報に耳を傾けて。|水色|キャップ
疲れを感じた日は練習を短めに。|修理でよみがえる道具がありそう。|墨色|グローブ
歩くときは目線を少し先へ。|ポイントの有効期限を確認しましょう。|萌黄色|シューズケース
足首をほぐしてから歩き出しましょう。|練習代を先に取り分けると安心。|葡萄色|コインマーカー
温かいお茶でひと息ついて。|感謝を込めた贈り物に福が宿ります。|深緑|保温ボトル
よく笑って心にも休息を。|月末に残った分を楽しみの貯金へ。|桃色|ボールポーチ`.split('\n').map(s=>s.split('|'));
  return pairs.map((text,r)=>text.split('\n').map((s,i)=>{
    const [general,golf]=s.split('|');
    return [general,tips[(i+r*3)%20][0],tips[(i+r*7)%20][1],golf,
      tips[(i+r*9)%20][2],tips[(i+r*13)%20][3]];
  }));
}
