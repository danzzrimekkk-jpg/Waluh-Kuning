const ruler=document.getElementById('ruler');
const timelineRowEl=document.querySelector('.timeline-row');
const tracksEl=document.getElementById('tracks');
const BASE_PX_PER_BEAT=58;
const BASE_TRACK_HEIGHT=80;
const MIN_ZOOM_X=0.2, MAX_ZOOM_X=3.0;
const MIN_ZOOM_Y=0.35, MAX_ZOOM_Y=2.5;
let zoomX=0.5, zoomY=0.6;
function getPxPerBeat(){return BASE_PX_PER_BEAT*zoomX;}
function getTrackHeight(){return BASE_TRACK_HEIGHT*zoomY;}
let playlistBars=32;
function applyPlaylistVars(updateX=true,updateY=true){
  const ws=document.getElementById('workspace');
  const target=ws?ws.style:document.documentElement.style;
  if(updateX){
    const pxPerBeat=getPxPerBeat();
    target.setProperty('--beatW',pxPerBeat+'px');
    target.setProperty('--subBeatW',(pxPerBeat/4)+'px');
  }
  if(updateY){
    target.setProperty('--trackH',getTrackHeight()+'px');
  }
}
function applyPlaylistWidth(){
  const ws=document.getElementById('workspace');
  const target=ws?ws.style:document.documentElement.style;
  target.setProperty('--bars',playlistBars);
  applyPlaylistVars(true,true);
}
function getRequiredPlaylistBars(extraMin=0){
  let maxBeat=Math.max(0,extraMin,(typeof position==='number'?position+8:0));
  if(typeof playlistClips!=='undefined'&&Array.isArray(playlistClips)){
    for(let i=0;i<playlistClips.length;i++){
      const c=playlistClips[i];
      const end=(c.startBeat||0)+(c.durationBeats||3)+8;
      if(end>maxBeat)maxBeat=end;
    }
  }
  return Math.max(32,Math.ceil(maxBeat));
}
function renderPlaylistRuler(){
  const frag=document.createDocumentFragment();
  while(ruler.children.length+frag.childNodes.length<playlistBars){
    const s=document.createElement('span');
    s.textContent=ruler.children.length+frag.childNodes.length+1;
    frag.appendChild(s);
  }
  if(frag.childNodes.length)ruler.appendChild(frag);
  while(ruler.children.length>playlistBars)ruler.lastElementChild.remove();
}
function ensurePlaylistBars(minBars){
  const target=Math.max(32,Math.ceil(minBars));
  if(target<=playlistBars&&ruler.children.length>=playlistBars)return;
  if(target>playlistBars)playlistBars=target;
  renderPlaylistRuler();
  applyPlaylistWidth();
}
function syncPlaylistBars(extraMin=0){
  const target=getRequiredPlaylistBars(extraMin);
  if(target===playlistBars&&ruler.children.length===playlistBars)return;
  playlistBars=target;
  renderPlaylistRuler();
  applyPlaylistWidth();
}
ensurePlaylistBars(32);
window.addEventListener('resize',applyPlaylistWidth);
const play=document.getElementById('play'), rewind=document.getElementById('rewind'), playhead=document.getElementById('playhead'), workspace=document.getElementById('workspace'), tracks=document.getElementById('tracks'), timeEl=document.getElementById('time');
const PX_PER_BEAT=BASE_PX_PER_BEAT;
const magnetBtn=document.getElementById('magnetBtn'),
      magnetBadge=document.getElementById('magnetBadge'),
      magnetMenu=document.getElementById('magnetMenu');
let magnetEnabled=true, magnetStepBeats=1;
const SNAP_LABELS={'4':'Bar','1':'1','0.25':'1/4','0.1666667':'1/6'};

function snapBeat(beat){
  if(!magnetEnabled||magnetStepBeats<=0)return Math.max(0,beat);
  return Math.max(0,Math.round(beat/magnetStepBeats)*magnetStepBeats);
}
function snapPx(px){
  if(!magnetEnabled||magnetStepBeats<=0)return Math.max(0,px);
  const stepPx=magnetStepBeats*getPxPerBeat();
  return Math.max(0,Math.round(px/stepPx)*stepPx);
}
function updateMagnetUI(){
  magnetBtn.classList.toggle('active',magnetEnabled);
  const key=Object.keys(SNAP_LABELS).find(k=>Math.abs(parseFloat(k)-magnetStepBeats)<0.01)||'1';
  magnetBadge.textContent=SNAP_LABELS[key]||'1';
  magnetMenu.querySelectorAll('.magnet-opt').forEach(opt=>{
    const val=parseFloat(opt.dataset.snap);
    const isAct=magnetEnabled?Math.abs(val-magnetStepBeats)<0.01:val===0;
    opt.classList.toggle('active',isAct);
  });
}
let magnetHoldTimer=null, magnetHeld=false;
magnetBtn.addEventListener('pointerdown',e=>{
  e.stopPropagation();
  magnetHeld=false;
  clearTimeout(magnetHoldTimer);
  magnetHoldTimer=setTimeout(()=>{
    magnetHeld=true;
    const r=magnetBtn.getBoundingClientRect();
    magnetMenu.style.left=Math.max(6,r.left)+'px';
    magnetMenu.style.top=(r.bottom+4)+'px';
    magnetMenu.classList.add('open');
    magnetMenu.setAttribute('aria-hidden','false');
  },340);
});
magnetBtn.addEventListener('pointerup',e=>{
  e.stopPropagation();
  clearTimeout(magnetHoldTimer);
  if(!magnetHeld){
    if(magnetMenu.classList.contains('open')){
      magnetMenu.classList.remove('open');
      magnetMenu.setAttribute('aria-hidden','true');
    }else{
      magnetEnabled=!magnetEnabled;
      updateMagnetUI();
    }
  }
});
magnetBtn.addEventListener('contextmenu',e=>{
  e.preventDefault();
  e.stopPropagation();
  const r=magnetBtn.getBoundingClientRect();
  magnetMenu.style.left=Math.max(6,r.left)+'px';
  magnetMenu.style.top=(r.bottom+4)+'px';
  magnetMenu.classList.add('open');
  magnetMenu.setAttribute('aria-hidden','false');
});
magnetMenu.querySelectorAll('.magnet-opt').forEach(opt=>{
  opt.addEventListener('click',e=>{
    e.stopPropagation();
    const val=parseFloat(opt.dataset.snap);
    if(val===0){
      magnetEnabled=false;
    }else{
      magnetEnabled=true;
      magnetStepBeats=val;
    }
    updateMagnetUI();
    magnetMenu.classList.remove('open');
    magnetMenu.setAttribute('aria-hidden','true');
  });
});
document.addEventListener('click',e=>{
  if(magnetMenu.classList.contains('open')&&!magnetMenu.contains(e.target)&&!magnetBtn.contains(e.target)){
    magnetMenu.classList.remove('open');
    magnetMenu.setAttribute('aria-hidden','true');
  }
});
updateMagnetUI();
let playing=false, position=0, frame=null, startStamp=0, hidden=false, bpm=120.0;
const playlistClips=[];
let clipClipboard=[], activeAudioNodes=[], audioCtx=null;

let mixerGraph=null;
const reverbImpulseCache=new Map();

const DEFAULT_REVERB_PARAMS={
  mode:'mid',
  hCut:14000,
  lCut:80,
  delay:15,
  tempoSync:false,
  size:55,
  diff:75,
  mod:15,
  speed:35,
  bass:100,
  cross:450,
  dec:1.8,
  damp:6500,
  dry:100,
  er:45,
  wet:65,
  sep:0
};


const PEQ2_COLORS=['#a86bd8','#e0669d','#e07b53','#d8c24e','#5cd669','#45c4b0','#5e9ce0'];
const PEQ2_DEFAULT_BANDS=[
  {freq:45,   gain:0, q:0.75, type:'lowshelf',  slope:12},
  {freq:125,  gain:0, q:1.0,  type:'peaking',   slope:12},
  {freq:280,  gain:0, q:1.0,  type:'peaking',   slope:12},
  {freq:700,  gain:0, q:1.0,  type:'peaking',   slope:12},
  {freq:1800, gain:0, q:1.0,  type:'peaking',   slope:12},
  {freq:4500, gain:0, q:1.0,  type:'peaking',   slope:12},
  {freq:11000,gain:0, q:0.75, type:'highshelf', slope:12}
];
function makeDefaultPeq2Params(){
  return {
    globalGain:0,
    hq:false,
    monitor:true,
    bands:PEQ2_DEFAULT_BANDS.map(b=>({...b}))
  };
}
function ensurePeq2Params(slot){
  if(!slot.peq2Params||!Array.isArray(slot.peq2Params.bands)||slot.peq2Params.bands.length!==7){
    slot.peq2Params=makeDefaultPeq2Params();
  }
  return slot.peq2Params;
}

function ensureReverbParams(slot){
  if(!slot.reverbParams||typeof slot.reverbParams!=='object'){
    slot.reverbParams={...DEFAULT_REVERB_PARAMS};
  }else{
    slot.reverbParams={...DEFAULT_REVERB_PARAMS,...slot.reverbParams};
  }
  return slot.reverbParams;
}

function getReverbImpulse(ctx,params){
  const rp=params||DEFAULT_REVERB_PARAMS;
  const isOffline=typeof OfflineAudioContext!=='undefined'&&ctx instanceof OfflineAudioContext;
  const maxDec=isOffline?8.0:3.2;
  const dec=Math.max(0.15,Math.min(maxDec,rp.dec||1.8));
  const size=Math.max(1,Math.min(100,rp.size||55));
  const diff=Math.max(0,Math.min(100,rp.diff??75));
  const bass=Math.max(20,Math.min(200,rp.bass??100));
  const key=`${ctx.sampleRate}|${dec.toFixed(2)}|${Math.round(size)}|${Math.round(diff)}|${Math.round(bass)}`;
  if(reverbImpulseCache.has(key))return reverbImpulseCache.get(key);
  const sr=ctx.sampleRate;
  const len=Math.max(Math.floor(sr*0.18),Math.floor(sr*dec));
  const buf=ctx.createBuffer(2,len,sr);
  const attackSamples=Math.max(1,Math.floor(sr*(0.004+(size/100)*0.032)));
  const densityThresh=Math.floor((0.22+(diff/100)*0.78)*0x7fffffff);
  const bassBoost=0.5+(bass/100)*0.5;
  const lpAlpha=0.12+0.78*(1-diff/100);
  // Exponential decay reaching -60dB at end of buffer (fast multiply, zero Math.pow in loop)
  const envStep=Math.exp(-6.907755/len);
  const scale=0.22;
  for(let ch=0;ch<2;ch++){
    const data=buf.getChannelData(ch);
    let lp=0, env=1.0, seed=(ch===0?0x13579bdf:0x2468ace1);
    for(let i=0;i<len;i++){
      seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
      const rInt=seed&0x7fffffff;
      let sparse=0;
      if(rInt<densityThresh){
        seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
        sparse=(seed/0x80000000);
      }
      lp=lp+(sparse-lp)*lpAlpha;
      const atk=i<attackSamples?(i/attackSamples):1;
      data[i]=(sparse*0.7+lp*0.3*bassBoost)*env*atk*scale;
      env*=envStep;
    }
  }
  if(reverbImpulseCache.size>=8){
    const firstKey=reverbImpulseCache.keys().next().value;
    reverbImpulseCache.delete(firstKey);
  }
  reverbImpulseCache.set(key,buf);
  return buf;
}

function makeDistortionCurve(amount=45){
  const n=256, curve=new Float32Array(n), deg=Math.PI/180;
  for(let i=0;i<n;i++){
    const x=(i*2)/n-1;
    curve[i]=((3+amount)*x*20*deg)/(Math.PI+amount*Math.abs(x));
  }
  return curve;
}

function createMixerChannelNodeGroup(ctx,isMaster=false){
  const input=ctx.createGain();
  const fxInput=ctx.createGain();
  const fxOutput=ctx.createGain();
  const panner=ctx.createStereoPanner?ctx.createStereoPanner():null;
  const gain=ctx.createGain();
  const analyser=ctx.createAnalyser();
  analyser.fftSize=256;
  analyser.smoothingTimeConstant=0.72;
  input.connect(fxInput);
  fxInput.connect(fxOutput);
  if(panner){
    fxOutput.connect(panner);
    panner.connect(gain);
  }else{
    fxOutput.connect(gain);
  }
  gain.connect(analyser);
  return {
    isMaster,
    input,
    fxInput,
    fxOutput,
    panner,
    gain,
    analyser,
    data:new Uint8Array(analyser.fftSize),
    fxNodes:[]
  };
}

function applyMixerChannelParams(chId){
  if(!mixerGraph||!audioCtx)return;
  const ch=mixerState[chId];
  const nodeGroup=chId===0?mixerGraph.master:mixerGraph.inserts[chId];
  if(!ch||!nodeGroup)return;
  const now=audioCtx.currentTime;
  const vol=ch.muted?0:Math.pow(Math.max(0,ch.volume)/78,1.3);
  nodeGroup.gain.gain.setTargetAtTime(vol,now,0.015);
  if(nodeGroup.panner){
    const panVal=Math.max(-1,Math.min(1,(ch.pan||0)/100));
    nodeGroup.panner.pan.setTargetAtTime(panVal,now,0.015);
  }
}

function rebuildChannelFX(chId){
  if(!mixerGraph||!audioCtx)return;
  const ch=mixerState[chId];
  const nodeGroup=chId===0?mixerGraph.master:mixerGraph.inserts[chId];
  if(!ch||!nodeGroup)return;

  try{nodeGroup.fxInput.disconnect();}catch(_){}
  nodeGroup.fxNodes.forEach(n=>{
    try{n.disconnect();}catch(_){}
    if(n.stop){try{n.stop();}catch(_){}}
  });
  nodeGroup.fxNodes=[];

  let tail=nodeGroup.fxInput;
  ch.slots.forEach(slot=>{
    if(!slot.plugin||!slot.enabled)return;
    const mix=Math.max(0,Math.min(1,(slot.mix??100)/100));
    if(mix<=0.01)return;
    const dry=audioCtx.createGain();
    const wet=audioCtx.createGain();
    const sum=audioCtx.createGain();
    dry.gain.value=1-mix*0.75;
    wet.gain.value=mix;
    tail.connect(dry);
    dry.connect(sum);
    nodeGroup.fxNodes.push(dry,wet,sum);

    let fxIn=null, fxOut=null;
    if(slot.plugin==='Parametric EQ 2'){
      const ep=ensurePeq2Params(slot);
      const eqIn=audioCtx.createGain();
      const eqOut=audioCtx.createGain();
      eqOut.gain.value=Math.pow(10,Math.max(-18,Math.min(18,ep.globalGain||0))/20);
      let cur=eqIn;
      const bandNodes=[];
      const isLive=!(typeof OfflineAudioContext!=='undefined'&&audioCtx instanceof OfflineAudioContext);
      ep.bands.forEach(b=>{
        const stages=[];
        if(b.type&&b.type!=='off'){
          const isOrderType=(b.type==='lowpass'||b.type==='highpass'||b.type==='bandpass'||b.type==='notch');
          const count=isOrderType?(b.slope===48?4:b.slope===24?2:1):1;
          for(let s=0;s<count;s++){
            const f=audioCtx.createBiquadFilter();
            f.type=b.type;
            f.frequency.value=Math.max(20,Math.min(20000,b.freq||1000));
            f.Q.value=Math.max(0.15,Math.min(12,b.q||1.0));
            f.gain.value=Math.max(-18,Math.min(18,b.gain||0));
            cur.connect(f);
            cur=f;
            stages.push(f);
            nodeGroup.fxNodes.push(f);
          }
        }
        bandNodes.push(stages);
      });
      cur.connect(eqOut);
      let analyser=null;
      if(isLive){
        analyser=audioCtx.createAnalyser();
        analyser.fftSize=512;
        analyser.smoothingTimeConstant=0.76;
        eqOut.connect(analyser);
        slot._peq2Nodes={bandNodes,globalGainNode:eqOut,analyser};
        nodeGroup.fxNodes.push(analyser);
      }
      fxIn=eqIn;
      fxOut=eqOut;
      nodeGroup.fxNodes.push(eqIn,eqOut);
    }else if(slot.plugin==='Fruity Compressor'||slot.plugin==='Fruity Limiter'||slot.plugin==='Soundgoodizer'){
      const comp=audioCtx.createDynamicsCompressor();
      comp.threshold.value=slot.plugin==='Fruity Limiter'?-6:-18;
      comp.knee.value=slot.plugin==='Fruity Limiter'?0:24;
      comp.ratio.value=slot.plugin==='Fruity Limiter'?16:4;
      comp.attack.value=0.005;
      comp.release.value=0.15;
      fxIn=fxOut=comp;
      nodeGroup.fxNodes.push(comp);
    }else if(slot.plugin==='Fruity Delay 3'){
      const d=audioCtx.createDelay(1.0);
      d.delayTime.value=Math.min(0.9,60/Math.max(30,bpm)*0.5);
      const fb=audioCtx.createGain();
      fb.gain.value=0.32;
      d.connect(fb);
      fb.connect(d);
      fxIn=fxOut=d;
      nodeGroup.fxNodes.push(d,fb);
    }else if(slot.plugin==='Fruity Reverb 2'){
      const rp=ensureReverbParams(slot);
      const revIn=audioCtx.createGain();
      const revOut=audioCtx.createGain();
      const dryGain=audioCtx.createGain();
      dryGain.gain.value=Math.max(0,Math.min(1.25,(rp.dry??100)/100));
      revIn.connect(dryGain);
      dryGain.connect(revOut);

      const hp=audioCtx.createBiquadFilter();
      hp.type='highpass';
      hp.frequency.value=Math.max(20,Math.min(3000,rp.lCut??80));
      const lp=audioCtx.createBiquadFilter();
      lp.type='lowpass';
      lp.frequency.value=Math.max(200,Math.min(20000,rp.hCut??14000));

      const preDelay=audioCtx.createDelay(1.0);
      const delaySec=rp.tempoSync?Math.min(0.9,(60/Math.max(30,bpm))*0.25*(0.25+(rp.delay||0)/500)):Math.max(0,Math.min(0.5,(rp.delay||0)/1000));
      preDelay.delayTime.value=delaySec;

      const erDelay=audioCtx.createDelay(0.15);
      erDelay.delayTime.value=0.008+(rp.size/100)*0.025;
      const erGain=audioCtx.createGain();
      erGain.gain.value=Math.max(0,Math.min(1.25,(rp.er??45)/100))*0.45;

      revIn.connect(hp);
      hp.connect(lp);
      lp.connect(preDelay);
      preDelay.connect(erDelay);
      erDelay.connect(erGain);
      erGain.connect(revOut);

      // Lightweight Stereo 4-Comb Schroeder Reverb (zero FFT ConvolverNode overhead)
      const baseTimes=[0.0297,0.0371,0.0411,0.0437];
      const sizeScale=0.55+(Math.max(1,Math.min(100,rp.size||55))/100)*0.85;
      const dec=Math.max(0.15,Math.min(20,rp.dec||1.8));
      const diffScale=0.85+(Math.max(0,Math.min(100,rp.diff??75))/100)*0.15;
      const merger=audioCtx.createChannelMerger(2);
      const combs=[];
      for(let c=0;c<4;c++){
        const dt=baseTimes[c]*sizeScale;
        const dNode=audioCtx.createDelay(0.2);
        dNode.delayTime.value=dt;
        const fbGain=audioCtx.createGain();
        fbGain.gain.value=Math.min(0.94,Math.pow(0.001,dt/dec)*diffScale);
        preDelay.connect(dNode);
        dNode.connect(fbGain);
        fbGain.connect(dNode);
        dNode.connect(merger,0,c%2);
        combs.push({dNode,fbGain,base:baseTimes[c]});
        nodeGroup.fxNodes.push(dNode,fbGain);
      }

      const dampFilter=audioCtx.createBiquadFilter();
      dampFilter.type='lowpass';
      dampFilter.frequency.value=Math.max(200,Math.min(20000,rp.damp??6500));

      const bassFilter=audioCtx.createBiquadFilter();
      bassFilter.type='lowshelf';
      bassFilter.frequency.value=Math.max(100,Math.min(2000,rp.cross??450));
      bassFilter.gain.value=((rp.bass??100)-100)*0.06;

      const wetGain=audioCtx.createGain();
      const modeScale=rp.mode==='side'?0.85:1.0;
      const sepFactor=1+((rp.sep||0)/100)*0.35;
      wetGain.gain.value=Math.max(0,Math.min(1.5,((rp.wet??65)/100)*modeScale*sepFactor*0.32));

      merger.connect(dampFilter);
      dampFilter.connect(bassFilter);
      bassFilter.connect(wetGain);
      wetGain.connect(revOut);

      const isLive=!(typeof OfflineAudioContext!=='undefined'&&audioCtx instanceof OfflineAudioContext);
      if(isLive){
        slot._revNodes={dryGain,hp,lp,preDelay,erDelay,erGain,combs,dampFilter,bassFilter,wetGain};
      }
      fxIn=revIn;
      fxOut=revOut;
      nodeGroup.fxNodes.push(revIn,revOut,dryGain,hp,lp,preDelay,erDelay,erGain,merger,dampFilter,bassFilter,wetGain);
    }else if(slot.plugin==='Fruity Fast Dist'){
      const ws=audioCtx.createWaveShaper();
      ws.curve=makeDistortionCurve(55);
      ws.oversample='2x';
      fxIn=fxOut=ws;
      nodeGroup.fxNodes.push(ws);
    }else if(slot.plugin==='Fruity Chorus'||slot.plugin==='Fruity Flanger'){
      const d=audioCtx.createDelay(0.1);
      d.delayTime.value=slot.plugin==='Fruity Flanger'?0.005:0.022;
      const lfo=audioCtx.createOscillator();
      const depth=audioCtx.createGain();
      lfo.frequency.value=slot.plugin==='Fruity Flanger'?0.45:1.2;
      depth.gain.value=slot.plugin==='Fruity Flanger'?0.003:0.006;
      lfo.connect(depth);
      depth.connect(d.delayTime);
      lfo.start();
      fxIn=fxOut=d;
      nodeGroup.fxNodes.push(d,lfo,depth);
    }

    if(fxIn&&fxOut){
      tail.connect(fxIn);
      fxOut.connect(wet);
      wet.connect(sum);
    }else{
      tail.connect(wet);
      wet.connect(sum);
    }
    tail=sum;
  });

  tail.connect(nodeGroup.fxOutput);
}

function initMixerAudioGraph(ctx){
  if(mixerGraph&&mixerGraph.ctx===ctx)return mixerGraph;
  const master=createMixerChannelNodeGroup(ctx,true);
  const limiter=ctx.createDynamicsCompressor();
  limiter.threshold.value=-2;limiter.knee.value=0;limiter.ratio.value=20;
  limiter.attack.value=0.002;limiter.release.value=0.12;
  master.analyser.connect(limiter);
  limiter.connect(ctx.destination);
  // Visualizer tap: listens to the final (post-limiter) output, not connected to anything else
  const viz=ctx.createAnalyser();
  viz.fftSize=2048;
  viz.smoothingTimeConstant=0.6;
  viz.minDecibels=-85;viz.maxDecibels=-8;
  limiter.connect(viz);
  const inserts=[];
  for(let i=0;i<=10;i++){
    if(i===0){inserts.push(master);continue;}
    const ins=createMixerChannelNodeGroup(ctx,false);
    ins.analyser.connect(master.input);
    inserts.push(ins);
  }
  mixerGraph={ctx,master,inserts,viz};
  for(let i=0;i<=10;i++){
    applyMixerChannelParams(i);
    rebuildChannelFX(i);
  }
  return mixerGraph;
}

function getChannelPeakPercent(nodeGroup,chState){
  if(!nodeGroup||!chState||chState.muted)return 0;
  nodeGroup.analyser.getByteTimeDomainData(nodeGroup.data);
  let peak=0;
  for(let i=0;i<nodeGroup.data.length;i++){
    const v=Math.abs((nodeGroup.data[i]-128)/128);
    if(v>peak)peak=v;
  }
  return Math.min(100,Math.round(peak*145));
}

let meterRaf=null, meterSkip=false;
function updateMixerMeters(){
  const meterEls=mixerChannelsEl.querySelectorAll('.mixer-strip');
  if(!mixerGraph||!playing){
    meterEls.forEach(el=>{
      const fill=el.querySelector('.mixer-meter-fill');
      if(fill)fill.style.height='0%';
    });
    meterRaf=null;
    return;
  }
  meterSkip=!meterSkip;
  if(meterSkip){meterRaf=requestAnimationFrame(updateMixerMeters);return;}
  meterEls.forEach((el,idx)=>{
    const fill=el.querySelector('.mixer-meter-fill');
    if(!fill)return;
    const nodeGroup=idx===0?mixerGraph.master:mixerGraph.inserts[idx];
    const pct=getChannelPeakPercent(nodeGroup,mixerState[idx]);
    fill.style.height=pct+'%';
  });
  meterRaf=requestAnimationFrame(updateMixerMeters);
}

function startMixerMeterLoop(){
  if(!meterRaf)meterRaf=requestAnimationFrame(updateMixerMeters);
}

function ensureAudioCtx(){
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx)return null;
  if(!audioCtx){try{audioCtx=new Ctx({latencyHint:'playback'});}catch(_){audioCtx=new Ctx();}}
  if(audioCtx.state==='suspended'&&!(window.OfflineAudioContext&&audioCtx instanceof window.OfflineAudioContext))audioCtx.resume();
  initMixerAudioGraph(audioCtx);
  return audioCtx;
}

let _hdrW=0,_hdrT=0;
function getHeaderWidth(){
  const now=performance.now();
  if(_hdrW&&now-_hdrT<400)return _hdrW;
  const h=tracks.querySelector('.track-header');
  _hdrW=h?h.offsetWidth||84:84;_hdrT=now;
  return _hdrW;
}

function drawTime(){const bar=Math.floor(position/4)+1, beat=Math.floor(position%4)+1, tick=Math.floor((position%1)*100);timeEl.textContent=`${bar}:${String(beat).padStart(2,'0')}:${String(tick).padStart(2,'0')}`;}

// Slide chains: each normal note can be followed by several slide notes (C -> E -> G ...).
// A slide belongs to the latest normal note that starts before it and is still sounding
// (its end extends to the end of the slides already chained to it).
function buildSlideChains(notes){
  const bases=(notes||[]).filter(n=>!n.isSlide).sort((a,b)=>a.startBeat-b.startBeat);
  const slides=(notes||[]).filter(n=>n.isSlide).sort((a,b)=>a.startBeat-b.startBeat);
  const chains=new Map(), prevOf=new Map(), endOf=new Map();
  bases.forEach(b=>{chains.set(b,[]);endOf.set(b,b.startBeat+Math.max(0.125,b.durBeats||1));});
  slides.forEach(sl=>{
    let owner=null;
    for(let i=bases.length-1;i>=0;i--){
      const b=bases[i];
      const lim=endOf.get(b), cont=chains.get(b).length>0;
      if(b.startBeat<=sl.startBeat&&(sl.startBeat<lim||(cont&&sl.startBeat<=lim+1e-6))){owner=b;break;}
    }
    if(!owner)return;
    const chain=chains.get(owner);
    prevOf.set(sl,chain.length?chain[chain.length-1]:owner);
    chain.push(sl);
    endOf.set(owner,Math.max(endOf.get(owner),sl.startBeat+Math.max(0.04,sl.durBeats||0.5)));
  });
  return {chains,prevOf,endOf};
}
var prPlayheadHook=null;
function updateHead(){const x=getHeaderWidth()+position*getPxPerBeat();playhead.style.left=x+'px';drawTime();if(prPlayheadHook)prPlayheadHook();}

function isTrackAudible(trackEl){
  if(!trackEl)return true;
  const anySolo=tracks.querySelector('.green-light.solo');
  const led=trackEl.querySelector('.green-light');
  if(!led)return true;
  if(anySolo)return led.classList.contains('solo');
  return !led.classList.contains('mute');
}

const reversedBufferCache=new WeakMap();   // one reversed copy per decoded sample, shared by every clip
function getReversedAudioBuffer(ctx,buffer){
  const hit=reversedBufferCache.get(buffer);
  if(hit)return hit;
  const rev=ctx.createBuffer(buffer.numberOfChannels,buffer.length,buffer.sampleRate);
  for(let ch=0;ch<buffer.numberOfChannels;ch++){
    const src=buffer.getChannelData(ch);
    const dst=rev.getChannelData(ch);
    for(let i=0,n=src.length;i<n;i++)dst[i]=src[n-1-i];
  }
  reversedBufferCache.set(buffer,rev);
  return rev;
}

// Same file => same sample. Clips of one sample are "linked": they share rendered audio and sample settings.
function sampleKeyOf(c){
  return c&&c.audioBuffer?`${c.label||''}|${c.audioBuffer.length}|${c.audioBuffer.sampleRate}`:null;
}
function linkedAudioClips(c){
  const k=sampleKeyOf(c);
  if(!k)return [c];
  return playlistClips.filter(x=>x.type==='audio'&&sampleKeyOf(x)===k);
}
function copySampleProps(from,to){
  to.speed=from.speed;to.pitch=from.pitch;to.sync=from.sync;to.baseBpm=from.baseBpm;to.reversed=from.reversed;
  to.levelDb=from.levelDb;to.pan=from.pan;
}
// Push the sample-level settings of one clip to every copy of the same file
function propagateSampleProps(src,redrawWave){
  linkedAudioClips(src).forEach(o=>{
    if(o===src)return;
    copySampleProps(src,o);
    syncAudioClipWidth(o);
    if(redrawWave&&o.audioBuffer)drawClipWaveform(o.el.querySelector('canvas.clip-wave'),o.audioBuffer,o.reversed,o.trimStartSec,o.durationSec);
  });
}
// Level / pan of all copies are applied directly on the running audio nodes: no re-scheduling, no clicks
function applyLiveClipMix(c){
  if(!audioCtx)return;
  const now=audioCtx.currentTime;
  linkedAudioClips(c).forEach(g=>{
    const lvl=Math.max(0,Math.min(2,Math.pow(10,(g.levelDb||0)/20)));
    const pan=Math.max(-1,Math.min(1,(g.pan||0)/100));
    activeAudioNodes.forEach(it=>{
      if(it.clip!==g)return;
      if(it.gain)it.gain.gain.setTargetAtTime(lvl,now,0.01);
      if(it.panner)it.panner.pan.setTargetAtTime(pan,now,0.01);
    });
  });
}
let _reschedTimer=null;
function schedulePlaylistAudioSoon(){
  clearTimeout(_reschedTimer);
  _reschedTimer=setTimeout(()=>{if(playing)schedulePlaylistAudio();},120);
}
// Decode each file once: loading the same file again reuses the same AudioBuffer
const decodedSampleCache=new Map();
const sampleSourceFiles=new WeakMap();   // decoded AudioBuffer -> the original File (needed to save a project)
function decodeSampleCached(ctx,file){
  const key=`${file.name}|${file.size}|${file.lastModified}`;
  if(!decodedSampleCache.has(key)){
    const pr=file.arrayBuffer().then(buf=>ctx.decodeAudioData(buf)).then(decoded=>{sampleSourceFiles.set(decoded,file);return decoded;});
    pr.catch(()=>decodedSampleCache.delete(key));
    decodedSampleCache.set(key,pr);
  }
  return decodedSampleCache.get(key);
}

// WSOLA (Waveform Similarity Overlap-Add) time-stretching for independent BPM Sync & Pitch Shifting
const hannCache=new Map();
function getHannWindow(size){
  if(hannCache.has(size))return hannCache.get(size);
  const w=new Float32Array(size);
  for(let i=0;i<size;i++)w[i]=0.5*(1-Math.cos((2*Math.PI*i)/(size-1)));
  hannCache.set(size,w);
  return w;
}

function* wsolaGen(ctx,buffer,stretchRatio){
  const ratio=Math.max(0.25,Math.min(4,stretchRatio));
  if(Math.abs(ratio-1)<0.005)return buffer;
  const sr=buffer.sampleRate, nCh=buffer.numberOfChannels, inLen=buffer.length;
  const winSize=sr>=32000?2048:1024;
  const hopOut=winSize>>1;
  if(inLen<winSize*2)return buffer;
  const hopIn=hopOut/ratio;
  const seek=Math.round(sr*0.006);
  const D=4;
  const outLen=Math.max(winSize,Math.round(inLen*ratio));
  const chans=[];
  for(let c=0;c<nCh;c++)chans.push(buffer.getChannelData(c));
  // One shared mono analysis -> identical cut points for every channel (keeps stereo image stable)
  const mono=new Float32Array(inLen);
  for(let c=0;c<nCh;c++){const d=chans[c];for(let i=0;i<inLen;i++)mono[i]+=d[i]/nCh;}
  const dLen=Math.floor(inLen/D);
  const dec=new Float32Array(dLen);
  for(let i=0;i<dLen;i++){let t=0;for(let k=0;k<D;k++)t+=mono[i*D+k];dec[i]=t/D;}
  const nFrames=Math.floor((outLen-winSize)/hopOut)+1;
  const starts=new Int32Array(nFrames);
  const L=hopOut/D, rD=Math.floor(seek/D);
  let prev=0;
  for(let f=1;f<nFrames;f++){
    if((f&127)===0)yield;
    const nominal=Math.max(0,Math.min(inLen-winSize,Math.round(f*hopIn)));
    let best=nominal;
    const tpl=prev+hopOut;               // natural continuation of the previous grain
    const tD=Math.floor(tpl/D);
    if(tpl+hopOut<=inLen&&tD+L<=dLen){
      const nomD=Math.floor(nominal/D);
      let bestC=-Infinity,bestD=-1;
      for(let d=-rD;d<=rD;d++){
        const c=nomD+d;
        if(c<0||c+L>dLen)continue;
        let dot=0,en=0;
        for(let k=0;k<L;k++){const v=dec[c+k];dot+=v*dec[tD+k];en+=v*v;}
        const sc=dot/Math.sqrt(en+1e-9);
        if(sc>bestC){bestC=sc;bestD=c;}
      }
      if(bestD>=0){
        const c0=bestD*D;
        let bestF=-Infinity;
        for(let c=c0-D;c<=c0+D;c++){
          if(c<0||c+winSize>inLen)continue;
          let dot=0,en=0;
          for(let k=0;k<hopOut;k+=2){const v=mono[c+k];dot+=v*mono[tpl+k];en+=v*v;}
          const sc=dot/Math.sqrt(en+1e-9);
          if(sc>bestF){bestF=sc;best=c;}
        }
      }
    }
    best=Math.max(0,Math.min(inLen-winSize,best));
    starts[f]=best;prev=best;
  }
  const win=new Float32Array(winSize);   // periodic Hann: perfect 50% overlap-add
  for(let i=0;i<winSize;i++)win[i]=0.5*(1-Math.cos((2*Math.PI*i)/winSize));
  const outBuf=ctx.createBuffer(nCh,outLen,sr);
  for(let c=0;c<nCh;c++){
    const src=chans[c], dst=outBuf.getChannelData(c);
    for(let f=0;f<nFrames;f++){
      if((f&255)===0)yield;
      const o=f*hopOut, st=starts[f];
      for(let i=0;i<winSize;i++)dst[o+i]+=src[st+i]*win[i];  // periodic Hann @50% overlap sums to 1
    }
  }
  return outBuf;
}

function timeStretchWSOLA(ctx,buffer,stretchRatio){
  const g=wsolaGen(ctx,buffer,stretchRatio);
  let x;while(!(x=g.next()).done);
  return x.value;
}
// Non-blocking version: works in ~10 ms slices so the UI stays smooth. Resolves null if it became stale.
function timeStretchWSOLAAsync(ctx,buffer,stretchRatio,isStale){
  return new Promise(resolve=>{
    const g=wsolaGen(ctx,buffer,stretchRatio);
    const step=()=>{
      if(isStale&&isStale()){resolve(null);return;}
      const t0=performance.now();
      let x;
      do{x=g.next();}while(!x.done&&performance.now()-t0<10);
      if(x.done)resolve(x.value);else setTimeout(step,0);
    };
    step();
  });
}

// Rendered (time-stretched) audio is cached per SAMPLE + settings, not per clip: 10 copies cost one render.
const sharedSyncCache=new Map();      // key -> AudioBuffer (LRU order)
const sharedSyncInflight=new Map();   // key -> Promise (renders already running)
function sharedCacheGet(key){
  const b=sharedSyncCache.get(key);
  if(b){sharedSyncCache.delete(key);sharedSyncCache.set(key,b);}
  return b||null;
}
function sharedCachePut(key,buf){
  sharedSyncCache.set(key,buf);
  const bytes=b=>b.length*b.numberOfChannels*4;
  let total=0;sharedSyncCache.forEach(b=>{total+=bytes(b);});
  while((sharedSyncCache.size>24||total>300e6)&&sharedSyncCache.size>1){
    const k=sharedSyncCache.keys().next().value;
    if(k===key)break;
    total-=bytes(sharedSyncCache.get(k));
    sharedSyncCache.delete(k);
  }
}
function syncParamsFor(ctx,clipData){
  if(!clipData||!clipData.audioBuffer)return null;
  const tempoRatio=getEffectiveTempoRatio(clipData);
  const pitchFactor=Math.pow(2,(clipData.pitch||0)/12);
  const baseBuf=clipData.reversed?getReversedAudioBuffer(ctx,clipData.audioBuffer):clipData.audioBuffer;
  const stretchRatio=pitchFactor/tempoRatio;
  return {baseBuf,stretchRatio,key:`${sampleKeyOf(clipData)}|${clipData.reversed?1:0}|${stretchRatio.toFixed(4)}`};
}
function syncBufferReady(ctx,clipData){
  const P=syncParamsFor(ctx,clipData);
  return Boolean(P&&sharedCacheGet(P.key));
}
function getSyncBufferFor(ctx,clipData){   // blocking fallback
  const P=syncParamsFor(ctx,clipData);
  if(!P)return null;
  let buf=sharedCacheGet(P.key);
  if(!buf){buf=timeStretchWSOLA(ctx,P.baseBuf,P.stretchRatio);sharedCachePut(P.key,buf);}
  return buf;
}
async function getSyncBufferAsync(ctx,clipData){
  const P=syncParamsFor(ctx,clipData);
  if(!P)return null;
  const hit=sharedCacheGet(P.key);
  if(hit)return hit;
  let pr=sharedSyncInflight.get(P.key);
  if(!pr){
    pr=timeStretchWSOLAAsync(ctx,P.baseBuf,P.stretchRatio,()=>{
      return !linkedAudioClips(clipData).some(x=>{const Q=syncParamsFor(ctx,x);return x.sync&&Q&&Q.key===P.key;});
    }).then(out=>{
      sharedSyncInflight.delete(P.key);
      if(out)sharedCachePut(P.key,out);
      return out;
    });
    sharedSyncInflight.set(P.key,pr);
  }
  return pr;
}
// "Loading sample..." state for the whole group of linked copies; one render, one redraw, one reschedule.
function renderClipAsync(c,force){
  if(!c||c.type!=='audio'||!c.el)return;
  const ctx=audioCtx||ensureAudioCtx();
  const needSync=Boolean(c.sync&&ctx&&c.audioBuffer&&!syncBufferReady(ctx,c));
  if(!needSync&&!force)return;
  const group=linkedAudioClips(c);
  const token=(renderClipAsync._tok=(renderClipAsync._tok||0)+1);
  group.forEach(g=>{g._renderToken=token;g.el.classList.add('rendering');});
  const finish=()=>{
    if(c._renderToken!==token)return;
    group.forEach(g=>{
      if(g._renderToken!==token)return;
      g.el.classList.remove('rendering');
      const cv=g.el.querySelector('canvas.clip-wave');
      if(cv&&g.audioBuffer)drawClipWaveform(cv,g.audioBuffer,g.reversed,g.trimStartSec,g.durationSec);
    });
    if(playing)schedulePlaylistAudio();
  };
  const work=needSync?getSyncBufferAsync(ctx,c):Promise.resolve(true);
  work.then(out=>{
    if(c._renderToken!==token)return;
    if(out===null){renderClipAsync(c,force);return;}   // settings changed mid-render: restart with the latest ones
    setTimeout(finish,60);
  }).catch(()=>finish());
}
function prewarmSyncClips(){
  const seen=new Set();
  playlistClips.forEach(c=>{
    if(c.type!=='audio'||!c.sync)return;
    const k=sampleKeyOf(c)||('own'+playlistClips.indexOf(c));
    if(seen.has(k))return;seen.add(k);
    renderClipAsync(c,false);
  });
}

