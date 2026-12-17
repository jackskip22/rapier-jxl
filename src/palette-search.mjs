// SPDX-License-Identifier: MIT
import {BitWriter} from './bits.mjs';
import {writeModularFrameHeader, groupLayout, groupRect, assembleCodestream} from './frame.mjs';
import {writeImageHeader} from './icc-write.mjs';
import {ALPHABET, leaf, writeTree, writeModularHeader, writeChannelHistograms} from './modular.mjs';
import {planeModel} from './capture-trees.mjs';
import {writeCaptureStream} from './capture-modular-stream.mjs';
import {CAPTURE_TOOLS_COMPLETE, writeCrossChannelAnsWide} from './capture-ans.mjs';
import {screenPlan, lookupPalette} from './screen.mjs';
import {admitOutputSize} from './admit.mjs';
import {animOpt} from './photo-quality-table.mjs';

const packed = (rgba, i) => rgba[i] + rgba[i + 1] * 256 + rgba[i + 2] * 65536 + rgba[i + 3] * 16777216;
const PALETTE_MODEL = Object.freeze({leaves: 64, nodes: 127, samples: 65536, bins: 128, every: true, least: 64, min: 16, gain: 16,
  properties: Object.freeze([15, 9, 10, 11, 12, 13, 14, 4, 5, 6, 7, 8, 2, 3]), predictors: Object.freeze([5, 6, 1, 2, 0])});
const PALETTE_MODEL_RICH = Object.freeze({leaves: 256, nodes: 511, samples: 65536, bins: 128, every: true, clustered: true, least: 16, min: 8, gain: 4,
  properties: PALETTE_MODEL.properties, predictors: Object.freeze([5, 6, 1, 2, 3, 4, 0, 11, 7, 10, 12])});
const ANS = CAPTURE_TOOLS_COMPLETE.ans;
const model = (plane, width, height, rich = false) => planeModel(plane, width, height, rich ? PALETTE_MODEL_RICH : PALETTE_MODEL);

function paletteGroup(setup) {
  const {index, rows, colours, channels, colour, alpha, single, lumaSort, rich} = setup;
  const weights = Float64Array.from({length: colours}, (_, i) => {
    const r = rows[i], g = colour === 3 ? rows[colours + i] : r, b = colour === 3 ? rows[2 * colours + i] : r;
    if (lumaSort) return 299 * r + 587 * g + 114 * b;
    return (299 * r + 587 * g + 114 * b + 100) * (alpha ? rows[(channels - 1) * colours + i] + 1 : 1);
  });
  const ans = rich && animOpt() ? {...ANS, extra: writeCrossChannelAnsWide} : ANS;
  return (rgba, stride, x0, y0, width, height) => {
    const values = new Int16Array(width * height), counts = new Uint32Array(colours);
    for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) {
      const value = lookupPalette(index, packed(rgba, ((y0 + y) * stride + x0 + x) * 4));
      values[at] = value; counts[value]++;
    }
    const entries = [];
    for (let i = 0; i < colours; i++) if (counts[i]) entries.push(i);
    entries.sort(lumaSort ? (a, b) => weights[b] - weights[a] || a - b
      : (a, b) => (counts[a] > 4 ? -weights[a] : weights[a]) - (counts[b] > 4 ? -weights[b] : weights[b]) || a - b);
    const count = entries.length, mapping = new Int16Array(colours), indices = new Int16Array(values.length);
    entries.forEach((value, i) => { mapping[value] = i; });
    for (let i = 0; i < values.length; i++) indices[i] = mapping[values[i]];
    const image = model(indices, width, height, rich), sections = [];
    for (let representation = 0; representation < (single ? 1 : 2); representation++) {
      const tableChannels = representation ? 1 : channels, table = new Int16Array(count * tableChannels);
      for (let c = 0; c < tableChannels; c++) for (let i = 0; i < count; i++)
        table[c * count + i] = representation ? entries[i] : rows[c * colours + entries[i]];
      const meta = model(table, count, tableChannels), section = new BitWriter(256);
      if (single) { section.write(1, 1); section.write(1, 1); }
      writeCaptureStream(section, [meta, image], ans, {global: single, runs: true,
        transforms: [{type: 'palette', beginC: 0, numC: tableChannels, nbColors: count}]});
      sections.push(section.finish());
    }
    return sections;
  };
}

export function* paletteSteps(rgba, width, height, shape, colorSpace,
  {plan = null, ceiling = Infinity, effort = 8, singleGroup = false} = {}) {
  plan ||= screenPlan(rgba, width, height, shape, 'global');
  if (!plan) return null;
  const palette = plan.meta[0];
  const opt = animOpt() && singleGroup;
  const rich = opt && effort >= 5;
  const dim = opt && width <= 1024 && height <= 1024 ? 1024 : (palette.width <= PALETTE_MODEL.leaves ? 1024 : 256);
  const layout = groupLayout(width, height, dim), groups = layout.groupsX * layout.groupsY;
  const setup = {index: plan.setup.index, rows: palette.plane, colours: palette.width,
    channels: shape.channels, colour: shape.colour, alpha: shape.alpha, single: layout.single, lumaSort: opt, rich};
  const header = () => {
    const writer = new BitWriter(128);
    writeImageHeader(writer, width, height, shape.colour, shape.alpha, {colorSpace});
    writeModularFrameHeader(writer, {alpha: shape.alpha, shift: dim === 1024 ? 3 : 1});
    return writer;
  };
  const group = paletteGroup(setup);
  if (layout.single) {
    const bytes = assembleCodestream(header(), [group(rgba, width, 0, 0, width, height)[0]]);
    yield 1;
    return bytes.length < ceiling ? bytes : null;
  }
  const frames = [], sizes = [0, 0];
  for (let representation = 0; representation < 2; representation++) {
    const global = new BitWriter(256);
    global.write(1, 1); global.write(1, 1);
    if (representation) writeCaptureStream(global, [model(palette.plane, palette.width, palette.height)], ANS,
      {global: true, runs: true, transforms: plan.transforms});
    else {
      const tree = leaf(0);
      writeChannelHistograms(global, writeTree(global, tree), [new Uint32Array(ALPHABET)]);
      writeModularHeader(global);
    }
    const bytes = global.finish();
    sizes[representation] = bytes.length;
    frames.push(sizes[representation] < ceiling ? [bytes] : null);
    if (frames[representation]) for (let i = 0; i < layout.dcGroupsX * layout.dcGroupsY + 1; i++)
      frames[representation].push(new Uint8Array(0));
  }
  const append = (g, sections) => {
    for (let representation = 0; representation < 2; representation++) if (frames[representation]) {
      sizes[representation] += sections[representation].length;
      admitOutputSize(sizes[representation]);
      if (sizes[representation] >= ceiling) frames[representation] = null;
      else frames[representation].push(sections[representation]);
    }
  };
  if (!frames.some(Boolean)) return null;
  for (let g = 0; g < groups; g++) {
    append(g, group(rgba, width, ...groupRect(layout, width, height, g, dim)));
    const hurried = yield (g + 1) / groups;
    if (!frames.some(Boolean) || hurried && g + 1 < groups) return null;
  }
  let best = null;
  for (const sections of frames) if (sections) {
    const bytes = assembleCodestream(header(), sections);
    if (bytes.length < ceiling && (!best || bytes.length < best.length)) best = bytes;
  }
  return best;
}
