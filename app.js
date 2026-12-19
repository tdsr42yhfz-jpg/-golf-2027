'use strict';
const $ = id => document.getElementById(id);
const ranks = ['大吉','中吉','小吉','吉','末吉'];
const topics = ['ゴルフ運','金運','健康運'];
const defaults = {
  weights: [10,20,30,30,10], volume: 60,
  messages: [
    ['狙った先に白球が伸びる年。自己ベスト更新の予感！','人とのご縁が福を呼びます。初打ちは仲間とご一緒に。','快調な一年。朝の散歩で足腰にさらに磨きを。'],
    ['寄せの感覚が冴えそう。得意な一本を味方につけて。','長く使える道具に良い出会いがありそうです。','軽い素振りで肩をほぐすと、気分も晴れやかに。'],
    ['練習の成果は短いパットから。焦らず丁寧に。','小さな節約が次のコース代に。楽しみを積み立てて。','一息つく時間も大切に。練習の合間に水分補給を。'],
    ['いつものリズムが幸運の鍵。深呼吸してティーショットを。','道具のお手入れに福あり。愛用のクラブを磨きましょう。','ゆっくり湯船につかって、明日への英気を養いましょう。'],
    ['後半にチャンスあり。一打ずつ気持ちを切り替えて。','買い物はひと晩考えて。春に良い出会いがありそうです。','休む勇気も上達の秘訣。今夜は少し早めの就寝を。']
  ]
};
const key = 'golf2027:' + new URL('.',location.href).pathname;
const configKey = key+'settings', historyKey = key+'history';
let config = defaults, records = [], muted = false, busy = false;
function warn(message) {
  $('alert').textContent = message;
  $('alert').hidden = !message;
}
function load() {
  try {
    config = JSON.parse(localStorage.getItem(configKey)) || defaults;
    records = JSON.parse(localStorage.getItem(historyKey)) || [];
  } catch {
    warn('端末の保存データを読み込めません。ブラウザの設定をご確認ください。');
  }
}
load();
let offline = 'オフライン準備中';
function statusText(message) {
  offline = message;
  $('status').textContent = offline;
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(reg => {
    reg.installing?.addEventListener('statechange', e => {
      if (e.target.state === 'redundant' && !reg.active) statusText('オフライン準備失敗・通信を確認して再読み込みしてください');
    });
    return navigator.serviceWorker.ready;
  }).then(() => statusText('オフライン利用可能')).catch(() => statusText('オフライン準備失敗・通信を確認してください'));
} else statusText('オフライン未対応・HTTPSで開いてください');

// 抽選アニメーションと発表の鈴は同じ時間を基準にする。
const DRAW_MS = 1640;
let audio, currentMix;

function stopSound() {
  if (!currentMix) return;
  currentMix.gain.setTargetAtTime(0, audio.currentTime, .008);
  currentMix = null;
}

