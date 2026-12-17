// SPDX-License-Identifier: MIT
import {gpuDestroy, gpuAutoSet, gpuScoped, gpuAlloc, gpuSize, gpuUni, gpuStep, gpuStage} from './gpu-kit.mjs';
import {outOfMemory} from './fault.mjs';
import {TWIN_AT, TWIN_TABLES, twinTableWords, twinUpload, twinFromWords} from './meter-cell-twin.mjs';

const MT_WG = 64;
const A = TWIN_AT;
let _mt_shader = null;
const MT_SHADER = () => (_mt_shader ??=   `struct U{width:u32,height:u32,coarseWidth:u32,coarseHeight:u32,cellColumns:u32,cellCount:u32,shift:u32,pixels:u32,
level:u32,levelB:u32,levelC:u32,coarse:u32,coarseB:u32,coarseC:u32,contrast:u32,contrastB:u32,contrastC:u32,quad:u32,quadB:u32,
quadC:u32,outAt:u32,quadWidth:u32,power:i32,logMax:i32,
pad0:u32,pad1:u32,pad2:u32,pad3:u32,pad4:u32,pad5:u32,pad6:u32,pad7:u32}
@group(0) @binding(0) var<uniform> u:U;
@group(0) @binding(1) var<storage,read> rgbaIn:array<u32>;
@group(0) @binding(2) var<storage,read_write> gOut:array<i32>;
@group(0) @binding(3) var<storage,read> tabD:array<i32>;
@group(0) @binding(1) var<storage,read_write> gRW:array<i32>;
@group(0) @binding(1) var<storage,read> gR:array<i32>;
@group(0) @binding(2) var<storage,read> crR:array<i32>;
@group(0) @binding(3) var<storage,read> qpR:array<i32>;
@group(0) @binding(4) var<storage,read> sqR:array<i32>;
@group(0) @binding(5) var<storage,read> tab:array<i32>;
@group(0) @binding(6) var<storage,read_write> outW:array<u32>;
fn flat(wg:vec3u,nw:vec3u,l:u32)->u32{return(wg.y*nw.x + wg.x)*${MT_WG}u + l;}
@compute @workgroup_size(${MT_WG}) fn tdkl(@builtin(workgroup_id) wg:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) l:u32){
  let i=flat(wg,nw,l); if(i>=u.pixels){return;}
  let px=rgbaIn[i]; let r=i32(px&255u); let g=i32((px>>8u)&255u); let b=i32((px>>16u)&255u);
  gOut[u.level+i]=tabD[r]+tabD[256+g]+tabD[512+b];
}
fn rfl(x:i32,n:i32)->i32{if(x<0){return -x-1;}if(x>=n){return 2*n-x-1;}return x;}
fn red(src:u32,dst:u32,xo:i32,yo:i32){
  let w=i32(u.width); let h=i32(u.height); var s=0i;
  for(var dy=0i;dy<5i;dy++){
    let wy=select(select(8i,5i,dy==1i||dy==3i),1i,dy==0i||dy==4i); let row=rfl(2*yo+dy-2,h)*w; var t=0i;
    for(var dx=0i;dx<5i;dx++){let wx=select(select(8i,5i,dx==1i||dx==3i),1i,dx==0i||dx==4i);t+=wx*gRW[src+u32(row+rfl(2*xo+dx-2,w))];}
    s+=wy*t;
  }
  gRW[dst+u32(yo*i32(u.coarseWidth)+xo)]=(s+200i)/400i;
}
@compute @workgroup_size(${MT_WG}) fn tred(@builtin(workgroup_id) wg:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) l:u32){
  let i=flat(wg,nw,l); if(i>=u.coarseWidth*u.coarseHeight){return;}
  let xo=i32(i%u.coarseWidth); let yo=i32(i/u.coarseWidth);
  red(u.level,u.coarse,xo,yo);
}
fn expd(c:u32,x:i32,y:i32)->i32{
  let wo=i32(u.coarseWidth); let ho=i32(u.coarseHeight);
  let ky=y>>1u; let kym=max(ky-1i,0i); let kyp=min(ky+1i,ho-1i);
  let kx=x>>1u; let kxm=max(kx-1i,0i); let kxp=min(kx+1i,wo-1i);
  var hs:array<i32,3>;
  let rows=array<i32,3>(kym,ky,kyp);
  for(var k=0;k<3;k++){
    let r=c+u32(rows[k]*wo);
    if((x&1)==1){hs[k]=5i*(gR[r+u32(kx)]+gR[r+u32(kxp)]);}else{hs[k]=gR[r+u32(kxm)]+8i*gR[r+u32(kx)]+gR[r+u32(kxp)];}
  }
  var s=0i;
  if((y&1)==1){s=5i*(hs[1]+hs[2]);}else{s=hs[0]+8i*hs[1]+hs[2];}
  return (s+50i)/100i;
}
fn ctr(g:i32,e:i32,l:i32)->i32{
  let den=max(l,41i); let num=g-e; let a=abs(num);
  let hi=(a*256i)/den; let lo=((a*256i-hi*den)*256i)/den;
  var v=hi*256i+lo; if(num<0i){v=-v;}
  return clamp(v,-8388607i,8388607i);
}
fn log2q(x:u32)->i32{
  let e=31u-countLeadingZeros(x); var m=0u;
  if(e>=8u){m=(x>>(e-8u))&255u;}else{m=(x<<(8u-e))&255u;}
  return i32(e)*256i+tab[${A.logm}+i32(m)];
}
fn softplus(y:i32)->i32{let a=abs(y);var t=0i;if(a<=4096i){t=tab[${A.soft}+a];}return max(y,0i)+t;}
fn mulShr16(a:u32,c:u32)->u32{return ((a*(c>>12u))>>4u)+((a*(c&4095u))>>16u);}
@compute @workgroup_size(${MT_WG}) fn tcell(@builtin(workgroup_id) wg:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) l:u32){
  let k=flat(wg,nw,l); if(k>=u.cellCount){return;}
  let cx=k%u.cellColumns; let cy=k/u.cellColumns;
  var lo=0u; var hi=0u;
  let x0=cx<<u.shift; let y0=cy<<u.shift; let x1=min(u.width,(cx+1u)<<u.shift); let y1=min(u.height,(cy+1u)<<u.shift);
  for(var y=y0;y<y1;y++){for(var x=x0;x<x1;x++){
    let i=y*u.width+x; let e0=expd(u.coarse,i32(x),i32(y));
    let ct=ctr(gR[u.level+i],e0,e0); let cr=crR[u.contrast+i];
    let d=ct-cr; let ad=u32(abs(d)); if(ad==0u){continue;}
    let qi=(y>>1u)*u.quadWidth+(x>>1u); let pk=qpR[u.quad+qi]; let lS=(pk<<16u)>>16u; var lm=pk>>16u;
    let lda=lS+log2q(ad)-4096i; let lA=(u.power*lda)>>12u;
    let act=u32(abs(ct)); let acr=u32(abs(cr));
    if(lm>-32768i){
      if(act<acr){
        let sq=u32(sqR[u.quad+qi]); var rv=mulShr16(sq,acr); var tp=mulShr16(sq,act);
        if(rv>=1048576u){let dn=12u-countLeadingZeros(rv); rv=rv>>dn; tp=tp>>dn;}
        let rt=i32(((tp+256u)*1024u)/(rv+256u));
        lm+=tab[${A.asym}+min(rt,1024i)];
      }
    }
    var lB=0i; if(lm>-32768i){lB=softplus(lm);}
    let lde=u.logMax-softplus(lB-lA+u.logMax);
    var le=2i*lde+7168i; if(le<0i){continue;}
    le=min(le,11776i);
    let ei=le>>8u; let ex=u32(tab[${A.expf}+(le&255i)]);
    var vlo=0u; var vhi=0u;
    if(ei>=15i){let s=u32(ei-15i); vlo=ex<<s; if(s>0u){vhi=ex>>(32u-s);}}else{vlo=ex>>u32(15i-ei);}
    let nlo=lo+vlo; hi=hi+vhi+select(0u,1u,nlo<lo); lo=nlo;
  }}
  let o=u.outAt+2u*k; outW[o]=lo; outW[o+1u]=hi;
}`);

