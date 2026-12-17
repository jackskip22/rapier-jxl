// SPDX-License-Identifier: MIT
import {requireDecode} from './decode-bits.mjs';
import {power2} from './decode-header.mjs';
import {readMATree, createModular, maTreeMaxDepth} from './decode-modular.mjs';
import {readVarDCTGlobal, createVarDCT, restoreFilters} from './decode-vardct.mjs';
import {decodeKernels} from './decode-kernels.mjs';

function kernelSamples(runs, convert) {
  const kernels = decodeKernels(), total = runs[0].length, chunk = Math.max(1, Math.min(total, 262144)), at = kernels.reserve(runs.map(() => chunk * 4));
  const out = runs.map(r => new Float32Array(r.buffer, r.byteOffset, r.length));
  for (let i = 0; i < total; i += chunk) {
    const n = Math.min(chunk, total - i);
    runs.forEach((r, k) => new Int32Array(kernels.buffer, at[k], n).set(r.subarray(i, i + n)));
    convert(n, at);
    out.forEach((o, k) => o.set(new Float32Array(kernels.buffer, at[k], n), i));
  }
  return out;
}
function channelSamples(channel, depth) {
  const data = channel.data, kernels = decodeKernels();
  const isFloat = depth.float ? 1 : 0, denom = depth.float ? 0 : power2(depth.bits) - 1, bits = depth.bits, expBits = depth.exponentBits ?? 0;
  if (channel.constant !== undefined && data.length > 0) {
    const [at] = kernels.reserve([4]);
    kernels.i32[at / 4] = channel.constant;
    kernels.samples(1, at, isFloat, denom, bits, expBits);
    const raw = kernels.i32[at / 4];
    if (raw !== 0 || data[0] !== 0) new Int32Array(data.buffer, data.byteOffset, data.length).fill(raw);
    return new Float32Array(data.buffer, data.byteOffset, data.length);
  }
  return kernelSamples([data], (n, [at]) => kernels.samples(n, at, isFloat, denom, bits, expBits))[0];
}
function typedChannelSamples(channel, depth) {
  if (depth.float || depth.bits > 16) return channelSamples(channel, depth);
  const count = channel.width * channel.height, max = (1 << depth.bits) - 1;
  const out = new (depth.bits <= 8 ? Uint8Array : Uint16Array)(count), data = channel.data;
  if (channel.constant !== undefined) {
    const v = channel.constant <= 0 ? 0 : channel.constant >= max ? max : channel.constant | 0;
    if (v !== 0) out.fill(v);
    return out;
  }
  for (let i = 0; i < count; i++) {
    const v = data[i];
    out[i] = v <= 0 ? 0 : v >= max ? max : v;
  }
  return out;
}
function channelsSamples(channels, depth) {
  if (channels.length <= 1) return channels.map(c => channelSamples(c, depth));
  let batchTotal = 0, batchCount = 0;
  for (let i = 0; i < channels.length; i++) {
    if (channels[i].constant === undefined && channels[i].data.length > 0) {
      batchTotal += channels[i].data.length;
      batchCount++;
    }
  }
  if (batchCount <= 1 || batchTotal > 1048576) return channels.map(c => channelSamples(c, depth));
  const kernels = decodeKernels(), [at] = kernels.reserve([batchTotal * 4]);
  const isFloat = depth.float ? 1 : 0, denom = depth.float ? 0 : power2(depth.bits) - 1, bits = depth.bits, expBits = depth.exponentBits ?? 0;
  const stagedI32 = new Int32Array(kernels.buffer, at, batchTotal);
  let offset = 0;
  for (let i = 0; i < channels.length; i++) {
    const c = channels[i];
    if (c.constant === undefined && c.data.length > 0) {
      stagedI32.set(c.data, offset);
      offset += c.data.length;
    }
  }
  kernels.samples(batchTotal, at, isFloat, denom, bits, expBits);
  const stagedF32 = new Float32Array(kernels.buffer, at, batchTotal);
  offset = 0;
  return channels.map(c => {
    if (c.constant !== undefined || c.data.length === 0) return channelSamples(c, depth);
    const len = c.data.length, out = new Float32Array(c.data.buffer, c.data.byteOffset, len);
    out.set(stagedF32.subarray(offset, offset + len));
    offset += len;
    return out;
  });
}
export function jpegShifts(sample) {
  const hs=sample.map(v=>v===1||v===2?1:0),vs=sample.map(v=>v===1||v===3?1:0),mh=Math.max(...hs),mv=Math.max(...vs);
  return {hs:hs.map(v=>mh-v),vs:vs.map(v=>mv-v)};
}
export function decodeFrameSections(readers, h, f, {readFeatures, lfReference, maxSamples, maxModularWork, band = null, modularDirect = null, region = null, lfOnly = false, partial = false, typedExtras = null} = {}) {
  const single = readers.length === 1, r=readers[0];
  const features = readFeatures ? readFeatures(r,h,f) : {};
  requireDecode(readFeatures || !(f.flags & 19n),'JPEG XL frame features need their reader.',r);
  const lfDequant = r.read(1) ? [1/32,1/4,1/2] : [r.f16(),r.f16(),r.f16()];
  requireDecode(lfDequant.every(v=>v>=1e-8),'Invalid JPEG XL LF dequantization.',r);
  const {hs,vs}=jpegShifts(f.jpegUpsampling), channels=[];
  if(f.modular) for(let c=0;c<f.encodedColorChannels;c++) channels.push({width:Math.ceil(f.encodedWidth/power2(hs[c])),height:Math.ceil(f.encodedHeight/power2(vs[c])),hshift:hs[c],vshift:vs[c]});
  for(let c=0;c<h.extraChannels.length;c++) {
    const factor=f.extraUpsampling[c]*power2(h.extraChannels[c].dimShift)/f.upsampling,shift=31-Math.clz32(factor);
    channels.push({width:Math.ceil(f.encodedWidth/factor),height:Math.ceil(f.encodedHeight/factor),hshift:shift,vshift:shift});
  }
  let sampleBudget = 0;
  for (const c of channels) {
    const samples = c.width * c.height;
    if (!Number.isSafeInteger(samples) || samples < 0 || sampleBudget > Number.MAX_SAFE_INTEGER - samples) { sampleBudget = 0; break; }
    sampleBudget += samples;
  }
  if (!f.modular) {
    const area = f.encodedWidth * f.encodedHeight * 3;
    if (Number.isSafeInteger(area) && area > sampleBudget) sampleBudget = area;
  }
  const maxTreeNodes = Math.min(1048576, 1024 + sampleBudget);
  const global = f.modular ? null : readVarDCTGlobal(r);
  const globalTree = r.read(1) ? readMATree(r, {maxNodes: maxTreeNodes, maxDepth: maTreeMaxDepth(h.level)}) : null;
  const extraRegion=band?.extraRegion??null;
  const modular=createModular(r,channels,{globalTree,groupDim:f.groupDim,bitDepth:h.bitDepth.bits,level:h.level,maxModularWork,region:extraRegion??region,deferConstantFill:true,...(maxSamples===undefined?{}:{maxSamples})});
  if((extraRegion??region)&&!modular.region)return null;
  let directOut = null;
  const slicedBand = !!(band && (band.first > 0 || band.end < Math.ceil(f.height / 256)));
  if (modularDirect) {
    if (modular.metaChannels !== 0 || !modular.transforms.every(t => t.type === 0 && t.begin + 3 <= f.encodedColorChannels)) return null;
    directOut = modularDirect(modular);
    if (!directOut) return null;
    modular.setDirectGroup(directOut.onGroup);
  } else if (band?.extraInit && channels.length > 0 && modular.metaChannels === 0 && modular.transforms.length === 0 &&
      (!slicedBand || channels.every(c => c.width > f.groupDim || c.height > f.groupDim))) {
    modular.setDirectGroup(band.extraInit());
  } else if (slicedBand && channels.length > 0 && !extraRegion) return {fallback: true};
  modular.decodeGlobal(r,0);
  let maxSection = 0;
  if (!f.modular) {
    const from = single ? 0 : 2 + f.numLFGroups;
    for (let i = from; i < readers.length; i++) if (readers[i] && readers[i].bytes.length > maxSection) maxSection = readers[i].bytes.length;
  }
  const dct=f.modular?null:createVarDCT({width:f.encodedWidth,height:f.encodedHeight,header:f,global,lfDequant,bitDepth:h.bitDepth.bits,globalTree,imageHeader:h,maxModularWork,modularWork:modular.modularWork,band,lfOnly,eager:!partial&&!lfOnly,maxSection});
  if(!single)r.endSection();
  for(let g=0;g<f.numLFGroups;g++) {
    if(band){const pad=f.skipAdaptiveLFSmoothing?0:16,y=Math.floor(g/f.lfGroupsX)*2048,x=g%f.lfGroupsX*2048;if(y+2048<=band.first*256-pad||y>=band.end*256+pad||x+2048<=(band.left??0)*256||band.right!==undefined&&x>=band.right*256)continue;}
    const rr=single?r:readers[1+g], readExtra=channels.length?()=>modular.decodeGroup(rr,{x:g%f.lfGroupsX*f.groupDim*8,y:Math.floor(g/f.lfGroupsX)*f.groupDim*8,width:f.groupDim*8,height:f.groupDim*8,lf:true,streamIndex:1+f.numLFGroups+g}):null;
    if(dct)dct.readLF(rr,g,{decodeExtraLF:readExtra});else readExtra?.();
    if(!single)rr.endSection();
  }
  if(lfOnly)return dct.lfImage();
  const hf=single?r:readers[1+f.numLFGroups];
  if(dct)dct.readHFGlobal(hf);
  if(!single)hf.endSection();
  let maximum=3;
  for(let pass=0;pass<f.passes.count;pass++) {
    let minimum=maximum;const hint=f.passes.lastPass.indexOf(pass);
    if(hint>=0)minimum=31-Math.clz32(f.passes.downsample[hint]);
    if(pass===f.passes.count-1)minimum=0;
    for(let g=0;g<f.numGroups;g++) {
      if(band&&(Math.floor(g/dct.groupsX)<band.first||Math.floor(g/dct.groupsX)>=band.end||g%dct.groupsX<(band?.left??0)||g%dct.groupsX>=(band?.right??dct.groupsX)))continue;
      if(directOut?.end!==undefined&&(Math.floor(g/f.groupsX)<directOut.first||Math.floor(g/f.groupsX)>=directOut.end))continue;
      const gx=g%f.groupsX*f.groupDim,gy=Math.floor(g/f.groupsX)*f.groupDim;
      if(region&&(gx+f.groupDim<=region.x||gy+f.groupDim<=region.y||gx>=region.x+region.width||gy>=region.y+region.height))continue;
      const rr=single?r:readers[2+f.numLFGroups+pass*f.numGroups+g];
      if(partial&&!rr)continue;
      if(dct)dct.readPassGroup(rr,g,pass);
      const readMod=channels.length>0&&(!extraRegion||single||gx+f.groupDim>extraRegion.x&&gy+f.groupDim>extraRegion.y&&gx<extraRegion.x+extraRegion.width&&gy<extraRegion.y+extraRegion.height);
      if(readMod)modular.decodeGroup(rr,{x:gx,y:gy,width:f.groupDim,height:f.groupDim,minShift:minimum,maxShift:maximum,streamIndex:1+3*f.numLFGroups+17+pass*f.numGroups+g});
      if(!single&&(!channels.length||readMod))rr.endSection();
      if(!partial&&dct&&pass===f.passes.count-1){
        if(dct.eager)dct.renderGroup(g,lfReference);
        if(g%dct.groupsX===(band?.right??dct.groupsX)-1||g===f.numGroups-1)dct.renderRow(Math.floor(g/dct.groupsX),lfReference);
      }
    }
    maximum=minimum;
  }
  if(single)r.endSection();
  if (directOut) {
    if (directOut.sliceHeight !== undefined) for (const c of modular.channels) if ((c.decoded ?? 0) === c.width * directOut.sliceHeight) c.decoded = c.width * c.height;
    modular.finish();
    return {features, data: directOut.data, extraChannels: directOut.extraChannels};
  }
  if(band) {
    let extraChannels = [];
    if (band.wantExtra && channels.length > 0) {
      if (slicedBand && band.extraOut && band.sliceHeight !== undefined) for (const c of modular.channels) if ((c.decoded ?? 0) === c.width * band.sliceHeight) c.decoded = c.width * c.height;
      const decoded = modular.finish();
      extraChannels = band.extraOut ?? decoded.map((c, i) => ({...h.extraChannels[i], width: c.width, height: c.height, data: band.typedExtras ? typedChannelSamples(c, h.extraChannels[i].bitDepth) : channelSamples(c, h.extraChannels[i].bitDepth)}));
    }
    return {dct, features, extraChannels};
  }
  const decoded=modular.finish(),colorCount=f.modular?f.encodedColorChannels:0;
  const rendered=dct?.render({lfReference,partial});
  const sameDepth=!typedExtras&&!dct&&!h.xyb&&h.extraChannels.length>0&&h.extraChannels.every(e=>e.bitDepth.bits===h.bitDepth.bits&&!!e.bitDepth.float===!!h.bitDepth.float&&(e.bitDepth.exponentBits??0)===(h.bitDepth.exponentBits??0));
  if(sameDepth) {
    const converted=channelsSamples(decoded,h.bitDepth);
    const planes=converted.slice(0,colorCount);
    const extraChannels=decoded.slice(colorCount).map((c,i)=>({...h.extraChannels[i],width:c.width,height:c.height,data:converted[colorCount+i]}));
    const widths=decoded.slice(0,colorCount).map(c=>c.width),heights=decoded.slice(0,colorCount).map(c=>c.height);
    return {planes,widths,heights,width:region?.width??f.encodedWidth,height:region?.height??f.encodedHeight,extraChannels,features,global,lfDequant,filtersApplied:false};
  }
  const extraChannels=decoded.slice(colorCount).map((c,i)=>({...h.extraChannels[i],width:c.width,height:c.height,data:typedExtras?.(i)?typedChannelSamples(c,h.extraChannels[i].bitDepth):channelSamples(c,h.extraChannels[i].bitDepth)}));
  if(dct) return {...rendered,width:f.encodedWidth,height:f.encodedHeight,extraChannels,features,global,lfDequant};
  let planes;
  if(h.xyb) {
    const [y,x,b]=decoded,kernels=decodeKernels();
    if (x.constant !== undefined && y.constant !== undefined && b.constant !== undefined && x.data.length > 0) {
      const [ax, ay, ab] = kernels.reserve([4, 4, 4]);
      kernels.i32[ax / 4] = x.constant; kernels.i32[ay / 4] = y.constant; kernels.i32[ab / 4] = b.constant;
      kernels.xybSamples(1, ax, ay, ab, lfDequant[0], lfDequant[1], lfDequant[2]);
      planes = [[x, ax], [y, ay], [b, ab]].map(([ch, off]) => {
        const out = new Float32Array(ch.data.buffer, ch.data.byteOffset, ch.data.length), v = new Float32Array(kernels.buffer, off, 1)[0];
        if (v !== 0 || Object.is(v, -0)) out.fill(v);
        return out;
      });
    } else {
      for (const ch of [x, y, b]) if (ch.constant) ch.data.fill(ch.constant);
      planes=kernelSamples([x.data,y.data,b.data],(n,[ax,ay,ab])=>kernels.xybSamples(n,ax,ay,ab,lfDequant[0],lfDequant[1],lfDequant[2]));
    }
  } else planes=channelsSamples(decoded.slice(0,colorCount),h.bitDepth);
  const widths=decoded.slice(0,colorCount).map(c=>c.width),heights=decoded.slice(0,colorCount).map(c=>c.height);
  return {planes,widths,heights,width:region?.width??f.encodedWidth,height:region?.height??f.encodedHeight,extraChannels,features,global,lfDequant,filtersApplied:false};
}