function getEffectiveTempoRatio(clipData){
  const baseSpeed=clipData.speed||1;
  if(clipData.sync&&clipData.baseBpm){
    return baseSpeed*(bpm/clipData.baseBpm);
  }
  return baseSpeed;
}

function syncAudioClipWidth(clipData){
  if(clipData.type!=='audio')return;
  const tempoRatio=getEffectiveTempoRatio(clipData);
  const dur=Math.max(0.2,clipData.durationSec||4);
  const durBeats=(dur/tempoRatio)*(bpm/60);
  clipData.durationBeats=durBeats;
  const w=Math.max(12,Math.round(durBeats*getPxPerBeat()));
  clipData.el.style.width=w+'px';
  ensurePlaylistBars(clipData.startBeat+durBeats+8);
}

function disposeAudioItem(item){
  if(item.nodes)item.nodes.forEach(n=>{try{n.disconnect();}catch(_){}});
  const i=activeAudioNodes.indexOf(item);
  if(i>=0)activeAudioNodes.splice(i,1);
}
function stopAllClipAudio(){
  const list=activeAudioNodes;
  activeAudioNodes=[];
  const now=audioCtx?audioCtx.currentTime:0;
  list.forEach(item=>{
    try{
      if(item.src){
        if(item.fade&&audioCtx){
          const g=item.fade.gain;
          if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(now);else g.cancelScheduledValues(now);
          g.setTargetAtTime(0,now,0.005);
          item.src.stop(now+0.035);
        }else item.src.stop();
        const nodes=item.nodes;
        item.src.onended=()=>{if(nodes)nodes.forEach(n=>{try{n.disconnect();}catch(_){}});try{item.src.disconnect();}catch(_){}};
      }
      if(item.htmlAudio){item.htmlAudio.pause();}
      if(item.timerId){clearTimeout(item.timerId);}
    }catch(_){}
  });
}

function getClipTrackIndex(clipEl){
  const grids=[...tracks.querySelectorAll('.track-grid')];
  const idx=grids.indexOf(clipEl.parentElement);
  return idx>=0?Math.min(10,idx+1):1;
}
function getClipMixerTargetNode(graph,clipData){
  if(!graph)return null;
  const ins=Number(clipData&&clipData.mixerInsert)||0;
  if(ins>=1&&graph.inserts[ins])return graph.inserts[ins].input;
  return graph.master.input;
}

function schedulePlaylistAudio(){
  stopAllClipAudio();
  if(!playing)return;
  const ctx=ensureAudioCtx();
  const graph=ctx?initMixerAudioGraph(ctx):null;
  const secPerBeat=60/bpm;
  const masterGainVal=(mixerState[0]?mixerState[0].volume/78:1)*(mixerState[0]&&mixerState[0].muted?0:1);
  startMixerMeterLoop();

  playlistClips.forEach(clipData=>{
    const row=clipData.el.closest('.track-row');
    if(!isTrackAudible(row))return;
    if(clipData.type==='pattern'){
      if(!clipData.notes||!clipData.notes.length)return;
      const secPerBeat=60/bpm;
      const clipStartBeat=clipData.startBeat||0;
      const targetNode=getClipMixerTargetNode(graph,clipData)||(ctx?ctx.destination:null);
      const plugins=ensurePatternPlugins(clipData);
      const layerMap=new Map(plugins.map(l=>[l.id,l]));
      const groups=new Map();
      clipData.notes.forEach(n=>{
        const key=n.pluginId||'__default__';
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(n);
      });
      groups.forEach((groupNotes,key)=>{
        const layer=layerMap.get(key);
        const params=(layer&&layer.flKeysParams)||clipData.flKeysParams||DEFAULT_FLKEYS_PARAMS;
        const slideInfo=buildSlideChains(groupNotes);
        groupNotes.forEach(n=>{
          if(n.isSlide)return;
          const noteStartBeat=clipStartBeat+n.startBeat;
          const noteEndBeat=clipStartBeat+slideInfo.endOf.get(n);
          if(position>=noteEndBeat)return;
          const delaySec=Math.max(0,(noteStartBeat-position)*secPerBeat);
          const offsetSec=Math.max(0,(position-noteStartBeat)*secPerBeat);
          const durSec=Math.max(0.05,(noteEndBeat-noteStartBeat)*secPerBeat-offsetSec);
          const chain=slideInfo.chains.get(n)||[];
          const slideOpts=chain.length?{segments:chain.map(sl=>({
            targetMidi:sl.midi,
            startOffset:Math.max(0,(sl.startBeat-n.startBeat)*secPerBeat-offsetSec),
            durSec:Math.max(0.04,(sl.durBeats||0.5)*secPerBeat)
          }))}:null;
          if(ctx){
            if(layer&&layer.baseName==='Harmor'){
              scheduleHarmorNote(ctx,n.midi,ctx.currentTime+delaySec,durSec,layer.harmorParams||DEFAULT_HARMOR_PARAMS,targetNode,slideOpts);
            }else{
              scheduleFlKeysSynthNote(ctx,n.midi,ctx.currentTime+delaySec,durSec,params,targetNode,slideOpts);
            }
          }
        });
      });
      return;
    }
    if(clipData.type!=='audio')return;

    const tempoRatio=getEffectiveTempoRatio(clipData);
    const pitchFactor=Math.pow(2,(clipData.pitch||0)/12);
    const startBeat=clipData.startBeat;
    const durSec=(clipData.durationSec||4)/tempoRatio;
    const endBeat=startBeat+(durSec/secPerBeat);
    if(position>=endBeat)return;

    const delaySec=Math.max(0,(startBeat-position)*secPerBeat);
    const offsetSec=Math.max(0,(position-startBeat)*secPerBeat);
    const levelGain=Math.pow(10,(clipData.levelDb||0)/20);

    if(ctx&&clipData.audioBuffer){
      const src=ctx.createBufferSource();
      const gain=ctx.createGain();
      const baseBuf=clipData.reversed?getReversedAudioBuffer(ctx,clipData.audioBuffer):clipData.audioBuffer;

      let playBuf=baseBuf;
      let playbackRate=tempoRatio;
      let detuneCents=(clipData.pitch||0)*100;

      if(clipData.sync){
        // SYNC ON: time-stretch (pitch preserved), then resample by pitchFactor => independent pitch, locked grid length
        if(!syncBufferReady(ctx,clipData)){renderClipAsync(clipData,false);return;}  // still loading: starts when ready
        playBuf=sharedCacheGet(syncParamsFor(ctx,clipData).key)||baseBuf;
        playbackRate=pitchFactor;
        detuneCents=0;
      }
      // real consumption speed of the buffer (playbackRate x detune)
      const rateEff=clipData.sync?pitchFactor:tempoRatio*Math.pow(2,detuneCents/1200);

      src.buffer=playBuf;
      src.playbackRate.value=playbackRate;
      if(src.detune&&detuneCents!==0)src.detune.value=detuneCents;
      const targetNode=getClipMixerTargetNode(graph,clipData)||(ctx?ctx.destination:null);
      gain.gain.value=Math.max(0,Math.min(2,levelGain));

      const fade=ctx.createGain();
      const nodes=[fade,gain];
      let pannerNode=null;
      src.connect(fade);fade.connect(gain);
      if(ctx.createStereoPanner){
        const panner=ctx.createStereoPanner();
        panner.pan.value=Math.max(-1,Math.min(1,(clipData.pan||0)/100));
        gain.connect(panner);
        panner.connect(targetNode);
        nodes.push(panner);
        pannerNode=panner;
      }else{
        gain.connect(targetNode);
      }

      const when=ctx.currentTime+delaySec;
      const trimStartSec=Math.max(0,clipData.trimStartSec||0);
      // FIX: trim position inside the stretched buffer scales by pitchFactor/tempoRatio (was inverted)
      const bufTrimStart=clipData.sync?(trimStartSec*(pitchFactor/tempoRatio)):trimStartSec;
      const bufOffset=Math.max(0,bufTrimStart+offsetSec*rateEff);
      const remainingPlaySec=Math.max(0.01,durSec-offsetSec);
      if(bufOffset>=playBuf.duration){try{src.disconnect();}catch(_){}nodes.forEach(n=>{try{n.disconnect();}catch(_){}});return;}
      // micro fades remove clicks at clip start / end / cut points
      const fi=0.006, fo=Math.min(0.012,remainingPlaySec*0.5);
      const endT=when+remainingPlaySec;
      fade.gain.setValueAtTime(0,when);
      fade.gain.linearRampToValueAtTime(1,when+fi);
      fade.gain.setValueAtTime(1,Math.max(when+fi,endT-fo));
      fade.gain.linearRampToValueAtTime(0,endT);
      src.start(when,bufOffset,remainingPlaySec*rateEff+0.02);
      const item={src,fade,nodes,clip:clipData,gain,panner:pannerNode};
      src.onended=()=>disposeAudioItem(item);
      activeAudioNodes.push(item);
    }else if(clipData.audioEl){
      const el=clipData.audioEl;
      if(ctx&&graph&&!clipData.mediaSourceNode){
        try{
          clipData.mediaSourceNode=ctx.createMediaElementSource(el);
          const targetNode=getClipMixerTargetNode(graph,clipData)||graph.master.input;
          clipData.mediaSourceNode.connect(targetNode);
        }catch(_){}
      }
      el.volume=Math.max(0,Math.min(1,clipData.mediaSourceNode?levelGain:masterGainVal*levelGain));
      el.playbackRate=Math.max(0.25,Math.min(4,tempoRatio));
      const startFn=()=>{
        if(!playing)return;
        try{el.currentTime=Math.max(0,clipData.trimStartSec||0)+offsetSec*tempoRatio;}catch(_){}
        el.play().catch(()=>{});
      };
      if(delaySec<=0.02){
        startFn();
        activeAudioNodes.push({htmlAudio:el});
      }else{
        const timerId=setTimeout(startFn,delaySec*1000);
        activeAudioNodes.push({htmlAudio:el,timerId});
      }
    }
  });
}

const metronomeBtn=document.getElementById('metronomeBtn');
let metronomeEnabled=false;
function playMetronomeClick(isDownbeat){
  if(!metronomeEnabled)return;
  const ctx=ensureAudioCtx();
  if(!ctx)return;
  const now=ctx.currentTime;
  const osc=ctx.createOscillator();
  const gain=ctx.createGain();
  osc.type='triangle';
  osc.frequency.setValueAtTime(isDownbeat?1320:880,now);
  osc.frequency.exponentialRampToValueAtTime(isDownbeat?660:440,now+0.032);
  gain.gain.setValueAtTime(isDownbeat?0.36:0.22,now);
  gain.gain.exponentialRampToValueAtTime(0.001,now+0.04);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now+0.045);
  if(metronomeBtn){
    metronomeBtn.classList.add('pulse');
    setTimeout(()=>metronomeBtn.classList.remove('pulse'),75);
  }
}
if(metronomeBtn){
  metronomeBtn.addEventListener('click',()=>{
    metronomeEnabled=!metronomeEnabled;
    metronomeBtn.classList.toggle('active',metronomeEnabled);
    metronomeBtn.setAttribute('aria-pressed',String(metronomeEnabled));
    if(metronomeEnabled)ensureAudioCtx();
  });
}

function tick(ts){
  if(!playing)return;
  if(!startStamp)startStamp=ts;
  const dt=(ts-startStamp)/1000;
  startStamp=ts;
  const prevBeat=Math.floor(position);
  position+=dt*(bpm/60);
  const nextBeat=Math.floor(position);
  if(metronomeEnabled&&nextBeat>prevBeat){
    playMetronomeClick(nextBeat%4===0);
  }
  const endBeat=getArrangementEndBeat();
  if(endBeat>0&&position>=endBeat){
    // Nothing left ahead of the playhead: jump back to the start and keep playing.
    position=(playStartBeat<endBeat)?playStartBeat:0;
    startStamp=0;
    stopAllClipAudio();
    schedulePlaylistAudio();
  }
  updateHead();
  frame=requestAnimationFrame(tick);
}
function getArrangementEndBeat(){
  let end=0;
  for(let i=0;i<playlistClips.length;i++){
    const c=playlistClips[i];
    const e=(c.startBeat||0)+(c.durationBeats||0);
    if(e>end)end=e;
  }
  return end>0?end+0.25:0;
}
let playStartBeat=0;
function setPlayheadBeat(beat,updateAnchor=true){
  const clamped=Math.max(0,beat);
  position=clamped;
  if(updateAnchor)playStartBeat=clamped;
  ensurePlaylistBars(clamped+8);
  updateHead();
}

// Drag playhead cap or tap ruler to position the start anchor
const playheadCap=playhead?playhead.querySelector('.playhead-cap'):null;
if(playheadCap){
  playheadCap.addEventListener('pointerdown',e=>{
    e.stopPropagation();
    try{playheadCap.setPointerCapture(e.pointerId);}catch(_){}
    const startX=e.clientX;
    const origBeat=position;
    const pxPerBeat=getPxPerBeat();
    const onMove=ev=>{
      const rawPx=Math.max(0,origBeat*pxPerBeat+(ev.clientX-startX));
      const snappedPx=magnetEnabled&&magnetStepBeats>0?snapPx(rawPx):rawPx;
      setPlayheadBeat(snappedPx/pxPerBeat,true);
    };
    const onUp=ev=>{
      if(ev)ev.stopPropagation();
      playheadCap.removeEventListener('pointermove',onMove);
      playheadCap.removeEventListener('pointerup',onUp);
      playheadCap.removeEventListener('pointercancel',onUp);
      try{if(playheadCap.hasPointerCapture(e.pointerId))playheadCap.releasePointerCapture(e.pointerId);}catch(_){}
      if(playing){
        startStamp=0;
        schedulePlaylistAudio();
      }
    };
    playheadCap.addEventListener('pointermove',onMove);
    playheadCap.addEventListener('pointerup',onUp);
    playheadCap.addEventListener('pointercancel',onUp);
  });
}
if(ruler){
  ruler.addEventListener('pointerdown',e=>{
    if(e.target.closest('.playhead-cap'))return;
    e.stopPropagation();
    try{ruler.setPointerCapture(e.pointerId);}catch(_){}
    const scrubTo=clientX=>{
      const r=ruler.getBoundingClientRect();
      const pxPerBeat=getPxPerBeat();
      const rawPx=Math.max(0,clientX-r.left);
      const snappedPx=magnetEnabled&&magnetStepBeats>0?snapPx(rawPx):rawPx;
      setPlayheadBeat(snappedPx/pxPerBeat,true);
    };
    scrubTo(e.clientX);
    const onMove=ev=>scrubTo(ev.clientX);
    const onUp=ev=>{
      if(ev)ev.stopPropagation();
      ruler.removeEventListener('pointermove',onMove);
      ruler.removeEventListener('pointerup',onUp);
      ruler.removeEventListener('pointercancel',onUp);
      try{if(ruler.hasPointerCapture(e.pointerId))ruler.releasePointerCapture(e.pointerId);}catch(_){}
      if(playing){
        startStamp=0;
        schedulePlaylistAudio();
      }
    };
    ruler.addEventListener('pointermove',onMove);
    ruler.addEventListener('pointerup',onUp);
    ruler.addEventListener('pointercancel',onUp);
  });
}

play.addEventListener('click',()=>{
  playing=!playing;
  play.textContent=playing?'Ⅱ':'▶';
  if(playing){
    playStartBeat=position;
    startStamp=0;
    if(metronomeEnabled&&Math.abs(position-Math.round(position))<0.04){
      playMetronomeClick(Math.round(position)%4===0);
    }
    schedulePlaylistAudio();
    frame=requestAnimationFrame(tick);
  }else{
    cancelAnimationFrame(frame);
    stopAllClipAudio();
    position=playStartBeat;
    updateHead();
    updateMixerMeters();
  }
});
rewind.addEventListener('click',()=>{
  const wasPlaying=playing;
  playing=false;
  play.textContent='▶';
  cancelAnimationFrame(frame);
  stopAllClipAudio();
  if(wasPlaying||Math.abs(position-playStartBeat)>0.01){
    position=playStartBeat;
  }else{
    playStartBeat=0;
    position=0;
  }
  updateHead();
  updateMixerMeters();
});
updateHead();

// Tempo button & modal controls (-1, -10, +1, +10, custom keyboard input, and TAP metronome)
const tempoBtn=document.getElementById('tempoBtn'),
      tempoBtnVal=document.getElementById('tempoBtnVal'),
      tempoOverlay=document.getElementById('tempoOverlay'),
      tempoPanel=document.getElementById('tempoPanel'),
      tempoReadoutWrap=document.getElementById('tempoReadoutWrap'),
      tempoDisplay=document.getElementById('tempoDisplay'),
      tempoInput=document.getElementById('tempoInput'),
      tempoTap=document.getElementById('tempoTap');

function setBpm(next){
  const parsed=Number(next);
  if(!Number.isFinite(parsed))return;
  bpm=Math.round(Math.max(20,Math.min(400,parsed))*10)/10;
  tempoDisplay.textContent=bpm.toFixed(1);
  tempoBtnVal.textContent=Number.isInteger(bpm)?String(bpm):bpm.toFixed(1);
  playlistClips.forEach(c=>{if(c.type==='audio')syncAudioClipWidth(c);});
  clearTimeout(setBpm._t);setBpm._t=setTimeout(prewarmSyncClips,250);   // re-render synced samples after the tempo settles
  if(playing)schedulePlaylistAudio();
}

tempoBtn.addEventListener('click',()=>{
  const open=tempoOverlay.classList.toggle('open');
  tempoOverlay.setAttribute('aria-hidden',String(!open));
});
tempoOverlay.addEventListener('click',e=>{
  if(e.target===tempoOverlay){
    commitTempoInput();
    tempoOverlay.classList.remove('open');
    tempoOverlay.setAttribute('aria-hidden','true');
  }
});
tempoPanel.querySelectorAll('.tempo-step').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const delta=Number(btn.dataset.delta)||0;
    setBpm(bpm+delta);
  });
});

function startTempoEdit(){
  if(tempoReadoutWrap.classList.contains('editing'))return;
  tempoReadoutWrap.classList.add('editing');
  tempoInput.value=bpm.toFixed(1);
  tempoInput.focus();
  tempoInput.select();
}
function commitTempoInput(){
  if(!tempoReadoutWrap.classList.contains('editing'))return;
  const val=parseFloat(String(tempoInput.value).replace(',','.'));
  if(Number.isFinite(val))setBpm(val);
  tempoReadoutWrap.classList.remove('editing');
}
tempoReadoutWrap.addEventListener('click',startTempoEdit);
tempoInput.addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();commitTempoInput();}
  else if(e.key==='Escape'){tempoReadoutWrap.classList.remove('editing');}
});
tempoInput.addEventListener('blur',commitTempoInput);

// Metronome click audio + Tap Tempo calculation
let tapTimes=[];
function playMetronomeClick(){
  try{
    const ctx=ensureAudioCtx();
    if(!ctx)return;
    const now=ctx.currentTime;
    const osc=ctx.createOscillator();
    const gain=ctx.createGain();
    osc.type='triangle';
    osc.frequency.setValueAtTime(1000,now);
    osc.frequency.exponentialRampToValueAtTime(500,now+0.03);
    gain.gain.setValueAtTime(0.35,now);
    gain.gain.exponentialRampToValueAtTime(0.001,now+0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now+0.05);
  }catch(_){}
}

tempoTap.addEventListener('click',()=>{
  playMetronomeClick();
  tempoTap.classList.add('pulse');
  setTimeout(()=>tempoTap.classList.remove('pulse'),110);
  const now=performance.now();
  if(tapTimes.length&&now-tapTimes[tapTimes.length-1]>2000){
    tapTimes=[];
  }
  tapTimes.push(now);
  if(tapTimes.length>6)tapTimes.shift();
  if(tapTimes.length>=2){
    let total=0;
    for(let i=1;i<tapTimes.length;i++)total+=tapTimes[i]-tapTimes[i-1];
    const avgMs=total/(tapTimes.length-1);
    if(avgMs>0)setBpm(60000/avgMs);
  }
});

// Mixer Pop-up Window (Master + Insert 1..10, faders, pan, mute LED, Slot 1..10 FX rack, draggable window)
const mixerBtn=document.getElementById('mixerBtn'),
      rightDrawer=document.getElementById('rightDrawer'),
      rightRackBtn=document.getElementById('rightRackBtn'),
      rightDrawerClose=document.getElementById('rightDrawerClose'),
      rightDrawerBody=document.getElementById('rightDrawerBody'),
      pluginDrawer=document.getElementById('pluginDrawer'),
      pluginDrawerBody=document.getElementById('pluginDrawerBody'),
      pluginDrawerTitle=document.getElementById('pluginDrawerTitle'),
      pluginDrawerTrigger=document.getElementById('pluginDrawerTrigger'),
      pluginDrawerClose=document.getElementById('pluginDrawerClose'),
      mixerWindow=document.getElementById('mixerWindow'),
      mixerChannelsEl=document.getElementById('mixerChannels'),
      mixerSlotsEl=document.getElementById('mixerSlots'),
      mixerTitleEl=document.getElementById('mixerTitle'),
      mixerTitlebar=document.getElementById('mixerTitlebar'),
      mixerMinBtn=document.getElementById('mixerMinBtn'),
      mixerMaxBtn=document.getElementById('mixerMaxBtn'),
      mixerCloseBtn=document.getElementById('mixerCloseBtn'),
      mixerInputSelect=document.getElementById('mixerInputSelect'),
      pluginMenu=document.getElementById('pluginMenu');

const FX_PLUGINS=['(none)','Parametric EQ 2','Fruity Compressor','Fruity Reverb 2','Fruity Delay 3','Fruity Limiter','Fruity Chorus','Fruity Flanger','Fruity Fast Dist','Soundgoodizer'];
const mixerState=Array.from({length:11},(_,i)=>({
  id:i,
  name:i===0?'Master':`Insert ${i}`,
  volume:78,
  pan:0,
  muted:false,
  input:'(none)',
  slots:Array.from({length:10},()=>({plugin:'',mix:100,enabled:true}))
}));
let activeMixerChannel=1, activeSlotIndex=null;

setBpm(120.0);

function toggleMixer(forceState){
  const open=typeof forceState==='boolean'?forceState:!mixerWindow.classList.contains('open');
  mixerWindow.classList.toggle('open',open);
  mixerWindow.setAttribute('aria-hidden',String(!open));
  mixerBtn.classList.toggle('active',open);
  if(!open)closePluginMenu();
}

mixerBtn.addEventListener('click',()=>toggleMixer());
let activeRightTab='audio';
let activeRightView='list';
let pluginRackPattern=null;
function renderRightDrawerList(){
  if(!rightDrawerBody)return;
  if(activeRightTab==='audio'){
    const uniqueMap=new Map();
    playlistClips.forEach(c=>{
      if(c.type!=='audio')return;
      const key=(c.label||'Audio Clip').trim().toLowerCase();
      const prev=uniqueMap.get(key);
      if(!prev||(!prev.audioBuffer&&c.audioBuffer))uniqueMap.set(key,c);
    });
    const audioClips=[...uniqueMap.values()];
    if(!audioClips.length){
      rightDrawerBody.innerHTML='<div class="right-drawer-empty">Belum ada file Audio Clip di project ini.<br>Tambahkan Audio Clip di playlist untuk melihat daftarnya di sini.</div>';
      return;
    }
    rightDrawerBody.innerHTML='';
    audioClips.forEach(c=>{
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='right-clip-item'+(c.el.classList.contains('selected')?' selected':'');
      btn.innerHTML='<div class="clip-head"></div><canvas class="clip-wave"></canvas>';
      btn.querySelector('.clip-head').textContent=c.label||'Audio Clip';
      btn.addEventListener('click',()=>{
        clearPlaylistSelection();
        c.el.classList.add('selected');
        updateClipActionBar();
        renderRightDrawerList();
        const targetLeft=Math.max(0,(c.startBeat||0)*getPxPerBeat()-40);
        workspace.scrollTo({left:targetLeft,behavior:'smooth'});
      });
      rightDrawerBody.appendChild(btn);
      if(c.audioBuffer){
        requestAnimationFrame(()=>drawClipWaveform(btn.querySelector('canvas.clip-wave'),c.audioBuffer,c.reversed));
      }
    });
  }else{
    const patterns=playlistClips.filter(c=>c.type==='pattern').sort((a,b)=>{
      const na=Number((/(\d+)$/.exec(a.label||'')||[0,0])[1]), nb=Number((/(\d+)$/.exec(b.label||'')||[0,0])[1]);
      return na-nb;
    });
    if(!patterns.length){
      rightDrawerBody.innerHTML='<div class="right-drawer-empty">Belum ada Pattern di project ini.<br>Tambahkan Plugin di playlist, lalu buat not di Piano Roll.</div>';
      return;
    }
    rightDrawerBody.innerHTML='';
    patterns.forEach(c=>{
      const item=document.createElement('div');
      item.className='right-clip-item right-pattern-item'+(c.el.classList.contains('selected')?' selected':'');
      item.setAttribute('role','button');
      item.tabIndex=0;
      const noteCount=(c.notes||[]).length;
      item.innerHTML='<div class="clip-head"><span class="rp-name"></span><span class="rp-count"></span><button type="button" class="rp-edit" title="Buka Piano Roll" aria-label="Buka Piano Roll">✎</button></div><canvas class="clip-wave"></canvas>';
      item.querySelector('.rp-name').textContent=c.label||'Pattern';
      item.querySelector('.rp-count').textContent=noteCount?(noteCount+' not'):'kosong';
      item.querySelector('.rp-edit').addEventListener('click',ev=>{
        ev.stopPropagation();
        openPianoRollForClip(c);
      });
      item.addEventListener('click',()=>{
        clearPlaylistSelection();
        c.el.classList.add('selected');
        updateClipActionBar();
        renderRightDrawerList();
        const targetLeft=Math.max(0,(c.startBeat||0)*getPxPerBeat()-40);
        workspace.scrollTo({left:targetLeft,behavior:'smooth'});
      });
      rightDrawerBody.appendChild(item);
      requestAnimationFrame(()=>drawNotesOnCanvas(item.querySelector('canvas.clip-wave'),c.notes,Math.max(c.durationBeats||3,1)));
    });
  }
}

let pluginLayerSeq=1;
function nextPluginLayerId(clip){
  const used=new Set((clip&&Array.isArray(clip.plugins)?clip.plugins:[]).map(p=>p.id));
  let id='plg_'+(pluginLayerSeq++);
  while(used.has(id))id='plg_'+(pluginLayerSeq++);
  return id;
}
function nextPluginLayerName(clip,baseName){
  const existing=new Set((clip&&Array.isArray(clip.plugins)?clip.plugins:[]).map(p=>p.name));
  if(!existing.has(baseName))return baseName;
  let n=2;
  while(existing.has(baseName+' '+n))n++;
  return baseName+' '+n;
}
function ensurePatternPlugins(clip){
  if(!clip)return [];
  if(!Array.isArray(clip.plugins))clip.plugins=[];
  if(!clip.plugins.length){
    const legacyNames=Array.isArray(clip.pluginNames)?clip.pluginNames.slice():[];
    if(clip.pluginName&&!legacyNames.includes(clip.pluginName))legacyNames.unshift(clip.pluginName);
    if(legacyNames.length){
      legacyNames.forEach((rawName,idx)=>{
        const baseName=String(rawName).replace(/\s+\d+$/,'');
        clip.plugins.push({
          id:nextPluginLayerId(clip),
          name:rawName,
          baseName,
          flKeysParams:idx===0&&clip.flKeysParams?{...clip.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS}
        });
      });
    }else if(Array.isArray(clip.notes)&&clip.notes.length){
      clip.plugins.push({
        id:nextPluginLayerId(clip),
        name:'FL Keys',
        baseName:'FL Keys',
        flKeysParams:clip.flKeysParams?{...clip.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS}
      });
    }
  }else{
    clip.plugins.forEach(p=>{
      if(!p.id)p.id=nextPluginLayerId(clip);
      if(!p.baseName)p.baseName=String(p.name||'FL Keys').replace(/\s+\d+$/,'');
      if(!p.flKeysParams)p.flKeysParams={...DEFAULT_FLKEYS_PARAMS};
      if(!p.harmorParams)p.harmorParams={...DEFAULT_HARMOR_PARAMS};
    });
  }
  if(clip.plugins.length&&Array.isArray(clip.notes)){
    const fallbackId=(clip.plugins.find(p=>p.baseName==='FL Keys')||clip.plugins[0]).id;
    clip.notes.forEach(n=>{if(!n.pluginId)n.pluginId=fallbackId;});
  }
  clip.pluginNames=clip.plugins.map(p=>p.name);
  clip.pluginName=clip.pluginNames[0]||'';
  return clip.plugins;
}
function addPluginLayerToPattern(clip,baseName){
  ensurePatternPlugins(clip);
  const layer={
    id:nextPluginLayerId(clip),
    name:nextPluginLayerName(clip,baseName),
    baseName,
    flKeysParams:{...DEFAULT_FLKEYS_PARAMS},
    harmorParams:{...DEFAULT_HARMOR_PARAMS}
  };
  clip.plugins.push(layer);
  clip.pluginNames=clip.plugins.map(p=>p.name);
  if(!clip.pluginName)clip.pluginName=layer.name;
  if(Array.isArray(clip.notes)&&clip.plugins.length===1){
    clip.notes.forEach(n=>{if(!n.pluginId)n.pluginId=layer.id;});
  }
  return layer;
}
function renderPatternPluginRack(){
  if(!pluginDrawerBody)return;
  const clip=pluginRackPattern;
  pluginDrawerBody.innerHTML='';
  if(pluginDrawerTitle)pluginDrawerTitle.textContent=clip?(clip.label||'Pattern 1'):'Pattern';
  const heading=document.createElement('div');
  heading.className='pattern-plugin-title';
  heading.textContent='Plugin';
  pluginDrawerBody.appendChild(heading);
  const plugins=clip?ensurePatternPlugins(clip):[];
  if(plugins.length){
    plugins.forEach(layer=>{
      const card=document.createElement('button');
      card.type='button';
      card.className='pattern-plugin-card';
      const icon=document.createElement('span');
      icon.className='pattern-plugin-icon';
      icon.textContent='♫';
      const label=document.createElement('span');
      label.className='pattern-plugin-name';
      label.textContent=layer.name;
      const open=document.createElement('span');
      open.className='pattern-plugin-open';
      open.textContent='›';
      card.append(icon,label,open);
      card.addEventListener('click',()=>{
        if(!clip)return;
        if(layer.baseName==='Harmor')openHarmorWindow(clip,layer);
        else if(layer.baseName==='FL Keys')openFlKeysWindow(clip,layer);
      });
      pluginDrawerBody.appendChild(card);
    });
  }else{
    const empty=document.createElement('div');
    empty.className='right-drawer-empty';
    empty.textContent='Belum ada Plugin pada '+(clip?(clip.label||'Pattern ini'):'Pattern ini')+'. Tekan + untuk menambahkan Plugin.';
    pluginDrawerBody.appendChild(empty);
  }
  const actions=document.createElement('div');
  actions.className='pattern-plugin-actions';
  const add=document.createElement('button');
  add.type='button';
  add.className='pattern-plugin-add';
  add.title='Tambah Plugin';
  add.setAttribute('aria-label','Tambah Plugin');
  add.innerHTML='<span class="pattern-plugin-plus">+</span><span>Plugin</span>';
  add.addEventListener('click',renderPatternPluginChoices);
  actions.appendChild(add);
  if(clip)actions.appendChild(buildPatternMixerRoute(clip));
  pluginDrawerBody.appendChild(actions);
}

// Mixer routing for a pattern: [◀] (☷ mixer button) [▶], label shows Master / Insert N.
// Tapping the mixer button sends a Master pattern to the first free insert and opens the mixer on it,
// so effects can be added right away.
function selectMixerChannel(id){
  const n=Math.max(0,Math.min(10,Number(id)||0));
  activeMixerChannel=n;activeSlotIndex=null;
  if(typeof closePluginMenu==='function')closePluginMenu();
  renderMixerChannels();renderMixerSlots();
}
function setPatternMixerInsert(clip,ins){
  const next=Math.max(0,Math.min(10,Number(ins)||0));
  if((Number(clip.mixerInsert)||0)===next)return;
  clip.mixerInsert=next;
  commitPlaylistHistory();
  if(playing)schedulePlaylistAudio();
  if(pluginRackPattern===clip&&pluginDrawer&&pluginDrawer.classList.contains('open'))renderPatternPluginRack();
}
function firstFreeMixerInsert(exceptClip){
  const used=new Set(playlistClips.filter(c=>c!==exceptClip).map(c=>Number(c.mixerInsert)||0));
  for(let i=1;i<=10;i++)if(!used.has(i))return i;
  return 1;
}
function buildPatternMixerRoute(clip){
  const ins=Math.max(0,Math.min(10,Number(clip.mixerInsert)||0));
  const wrap=document.createElement('div');
  wrap.className='pattern-mixer-route'+(ins>0?' is-insert':'');
  const prev=document.createElement('button');
  prev.type='button';prev.className='pmr-arrow';prev.textContent='◀';
  prev.setAttribute('aria-label','Insert sebelumnya');prev.disabled=ins<=0;
  const mid=document.createElement('div');
  mid.className='pmr-mid';
  const btn=document.createElement('button');
  btn.type='button';btn.className='pmr-btn';
  btn.title='Kirim pattern ke Mixer untuk menambah effect';
  btn.setAttribute('aria-label','Mixer');
  btn.innerHTML='<span>☷</span>';
  const lab=document.createElement('small');
  lab.textContent=ins===0?'Master':'Insert '+ins;
  mid.append(btn,lab);
  const next=document.createElement('button');
  next.type='button';next.className='pmr-arrow';next.textContent='▶';
  next.setAttribute('aria-label','Insert berikutnya');next.disabled=ins>=10;
  prev.addEventListener('click',()=>setPatternMixerInsert(clip,ins-1));
  next.addEventListener('click',()=>setPatternMixerInsert(clip,ins+1));
  btn.addEventListener('click',()=>{
    let target=Number(clip.mixerInsert)||0;
    if(target===0){target=firstFreeMixerInsert(clip);setPatternMixerInsert(clip,target);}
    selectMixerChannel(target);
    toggleMixer(true);
  });
  wrap.append(prev,mid,next);
  return wrap;
}
function renderPatternPluginChoices(){
  if(!pluginDrawerBody)return;
  pluginDrawerBody.innerHTML='';
  const heading=document.createElement('div');
  heading.className='pattern-plugin-title';
  heading.textContent=(pluginRackPattern?.label||'Pattern 1')+' · Tambah Plugin';
  pluginDrawerBody.appendChild(heading);
  ['Harmor','FL Keys','3x Osc','Fruity DX10','Sytrus','MiniSynth'].forEach(name=>{
    const opt=document.createElement('button');
    opt.type='button';
    opt.className='pattern-plugin-choice';
    opt.textContent=name;
    opt.addEventListener('click',()=>{
      let createdLayer=null;
      if(!pluginRackPattern||!playlistClips.includes(pluginRackPattern)){
        const firstGrid=tracks?tracks.querySelector('.track-grid'):null;
        if(!firstGrid)return;
        let maxNum=0;
        playlistClips.forEach(c=>{const m=/^Pattern (\d+)$/.exec(c.label||'');if(m)maxNum=Math.max(maxNum,Number(m[1]));});
        pluginRackPattern=createClipElement({
          type:'pattern',
          label:'Pattern '+(maxNum+1),
          gridEl:firstGrid,
          startBeat:0,
          durationBeats:3
        });
        createdLayer=addPluginLayerToPattern(pluginRackPattern,name);
        activePatternClip=pluginRackPattern;
        renderRightDrawerList();
      }else{
        createdLayer=addPluginLayerToPattern(pluginRackPattern,name);
      }
      commitPlaylistHistory();
      renderPatternPluginRack();
      if(name==='Harmor')openHarmorWindow(pluginRackPattern,createdLayer);
      else if(name==='FL Keys')openFlKeysWindow(pluginRackPattern,createdLayer);
    });
    pluginDrawerBody.appendChild(opt);
  });
  const back=document.createElement('button');
  back.type='button';
  back.className='samples-back';
  back.textContent='← Kembali';
  back.addEventListener('click',renderPatternPluginRack);
  pluginDrawerBody.appendChild(back);
}
function setPluginDrawerOpen(open){
  if(!pluginDrawer)return;
  pluginDrawer.classList.toggle('open',Boolean(open));
  pluginDrawer.setAttribute('aria-hidden',String(!open));
  if(pluginDrawerTrigger)pluginDrawerTrigger.classList.toggle('active',Boolean(open));
  if(open)renderPatternPluginRack();
}
function openPatternPluginRack(){
  const selected=playlistClips.find(c=>c.type==='pattern'&&c.el.classList.contains('selected'));
  const validActive=activePatternClip&&playlistClips.includes(activePatternClip)?activePatternClip:null;
  pluginRackPattern=selected||validActive||playlistClips.filter(c=>c.type==='pattern').slice(-1)[0]||null;
  setPluginDrawerOpen(true);
}