const MT_ENTRIES = [['tdkl', MT_WG], ['tred', MT_WG], ['tcell', MT_WG]];
export const gpuMeterTwinPipelines = device => gpuAutoSet(device, 'meter-twin', MT_SHADER, MT_ENTRIES);
export const MT_KEYS = ['width', 'height', 'coarseWidth', 'coarseHeight', 'cellColumns', 'cellCount', 'shift', 'pixels',
  'level', 'levelB', 'levelC', 'coarse', 'coarseB', 'coarseC', 'contrast', 'contrastB', 'contrastC', 'quad', 'quadB',
  'quadC', 'outAt', 'quadWidth', 'power', 'logMax'];

export function twinPlaneLayout(ref) {
  const at = [];
  let k = 0;
  for (let b = 0; b <= ref.bands; b++) {
    const [h, w] = ref.shapes[b];
    at.push([k]); k += w * h;
  }
  return {at, words: k};
}

export function gpuMeterTwinFits(device, ref, frameCount = 1) {
  if (!ref?.bands || frameCount < 0) return false;
  const {width, height, bands, levels} = ref, cells = Math.ceil(width / 8) * Math.ceil(height / 8);
  const bind = device.limits?.maxStorageBufferBindingSize ?? (128 << 20);
  const whole = device.limits?.maxBufferSize ?? bind;
  const limit = Math.min(bind, whole);
  const layout = twinPlaneLayout(ref);
  let crWords = 0, qWords = 0;
  for (let b = 0; b < bands; b++) {
    const {w, h, chans} = levels[b], n = chans.length;
    crWords += w * h * n;
    qWords += ((w + 1) >> 1) * ((h + 1) >> 1) * n;
  }
  const maxBound = Math.max(
    gpuSize(layout.words * 4),
    gpuSize(width * height * 4),
    gpuSize(crWords * 4),
    gpuSize(qWords * 4),
    gpuSize(TWIN_AT.end * 4),
    gpuSize(Math.max(1, frameCount) * bands * 2 * cells * 4),
  );
  return maxBound <= limit;
}

