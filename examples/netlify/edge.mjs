// SPDX-License-Identifier: MIT
const WITH_JXL = new Set( []);

import {acceptsJxl} from '../files/accept.mjs';

const varied = vary => !vary ? 'Accept' : /(?:^|,)\s*(?:\*|accept)\s*(?:,|$)/i.test(vary) ? vary : `${vary}, Accept`;
function netlifyVaried(vary) {
  if (!vary?.trim()) return 'header=Accept';
  const parts = vary.split(',').map(part => part.trim()), at = parts.findIndex(part => /^header=/i.test(part));
  if (at < 0) return `${vary}, header=Accept`;
  const names = parts[at].slice(7).split('|').map(name => name.trim()).filter(Boolean);
  if (!names.length) return null;
  if (names.some(name => name.toLowerCase() === 'accept')) return vary;
  parts[at] = `header=${names.join('|')}|Accept`;
  return parts.join(', ');
}

export default async (request, context) => {
  const alternate = new URL(request.url), {pathname} = alternate;
  if (!WITH_JXL.has(pathname) || !['GET', 'HEAD'].includes(request.method) || request.headers.has('range')) return;
  let response = null;
  if (acceptsJxl(request.headers.get('accept') ?? '', /\.png$/i.test(pathname) ? 'image/png' : 'image/jpeg')) {
    alternate.pathname = pathname.replace(/\.[^./]+$/, '.jxl');
    alternate.search = alternate.hash = '';
    response = await fetch(alternate, {method: request.method, headers: request.headers, redirect: 'manual'});
    if (!response.ok || netlifyVaried(response.headers.get('netlify-vary')) === null) response = null;
  }
  const jxl = response !== null;
  response ??= await context.next();
  const netlify = netlifyVaried(response.headers.get('netlify-vary'));
  if (netlify === null) return response;
  const headers = new Headers(response.headers);
  if (jxl) headers.set('Content-Type', 'image/jxl');
  headers.set('Vary', varied(headers.get('vary')));
  headers.set('Netlify-Vary', netlify);
  return new Response(response.body, {status: response.status, headers});
};

export const config = {path: ['/*.jpg', '/*.jpeg', '/*.png', '/*.JPG', '/*.JPEG', '/*.PNG'], cache: 'manual'};
