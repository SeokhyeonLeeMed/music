// 브라우저 판에서 쓰는 작은 mp3 읽개: ID3v2(v2.3·v2.4) 태그와 재생 길이(Xing/Info·VBRI 머리, 없으면 고정 비트레이트로 추정)
const BITRATES = {
  // [MPEG1 L3, MPEG2/2.5 L3] kbps
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
};
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function syncsafe(b, o) { return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f); }
function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

function decodeText(enc, bytes) {
  let s;
  if (enc === 0) s = new TextDecoder('latin1').decode(bytes);
  else if (enc === 1) s = new TextDecoder('utf-16').decode(bytes);
  else if (enc === 2) s = new TextDecoder('utf-16be').decode(bytes);
  else s = new TextDecoder('utf-8').decode(bytes);
  return s.replace(/\0+$/, '').split('\0')[0].trim();
}

/** 글자 끝(널) 위치: 인코딩 1·2는 두 바이트 널 */
function nullEnd(b, start, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = start; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i;
    return b.length;
  }
  const i = b.indexOf(0, start);
  return i < 0 ? b.length : i;
}

export async function readTags(file) {
  const out = {};
  let head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  let tagSize = 0;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) { // "ID3"
    const ver = head[3];
    tagSize = syncsafe(head, 6) + 10 + (head[5] & 0x10 ? 10 : 0);
    const b = new Uint8Array(await file.slice(0, Math.min(tagSize, 8 * 1048576)).arrayBuffer());
    let p = 10;
    if (head[5] & 0x40) p += ver === 4 ? syncsafe(b, 10) : u32(b, 10) + 4; // 확장 머리
    while (p + 10 <= b.length) {
      const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const size = ver === 4 ? syncsafe(b, p + 4) : u32(b, p + 4);
      const body = b.subarray(p + 10, p + 10 + size);
      p += 10 + size;
      if (!body.length) continue;
      const enc = body[0];
      if (id === 'TIT2') out.title = decodeText(enc, body.subarray(1));
      else if (id === 'TPE1') out.artist = decodeText(enc, body.subarray(1));
      else if (id === 'TCOM') out.composer = decodeText(enc, body.subarray(1));
      else if (id === 'TALB') out.album = decodeText(enc, body.subarray(1));
      else if (id === 'TRCK') out.trackNo = parseInt(decodeText(enc, body.subarray(1)), 10) || 0;
      else if (id === 'TXXX') {
        const e = nullEnd(body, 1, enc);
        const desc = decodeText(enc, body.subarray(1, e));
        const val = decodeText(enc, body.subarray(e + (enc === 1 || enc === 2 ? 2 : 1)));
        if (desc.toUpperCase() === 'PERFORMER') out.performer = val;
        else if (desc.toUpperCase() === 'CATEGORY') out.category = val.toLowerCase();
      } else if (id === 'TPE3' && !out.performer) out.performer = decodeText(enc, body.subarray(1));
      else if (id === 'APIC' && !out.art) {
        const m = body.indexOf(0, 1);
        const mime = new TextDecoder('latin1').decode(body.subarray(1, m)) || 'image/jpeg';
        const d = nullEnd(body, m + 2, enc);
        out.art = new Blob([body.subarray(d + (enc === 1 || enc === 2 ? 2 : 1))], { type: mime });
      }
    }
  }
  if (/\.mp3$/i.test(file.name)) out.duration = await mp3Duration(file, tagSize);
  return out;
}

async function mp3Duration(file, start) {
  const b = new Uint8Array(await file.slice(start, start + 65536).arrayBuffer());
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const verBits = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    if (verBits === 1 || layer !== 1) continue; // 3층(Layer III)만
    const brIdx = b[i + 2] >> 4, srIdx = (b[i + 2] >> 2) & 3;
    if (brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
    const mpeg1 = verBits === 3;
    const sr = RATES[verBits][srIdx];
    const br = BITRATES[mpeg1 ? 1 : 2][brIdx] * 1000;
    const mono = (b[i + 3] >> 6) === 3;
    const spf = mpeg1 ? 1152 : 576;
    const side = mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    const x = i + 4 + side;
    const tag = String.fromCharCode(b[x], b[x + 1], b[x + 2], b[x + 3]);
    if ((tag === 'Xing' || tag === 'Info') && b[x + 7] & 1) return (u32(b, x + 8) * spf) / sr;
    const v = i + 36;
    if (String.fromCharCode(b[v], b[v + 1], b[v + 2], b[v + 3]) === 'VBRI') return (u32(b, v + 14) * spf) / sr;
    return ((file.size - start - i) * 8) / br;
  }
  return 0;
}