function mappedTwinBuffer(device, words, keep) {
  const st = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
  const size = gpuSize(words.byteLength), b = device.createBuffer({size, usage: st, mappedAtCreation: true});
  keep.push(b);
  new Uint8Array(b.getMappedRange(0, size)).set(new Uint8Array(words.buffer, words.byteOffset, words.byteLength));
  b.unmap();
  return b;
}

function ensureTwinRefBuffers(device, ref, held, made) {
  if (held && held.device === device && held.ref === ref && held.buffers) return {R: held.buffers, undo: null};
  held?.release?.();
  const owned = [], up = twinUpload(ref);
  try {
    const R = {
      cr: mappedTwinBuffer(device, up.cr, owned),
      qp: mappedTwinBuffer(device, up.qp, owned),
      sq: mappedTwinBuffer(device, up.sq, owned),
      tab: mappedTwinBuffer(device, twinTableWords(), owned),
      at: up.at,
    };
    if (held) {
      const release = () => { gpuDestroy(owned); if (held.buffers === R) { held.buffers = null; held.ref = null; } };
      Object.assign(held, {device, ref, buffers: R, release});
      return {R, undo: release};
    }
    made.push(...owned);
    return {R, undo: null};
  } catch (error) {
    gpuDestroy(owned);
    throw error;
  }
}