if(rightDrawer){
  rightDrawer.querySelectorAll('.right-tab').forEach(tab=>{
    tab.addEventListener('click',()=>{
      activeRightTab=tab.dataset.rtab||'audio';
      activeRightView='list';
      rightDrawer.querySelectorAll('.right-tab').forEach(t=>{
        const isAct=t===tab;
        t.classList.toggle('active',isAct);
        t.setAttribute('aria-selected',String(isAct));
      });
      renderRightDrawerList();
    });
  });
}
function setRightDrawerOpen(open){
  if(!rightDrawer)return;
  rightDrawer.style.transform='';
  rightDrawer.classList.toggle('open',Boolean(open));
  rightDrawer.setAttribute('aria-hidden',String(!open));
  if(rightRackBtn)rightRackBtn.classList.toggle('active',Boolean(open));
  if(open)renderRightDrawerList();
  document.dispatchEvent(new CustomEvent('rightpanel:toggle',{detail:{open:Boolean(open)}}));
}
if(rightDrawerClose)rightDrawerClose.addEventListener('click',()=>setRightDrawerOpen(false));
if(pluginDrawerTrigger)pluginDrawerTrigger.addEventListener('click',()=>{
  if(pluginDrawer&&pluginDrawer.classList.contains('open'))setPluginDrawerOpen(false);
  else openPatternPluginRack();
});
if(pluginDrawerClose)pluginDrawerClose.addEventListener('click',()=>setPluginDrawerOpen(false));
if(rightRackBtn&&rightDrawer){
  let rdStartX=0, rdDragging=false, rdWasOpen=false, rdWidth=260;
  rightRackBtn.addEventListener('pointerdown',e=>{
    e.stopPropagation();
    try{rightRackBtn.setPointerCapture(e.pointerId);}catch(_){}
    rdStartX=e.clientX;
    rdDragging=false;
    rdWasOpen=rightDrawer.classList.contains('open');
    rdWidth=rightDrawer.offsetWidth||260;
  });
  rightRackBtn.addEventListener('pointermove',e=>{
    if(e.buttons===0&&e.pointerType==='mouse')return;
    const dx=e.clientX-rdStartX;
    if(!rdDragging&&Math.abs(dx)>5){
      rdDragging=true;
      rightDrawer.classList.add('dragging');
    }
    if(rdDragging){
      const baseTx=rdWasOpen?0:rdWidth;
      const nextTx=Math.max(0,Math.min(rdWidth,baseTx+dx));
      rightDrawer.style.transform=`translateX(${nextTx}px)`;
    }
  });
  const endRightDrag=e=>{
    if(e)e.stopPropagation();
    try{if(rightRackBtn.hasPointerCapture(e.pointerId))rightRackBtn.releasePointerCapture(e.pointerId);}catch(_){}
    if(rdDragging){
      rightDrawer.classList.remove('dragging');
      const dx=(e?e.clientX:rdStartX)-rdStartX;
      const baseTx=rdWasOpen?0:rdWidth;
      const finalTx=Math.max(0,Math.min(rdWidth,baseTx+dx));
      setRightDrawerOpen(finalTx<rdWidth*0.5);
    }else{
      setRightDrawerOpen(!rdWasOpen);
    }
    rdDragging=false;
  };
  rightRackBtn.addEventListener('pointerup',endRightDrag);
  rightRackBtn.addEventListener('pointercancel',endRightDrag);
}
mixerMinBtn.addEventListener('click',()=>toggleMixer(false));
mixerCloseBtn.addEventListener('click',()=>toggleMixer(false));
mixerMaxBtn.addEventListener('click',()=>{
  mixerWindow.classList.toggle('maximized');
});

mixerInputSelect.addEventListener('change',()=>{
  mixerState[activeMixerChannel].input=mixerInputSelect.value;
});

function closePluginMenu(){
  pluginMenu.classList.remove('open');
  pluginMenu.setAttribute('aria-hidden','true');
  activeSlotIndex=null;
}

function openPluginMenu(slotIdx,anchorEl){
  activeSlotIndex=slotIdx;
  const currentPlugin=mixerState[activeMixerChannel].slots[slotIdx].plugin||'(none)';
  pluginMenu.innerHTML='';
  FX_PLUGINS.forEach(name=>{
    const opt=document.createElement('button');
    opt.type='button';
    opt.className='plugin-option'+(name===currentPlugin?' selected':'');
    opt.textContent=name;
    opt.addEventListener('click',e=>{
      e.stopPropagation();
      const slot=mixerState[activeMixerChannel].slots[slotIdx];
      slot.plugin=name==='(none)'?'':name;
      if(slot.plugin==='Fruity Reverb 2')ensureReverbParams(slot);
      if(slot.plugin==='Parametric EQ 2')ensurePeq2Params(slot);
      rebuildChannelFX(activeMixerChannel);
      closePluginMenu();
      renderMixerSlots();
      if(slot.plugin==='Fruity Reverb 2')openReverbWindow(activeMixerChannel,slotIdx);
      else if(slot.plugin==='Parametric EQ 2')openPeq2Window(activeMixerChannel,slotIdx);
    });
    pluginMenu.appendChild(opt);
  });
  const winRect=mixerWindow.getBoundingClientRect();
  const slotRect=anchorEl.getBoundingClientRect();
  const top=Math.min(winRect.height-196,Math.max(28,slotRect.bottom-winRect.top));
  pluginMenu.style.top=top+'px';
  pluginMenu.classList.add('open');
  pluginMenu.setAttribute('aria-hidden','false');
}

function renderMixerChannels(){
  mixerChannelsEl.innerHTML='';
  mixerState.forEach(ch=>{
    const strip=document.createElement('div');
    strip.className='mixer-strip'+(ch.id===0?' master':'')+(ch.id===activeMixerChannel?' active':'')+(ch.muted?' muted':'');
    strip.innerHTML=`
      <div class="mixer-meter"><div class="mixer-meter-fill" style="height:0%"></div></div>
      <div class="mixer-ch-label">${ch.name}</div>
      <button type="button" class="mixer-led" aria-label="Mute ${ch.name}" title="Mute / Aktifkan ${ch.name}"></button>
      <div class="mixer-knob" style="--angle:${ch.pan*1.35}deg" title="Pan / Stereo"></div>
      <div class="mixer-fader-wrap"><div class="mixer-fader-track"><div class="mixer-fader-thumb" style="--fader-pct:${ch.volume}%"></div></div></div>
    `;
    strip.addEventListener('click',()=>{
      if(activeMixerChannel!==ch.id){
        activeMixerChannel=ch.id;
        closePluginMenu();
        renderMixerChannels();
        renderMixerSlots();
      }
    });
    const led=strip.querySelector('.mixer-led');
    led.addEventListener('click',e=>{
      e.stopPropagation();
      ch.muted=!ch.muted;
      strip.classList.toggle('muted',ch.muted);
      applyMixerChannelParams(ch.id);
    });
    const knob=strip.querySelector('.mixer-knob');
    knob.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      knob.setPointerCapture(e.pointerId);
      const startY=e.clientY, startPan=ch.pan;
      const onMove=ev=>{
        ch.pan=Math.max(-100,Math.min(100,Math.round(startPan+(startY-ev.clientY)*1.2)));
        knob.style.setProperty('--angle',(ch.pan*1.35)+'deg');
        applyMixerChannelParams(ch.id);
      };
      const onUp=()=>{
        knob.removeEventListener('pointermove',onMove);
        knob.removeEventListener('pointerup',onUp);
        knob.removeEventListener('pointercancel',onUp);
        rebuildChannelFX(activeMixerChannel);
      };
      knob.addEventListener('pointermove',onMove);
      knob.addEventListener('pointerup',onUp);
      knob.addEventListener('pointercancel',onUp);
    });
    knob.addEventListener('dblclick',e=>{
      e.stopPropagation();
      ch.pan=0;
      knob.style.setProperty('--angle','0deg');
      applyMixerChannelParams(ch.id);
    });

    const faderWrap=strip.querySelector('.mixer-fader-wrap');
    const thumb=strip.querySelector('.mixer-fader-thumb');
    const meterFill=strip.querySelector('.mixer-meter-fill');
    const updateFaderFromY=clientY=>{
      const r=faderWrap.getBoundingClientRect();
      const pct=Math.max(0,Math.min(100,Math.round(((r.bottom-clientY)/r.height)*100)));
      ch.volume=pct;
      thumb.style.setProperty('--fader-pct',pct+'%');
      applyMixerChannelParams(ch.id);
    };
    faderWrap.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      faderWrap.setPointerCapture(e.pointerId);
      updateFaderFromY(e.clientY);
      const onMove=ev=>updateFaderFromY(ev.clientY);
      const onUp=()=>{
        faderWrap.removeEventListener('pointermove',onMove);
        faderWrap.removeEventListener('pointerup',onUp);
        faderWrap.removeEventListener('pointercancel',onUp);
      };
      faderWrap.addEventListener('pointermove',onMove);
      faderWrap.addEventListener('pointerup',onUp);
      faderWrap.addEventListener('pointercancel',onUp);
    });
    faderWrap.addEventListener('dblclick',e=>{
      e.stopPropagation();
      ch.volume=78;
      thumb.style.setProperty('--fader-pct','78%');
      applyMixerChannelParams(ch.id);
    });

    mixerChannelsEl.appendChild(strip);
  });
}

function renderMixerSlots(){
  const ch=mixerState[activeMixerChannel];
  mixerTitleEl.textContent=`Mixer - ${ch.name}`;
  mixerInputSelect.value=ch.input;
  mixerSlotsEl.innerHTML='';
  ch.slots.forEach((slot,idx)=>{
    const row=document.createElement('div');
    const hasPlugin=Boolean(slot.plugin);
    row.className='mixer-slot'+(hasPlugin?'':' empty')+(slot.enabled?'':' bypassed');
    row.innerHTML=`
      <div class="mixer-slot-name"><span class="mixer-slot-arrow">▾</span><span>${hasPlugin?slot.plugin:`Slot ${idx+1}`}</span></div>
      <div class="mixer-slot-right">
        <div class="mixer-slot-knob" style="--angle:${-135+slot.mix*2.7}deg" title="Mix level (${slot.mix}%)"></div>
        <button type="button" class="mixer-slot-led" aria-label="Toggle Slot ${idx+1}" title="Aktifkan / Matikan Efek"></button>
      </div>
    `;
    row.addEventListener('click',e=>{
      e.stopPropagation();
      const arrowClick=Boolean(e.target.closest('.mixer-slot-arrow'));
      if(!arrowClick&&slot.plugin==='Fruity Reverb 2'){
        closePluginMenu();
        openReverbWindow(activeMixerChannel,idx);
        return;
      }
      if(!arrowClick&&slot.plugin==='Parametric EQ 2'){
        closePluginMenu();
        openPeq2Window(activeMixerChannel,idx);
        return;
      }
      if(activeSlotIndex===idx&&pluginMenu.classList.contains('open'))closePluginMenu();
      else openPluginMenu(idx,row);
    });
    const led=row.querySelector('.mixer-slot-led');
    led.addEventListener('click',e=>{
      e.stopPropagation();
      slot.enabled=!slot.enabled;
      row.classList.toggle('bypassed',!slot.enabled);
      rebuildChannelFX(activeMixerChannel);
    });
    const knob=row.querySelector('.mixer-slot-knob');
    knob.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      knob.setPointerCapture(e.pointerId);
      const startY=e.clientY, startMix=slot.mix;
      const onMove=ev=>{
        slot.mix=Math.max(0,Math.min(100,Math.round(startMix+(startY-ev.clientY)*1.2)));
        knob.style.setProperty('--angle',(-135+slot.mix*2.7)+'deg');
      };
      const onUp=()=>{
        knob.removeEventListener('pointermove',onMove);
        knob.removeEventListener('pointerup',onUp);
        knob.removeEventListener('pointercancel',onUp);
      };
      knob.addEventListener('pointermove',onMove);
      knob.addEventListener('pointerup',onUp);
      knob.addEventListener('pointercancel',onUp);
    });
    mixerSlotsEl.appendChild(row);
  });
}

// Drag Mixer window by its titlebar
mixerTitlebar.addEventListener('pointerdown',e=>{
  if(e.target.closest('button')||mixerWindow.classList.contains('maximized'))return;
  mixerTitlebar.setPointerCapture(e.pointerId);
  const rect=mixerWindow.getBoundingClientRect();
  mixerWindow.style.left=rect.left+'px';
  mixerWindow.style.top=rect.top+'px';
  mixerWindow.style.transform='none';
  const startX=e.clientX, startY=e.clientY, origL=rect.left, origT=rect.top;
  const onMove=ev=>{
    const maxL=Math.max(0,window.innerWidth-rect.width);
    const maxT=Math.max(0,window.innerHeight-rect.height);
    mixerWindow.style.left=Math.max(0,Math.min(maxL,origL+(ev.clientX-startX)))+'px';
    mixerWindow.style.top=Math.max(0,Math.min(maxT,origT+(ev.clientY-startY)))+'px';
  };
  const onUp=()=>{
    mixerTitlebar.removeEventListener('pointermove',onMove);
    mixerTitlebar.removeEventListener('pointerup',onUp);
    mixerTitlebar.removeEventListener('pointercancel',onUp);
  };
  mixerTitlebar.addEventListener('pointermove',onMove);
  mixerTitlebar.addEventListener('pointerup',onUp);
  mixerTitlebar.addEventListener('pointercancel',onUp);
});

document.addEventListener('click',e=>{
  if(pluginMenu.classList.contains('open')&&!pluginMenu.contains(e.target))closePluginMenu();
});

renderMixerChannels();
renderMixerSlots();

// +Clip / Paste quick actions, Samples Drawer, Clip Action Bar (Copy, Delete, Snap), and Audio Clip Bar
const gridQuickActions=document.getElementById('gridQuickActions'),
      addClipBtn=document.getElementById('addClipBtn'),
      pasteClipBtn=document.getElementById('pasteClipBtn'),
      clipActionBar=document.getElementById('clipActionBar'),
      clipCopyBtn=document.getElementById('clipCopyBtn'),
      clipDeleteBtn=document.getElementById('clipDeleteBtn'),
      clipSnapBtn=document.getElementById('clipSnapBtn'),
      audioClipBar=document.getElementById('audioClipBar'),
      acLevel=document.getElementById('acLevel'),
      acLevelLabel=document.getElementById('acLevelLabel'),
      acPan=document.getElementById('acPan'),
      acPanLabel=document.getElementById('acPanLabel'),
      acSpeed=document.getElementById('acSpeed'),
      acSpeedLabel=document.getElementById('acSpeedLabel'),
      acPitch=document.getElementById('acPitch'),
      acPitchLabel=document.getElementById('acPitchLabel'),
      acRevBtn=document.getElementById('acRevBtn'),
      acSyncBtn=document.getElementById('acSyncBtn'),
      samplesDrawer=document.getElementById('samplesDrawer'),
      samplesTitle=document.getElementById('samplesTitle'),
      samplesBody=document.getElementById('samplesBody'),
      samplesPlugins=document.getElementById('samplesPlugins'),
      samplesClose=document.getElementById('samplesClose'),
      samplesBack=document.getElementById('samplesBack'),
      pickAudioClip=document.getElementById('pickAudioClip'),
      pickPlugin=document.getElementById('pickPlugin'),
      audioFileInput=document.getElementById('audioFileInput');

let pendingClipTarget=null;

function getSelectedAudioClipData(){
  const selectedAll=playlistClips.filter(c=>c.el.classList.contains('selected'));
  if(selectedAll.length!==1)return null;
  return selectedAll[0].type==='audio'?selectedAll[0]:null;
}

function formatPanLabel(val){
  if(val===0)return 'Pan: center';
  return val<0?`Pan: ${Math.abs(val)}% L`:`Pan: ${val}% R`;
}

const clipMixerRoute=document.getElementById('clipMixerRoute');
const clipMixerPrev=document.getElementById('clipMixerPrev');
const clipMixerNext=document.getElementById('clipMixerNext');
const clipMixerCircle=document.getElementById('clipMixerCircle');
function updateClipMixerRouteUI(ins){
  if(!clipMixerCircle)return;
  const val=Math.max(0,Math.min(10,Number(ins)||0));
  clipMixerCircle.textContent=val===0?'Master':'Insert '+val;
  clipMixerCircle.classList.toggle('is-insert',val>0);
  if(clipMixerPrev)clipMixerPrev.disabled=val<=0;
  if(clipMixerNext)clipMixerNext.disabled=val>=10;
}
function stepSelectedClipInsert(delta){
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  const nextIns=Math.max(0,Math.min(10,(Number(ac.mixerInsert)||0)+delta));
  if(nextIns===(Number(ac.mixerInsert)||0))return;
  const selectedAudio=playlistClips.filter(c=>c.type==='audio'&&c.el.classList.contains('selected'));
  const graph=audioCtx?initMixerAudioGraph(audioCtx):null;
  selectedAudio.forEach(c=>{
    c.mixerInsert=nextIns;
    if(c.mediaSourceNode&&graph){
      try{c.mediaSourceNode.disconnect();}catch(_){}
      c.mediaSourceNode.connect(getClipMixerTargetNode(graph,c)||graph.master.input);
    }
  });
  updateClipMixerRouteUI(nextIns);
  commitPlaylistHistory();
  if(playing)schedulePlaylistAudio();
}
if(clipMixerPrev)clipMixerPrev.addEventListener('click',e=>{e.stopPropagation();stepSelectedClipInsert(-1);});
if(clipMixerNext)clipMixerNext.addEventListener('click',e=>{e.stopPropagation();stepSelectedClipInsert(1);});
if(clipMixerCircle)clipMixerCircle.addEventListener('click',e=>{
  e.stopPropagation();
  const ac=getSelectedAudioClipData();
  if(ac&&typeof selectMixerChannel==='function')selectMixerChannel(Number(ac.mixerInsert)||0);
  toggleMixer(true);
});
function updateAudioClipBar(){
  const ac=getSelectedAudioClipData();
  if(!ac||hidden){
    audioClipBar.classList.remove('visible');
    audioClipBar.setAttribute('aria-hidden','true');
    if(clipMixerRoute){
      clipMixerRoute.classList.remove('visible');
      clipMixerRoute.setAttribute('aria-hidden','true');
    }
    return;
  }
  if(clipMixerRoute){
    updateClipMixerRouteUI(ac.mixerInsert||0);
    clipMixerRoute.classList.add('visible');
    clipMixerRoute.setAttribute('aria-hidden','false');
  }
  acLevel.value=ac.levelDb;
  acLevelLabel.textContent=`Level: ${ac.levelDb>0?'+':''}${Number(ac.levelDb).toFixed(1)} dB`;
  acPan.value=ac.pan;
  acPanLabel.textContent=formatPanLabel(ac.pan);
  acSpeed.value=ac.speed;
  acSpeedLabel.textContent=`Speed: ${Number(ac.speed).toFixed(1)}x`;
  acPitch.value=ac.pitch;
  acPitchLabel.textContent=`Pitch: ${ac.pitch>0?'+':''}${ac.pitch} semitones`;
  acRevBtn.classList.toggle('active',Boolean(ac.reversed));
  acSyncBtn.classList.toggle('active',Boolean(ac.sync));
  audioClipBar.classList.add('visible');
  audioClipBar.setAttribute('aria-hidden','false');
}

acLevel.addEventListener('input',()=>{
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  ac.levelDb=parseFloat(acLevel.value)||0;
  acLevelLabel.textContent=`Level: ${ac.levelDb>0?'+':''}${ac.levelDb.toFixed(1)} dB`;
  propagateSampleProps(ac,false);
  applyLiveClipMix(ac);
});
acLevel.addEventListener('dblclick',()=>{
  acLevel.value=0;
  acLevel.dispatchEvent(new Event('input'));
});

acPan.addEventListener('input',()=>{
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  ac.pan=parseInt(acPan.value,10)||0;
  acPanLabel.textContent=formatPanLabel(ac.pan);
  propagateSampleProps(ac,false);
  applyLiveClipMix(ac);
});
acPan.addEventListener('dblclick',()=>{
  acPan.value=0;
  acPan.dispatchEvent(new Event('input'));
});

acSpeed.addEventListener('input',()=>{
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  ac.speed=parseFloat(acSpeed.value)||1;
  acSpeedLabel.textContent=`Speed: ${ac.speed.toFixed(1)}x`;
  syncAudioClipWidth(ac);
  propagateSampleProps(ac,false);
  if(ac.audioBuffer)drawClipWaveform(ac.el.querySelector('canvas.clip-wave'),ac.audioBuffer,ac.reversed,ac.trimStartSec,ac.durationSec);
  commitPlaylistHistory();
  renderRightDrawerList();
  schedulePlaylistAudioSoon();
});
acSpeed.addEventListener('dblclick',()=>{
  acSpeed.value=1;
  acSpeed.dispatchEvent(new Event('input'));
});

acPitch.addEventListener('input',()=>{
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  ac.pitch=parseInt(acPitch.value,10)||0;
  acPitchLabel.textContent=`Pitch: ${ac.pitch>0?'+':''}${ac.pitch} semitones`;
  propagateSampleProps(ac,false);
  schedulePlaylistAudioSoon();
});
acPitch.addEventListener('dblclick',()=>{
  acPitch.value=0;
  acPitch.dispatchEvent(new Event('input'));
});

acRevBtn.addEventListener('click',()=>{
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  ac.reversed=!ac.reversed;
  acRevBtn.classList.toggle('active',ac.reversed);
  propagateSampleProps(ac,true);
  if(ac.audioBuffer)drawClipWaveform(ac.el.querySelector('canvas.clip-wave'),ac.audioBuffer,ac.reversed,ac.trimStartSec,ac.durationSec);
  commitPlaylistHistory();
  renderRightDrawerList();
  if(playing)schedulePlaylistAudio();
});

acSyncBtn.addEventListener('click',()=>{
  const ac=getSelectedAudioClipData();
  if(!ac)return;
  ac.sync=!ac.sync;
  if(ac.sync)ac.baseBpm=ac.baseBpm||bpm;
  acSyncBtn.classList.toggle('active',ac.sync);
  syncAudioClipWidth(ac);
  propagateSampleProps(ac,false);
  prewarmSyncClips();
  if(ac.audioBuffer)drawClipWaveform(ac.el.querySelector('canvas.clip-wave'),ac.audioBuffer,ac.reversed,ac.trimStartSec,ac.durationSec);
  if(playing)schedulePlaylistAudio();
});

function showAddClipAt(gridEl,clientX,clientY){
  const pt=toTracksCoords(clientX,clientY);
  const gr=gridEl.getBoundingClientRect();
  const gridLeftLocal=clientX-gr.left;
  pendingClipTarget={gridEl,xLocal:snapPx(Math.max(0,gridLeftLocal))};
  pasteClipBtn.hidden=clipClipboard.length===0;
  gridQuickActions.style.left=pt.x+'px';
  gridQuickActions.style.top=pt.y+'px';
  gridQuickActions.classList.add('visible');
}

function hideAddClip(){
  gridQuickActions.classList.remove('visible');
}

function hideClipActionBar(){
  clipActionBar.classList.remove('visible');
  clipActionBar.setAttribute('aria-hidden','true');
}

function updateClipActionBar(){
  const selected=[...tracks.querySelectorAll('.clip.selected,.audio-clip.selected,.pattern.selected')];
  updateAudioClipBar();
  if(!selected.length){
    hideClipActionBar();
    return;
  }
  const tr=tracks.getBoundingClientRect();
  let minX=Infinity, minY=Infinity, maxY=-Infinity;
  selected.forEach(el=>{
    const r=el.getBoundingClientRect();
    minX=Math.min(minX,r.left-tr.left);
    minY=Math.min(minY,r.top-tr.top);
    maxY=Math.max(maxY,r.bottom-tr.top);
  });
  const barTop=maxY+8+44>tracks.offsetHeight?Math.max(4,minY-48):maxY+8;
  const visLeft=workspace?workspace.scrollLeft+getHeaderWidth()+4:getHeaderWidth()+4;
  const barLeft=Math.max(visLeft,Math.min(tracks.offsetWidth-144,minX));
  clipActionBar.style.left=barLeft+'px';
  clipActionBar.style.top=barTop+'px';
  clipActionBar.classList.add('visible');
  clipActionBar.setAttribute('aria-hidden','false');
}

function openSamplesDrawer(){
  samplesTitle.textContent='Samples';
  samplesBody.hidden=false;
  samplesPlugins.hidden=true;
  samplesDrawer.classList.add('open');
  samplesDrawer.setAttribute('aria-hidden','false');
}

function closeSamplesDrawer(){
  samplesDrawer.classList.remove('open');
  samplesDrawer.setAttribute('aria-hidden','true');
}

function drawClipWaveform(canvas,audioBuffer,reversed=false,trimStartSec=0,durationSec=null){
  if(!canvas||!audioBuffer)return;
  const cssW=Math.max(60,canvas.clientWidth||120);
  const w=Math.min(4096,cssW);
  const h=Math.max(24,canvas.clientHeight||34);
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const data=audioBuffer.getChannelData(0);
  const len=data.length;
  const totalSec=audioBuffer.duration||1;
  const tStart=Math.max(0,Math.min(totalSec,trimStartSec||0));
  const tDur=durationSec&&durationSec>0?Math.min(totalSec-tStart,durationSec):(totalSec-tStart);
  const startSample=Math.floor((tStart/totalSec)*len);
  const endSample=Math.max(startSample+1,Math.min(len,Math.floor(((tStart+tDur)/totalSec)*len)));
  const sliceLen=Math.max(1,endSample-startSample);
  const samplesPerPx=sliceLen/w;
  const step=Math.max(1,Math.floor(samplesPerPx));
  const innerStep=Math.max(1,Math.floor(step/128));
  const mid=h/2;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle='rgba(225,245,255,0.75)';
  for(let x=0;x<w;x++){
    let min=1,max=-1;
    const pxOff=Math.floor(x*samplesPerPx);
    const baseOffset=reversed?(endSample-1-pxOff):(startSample+pxOff);
    for(let i=0;i<step;i+=innerStep){
      const idx=reversed?baseOffset-i:baseOffset+i;
      if(idx<startSample||idx>=endSample)break;
      const v=data[idx];
      if(v<min)min=v;
      if(v>max)max=v;
    }
    if(min>max){min=0;max=0;}
    const y1=mid+min*mid*0.85;
    const y2=mid+max*mid*0.85;
    ctx.fillRect(x,y1,1,Math.max(1,y2-y1));
  }
}

function makeClipDraggable(clipEl,clipData){
  const trimLeftHandle=clipEl.querySelector('.clip-trim-handle.left');
  const trimRightHandle=clipEl.querySelector('.clip-trim-handle.right');

  if(trimLeftHandle){
    trimLeftHandle.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      try{trimLeftHandle.setPointerCapture(e.pointerId);}catch(_){}
      let startX=e.clientX;
      const pxPerBeat=getPxPerBeat();
      const origStartBeat=clipData.startBeat||0;
      const origDurBeats=clipData.durationBeats||3;
      const origEndBeat=origStartBeat+origDurBeats;
      const origTrimStart=clipData.trimStartSec||0;
      const origDurSec=clipData.durationSec||4;
      const tempoRatio=getEffectiveTempoRatio(clipData);
      const secPerBeat=60/bpm;
      hideClipActionBar();

      const onMove=ev=>{
        const desiredLeft=origStartBeat*pxPerBeat+(ev.clientX-startX);
        const rawLeft=Math.max(0,desiredLeft);
        const snappedLeft=magnetEnabled&&magnetStepBeats>0?snapPx(rawLeft):rawLeft;
        let targetBeat=snappedLeft/pxPerBeat;
        const minDurBeats=0.125;
        targetBeat=Math.min(origEndBeat-minDurBeats,targetBeat);

        if(clipData.type==='audio'){
          const deltaBeats=targetBeat-origStartBeat;
          const deltaSec=(deltaBeats*secPerBeat)*tempoRatio;
          const maxTrim=origTrimStart+origDurSec-0.08;
          const nextTrim=Math.max(0,Math.min(maxTrim,origTrimStart+deltaSec));
          const actualDeltaSec=nextTrim-origTrimStart;
          const actualDeltaBeats=(actualDeltaSec/tempoRatio)/secPerBeat;
          clipData.trimStartSec=nextTrim;
          clipData.startBeat=origStartBeat+actualDeltaBeats;
          clipData.durationSec=origDurSec-actualDeltaSec;
          clipData.durationBeats=Math.max(0.05,origDurBeats-actualDeltaBeats);
        }else{
          clipData.startBeat=Math.max(0,targetBeat);
          clipData.durationBeats=Math.max(minDurBeats,origEndBeat-clipData.startBeat);
        }

        if(!magnetEnabled||magnetStepBeats<=0)startX+=desiredLeft-clipData.startBeat*pxPerBeat; // drop overshoot beyond limits
        clipEl.style.left=(clipData.startBeat*pxPerBeat)+'px';
        clipEl.style.width=Math.max(12,Math.round(clipData.durationBeats*pxPerBeat))+'px';
        if(clipData.audioBuffer){
          drawClipWaveform(clipEl.querySelector('canvas.clip-wave'),clipData.audioBuffer,clipData.reversed,clipData.trimStartSec,clipData.durationSec);
        }
      };
      const onUp=ev=>{
        if(ev)ev.stopPropagation();
        trimLeftHandle.removeEventListener('pointermove',onMove);
        trimLeftHandle.removeEventListener('pointerup',onUp);
        trimLeftHandle.removeEventListener('pointercancel',onUp);
        try{if(trimLeftHandle.hasPointerCapture(e.pointerId))trimLeftHandle.releasePointerCapture(e.pointerId);}catch(_){}
        syncPlaylistBars();
        updateClipActionBar();
        commitPlaylistHistory();
        if(playing)schedulePlaylistAudio();
      };
      trimLeftHandle.addEventListener('pointermove',onMove);
      trimLeftHandle.addEventListener('pointerup',onUp);
      trimLeftHandle.addEventListener('pointercancel',onUp);
    });
  }

  if(trimRightHandle){
    trimRightHandle.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      try{trimRightHandle.setPointerCapture(e.pointerId);}catch(_){}
      let startX=e.clientX;
      const pxPerBeat=getPxPerBeat();
      const origLeft=parseFloat(clipEl.style.left)||0;
      const origW=parseFloat(clipEl.style.width)||clipEl.offsetWidth||87;
      const tempoRatio=getEffectiveTempoRatio(clipData);
      const secPerBeat=60/bpm;
      const fullDur=clipData.fullDurationSec||clipData.durationSec||4;
      const trimStart=clipData.trimStartSec||0;
      hideClipActionBar();

      const onMove=ev=>{
        const desiredW=origW+(ev.clientX-startX);
        let newW=Math.max(14,desiredW);
        if(magnetEnabled&&magnetStepBeats>0){
          const snappedEnd=snapPx(origLeft+newW);
          newW=Math.max(14,snappedEnd-origLeft);
        }
        let nextDurBeats=newW/pxPerBeat;
        if(clipData.type==='audio'){
          const maxDurSec=Math.max(0.08,fullDur-trimStart);
          const reqDurSec=(nextDurBeats*secPerBeat)*tempoRatio;
          const clampedDurSec=Math.max(0.08,Math.min(maxDurSec,reqDurSec));
          clipData.durationSec=clampedDurSec;
          nextDurBeats=(clampedDurSec/tempoRatio)/secPerBeat;
        }
        clipData.durationBeats=nextDurBeats;
        if(!magnetEnabled||magnetStepBeats<=0)startX+=desiredW-nextDurBeats*pxPerBeat; // drop overshoot beyond limits
        clipEl.style.width=Math.max(12,Math.round(nextDurBeats*pxPerBeat))+'px';
        ensurePlaylistBars((clipData.startBeat||0)+nextDurBeats+8);
        if(clipData.audioBuffer){
          drawClipWaveform(clipEl.querySelector('canvas.clip-wave'),clipData.audioBuffer,clipData.reversed,clipData.trimStartSec,clipData.durationSec);
        }
      };
      const onUp=ev=>{
        if(ev)ev.stopPropagation();
        trimRightHandle.removeEventListener('pointermove',onMove);
        trimRightHandle.removeEventListener('pointerup',onUp);
        trimRightHandle.removeEventListener('pointercancel',onUp);
        try{if(trimRightHandle.hasPointerCapture(e.pointerId))trimRightHandle.releasePointerCapture(e.pointerId);}catch(_){}
        syncPlaylistBars();
        updateClipActionBar();
        commitPlaylistHistory();
        if(playing)schedulePlaylistAudio();
      };
      trimRightHandle.addEventListener('pointermove',onMove);
      trimRightHandle.addEventListener('pointerup',onUp);
      trimRightHandle.addEventListener('pointercancel',onUp);
    });
  }

  const stretchHandle=clipEl.querySelector('.clip-stretch-handle');
  if(stretchHandle){
    stretchHandle.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      try{stretchHandle.setPointerCapture(e.pointerId);}catch(_){}
      let startX=e.clientX;
      const origW=parseFloat(clipEl.style.width)||clipEl.offsetWidth||174;
      const origSpeed=clipData.speed||1;
      const clipLeft=parseFloat(clipEl.style.left)||0;
      hideClipActionBar();

      const onMove=ev=>{
        const desiredW=origW+(ev.clientX-startX);
        let newW=Math.max(16,desiredW);
        if(magnetEnabled&&magnetStepBeats>0){
          const snappedEnd=snapPx(clipLeft+newW);
          newW=Math.max(16,snappedEnd-clipLeft);
        }
        const newSpeed=Math.max(0.25,Math.min(4,(origW*origSpeed)/newW));
        // full precision: rounding to 0.01 made the edge jump in steps even with magnet off
        clipData.speed=(magnetEnabled&&magnetStepBeats>0)?Math.round(newSpeed*1000)/1000:newSpeed;
        syncAudioClipWidth(clipData);
        propagateSampleProps(clipData,false);
        if(!magnetEnabled||magnetStepBeats<=0){
          const diff=desiredW-clipData.durationBeats*getPxPerBeat();
          if(Math.abs(diff)>0.5)startX+=diff;   // edge stuck at speed limit: drop overshoot
        }
        if(getSelectedAudioClipData()===clipData){
          acSpeed.value=Math.max(0.5,Math.min(2,clipData.speed));
          acSpeedLabel.textContent=`Speed: ${clipData.speed.toFixed(2)}x`;
        }
        // waveform stays visible (scaled by CSS) while dragging so the exact edge position is clear;
        // 'Loading sample...' only starts after release
      };
      const onUp=ev=>{
        if(ev)ev.stopPropagation();
        stretchHandle.removeEventListener('pointermove',onMove);
        stretchHandle.removeEventListener('pointerup',onUp);
        stretchHandle.removeEventListener('pointercancel',onUp);
        try{if(stretchHandle.hasPointerCapture(e.pointerId))stretchHandle.releasePointerCapture(e.pointerId);}catch(_){}
        syncPlaylistBars();
        updateClipActionBar();
        commitPlaylistHistory();
        renderClipAsync(clipData,true);   // loads the sample, then redraws waveform and resumes audio
      };
      stretchHandle.addEventListener('pointermove',onMove);
      stretchHandle.addEventListener('pointerup',onUp);
      stretchHandle.addEventListener('pointercancel',onUp);
    });
  }

  clipEl.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(e.target.closest('.clip-stretch-handle')||e.target.closest('.clip-trim-handle'))return;
    e.stopPropagation();
    hideAddClip();
    try{clipEl.setPointerCapture(e.pointerId);}catch(_){}
    let startX=e.clientX;const startY=e.clientY;
    const origLeft=parseFloat(clipEl.style.left)||0;
    const grids=[...tracks.querySelectorAll('.track-grid')];
    const anchorOrigTrackIdx=Math.max(0,grids.indexOf(clipEl.parentElement));
    let dragGroup=null;
    let dragging=false;

    const onMove=ev=>{
      const dx=ev.clientX-startX;
      const dy=ev.clientY-startY;
      if(!dragging&&Math.hypot(dx,dy)>4){
        dragging=true;
        const selectedGroup=clipEl.classList.contains('selected')
          ?playlistClips.filter(c=>c.el.classList.contains('selected'))
          :[clipData];
        dragGroup=selectedGroup.map(c=>({
          clip:c,
          origLeft:parseFloat(c.el.style.left)||0,
          origTrackIdx:Math.max(0,grids.indexOf(c.el.parentElement))
        }));
        dragGroup.forEach(item=>item.clip.el.classList.add('dragging'));
        hideClipActionBar();
      }
      if(!dragging||!dragGroup)return;

      const minGroupLeft=Math.min(...dragGroup.map(item=>item.origLeft));
      const minDelta=-minGroupLeft;
      let deltaX;
      if(magnetEnabled&&magnetStepBeats>0)deltaX=snapPx(Math.max(0,origLeft+dx))-origLeft;
      else deltaX=dx;                       // magnet OFF: follows the finger/mouse 1:1, no steps
      if(deltaX<minDelta){
        // hit the left wall: re-anchor so there is no hidden overshoot to "unwind" when moving back right
        deltaX=minDelta;
        startX=ev.clientX-minDelta;
      }

      let targetTrackIdx=anchorOrigTrackIdx;
      for(let i=0;i<grids.length;i++){
        const r=grids[i].getBoundingClientRect();
        if(ev.clientY>=r.top&&ev.clientY<=r.bottom){
          targetTrackIdx=i;
          break;
        }
      }
      const minTrack=Math.min(...dragGroup.map(item=>item.origTrackIdx));
      const maxTrack=Math.max(...dragGroup.map(item=>item.origTrackIdx));
      const deltaTrack=Math.max(-minTrack,Math.min(grids.length-1-maxTrack,targetTrackIdx-anchorOrigTrackIdx));

      const pxPerBeat=getPxPerBeat();
      let trackChanged=false;
      dragGroup.forEach(item=>{
        const nextLeft=Math.max(0,item.origLeft+deltaX);
        item.clip.el.style.left=nextLeft+'px';
        item.clip.startBeat=nextLeft/pxPerBeat;
        const durBeats=item.clip.durationBeats||((parseFloat(item.clip.el.style.width)||pxPerBeat*3)/pxPerBeat);
        ensurePlaylistBars(item.clip.startBeat+durBeats+8);

        const nextGrid=grids[item.origTrackIdx+deltaTrack];
        if(nextGrid&&item.clip.el.parentElement!==nextGrid){
          nextGrid.appendChild(item.clip.el);
          trackChanged=true;
        }
      });
      if(trackChanged&&playing)schedulePlaylistAudio();
    };

    const onUp=ev=>{
      if(ev)ev.stopPropagation();
      clipEl.removeEventListener('pointermove',onMove);
      clipEl.removeEventListener('pointerup',onUp);
      clipEl.removeEventListener('pointercancel',onUp);
      try{if(clipEl.hasPointerCapture(e.pointerId))clipEl.releasePointerCapture(e.pointerId);}catch(_){}
      if(dragGroup)dragGroup.forEach(item=>item.clip.el.classList.remove('dragging'));
      else clipEl.classList.remove('dragging');
      if(!dragging){
        const nowTs=Date.now();
        const isDoubleTap=clipData.type==='pattern'&&clipData._lastTapTs&&(nowTs-clipData._lastTapTs<340);
        clipData._lastTapTs=nowTs;
        if(isDoubleTap){
          clearPlaylistSelection();
          clipEl.classList.add('selected');
          updateClipActionBar();
          openFlKeysWindow(clipData);
        }else{
          const wasOnlySelected=clipEl.classList.contains('selected')&&tracks.querySelectorAll('.clip.selected,.audio-clip.selected,.pattern.selected,.note.selected').length===1;
          clearPlaylistSelection();
          if(!wasOnlySelected)clipEl.classList.add('selected');
          updateClipActionBar();
        }
      }else{
        syncPlaylistBars();
        updateClipActionBar();
        commitPlaylistHistory();
        if(playing)schedulePlaylistAudio();
      }
    };

    clipEl.addEventListener('pointermove',onMove);
    clipEl.addEventListener('pointerup',onUp);
    clipEl.addEventListener('pointercancel',onUp);
  });
}