// 入力は Web Audio の発振器と、端末で作る短いノイズのみ。
function shrineSound(ctx, volume, effect) {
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
  const preview = effect === 'preview';
  if (!preview) {
    [.93,.62,.85,.58,1,.73,.83,.48].forEach((v,i)=>shake(.16*i,v));
    taiko(.24,.72);
    taiko(.87,.51);
    taiko(1.24,.84);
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

function play(volume, effect = 'preview') {
  try {
    stopSound();
    if (!volume) return;
    // Safariの再生許可を得るため、タップの処理中に開始・再開し、発音を予約する。
    if (!audio || audio.state === 'closed') {
      audio = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audio.state !== 'running') audio.resume().catch(() => {});
    currentMix = shrineSound(audio,volume,effect);
  } catch { /* 音声非対応でも抽選を続ける */ }
}
function updateSound() {
  $('sound').setAttribute('aria-pressed',String(muted || !config.volume));
}
updateSound();
$('sound').onclick = () => {
  if (!config.volume) return openAdmin();
  muted = !muted;
  updateSound();
  if (muted) stopSound();
  else play(config.volume);
};
function choose(weights, random = Math.random()) {
  const point = random * 100;
  let sum = 0;
  return weights.findIndex(weight => (sum += weight) > point);
}
function scatter() {
  for(let i=0;i<52;i++) {
    const piece = document.createElement('i');
    piece.style.cssText = 'left:'+Math.random()*96+'%;background:'+
      ['#c99123','#e54a29','#ffda72'][i%3]+';animation-delay:'+Math.random()*1.5+'s';
    $('confetti').append(piece);
  }
  setTimeout(() => $('confetti').replaceChildren(),4600);
}
// 復帰中は背景と初期画面の両方をロックし、連打で次の抽選が始まるのを防ぐ。
$('backdrop').onclick = async () => {
  const background = $('backdrop'), card = $('result'), home = $('home');
  if (background.hidden || background.disabled) return;
  background.disabled = true;
  const fade = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (fade) {
    await Promise.all([card, $('confetti')].map(element =>
      element.animate([{opacity:1},{opacity:0}], {duration:320,easing:'ease-in'}).finished
    ));
  }
  card.hidden = true;
  background.hidden = true;
  $('confetti').replaceChildren();
  home.classList.remove('busy');
  $('prompt').textContent = '箱をタップして抽選';
  home.inert = true;
  home.hidden = false;
  if (fade) await home.animate([{opacity:0},{opacity:1}], {duration:420,easing:'ease-out'}).finished;
  home.inert = false;
  busy = false;
  $('draw').disabled = false;
};
function reveal(index) {
  $('rank').textContent = ranks[index];
  $('fortunes').replaceChildren();
  topics.forEach((topic,i) => {
    const row = document.createElement('div');
    row.innerHTML = '<dt>'+topic+'</dt><dd></dd>';
    row.lastChild.textContent = config.messages[index][i];
    $('fortunes').append(row);
  });
  $('home').hidden = true;
  $('result').hidden = false;
  scatter();
  // 最初の3秒は余白にボタンを置かない。カード内の操作では閉じない。
  setTimeout(() => {
    $('backdrop').disabled = false;
    $('backdrop').hidden = false;
  }, 3000);
}
$('draw').onclick = () => {
  if (busy || $('panel').open || $('pinDialog').open) return;
  busy = true;
  $('draw').disabled = true;
  $('home').classList.add('busy');
  $('prompt').textContent = '抽選中…';
  const index = choose(config.weights);
  play(muted ? 0 : config.volume, ranks[index]);
  records.push([Date.now(),index]);
  try {
    localStorage.setItem(historyKey,JSON.stringify(records));
    warn('');
  } catch { warn('履歴を保存できません。管理画面でCSVを保存し、端末の空き容量をご確認ください。'); }
  setTimeout(() => reveal(index),DRAW_MS);
};

// 管理画面では保存前の設定をフォーム内だけで編集する。
const fields = [], inputs = [], tabs = [];
function selectRank(index) {
  tabs.forEach((tab,i)=>{
    tab.setAttribute('aria-pressed',String(index===i));
    fields[i].hidden = index!==i;
  });
}
ranks.forEach((rank,i)=>{
  const label = document.createElement('label');
  label.innerHTML = rank+'<input type="number" min="0" max="100" step="1" required inputmode="numeric">';
  inputs.push(label.lastChild);
  $('weights').append(label);
  const tab = document.createElement('button');
  tab.type = 'button';
  tab.textContent = rank;
  tab.onclick = () => selectRank(i);
  tabs.push(tab);
  $('tabs').append(tab);
  const group = document.createElement('div');
  group.innerHTML = topics.map(topic=>'<label><span>'+topic+'</span><input maxlength="36"></label>').join('');
  fields.push(group);
  $('messages').append(group);
});
function getWeights() {
  return inputs.map(input=>input.valueAsNumber);
}
function total() {
  const sum = getWeights().reduce((a,b)=>a+b,0);
  $('total').textContent = Number.isFinite(sum) ? '合計 '+sum+'％':'すべて入力してください';
  $('total').classList.toggle('bad',sum!==100);
  return sum;
}
function level() { $('level').textContent = $('volume').value+'％'; }
$('volume').oninput = level;
$('weights').oninput = total;
$('test').onclick = () => play(+$('volume').value);
function fill(settings) {
  $('volume').value = settings.volume;
  settings.weights.forEach((w,i)=>{
    inputs[i].value = w;
    fields[i].querySelectorAll('input').forEach((input,j)=>input.value = settings.messages[i][j]);
  });
  level();
  total();
  selectRank(0);
  $('error').textContent = '';
}
function formatTime(time) {return new Date(time).toLocaleString('ja-JP',{hour12:false});}
function historyView() {
  $('count').textContent = records.length.toLocaleString('ja-JP');
  $('summary').textContent = ranks.map((rank,i)=>rank+' '+records.filter(r=>r[1]===i).length+'回').join('　');
  $('history').textContent = '直近30件\n'+records.slice(-30).reverse().map(([time,i])=>formatTime(time)+'　'+ranks[i]).join('\n');
  $('export').disabled = $('clear').disabled = !records.length;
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
    historyView();
    fill(config);
    showState(message);
    $('status').textContent = offline;
    panel.querySelector('details').open = false;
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

  $('reset').onclick = () => {
    if (!canManage()) return;
    if (confirm('確率・文章・音量を初期値に戻しますか？ 保存するまで変更は反映されません。')) fill(defaults);
  };
  $('clear').onclick = () => {
    if (!canManage()) return;
    if (!confirm('この端末の抽選履歴をすべて消去し、累計を0回にします。元には戻せません。')) return;
    try {
      localStorage.removeItem(historyKey);
      records = [];
      historyView();
      warn('');
    } catch { alert('履歴を消去できませんでした。'); }
  };
  $('export').onclick = () => {
    if (!canManage()) return;
    const rows = records.map(([t,i],n)=>[n+1,formatTime(t),ranks[i]].join(','));
    const file = new Blob(['\uFEFF回数,抽選日時,結果\r\n'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'omikuji-'+Date.now()+'.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  };
  $('settings').onsubmit = event => {
    event.preventDefault();
    if (!canManage()) return;
    if (total()!==100) {
      $('error').textContent = '当選確率の合計を100％にしてください。';
      return;
    }
    const messages = fields.map(group=>Array.from(group.querySelectorAll('input'),input=>input.value.trim()));
    const invalid = messages.findIndex(row=>row.includes(''));
    if (invalid!==-1) {
      selectRank(invalid);
      $('error').textContent = ranks[invalid]+'の文章をすべて入力してください。';
      return;
    }
    const next = {volume:+$('volume').value, weights:getWeights(), messages};
    try {
      localStorage.setItem(configKey,JSON.stringify(next));
    } catch {
      $('error').textContent = '端末に保存できません。空き容量とブラウザ設定をご確認ください。';
      return;
    }
    stopSound();
    config = next;
    muted = false;
    updateSound();
    lock();
  };
  return () => request();
})();
$('admin').onclick = openAdmin;
