
// Safari as SnapDOM tells it (its isSafari): the browsers whose captures it draws its Safari way. That is every WebKit
// agent that names no Chromium or Android browser, with a Safari token or without one (a WKWebView app on a Mac).
function safari() {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent || '', low = ua.toLowerCase(), webkit = low.includes('applewebkit');
  return webkit && !/chrom|crios|edg|android/.test(low) || webkit && low.includes('mobile') && !low.includes('safari') ||
    /(micromessenger|wxwork|wecom|windowswechat|macwechat)/.test(low) || /(baiduboxapp|baidubrowser|baidusearch|baiduboxlite)/.test(low) ||
    /ipad|iphone|ipod/.test(low) && webkit;
}