function createClipElement(opts){
  opts=Object.assign({},opts,{type:opts.type==='audio'?'audio':'pattern'});
  const {type,label,gridEl,xLocal,widthPx,durationBeats:optDurBeats,startBeat:optStartBeat,durationSec,fullDurationSec,trimStartSec,audioBuffer,objectUrl,levelDb,pan,speed,pitch,reversed,sync,baseBpm,mixerInsert,notes,flKeysParams,pluginName,pluginNames,plugins}=opts;
  const pxPerBeat=getPxPerBeat();
  const clip=document.createElement('div');
  clip.className='clip '+(type==='audio'?'audio-clip':'pattern');
  const startBeat=optStartBeat!==undefined?Math.max(0,optStartBeat):Math.max(0,xLocal)/pxPerBeat;
  const durationBeats=optDurBeats!==undefined?optDurBeats:(widthPx?widthPx/BASE_PX_PER_BEAT:3);
  const startX=startBeat*pxPerBeat;
  const initW=Math.max(12,Math.round(durationBeats*pxPerBeat));
  clip.style.left=startX+'px';
  clip.style.width=initW+'px';
  clip.innerHTML=`<div class="clip-head">${label}</div>${type==='audio'?'<canvas class="clip-wave"></canvas><div class="clip-stretch-handle" title="Time Stretch: tarik kiri/kanan untuk ubah durasi & tempo"></div>':'<canvas class="clip-wave pattern-wave"></canvas>'}<div class="clip-trim-handle left" title="Potong awal klip"></div><div class="clip-trim-handle right" title="Potong akhir klip"></div>`;

  let audioEl=null;
  if(type==='audio'&&objectUrl&&!audioBuffer){
    audioEl=new Audio(objectUrl);
    audioEl.preload='auto';
  }

  const clipData={
    type,
    label,
    el:clip,
    startBeat,
    durationBeats,
    durationSec:durationSec||4,
    fullDurationSec:fullDurationSec||durationSec||4,
    trimStartSec:Math.max(0,trimStartSec||0),
    audioBuffer:audioBuffer||null,
    reversedBuffer:null,
    syncCachedBuffer:null,
    syncCacheKey:'',
    objectUrl:objectUrl||null,
    audioEl,
    levelDb:levelDb||0,
    pan:pan||0,
    speed:speed||1,
    pitch:pitch||0,
    reversed:Boolean(reversed),
    sync:Boolean(sync),
    baseBpm:baseBpm||bpm,
    mixerInsert:Number(mixerInsert)||0,
    notes:Array.isArray(notes)?notes.map(n=>({...n})):[],
    flKeysParams:flKeysParams?{...flKeysParams}:{...DEFAULT_FLKEYS_PARAMS},
    pluginName:pluginName||'',
    pluginNames:Array.isArray(pluginNames)?pluginNames.slice():(pluginName?[pluginName]:[]),
    plugins:Array.isArray(plugins)?plugins.map(pl=>({...pl,flKeysParams:pl.flKeysParams?{...pl.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS},harmorParams:pl.harmorParams?{...pl.harmorParams}:{...DEFAULT_HARMOR_PARAMS}})):[]
  };
  playlistClips.push(clipData);
  gridEl.appendChild(clip);
  ensurePlaylistBars(clipData.startBeat+durationBeats+8);
  makeClipDraggable(clip,clipData);
  if(type==='audio'&&audioBuffer){
    requestAnimationFrame(()=>drawClipWaveform(clip.querySelector('canvas.clip-wave'),audioBuffer,clipData.reversed,clipData.trimStartSec,clipData.durationSec));
  }else if(type==='pattern'){
    requestAnimationFrame(()=>drawPatternPreview(clipData));
  }
  return clipData;
}

function addClipToPlaylist(type,label,file){
  if(!pendingClipTarget||!pendingClipTarget.gridEl)return;
  const objectUrl=type==='audio'&&file?URL.createObjectURL(file):null;
  const clipData=createClipElement({
    type,
    label,
    gridEl:pendingClipTarget.gridEl,
    xLocal:pendingClipTarget.xLocal,
    widthPx:174,
    objectUrl
  });

  if(type==='audio'&&file){
    if(clipData.audioEl){
      clipData.audioEl.addEventListener('loadedmetadata',()=>{
        if(Number.isFinite(clipData.audioEl.duration)&&clipData.audioEl.duration>0){
          clipData.durationSec=clipData.audioEl.duration;
          clipData.fullDurationSec=clipData.audioEl.duration;
          if(!clipData.audioBuffer)syncAudioClipWidth(clipData);
        }
      });
    }
    const ctx=ensureAudioCtx();
    if(ctx&&file.arrayBuffer){
      decodeSampleCached(ctx,file).then(decoded=>{
        clipData.audioBuffer=decoded;
        clipData.durationSec=decoded.duration;
        clipData.fullDurationSec=decoded.duration;
        const sibling=linkedAudioClips(clipData).find(x=>x!==clipData);
        if(sibling)copySampleProps(sibling,clipData);   // same file => same sample settings
        syncAudioClipWidth(clipData);
        if(clipData.sync)renderClipAsync(clipData,false);
        drawClipWaveform(clipData.el.querySelector('canvas.clip-wave'),decoded,clipData.reversed,clipData.trimStartSec,clipData.durationSec);
        if(rightDrawer&&rightDrawer.classList.contains('open'))renderRightDrawerList();
        historyStack.forEach(snap=>snap.forEach(item=>{
          if(item.clipRef===clipData){
            item.audioBuffer=decoded;
            item.durationSec=decoded.duration;
            item.fullDurationSec=decoded.duration;
            item.widthPx=parseFloat(clipData.el.style.width)||item.widthPx;
          }
        }));
        if(playing)schedulePlaylistAudio();
      }).catch(()=>{});
    }
  }

  commitPlaylistHistory();
  renderRightDrawerList();
  hideAddClip();
  closeSamplesDrawer();
  return clipData;
}

// Prevent action bars from triggering workspace tap-to-deselect
[clipActionBar,gridQuickActions].forEach(bar=>{
  bar.addEventListener('pointerdown',e=>e.stopPropagation());
  bar.addEventListener('pointerup',e=>e.stopPropagation());
});

// Copy, Delete, Snap, and Paste actions
clipCopyBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const grids=[...tracks.querySelectorAll('.track-grid')];
  const selectedData=playlistClips.filter(c=>c.el.classList.contains('selected'));
  if(!selectedData.length)return;
  const minBeat=Math.min(...selectedData.map(c=>c.startBeat||0));
  const minTrack=Math.min(...selectedData.map(c=>Math.max(0,grids.indexOf(c.el.parentElement))));
  clipClipboard=selectedData.map(c=>({
    type:c.type,
    label:c.label,
    offsetBeats:(c.startBeat||0)-minBeat,
    trackOffset:Math.max(0,grids.indexOf(c.el.parentElement))-minTrack,
    durationBeats:c.durationBeats||3,
    durationSec:c.durationSec,
    fullDurationSec:c.fullDurationSec,
    trimStartSec:c.trimStartSec||0,
    audioBuffer:c.audioBuffer,
    objectUrl:c.objectUrl,
    levelDb:c.levelDb,
    pan:c.pan,
    speed:c.speed,
    pitch:c.pitch,
    reversed:c.reversed,
    sync:c.sync,
    baseBpm:c.baseBpm,
    mixerInsert:c.mixerInsert||0,
    notes:Array.isArray(c.notes)?c.notes.map(n=>({...n})):[],
    flKeysParams:c.flKeysParams?{...c.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS},
    pluginName:c.pluginName||'',
    pluginNames:Array.isArray(c.pluginNames)?c.pluginNames.slice():[],
    plugins:Array.isArray(c.plugins)?c.plugins.map(pl=>({...pl,flKeysParams:pl.flKeysParams?{...pl.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS},harmorParams:pl.harmorParams?{...pl.harmorParams}:{...DEFAULT_HARMOR_PARAMS}})):[]
  }));
  clearPlaylistSelection();
  hideClipActionBar();
});

clipDeleteBtn.addEventListener('click',e=>{
  e.stopPropagation();
  for(let i=playlistClips.length-1;i>=0;i--){
    if(playlistClips[i].el.classList.contains('selected')){
      playlistClips[i].el.remove();
      playlistClips.splice(i,1);
    }
  }
  syncPlaylistBars();
  hideClipActionBar();
  updateAudioClipBar();
  commitPlaylistHistory();
  renderRightDrawerList();
  if(playing)schedulePlaylistAudio();
});

clipSnapBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const step=magnetEnabled&&magnetStepBeats>0?magnetStepBeats:1;
  playlistClips.forEach(c=>{
    if(!c.el.classList.contains('selected'))return;
    const snappedBeat=Math.max(0,Math.round(c.startBeat/step)*step);
    c.startBeat=snappedBeat;
    c.el.style.left=(snappedBeat*getPxPerBeat())+'px';
  });
  updateClipActionBar();
  commitPlaylistHistory();
  renderRightDrawerList();
  if(playing)schedulePlaylistAudio();
});

pasteClipBtn.addEventListener('click',e=>{
  e.stopPropagation();
  if(!pendingClipTarget||!pendingClipTarget.gridEl||!clipClipboard.length)return;
  const grids=[...tracks.querySelectorAll('.track-grid')];
  const baseTrackIdx=Math.max(0,grids.indexOf(pendingClipTarget.gridEl));
  clearPlaylistSelection();
  clipClipboard.forEach(item=>{
    const targetIdx=Math.min(grids.length-1,baseTrackIdx+item.trackOffset);
    const created=createClipElement({
      type:item.type,
      label:item.label,
      gridEl:grids[targetIdx],
      xLocal:pendingClipTarget.xLocal+(item.offsetBeats||0)*getPxPerBeat(),
      durationBeats:item.durationBeats||3,
      durationSec:item.durationSec,
      fullDurationSec:item.fullDurationSec,
      trimStartSec:item.trimStartSec||0,
      audioBuffer:item.audioBuffer,
      objectUrl:item.objectUrl,
      levelDb:item.levelDb,
      pan:item.pan,
      speed:item.speed,
      pitch:item.pitch,
      reversed:item.reversed,
      sync:item.sync,
      baseBpm:item.baseBpm,
      mixerInsert:item.mixerInsert||0,
      notes:item.notes,
      flKeysParams:item.flKeysParams,
      pluginName:item.pluginName,
      pluginNames:item.pluginNames,
      plugins:item.plugins
    });
    created.el.classList.add('selected');
  });
  hideAddClip();
  updateClipActionBar();
  commitPlaylistHistory();
  renderRightDrawerList();
  if(playing)schedulePlaylistAudio();
});

addClipBtn.addEventListener('click',e=>{
  e.stopPropagation();
  openSamplesDrawer();
});

samplesClose.addEventListener('click',closeSamplesDrawer);

pickAudioClip.addEventListener('click',()=>{
  audioFileInput.value='';
  audioFileInput.click();
});

audioFileInput.addEventListener('change',()=>{
  const file=audioFileInput.files&&audioFileInput.files[0];
  if(file){
    addClipToPlaylist('audio',file.name,file);
  }
});

pickPlugin.addEventListener('click',()=>{
  samplesTitle.textContent='Plugin';
  samplesBody.hidden=true;
  samplesPlugins.hidden=false;
});

samplesBack.addEventListener('click',()=>{
  samplesTitle.textContent='Samples';
  samplesBody.hidden=false;
  samplesPlugins.hidden=true;
});

samplesPlugins.querySelectorAll('[data-plugin]').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const pluginName=btn.dataset.plugin;
    let maxNum=0;
    playlistClips.forEach(c=>{const m=/^Pattern (\d+)$/.exec(c.label||'');if(m)maxNum=Math.max(maxNum,Number(m[1]));});
    const created=addClipToPlaylist('plugin','Pattern '+(maxNum+1));
    let createdLayer=null;
    if(created){createdLayer=addPluginLayerToPattern(created,pluginName);}
    if(pluginName==='Harmor'&&created){
      openHarmorWindow(created,createdLayer);
    }else if(pluginName==='FL Keys'&&created){
      openFlKeysWindow(created,createdLayer);
    }
  });
});

// Green-light click behavior: single tap solo; double tap mute; next tap normal.
document.querySelectorAll('.green-light').forEach(btn=>{let taps=0,timer;btn.addEventListener('click',()=>{taps++;clearTimeout(timer);timer=setTimeout(()=>{const rows=[...document.querySelectorAll('.green-light')];if(taps>=2){btn.classList.remove('solo');btn.classList.add('mute');rows.forEach(b=>{if(b!==btn)b.classList.remove('solo')})}else if(btn.classList.contains('solo')||btn.classList.contains('mute')){btn.classList.remove('solo','mute')}else{btn.classList.add('solo');rows.forEach(b=>{if(b!==btn)b.classList.remove('solo')})}taps=0;if(playing)schedulePlaylistAudio();},260);});});

// FL Studio Mobile-style independent X/Y pinch-to-zoom + 2-finger focal-point panning (rAF-batched, zero layout thrashing).
const MIN_SPAN_THRESHOLD=42;
let isTwoFingerPinching=false;
let prevMidX=0, prevMidY=0, prevSpanX=0, prevSpanY=0;
let pinchCache=null, pinchRafId=0, latestPinchTouch=null;
// While zooming, heavy visuals (shadows, multi-layer grid) are switched off and expensive redraws are deferred
function markZooming(el,key,after){
  if(!el)return;
  el.classList.add('zooming');
  clearTimeout(markZooming[key]);
  markZooming[key]=setTimeout(()=>{el.classList.remove('zooming');if(after)after();},170);
}
function redrawPatternPreviews(){
  for(let i=0;i<playlistClips.length;i++){if(playlistClips[i].type==='pattern')drawPatternPreview(playlistClips[i]);}
}

function relayoutPlaylist(updateX=true,updateY=true){
  applyPlaylistVars(updateX,updateY);
  if(updateX){
    const pxPerBeat=getPxPerBeat();
    for(let i=0;i<playlistClips.length;i++){
      const c=playlistClips[i];
      c.el.style.left=(c.startBeat*pxPerBeat)+'px';
      const durBeats=c.durationBeats||3;
      c.el.style.width=Math.max(12,Math.round(durBeats*pxPerBeat))+'px';
    }
    updateHead();
  }
  if(clipActionBar.classList.contains('visible'))updateClipActionBar();
  markZooming(document.getElementById('workspace'),'pl',redrawPatternPreviews);
}

function getPinchMetrics(){
  if(pinchCache)return pinchCache;
  const rect=workspace.getBoundingClientRect();
  return {
    left:rect.left,
    top:rect.top,
    headerW:getHeaderWidth(),
    rulerH:timelineRowEl?timelineRowEl.offsetHeight||24:24,
    scrollLeft:workspace.scrollLeft,
    scrollTop:workspace.scrollTop
  };
}

function applyPinchZoomAndPan(currMidX,currMidY,currSpanX,currSpanY){
  const m=getPinchMetrics();
  const oldPxPerBeat=getPxPerBeat();
  const oldTrackH=getTrackHeight();

  const prevFocalX=(prevMidX-m.left)+m.scrollLeft-m.headerW;
  const prevFocalY=(prevMidY-m.top)+m.scrollTop-m.rulerH;
  const worldBeat=prevFocalX/oldPxPerBeat;
  const worldTrack=prevFocalY/oldTrackH;

  let changedX=false, changedY=false;
  if(prevSpanX>=MIN_SPAN_THRESHOLD && currSpanX>=MIN_SPAN_THRESHOLD){
    const nextZoomX=Math.max(MIN_ZOOM_X,Math.min(MAX_ZOOM_X,zoomX*(currSpanX/prevSpanX)));
    if(nextZoomX!==zoomX){zoomX=nextZoomX;changedX=true;}
  }
  if(prevSpanY>=MIN_SPAN_THRESHOLD && currSpanY>=MIN_SPAN_THRESHOLD){
    const nextZoomY=Math.max(MIN_ZOOM_Y,Math.min(MAX_ZOOM_Y,zoomY*(currSpanY/prevSpanY)));
    if(nextZoomY!==zoomY){zoomY=nextZoomY;changedY=true;}
  }

  if(changedX||changedY){
    relayoutPlaylist(changedX,changedY);
  }

  const newPxPerBeat=getPxPerBeat();
  const newTrackH=getTrackHeight();
  m.scrollLeft=Math.max(0,worldBeat*newPxPerBeat-(currMidX-m.left-m.headerW));
  m.scrollTop=Math.max(0,worldTrack*newTrackH-(currMidY-m.top-m.rulerH));

  workspace.scrollLeft=m.scrollLeft;
  workspace.scrollTop=m.scrollTop;
}

// Gesture: immediate drag scrolls the workspace; hold then drag makes a selection rectangle.
const selection=document.getElementById('selection');
const selectionHandle=selection.querySelector('.selection-handle');
let activePointerId=null, holdTimer=null, selecting=false, moved=false, sx=0, sy=0, startPt=null, downGrid=null;

function toTracksCoords(clientX,clientY){
  const tr=tracks.getBoundingClientRect();
  return {
    x:clientX-tr.left,
    y:clientY-tr.top
  };
}

function updateHandleCorner(dx,dy){
  if(!selectionHandle)return;
  if(dx>=0){selectionHandle.style.right='-7px';selectionHandle.style.left='auto';}
  else{selectionHandle.style.left='-7px';selectionHandle.style.right='auto';}
  if(dy>=0){selectionHandle.style.bottom='-7px';selectionHandle.style.top='auto';}
  else{selectionHandle.style.top='-7px';selectionHandle.style.bottom='auto';}
}

function updateSelectionBox(clientX,clientY){
  if(!startPt)return;
  const curr=toTracksCoords(clientX,clientY);
  const dx=curr.x-startPt.x;
  const dy=curr.y-startPt.y;
  selection.style.left=Math.min(startPt.x,curr.x)+'px';
  selection.style.top=Math.min(startPt.y,curr.y)+'px';
  selection.style.width=Math.abs(dx)+'px';
  selection.style.height=Math.abs(dy)+'px';
  updateHandleCorner(dx,dy);
}

function rectsIntersect(a,b){
  return !(a.right<b.left||a.left>b.right||a.bottom<b.top||a.top>b.bottom);
}

function clearPlaylistSelection(){
  tracks.querySelectorAll('.clip.selected,.audio-clip.selected,.pattern.selected,.note.selected').forEach(el=>el.classList.remove('selected'));
  hideClipActionBar();
  updateAudioClipBar();
}

function applyPlaylistSelection(){
  const selRect=selection.getBoundingClientRect();
  clearPlaylistSelection();
  if(selRect.width<=0&&selRect.height<=0)return;
  const selectedClips=[];
  tracks.querySelectorAll('.clip,.audio-clip,.pattern,.note').forEach(clip=>{
    if(rectsIntersect(selRect,clip.getBoundingClientRect())){
      clip.classList.add('selected');
      selectedClips.push(clip);
    }
  });
  updateClipActionBar();
  workspace.dispatchEvent(new CustomEvent('playlist:select',{
    detail:{clips:selectedClips,rect:selRect}
  }));
}

workspace.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(e.target.closest('button')||e.target===playhead||e.target.closest('.playhead')||e.target.closest('.track-header')||e.target.closest('.clip')||e.target.closest('.clip-action-bar')||e.target.closest('.grid-quick-actions'))return;
  clearTimeout(holdTimer);
  activePointerId=e.pointerId;
  sx=e.clientX;
  sy=e.clientY;
  moved=false;
  selecting=false;
  downGrid=e.target.closest('.track-grid');
  holdTimer=setTimeout(()=>{
    if(activePointerId===null)return;
    hideAddClip();
    hideClipActionBar();
    selecting=true;
    workspace.style.touchAction='none';
    try{workspace.setPointerCapture(activePointerId);}catch(_){}
    startPt=toTracksCoords(sx,sy);
    selection.classList.add('visible');
    selection.style.left=startPt.x+'px';
    selection.style.top=startPt.y+'px';
    selection.style.width='0px';
    selection.style.height='0px';
    updateHandleCorner(0,0);
  },430);
});

workspace.addEventListener('pointermove',e=>{
  if(activePointerId===null||e.pointerId!==activePointerId)return;
  if(selecting){
    updateSelectionBox(e.clientX,e.clientY);
  }else if(Math.hypot(e.clientX-sx,e.clientY-sy)>6){
    moved=true;
    clearTimeout(holdTimer);
    hideAddClip();
  }
});

function endGesture(e){
  if(activePointerId===null)return;
  if(e&&e.pointerId!==undefined&&e.pointerId!==activePointerId)return;
  clearTimeout(holdTimer);
  if(selecting){
    applyPlaylistSelection();
    selection.classList.remove('visible');
  }else if(!moved&&e&&e.type==='pointerup'){
    selection.classList.remove('visible');
    clearPlaylistSelection();
    if(downGrid){
      showAddClipAt(downGrid,e.clientX,e.clientY);
    }else{
      hideAddClip();
    }
  }
  workspace.style.touchAction='';
  if(activePointerId!==null){
    try{if(workspace.hasPointerCapture(activePointerId))workspace.releasePointerCapture(activePointerId);}catch(_){}
  }
  activePointerId=null;
  selecting=false;
  startPt=null;
  downGrid=null;
}

workspace.addEventListener('pointerup',endGesture);
workspace.addEventListener('pointercancel',endGesture);
workspace.addEventListener('contextmenu',e=>{if(selecting||activePointerId!==null)e.preventDefault();});

const transportEl=document.getElementById('transport'), showBarBtn=document.getElementById('showBarBtn');
function setTransportHidden(nextHidden){
  hidden=Boolean(nextHidden);
  transportEl.classList.toggle('hidden',hidden);
  showBarBtn.classList.toggle('visible',hidden);
  if(rightDrawer)rightDrawer.style.bottom=hidden?'0':'41px';
  document.documentElement.style.setProperty('--barH',hidden?'0px':'41px');
  updateAudioClipBar();
}
document.getElementById('hideBar').addEventListener('click',()=>setTransportHidden(true));
showBarBtn.addEventListener('click',()=>setTransportHidden(false));
const undoBtn=document.getElementById('undo'), redoBtn=document.getElementById('redo');
const historyStack=[[]];
let historyIndex=0;
// Piano roll keeps its own note history; while it is open, Undo/Redo (buttons + Ctrl+Z/Y) act on it.
let prHistStack=[],prHistIdx=0,prHistClip=null;
function prIsOpen(){const el=document.getElementById('pianoRollOverlay');return Boolean(el&&el.classList.contains('open'));}

function capturePlaylistState(){
  const grids=[...tracks.querySelectorAll('.track-grid')];
  return playlistClips.map(c=>({
    clipRef:c,
    type:c.type,
    label:c.label,
    trackIdx:Math.max(0,grids.indexOf(c.el.parentElement)),
    startBeat:c.startBeat||0,
    durationBeats:c.durationBeats||3,
    durationSec:c.durationSec,
    fullDurationSec:c.fullDurationSec,
    trimStartSec:c.trimStartSec||0,
    audioBuffer:c.audioBuffer,
    objectUrl:c.objectUrl,
    levelDb:c.levelDb,
    pan:c.pan,
    speed:c.speed,
    pitch:c.pitch,
    reversed:c.reversed,
    sync:c.sync,
    baseBpm:c.baseBpm,
    mixerInsert:c.mixerInsert||0,
    notes:Array.isArray(c.notes)?c.notes.map(n=>({...n})):[],
    flKeysParams:c.flKeysParams?{...c.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS},
    pluginName:c.pluginName||'',
    pluginNames:Array.isArray(c.pluginNames)?c.pluginNames.slice():[],
    plugins:Array.isArray(c.plugins)?c.plugins.map(pl=>({...pl,flKeysParams:pl.flKeysParams?{...pl.flKeysParams}:{...DEFAULT_FLKEYS_PARAMS},harmorParams:pl.harmorParams?{...pl.harmorParams}:{...DEFAULT_HARMOR_PARAMS}})):[]
  }));
}

function updateUndoRedoUI(){
  if(prIsOpen()&&prHistClip){
    undoBtn.classList.toggle('disabled',prHistIdx<=0);
    redoBtn.classList.toggle('disabled',prHistIdx>=prHistStack.length-1);
    return;
  }
  undoBtn.classList.toggle('disabled',historyIndex<=0);
  redoBtn.classList.toggle('disabled',historyIndex>=historyStack.length-1);
}

function commitPlaylistHistory(){
  historyStack.splice(historyIndex+1);
  historyStack.push(capturePlaylistState());
  if(historyStack.length>50){
    historyStack.shift();
  }
  historyIndex=historyStack.length-1;
  updateUndoRedoUI();
}

function restorePlaylistState(snapshot){
  stopAllClipAudio();
  playlistClips.forEach(c=>c.el.remove());
  playlistClips.length=0;
  const grids=[...tracks.querySelectorAll('.track-grid')];
  snapshot.forEach(item=>{
    const gridEl=grids[Math.min(grids.length-1,Math.max(0,item.trackIdx))]||grids[0];
    const created=createClipElement({
      type:item.type,
      label:item.label,
      gridEl,
      startBeat:item.startBeat,
      durationBeats:item.durationBeats,
      durationSec:item.durationSec,
      fullDurationSec:item.fullDurationSec,
      trimStartSec:item.trimStartSec||0,
      audioBuffer:item.audioBuffer,
      objectUrl:item.objectUrl,
      levelDb:item.levelDb,
      pan:item.pan,
      speed:item.speed,
      pitch:item.pitch,
      reversed:item.reversed,
      sync:item.sync,
      baseBpm:item.baseBpm,
      mixerInsert:item.mixerInsert||0,
      notes:item.notes,
      flKeysParams:item.flKeysParams,
      pluginName:item.pluginName,
      pluginNames:item.pluginNames,
      plugins:item.plugins
    });
    item.clipRef=created;
  });
  syncPlaylistBars();
  clearPlaylistSelection();
  renderRightDrawerList();
  hideAddClip();
  if(playing)schedulePlaylistAudio();
}

function undoPlaylist(){
  if(prIsOpen()&&prHistClip){prStepHistory(-1);return;}
  if(historyIndex<=0)return;
  historyIndex--;
  restorePlaylistState(historyStack[historyIndex]);
  updateUndoRedoUI();
}

function redoPlaylist(){
  if(prIsOpen()&&prHistClip){prStepHistory(1);return;}
  if(historyIndex>=historyStack.length-1)return;
  historyIndex++;
  restorePlaylistState(historyStack[historyIndex]);
  updateUndoRedoUI();
}

undoBtn.addEventListener('click',undoPlaylist);
redoBtn.addEventListener('click',redoPlaylist);
[acLevel,acPan,acSpeed,acPitch].forEach(sl=>sl.addEventListener('change',()=>{commitPlaylistHistory();prewarmSyncClips();}));
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&!e.target.matches('input,textarea')){
    if(e.key.toLowerCase()==='z'&&!e.shiftKey){e.preventDefault();undoPlaylist();}
    else if(e.key.toLowerCase()==='y'||(e.key.toLowerCase()==='z'&&e.shiftKey)){e.preventDefault();redoPlaylist();}
  }
});
updateUndoRedoUI();

function flushPinchFrame(){
  pinchRafId=0;
  if(!isTwoFingerPinching||!latestPinchTouch)return;
  const {currMidX,currMidY,currSpanX,currSpanY}=latestPinchTouch;
  latestPinchTouch=null;
  applyPinchZoomAndPan(currMidX,currMidY,currSpanX,currSpanY);
  prevMidX=currMidX;
  prevMidY=currMidY;
  prevSpanX=currSpanX;
  prevSpanY=currSpanY;
}
workspace.addEventListener('touchstart',e=>{
  if(e.touches.length===2){
    clearTimeout(holdTimer);
    workspace.style.touchAction='none';
    selection.classList.remove('visible');
    hideAddClip();
    activePointerId=null;
    selecting=false;
    startPt=null;
    downGrid=null;
    isTwoFingerPinching=true;
    const rect=workspace.getBoundingClientRect();
    pinchCache={
      left:rect.left,
      top:rect.top,
      headerW:getHeaderWidth(),
      rulerH:timelineRowEl?timelineRowEl.offsetHeight||24:24,
      scrollLeft:workspace.scrollLeft,
      scrollTop:workspace.scrollTop
    };
    const t0=e.touches[0], t1=e.touches[1];
    prevMidX=(t0.clientX+t1.clientX)*0.5;
    prevMidY=(t0.clientY+t1.clientY)*0.5;
    prevSpanX=Math.abs(t0.clientX-t1.clientX);
    prevSpanY=Math.abs(t0.clientY-t1.clientY);
  }
},{passive:true});
workspace.addEventListener('touchmove',e=>{
  if(isTwoFingerPinching && e.touches.length===2){
    e.preventDefault();
    const t0=e.touches[0], t1=e.touches[1];
    latestPinchTouch={
      currMidX:(t0.clientX+t1.clientX)*0.5,
      currMidY:(t0.clientY+t1.clientY)*0.5,
      currSpanX:Math.abs(t0.clientX-t1.clientX),
      currSpanY:Math.abs(t0.clientY-t1.clientY)
    };
    if(!pinchRafId)pinchRafId=requestAnimationFrame(flushPinchFrame);
  }else if(selecting && e.touches.length===1){
    e.preventDefault();
    updateSelectionBox(e.touches[0].clientX,e.touches[0].clientY);
  }
},{passive:false});
function endTwoFingerPinch(e){
  if(e.touches.length<2){
    if(pinchRafId){cancelAnimationFrame(pinchRafId);pinchRafId=0;}
    if(latestPinchTouch&&isTwoFingerPinching)flushPinchFrame();
    isTwoFingerPinching=false;
    pinchCache=null;
    latestPinchTouch=null;
    workspace.style.touchAction='';
  }
  if(selecting && e.touches.length===0)endGesture();
}
workspace.addEventListener('touchend',endTwoFingerPinch,{passive:true});
workspace.addEventListener('touchcancel',endTwoFingerPinch,{passive:true});
let _wheelAcc=null,_wheelRaf=0;
workspace.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey){
    e.preventDefault();
    if(!_wheelAcc||_wheelAcc.alt!==e.altKey)_wheelAcc={f:1,alt:e.altKey};
    _wheelAcc.f*=Math.exp(-e.deltaY*0.003);
    _wheelAcc.x=e.clientX;_wheelAcc.y=e.clientY;
    if(!_wheelRaf)_wheelRaf=requestAnimationFrame(()=>{   // one zoom step per frame
      _wheelRaf=0;
      const a=_wheelAcc;_wheelAcc=null;
      if(!a)return;
      prevMidX=a.x;prevMidY=a.y;
      if(a.alt){prevSpanX=0;prevSpanY=100;applyPinchZoomAndPan(a.x,a.y,0,100*a.f);}
      else{prevSpanX=100;prevSpanY=0;applyPinchZoomAndPan(a.x,a.y,100*a.f,0);}
    });
  }
},{passive:false});
relayoutPlaylist();


// ================= FL KEYS PLUGIN & PIANO ROLL =================
const DEFAULT_FLKEYS_PARAMS={
  preset:'Grand Piano',
  decay:0.55,release:0.35,pan:0,stereo:0.25,
  overdrive:0.08,lfo:0,treble:0.55,stretch:0.2,
  muffle:0.6,hardness:0.55,sens:0.7,
  tune:0,detune:0.18
};
const FLKEYS_PRESETS={
  'Grand Piano':{preset:'Grand Piano',decay:0.55,release:0.35,pan:0,stereo:0.25,overdrive:0.08,lfo:0,treble:0.55,stretch:0.2,muffle:0.6,hardness:0.55,sens:0.7,tune:0,detune:0.18},
  'Electric Piano':{preset:'Electric Piano',decay:0.7,release:0.45,pan:0,stereo:0.45,overdrive:0.15,lfo:0.25,treble:0.65,stretch:0.1,muffle:0.5,hardness:0.4,sens:0.65,tune:0,detune:0.28},
  'Bright Keys':{preset:'Bright Keys',decay:0.45,release:0.25,pan:0,stereo:0.35,overdrive:0.22,lfo:0,treble:0.85,stretch:0.15,muffle:0.8,hardness:0.8,sens:0.8,tune:0,detune:0.12},
  'Dark Rhodes':{preset:'Dark Rhodes',decay:0.8,release:0.55,pan:0,stereo:0.5,overdrive:0.1,lfo:0.35,treble:0.3,stretch:0.05,muffle:0.32,hardness:0.25,sens:0.55,tune:0,detune:0.32}
};
const FLKEYS_PRESET_NAMES=Object.keys(FLKEYS_PRESETS);

function midiToFreq(midi){return 440*Math.pow(2,(midi-69)/12);}
function midiToName(midi){
  const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const oct=Math.floor(midi/12)-1;
  return names[((midi%12)+12)%12]+oct;
}

function scheduleFlKeysSynthNote(ctx,midi,startTime,durationSec,params,targetNode,slideOpts){
  const p={...DEFAULT_FLKEYS_PARAMS,...(params||{})};
  const tuneSemi=(p.tune||0)*12;
  const baseFreq=midiToFreq(midi+tuneSemi);
  const dur=Math.max(0.05,durationSec);
  const rel=0.05+(p.release||0.35)*0.65;
  const decayTime=0.15+(p.decay||0.55)*1.4;

  const osc1=ctx.createOscillator();
  const osc2=ctx.createOscillator();
  osc1.type='triangle';
  osc2.type='sawtooth';
  osc1.frequency.setValueAtTime(baseFreq,startTime);
  osc2.frequency.setValueAtTime(baseFreq*(1+(p.detune||0.18)*0.008),startTime);

  const slideSegs=slideOpts?(slideOpts.segments||(slideOpts.targetMidi!==undefined?[{targetMidi:slideOpts.targetMidi,startOffset:slideOpts.slideStartOffset,durSec:slideOpts.slideDurSec}]:[])):[];
  if(slideSegs.length){
    const det=1+(p.detune||0.18)*0.008;
    let curFreq=baseFreq, lastEnd=startTime;
    slideSegs.forEach(seg=>{
      const targetFreq=Math.max(20,midiToFreq(seg.targetMidi+tuneSemi));
      const sStart=Math.max(lastEnd,startTime+Math.max(0,seg.startOffset||0));
      const rawDur=Math.max(0.04,seg.durSec||0.2);
      const glideDur=Math.max(0.035,Math.min(rawDur*0.5,0.16));
      const sEnd=sStart+glideDur;
      osc1.frequency.setValueAtTime(curFreq,sStart);
      osc1.frequency.exponentialRampToValueAtTime(targetFreq,sEnd);
      osc2.frequency.setValueAtTime(curFreq*det,sStart);
      osc2.frequency.exponentialRampToValueAtTime(targetFreq*det,sEnd);
      curFreq=targetFreq; lastEnd=sEnd;
    });
  }

  const hasSlide=slideSegs.length>0;
  const filter=ctx.createBiquadFilter();
  filter.type='lowpass';
  const cutoff=450+(p.hardness||0.55)*3200+(p.treble||0.55)*1800;
  filter.frequency.setValueAtTime(Math.min(14000,cutoff),startTime);
  const endCutoff=hasSlide?Math.max(900,cutoff*0.78):Math.max(280,cutoff*(0.25+(p.muffle||0.6)*0.5));
  filter.frequency.exponentialRampToValueAtTime(endCutoff,startTime+Math.min(dur,decayTime));

  const gain=ctx.createGain();
  const peak=(hasSlide?0.36:0.28)+(p.overdrive||0)*0.18;
  const sustain=Math.max(0.04,peak*(hasSlide?0.85:0.45));
  gain.gain.setValueAtTime(0.0001,startTime);
  gain.gain.linearRampToValueAtTime(peak,startTime+0.008);
  gain.gain.exponentialRampToValueAtTime(sustain,startTime+Math.min(dur,decayTime));
  gain.gain.setValueAtTime(sustain,startTime+dur);
  gain.gain.exponentialRampToValueAtTime(0.0001,startTime+dur+rel);

  const g1=ctx.createGain();g1.gain.value=0.75;
  const g2=ctx.createGain();g2.gain.value=0.22+(p.hardness||0.55)*0.22;
  osc1.connect(g1);g1.connect(filter);
  osc2.connect(g2);g2.connect(filter);
  filter.connect(gain);

  if(ctx.createStereoPanner){
    const panner=ctx.createStereoPanner();
    panner.pan.value=Math.max(-1,Math.min(1,p.pan||0));
    gain.connect(panner);
    panner.connect(targetNode||ctx.destination);
  }else{
    gain.connect(targetNode||ctx.destination);
  }

  osc1.start(startTime);
  osc2.start(startTime);
  osc1.stop(startTime+dur+rel+0.02);
  osc2.stop(startTime+dur+rel+0.02);
  const synthNodes=[osc2,g1,g2,filter,gain];
  const itemA={src:osc1,fade:gain,nodes:synthNodes};
  const itemB={src:osc2,fade:gain,nodes:[]};
  osc1.onended=()=>disposeAudioItem(itemA);
  osc2.onended=()=>disposeAudioItem(itemB);
  activeAudioNodes.push(itemA,itemB);
}

