// SPDX-License-Identifier: MIT
import {fault} from './admit.mjs';
import {admitExtraChannels, channelPowers} from './planar-input.mjs';
import {prepareExtraChannels} from './format-fields.mjs';
import {channelPiece, writePlanarPlanes} from './planar-planes.mjs';
import {writeModularHeader} from './modular.mjs';
import {opaquePixels} from './lossless.mjs';

export function admitPhotoExtras(data, layout, options) {
  if (options.extraChannels === undefined) return null;
  const channels = admitExtraChannels(options.extraChannels, layout.width, layout.height, layout.factor);
  if (!channels.length) return null;
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray))
    throw fault('JXL_INPUT', 'extraChannels: RGBA8 only, or use encodeChannels');
  const alpha = !opaquePixels(data);
  if (alpha) {
    if (channels.length === 256) throw fault('JXL_INPUT', 'extraChannels: max 256');
    const plane = new Uint8Array(data.length / 4);
    for (let i = 0, j = 3; i < plane.length; i++, j += 4) plane[i] = data[j];
    channels.unshift(...admitExtraChannels([{...Object.fromEntries([['type', 'alpha']]), data: plane, upsampling: layout.factor}], layout.width, layout.height, layout.factor));
  }
  if (options.lfFrames !== undefined && options.lfFrames !== false && channels.some(channel => channel.factor !== 1))
    throw fault('JXL_INPUT', 'lfFrames: no extraChannel upsampling');
  const requiredLevel = channels.length > 4 || channels.some(channel => channel.kind === 4 || channel.bitDepth > 12 || channel.exponentBits) ? 10 : 5;
  if (options.level !== undefined && options.level !== 5 && options.level !== 10) throw fault('JXL_INPUT', 'level: 5 or 10');
  if (options.level === 5 && requiredLevel === 10) throw fault('JXL_INPUT', 'extraChannels: needs level 10');
  return {channels, metadata: prepareExtraChannels(channels), level: Math.max(options.level ?? 5, requiredLevel),
    modular16bit: channels.every(channel => channel.bitDepth <= 12 && !channel.exponentBits)};
}

export function snapshotPhotoExtras(config) {
  return config && {...config, channels: config.channels.map(channel => ({...channel, data: new channel.data.constructor(channel.data)}))};
}

function paddedPhotoExtras(channels, width, height, factor) {
  return channels.map(channel => {
    const total = channel.factor * channelPowers[channel.dimShift];
    const w = Math.ceil(width * factor / total), h = Math.ceil(height * factor / total);
    if (w === channel.width && h === channel.height) return channel;
    const data = new Int32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      data[y * w + x] = channel.data[Math.min(y, channel.height - 1) * channel.width + Math.min(x, channel.width - 1)];
    return {...channel, data, width: w, height: h};
  });
}


function firstGroupedPhotoExtra(channels) {
  let firstGrouped = 0;
  while (firstGrouped < channels.length && channels[firstGrouped].width <= 256 && channels[firstGrouped].height <= 256) firstGrouped++;
  return firstGrouped;
}
function photoExtraGlobalPieces(channels, firstGrouped) {
  const planes = channels.slice(0, firstGrouped);
  if (!planes.length) planes.push({data: new Int32Array(0), width: 0, height: 0, shift: 0});
  return planes.map(channel => ({channel, left: 0, top: 0, width: channel.width, height: channel.height}));
}
function photoExtraGroupPieces(channels, firstGrouped, x, y, extent, minimum, maximum) {
  return channels.slice(firstGrouped).filter(channel => channel.shift >= minimum && channel.shift <= maximum)
    .map(channel => channelPiece(channel, x, y, extent)).filter(item => item.width && item.height);
}
function photoExtraStreams(channels, effort) {
  const firstGrouped = firstGroupedPhotoExtra(channels);
  const write = (writer, pieces) => {
    if (!pieces.length) return;
    writeModularHeader(writer, {useGlobalTree: false});
    writePlanarPlanes(writer, pieces, -1, undefined, undefined, Math.min(1048576,
      1024 + pieces.reduce((sum, item) => sum + item.width * item.height, 0)), effort);
  };
  return {
    count: channels.length, factors: channels.map(channel => channel.factor), channels,
    global(writer) {
      write(writer, photoExtraGlobalPieces(channels, firstGrouped));
    },
    group(writer, x, y, extent, minimum, maximum) {
      write(writer, photoExtraGroupPieces(channels, firstGrouped, x, y, extent, minimum, maximum));
    },
    downsample(nextWidth, nextHeight) {
      const next = channels.map(channel => {
        const w = Math.ceil(nextWidth / channelPowers[channel.shift]), h = Math.ceil(nextHeight / channelPowers[channel.shift]);
        const data = new Int32Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
          data[y * w + x] = channel.data[Math.min(channel.height - 1, y * 8) * channel.width + Math.min(channel.width - 1, x * 8)];
        return {...channel, data, width: w, height: h};
      });
      return photoExtraStreams(next, effort);
    },
  };
}

export function applyPhotoExtras(image, config, layout, effort) {
  if (!config) return;
  image.auxiliary = photoExtraStreams(paddedPhotoExtras(config.channels, image.width, image.height, layout.factor), effort);
  image.profile = {...image.profile, extraChannelData: config.metadata};
  image.modular16bit = image.modular16bit !== false && config.modular16bit;
  image.level = Math.max(image.level ?? 5, config.level);
}
