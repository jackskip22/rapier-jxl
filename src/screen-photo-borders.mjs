// SPDX-License-Identifier: MIT
import {pixelKeys} from './screen-crop.mjs';

export function expandPhotoRegions(data, width, height, regions, masked = false) {
  const words = pixelKeys(data);
  const out = regions.map(r => ({x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height, ...r}));
  const free = (i, x0, y0, x1, y1) => !out.some((o, j) => j !== i && x0 < o.x1 && x1 > o.x0 && y0 < o.y1 && y1 > o.y0);
  const seenColors = new Uint32Array(8);
  const photoLine = (ax, ay, bx, by) => {
    let count = 0;
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
      const k = words[y * width + x];
      if (k >>> 24 !== 255) { if (masked) continue; return false; }
      if (count < 8) {
        let dup = false;
        for (let i = 0; i < count; i++) if (seenColors[i] === k) { dup = true; break; }
        if (!dup) {
          seenColors[count++] = k;
          if (masked && count === 8) return true;
        }
      }
    }
    return count >= 8;
  };
  const gutterLine = (ax, ay, bx, by) => {
    if (ax < 0 || ay < 0 || bx >= width || by >= height) return null;
    const key = words[ay * width + ax];
    if (key >>> 24 !== 255) return null;
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) if (words[y * width + x] !== key) return null;
    return key;
  };
  const borderLine = (ax, ay, bx, by, gutter) => {
    if (gutter === null) return false;
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
      const key = words[y * width + x];
      if (key === gutter || key >>> 24 !== 255) return false;
    }
    return true;
  };
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    const walkX0 = (r.x & 31) === 0, walkX1 = ((r.x + r.width) & 31) === 0;
    const walkY0 = (r.y & 31) === 0, walkY1 = ((r.y + r.height) & 31) === 0;
    for(let x=Math.min(r.x0+31,r.x1-1);x>=r.x0;x--)if(!photoLine(x,r.y0,x,r.y1-1)){r.x0=x+1;break;}
    for(let x=Math.max(r.x1-32,r.x0);x<r.x1;x++)if(!photoLine(x,r.y0,x,r.y1-1)){r.x1=x;break;}

    if (walkX0) while (r.x0 > Math.max(0, r.x - 31) && free(i, r.x0 - 1, r.y0, r.x1, r.y1) && photoLine(r.x0 - 1, r.y0, r.x0 - 1, r.y1 - 1)) r.x0--;
    if (walkX1) while (r.x1 < Math.min(width, r.x + r.width + 31) && free(i, r.x0, r.y0, r.x1 + 1, r.y1) && photoLine(r.x1, r.y0, r.x1, r.y1 - 1)) r.x1++;
    for(let y=Math.min(r.y0+31,r.y1-1);y>=r.y0;y--)if(!photoLine(r.x0,y,r.x1-1,y)){r.y0=y+1;break;}
    for(let y=Math.max(r.y1-32,r.y0);y<r.y1;y++)if(!photoLine(r.x0,y,r.x1-1,y)){r.y1=y;break;}
    if (walkY0) while (r.y0 > Math.max(0, r.y - 31) && free(i, r.x0, r.y0 - 1, r.x1, r.y1) && photoLine(r.x0, r.y0 - 1, r.x1 - 1, r.y0 - 1)) r.y0--;
    if (walkY1) while (r.y1 < Math.min(height, r.y + r.height + 31) && free(i, r.x0, r.y0, r.x1, r.y1 + 1) && photoLine(r.x0, r.y1, r.x1 - 1, r.y1)) r.y1++;
    if (masked) {
      const multiEdge = (ax, ay, bx, by, gutter) => {
        if (gutter === null) return false;
        let first = -1, two = false;
        for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
          const k = words[y * width + x];
          if (k === gutter || k >>> 24 !== 255) return false;
          if (first < 0) first = k; else if (k !== first) two = true;
        }
        return two;
      };
      const left=gutterLine(r.x-1,r.y0,r.x-1,r.y1-1),right=gutterLine(r.x+r.width,r.y0,r.x+r.width,r.y1-1);
      if(walkX0&&(r.x0&7)!==0){let nx0=r.x0;while(nx0>r.x&&borderLine(nx0-1,r.y0,nx0-1,r.y1-1,left))nx0--;if((nx0&7)===0)r.x0=nx0;}
      if(walkX1&&(r.x1&7)!==0){let nx1=r.x1;while(nx1<r.x+r.width&&borderLine(nx1,r.y0,nx1,r.y1-1,right))nx1++;if((nx1&7)===0)r.x1=nx1;}
      if(walkX0)for(let d=3;d>=1;d--)if(r.x0-d>=Math.max(0,r.x-31)&&free(i,r.x0-d,r.y0,r.x1,r.y1)){
        const g=gutterLine(r.x0-d-1,r.y0,r.x0-d-1,r.y1-1);let ok=g!==null;
        for(let k=1;ok&&k<=d;k++)ok=multiEdge(r.x0-k,r.y0,r.x0-k,r.y1-1,g);
        if(ok){r.x0-=d;break;}
      }
      if(walkX1)for(let d=3;d>=1;d--)if(r.x1+d<=Math.min(width,r.x+r.width+31)&&free(i,r.x0,r.y0,r.x1+d,r.y1)){
        const g=gutterLine(r.x1+d,r.y0,r.x1+d,r.y1-1);let ok=g!==null;
        for(let k=0;ok&&k<d;k++)ok=multiEdge(r.x1+k,r.y0,r.x1+k,r.y1-1,g);
        if(ok){r.x1+=d;break;}
      }
      const top=gutterLine(r.x0,r.y-1,r.x1-1,r.y-1),bottom=gutterLine(r.x0,r.y+r.height,r.x1-1,r.y+r.height);
      if(walkY0&&(r.y0&7)!==0){let ny0=r.y0;while(ny0>r.y&&borderLine(r.x0,ny0-1,r.x1-1,ny0-1,top))ny0--;if((ny0&7)===0)r.y0=ny0;}
      if(walkY1&&(r.y1&7)!==0){let ny1=r.y1;while(ny1<r.y+r.height&&borderLine(r.x0,ny1,r.x1-1,ny1,bottom))ny1++;if((ny1&7)===0)r.y1=ny1;}
      if(walkY0)for(let d=3;d>=1;d--)if(r.y0-d>=Math.max(0,r.y-31)&&free(i,r.x0,r.y0-d,r.x1,r.y1)){
        const g=gutterLine(r.x0,r.y0-d-1,r.x1-1,r.y0-d-1);let ok=g!==null;
        for(let k=1;ok&&k<=d;k++)ok=multiEdge(r.x0,r.y0-k,r.x1-1,r.y0-k,g);
        if(ok){r.y0-=d;break;}
      }
      if(walkY1)for(let d=3;d>=1;d--)if(r.y1+d<=Math.min(height,r.y+r.height+31)&&free(i,r.x0,r.y0,r.x1,r.y1+d)){
        const g=gutterLine(r.x0,r.y1+d,r.x1-1,r.y1+d);let ok=g!==null;
        for(let k=0;ok&&k<d;k++)ok=multiEdge(r.x0,r.y1+k,r.x1-1,r.y1+k,g);
        if(ok){r.y1+=d;break;}
      }
    }
  }
  return out.map(r => ({x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0})).filter(r => r.width > 0 && r.height > 0);
}