function drawNotesOnCanvas(canvas,notes,totalBeats){
  if(!canvas)return;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  const cssW=Math.max(40,canvas.clientWidth||80);
  const cssH=Math.max(16,canvas.clientHeight||28);
  const targetW=Math.min(4096,Math.round(cssW*dpr));
  canvas.width=targetW;
  canvas.height=Math.round(cssH*dpr);
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.setTransform(targetW/cssW,0,0,dpr,0,0);
  ctx.clearRect(0,0,cssW,cssH);
  if(!notes||!notes.length)return;
  let lo=Infinity,hi=-Infinity;
  notes.forEach(n=>{if(n.midi<lo)lo=n.midi;if(n.midi>hi)hi=n.midi;});
  // always show at least an octave so tiny patterns do not stretch into giant bars
  if(hi-lo<11){const mid=(hi+lo)/2;lo=Math.floor(mid-5.5);hi=lo+11;}
  const range=hi-lo+1;
  const padY=2;
  const rowH=(cssH-padY*2)/range;
  const noteH=Math.max(2,Math.min(7,rowH-0.5));
  const beats=Math.max(1,totalBeats||3);
  notes.forEach(n=>{
    const x=(n.startBeat/beats)*cssW;
    const w=Math.max(2,((n.durBeats||1)/beats)*cssW-1);
    const y=padY+(hi-n.midi)*rowH+(rowH-noteH)/2;
    ctx.fillStyle=n.isSlide?'#bff7c9':'#55f270';
    ctx.fillRect(x,y,Math.min(w,cssW-x),noteH);
  });
}
function drawPatternPreview(clipData){
  if(!clipData||clipData.type!=='pattern')return;
  drawNotesOnCanvas(clipData.el.querySelector('canvas.clip-wave'),clipData.notes,clipData.durationBeats||3);
}

const flKeysWindow=document.getElementById('flKeysWindow');
const flKeysTitlebar=document.getElementById('flKeysTitlebar');
const flKeysTitle=document.getElementById('flKeysTitle');
const flKeysToPianoRoll=document.getElementById('flKeysToPianoRoll');
const flKeysCloseBtn=document.getElementById('flKeysCloseBtn');
const flKeysPresetPrev=document.getElementById('flKeysPresetPrev');
const flKeysPresetNext=document.getElementById('flKeysPresetNext');
const flKeysPresetName=document.getElementById('flKeysPresetName');
const flKeysKeyboard=document.getElementById('flKeysKeyboard');

let activePatternClip=null;
let activePluginLayer=null;
function getActiveFlKeysParams(){
  if(activePluginLayer&&activePluginLayer.flKeysParams)return activePluginLayer.flKeysParams;
  if(activePatternClip&&activePatternClip.flKeysParams)return activePatternClip.flKeysParams;
  return DEFAULT_FLKEYS_PARAMS;
}
function getActivePluginId(){
  if(activePluginLayer&&activePluginLayer.id)return activePluginLayer.id;
  if(activePatternClip){
    const plugins=ensurePatternPlugins(activePatternClip);
    if(plugins.length)return plugins[0].id;
  }
  return null;
}

function buildFlKeysKnobs(){
  const groups=[
    {id:'flKeysEnvKnobs',items:[{k:'decay',l:'DECAY'},{k:'release',l:'RELEASE'},{k:'pan',l:'PAN',bi:true},{k:'stereo',l:'STEREO'}]},
    {id:'flKeysMiscKnobs',items:[{k:'overdrive',l:'OVERDRIVE'},{k:'lfo',l:'LFO'},{k:'treble',l:'TREBLE'},{k:'stretch',l:'STRETCH'}]},
    {id:'flKeysVelKnobs',items:[{k:'muffle',l:'MUFFLE'},{k:'hardness',l:'HARDNESS'},{k:'sens',l:'SENS'}]},
    {id:'flKeysTuneKnobs',items:[{k:'tune',l:'TUNE',bi:true},{k:'detune',l:'DETUNE'}]}
  ];
  groups.forEach(g=>{
    const container=document.getElementById(g.id);
    if(!container)return;
    container.innerHTML='';
    g.items.forEach(item=>{
      const wrap=document.createElement('div');
      wrap.className='flkeys-knob-wrap';
      const knob=document.createElement('div');
      knob.className='flkeys-knob';
      knob.dataset.param=item.k;
      knob.dataset.bipolar=item.bi?'1':'0';
      const lbl=document.createElement('span');
      lbl.className='flkeys-knob-lbl';
      lbl.textContent=item.l;
      wrap.appendChild(knob);
      wrap.appendChild(lbl);
      container.appendChild(wrap);

      let startY=0, startVal=0;
      knob.addEventListener('pointerdown',e=>{
        e.stopPropagation();
        try{knob.setPointerCapture(e.pointerId);}catch(_){}
        const params=getActiveFlKeysParams();
        startY=e.clientY;
        startVal=Number(params[item.k])||0;
        const onMove=ev=>{
          const dy=startY-ev.clientY;
          const minV=item.bi?-1:0, maxV=1;
          const next=Math.max(minV,Math.min(maxV,startVal+dy/90));
          params[item.k]=next;
          syncFlKeysKnobUI();
        };
        const onUp=()=>{
          knob.removeEventListener('pointermove',onMove);
          knob.removeEventListener('pointerup',onUp);
          knob.removeEventListener('pointercancel',onUp);
          commitPlaylistHistory();
        };
        knob.addEventListener('pointermove',onMove);
        knob.addEventListener('pointerup',onUp);
        knob.addEventListener('pointercancel',onUp);
      });
    });
  });
}

function syncFlKeysKnobUI(){
  if(!flKeysWindow)return;
  const params=getActiveFlKeysParams();
  if(flKeysPresetName)flKeysPresetName.textContent=params.preset||'Grand Piano';
  flKeysWindow.querySelectorAll('.flkeys-knob').forEach(k=>{
    const key=k.dataset.param;
    const bi=k.dataset.bipolar==='1';
    const val=Number(params[key])||0;
    const norm=bi?(val+1)/2:val;
    const angle=-135+norm*270;
    k.style.setProperty('--angle',angle+'deg');
  });
}

function buildFlKeysKeyboard(){
  if(!flKeysKeyboard)return;
  flKeysKeyboard.innerHTML='';
  const startMidi=60, endMidi=83; // C4..B5
  const whites=[];
  for(let m=startMidi;m<=endMidi;m++){
    const pc=m%12;
    if(![1,3,6,8,10].includes(pc))whites.push(m);
  }
  whites.forEach(m=>{
    const key=document.createElement('div');
    key.className='flkeys-white-key';
    if(m%12===0)key.textContent=midiToName(m);
    key.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      key.classList.add('active');
      const ctx=ensureAudioCtx();
      if(ctx){
        const graph=initMixerAudioGraph(ctx);
        const params=getActiveFlKeysParams();
        const target=activePatternClip?getClipMixerTargetNode(graph,activePatternClip):graph.master.input;
        scheduleFlKeysSynthNote(ctx,m,ctx.currentTime,0.45,params,target,null);
      }
      setTimeout(()=>key.classList.remove('active'),180);
    });
    flKeysKeyboard.appendChild(key);
  });
  const totalW=whites.length;
  let whiteIdx=0;
  for(let m=startMidi;m<=endMidi;m++){
    const pc=m%12;
    if([1,3,6,8,10].includes(pc)){
      const bkey=document.createElement('div');
      bkey.className='flkeys-black-key';
      const leftPct=((whiteIdx-0.32)/totalW)*100;
      const widthPct=(0.64/totalW)*100;
      bkey.style.left=leftPct+'%';
      bkey.style.width=widthPct+'%';
      bkey.addEventListener('pointerdown',e=>{
        e.stopPropagation();
        bkey.classList.add('active');
        const ctx=ensureAudioCtx();
        if(ctx){
          const graph=initMixerAudioGraph(ctx);
          const params=getActiveFlKeysParams();
          const target=activePatternClip?getClipMixerTargetNode(graph,activePatternClip):graph.master.input;
          scheduleFlKeysSynthNote(ctx,m,ctx.currentTime,0.45,params,target,null);
        }
        setTimeout(()=>bkey.classList.remove('active'),180);
      });
      flKeysKeyboard.appendChild(bkey);
    }else{
      whiteIdx++;
    }
  }
}

function openFlKeysWindow(clipData,pluginLayer){
  closeHarmorWindow();
  activePatternClip=clipData;
  const plugins=ensurePatternPlugins(clipData);
  if(pluginLayer&&plugins.includes(pluginLayer)){
    activePluginLayer=pluginLayer;
  }else if(activePluginLayer&&plugins.includes(activePluginLayer)&&activePluginLayer.baseName==='FL Keys'){
    // keep current activePluginLayer
  }else{
    activePluginLayer=plugins.find(p=>p.baseName==='FL Keys')||plugins[0]||null;
  }
  if(!activePluginLayer){
    activePluginLayer=addPluginLayerToPattern(clipData,'FL Keys');
  }
  if(!activePluginLayer.flKeysParams)activePluginLayer.flKeysParams={...DEFAULT_FLKEYS_PARAMS};
  activePatternClip.flKeysParams=activePluginLayer.flKeysParams;
  if(flKeysTitle)flKeysTitle.textContent=activePluginLayer.name+' ('+(activePatternClip.mixerInsert?'Insert '+activePatternClip.mixerInsert:'Master')+')';
  syncFlKeysKnobUI();
  flKeysWindow.classList.add('open');
  flKeysWindow.setAttribute('aria-hidden','false');
}
function closeFlKeysWindow(){
  if(flKeysWindow){
    flKeysWindow.classList.remove('open');
    flKeysWindow.setAttribute('aria-hidden','true');
  }
}
if(flKeysCloseBtn)flKeysCloseBtn.addEventListener('click',closeFlKeysWindow);
if(flKeysToPianoRoll)flKeysToPianoRoll.addEventListener('click',()=>{
  closeFlKeysWindow();
  closeHarmorWindow();
  if(activePatternClip)openPianoRollForClip(activePatternClip,activePluginLayer);
});
function stepFlKeysPreset(delta){
  if(!activePatternClip)return;
  const curParams=getActiveFlKeysParams();
  const cur=curParams.preset||'Grand Piano';
  const idx=Math.max(0,FLKEYS_PRESET_NAMES.indexOf(cur));
  const nextIdx=(idx+delta+FLKEYS_PRESET_NAMES.length)%FLKEYS_PRESET_NAMES.length;
  const nextParams={...FLKEYS_PRESETS[FLKEYS_PRESET_NAMES[nextIdx]]};
  if(activePluginLayer)activePluginLayer.flKeysParams=nextParams;
  activePatternClip.flKeysParams=nextParams;
  syncFlKeysKnobUI();
  commitPlaylistHistory();
}
if(flKeysPresetPrev)flKeysPresetPrev.addEventListener('click',()=>stepFlKeysPreset(-1));
if(flKeysPresetNext)flKeysPresetNext.addEventListener('click',()=>stepFlKeysPreset(1));

if(flKeysTitlebar&&flKeysWindow){
  let fkDrag=false, fkSx=0, fkSy=0, fkSl=0, fkSt=0;
  flKeysTitlebar.addEventListener('pointerdown',e=>{
    if(e.target.closest('button'))return;
    try{flKeysTitlebar.setPointerCapture(e.pointerId);}catch(_){}
    const r=flKeysWindow.getBoundingClientRect();
    flKeysWindow.style.left=r.left+'px';
    flKeysWindow.style.top=r.top+'px';
    flKeysWindow.style.transform='none';
    fkDrag=true;fkSx=e.clientX;fkSy=e.clientY;fkSl=r.left;fkSt=r.top;
  });
  flKeysTitlebar.addEventListener('pointermove',e=>{
    if(!fkDrag)return;
    flKeysWindow.style.left=Math.max(0,Math.min(window.innerWidth-120,fkSl+(e.clientX-fkSx)))+'px';
    flKeysWindow.style.top=Math.max(0,Math.min(window.innerHeight-80,fkSt+(e.clientY-fkSy)))+'px';
  });
  flKeysTitlebar.addEventListener('pointerup',()=>{fkDrag=false;});
  flKeysTitlebar.addEventListener('pointercancel',()=>{fkDrag=false;});
}
buildFlKeysKnobs();
buildFlKeysKeyboard();

// ================= HARMOR PLUGIN =================
const DEFAULT_HARMOR_PARAMS={
  speed:1.0,
  time:0.0,
  pitch:0,
  level:0.85,
  loop:false,
  reverse:false,
  part:'A',
  audioName:'',
  audioBuffer:null,
  reversedBuffer:null
};

const harmorWindow=document.getElementById('harmorWindow');
const harmorTitlebar=document.getElementById('harmorTitlebar');
const harmorTitle=document.getElementById('harmorTitle');
const harmorToPianoRoll=document.getElementById('harmorToPianoRoll');
const harmorCloseBtn=document.getElementById('harmorCloseBtn');
const harmorPickAudio=document.getElementById('harmorPickAudio');
const harmorAudioInput=document.getElementById('harmorAudioInput');
const harmorFileName=document.getElementById('harmorFileName');
const harmorWaveWrap=document.getElementById('harmorWaveWrap');
const harmorWaveCanvas=document.getElementById('harmorWaveCanvas');
const harmorWaveEmpty=document.getElementById('harmorWaveEmpty');
const harmorSpeedKnob=document.getElementById('harmorSpeedKnob');
const harmorTimeKnob=document.getElementById('harmorTimeKnob');
const harmorPitchKnob=document.getElementById('harmorPitchKnob');
const harmorLevelKnob=document.getElementById('harmorLevelKnob');
const harmorSpeedVal=document.getElementById('harmorSpeedVal');
const harmorTimeVal=document.getElementById('harmorTimeVal');
const harmorPitchVal=document.getElementById('harmorPitchVal');
const harmorLevelVal=document.getElementById('harmorLevelVal');
const harmorLoopBtn=document.getElementById('harmorLoopBtn');
const harmorRevBtn=document.getElementById('harmorRevBtn');
const harmorKeyboard=document.getElementById('harmorKeyboard');

function getActiveHarmorParams(){
  if(activePluginLayer&&activePluginLayer.harmorParams)return activePluginLayer.harmorParams;
  return DEFAULT_HARMOR_PARAMS;
}

function getHarmorReversedBuffer(ctx,params){
  if(!params||!params.audioBuffer)return null;
  if(params.reversedBuffer)return params.reversedBuffer;
  const srcBuf=params.audioBuffer;
  const rev=ctx.createBuffer(srcBuf.numberOfChannels,srcBuf.length,srcBuf.sampleRate);
  for(let ch=0;ch<srcBuf.numberOfChannels;ch++){
    const s=srcBuf.getChannelData(ch);
    const d=rev.getChannelData(ch);
    for(let i=0,n=s.length;i<n;i++)d[i]=s[n-1-i];
  }
  params.reversedBuffer=rev;
  return rev;
}

const harmorStretchCache=new Map();
function getHarmorStretchedBuffer(ctx,params,pitchRatio){
  if(!params||!params.audioBuffer)return null;
  const baseBuf=params.reverse?getHarmorReversedBuffer(ctx,params):params.audioBuffer;
  const speed=Math.max(0.1,Math.min(2.0,Number(params.speed??1.0)));
  // Compensate pitchRatio so MIDI note pitch & PITCH knob never change sample playback speed!
  const stretchRatio=(pitchRatio||1)/speed;
  if(Math.abs(stretchRatio-1.0)<0.015)return baseBuf;
  const key=`${params.audioName||'buf'}|${params.reverse?1:0}|${baseBuf.length}|${stretchRatio.toFixed(3)}`;
  const hit=harmorStretchCache.get(key);
  if(hit)return hit;
  const stretched=timeStretchWSOLA(ctx,baseBuf,stretchRatio);
  if(harmorStretchCache.size>48){
    const oldest=harmorStretchCache.keys().next().value;
    harmorStretchCache.delete(oldest);
  }
  harmorStretchCache.set(key,stretched);
  return stretched;
}

// Mono + 4x-decimated analysis signal of a sample, computed once per AudioBuffer.
const harmorAnalysisCache=new WeakMap();
function getHarmorAnalysis(buf){
  let a=harmorAnalysisCache.get(buf);
  if(a)return a;
  const D=4,n=buf.length,nCh=buf.numberOfChannels;
  const mono=new Float32Array(n);
  for(let c=0;c<nCh;c++){const d=buf.getChannelData(c);for(let i=0;i<n;i++)mono[i]+=d[i]/nCh;}
  const dLen=Math.floor(n/D);
  const dec=new Float32Array(dLen);
  for(let i=0;i<dLen;i++){let t=0;for(let k=0;k<D;k++)t+=mono[i*D+k];dec[i]=t/D;}
  a={mono,dec,D};
  harmorAnalysisCache.set(buf,a);
  return a;
}

// Pitch curve of one note (relative to note start): constant baseRatio, then exponential glides.
function harmorRateAt(baseRatio,ramps,t){
  let r=baseRatio;
  for(let i=0;i<ramps.length;i++){
    const g=ramps[i];
    if(t<g.t0)return r;
    if(t<g.t1)return g.r0*Math.pow(g.r1/g.r0,(t-g.t0)/(g.t1-g.t0));
    r=g.r1;
  }
  return r;
}

// Renders a "pre-compensated" buffer for a note whose pitch (playbackRate) changes over time.
// The buffer is time-stretched by a ratio that follows the pitch curve, so after the source node
// plays it back with that same playbackRate automation, the sample advances at a constant
// `speed` (tempo untouched by pitch / slide) while only the pitch follows the glide.
function renderHarmorVariableBuffer(ctx,srcBuf,o){
  const sr=srcBuf.sampleRate,nCh=srcBuf.numberOfChannels,inLen=srcBuf.length;
  const winSize=sr>=32000?2048:1024;
  const hopOut=winSize>>1;
  const {mono,dec,D}=getHarmorAnalysis(srcBuf);
  const dLen=dec.length;
  const seek=Math.round(sr*0.006);
  const L=hopOut/D,rD=Math.floor(seek/D);
  // tau(t): integral of the playback rate = position in the pre-compensated buffer (seconds)
  const dt=0.002;
  const N=Math.ceil(o.totalSec/dt)+1;
  const tau=new Float64Array(N);
  for(let i=1;i<N;i++)tau[i]=tau[i-1]+harmorRateAt(o.baseRatio,o.ramps,(i-0.5)*dt)*dt;
  const tauTotal=tau[N-1];
  const outLen=Math.max(winSize*2,Math.ceil(tauTotal*sr)+winSize);
  const nFrames=Math.floor((outLen-winSize)/hopOut)+1;
  const starts=new Int32Array(nFrames).fill(-1);
  const loopStart=Math.min(inLen-1,Math.max(0,Math.round(o.startSrcSec*sr)));
  const span=Math.max(1,inLen-loopStart);
  let prev=-1,ptr=1;
  for(let f=0;f<nFrames;f++){
    const tc=(f*hopOut+winSize/2)/sr;               // centre of this grain in the buffer's own time
    while(ptr<N-1&&tau[ptr]<tc)ptr++;
    const t0=tau[ptr-1],t1=tau[ptr];
    const tReal=Math.min(o.totalSec,(ptr-1)*dt+(t1>t0?Math.max(0,Math.min(1,(tc-t0)/(t1-t0))):0)*dt);
    let centre=(o.startSrcSec+o.speed*tReal)*sr;     // sample position that must sound at this moment
    if(o.loop){
      if(centre>=loopStart)centre=loopStart+((centre-loopStart)%span);
    }else if(centre>=inLen){prev=-1;continue;}
    const nominal=Math.max(0,Math.min(inLen-winSize,Math.round(centre-winSize/2)));
    let best=nominal;
    if(prev>=0){
      const tpl=prev+hopOut;                       // natural continuation of the previous grain
      const tD=Math.floor(tpl/D);
      if(tpl+hopOut<=inLen&&tD+L<=dLen){
        const nomD=Math.floor(nominal/D);
        let bestC=-Infinity,bestD=-1;
        for(let d=-rD;d<=rD;d++){
          const c=nomD+d;
          if(c<0||c+L>dLen)continue;
          let dot=0,en=0;
          for(let k=0;k<L;k++){const v=dec[c+k];dot+=v*dec[tD+k];en+=v*v;}
          const sc=dot/Math.sqrt(en+1e-9);
          if(sc>bestC){bestC=sc;bestD=c;}
        }
        if(bestD>=0){
          const c0=bestD*D;
          let bestF=-Infinity;
          for(let c=c0-D;c<=c0+D;c++){
            if(c<0||c+winSize>inLen)continue;
            let dot=0,en=0;
            for(let k=0;k<hopOut;k+=2){const v=mono[c+k];dot+=v*mono[tpl+k];en+=v*v;}
            const sc=dot/Math.sqrt(en+1e-9);
            if(sc>bestF){bestF=sc;best=c;}
          }
        }
      }
    }
    best=Math.max(0,Math.min(inLen-winSize,best));
    starts[f]=best;prev=best;
  }
  const win=new Float32Array(winSize);
  for(let i=0;i<winSize;i++)win[i]=0.5*(1-Math.cos((2*Math.PI*i)/winSize));
  const outBuf=ctx.createBuffer(nCh,outLen,sr);
  for(let c=0;c<nCh;c++){
    const src=srcBuf.getChannelData(c),dst=outBuf.getChannelData(c);
    for(let f=0;f<nFrames;f++){
      const st=starts[f];
      if(st<0)continue;
      const off=f*hopOut;
      for(let i=0;i<winSize;i++)dst[off+i]+=src[st+i]*win[i];
    }
  }
  return outBuf;
}

function scheduleHarmorNote(ctx,midi,startTime,durationSec,params,targetNode,slideOpts){
  if(!ctx||!targetNode)return;
  const p=params||DEFAULT_HARMOR_PARAMS;
  const level=Math.max(0.01,Math.min(1.5,Number(p.level??0.85)));
  const speed=Math.max(0.1,Math.min(2.0,Number(p.speed??1.0)));
  const pitchSt=Number(p.pitch||0);
  const pitchRatio=Math.max(0.05,Math.pow(2,((midi-60)+pitchSt)/12));

  // Pitch curve of this note (slides), relative to note start. Used both for the playbackRate
  // automation and to pre-compensate the sample's tempo, so slides never change the tempo.
  const ramps=[];
  if(slideOpts&&Array.isArray(slideOpts.segments)){
    let cur=pitchRatio,lastEnd=0;
    slideOpts.segments.forEach(seg=>{
      const sStart=Math.max(lastEnd,Math.max(0,seg.startOffset||0));
      const rawDur=Math.max(0.04,seg.durSec||0.16);
      const sEnd=sStart+Math.max(0.035,Math.min(rawDur*0.5,0.16));
      const targetRatio=Math.max(0.05,Math.pow(2,((seg.targetMidi-60)+pitchSt)/12));
      ramps.push({t0:sStart,t1:sEnd,r0:cur,r1:targetRatio});
      cur=targetRatio;lastEnd=sEnd;
    });
  }

  const env=ctx.createGain();
  env.gain.setValueAtTime(0.0001,startTime);
  env.gain.linearRampToValueAtTime(level*0.85,startTime+0.008);
  env.gain.setValueAtTime(level*0.85,startTime+Math.max(0.02,durationSec-0.02));
  env.gain.exponentialRampToValueAtTime(0.0001,startTime+durationSec+0.06);
  env.connect(targetNode);

  if(p.audioBuffer){
    const startFrac=Math.max(0,Math.min(0.98,Number(p.time||0)));
    const baseBuf=p.reverse?getHarmorReversedBuffer(ctx,p):p.audioBuffer;
    const stretchRatio=pitchRatio/speed;
    // Sliding notes (pitch changes during the note), or ratios beyond the fixed stretcher's range,
    // need a buffer whose stretch follows the pitch curve; otherwise tempo would follow the pitch.
    const needVariable=ramps.length>0||stretchRatio<0.25||stretchRatio>4;
    let buf,offset;
    if(needVariable){
      const totalSec=durationSec+0.08;
      const startSrcSec=Math.min(Math.max(0,baseBuf.duration-0.01),startFrac*baseBuf.duration);
      const key=`V|${p.audioName||'buf'}|${p.reverse?1:0}|${p.loop?1:0}|${baseBuf.length}|${speed.toFixed(3)}|${startFrac.toFixed(3)}|${pitchRatio.toFixed(4)}|${totalSec.toFixed(3)}|`+
        ramps.map(g=>[g.t0,g.t1,g.r1].map(v=>v.toFixed(4)).join(',')).join(';');
      buf=harmorStretchCache.get(key);
      if(!buf){
        buf=renderHarmorVariableBuffer(ctx,baseBuf,{baseRatio:pitchRatio,ramps,speed,startSrcSec,loop:Boolean(p.loop),totalSec});
        if(harmorStretchCache.size>48){
          const oldest=harmorStretchCache.keys().next().value;
          harmorStretchCache.delete(oldest);
        }
        harmorStretchCache.set(key,buf);
      }
      offset=0;   // start position and looping are already baked into the buffer
    }else{
      buf=getHarmorStretchedBuffer(ctx,p,pitchRatio);
      offset=Math.min(Math.max(0,buf.duration-0.01),startFrac*buf.duration);
    }
    const srcNode=ctx.createBufferSource();
    srcNode.buffer=buf;
    srcNode.playbackRate.setValueAtTime(pitchRatio,startTime);
    ramps.forEach(g=>{
      srcNode.playbackRate.setValueAtTime(g.r0,startTime+g.t0);
      srcNode.playbackRate.exponentialRampToValueAtTime(g.r1,startTime+g.t1);
    });
    if(p.loop&&!needVariable){
      srcNode.loop=true;
      srcNode.loopStart=offset;
      srcNode.loopEnd=buf.duration;
    }
    srcNode.connect(env);
    srcNode.start(startTime,offset);
    srcNode.stop(startTime+durationSec+0.07);
    registerHarmorVoice(srcNode,env,[env]);
    return;
  }

  const freq=440*Math.pow(2,(midi+pitchSt-69)/12);
  const osc=ctx.createOscillator();
  const filt=ctx.createBiquadFilter();
  osc.type=p.part==='B'?'square':'sawtooth';
  osc.frequency.setValueAtTime(freq,startTime);
  if(slideOpts&&Array.isArray(slideOpts.segments)&&slideOpts.segments.length){
    let curFreq=freq, lastEnd=startTime;
    slideOpts.segments.forEach(seg=>{
      const sStart=Math.max(lastEnd,startTime+Math.max(0,seg.startOffset||0));
      const rawDur=Math.max(0.04,seg.durSec||0.16);
      const sEnd=sStart+Math.max(0.035,Math.min(rawDur*0.5,0.16));
      const tf=Math.max(20,440*Math.pow(2,(seg.targetMidi+pitchSt-69)/12));
      osc.frequency.setValueAtTime(curFreq,sStart);
      osc.frequency.exponentialRampToValueAtTime(tf,sEnd);
      curFreq=tf;
      lastEnd=sEnd;
    });
  }
  filt.type='lowpass';
  filt.frequency.setValueAtTime(Math.min(14000,1800+freq*1.8),startTime);
  osc.connect(filt);
  filt.connect(env);
  osc.start(startTime);
  osc.stop(startTime+durationSec+0.07);
  registerHarmorVoice(osc,env,[env,filt]);
}
// Track every Harmor voice like the other clips/synths do, so Stop / seek / reschedule can silence it.
function registerHarmorVoice(src,fade,nodes){
  const item={src,fade,nodes};
  src.onended=()=>disposeAudioItem(item);
  activeAudioNodes.push(item);
}

function drawHarmorWaveform(){
  if(!harmorWaveCanvas||!harmorWaveWrap)return;
  const p=getActiveHarmorParams();
  const dpr=window.devicePixelRatio||1;
  const w=harmorWaveWrap.clientWidth||480;
  const h=harmorWaveWrap.clientHeight||96;
  harmorWaveCanvas.width=Math.round(w*dpr);
  harmorWaveCanvas.height=Math.round(h*dpr);
  const c2d=harmorWaveCanvas.getContext('2d');
  c2d.setTransform(dpr,0,0,dpr,0,0);
  c2d.clearRect(0,0,w,h);

  const buf=p.audioBuffer?(p.reverse?getHarmorReversedBuffer(ensureAudioCtx(),p):p.audioBuffer):null;
  if(harmorWaveEmpty)harmorWaveEmpty.style.display=buf?'none':'flex';
  if(harmorFileName)harmorFileName.textContent=p.audioName||'Belum ada file';
  if(!buf)return;

  const data=buf.getChannelData(0);
  const mid=h/2;
  const step=Math.max(1,Math.floor(data.length/w));
  c2d.strokeStyle='#8fe3ee';
  c2d.lineWidth=1.2;
  c2d.beginPath();
  for(let x=0;x<w;x++){
    let min=1, max=-1;
    const start=x*step;
    for(let i=0;i<step&&start+i<data.length;i++){
      const v=data[start+i];
      if(v<min)min=v;
      if(v>max)max=v;
    }
    const y1=mid+min*mid*0.86;
    const y2=mid+max*mid*0.86;
    c2d.moveTo(x,y1);
    c2d.lineTo(x,y2);
  }
  c2d.stroke();

  const sx=Math.max(1,Math.min(w-2,(Number(p.time||0))*w));
  c2d.fillStyle='rgba(0,0,0,0.35)';
  c2d.fillRect(0,0,sx,h);
  c2d.strokeStyle='#ffffff';
  c2d.lineWidth=2;
  c2d.beginPath();
  c2d.moveTo(sx,0);
  c2d.lineTo(sx,h);
  c2d.stroke();
  c2d.fillStyle='#ffffff';
  c2d.beginPath();
  c2d.arc(sx,6,3.5,0,Math.PI*2);
  c2d.arc(sx,h-6,3.5,0,Math.PI*2);
  c2d.fill();
}

function syncHarmorUI(){
  const p=getActiveHarmorParams();
  if(harmorSpeedKnob){
    const norm=Math.max(0,Math.min(1,(Number(p.speed??1))/2));
    harmorSpeedKnob.style.setProperty('--angle',(-135+norm*270)+'deg');
  }
  if(harmorTimeKnob){
    const norm=Math.max(0,Math.min(1,Number(p.time||0)));
    harmorTimeKnob.style.setProperty('--angle',(-135+norm*270)+'deg');
  }
  if(harmorPitchKnob){
    const norm=(Math.max(-12,Math.min(12,Number(p.pitch||0)))+12)/24;
    harmorPitchKnob.style.setProperty('--angle',(-135+norm*270)+'deg');
  }
  if(harmorLevelKnob){
    const norm=Math.max(0,Math.min(1,Number(p.level??0.85)/1.5));
    harmorLevelKnob.style.setProperty('--angle',(-135+norm*270)+'deg');
  }
  if(harmorSpeedVal)harmorSpeedVal.textContent=Math.round((Number(p.speed??1))*100)+'%';
  if(harmorTimeVal){
    const dur=p.audioBuffer?p.audioBuffer.duration:0;
    const sec=(dur*(Number(p.time||0))).toFixed(1);
    harmorTimeVal.textContent=sec+'s ('+Math.round((Number(p.time||0))*100)+'%)';
  }
  if(harmorPitchVal){
    const st=Math.round(Number(p.pitch||0));
    harmorPitchVal.textContent=(st>0?'+':'')+st+' st';
  }
  if(harmorLevelVal)harmorLevelVal.textContent=Math.round((Number(p.level??0.85))*100)+'%';
  if(harmorLoopBtn){
    harmorLoopBtn.classList.toggle('on',Boolean(p.loop));
    harmorLoopBtn.setAttribute('aria-pressed',String(Boolean(p.loop)));
  }
  if(harmorRevBtn){
    harmorRevBtn.classList.toggle('on',Boolean(p.reverse));
    harmorRevBtn.setAttribute('aria-pressed',String(Boolean(p.reverse)));
  }
  if(harmorWindow){
    harmorWindow.querySelectorAll('.harmor-part-btn').forEach(b=>{
      b.classList.toggle('active',b.dataset.part===(p.part||'A'));
    });
  }
  drawHarmorWaveform();
}

function bindHarmorKnob(el,cfg){
  if(!el)return;
  let sy=0, sval=0;
  el.addEventListener('pointerdown',e=>{
    e.stopPropagation();
    try{el.setPointerCapture(e.pointerId);}catch(_){}
    const p=getActiveHarmorParams();
    sy=e.clientY;
    sval=Number(p[cfg.key]??cfg.def);
    const onMove=ev=>{
      const dy=sy-ev.clientY;
      let next=Math.max(cfg.min,Math.min(cfg.max,sval+(dy/110)*(cfg.max-cfg.min)));
      if(cfg.step)next=Math.round(next/cfg.step)*cfg.step;
      p[cfg.key]=next;
      syncHarmorUI();
    };
    const onUp=()=>{
      el.removeEventListener('pointermove',onMove);
      el.removeEventListener('pointerup',onUp);
      el.removeEventListener('pointercancel',onUp);
      commitPlaylistHistory();
    };
    el.addEventListener('pointermove',onMove);
    el.addEventListener('pointerup',onUp);
    el.addEventListener('pointercancel',onUp);
  });
}
bindHarmorKnob(harmorSpeedKnob,{key:'speed',min:0.1,max:2.0,def:1.0});
bindHarmorKnob(harmorTimeKnob,{key:'time',min:0,max:0.98,def:0});
bindHarmorKnob(harmorPitchKnob,{key:'pitch',min:-12,max:12,def:0,step:1});
bindHarmorKnob(harmorLevelKnob,{key:'level',min:0,max:1.5,def:0.85});

if(harmorWaveWrap){
  const setWaveTimeFromEvent=e=>{
    const r=harmorWaveWrap.getBoundingClientRect();
    const frac=Math.max(0,Math.min(0.98,(e.clientX-r.left)/Math.max(1,r.width)));
    const p=getActiveHarmorParams();
    p.time=frac;
    syncHarmorUI();
  };
  harmorWaveWrap.addEventListener('pointerdown',e=>{
    e.stopPropagation();
    try{harmorWaveWrap.setPointerCapture(e.pointerId);}catch(_){}
    setWaveTimeFromEvent(e);
    const onMove=ev=>setWaveTimeFromEvent(ev);
    const onUp=()=>{
      harmorWaveWrap.removeEventListener('pointermove',onMove);
      harmorWaveWrap.removeEventListener('pointerup',onUp);
      harmorWaveWrap.removeEventListener('pointercancel',onUp);
      commitPlaylistHistory();
    };
    harmorWaveWrap.addEventListener('pointermove',onMove);
    harmorWaveWrap.addEventListener('pointerup',onUp);
    harmorWaveWrap.addEventListener('pointercancel',onUp);
  });
}

if(harmorLoopBtn)harmorLoopBtn.addEventListener('click',()=>{
  const p=getActiveHarmorParams();
  p.loop=!p.loop;
  syncHarmorUI();
  commitPlaylistHistory();
});
if(harmorRevBtn)harmorRevBtn.addEventListener('click',()=>{
  const p=getActiveHarmorParams();
  p.reverse=!p.reverse;
  syncHarmorUI();
  commitPlaylistHistory();
});
if(harmorWindow){
  harmorWindow.querySelectorAll('.harmor-part-btn').forEach(btn=>{
    btn.addEventListener('click',()=>{
      const p=getActiveHarmorParams();
      p.part=btn.dataset.part||'A';
      syncHarmorUI();
      commitPlaylistHistory();
    });
  });
}
if(harmorPickAudio&&harmorAudioInput){
  harmorPickAudio.addEventListener('click',()=>harmorAudioInput.click());
  harmorAudioInput.addEventListener('change',()=>{
    const file=harmorAudioInput.files&&harmorAudioInput.files[0];
    if(!file)return;
    const ctx=ensureAudioCtx();
    if(ctx&&file.arrayBuffer){
      decodeSampleCached(ctx,file).then(decoded=>{
        const p=getActiveHarmorParams();
        p.audioBuffer=decoded;
        p.reversedBuffer=null;
        p.audioName=file.name;
        syncHarmorUI();
        commitPlaylistHistory();
      }).catch(()=>{});
    }
    harmorAudioInput.value='';
  });
}

function buildHarmorKeyboard(){
  if(!harmorKeyboard)return;
  harmorKeyboard.innerHTML='';
  const startMidi=60, endMidi=83;
  const whites=[];
  for(let m=startMidi;m<=endMidi;m++){
    if(![1,3,6,8,10].includes(m%12))whites.push(m);
  }
  whites.forEach(m=>{
    const key=document.createElement('div');
    key.className='flkeys-white-key';
    if(m%12===0)key.textContent=midiToName(m);
    key.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      key.classList.add('active');
      const ctx=ensureAudioCtx();
      if(ctx){
        const graph=initMixerAudioGraph(ctx);
        const target=activePatternClip?getClipMixerTargetNode(graph,activePatternClip):graph.master.input;
        scheduleHarmorNote(ctx,m,ctx.currentTime,0.45,getActiveHarmorParams(),target,null);
      }
      setTimeout(()=>key.classList.remove('active'),180);
    });
    harmorKeyboard.appendChild(key);
  });
  const totalW=whites.length;
  let whiteIdx=0;
  for(let m=startMidi;m<=endMidi;m++){
    if([1,3,6,8,10].includes(m%12)){
      const bkey=document.createElement('div');
      bkey.className='flkeys-black-key';
      bkey.style.left=(((whiteIdx-0.32)/totalW)*100)+'%';
      bkey.style.width=((0.64/totalW)*100)+'%';
      bkey.addEventListener('pointerdown',e=>{
        e.stopPropagation();
        bkey.classList.add('active');
        const ctx=ensureAudioCtx();
        if(ctx){
          const graph=initMixerAudioGraph(ctx);
          const target=activePatternClip?getClipMixerTargetNode(graph,activePatternClip):graph.master.input;
          scheduleHarmorNote(ctx,m,ctx.currentTime,0.45,getActiveHarmorParams(),target,null);
        }
        setTimeout(()=>bkey.classList.remove('active'),180);
      });
      harmorKeyboard.appendChild(bkey);
    }else{
      whiteIdx++;
    }
  }
}