function upsampleJPEG(plane, width, height, targetWidth, targetHeight) {
  if(width>=targetWidth&&height>=targetHeight)return plane;
  const kernels=decodeKernels(),across=width<targetWidth,down=height<targetHeight,tw=across?targetWidth:width,th=down?targetHeight:height;
  const rows=Math.max(2,Math.min(th,Math.floor(1048576/tw))),held=down?(rows>>1)+3:rows;
  const [source,wide,stripe]=kernels.reserve([held*width*4,held*tw*4,rows*tw*4]),out=new Float32Array(tw*th);
  for(let t0=0;t0<th;t0+=rows) {
    const t1=Math.min(th,t0+rows),s0=down?Math.max(0,(t0>>1)-1):t0,s1=down?Math.min(height,((t1-1)>>1)+2):t1;
    new Float32Array(kernels.buffer,source,(s1-s0)*width).set(plane.subarray(s0*width,s1*width));
    if(across)kernels.jpegAcross(s1-s0,source,width,wide,tw);
    if(down)kernels.jpegDown(across?wide:source,tw,s0,height,stripe,t0,t1);
    out.set(new Float32Array(kernels.buffer,down?stripe:wide,(t1-t0)*tw),t0*tw);
  }
  return out;
}
export function restoreFrame(frame,f) {
  if(f.ycbcr)frame.planes=frame.planes.map((p,c)=>upsampleJPEG(p,frame.widths[c],frame.heights[c],frame.width,frame.height));
  if(!frame.filtersApplied) {
    const gray=frame.planes.length===1,planes=gray?[frame.planes[0],frame.planes[0],frame.planes[0]]:frame.planes;
    const result=restoreFilters(planes,frame.width,frame.height,f.filter,frame.filterSigma);
    frame.planes=gray?[result[0]]:result;frame.filtersApplied=true;
  }
  frame.widths=frame.planes.map(()=>frame.width);frame.heights=frame.planes.map(()=>frame.height);
  return frame;
}
