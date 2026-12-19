export type ImageProbe = { width: number; height: number; codec: "mjpeg" }
export type VideoProbe = {
  width: number
  height: number
  duration: number
  vertical: boolean
  codec: "h264"
}

const textDecoder = new TextDecoder("ascii")

function readU16BE(buf: Uint8Array, offset: number): number {
  return (buf[offset] << 8) | buf[offset + 1]
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) >>> 0) +
    (buf[offset + 1] << 16) +
    (buf[offset + 2] << 8) +
    buf[offset + 3]
  )
}

function readU64BE(buf: Uint8Array, offset: number): number {
  const hi = readU32BE(buf, offset)
  const lo = readU32BE(buf, offset + 4)
  return hi * 4294967296 + lo
}

function fourcc(buf: Uint8Array, offset: number): string {
  return textDecoder.decode(buf.subarray(offset, offset + 4))
}

/** Validates a JPEG byte buffer and extracts dimensions from SOF markers. */
export function inspectJpeg(bytes: Uint8Array): ImageProbe {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("Invalid JPEG header")
  }
  let pos = 2
  while (pos + 4 <= bytes.length) {
    while (pos < bytes.length && bytes[pos] === 0xff) pos++
    if (pos >= bytes.length) break
    const marker = bytes[pos++]
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (pos + 2 > bytes.length) break
    const segLen = readU16BE(bytes, pos)
    if (segLen < 2 || pos + segLen > bytes.length) break
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    if (isSof && segLen >= 7) {
      const height = readU16BE(bytes, pos + 3)
      const width = readU16BE(bytes, pos + 5)
      if (width > 0 && height > 0) return { width, height, codec: "mjpeg" }
      throw new Error("Invalid JPEG dimensions")
    }
    pos += segLen
  }
  throw new Error("Missing JPEG frame header")
}

type BoxHeader = { type: string; start: number; headerSize: number; size: number; end: number }

function parseBoxHeader(buf: Uint8Array, offset: number, containerEnd: number): BoxHeader | null {
  if (offset + 8 > buf.length || offset + 8 > containerEnd) return null
  const rawSize = readU32BE(buf, offset)
  const type = fourcc(buf, offset + 4)
  let headerSize = 8
  let size = rawSize
  if (rawSize === 1) {
    if (offset + 16 > buf.length) return null
    size = readU64BE(buf, offset + 8)
    headerSize = 16
  } else if (rawSize === 0) {
    size = containerEnd - offset
  }
  if (size < headerSize) return null
  return { type, start: offset, headerSize, size, end: offset + size }
}

function findBoxes(
  buf: Uint8Array,
  start: number,
  end: number,
  target?: string,
): BoxHeader[] {
  const out: BoxHeader[] = []
  let pos = start
  while (pos + 8 <= end && pos + 8 <= buf.length) {
    const box = parseBoxHeader(buf, pos, end)
    if (!box || box.end > end) break
    if (!target || box.type === target) out.push(box)
    pos = box.end
  }
  return out
}