function openHarmorWindow(clipData,pluginLayer){
  closeFlKeysWindow();
  activePatternClip=clipData;
  const plugins=ensurePatternPlugins(clipData);
  if(pluginLayer&&plugins.includes(pluginLayer)){
    activePluginLayer=pluginLayer;
  }else if(activePluginLayer&&plugins.includes(activePluginLayer)&&activePluginLayer.baseName==='Harmor'){
    // keep current
  }else{
    activePluginLayer=plugins.find(p=>p.baseName==='Harmor')||plugins[0]||null;
  }
  if(!activePluginLayer){
    activePluginLayer=addPluginLayerToPattern(clipData,'Harmor');
  }
  if(!activePluginLayer.harmorParams)activePluginLayer.harmorParams={...DEFAULT_HARMOR_PARAMS};
  if(harmorTitle)harmorTitle.textContent=activePluginLayer.name+' ('+(activePatternClip.mixerInsert?'Insert '+activePatternClip.mixerInsert:'Master')+')';
  harmorWindow.classList.add('open');
  harmorWindow.setAttribute('aria-hidden','false');
  requestAnimationFrame(()=>syncHarmorUI());
}
function closeHarmorWindow(){
  if(harmorWindow){
    harmorWindow.classList.remove('open');
    harmorWindow.setAttribute('aria-hidden','true');
  }
}
if(harmorCloseBtn)harmorCloseBtn.addEventListener('click',closeHarmorWindow);
if(harmorToPianoRoll)harmorToPianoRoll.addEventListener('click',()=>{
  closeHarmorWindow();
  if(activePatternClip)openPianoRollForClip(activePatternClip,activePluginLayer);
});
if(harmorTitlebar&&harmorWindow){
  let hmDrag=false, hmSx=0, hmSy=0, hmSl=0, hmSt=0;
  harmorTitlebar.addEventListener('pointerdown',e=>{
    if(e.target.closest('button'))return;
    try{harmorTitlebar.setPointerCapture(e.pointerId);}catch(_){}
    const r=harmorWindow.getBoundingClientRect();
    harmorWindow.style.left=r.left+'px';
    harmorWindow.style.top=r.top+'px';
    harmorWindow.style.transform='none';
    hmDrag=true;hmSx=e.clientX;hmSy=e.clientY;hmSl=r.left;hmSt=r.top;
  });
  harmorTitlebar.addEventListener('pointermove',e=>{
    if(!hmDrag)return;
    harmorWindow.style.left=Math.max(0,Math.min(window.innerWidth-120,hmSl+(e.clientX-hmSx)))+'px';
    harmorWindow.style.top=Math.max(0,Math.min(window.innerHeight-80,hmSt+(e.clientY-hmSy)))+'px';
  });
  harmorTitlebar.addEventListener('pointerup',()=>{hmDrag=false;});
  harmorTitlebar.addEventListener('pointercancel',()=>{hmDrag=false;});
}
buildHarmorKeyboard();

// ================= PIANO ROLL EDITOR =================
const pianoRollOverlay=document.getElementById('pianoRollOverlay');
const prWorkspace=document.getElementById('prWorkspace');
const prRuler=document.getElementById('prRuler');
const prKeysCol=document.getElementById('prKeysCol');
const prGrid=document.getElementById('prGrid');
const prMagnetBtn=document.getElementById('prMagnetBtn');
const prCloseBtn=document.getElementById('prCloseBtn');
const prNoteActions=document.getElementById('prNoteActions');
const prCopyBtn=document.getElementById('prCopyBtn');
const prCutBtn=document.getElementById('prCutBtn');
const prDeleteBtn=document.getElementById('prDeleteBtn');
const prSlideBtn=document.getElementById('prSlideBtn');
const prPasteBtn=document.getElementById('prPasteBtn');

const PR_MIDI_HIGH=84, PR_MIDI_LOW=48; // C6..C3
const PR_ROWS=PR_MIDI_HIGH-PR_MIDI_LOW+1;
let prBeatW=34, prRowH=24, prSnap=0.25, prMagnetOn=true, prBars=32;
let selectedPrNote=null, pianoRollClipboard=null;
let prPinching=false, prPinchBlockUntil=0;
let prSel=new Set(), prSelecting=false;

function getRequiredPrBars(extraMin=0){
  let maxBeat=Math.max(0,extraMin);
  if(activePatternClip){
    maxBeat=Math.max(maxBeat,activePatternClip.durationBeats||0);
    const notes=activePatternClip.notes||[];
    for(let i=0;i<notes.length;i++){
      const n=notes[i];
      const end=(n.startBeat||0)+(n.durBeats||1);
      if(end>maxBeat)maxBeat=end;
    }
  }
  const relPos=(typeof position==='number'?position:0)-((activePatternClip&&activePatternClip.startBeat)||0);
  if(relPos>0)maxBeat=Math.max(maxBeat,relPos+8);
  return Math.max(32,Math.ceil(maxBeat)+8);
}
function applyPrBarsLayout(){
  if(!pianoRollOverlay||!prRuler)return;
  pianoRollOverlay.style.setProperty('--prBars',prBars);
  const frag=document.createDocumentFragment();
  while(prRuler.children.length+frag.childNodes.length<prBars){
    const sp=document.createElement('span');
    sp.textContent=prRuler.children.length+frag.childNodes.length+1;
    frag.appendChild(sp);
  }
  if(frag.childNodes.length)prRuler.appendChild(frag);
  while(prRuler.children.length>prBars)prRuler.lastElementChild.remove();
}
function ensurePrBars(minBars){
  const target=Math.max(32,Math.ceil(minBars));
  if(target<=prBars&&prRuler&&prRuler.children.length===prBars){
    if(pianoRollOverlay&&pianoRollOverlay.style.getPropertyValue('--prBars')!==String(prBars)){
      pianoRollOverlay.style.setProperty('--prBars',prBars);
    }
    return;
  }
  if(target>prBars)prBars=target;
  applyPrBarsLayout();
}
function syncPrBars(extraMin=0){
  const target=getRequiredPrBars(extraMin);
  if(target===prBars&&prRuler&&prRuler.children.length===prBars){
    if(pianoRollOverlay&&pianoRollOverlay.style.getPropertyValue('--prBars')!==String(prBars)){
      pianoRollOverlay.style.setProperty('--prBars',prBars);
    }
    return;
  }
  prBars=target;
  applyPrBarsLayout();
}
function initPianoRollGrid(){
  if(!prRuler||!prKeysCol||!prGrid)return;
  prRuler.innerHTML='';
  syncPrBars();
  prKeysCol.innerHTML='';
  prGrid.querySelectorAll('.pr-row-bg').forEach(el=>el.remove());
  for(let r=0;r<PR_ROWS;r++){
    const midi=PR_MIDI_HIGH-r;
    const pc=midi%12;
    const isBlack=[1,3,6,8,10].includes(pc);
    const key=document.createElement('div');
    key.className='pr-key '+(isBlack?'black':'white');
    key.textContent=isBlack?'':midiToName(midi);
    key.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      key.classList.add('active');
      previewPianoRollNote(midi,0.35);
      setTimeout(()=>key.classList.remove('active'),180);
    });
    prKeysCol.appendChild(key);

    const rowBg=document.createElement('div');
    rowBg.className='pr-row-bg'+(isBlack?' black-row':'');
    rowBg.style.top=(r*prRowH)+'px';
    prGrid.insertBefore(rowBg,prNoteActions);
  }
  prGrid.style.height=(PR_ROWS*prRowH)+'px';
}

function previewPianoRollNote(midi,durSec=0.28){
  const ctx=ensureAudioCtx();
  if(!ctx)return;
  const graph=initMixerAudioGraph(ctx);
  const target=activePatternClip?getClipMixerTargetNode(graph,activePatternClip):graph.master.input;
  if(activePluginLayer&&activePluginLayer.baseName==='Harmor'){
    scheduleHarmorNote(ctx,midi,ctx.currentTime,durSec,getActiveHarmorParams(),target,null);
  }else{
    scheduleFlKeysSynthNote(ctx,midi,ctx.currentTime,durSec,getActiveFlKeysParams(),target,null);
  }
}

function snapPrBeat(beat){
  if(!prMagnetOn)return Math.max(0,beat);
  return Math.max(0,Math.round(beat/prSnap)*prSnap);
}

function updatePrPasteVisibility(){
  const hasClip=Boolean(pianoRollClipboard);
  if(prPasteBtn)prPasteBtn.hidden=!hasClip;
}

function hidePrNoteActions(){
  selectedPrNote=null;
  prSel.clear();
  if(prNoteActions){
    prNoteActions.classList.remove('visible');
    prNoteActions.setAttribute('aria-hidden','true');
  }
  if(prGrid)prGrid.querySelectorAll('.pr-note.selected').forEach(el=>el.classList.remove('selected'));
}

function syncPrSelClasses(){
  if(!prGrid)return;
  prGrid.querySelectorAll('.pr-note').forEach(el=>el.classList.toggle('selected',prSel.has(el._prNote)));
}

// Place the action bar above the bounding box of all selected notes.
function positionPrActions(){
  if(!prNoteActions||!prGrid)return;
  let minL=Infinity,maxR=-Infinity,minT=Infinity;
  prGrid.querySelectorAll('.pr-note').forEach(el=>{
    if(!prSel.has(el._prNote))return;
    const l=parseFloat(el.style.left)||0, w=parseFloat(el.style.width)||prBeatW, t=parseFloat(el.style.top)||0;
    minL=Math.min(minL,l);maxR=Math.max(maxR,l+w);minT=Math.min(minT,t);
  });
  if(minL===Infinity)return;
  prNoteActions.style.left=Math.max(85,(minL+maxR)/2)+'px';
  prNoteActions.style.top=Math.max(48,minT)+'px';
}

function showPrGroupActions(notes){
  prSel=new Set(notes);
  selectedPrNote=notes[0]||null;
  if(!selectedPrNote){hidePrNoteActions();return;}
  syncPrSelClasses();
  positionPrActions();
  if(prSlideBtn)prSlideBtn.classList.toggle('active',notes.every(n=>n.isSlide));
  updatePrPasteVisibility();
  prNoteActions.classList.add('visible');
  prNoteActions.setAttribute('aria-hidden','false');
}

function showPrNoteActions(note,noteEl){
  showPrGroupActions([note]);
}

function getActivePrNotes(){
  if(!activePatternClip)return [];
  const notes=activePatternClip.notes||[];
  const activeId=getActivePluginId();
  if(!activeId)return notes;
  return notes.filter(n=>(n.pluginId||activeId)===activeId);
}
function getGhostPrNotes(){
  if(!activePatternClip)return [];
  const notes=activePatternClip.notes||[];
  const activeId=getActivePluginId();
  if(!activeId)return [];
  return notes.filter(n=>n.pluginId&&n.pluginId!==activeId);
}
function renderPianoRollNotes(){
  if(!prGrid||!activePatternClip)return;
  prGrid.querySelectorAll('.pr-note').forEach(el=>el.remove());
  const ghostNotes=getGhostPrNotes();
  const ghostSlideInfo=buildSlideChains(ghostNotes);
  ghostNotes.forEach(note=>{
    const r=PR_MIDI_HIGH-note.midi;
    if(r<0||r>=PR_ROWS)return;
    const el=document.createElement('div');
    let cls='pr-note ghost';
    if(note.isSlide){
      cls+=' slide-note';
      const ref=ghostSlideInfo.prevOf.get(note);
      if(ref&&note.midi<ref.midi)cls+=' slide-down';
    }
    el.className=cls;
    el.style.left=(note.startBeat*prBeatW)+'px';
    el.style.top=(r*prRowH)+'px';
    el.style.width=Math.max(10,(note.durBeats||1)*prBeatW)+'px';
    prGrid.insertBefore(el,prNoteActions);
  });
  const notes=getActivePrNotes();
  const slideInfo=buildSlideChains(notes);
  notes.forEach(note=>{
    const r=PR_MIDI_HIGH-note.midi;
    if(r<0||r>=PR_ROWS)return;
    const el=document.createElement('div');
    let cls='pr-note';
    if(note.isSlide){
      cls+=' slide-note';
      const ref=slideInfo.prevOf.get(note);
      if(ref&&note.midi<ref.midi)cls+=' slide-down';
    }
    if(prSel.has(note))cls+=' selected';
    el.className=cls;
    el._prNote=note;
    el.style.left=(note.startBeat*prBeatW)+'px';
    el.style.top=(r*prRowH)+'px';
    el.style.width=Math.max(10,(note.durBeats||1)*prBeatW)+'px';
    el.innerHTML='<div class="pr-note-resize"></div>';

    const resizeHandle=el.querySelector('.pr-note-resize');
    resizeHandle.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      try{resizeHandle.setPointerCapture(e.pointerId);}catch(_){}
      const sx=e.clientX, origDur=note.durBeats||1;
      const onMove=ev=>{
        const rawDur=Math.max(0.125,origDur+(ev.clientX-sx)/prBeatW);
        note.durBeats=prMagnetOn?Math.max(prSnap,Math.round(rawDur/prSnap)*prSnap):rawDur;
        el.style.width=Math.max(10,note.durBeats*prBeatW)+'px';
        ensurePrBars(note.startBeat+note.durBeats+8);
      };
      const onUp=()=>{
        resizeHandle.removeEventListener('pointermove',onMove);
        resizeHandle.removeEventListener('pointerup',onUp);
        resizeHandle.removeEventListener('pointercancel',onUp);
        syncPrBars();
        if(selectedPrNote===note)showPrNoteActions(note,el);
        prCommitHistory();
      };
      resizeHandle.addEventListener('pointermove',onMove);
      resizeHandle.addEventListener('pointerup',onUp);
      resizeHandle.addEventListener('pointercancel',onUp);
    });

    el.addEventListener('pointerdown',e=>{
      if(e.target.closest('.pr-note-resize'))return;
      e.stopPropagation();
      try{el.setPointerCapture(e.pointerId);}catch(_){}
      const sx=e.clientX, sy=e.clientY;
      const origBeat=note.startBeat, origMidi=note.midi;
      const isGroup=prSel.has(note)&&prSel.size>1;
      const groupOrig=isGroup?[...prSel].map(n=>({n,beat:n.startBeat,midi:n.midi})):null;
      let dragged=false;
      const onMove=ev=>{
        const dx=ev.clientX-sx, dy=ev.clientY-sy;
        if(!dragged&&Math.hypot(dx,dy)>5){
          dragged=true;
          if(isGroup){prNoteActions.classList.remove('visible');}
          else hidePrNoteActions();
        }
        if(!dragged)return;
        if(isGroup){
          let dBeat=snapPrBeat(Math.max(0,origBeat+dx/prBeatW))-origBeat;
          const minBeat=Math.min(...groupOrig.map(g=>g.beat));
          if(minBeat+dBeat<0)dBeat=-minBeat;
          const maxM=Math.max(...groupOrig.map(g=>g.midi)), minM=Math.min(...groupOrig.map(g=>g.midi));
          let dRow=Math.round(dy/prRowH);
          dRow=Math.max(maxM-PR_MIDI_HIGH,Math.min(minM-PR_MIDI_LOW,dRow));
          const prevMidi=note.midi;
          let maxEnd=0;
          groupOrig.forEach(g=>{g.n.startBeat=g.beat+dBeat;g.n.midi=g.midi-dRow;maxEnd=Math.max(maxEnd,g.n.startBeat+(g.n.durBeats||1));});
          ensurePrBars(maxEnd+8);
          prGrid.querySelectorAll('.pr-note').forEach(nel=>{
            const n=nel._prNote;
            if(!n||!prSel.has(n))return;
            nel.style.left=(n.startBeat*prBeatW)+'px';
            nel.style.top=((PR_MIDI_HIGH-n.midi)*prRowH)+'px';
          });
          if(note.midi!==prevMidi)previewPianoRollNote(note.midi,0.2);
          return;
        }
        note.startBeat=snapPrBeat(Math.max(0,origBeat+dx/prBeatW));
        ensurePrBars(note.startBeat+(note.durBeats||1)+8);
        const nextRow=Math.max(0,Math.min(PR_ROWS-1,(PR_MIDI_HIGH-origMidi)+Math.round(dy/prRowH)));
        const nextMidi=PR_MIDI_HIGH-nextRow;
        if(nextMidi!==note.midi){
          note.midi=nextMidi;
          previewPianoRollNote(nextMidi,0.2);
        }
        el.style.left=(note.startBeat*prBeatW)+'px';
        el.style.top=(nextRow*prRowH)+'px';
      };
      const onUp=()=>{
        el.removeEventListener('pointermove',onMove);
        el.removeEventListener('pointerup',onUp);
        el.removeEventListener('pointercancel',onUp);
        if(!dragged){
          if(prSel.size>1&&prSel.has(note))showPrNoteActions(note,el);
          else if(selectedPrNote===note)hidePrNoteActions();
          else showPrNoteActions(note,el);
        }else{
          syncPrBars();
          renderPianoRollNotes();
          if(isGroup)showPrGroupActions(groupOrig.map(g=>g.n));
          prCommitHistory();
        }
      };
      el.addEventListener('pointermove',onMove);
      el.addEventListener('pointerup',onUp);
      el.addEventListener('pointercancel',onUp);
    });

    prGrid.insertBefore(el,prNoteActions);
  });
}

const prSelRect=document.createElement('div');
prSelRect.className='pr-selection';
if(prGrid)prGrid.insertBefore(prSelRect,prNoteActions);
function prNotesInBox(x1,y1,x2,y2){
  const l=Math.min(x1,x2), r=Math.max(x1,x2), t=Math.min(y1,y2), b=Math.max(y1,y2);
  return getActivePrNotes().filter(n=>{
    const nl=n.startBeat*prBeatW, nr=nl+Math.max(10,(n.durBeats||1)*prBeatW);
    const nt=(PR_MIDI_HIGH-n.midi)*prRowH, nb=nt+prRowH;
    return nr>=l&&nl<=r&&nb>=t&&nt<=b;
  });
}
if(prGrid){
  let prTapSx=0, prTapSy=0, prTapMoved=false, prHoldTimer=null, prSelPid=null, prBoxX=0, prBoxY=0;
  const prLocal=e=>{
    const gr=prGrid.getBoundingClientRect();
    return {x:Math.max(0,Math.min(gr.width,e.clientX-gr.left)),y:Math.max(0,Math.min(gr.height,e.clientY-gr.top))};
  };
  const prEndSelectMode=()=>{
    clearTimeout(prHoldTimer);
    prSelRect.classList.remove('visible');
    prSelecting=false;
    prWorkspace.style.touchAction='';
    if(prSelPid!==null){try{if(prGrid.hasPointerCapture(prSelPid))prGrid.releasePointerCapture(prSelPid);}catch(_){}}
    prSelPid=null;
  };
  prGrid.addEventListener('pointerdown',e=>{
    if(e.target.closest('.pr-note')||e.target.closest('.pr-note-actions'))return;
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(prSelPid!==null)return;
    prTapSx=e.clientX;prTapSy=e.clientY;prTapMoved=false;
    prSelPid=e.pointerId;
    const pt=prLocal(e);
    clearTimeout(prHoldTimer);
    prHoldTimer=setTimeout(()=>{
      if(prSelPid===null||prTapMoved||prPinching)return;
      hidePrNoteActions();
      prSelecting=true;
      prWorkspace.style.touchAction='none';
      try{prGrid.setPointerCapture(prSelPid);}catch(_){}
      prBoxX=pt.x;prBoxY=pt.y;
      prSelRect.style.left=pt.x+'px';prSelRect.style.top=pt.y+'px';
      prSelRect.style.width='0px';prSelRect.style.height='0px';
      prSelRect.classList.add('visible');
    },430);
  });
  prGrid.addEventListener('pointermove',e=>{
    if(e.pointerId!==prSelPid)return;
    if(prSelecting){
      const pt=prLocal(e);
      prSelRect.style.left=Math.min(prBoxX,pt.x)+'px';
      prSelRect.style.top=Math.min(prBoxY,pt.y)+'px';
      prSelRect.style.width=Math.abs(pt.x-prBoxX)+'px';
      prSelRect.style.height=Math.abs(pt.y-prBoxY)+'px';
      prSel=new Set(prNotesInBox(prBoxX,prBoxY,pt.x,pt.y));
      syncPrSelClasses();
      return;
    }
    if(Math.hypot(e.clientX-prTapSx,e.clientY-prTapSy)>6){prTapMoved=true;clearTimeout(prHoldTimer);}
  });
  prGrid.addEventListener('pointercancel',e=>{
    if(e.pointerId!==prSelPid)return;
    if(prSelecting){hidePrNoteActions();}
    prEndSelectMode();
  });
  prGrid.addEventListener('lostpointercapture',e=>{if(prSelecting&&e.pointerId===prSelPid){/* released on pointerup */}});
  prGrid.addEventListener('pointerup',e=>{
    if(e.pointerId===prSelPid&&prSelecting){
      const chosen=[...prSel];
      prEndSelectMode();
      prPinchBlockUntil=Date.now()+200;
      if(chosen.length)showPrGroupActions(chosen);else hidePrNoteActions();
      return;
    }
    if(e.pointerId===prSelPid)prEndSelectMode();
    if(prTapMoved||!activePatternClip||prPinching||Date.now()<prPinchBlockUntil)return;
    if(e.target.closest('.pr-note')||e.target.closest('.pr-note-actions'))return;
    if(selectedPrNote){hidePrNoteActions();return;}
    const gr=prGrid.getBoundingClientRect();
    const x=Math.max(0,e.clientX-gr.left);
    const y=Math.max(0,e.clientY-gr.top);
    const row=Math.max(0,Math.min(PR_ROWS-1,Math.floor(y/prRowH)));
    const midi=PR_MIDI_HIGH-row;
    const beat=snapPrBeat(Math.floor((x/prBeatW)/prSnap)*prSnap);
    const newNote={midi,startBeat:beat,durBeats:1,isSlide:false,pluginId:getActivePluginId()};
    activePatternClip.notes.push(newNote);
    ensurePrBars(newNote.startBeat+(newNote.durBeats||1)+8);
    previewPianoRollNote(midi,0.28);
    renderPianoRollNotes();
    prCommitHistory();
  });
}

function prSelectedList(){
  const list=[...prSel];
  if(!list.length&&selectedPrNote)list.push(selectedPrNote);
  return list;
}
function prMakeClipboard(list){
  const minStart=Math.min(...list.map(n=>n.startBeat));
  return {notes:list.map(n=>({midi:n.midi,rel:n.startBeat-minStart,durBeats:n.durBeats||1,isSlide:Boolean(n.isSlide)}))};
}
if(prCopyBtn)prCopyBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const list=prSelectedList();
  if(!list.length)return;
  pianoRollClipboard=prMakeClipboard(list);
  updatePrPasteVisibility();
});
if(prCutBtn)prCutBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const list=prSelectedList();
  if(!list.length||!activePatternClip)return;
  pianoRollClipboard=prMakeClipboard(list);
  activePatternClip.notes=activePatternClip.notes.filter(n=>!list.includes(n));
  syncPrBars();
  hidePrNoteActions();
  updatePrPasteVisibility();
  renderPianoRollNotes();
  prCommitHistory();
});
if(prDeleteBtn)prDeleteBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const list=prSelectedList();
  if(!list.length||!activePatternClip)return;
  activePatternClip.notes=activePatternClip.notes.filter(n=>!list.includes(n));
  syncPrBars();
  hidePrNoteActions();
  renderPianoRollNotes();
  prCommitHistory();
});
if(prSlideBtn)prSlideBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const list=prSelectedList();
  if(!list.length)return;
  const next=!list.every(n=>n.isSlide);
  list.forEach(n=>{n.isSlide=next;});
  prSlideBtn.classList.toggle('active',next);
  renderPianoRollNotes();
  prCommitHistory();
});
function pasteClipboardNote(){
  if(!pianoRollClipboard||!activePatternClip)return;
  const list=prSelectedList();
  const baseBeat=list.length?Math.max(...list.map(n=>n.startBeat+(n.durBeats||1))):snapPrBeat(prWorkspace.scrollLeft/prBeatW+1);
  const pasted=pianoRollClipboard.notes.map(c=>({midi:c.midi,startBeat:baseBeat+c.rel,durBeats:c.durBeats,isSlide:c.isSlide,pluginId:getActivePluginId()}));
  pasted.forEach(n=>activePatternClip.notes.push(n));
  const maxPastedEnd=pasted.reduce((m,n)=>Math.max(m,n.startBeat+(n.durBeats||1)),0);
  ensurePrBars(maxPastedEnd+8);
  previewPianoRollNote(pasted[0].midi,0.25);
  hidePrNoteActions();
  renderPianoRollNotes();
  if(pasted.length>1)showPrGroupActions(pasted);
  prCommitHistory();
}
if(prPasteBtn)prPasteBtn.addEventListener('click',e=>{e.stopPropagation();pasteClipboardNote();});
if(prMagnetBtn)prMagnetBtn.addEventListener('click',()=>{
  prMagnetOn=!prMagnetOn;
  prMagnetBtn.classList.toggle('active',prMagnetOn);
});

// ---- piano roll note history
function prSnapshot(){return JSON.stringify(activePatternClip&&activePatternClip.notes||[]);}
function prResetHistory(){
  prHistClip=activePatternClip;
  prHistStack=[prSnapshot()];
  prHistIdx=0;
  updateUndoRedoUI();
}
function prCommitHistory(){
  if(!activePatternClip||prHistClip!==activePatternClip)return;
  const snap=prSnapshot();
  if(snap===prHistStack[prHistIdx]){updateUndoRedoUI();return;}
  prHistStack.splice(prHistIdx+1);
  prHistStack.push(snap);
  if(prHistStack.length>100)prHistStack.shift();
  prHistIdx=prHistStack.length-1;
  updateUndoRedoUI();
}
function prStepHistory(dir){
  if(!activePatternClip||prHistClip!==activePatternClip)return;
  const next=prHistIdx+dir;
  if(next<0||next>=prHistStack.length)return;
  prHistIdx=next;
  activePatternClip.notes=JSON.parse(prHistStack[prHistIdx]);
  prSel.clear();
  syncPrBars();
  hidePrNoteActions();
  renderPianoRollNotes();
  updateUndoRedoUI();
  if(playing)schedulePlaylistAudio();
}

function openPianoRollForClip(clipData,pluginLayer){
  activePatternClip=clipData;
  if(!activePatternClip.notes)activePatternClip.notes=[];
  const plugins=ensurePatternPlugins(activePatternClip);
  if(pluginLayer&&plugins.includes(pluginLayer)){
    activePluginLayer=pluginLayer;
  }else if(!(activePluginLayer&&plugins.includes(activePluginLayer))){
    activePluginLayer=plugins[0]||addPluginLayerToPattern(activePatternClip,'FL Keys');
  }
  initPianoRollGrid();
  hidePrNoteActions();
  updatePrPasteVisibility();
  renderPianoRollNotes();
  pianoRollOverlay.classList.add('open');
  pianoRollOverlay.setAttribute('aria-hidden','false');
  prResetHistory();
  applyPrZoomLayout();
  requestAnimationFrame(()=>{
    prWorkspace.scrollTop=Math.max(0,(PR_MIDI_HIGH-64)*prRowH-prWorkspace.clientHeight*0.4);
  });
}

if(prCloseBtn)prCloseBtn.addEventListener('click',()=>{
  pianoRollOverlay.classList.remove('open');
  pianoRollOverlay.setAttribute('aria-hidden','true');
  closeFlKeysWindow();
  hidePrNoteActions();
  selectedPrNote=null;
  const clip=activePatternClip;
  if(clip){
    const maxBeat=clip.notes.reduce((m,n)=>Math.max(m,n.startBeat+(n.durBeats||1)),3);
    clip.durationBeats=Math.max(3,Math.ceil(maxBeat));
    clip.el.style.width=Math.max(12,Math.round(clip.durationBeats*getPxPerBeat()))+'px';
    syncPlaylistBars((clip.startBeat||0)+clip.durationBeats+8);
    requestAnimationFrame(()=>{
      drawPatternPreview(clip);
      const ws=document.getElementById('workspace');
      if(ws){
        const left=clip.el.offsetLeft, right=left+clip.el.offsetWidth;
        if(left<ws.scrollLeft||right>ws.scrollLeft+ws.clientWidth)ws.scrollLeft=Math.max(0,left-40);
      }
      clip.el.scrollIntoView({block:'nearest',inline:'nearest'});
    });
    commitPlaylistHistory();
    renderRightDrawerList();
    if(playing)schedulePlaylistAudio();
  }
  prHistClip=null;prHistStack=[];prHistIdx=0;
  updateUndoRedoUI();
});

// ================= PIANO ROLL: ZOOM + PLAYHEAD =================
const PR_BASE_BEAT_W=34, PR_BASE_ROW_H=24;
const PR_MIN_BEAT_W=12, PR_MAX_BEAT_W=130, PR_MIN_ROW_H=12, PR_MAX_ROW_H=64;
const prPlayheadLine=document.getElementById('prPlayhead');
const prPlayheadCap=document.getElementById('prPlayheadCap');

let _prKeyW=0;
function getPrKeyW(){if(_prKeyW)return _prKeyW;const w=prKeysCol&&prKeysCol.offsetWidth;if(w>0)_prKeyW=w;return w||42;}
function applyPrZoomLayout(chX=true,chY=true){
  if(!pianoRollOverlay||!prGrid)return;
  markZooming(pianoRollOverlay,'pr');
  const st=pianoRollOverlay.style;
  if(chX){st.setProperty('--prBeatW',prBeatW+'px');st.setProperty('--prSubW',(prBeatW/4)+'px');}
  if(chY){
    st.setProperty('--prRowH',prRowH+'px');
    prGrid.style.height=(PR_ROWS*prRowH)+'px';
    const rows=prGrid.querySelectorAll('.pr-row-bg');
    for(let i=0;i<rows.length;i++)rows[i].style.top=(i*prRowH)+'px';
  }
  const notes=prGrid.querySelectorAll('.pr-note');
  for(let i=0;i<notes.length;i++){
    const el=notes[i],n=el._prNote; if(!n)continue;
    if(chX){el.style.left=(n.startBeat*prBeatW)+'px';el.style.width=Math.max(10,(n.durBeats||1)*prBeatW)+'px';}
    if(chY)el.style.top=((PR_MIDI_HIGH-n.midi)*prRowH)+'px';
  }
  if(prSel.size)positionPrActions();
  updatePrPlayhead();
}

let prPrevMidX=0, prPrevMidY=0, prPrevSpanX=0, prPrevSpanY=0;
function applyPrPinch(midX,midY,spanX,spanY){
  const rect=prWorkspace.getBoundingClientRect();
  const keyW=getPrKeyW();
  const rulerH=(prWorkspace.querySelector('.pr-timeline-row')||{}).offsetHeight||26;
  const worldBeat=((prPrevMidX-rect.left)+prWorkspace.scrollLeft-keyW)/prBeatW;
  const worldRow=((prPrevMidY-rect.top)+prWorkspace.scrollTop-rulerH)/prRowH;
  let changed=false,chX=false,chY=false;
  if(prPrevSpanX>=MIN_SPAN_THRESHOLD&&spanX>=MIN_SPAN_THRESHOLD){
    const nb=Math.max(PR_MIN_BEAT_W,Math.min(PR_MAX_BEAT_W,prBeatW*(spanX/prPrevSpanX)));
    if(nb!==prBeatW){prBeatW=nb;changed=true;chX=true;}
  }
  if(prPrevSpanY>=MIN_SPAN_THRESHOLD&&spanY>=MIN_SPAN_THRESHOLD){
    const nr=Math.max(PR_MIN_ROW_H,Math.min(PR_MAX_ROW_H,prRowH*(spanY/prPrevSpanY)));
    if(nr!==prRowH){prRowH=nr;changed=true;chY=true;}
  }
  if(changed)applyPrZoomLayout(chX,chY);
  prWorkspace.scrollLeft=Math.max(0,worldBeat*prBeatW-(midX-rect.left-keyW));
  prWorkspace.scrollTop=Math.max(0,worldRow*prRowH-(midY-rect.top-rulerH));
}

if(prWorkspace){
  let prLatest=null, prRaf=0;
  const flush=()=>{
    prRaf=0;
    if(!prPinching||!prLatest)return;
    const l=prLatest; prLatest=null;
    applyPrPinch(l.mx,l.my,l.sx,l.sy);
    prPrevMidX=l.mx;prPrevMidY=l.my;prPrevSpanX=l.sx;prPrevSpanY=l.sy;
  };
  prWorkspace.addEventListener('touchstart',e=>{
    if(e.touches.length===2){
      prPinching=true;
      prWorkspace.style.touchAction='none';
      hidePrNoteActions();
      const a=e.touches[0], b=e.touches[1];
      prPrevMidX=(a.clientX+b.clientX)/2; prPrevMidY=(a.clientY+b.clientY)/2;
      prPrevSpanX=Math.abs(a.clientX-b.clientX); prPrevSpanY=Math.abs(a.clientY-b.clientY);
    }
  },{passive:true});
  prWorkspace.addEventListener('touchmove',e=>{
    if(prPinching&&e.touches.length===2){
      e.preventDefault();
      const a=e.touches[0], b=e.touches[1];
      prLatest={mx:(a.clientX+b.clientX)/2,my:(a.clientY+b.clientY)/2,sx:Math.abs(a.clientX-b.clientX),sy:Math.abs(a.clientY-b.clientY)};
      if(!prRaf)prRaf=requestAnimationFrame(flush);
    }else if(prSelecting&&e.touches.length===1){
      e.preventDefault();
    }
  },{passive:false});
  const endPinch=e=>{
    if(e.touches.length<2&&prPinching){
      if(prRaf){cancelAnimationFrame(prRaf);prRaf=0;}
      if(prLatest)flush();
      prPinching=false; prLatest=null;
      prPinchBlockUntil=Date.now()+350;
      prWorkspace.style.touchAction='';
    }
  };
  prWorkspace.addEventListener('touchend',endPinch,{passive:true});
  prWorkspace.addEventListener('touchcancel',endPinch,{passive:true});
  let prWAcc=null,prWRaf=0;
  prWorkspace.addEventListener('wheel',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey){
      e.preventDefault();
      if(!prWAcc||prWAcc.alt!==e.altKey)prWAcc={f:1,alt:e.altKey};
      prWAcc.f*=Math.exp(-e.deltaY*0.003);
      prWAcc.x=e.clientX;prWAcc.y=e.clientY;
      if(!prWRaf)prWRaf=requestAnimationFrame(()=>{
        prWRaf=0;
        const a=prWAcc;prWAcc=null;
        if(!a)return;
        prPrevMidX=a.x;prPrevMidY=a.y;
        if(a.alt){prPrevSpanX=0;prPrevSpanY=100;applyPrPinch(a.x,a.y,0,100*a.f);}
        else{prPrevSpanX=100;prPrevSpanY=0;applyPrPinch(a.x,a.y,100*a.f,0);}
      });
    }
  },{passive:false});
}

// Playhead (pattern-relative: beat 0 = start of the clip in the playlist)
function updatePrPlayhead(){
  if(!pianoRollOverlay||!pianoRollOverlay.classList.contains('open')||!prPlayheadLine||!prPlayheadCap)return;
  const clip=activePatternClip;
  const rel=position-((clip&&clip.startBeat)||0);
  if(rel<0){prPlayheadLine.style.display='none';prPlayheadCap.style.display='none';return;}
  const keyW=getPrKeyW();
  ensurePrBars(rel+8);
  const x=rel*prBeatW;
  prPlayheadLine.style.display='block';
  prPlayheadCap.style.display='flex';
  prPlayheadLine.style.left=(keyW+x)+'px';
  prPlayheadCap.style.left=(keyW+x-11)+'px';
  if(playing&&!prPinching){
    const vx=keyW+x-prWorkspace.scrollLeft;
    if(vx>prWorkspace.clientWidth-30||vx<keyW)prWorkspace.scrollLeft=Math.max(0,x-20);
  }
}
prPlayheadHook=updatePrPlayhead;

function prSeekTo(clientX){
  const gr=prGrid.getBoundingClientRect();
  const rel=snapPrBeat(Math.max(0,(clientX-gr.left)/prBeatW));
  ensurePrBars(rel+8);
  setPlayheadBeat(((activePatternClip&&activePatternClip.startBeat)||0)+rel,true);
}
function bindPrSeek(el,fromCap){
  if(!el)return;
  el.addEventListener('pointerdown',e=>{
    if(!fromCap&&e.target.closest('.pr-playhead-cap'))return;
    e.stopPropagation();
    try{el.setPointerCapture(e.pointerId);}catch(_){}
    if(!fromCap)prSeekTo(e.clientX);
    const onMove=ev=>prSeekTo(ev.clientX);
    const onUp=()=>{
      el.removeEventListener('pointermove',onMove);
      el.removeEventListener('pointerup',onUp);
      el.removeEventListener('pointercancel',onUp);
      try{if(el.hasPointerCapture(e.pointerId))el.releasePointerCapture(e.pointerId);}catch(_){}
      if(playing){startStamp=0;schedulePlaylistAudio();}
    };
    el.addEventListener('pointermove',onMove);
    el.addEventListener('pointerup',onUp);
    el.addEventListener('pointercancel',onUp);
  });
}
bindPrSeek(prRuler,false);
bindPrSeek(prPlayheadCap,true);


