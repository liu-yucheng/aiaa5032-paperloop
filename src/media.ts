// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Minimal MP4 box parsing for the report video check. */

/** The facts that the plugin reads from one MP4 file. */
export interface Mp4Facts {
  /** The duration in seconds, or null when the file has no timing box. */
  readonly durationSeconds: number | null;
  /** The width in pixels of the first video track, or null when no track is present. */
  readonly width: number | null;
  /** The height in pixels of the first video track, or null when no track is present. */
  readonly height: number | null;
}

/** One parsed box header of an MP4 file. */
interface BoxHeader {
  readonly type: string;
  readonly start: number;
  readonly payloadStart: number;
  readonly end: number;
}

/** Read one box header at `offset`. Return null when the header is incomplete. */
function readBoxHeader(buffer: Buffer, offset: number, limit: number): BoxHeader | null {
  if (offset + 8 > limit) {
    return null;
  }
  let size = buffer.readUInt32BE(offset);
  const type = buffer.toString("latin1", offset + 4, offset + 8);
  let payloadStart = offset + 8;
  if (size === 1) {
    if (offset + 16 > limit) {
      return null;
    }
    const high = buffer.readUInt32BE(offset + 8);
    const low = buffer.readUInt32BE(offset + 12);
    size = high * 4294967296 + low;
    payloadStart = offset + 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  const end = offset + size;
  if (size < 8 || end > limit) {
    return null;
  }
  return { type, start: offset, payloadStart, end };
}

/** List the child boxes of one region. */
function listBoxes(buffer: Buffer, start: number, end: number): BoxHeader[] {
  const boxes: BoxHeader[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    const header = readBoxHeader(buffer, offset, end);
    if (header === null) {
      break;
    }
    boxes.push(header);
    offset = header.end;
  }
  return boxes;
}

/** Find one child box by type. */
function findBox(buffer: Buffer, start: number, end: number, type: string): BoxHeader | null {
  for (const box of listBoxes(buffer, start, end)) {
    if (box.type === type) {
      return box;
    }
  }
  return null;
}

/** Read the timescale and the duration from one `mvhd` box. */
function readMovieHeader(
  buffer: Buffer,
  header: BoxHeader,
): { readonly timescale: number; readonly duration: number } | null {
  const base = header.payloadStart;
  if (base + 4 > header.end) {
    return null;
  }
  const version = buffer.readUInt8(base);
  if (version === 1) {
    if (base + 32 > header.end) {
      return null;
    }
    const timescale = buffer.readUInt32BE(base + 20);
    const high = buffer.readUInt32BE(base + 24);
    const low = buffer.readUInt32BE(base + 28);
    return { timescale, duration: high * 4294967296 + low };
  }
  if (base + 20 > header.end) {
    return null;
  }
  return { timescale: buffer.readUInt32BE(base + 12), duration: buffer.readUInt32BE(base + 16) };
}

/** Read the width and the height of one `tkhd` box. */
function readTrackHeader(
  buffer: Buffer,
  header: BoxHeader,
): { readonly width: number; readonly height: number } | null {
  const base = header.payloadStart;
  if (base + 4 > header.end) {
    return null;
  }
  const version = buffer.readUInt8(base);
  const sizeOffset = version === 1 ? base + 88 : base + 76;
  if (sizeOffset + 8 > header.end) {
    return null;
  }
  return {
    width: Math.round(buffer.readUInt32BE(sizeOffset) / 65536),
    height: Math.round(buffer.readUInt32BE(sizeOffset + 4) / 65536),
  };
}

/**
 * Read the duration and the first video track size of one MP4 file.
 *
 * @param buffer The complete file content.
 * @returns The parsed facts, or null when the file has no `moov` box.
 */
export function inspectMp4(buffer: Buffer): Mp4Facts | null {
  const moov = findBox(buffer, 0, buffer.length, "moov");
  if (moov === null) {
    return null;
  }
  const movieHeader = findBox(buffer, moov.payloadStart, moov.end, "mvhd");
  const timing = movieHeader === null ? null : readMovieHeader(buffer, movieHeader);
  const durationSeconds =
    timing === null || timing.timescale === 0 ? null : timing.duration / timing.timescale;
  let width: number | null = null;
  let height: number | null = null;
  for (const box of listBoxes(buffer, moov.payloadStart, moov.end)) {
    if (box.type !== "trak") {
      continue;
    }
    const trackHeader = findBox(buffer, box.payloadStart, box.end, "tkhd");
    if (trackHeader === null) {
      continue;
    }
    const size = readTrackHeader(buffer, trackHeader);
    if (size === null || size.width === 0 || size.height === 0) {
      continue;
    }
    width = size.width;
    height = size.height;
    break;
  }
  return { durationSeconds, width, height };
}