function parseMoov(moov: Uint8Array): VideoProbe {
  const end = moov.length
  let duration = 0
  const mvhd = findBoxes(moov, 0, end, "mvhd")[0]
  if (mvhd) {
    const body = mvhd.start + mvhd.headerSize
    const version = moov[body]
    if (version === 0 && body + 20 <= mvhd.end) {
      const timescale = readU32BE(moov, body + 12)
      const units = readU32BE(moov, body + 16)
      if (timescale > 0) duration = units / timescale
    } else if (version === 1 && body + 32 <= mvhd.end) {
      const timescale = readU32BE(moov, body + 20)
      const units = readU64BE(moov, body + 24)
      if (timescale > 0) duration = units / timescale
    }
  }

  for (const trak of findBoxes(moov, 0, end, "trak")) {
    let tkhdWidth = 0
    let tkhdHeight = 0
    const tkhd = findBoxes(moov, trak.start + trak.headerSize, trak.end, "tkhd")[0]
    if (tkhd) {
      const body = tkhd.start + tkhd.headerSize
      const version = moov[body]
      const dimOffset = version === 1 ? body + 88 : body + 76
      if (dimOffset + 8 <= tkhd.end) {
        tkhdWidth = readU32BE(moov, dimOffset) >>> 16
        tkhdHeight = readU32BE(moov, dimOffset + 4) >>> 16
      }
    }

    const mdia = findBoxes(moov, trak.start + trak.headerSize, trak.end, "mdia")[0]
    if (!mdia) continue

    let trackDuration = duration
    const mdhd = findBoxes(moov, mdia.start + mdia.headerSize, mdia.end, "mdhd")[0]
    if (mdhd) {
      const body = mdhd.start + mdhd.headerSize
      const version = moov[body]
      if (version === 0 && body + 20 <= mdhd.end) {
        const timescale = readU32BE(moov, body + 12)
        const units = readU32BE(moov, body + 16)
        if (timescale > 0 && units > 0 && !trackDuration) trackDuration = units / timescale
      } else if (version === 1 && body + 32 <= mdhd.end) {
        const timescale = readU32BE(moov, body + 20)
        const units = readU64BE(moov, body + 24)
        if (timescale > 0 && units > 0 && !trackDuration) trackDuration = units / timescale
      }
    }

    const hdlr = findBoxes(moov, mdia.start + mdia.headerSize, mdia.end, "hdlr")[0]
    if (hdlr) {
      const handlerType = fourcc(moov, hdlr.start + hdlr.headerSize + 8)
      if (handlerType !== "vide") continue
    }

    const minf = findBoxes(moov, mdia.start + mdia.headerSize, mdia.end, "minf")[0]
    const stbl = minf && findBoxes(moov, minf.start + minf.headerSize, minf.end, "stbl")[0]
    const stsd = stbl && findBoxes(moov, stbl.start + stbl.headerSize, stbl.end, "stsd")[0]
    if (!stsd || stsd.start + stsd.headerSize + 8 > stsd.end) continue

    const entryCount = readU32BE(moov, stsd.start + stsd.headerSize + 4)
    let entryPos = stsd.start + stsd.headerSize + 8
    for (let i = 0; i < entryCount && entryPos + 8 <= stsd.end; i++) {
      const entry = parseBoxHeader(moov, entryPos, stsd.end)
      if (!entry) break
      if (entry.type === "avc1" || entry.type === "avc3") {
        let width = tkhdWidth
        let height = tkhdHeight
        const entryBody = entry.start + entry.headerSize
        if (entryBody + 28 <= entry.end) {
          const sampleW = readU16BE(moov, entryBody + 24)
          const sampleH = readU16BE(moov, entryBody + 26)
          if (sampleW > 0 && sampleH > 0) {
            width = sampleW
            height = sampleH
          }
        }
        if (width > 0 && height > 0 && trackDuration > 0) {
          return {
            width,
            height,
            duration: trackDuration,
            vertical: Math.abs(width / height - 9 / 16) < 0.01,
            codec: "h264",
          }
        }
      }
      entryPos = entry.end
    }
  }
  throw new Error("Missing H.264 video track")
}

/**
 * Inspects an MP4 via bounded range reads so multi-GB files in R2 never need full buffering.
 */
export async function inspectMp4FromRanges(
  size: number,
  readRange: (offset: number, length: number) => Promise<Uint8Array>,
): Promise<VideoProbe> {
  if (size < 16) throw new Error("MP4 file too small")
  let offset = 0
  let hasFtyp = false
  let moovBytes: Uint8Array | null = null
  const MAX_MOOV_BYTES = 32 * 1024 * 1024

  for (let boxes = 0; offset + 8 <= size && boxes < 128; boxes++) {
    const head = await readRange(offset, Math.min(16, size - offset))
    if (head.length < 8) break
    const rawSize = readU32BE(head, 0)
    const type = fourcc(head, 4)
    let boxSize = rawSize
    let headerSize = 8
    if (rawSize === 1) {
      if (head.length < 16) throw new Error("Invalid 64-bit box header")
      boxSize = readU64BE(head, 8)
      headerSize = 16
    } else if (rawSize === 0) {
      boxSize = size - offset
    }
    if (boxSize < headerSize || offset + boxSize > size) {
      throw new Error("Corrupt MP4 box bounds")
    }
    if (type === "ftyp") hasFtyp = true
    if (type === "moov") {
      if (boxSize - headerSize > MAX_MOOV_BYTES) throw new Error("MOOV box too large")
      moovBytes = await readRange(offset + headerSize, boxSize - headerSize)
      break
    }
    offset += boxSize
  }

  if (!hasFtyp || !moovBytes) throw new Error("Invalid MP4 container")
  return parseMoov(moovBytes)
}

// A fast-start MP4 can have readable metadata before the download has finished.
export function checkMp4Download(bytes: Uint8Array) {
  let hasMedia = false
  let offset = 0
  while (offset < bytes.length) {
    const box = parseBoxHeader(bytes, offset, bytes.length)
    if (!box || box.end > bytes.length) throw new Error("Incomplete MP4. Finish downloading and retry.")
    if (box.type === "mdat" && box.size > box.headerSize) hasMedia = true
    offset = box.end
  }
  if (!hasMedia) throw new Error("Missing MP4 media data. Finish downloading and retry.")
}

export async function inspectMp4Buffer(bytes: Uint8Array): Promise<VideoProbe> {
  return inspectMp4FromRanges(bytes.length, async (offset, length) =>
    bytes.subarray(offset, offset + length),
  )
}