// ================= VISUALIZER (box next to the mixer button) =================
// Reads the final master output (post-limiter), so it shows exactly what the app produces.
// Tap the box to switch between spectrum bars and oscilloscope.
(function(){
  const box=document.getElementById('spectrumBox');
  const cv=document.getElementById('spectrumCanvas');
  if(!box||!cv)return;
  const g=cv.getContext('2d');
  const BARS=28, F_LO=40, F_HI=16000;
  const level=new Float32Array(BARS), peak=new Float32Array(BARS), hold=new Int16Array(BARS);
  let mode=0;
  try{mode=Number(localStorage.getItem('wk_viz_mode'))===1?1:0;}catch(_){}
  let freq=null,wave=null,lastViz=null,edges=null,edgesKey='',W=0,H=0,sizeDirty=true,idleDrawn=false;

  function resize(){
    const dpr=Math.min(2,window.devicePixelRatio||1);
    // the transport bar is rendered at zoom .5, so device pixels = layout px * dpr * .5
    const nw=Math.max(40,Math.round(cv.clientWidth*dpr*0.5)),nh=Math.max(24,Math.round(cv.clientHeight*dpr*0.5));
    if(nw!==cv.width||nh!==cv.height){cv.width=nw;cv.height=nh;}
    W=cv.width;H=cv.height;sizeDirty=false;idleDrawn=false;
  }
  if(window.ResizeObserver)new ResizeObserver(()=>{sizeDirty=true;}).observe(cv);
  window.addEventListener('resize',()=>{sizeDirty=true;});

  box.addEventListener('click',()=>{
    mode=mode?0:1;idleDrawn=false;
    try{localStorage.setItem('wk_viz_mode',String(mode));}catch(_){}
  });

  function bandEdges(sampleRate,bins){
    const key=sampleRate+'|'+bins;
    if(edgesKey===key)return edges;
    edges=new Float32Array(BARS+1);
    const hi=Math.min(F_HI,sampleRate/2*0.95);
    for(let i=0;i<=BARS;i++){
      const f=F_LO*Math.pow(hi/F_LO,i/BARS);
      edges[i]=f/(sampleRate/2)*bins;
    }
    edgesKey=key;return edges;
  }

  function readBars(an){
    const bins=an.frequencyBinCount;
    if(!freq||freq.length!==bins)freq=new Uint8Array(bins);
    an.getByteFrequencyData(freq);
    const e=bandEdges(an.context.sampleRate,bins);
    let any=false;
    for(let i=0;i<BARS;i++){
      const a=e[i],b=Math.max(e[i+1],a+1);
      let sum=0,mx=0,n=0;
      for(let k=Math.floor(a);k<Math.ceil(b)&&k<bins;k++){const v=freq[k];if(v>mx)mx=v;sum+=v;n++;}
      const raw=n?(mx*0.6+(sum/n)*0.4)/255:0;
      // gentle tilt: high bands carry less energy in music
      let v=Math.min(1,Math.pow(raw,1.25)*(0.85+0.55*i/BARS));
      if(v>level[i])level[i]=level[i]+(v-level[i])*0.75; else level[i]=Math.max(0,level[i]-0.045);
      if(level[i]>=peak[i]){peak[i]=level[i];hold[i]=22;}
      else if(hold[i]>0)hold[i]--; else peak[i]=Math.max(level[i],peak[i]-0.02);
      if(level[i]>0.004||peak[i]>0.004)any=true;
    }
    return any;
  }
  function decay(){
    let any=false;
    for(let i=0;i<BARS;i++){
      level[i]=Math.max(0,level[i]-0.06);
      if(hold[i]>0)hold[i]--; else peak[i]=Math.max(level[i],peak[i]-0.03);
      if(level[i]>0.004||peak[i]>0.004)any=true;
    }
    return any;
  }

  function drawBg(){
    g.clearRect(0,0,W,H);
    g.fillStyle='#1d252a';g.fillRect(0,0,W,H);
    g.strokeStyle='rgba(120,140,150,.10)';g.lineWidth=1;
    g.beginPath();
    for(let i=1;i<4;i++){const y=Math.round(H*i/4)+0.5;g.moveTo(0,y);g.lineTo(W,y);}
    g.stroke();
  }
  function segColor(t){return t>0.86?'#ff5a3c':t>0.66?'#f4b900':'#76dc35';}

  function drawBars(){
    drawBg();
    const pad=Math.max(2,Math.round(W*0.025));
    const gw=W-pad*2,slot=gw/BARS,bw=Math.max(1,slot*0.72);
    const seg=Math.max(2,Math.round(H/14)),gap=Math.max(1,Math.round(seg*0.28)),step=seg;
    const rows=Math.floor((H-pad)/step);
    for(let i=0;i<BARS;i++){
      const x=pad+i*slot+(slot-bw)/2;
      const lit=Math.round(level[i]*rows);
      for(let r=0;r<rows;r++){
        const y=H-pad/2-(r+1)*step;
        if(r<lit){g.fillStyle=segColor(r/rows);g.globalAlpha=1;}
        else{g.fillStyle='#5b6e77';g.globalAlpha=0.16;}
        g.fillRect(x,y+gap/2,bw,step-gap);
      }
      g.globalAlpha=1;
      const pr=Math.min(rows-1,Math.round(peak[i]*rows));
      if(pr>lit&&peak[i]>0.02){
        g.fillStyle='#e9f2e4';
        g.fillRect(x,H-pad/2-(pr+1)*step+gap/2,bw,Math.max(1,step-gap-1));
      }
    }
  }

  function drawWave(an,active){
    drawBg();
    const n=an.fftSize;
    if(!wave||wave.length!==n)wave=new Uint8Array(n);
    an.getByteTimeDomainData(wave);
    // trigger on a rising zero crossing so the picture stays still
    let start=0;
    for(let i=1;i<n/2;i++){if(wave[i-1]<128&&wave[i]>=128){start=i;break;}}
    const span=Math.min(1024,n-start-1);
    g.lineWidth=Math.max(1.5,H/32);g.lineJoin='round';
    g.strokeStyle=active?'#76dc35':'#4a5a62';
    g.shadowColor='#76dc35';g.shadowBlur=active?H/8:0;
    g.beginPath();
    for(let i=0;i<span;i++){
      const x=i/(span-1)*W;
      const y=H/2-((wave[start+i]-128)/128)*(H*0.46)*1.6;
      if(i)g.lineTo(x,Math.max(1,Math.min(H-1,y)));else g.moveTo(x,y);
    }
    g.stroke();
    g.shadowBlur=0;
  }

  function loop(){
    requestAnimationFrame(loop);
    if(document.hidden)return;
    if(sizeDirty)resize();
    const an=(typeof mixerGraph!=='undefined'&&mixerGraph&&mixerGraph.viz)||null;
    let active=false;
    if(an&&audioCtx&&audioCtx.state==='running')active=readBars(an);else active=decay();
    if(mode===1){
      if(!active&&idleDrawn)return;
      if(an)drawWave(an,active);else{drawBg();}
      idleDrawn=!active;
    }else{
      if(!active&&idleDrawn)return;
      drawBars();
      idleDrawn=!active;
    }
  }
  resize();drawBars();
  requestAnimationFrame(loop);
})();

// ================= FILE MENU: save / open project, export WAV =================
(function(){
  const fileBtn=document.getElementById('fileBtn'),menu=document.getElementById('fileMenu');
  const fmSave=document.getElementById('fmSave'),fmOpen=document.getElementById('fmOpen'),fmExport=document.getElementById('fmExport');
  const projInput=document.getElementById('projectFileInput');
  const overlay=document.getElementById('busyOverlay'),busyTitle=document.getElementById('busyTitle'),busyFill=document.getElementById('busyFill'),busyMsg=document.getElementById('busyMsg');
  const toastEl=document.getElementById('appToast');
  if(!fileBtn||!menu)return;

  let projectName='waluh_kuning_project';
  let busy=false,toastT=null,creepT=null;

  function toast(msg){
    toastEl.textContent=msg;toastEl.classList.add('show');
    clearTimeout(toastT);toastT=setTimeout(()=>toastEl.classList.remove('show'),3400);
  }
  function busyShow(title){
    busy=true;busyTitle.textContent=title;busyMsg.textContent='';busyFill.style.width='3%';
    overlay.classList.add('open');overlay.setAttribute('aria-hidden','false');
  }
  function busySet(frac,msg){
    if(frac!=null)busyFill.style.width=Math.round(Math.max(3,Math.min(100,frac*100)))+'%';
    if(msg!=null)busyMsg.textContent=msg;
  }
  function busyHide(){
    clearInterval(creepT);busy=false;
    overlay.classList.remove('open');overlay.setAttribute('aria-hidden','true');
  }
  const nextFrame=()=>new Promise(r=>setTimeout(r,30));
  function safeName(n){
    const s=String(n||'').replace(/[^\p{L}\p{N} ._-]+/gu,'').trim().replace(/\s+/g,'_');
    return s||'waluh_kuning_project';
  }
  // Safe file delivery for Android WebViews (especially Acode).
  // NEVER create/click an <a download> with a blob: URL here: Acode 1.13.x
  // forwards that URL to Android DownloadManager, which throws and crashes.
  let pendingExport=null;
  let exportPanel=null;
  function ensureExportPanel(){
    if(exportPanel)return exportPanel;
    exportPanel=document.createElement('section');
    exportPanel.id='waluhExportPanel';
    exportPanel.setAttribute('role','dialog');
    exportPanel.setAttribute('aria-modal','true');
    exportPanel.style.cssText='position:fixed;z-index:100000;inset:0;background:#000b;display:none;align-items:center;justify-content:center;padding:20px;font:14px sans-serif;color:#fff';
    exportPanel.innerHTML='<div style="width:min(420px,100%);background:#202b3c;border:1px solid #536176;border-radius:14px;padding:18px;box-shadow:0 12px 40px #0008"><div id="waluhExportTitle" style="font-size:17px;font-weight:700;margin-bottom:8px">File siap</div><div id="waluhExportInfo" style="color:#d4dbe5;line-height:1.5;margin-bottom:16px"></div><button type="button" id="waluhExportSave" style="width:100%;padding:13px;border:0;border-radius:9px;background:#69c77a;color:#102016;font-weight:700;margin-bottom:9px">Simpan / Bagikan File</button><button type="button" id="waluhExportClose" style="width:100%;padding:11px;border:1px solid #718096;border-radius:9px;background:transparent;color:#fff">Tutup</button></div>';
    document.body.appendChild(exportPanel);
    exportPanel.querySelector('#waluhExportClose').addEventListener('click',()=>{exportPanel.style.display='none';pendingExport=null;});
    exportPanel.querySelector('#waluhExportSave').addEventListener('click',deliverPendingExport);
    return exportPanel;
  }
  function download(blob,name){
    // Queue the file for a deliberate user action. This avoids Acode's native
    // DownloadListener path, which cannot accept blob: URIs on Android 11.
    pendingExport={blob,name};
    const panel=ensureExportPanel();
    panel.querySelector('#waluhExportTitle').textContent='File siap disimpan';
    panel.querySelector('#waluhExportInfo').textContent=`${name} · ${(blob.size/1048576).toFixed(2)} MB. Ketuk tombol di bawah untuk menyimpan melalui pemilih file atau membagikannya.`;
    panel.style.display='flex';
    toast('File sudah dibuat. Ketuk Simpan / Bagikan File pada jendela yang muncul.');
  }
  async function deliverPendingExport(){
    if(!pendingExport)return;
    const item=pendingExport;
    const btn=exportPanel.querySelector('#waluhExportSave');
    btn.disabled=true;btn.textContent='Menyiapkan file…';
    try{
      // File System Access API, when the host WebView exposes it.
      if(typeof window.showSaveFilePicker==='function'){
        const ext=item.name.toLowerCase().endsWith('.wav')?'.wav':'.waluh';
        const mime=ext==='.wav'?'audio/wav':'application/octet-stream';
        const handle=await window.showSaveFilePicker({suggestedName:item.name,types:[{description:ext==='.wav'?'Audio WAV':'Waluh Project',accept:{[mime]:[ext]}}]});
        const writable=await handle.createWritable();await writable.write(item.blob);await writable.close();
        toast('File berhasil disimpan.');exportPanel.style.display='none';pendingExport=null;return;
      }
      // Web Share Level 2 is supported by many Android browsers and lets the
      // user choose Files/Drive/etc without invoking DownloadManager.
      const file=new File([item.blob],item.name,{type:item.blob.type||'application/octet-stream',lastModified:Date.now()});
      if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
        await navigator.share({files:[file],title:item.name});
        toast('File dibagikan. Pilih Simpan ke File jika tersedia.');exportPanel.style.display='none';pendingExport=null;return;
      }
      const info=exportPanel.querySelector('#waluhExportInfo');
      info.textContent='Acode pada perangkat ini tidak menyediakan pemilih penyimpanan atau berbagi file untuk Blob. File belum disimpan agar Acode tidak crash. Buka project melalui Chrome Android (alamat server lokal Acode yang sama), lalu ulangi ekspor; atau gunakan APK WebView yang menyediakan Android Storage Access Framework.';
      btn.textContent='Tidak didukung di Acode';
      btn.disabled=true;
    }catch(err){
      if(err&&err.name==='AbortError'){btn.disabled=false;btn.textContent='Simpan / Bagikan File';return;}
      console.error('File delivery failed:',err);
      exportPanel.querySelector('#waluhExportInfo').textContent='Gagal menyimpan file: '+(err&&err.message?err.message:String(err));
      btn.disabled=false;btn.textContent='Coba lagi';
    }
  }

  // ---- menu open / close
  function setMenu(open){
    menu.classList.toggle('open',open);
    menu.setAttribute('aria-hidden',String(!open));
    fileBtn.classList.toggle('active',open);
    fileBtn.setAttribute('aria-expanded',String(open));
  }
  fileBtn.addEventListener('click',e=>{e.stopPropagation();setMenu(!menu.classList.contains('open'));});
  document.addEventListener('pointerdown',e=>{
    if(menu.classList.contains('open')&&!menu.contains(e.target)&&!fileBtn.contains(e.target))setMenu(false);
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')setMenu(false);});

  // ---- WAV encoding
  function encodeWav(chans,sr,frames){
    const nCh=chans.length,bytes=frames*nCh*2;
    const buf=new ArrayBuffer(44+bytes),dv=new DataView(buf);
    const str=(o,s)=>{for(let i=0;i<s.length;i++)dv.setUint8(o+i,s.charCodeAt(i));};
    str(0,'RIFF');dv.setUint32(4,36+bytes,true);str(8,'WAVE');str(12,'fmt ');
    dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,nCh,true);
    dv.setUint32(24,sr,true);dv.setUint32(28,sr*nCh*2,true);dv.setUint16(32,nCh*2,true);dv.setUint16(34,16,true);
    str(36,'data');dv.setUint32(40,bytes,true);
    let o=44;
    for(let i=0;i<frames;i++){
      for(let c=0;c<nCh;c++){
        let v=chans[c][i];
        v=v<-1?-1:v>1?1:v;
        dv.setInt16(o,v<0?Math.round(v*32768):Math.round(v*32767),true);o+=2;
      }
    }
    return new Blob([buf],{type:'audio/wav'});
  }
  function audioBufferToWavBlob(ab){
    const ch=[];for(let c=0;c<ab.numberOfChannels;c++)ch.push(ab.getChannelData(c));
    return encodeWav(ch,ab.sampleRate,ab.length);
  }

  // ---- EXPORT WAV (offline render of the whole arrangement through the mixer)
  async function exportWav(){
    if(busy)return;
    setMenu(false);
    const OfflineCtx=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    if(!OfflineCtx){toast('Browser ini tidak mendukung ekspor audio.');return;}
    if(playing)play.click();
    const endBeat=getArrangementEndBeat();
    if(!endBeat||!playlistClips.length){toast('Belum ada clip untuk diekspor.');return;}
    busyShow('Mengekspor WAV…');
    let saved=null,hiddenEls=[];
    try{
      await nextFrame();
      const sr=44100,tail=3;
      const songSec=Math.max(0.5,(endBeat-0.25)*(60/bpm));
      const off=new OfflineCtx(2,Math.ceil((songSec+tail)*sr),sr);

      const syncClips=playlistClips.filter(c=>c.type==='audio'&&c.sync&&c.audioBuffer);
      for(let i=0;i<syncClips.length;i++){
        busySet(0.05+0.2*(i/syncClips.length),`Menyiapkan time-stretch ${i+1}/${syncClips.length}`);
        await getSyncBufferAsync(off,syncClips[i]);
      }
      busySet(0.3,'Menjadwalkan clip dan note…');
      await nextFrame();

      // Clips that still only have an <audio> element (not decoded) cannot be rendered offline.
      const undecoded=playlistClips.filter(c=>c.type==='audio'&&!c.audioBuffer);
      undecoded.forEach(c=>{hiddenEls.push([c,c.audioEl]);c.audioEl=null;});

      // The scheduler is bound to the global audio context + mixer graph, so point them at the
      // offline context for the (synchronous) scheduling step, then put the live ones back.
      saved={ctx:audioCtx,graph:mixerGraph,playing,position,nodes:activeAudioNodes};
      audioCtx=off;mixerGraph=null;playing=true;position=0;activeAudioNodes=[];
      try{
        initMixerAudioGraph(off);
        schedulePlaylistAudio();
      }finally{
        audioCtx=saved.ctx;mixerGraph=saved.graph;playing=saved.playing;position=saved.position;activeAudioNodes=saved.nodes;
        hiddenEls.forEach(([c,el])=>{c.audioEl=el;});
        hiddenEls=[];
      }

      busySet(0.45,'Merender audio…');
      let p=0.45;
      creepT=setInterval(()=>{p=Math.min(0.9,p+0.02);busySet(p);},400);
      const rendered=await off.startRendering();
      clearInterval(creepT);
      busySet(0.93,'Menyusun file WAV…');
      await nextFrame();

      const L=rendered.getChannelData(0),R=rendered.getChannelData(1);
      const minEnd=Math.min(rendered.length,Math.ceil(songSec*sr));
      let end=rendered.length;
      while(end>minEnd&&Math.abs(L[end-1])<0.0005&&Math.abs(R[end-1])<0.0005)end--;
      end=Math.min(rendered.length,Math.max(minEnd,end+Math.round(sr*0.15)));
      let pk=0;for(let i=0;i<end;i++){const a=Math.max(Math.abs(L[i]),Math.abs(R[i]));if(a>pk)pk=a;}
      const blob=encodeWav([L,R],sr,end);
      download(blob,safeName(projectName)+'.wav');
      busySet(1,'Selesai');
      toast(pk<0.0005?'WAV diekspor, tetapi hasilnya hening — cek mute/solo & isi clip.':`WAV diekspor (${(end/sr).toFixed(1)} detik).`);
    }catch(err){
      console.error(err);
      toast('Ekspor WAV gagal: '+(err&&err.message?err.message:err));
    }finally{
      if(saved&&audioCtx!==saved.ctx){audioCtx=saved.ctx;mixerGraph=saved.graph;playing=saved.playing;position=saved.position;activeAudioNodes=saved.nodes;}
      hiddenEls.forEach(([c,el])=>{c.audioEl=el;});
      busyHide();
    }
  }

  // ---- SAVE PROJECT  (.waluh = "WALUH1" header + JSON + raw sample files)
  const MAGIC='WALUH1\0\0';
  function clone(o){return JSON.parse(JSON.stringify(o));}

  async function saveProject(){
    if(busy)return;
    setMenu(false);
    // Keep the current project name; avoid window.prompt in embedded WebViews.
    projectName=safeName(projectName);
    busyShow('Menyimpan project…');
    try{
      await nextFrame();
      const samples=[],sampleIds=new Map();
      const sampleId=buf=>{
        if(!buf)return null;
        if(sampleIds.has(buf))return sampleIds.get(buf);
        const src=sampleSourceFiles.get(buf);
        const blob=src||audioBufferToWavBlob(buf);   // fallback: re-encode what we hold in memory
        const id='s'+samples.length;
        samples.push({id,name:src?src.name:`sample_${samples.length}.wav`,mime:blob.type||'',lastModified:src?src.lastModified:0,size:blob.size,blob});
        sampleIds.set(buf,id);return id;
      };
      const grids=[...tracks.querySelectorAll('.track-grid')];
      const clips=playlistClips.map(c=>({
        type:c.type,label:c.label,
        trackIdx:Math.max(0,grids.indexOf(c.el.parentElement)),
        startBeat:c.startBeat||0,durationBeats:c.durationBeats||3,
        durationSec:c.durationSec,fullDurationSec:c.fullDurationSec,trimStartSec:c.trimStartSec||0,
        levelDb:c.levelDb||0,pan:c.pan||0,speed:c.speed||1,pitch:c.pitch||0,
        reversed:Boolean(c.reversed),sync:Boolean(c.sync),baseBpm:c.baseBpm,mixerInsert:c.mixerInsert||0,
        sample:c.type==='audio'?sampleId(c.audioBuffer):null,
        notes:clone(c.notes||[]),
        flKeysParams:clone(c.flKeysParams||{}),
        pluginName:c.pluginName||'',
        pluginNames:Array.isArray(c.pluginNames)?c.pluginNames.slice():[],
        plugins:(c.plugins||[]).map(pl=>{
          const o={};
          Object.keys(pl).forEach(k=>{if(k!=='harmorParams')o[k]=pl[k];});
          const out=clone(o);
          if(pl.harmorParams){
            const {audioBuffer,reversedBuffer,...rest}=pl.harmorParams;
            out.harmorParams=clone(rest);
            out.harmorSample=sampleId(audioBuffer);
          }
          return out;
        })
      }));
      busySet(0.4,`Mengemas ${samples.length} sample…`);
      let off=0;
      const sampleMeta=samples.map(s=>{const m={id:s.id,name:s.name,mime:s.mime,lastModified:s.lastModified,offset:off,size:s.size};off+=s.size;return m;});
      const data={
        app:'waluh-kuning',version:1,name:projectName,savedAt:new Date().toISOString(),
        bpm,playStartBeat,magnetEnabled,magnetStepBeats,metronomeEnabled,
        activeMixerChannel,
        mixer:clone(mixerState),
        tracks:[...tracks.querySelectorAll('.green-light')].map(b=>b.classList.contains('mute')?'mute':b.classList.contains('solo')?'solo':''),
        clips,samples:sampleMeta
      };
      const json=new TextEncoder().encode(JSON.stringify(data));
      const head=new Uint8Array(12);
      for(let i=0;i<8;i++)head[i]=MAGIC.charCodeAt(i);
      new DataView(head.buffer).setUint32(8,json.length,true);
      const blob=new Blob([head,json,...samples.map(s=>s.blob)],{type:'application/octet-stream'});
      busySet(0.9,'Mengunduh…');
      download(blob,projectName+'.waluh');
      toast(`Project disimpan (${(blob.size/1048576).toFixed(1)} MB).`);
    }catch(err){
      console.error(err);
      toast('Gagal menyimpan project: '+(err&&err.message?err.message:err));
    }finally{busyHide();}
  }

  // ---- OPEN PROJECT
  async function openProject(file){
    if(busy||!file)return;
    busyShow('Membuka project…');
    try{
      await nextFrame();
      if(typeof file.slice!=='function'||typeof file.arrayBuffer!=='function')throw new Error('Browser tidak mendukung pembacaan file. Buka melalui Chrome atau perbarui WebView.');
      if(file.size<12)throw new Error('File project terlalu kecil atau rusak.');
      const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
      let magicOk=head.length===12;
      for(let i=0;i<8&&magicOk;i++)if(head[i]!==MAGIC.charCodeAt(i))magicOk=false;
      if(!magicOk)throw new Error('Bukan file project Waluh Kuning (.waluh).');
      const jsonLen=new DataView(head.buffer).getUint32(8,true);
      if(!jsonLen||12+jsonLen>file.size)throw new Error('Data project tidak lengkap atau rusak.');
      const jsonText=typeof file.slice(12,12+jsonLen).text==='function'?await file.slice(12,12+jsonLen).text():new TextDecoder().decode(await file.slice(12,12+jsonLen).arrayBuffer());
      const data=JSON.parse(jsonText);
      if(!data||data.app!=='waluh-kuning')throw new Error('File project tidak dikenali.');
      const dataStart=12+jsonLen;
      const ctx=ensureAudioCtx();
      if(!ctx)throw new Error('Audio tidak tersedia di browser ini.');

      // 1) decode every embedded sample first, so nothing half-loaded ever touches the current project
      const sampleMap=new Map();
      const metas=data.samples||[];
      for(let i=0;i<metas.length;i++){
        const m=metas[i];
        busySet(0.05+0.55*(i/Math.max(1,metas.length)),`Memuat sample ${i+1}/${metas.length}: ${m.name}`);
        const f=new File([file.slice(dataStart+m.offset,dataStart+m.offset+m.size,m.mime||'')],m.name,{type:m.mime||'',lastModified:m.lastModified||0});
        let buf=null;
        try{buf=await decodeSampleCached(ctx,f);}catch(_){buf=null;}
        sampleMap.set(m.id,{buf,file:f,url:null});
      }
      busySet(0.65,'Membangun project…');
      await nextFrame();

      // 2) tear down the current project
      if(playing)play.click();
      stopAllClipAudio();
      if(prCloseBtn&&pianoRollOverlay&&pianoRollOverlay.classList.contains('open'))prCloseBtn.click();
      closeFlKeysWindow();closeHarmorWindow();
      activePatternClip=null;
      playlistClips.forEach(c=>{try{if(c.audioEl)c.audioEl.pause();}catch(_){}c.el.remove();});
      playlistClips.length=0;
      clearPlaylistSelection();hideClipActionBar();hideAddClip();

      // 3) global settings
      setBpm(data.bpm||120);
      if(typeof data.magnetEnabled==='boolean')magnetEnabled=data.magnetEnabled;
      if(Number.isFinite(data.magnetStepBeats))magnetStepBeats=data.magnetStepBeats;
      updateMagnetUI();
      metronomeEnabled=Boolean(data.metronomeEnabled);
      if(metronomeBtn){metronomeBtn.classList.toggle('active',metronomeEnabled);metronomeBtn.setAttribute('aria-pressed',String(metronomeEnabled));}
      const leds=[...tracks.querySelectorAll('.green-light')];
      leds.forEach((b,i)=>{b.classList.remove('mute','solo');const s=(data.tracks||[])[i];if(s)b.classList.add(s);});

      // 4) mixer
      (data.mixer||[]).forEach((src,i)=>{
        const ch=mixerState[i];if(!ch||!src)return;
        ch.volume=Number.isFinite(src.volume)?src.volume:78;
        ch.pan=Number.isFinite(src.pan)?src.pan:0;
        ch.muted=Boolean(src.muted);
        ch.input=src.input||'(none)';
        ch.slots.forEach((slot,k)=>{
          const s=(src.slots||[])[k]||{};
          slot.plugin=s.plugin||'';slot.mix=Number.isFinite(s.mix)?s.mix:100;slot.enabled=s.enabled!==false;
          if(s.reverbParams&&typeof s.reverbParams==='object')slot.reverbParams={...DEFAULT_REVERB_PARAMS,...s.reverbParams};
          else delete slot.reverbParams;
          if(s.peq2Params&&Array.isArray(s.peq2Params.bands)&&s.peq2Params.bands.length===7)slot.peq2Params={...makeDefaultPeq2Params(),...s.peq2Params,bands:s.peq2Params.bands.map((b,bi)=>({...PEQ2_DEFAULT_BANDS[bi],...b}))};
          else delete slot.peq2Params;
        });
      });
      if(Number.isInteger(data.activeMixerChannel)&&mixerState[data.activeMixerChannel])activeMixerChannel=data.activeMixerChannel;
      activeSlotIndex=null;
      renderMixerChannels();renderMixerSlots();
      if(mixerGraph&&audioCtx)for(let i=0;i<=10;i++){applyMixerChannelParams(i);rebuildChannelFX(i);}

      // 5) clips
      const grids=[...tracks.querySelectorAll('.track-grid')];
      const urlFor=id=>{
        const s=sampleMap.get(id);if(!s)return null;
        if(!s.url)s.url=URL.createObjectURL(s.file);
        return s.url;
      };
      let missing=0;
      (data.clips||[]).forEach(c=>{
        const gridEl=grids[Math.min(grids.length-1,Math.max(0,c.trackIdx|0))]||grids[0];
        const smp=c.sample?sampleMap.get(c.sample):null;
        if(c.type==='audio'&&(!smp||!smp.buf)){missing++;return;}
        const plugins=(c.plugins||[]).map(pl=>{
          const out={...pl};
          const hp=pl.harmorParams?{...DEFAULT_HARMOR_PARAMS,...pl.harmorParams}:{...DEFAULT_HARMOR_PARAMS};
          const hs=pl.harmorSample?sampleMap.get(pl.harmorSample):null;
          hp.audioBuffer=hs&&hs.buf?hs.buf:null;hp.reversedBuffer=null;
          out.harmorParams=hp;delete out.harmorSample;
          return out;
        });
        createClipElement({
          type:c.type,label:c.label,gridEl,
          startBeat:c.startBeat,durationBeats:c.durationBeats,
          durationSec:c.durationSec,fullDurationSec:c.fullDurationSec,trimStartSec:c.trimStartSec,
          audioBuffer:smp?smp.buf:null,objectUrl:smp?urlFor(c.sample):null,
          levelDb:c.levelDb,pan:c.pan,speed:c.speed,pitch:c.pitch,reversed:c.reversed,sync:c.sync,baseBpm:c.baseBpm,
          mixerInsert:c.mixerInsert,notes:c.notes,
          flKeysParams:c.flKeysParams&&Object.keys(c.flKeysParams).length?c.flKeysParams:undefined,
          pluginName:c.pluginName,pluginNames:c.pluginNames,plugins
        });
      });

      setPlayheadBeat(Number.isFinite(data.playStartBeat)?data.playStartBeat:0,true);
      syncPlaylistBars();
      historyStack.length=0;historyStack.push(capturePlaylistState());historyIndex=0;updateUndoRedoUI();
      renderRightDrawerList();updateAudioClipBar();
      prewarmSyncClips();
      projectName=safeName(data.name||file.name.replace(/\.[^.]+$/,''));
      busySet(1,'Selesai');
      toast(missing?`Project dibuka — ${missing} clip audio tidak dapat dimuat.`:`Project "${projectName}" dibuka.`);
    }catch(err){
      console.error(err);
      toast('Gagal membuka project: '+(err&&err.message?err.message:err));
    }finally{busyHide();}
  }

  fmSave.addEventListener('click',saveProject);
  fmExport.addEventListener('click',exportWav);
  fmOpen.addEventListener('click',()=>{setMenu(false);projInput.value='';projInput.click();});
  projInput.addEventListener('change',()=>{const f=projInput.files&&projInput.files[0];projInput.value='';if(f)openProject(f);});
  window.__waluh={exportWav,saveProject,openProject};   // handy for debugging / automation
})();

// ================= FRUITY REEVERB 2 UI & VISUALIZER =================
(function(){
  const win=document.getElementById('reverbWindow');
  const titlebar=document.getElementById('reverbTitlebar');
  const titleEl=document.getElementById('reverbTitle');
  const readoutEl=document.getElementById('reverbReadout');
  const closeBtn=document.getElementById('reverbCloseBtn');
  const vizCanvas=document.getElementById('reverbVizCanvas');
  const modeToggle=document.getElementById('reverbModeToggle');
  const tempoBtn=document.getElementById('reverbTempoBtn');
  if(!win)return;

  let curCh=0, curSlotIdx=0, vizRaf=0;

  const KNOB_META={
    hCut: {min:200,max:20000,log:true,fmt:v=>v>=19500?'Off':(v>=1000?(v/1000).toFixed(1)+' kHz':Math.round(v)+' Hz'),label:'H.CUT'},
    lCut: {min:20,max:3000,log:true,fmt:v=>v<=22?'Off':Math.round(v)+' Hz',label:'L.CUT'},
    delay:{min:0,max:500,log:false,fmt:v=>Math.round(v)+' ms',label:'DELAY'},
    size: {min:1,max:100,log:false,fmt:v=>Math.round(v)+'%',label:'SIZE',viz:true},
    mod:  {min:0,max:100,log:false,fmt:v=>Math.round(v)+'%',label:'MOD',viz:true},
    diff: {min:0,max:100,log:false,fmt:v=>Math.round(v)+'%',label:'DIFF',viz:true},
    speed:{min:0,max:100,log:false,fmt:v=>(0.2+(v/100)*4.8).toFixed(1)+' Hz',label:'SPEED'},
    bass: {min:20,max:200,log:false,fmt:v=>Math.round(v)+'%',label:'BASS'},
    dec:  {min:0.1,max:20,log:true,fmt:v=>v.toFixed(1)+' s',label:'DEC',viz:true},
    cross:{min:100,max:2000,log:true,fmt:v=>Math.round(v)+' Hz',label:'CROSS'},
    damp: {min:200,max:20000,log:true,fmt:v=>v>=19500?'Off':(v>=1000?(v/1000).toFixed(1)+' kHz':Math.round(v)+' Hz'),label:'DAMP'},
    sep:  {min:-100,max:100,log:false,fmt:v=>(v>0?'+':'')+Math.round(v)+'%',label:'SEP',viz:true}
  };
  const FADER_META={
    dry:{min:0,max:125,fmt:v=>Math.round(v)+'%',label:'DRY'},
    er: {min:0,max:125,fmt:v=>Math.round(v)+'%',label:'ER',viz:true},
    wet:{min:0,max:125,fmt:v=>Math.round(v)+'%',label:'WET',viz:true}
  };

  function getActiveSlot(){
    const ch=mixerState[curCh];
    return ch&&ch.slots?ch.slots[curSlotIdx]:null;
  }

  function paramToNorm(k,val){
    const m=KNOB_META[k];
    if(!m)return 0.5;
    if(m.log){
      const lo=Math.log(m.min), hi=Math.log(m.max);
      return Math.max(0,Math.min(1,(Math.log(Math.max(m.min,val))-lo)/(hi-lo)));
    }
    return Math.max(0,Math.min(1,(val-m.min)/(m.max-m.min)));
  }

  function normToParam(k,t){
    const m=KNOB_META[k];
    const c=Math.max(0,Math.min(1,t));
    if(m.log){
      const lo=Math.log(m.min), hi=Math.log(m.max);
      return Math.exp(lo+c*(hi-lo));
    }
    return m.min+c*(m.max-m.min);
  }

  function applyLiveReverbNodes(slot){
    if(!slot||!slot._revNodes||!audioCtx)return;
    const rp=ensureReverbParams(slot);
    const n=slot._revNodes;
    const now=audioCtx.currentTime;
    if(n.dryGain)n.dryGain.gain.setTargetAtTime(Math.max(0,Math.min(1.25,(rp.dry??100)/100)),now,0.015);
    if(n.erGain)n.erGain.gain.setTargetAtTime(Math.max(0,Math.min(1.25,(rp.er??45)/100))*0.45,now,0.015);
    if(n.erDelay)n.erDelay.delayTime.setTargetAtTime(0.008+(rp.size/100)*0.025,now,0.02);
    const modeScale=rp.mode==='side'?0.85:1.0;
    const sepFactor=1+((rp.sep||0)/100)*0.35;
    if(n.wetGain)n.wetGain.gain.setTargetAtTime(Math.max(0,Math.min(1.5,((rp.wet??65)/100)*modeScale*sepFactor*0.32)),now,0.015);
    if(n.hp)n.hp.frequency.setTargetAtTime(Math.max(20,Math.min(3000,rp.lCut??80)),now,0.015);
    if(n.lp)n.lp.frequency.setTargetAtTime(Math.max(200,Math.min(20000,rp.hCut??14000)),now,0.015);
    if(n.dampFilter)n.dampFilter.frequency.setTargetAtTime(Math.max(200,Math.min(20000,rp.damp??6500)),now,0.015);
    if(n.bassFilter){
      n.bassFilter.frequency.setTargetAtTime(Math.max(100,Math.min(2000,rp.cross??450)),now,0.02);
      n.bassFilter.gain.setTargetAtTime(((rp.bass??100)-100)*0.06,now,0.02);
    }
    if(n.preDelay){
      const delaySec=rp.tempoSync?Math.min(0.9,(60/Math.max(30,bpm))*0.25*(0.25+(rp.delay||0)/500)):Math.max(0,Math.min(0.5,(rp.delay||0)/1000));
      n.preDelay.delayTime.setTargetAtTime(delaySec,now,0.015);
    }
    if(n.combs){
      const sizeScale=0.55+(Math.max(1,Math.min(100,rp.size||55))/100)*0.85;
      const dec=Math.max(0.15,Math.min(20,rp.dec||1.8));
      const diffScale=0.85+(Math.max(0,Math.min(100,rp.diff??75))/100)*0.15;
      for(let i=0;i<n.combs.length;i++){
        const c=n.combs[i];
        const dt=c.base*sizeScale;
        c.dNode.delayTime.setTargetAtTime(dt,now,0.025);
        c.fbGain.gain.setTargetAtTime(Math.min(0.94,Math.pow(0.001,dt/dec)*diffScale),now,0.02);
      }
    }
  }

  function applyImpulseUpdate(slot){
    applyLiveReverbNodes(slot);
  }

  function drawReverbVisualizer(){
    vizRaf=0;
    if(!vizCanvas||!win.classList.contains('open'))return;
    const slot=getActiveSlot();
    const rp=slot?ensureReverbParams(slot):DEFAULT_REVERB_PARAMS;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    const w=Math.max(80,vizCanvas.clientWidth||132);
    const h=Math.max(80,vizCanvas.clientHeight||148);
    if(vizCanvas.width!==Math.round(w*dpr)||vizCanvas.height!==Math.round(h*dpr)){
      vizCanvas.width=Math.round(w*dpr);
      vizCanvas.height=Math.round(h*dpr);
    }
    const ctx=vizCanvas.getContext('2d');
    if(!ctx)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);

    const sides=Math.max(3,Math.min(24,Math.round(3+(rp.diff/100)*21)));
    const sizeNorm=0.35+(rp.size/100)*0.65;
    const rxTop=w*0.37*sizeNorm;
    const ryTop=rxTop*0.42;
    const rxBot=rxTop*0.80;
    const ryBot=ryTop*0.82;
    const decNorm=Math.min(1,Math.max(0.2,Math.log(Math.max(0.15,rp.dec)+1)/Math.log(21)));
    const heightSpan=h*(0.28+decNorm*0.26);
    const cx=w*0.5;
    const cyTop=h*0.46-heightSpan*0.46;
    const cyBot=cyTop+heightSpan;
    const sepShift=(rp.sep||0)/100*0.18;
    const modRot=(rp.mod||0)/100*0.15;

    const topPts=[], botPts=[];
    for(let i=0;i<sides;i++){
      const ang=(i/sides)*Math.PI*2-Math.PI/2+modRot;
      const cosA=Math.cos(ang), sinA=Math.sin(ang);
      topPts.push({x:cx+cosA*rxTop*(1+sepShift), y:cyTop+sinA*ryTop});
      botPts.push({x:cx+cosA*rxBot, y:cyBot+sinA*ryBot});
    }

    ctx.lineCap='round';
    ctx.lineJoin='round';

    ctx.strokeStyle=`rgba(255,255,255,${0.18+((rp.wet??65)/125)*0.22})`;
    ctx.lineWidth=3.0;
    ctx.beginPath();
    for(let i=0;i<sides;i++){
      const p1=topPts[i], p2=topPts[(i+1)%sides];
      ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);
      ctx.moveTo(botPts[i].x,botPts[i].y);ctx.lineTo(botPts[(i+1)%sides].x,botPts[(i+1)%sides].y);
      ctx.moveTo(p1.x,p1.y);ctx.lineTo(botPts[i].x,botPts[i].y);
    }
    ctx.stroke();

    ctx.strokeStyle=`rgba(255,255,255,${0.65+((rp.wet??65)/125)*0.35})`;
    ctx.lineWidth=1.25;
    ctx.beginPath();
    for(let i=0;i<sides;i++){
      const p1=topPts[i], p2=topPts[(i+1)%sides];
      ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);
      ctx.moveTo(botPts[i].x,botPts[i].y);ctx.lineTo(botPts[(i+1)%sides].x,botPts[(i+1)%sides].y);
      ctx.moveTo(p1.x,p1.y);ctx.lineTo(botPts[i].x,botPts[i].y);
    }
    ctx.stroke();

    if((rp.er||0)>10){
      const erScale=0.45+(rp.er/125)*0.35;
      ctx.strokeStyle=`rgba(255,240,235,${Math.min(0.45,(rp.er/125)*0.45)})`;
      ctx.lineWidth=1;
      ctx.beginPath();
      for(let i=0;i<sides;i++){
        const p1={x:cx+(topPts[i].x-cx)*erScale, y:cyTop+(topPts[i].y-cyTop)*erScale};
        const p2={x:cx+(topPts[(i+1)%sides].x-cx)*erScale, y:cyTop+(topPts[(i+1)%sides].y-cyTop)*erScale};
        ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);
      }
      ctx.stroke();
    }
  }

  function scheduleVizDraw(){
    if(!vizRaf)vizRaf=requestAnimationFrame(drawReverbVisualizer);
  }

  function syncReverbUI(){
    const slot=getActiveSlot();
    if(!slot)return;
    const rp=ensureReverbParams(slot);
    const ch=mixerState[curCh];
    titleEl.textContent=`Fruity Reeverb 2 (${ch?ch.name:'Master'} - Slot ${curSlotIdx+1})`;

    if(modeToggle){
      const isSide=rp.mode==='side';
      modeToggle.classList.toggle('is-side',isSide);
      modeToggle.setAttribute('aria-checked',String(isSide));
      modeToggle.querySelectorAll('[data-mode]').forEach(sp=>{
        sp.classList.toggle('active',sp.dataset.mode===rp.mode);
      });
    }
    if(tempoBtn){
      tempoBtn.classList.toggle('active',Boolean(rp.tempoSync));
      tempoBtn.setAttribute('aria-pressed',String(Boolean(rp.tempoSync)));
    }
    win.querySelectorAll('.reverb-knob[data-rparam]').forEach(el=>{
      const k=el.dataset.rparam;
      const t=paramToNorm(k,rp[k]);
      el.style.setProperty('--angle',(-135+t*270)+'deg');
    });
    win.querySelectorAll('.reverb-fader-track[data-rfader]').forEach(el=>{
      const k=el.dataset.rfader;
      const m=FADER_META[k];
      const pct=Math.max(0,Math.min(100,((rp[k]-m.min)/(m.max-m.min))*100));
      const thumb=el.querySelector('.reverb-fader-thumb');
      if(thumb)thumb.style.setProperty('--fpct',pct+'%');
    });
    scheduleVizDraw();
  }

  window.openReverbWindow=function(chId,slotIdx){
    curCh=chId;curSlotIdx=slotIdx;
    const slot=getActiveSlot();
    if(!slot)return;
    ensureReverbParams(slot);
    readoutEl.textContent='';
    win.classList.add('open');
    win.setAttribute('aria-hidden','false');
    syncReverbUI();
  };

  function closeReverbWindow(){
    win.classList.remove('open');
    win.setAttribute('aria-hidden','true');
    if(vizRaf){cancelAnimationFrame(vizRaf);vizRaf=0;}
  }
  if(closeBtn)closeBtn.addEventListener('click',closeReverbWindow);

  if(modeToggle){
    modeToggle.addEventListener('click',()=>{
      const slot=getActiveSlot();if(!slot)return;
      const rp=ensureReverbParams(slot);
      rp.mode=rp.mode==='side'?'mid':'side';
      readoutEl.textContent=`MODE: ${rp.mode.toUpperCase()}`;
      const isSide=rp.mode==='side';
      modeToggle.classList.toggle('is-side',isSide);
      modeToggle.setAttribute('aria-checked',String(isSide));
      modeToggle.querySelectorAll('[data-mode]').forEach(sp=>{
        sp.classList.toggle('active',sp.dataset.mode===rp.mode);
      });
      applyLiveReverbNodes(slot);
    });
  }
  if(tempoBtn){
    tempoBtn.addEventListener('click',()=>{
      const slot=getActiveSlot();if(!slot)return;
      const rp=ensureReverbParams(slot);
      rp.tempoSync=!rp.tempoSync;
      readoutEl.textContent=`TEMPO SYNC: ${rp.tempoSync?'ON':'OFF'}`;
      tempoBtn.classList.toggle('active',Boolean(rp.tempoSync));
      tempoBtn.setAttribute('aria-pressed',String(Boolean(rp.tempoSync)));
      applyLiveReverbNodes(slot);
    });
  }

  const IMPULSE_KEYS=new Set(['size','diff','dec','bass','cross']);
  win.querySelectorAll('.reverb-knob[data-rparam]').forEach(el=>{
    const k=el.dataset.rparam;
    const meta=KNOB_META[k];
    el.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      try{el.setPointerCapture(e.pointerId);}catch(_){}
      const slot=getActiveSlot();if(!slot)return;
      const rp=ensureReverbParams(slot);
      const startY=e.clientY;
      const startNorm=paramToNorm(k,rp[k]);
      readoutEl.textContent=`${meta.label}: ${meta.fmt(rp[k])}`;
      const onMove=ev=>{
        const nextNorm=Math.max(0,Math.min(1,startNorm+(startY-ev.clientY)/140));
        rp[k]=normToParam(k,nextNorm);
        el.style.setProperty('--angle',(-135+nextNorm*270)+'deg');
        readoutEl.textContent=`${meta.label}: ${meta.fmt(rp[k])}`;
        applyLiveReverbNodes(slot);
        if(meta.viz)scheduleVizDraw();
      };
      const onUp=()=>{
        el.removeEventListener('pointermove',onMove);
        el.removeEventListener('pointerup',onUp);
        el.removeEventListener('pointercancel',onUp);
        if(IMPULSE_KEYS.has(k))applyImpulseUpdate(slot);
      };
      el.addEventListener('pointermove',onMove);
      el.addEventListener('pointerup',onUp);
      el.addEventListener('pointercancel',onUp);
    });
    el.addEventListener('dblclick',e=>{
      e.stopPropagation();
      const slot=getActiveSlot();if(!slot)return;
      const rp=ensureReverbParams(slot);
      rp[k]=DEFAULT_REVERB_PARAMS[k];
      const t=paramToNorm(k,rp[k]);
      el.style.setProperty('--angle',(-135+t*270)+'deg');
      readoutEl.textContent=`${meta.label}: ${meta.fmt(rp[k])}`;
      if(meta.viz)scheduleVizDraw();
      if(IMPULSE_KEYS.has(k))applyImpulseUpdate(slot);
      else applyLiveReverbNodes(slot);
    });
  });

  win.querySelectorAll('.reverb-fader-track[data-rfader]').forEach(el=>{
    const k=el.dataset.rfader;
    const meta=FADER_META[k];
    const thumb=el.querySelector('.reverb-fader-thumb');
    const updateFromY=clientY=>{
      const slot=getActiveSlot();if(!slot)return;
      const rp=ensureReverbParams(slot);
      const r=el.getBoundingClientRect();
      const t=Math.max(0,Math.min(1,(r.bottom-clientY)/r.height));
      rp[k]=Math.round(meta.min+t*(meta.max-meta.min));
      if(thumb)thumb.style.setProperty('--fpct',(t*100)+'%');
      readoutEl.textContent=`${meta.label}: ${meta.fmt(rp[k])}`;
      applyLiveReverbNodes(slot);
      if(meta.viz)scheduleVizDraw();
    };
    el.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      try{el.setPointerCapture(e.pointerId);}catch(_){}
      updateFromY(e.clientY);
      const onMove=ev=>updateFromY(ev.clientY);
      const onUp=()=>{
        el.removeEventListener('pointermove',onMove);
        el.removeEventListener('pointerup',onUp);
        el.removeEventListener('pointercancel',onUp);
      };
      el.addEventListener('pointermove',onMove);
      el.addEventListener('pointerup',onUp);
      el.addEventListener('pointercancel',onUp);
    });
    el.addEventListener('dblclick',e=>{
      e.stopPropagation();
      const slot=getActiveSlot();if(!slot)return;
      const rp=ensureReverbParams(slot);
      rp[k]=DEFAULT_REVERB_PARAMS[k];
      const pct=Math.max(0,Math.min(100,((rp[k]-meta.min)/(meta.max-meta.min))*100));
      if(thumb)thumb.style.setProperty('--fpct',pct+'%');
      readoutEl.textContent=`${meta.label}: ${meta.fmt(rp[k])}`;
      applyLiveReverbNodes(slot);
      if(meta.viz)scheduleVizDraw();
    });
  });

  if(titlebar){
    titlebar.addEventListener('pointerdown',e=>{
      if(e.target.closest('button'))return;
      try{titlebar.setPointerCapture(e.pointerId);}catch(_){}
      const rect=win.getBoundingClientRect();
      win.style.left=rect.left+'px';
      win.style.top=rect.top+'px';
      win.style.transform='none';
      const sx=e.clientX, sy=e.clientY, ox=rect.left, oy=rect.top;
      const onMove=ev=>{
        win.style.left=Math.max(4,Math.min(window.innerWidth-rect.width-4,ox+(ev.clientX-sx)))+'px';
        win.style.top=Math.max(4,Math.min(window.innerHeight-rect.height-4,oy+(ev.clientY-sy)))+'px';
      };
      const onUp=()=>{
        titlebar.removeEventListener('pointermove',onMove);
        titlebar.removeEventListener('pointerup',onUp);
        titlebar.removeEventListener('pointercancel',onUp);
      };
      titlebar.addEventListener('pointermove',onMove);
      titlebar.addEventListener('pointerup',onUp);
      titlebar.addEventListener('pointercancel',onUp);
    });
  }
})();

