// SPDX-License-Identifier: MIT
import {JxlBits} from '../decode-bits.mjs';
import {readICC} from '../decode-icc.mjs';
import {headerFields} from './header-fields.mjs';
import {headerSource} from './inspect.mjs';

export function headerWithIntent(bytes, info, settings = {}, complete = false) {
  if (info.reconstruction && info.colorEncoding?.wantICC && info.iccBitOffset !== undefined) {
    const iccLimits = settings.maxMetadataBytes !== undefined ? {maxBytes: settings.maxMetadataBytes, maxProfileBytes: settings.maxMetadataBytes} : undefined;
    try {
      const source = headerSource(bytes, settings.maxBoxes ?? Number.MAX_SAFE_INTEGER, complete);
      let icc = null;
      for (let n = 65536, codestream = source.codestream; ; codestream = source.window(n *= 4)) {
        try {
          const r = new JxlBits(codestream, true);
          r.bit = info.iccBitOffset;
          icc = readICC(r, iccLimits);
          break;
        } catch (error) {
          if (codestream.length === source.total || error?.code !== 'JXL_DECODE') throw error;
        }
      }
      if (icc?.length >= 68) {
        const intent = new DataView(icc.buffer, icc.byteOffset, 68).getUint32(64);
        if (intent <= 3) info = {...info, colorEncoding: {...info.colorEncoding, transferFunction: 'icc', renderingIntent: intent}};
      }
    } catch (error) {
      if (error?.code !== 'JXL_DECODE' && error?.code !== 'JXL_LIMIT') throw error;
    }
  }
  return headerFields(info);
}
