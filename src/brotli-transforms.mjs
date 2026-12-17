// SPDX-License-Identifier: MIT
/*!
Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
export const BROTLI_TRANSFORMS = /* @__PURE__ */ (() => {
  const P = "|| |||| |s ||||||, || |||e |||||||||||| ||.| |||||||| the ||||||||||| |||||||||| the ||| ||.|||| |.com/| the ||||.|||| || || |||| || ||||| || ||||Â | |||||| | | |||| || | | | ".split('|'), S = "| | || | the || | of || and ||| |, | | in | to | |\"|.|\">|\n||]| for ||| a | that ||. ||, || with |'| from | by |||||. The || on | as | is ||ing |\n\t|:|. |ed ||||(|, || at |ly | of |||, |\"|(| |\">|=\"|.|| of the |'|. This |,| |(|.| not |=\"|er | |al ||='|\"|. |(|ful |. |ive |less |'|est |.|\">|='|,|ize |.||,|=\"|=\"|ous |, |='|,|=\"|, |,|(|. |.|='|. |=\"|='|='".split('|'), A = "000310000104c0010000000e005d00100060000780f02000ic0000b9h01j000gk11021000010001100020202100100201201020012021122222222121";
  return P.map((p, i) => [p, parseInt(A[i], 36), S[i]]);
})();