// ================= FRUITY PARAMETRIC EQ 2 UI & HEATMAP =================
(function(){
  const win=document.getElementById('peq2Window');
  const titlebar=document.getElementById('peq2Titlebar');
  const titleEl=document.getElementById('peq2Title');
  const readoutEl=document.getElementById('peq2Readout');
  const closeBtn=document.getElementById('peq2CloseBtn');
  const canvasWrap=document.getElementById('peq2CanvasWrap');
  const canvas=document.getElementById('peq2Canvas');
  const bandMenu=document.getElementById('peq2BandMenu');
  const slidersArea=document.getElementById('peq2SlidersArea');
  const knobsArea=document.getElementById('peq2KnobsArea');
  const hqBtn=document.getElementById('peq2HqBtn');
  const monBtn=document.getElementById('peq2MonBtn');
  const cmpStoreBtn=document.getElementById('peq2CompareStoreBtn');
  const cmpBtn=document.getElementById('peq2CompareBtn');
  if(!win||!canvas)return;

  let curCh=0, curSlotIdx=0, drawRaf=0, monRaf=0;
  let activeBandIdx=0, dragBandIdx=-1, freqData=null;
  let compareSnapshot=null, compareActive=false, primarySnapshot=null;

  const FILTER_TYPES=[
    {id:'peaking',  label:'Peaking',   sym:'◇'},
    {id:'lowshelf', label:'Low Shelf', sym:'└'},
    {id:'highshelf',label:'High Shelf',sym:'┘'},
    {id:'lowpass',  label:'Low Pass',  sym:'┐'},
    {id:'highpass', label:'High Pass', sym:'┌'},
    {id:'bandpass', label:'Band Pass', sym:'∩'},
    {id:'notch',    label:'Notch',     sym:'∪'},
    {id:'off',      label:'OFF',       sym:'×'}
  ];
  const ORDER_TYPES=new Set(['lowpass','highpass','bandpass','notch']);
  const LOG_MIN=Math.log(20), LOG_MAX=Math.log(20000);

  function getActiveSlot(){
    const ch=mixerState[curCh];
    return ch&&ch.slots?ch.slots[curSlotIdx]:null;
  }
  function freqToX(freq,w){
    const t=(Math.log(Math.max(20,Math.min(20000,freq)))-LOG_MIN)/(LOG_MAX-LOG_MIN);
    return t*w;
  }
  function xToFreq(x,w){
    const t=Math.max(0,Math.min(1,x/Math.max(1,w)));
    return Math.exp(LOG_MIN+t*(LOG_MAX-LOG_MIN));
  }
  function gainToY(db,h){
    const t=1-(Math.max(-18,Math.min(18,db))+18)/36;
    return t*h;
  }
  function yToGain(y,h){
    const t=Math.max(0,Math.min(1,y/Math.max(1,h)));
    return (1-t)*36-18;
  }
  function fmtFreq(f){return f>=1000?(f/1000).toFixed(2)+' kHz':Math.round(f)+' Hz';}
  function fmtBand(idx,b){return `Band ${idx+1}: ${fmtFreq(b.freq)} | ${b.gain>=0?'+':''}${b.gain.toFixed(1)} dB | Q ${b.q.toFixed(2)}`;}

  function applyLivePeq2Nodes(slot,bandIdx=-1){
    if(!slot||!slot._peq2Nodes||!audioCtx)return;
    const ep=ensurePeq2Params(slot);
    const n=slot._peq2Nodes;
    const now=audioCtx.currentTime;
    if(n.globalGainNode){
      n.globalGainNode.gain.setTargetAtTime(Math.pow(10,Math.max(-18,Math.min(18,ep.globalGain||0))/20),now,0.015);
    }
    const updateOne=i=>{
      const b=ep.bands[i];
      const stages=n.bandNodes[i];
      if(!b||!stages)return;
      const fVal=Math.max(20,Math.min(20000,b.freq||1000));
      const qVal=Math.max(0.15,Math.min(12,b.q||1.0));
      const gVal=Math.max(-18,Math.min(18,b.gain||0));
      for(let s=0;s<stages.length;s++){
        stages[s].frequency.setTargetAtTime(fVal,now,0.015);
        stages[s].Q.setTargetAtTime(qVal,now,0.015);
        stages[s].gain.setTargetAtTime(gVal,now,0.015);
      }
    };
    if(bandIdx>=0)updateOne(bandIdx);
    else for(let i=0;i<7;i++)updateOne(i);
  }

  // Exact biquad magnitude response at frequency f (Audio EQ Cookbook)
  function biquadMagDb(b,f,fs){
    if(!b||b.type==='off')return 0;
    const w0=2*Math.PI*Math.max(20,Math.min(fs*0.49,b.freq))/fs;
    const w=2*Math.PI*Math.max(10,Math.min(fs*0.49,f))/fs;
    const cosW0=Math.cos(w0), sinW0=Math.sin(w0);
    const Q=Math.max(0.15,b.q||1);
    const A=Math.pow(10,(b.gain||0)/40);
    const alpha=sinW0/(2*Q);
    let b0=1,b1=0,b2=0,a0=1,a1=0,a2=0;
    if(b.type==='peaking'){
      b0=1+alpha*A; b1=-2*cosW0; b2=1-alpha*A;
      a0=1+alpha/A; a1=-2*cosW0; a2=1-alpha/A;
    }else if(b.type==='lowshelf'){
      const sq=2*Math.sqrt(A)*alpha;
      b0=A*((A+1)-(A-1)*cosW0+sq); b1=2*A*((A-1)-(A+1)*cosW0); b2=A*((A+1)-(A-1)*cosW0-sq);
      a0=(A+1)+(A-1)*cosW0+sq; a1=-2*((A-1)+(A+1)*cosW0); a2=(A+1)+(A-1)*cosW0-sq;
    }else if(b.type==='highshelf'){
      const sq=2*Math.sqrt(A)*alpha;
      b0=A*((A+1)+(A-1)*cosW0+sq); b1=-2*A*((A-1)+(A+1)*cosW0); b2=A*((A+1)+(A-1)*cosW0-sq);
      a0=(A+1)-(A-1)*cosW0+sq; a1=2*((A-1)-(A+1)*cosW0); a2=(A+1)-(A-1)*cosW0-sq;
    }else if(b.type==='lowpass'){
      b0=(1-cosW0)/2; b1=1-cosW0; b2=(1-cosW0)/2;
      a0=1+alpha; a1=-2*cosW0; a2=1-alpha;
    }else if(b.type==='highpass'){
      b0=(1+cosW0)/2; b1=-(1+cosW0); b2=(1+cosW0)/2;
      a0=1+alpha; a1=-2*cosW0; a2=1-alpha;
    }else if(b.type==='bandpass'){
      b0=alpha; b1=0; b2=-alpha;
      a0=1+alpha; a1=-2*cosW0; a2=1-alpha;
    }else if(b.type==='notch'){
      b0=1; b1=-2*cosW0; b2=1;
      a0=1+alpha; a1=-2*cosW0; a2=1-alpha;
    }
    const cos1=Math.cos(w), sin1=Math.sin(w);
    const cos2=Math.cos(2*w), sin2=Math.sin(2*w);
    const numRe=b0+b1*cos1+b2*cos2, numIm=-b1*sin1-b2*sin2;
    const denRe=a0+a1*cos1+a2*cos2, denIm=-a1*sin1-a2*sin2;
    const magSq=(numRe*numRe+numIm*numIm)/Math.max(1e-18,denRe*denRe+denIm*denIm);
    let db=10*Math.log10(Math.max(1e-9,magSq));
    if(ORDER_TYPES.has(b.type)){
      const stages=b.slope===48?4:b.slope===24?2:1;
      db*=stages;
    }
    return db;
  }

  function drawPeq2(){
    drawRaf=0;
    if(!win.classList.contains('open'))return;
    const slot=getActiveSlot();
    const ep=slot?ensurePeq2Params(slot):makeDefaultPeq2Params();
    const dpr=Math.min(2,window.devicePixelRatio||1);
    const w=Math.max(180,canvas.clientWidth||320);
    const h=Math.max(110,canvas.clientHeight||140);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);
      canvas.height=Math.round(h*dpr);
    }
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#101a20';
    ctx.fillRect(0,0,w,h);

    // 1. Spectrum Heatmap (only when monitor is on and audio is running)
    const an=ep.monitor&&slot&&slot._peq2Nodes&&slot._peq2Nodes.analyser;
    if(an&&playing&&audioCtx&&audioCtx.state==='running'){
      const bins=an.frequencyBinCount;
      if(!freqData||freqData.length!==bins)freqData=new Uint8Array(bins);
      an.getByteFrequencyData(freqData);
      const nyq=audioCtx.sampleRate/2;
      const stepPx=3;
      for(let x=0;x<w;x+=stepPx){
        const f=xToFreq(x,w);
        const bin=Math.min(bins-1,Math.max(0,Math.round((f/nyq)*bins)));
        const val=freqData[bin]/255;
        if(val>0.04){
          const alpha=Math.min(0.65,val*val*0.85);
          ctx.fillStyle=`rgba(255,${Math.round(130+val*115)},${Math.round(70+val*140)},${alpha})`;
          ctx.fillRect(x,0,stepPx-0.5,h);
        }
      }
    }

    // 2. Grid lines (Freq + dB)
    ctx.lineWidth=1;
    const freqs=[20,50,100,200,500,1000,2000,5000,10000];
    ctx.font='8px Arial';
    ctx.textBaseline='bottom';
    freqs.forEach(f=>{
      const x=Math.round(freqToX(f,w))+0.5;
      ctx.strokeStyle='rgba(255,255,255,0.06)';
      ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();
      ctx.fillStyle='rgba(170,190,200,0.5)';
      ctx.fillText(f>=1000?(f/1000)+'k':String(f),x+2,h-2);
    });
    const dbs=[12,6,0,-6,-12];
    dbs.forEach(db=>{
      const y=Math.round(gainToY(db,h))+0.5;
      ctx.strokeStyle=db===0?'rgba(255,255,255,0.18)':'rgba(255,255,255,0.06)';
      ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();
      if(db!==0){
        ctx.fillStyle='rgba(170,190,200,0.42)';
        ctx.fillText((db>0?'+':'')+db,w-20,y-1);
      }
    });

    // 3. Combined Frequency Response Curve
    const fs=ep.hq?88200:(audioCtx?audioCtx.sampleRate:44100);
    const pts=96;
    ctx.strokeStyle='#eef4f7';
    ctx.lineWidth=1.8;
    ctx.beginPath();
    for(let i=0;i<=pts;i++){
      const x=(i/pts)*w;
      const f=xToFreq(x,w);
      let totalDb=ep.globalGain||0;
      for(let b=0;b<7;b++)totalDb+=biquadMagDb(ep.bands[b],f,fs);
      const y=gainToY(totalDb,h);
      if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.stroke();

    // 4. Band Nodes (1-7)
    for(let i=0;i<7;i++){
      const b=ep.bands[i];
      const x=freqToX(b.freq,w);
      const y=gainToY(ORDER_TYPES.has(b.type)?0:b.gain,h);
      const col=PEQ2_COLORS[i];
      const isOff=b.type==='off';
      const isSel=i===activeBandIdx;
      ctx.save();
      ctx.globalAlpha=isOff?0.35:1;
      ctx.beginPath();
      ctx.arc(x,y,isSel?9.5:8,0,Math.PI*2);
      ctx.fillStyle='rgba(16,26,32,0.86)';
      ctx.fill();
      ctx.lineWidth=isSel?2.2:1.5;
      ctx.strokeStyle=col;
      ctx.stroke();
      ctx.fillStyle=col;
      ctx.font='bold 9px Arial';
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      ctx.fillText(String(i+1),x,y+0.5);
      ctx.restore();
    }
  }

  function scheduleDraw(){
    if(!drawRaf)drawRaf=requestAnimationFrame(drawPeq2);
  }

  function startMonitorLoop(){
    cancelAnimationFrame(monRaf);
    let lastTs=0;
    const step=ts=>{
      if(!win.classList.contains('open'))return;
      const slot=getActiveSlot();
      const ep=slot&&slot.peq2Params;
      if(ep&&ep.monitor&&playing&&audioCtx&&audioCtx.state==='running'&&ts-lastTs>33){
        lastTs=ts;
        drawPeq2();
      }
      monRaf=requestAnimationFrame(step);
    };
    monRaf=requestAnimationFrame(step);
  }

  function closeBandMenu(){
    if(!bandMenu)return;
    bandMenu.classList.remove('open');
    bandMenu.setAttribute('aria-hidden','true');
  }

  function openBandMenu(bandIdx,clientX,clientY){
    if(!bandMenu)return;
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    const b=ep.bands[bandIdx];
    activeBandIdx=bandIdx;
    bandMenu.innerHTML=`<div class="peq2-band-menu-hdr" style="color:${PEQ2_COLORS[bandIdx]}">Band ${bandIdx+1} — Filter Type</div>`;
    FILTER_TYPES.forEach(ft=>{
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='peq2-band-opt'+(b.type===ft.id?' active':'');
      btn.innerHTML=`<span>${ft.label}</span><span>${ft.sym}</span>`;
      btn.addEventListener('click',e=>{
        e.stopPropagation();
        b.type=ft.id;
        closeBandMenu();
        rebuildChannelFX(curCh);
        syncRightPanel();
        scheduleDraw();
      });
      bandMenu.appendChild(btn);
    });
    if(ORDER_TYPES.has(b.type)){
      const srow=document.createElement('div');
      srow.className='peq2-slope-row';
      [12,24,48].forEach(sl=>{
        const sb=document.createElement('button');
        sb.type='button';
        sb.className='peq2-slope-btn'+(b.slope===sl?' active':'');
        sb.textContent=sl+' dB';
        sb.addEventListener('click',e=>{
          e.stopPropagation();
          b.slope=sl;
          closeBandMenu();
          rebuildChannelFX(curCh);
          scheduleDraw();
        });
        srow.appendChild(sb);
      });
      bandMenu.appendChild(srow);
    }
    const wr=canvasWrap.getBoundingClientRect();
    const lx=Math.max(4,Math.min(wr.width-132,clientX-wr.left));
    const ly=Math.max(4,Math.min(wr.height-160,clientY-wr.top));
    bandMenu.style.left=lx+'px';
    bandMenu.style.top=ly+'px';
    bandMenu.classList.add('open');
    bandMenu.setAttribute('aria-hidden','false');
  }

  function buildRightPanel(){
    if(!slidersArea||!knobsArea)return;
    slidersArea.innerHTML='';
    knobsArea.innerHTML='';
    for(let col=0;col<8;col++){
      const isGlobal=col===0;
      const bIdx=col-1;
      const color=isGlobal?'#cfd7dc':PEQ2_COLORS[bIdx];

      const strip=document.createElement('div');
      strip.className='peq2-strip';
      const typeBtn=document.createElement('button');
      typeBtn.type='button';
      typeBtn.className='peq2-type-btn'+(isGlobal?' is-global':'');
      if(isGlobal){
        typeBtn.textContent='G';
        typeBtn.title='Global Output Gain';
      }else{
        typeBtn.style.background=color;
        typeBtn.dataset.bidx=bIdx;
        typeBtn.title=`Band ${bIdx+1} Filter Type`;
        typeBtn.addEventListener('click',e=>{
          e.stopPropagation();
          const r=typeBtn.getBoundingClientRect();
          openBandMenu(bIdx,r.left,r.bottom);
        });
      }
      const ftrack=document.createElement('div');
      ftrack.className='peq2-fader-track';
      ftrack.dataset.col=col;
      ftrack.innerHTML='<div class="peq2-fader-slot"></div><div class="peq2-fader-thumb"></div>';
      const thumb=ftrack.querySelector('.peq2-fader-thumb');
      const updateSlider=clientY=>{
        const slot=getActiveSlot();if(!slot)return;
        const ep=ensurePeq2Params(slot);
        const r=ftrack.getBoundingClientRect();
        const t=Math.max(0,Math.min(1,(r.bottom-clientY)/r.height));
        const db=Math.round((t*36-18)*10)/10;
        if(isGlobal){
          ep.globalGain=db;
          readoutEl.textContent=`Global: ${db>=0?'+':''}${db.toFixed(1)} dB`;
          applyLivePeq2Nodes(slot,-1);
        }else{
          activeBandIdx=bIdx;
          ep.bands[bIdx].gain=db;
          readoutEl.textContent=fmtBand(bIdx,ep.bands[bIdx]);
          applyLivePeq2Nodes(slot,bIdx);
        }
        thumb.style.setProperty('--fpct',(t*100)+'%');
        scheduleDraw();
      };
      ftrack.addEventListener('pointerdown',e=>{
        e.stopPropagation();
        try{ftrack.setPointerCapture(e.pointerId);}catch(_){}
        updateSlider(e.clientY);
        const onMove=ev=>updateSlider(ev.clientY);
        const onUp=()=>{
          ftrack.removeEventListener('pointermove',onMove);
          ftrack.removeEventListener('pointerup',onUp);
          ftrack.removeEventListener('pointercancel',onUp);
        };
        ftrack.addEventListener('pointermove',onMove);
        ftrack.addEventListener('pointerup',onUp);
        ftrack.addEventListener('pointercancel',onUp);
      });
      ftrack.addEventListener('dblclick',e=>{
        e.stopPropagation();
        const slot=getActiveSlot();if(!slot)return;
        const ep=ensurePeq2Params(slot);
        if(isGlobal)ep.globalGain=0;
        else ep.bands[bIdx].gain=0;
        thumb.style.setProperty('--fpct','50%');
        applyLivePeq2Nodes(slot,isGlobal?-1:bIdx);
        scheduleDraw();
      });
      strip.appendChild(typeBtn);
      strip.appendChild(ftrack);
      slidersArea.appendChild(strip);

      // Bottom mini knobs column (col 0 = labels FREQ / BW, cols 1-7 = band knobs)
      const kcol=document.createElement('div');
      kcol.className='peq2-knob-col';
      if(isGlobal){
        kcol.innerHTML='<span class="peq2-knob-lbl" style="margin-top:4px">FRQ</span><span class="peq2-knob-lbl" style="margin-top:8px">BW</span>';
      }else{
        const fKnob=document.createElement('div');
        fKnob.className='peq2-mini-knob';
        fKnob.style.setProperty('--bcol',color);
        fKnob.dataset.ktype='freq';
        fKnob.dataset.bidx=bIdx;
        const qKnob=document.createElement('div');
        qKnob.className='peq2-mini-knob';
        qKnob.style.setProperty('--bcol',color);
        qKnob.dataset.ktype='q';
        qKnob.dataset.bidx=bIdx;

        fKnob.addEventListener('pointerdown',e=>{
          e.stopPropagation();
          try{fKnob.setPointerCapture(e.pointerId);}catch(_){}
          const slot=getActiveSlot();if(!slot)return;
          const b=ensurePeq2Params(slot).bands[bIdx];
          activeBandIdx=bIdx;
          const sy=e.clientY;
          const sNorm=(Math.log(b.freq)-LOG_MIN)/(LOG_MAX-LOG_MIN);
          const onMove=ev=>{
            const t=Math.max(0,Math.min(1,sNorm+(sy-ev.clientY)/120));
            b.freq=Math.exp(LOG_MIN+t*(LOG_MAX-LOG_MIN));
            fKnob.style.setProperty('--angle',(-135+t*270)+'deg');
            readoutEl.textContent=fmtBand(bIdx,b);
            applyLivePeq2Nodes(slot,bIdx);
            scheduleDraw();
          };
          const onUp=()=>{fKnob.removeEventListener('pointermove',onMove);fKnob.removeEventListener('pointerup',onUp);fKnob.removeEventListener('pointercancel',onUp);};
          fKnob.addEventListener('pointermove',onMove);fKnob.addEventListener('pointerup',onUp);fKnob.addEventListener('pointercancel',onUp);
        });
        qKnob.addEventListener('pointerdown',e=>{
          e.stopPropagation();
          try{qKnob.setPointerCapture(e.pointerId);}catch(_){}
          const slot=getActiveSlot();if(!slot)return;
          const b=ensurePeq2Params(slot).bands[bIdx];
          activeBandIdx=bIdx;
          const sy=e.clientY;
          const qMin=Math.log(0.15), qMax=Math.log(12);
          const sNorm=(Math.log(b.q)-qMin)/(qMax-qMin);
          const onMove=ev=>{
            const t=Math.max(0,Math.min(1,sNorm+(sy-ev.clientY)/120));
            b.q=Math.exp(qMin+t*(qMax-qMin));
            qKnob.style.setProperty('--angle',(-135+t*270)+'deg');
            readoutEl.textContent=fmtBand(bIdx,b);
            applyLivePeq2Nodes(slot,bIdx);
            scheduleDraw();
          };
          const onUp=()=>{qKnob.removeEventListener('pointermove',onMove);qKnob.removeEventListener('pointerup',onUp);qKnob.removeEventListener('pointercancel',onUp);};
          qKnob.addEventListener('pointermove',onMove);qKnob.addEventListener('pointerup',onUp);qKnob.addEventListener('pointercancel',onUp);
        });
        kcol.appendChild(fKnob);
        kcol.appendChild(qKnob);
      }
      knobsArea.appendChild(kcol);
    }
  }

  function syncRightPanel(){
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    const ch=mixerState[curCh];
    titleEl.textContent=`Fruity Parametric EQ 2 (${ch?ch.name:'Master'} - Slot ${curSlotIdx+1})`;
    if(hqBtn){hqBtn.classList.toggle('active',Boolean(ep.hq));hqBtn.setAttribute('aria-pressed',String(Boolean(ep.hq)));}
    if(monBtn){monBtn.classList.toggle('active',Boolean(ep.monitor));monBtn.setAttribute('aria-pressed',String(Boolean(ep.monitor)));}
    if(cmpBtn){cmpBtn.classList.toggle('active',compareActive);cmpBtn.setAttribute('aria-pressed',String(compareActive));}

    slidersArea.querySelectorAll('.peq2-fader-track').forEach(tr=>{
      const col=Number(tr.dataset.col);
      const db=col===0?(ep.globalGain||0):(ep.bands[col-1].gain||0);
      const thumb=tr.querySelector('.peq2-fader-thumb');
      if(thumb)thumb.style.setProperty('--fpct',(((db+18)/36)*100)+'%');
    });
    slidersArea.querySelectorAll('.peq2-type-btn[data-bidx]').forEach(btn=>{
      const b=ep.bands[Number(btn.dataset.bidx)];
      const ft=FILTER_TYPES.find(x=>x.id===b.type)||FILTER_TYPES[0];
      btn.textContent=ft.sym;
      btn.classList.toggle('is-off',b.type==='off');
    });
    const qMin=Math.log(0.15), qMax=Math.log(12);
    knobsArea.querySelectorAll('.peq2-mini-knob').forEach(k=>{
      const b=ep.bands[Number(k.dataset.bidx)];
      if(k.dataset.ktype==='freq'){
        const t=(Math.log(Math.max(20,b.freq))-LOG_MIN)/(LOG_MAX-LOG_MIN);
        k.style.setProperty('--angle',(-135+t*270)+'deg');
      }else{
        const t=(Math.log(Math.max(0.15,b.q))-qMin)/(qMax-qMin);
        k.style.setProperty('--angle',(-135+t*270)+'deg');
      }
    });
  }

  // Canvas interactions: drag node (X=freq, Y=gain), wheel (Q), right-click / long-press (filter menu)
  let holdTimer=null;
  canvas.addEventListener('pointerdown',e=>{
    closeBandMenu();
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    const r=canvas.getBoundingClientRect();
    const px=e.clientX-r.left, py=e.clientY-r.top;
    let best=-1, bestD=22;
    for(let i=0;i<7;i++){
      const b=ep.bands[i];
      const nx=freqToX(b.freq,r.width);
      const ny=gainToY(ORDER_TYPES.has(b.type)?0:b.gain,r.height);
      const d=Math.hypot(px-nx,py-ny);
      if(d<bestD){bestD=d;best=i;}
    }
    if(best<0)return;
    activeBandIdx=best;
    if(e.button===2){openBandMenu(best,e.clientX,e.clientY);return;}
    dragBandIdx=best;
    try{canvas.setPointerCapture(e.pointerId);}catch(_){}
    readoutEl.textContent=fmtBand(best,ep.bands[best]);
    scheduleDraw();
    clearTimeout(holdTimer);
    const sx=e.clientX, sy=e.clientY;
    holdTimer=setTimeout(()=>{
      if(dragBandIdx===best)openBandMenu(best,sx,sy);
    },480);
  });
  canvas.addEventListener('pointermove',e=>{
    if(dragBandIdx<0)return;
    clearTimeout(holdTimer);
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    const b=ep.bands[dragBandIdx];
    const r=canvas.getBoundingClientRect();
    b.freq=xToFreq(e.clientX-r.left,r.width);
    if(!ORDER_TYPES.has(b.type))b.gain=Math.round(yToGain(e.clientY-r.top,r.height)*10)/10;
    readoutEl.textContent=fmtBand(dragBandIdx,b);
    applyLivePeq2Nodes(slot,dragBandIdx);
    syncRightPanel();
    scheduleDraw();
  });
  const endDrag=()=>{clearTimeout(holdTimer);dragBandIdx=-1;};
  canvas.addEventListener('pointerup',endDrag);
  canvas.addEventListener('pointercancel',endDrag);
  canvas.addEventListener('contextmenu',e=>{
    e.preventDefault();
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    const r=canvas.getBoundingClientRect();
    const px=e.clientX-r.left, py=e.clientY-r.top;
    let best=-1, bestD=24;
    for(let i=0;i<7;i++){
      const b=ep.bands[i];
      const d=Math.hypot(px-freqToX(b.freq,r.width),py-gainToY(ORDER_TYPES.has(b.type)?0:b.gain,r.height));
      if(d<bestD){bestD=d;best=i;}
    }
    if(best>=0)openBandMenu(best,e.clientX,e.clientY);
  });
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    const r=canvas.getBoundingClientRect();
    const px=e.clientX-r.left, py=e.clientY-r.top;
    let target=activeBandIdx, bestD=26;
    for(let i=0;i<7;i++){
      const b=ep.bands[i];
      const d=Math.hypot(px-freqToX(b.freq,r.width),py-gainToY(ORDER_TYPES.has(b.type)?0:b.gain,r.height));
      if(d<bestD){bestD=d;target=i;}
    }
    activeBandIdx=target;
    const b=ep.bands[target];
    b.q=Math.max(0.15,Math.min(12,b.q*Math.exp(-e.deltaY*0.0025)));
    readoutEl.textContent=fmtBand(target,b);
    applyLivePeq2Nodes(slot,target);
    syncRightPanel();
    scheduleDraw();
  },{passive:false});

  if(hqBtn)hqBtn.addEventListener('click',()=>{
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    ep.hq=!ep.hq;
    readoutEl.textContent=`HQ Mode: ${ep.hq?'ON':'OFF'}`;
    syncRightPanel();
    scheduleDraw();
  });
  if(monBtn)monBtn.addEventListener('click',()=>{
    const slot=getActiveSlot();if(!slot)return;
    const ep=ensurePeq2Params(slot);
    ep.monitor=!ep.monitor;
    readoutEl.textContent=`Heatmap: ${ep.monitor?'ON':'OFF'}`;
    syncRightPanel();
    scheduleDraw();
  });
  if(cmpStoreBtn)cmpStoreBtn.addEventListener('click',()=>{
    const slot=getActiveSlot();if(!slot)return;
    compareSnapshot=JSON.parse(JSON.stringify(ensurePeq2Params(slot)));
    compareActive=false;
    readoutEl.textContent='Compare state disimpan';
    syncRightPanel();
  });
  if(cmpBtn)cmpBtn.addEventListener('click',()=>{
    const slot=getActiveSlot();if(!slot||!compareSnapshot)return;
    if(!compareActive){
      primarySnapshot=JSON.parse(JSON.stringify(ensurePeq2Params(slot)));
      slot.peq2Params=JSON.parse(JSON.stringify(compareSnapshot));
      compareActive=true;
      readoutEl.textContent='Compare: State Tersimpan';
    }else if(primarySnapshot){
      slot.peq2Params=JSON.parse(JSON.stringify(primarySnapshot));
      compareActive=false;
      readoutEl.textContent='Compare: State Aktif';
    }
    rebuildChannelFX(curCh);
    syncRightPanel();
    scheduleDraw();
  });

  window.openPeq2Window=function(chId,slotIdx){
    curCh=chId;curSlotIdx=slotIdx;
    const slot=getActiveSlot();if(!slot)return;
    ensurePeq2Params(slot);
    if(!slidersArea.children.length)buildRightPanel();
    closeBandMenu();
    readoutEl.textContent='';
    win.classList.add('open');
    win.setAttribute('aria-hidden','false');
    syncRightPanel();
    scheduleDraw();
    startMonitorLoop();
  };

  function closePeq2Window(){
    win.classList.remove('open');
    win.setAttribute('aria-hidden','true');
    closeBandMenu();
    cancelAnimationFrame(monRaf);
    if(drawRaf){cancelAnimationFrame(drawRaf);drawRaf=0;}
  }
  if(closeBtn)closeBtn.addEventListener('click',closePeq2Window);
  win.addEventListener('pointerdown',e=>{if(!e.target.closest('.peq2-band-menu')&&!e.target.closest('.peq2-type-btn'))closeBandMenu();});

  if(titlebar){
    titlebar.addEventListener('pointerdown',e=>{
      if(e.target.closest('button'))return;
      try{titlebar.setPointerCapture(e.pointerId);}catch(_){}
      const rect=win.getBoundingClientRect();
      win.style.left=rect.left+'px';
      win.style.top=rect.top+'px';
      win.style.transform='none';
      const sx=e.clientX, sy=e.clientY, ox=rect.left, oy=rect.top;
      const onMove=ev=>{
        win.style.left=Math.max(4,Math.min(window.innerWidth-rect.width-4,ox+(ev.clientX-sx)))+'px';
        win.style.top=Math.max(4,Math.min(window.innerHeight-rect.height-4,oy+(ev.clientY-sy)))+'px';
      };
      const onUp=()=>{
        titlebar.removeEventListener('pointermove',onMove);
        titlebar.removeEventListener('pointerup',onUp);
        titlebar.removeEventListener('pointercancel',onUp);
      };
      titlebar.addEventListener('pointermove',onMove);
      titlebar.addEventListener('pointerup',onUp);
      titlebar.addEventListener('pointercancel',onUp);
    });
  }
})();