export function encodeGpuMeterTwin(device, {pipelines, buf, made, pass, ref, frames, held = null}) {
  const {width, height, shapes, bands} = ref, cells = Math.ceil(width / 8) * Math.ceil(height / 8);
  const layout = twinPlaneLayout(ref), outWords = bands * 2 * cells;
  const {R, undo} = ensureTwinRefBuffers(device, ref, held, made);
  const G = buf(layout.words * 4), out = buf(frames.length * outWords * 4);
  const uni = params => gpuUni(device, buf, MT_KEYS.map(k => (params[k] ?? 0) | 0), null, undefined, 128);
  const g = layout.at;
  const reduceU = [], cellU = [];
  for (let b = 0; b < bands; b++) {
    const [h, w] = shapes[b], [ho, wo] = shapes[b + 1], at = R.at[b];
    reduceU.push(uni({width: w, height: h, coarseWidth: wo, coarseHeight: ho, level: g[b][0], coarse: g[b + 1][0]}));
    cellU.push(frame => uni({width: w, height: h, coarseWidth: wo, coarseHeight: ho, cellColumns: Math.ceil(width / 8), cellCount: cells,
      shift: 3 - b, level: g[b][0], coarse: g[b + 1][0], contrast: at.cr[0], quad: at.q[0], outAt: frame * outWords + b * 2 * cells,
      quadWidth: (w + 1) >> 1, power: TWIN_TABLES.p, logMax: TWIN_TABLES.ldmax}));
  }
  const dklU = uni({pixels: width * height, level: g[0][0]});
  frames.forEach((frame, f) => {
    const px = typeof frame?.mapAsync === 'function' ? frame : mappedTwinBuffer(device, new Uint32Array(frame.buffer, frame.byteOffset, width * height), made);
    gpuStep(device, pass, pipelines.tdkl, [dklU, px, G, R.tab], width * height);
    for (let b = 0; b < bands; b++) gpuStep(device, pass, pipelines.tred, [reduceU[b], G], shapes[b + 1][0] * shapes[b + 1][1]);
    for (let b = 0; b < bands; b++) gpuStep(device, pass, pipelines.tcell, [cellU[b](f), G, R.cr, R.qp, R.sq, R.tab, out], cells);
  });
  return {out, outWords, twinReadSize: frames.length * outWords * 4, undo};
}

export async function gpuMeterTwin(device, {ref, rgba = null, rgbaBuffer = null, rgbaList = null, held = null, signal = null}) {
  if (signal?.aborted || !ref?.bands) return null;
  const {width, height, bands} = ref, cells = Math.ceil(width / 8) * Math.ceil(height / 8);
  const limit = Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize);
  const batch = Array.isArray(rgbaList), frames = batch ? rgbaList : [rgbaBuffer ?? rgba], outWords = bands * 2 * cells;
  if (!frames.length) return [];
  if (!gpuMeterTwinFits(device, ref, 1)) return null;
  const batchSize = Math.max(1, Math.min(Math.floor(limit / (width * height * 4)), Math.floor(limit / gpuSize(outWords * 4))));
  if (batch && frames.length > batchSize) {
    const seq = [];
    for (let at = 0; at < frames.length; at += batchSize) {
      const scored = await gpuMeterTwin(device, {ref, rgbaList: frames.slice(at, at + batchSize), held, signal});
      if (!scored) return null;
      seq.push(...scored);
    }
    return seq;
  }
  const made = [], buf = gpuAlloc(device, made);
  let undoHeld = null;
  try {
    const words = await gpuScoped(device, 'meter-twin', async seal => {
      const pipelines = await gpuMeterTwinPipelines(device);
      if (signal?.aborted) return null;
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      const {out, twinReadSize, undo} = encodeGpuMeterTwin(device, {pipelines, buf, made, pass, ref, frames, held});
      undoHeld = undo;
      pass.end();
      const [map, take] = gpuStage(device, buf, encoder, [[out, 0, twinReadSize]]);
      device.queue.submit([encoder.finish()]);
      seal();
      await map();
      let result = null;
      take((m, at) => { result = new Uint32Array(m, at[0], frames.length * outWords).slice(); });
      return result;
    }, true);
    if (!words) return null;
    undoHeld = null;
    const all = frames.map((_, f) => twinFromWords(ref, words.subarray(f * outWords, (f + 1) * outWords)));
    return batch ? all : all[0];
  } catch (error) {
    if (signal?.aborted || outOfMemory(error)) return null;
    throw error;
  }
  finally { gpuDestroy(made); undoHeld?.(); }
}
