// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * A ZIP archive codec and a directory reader with no external dependency.
 *
 * The codec reads and writes the two storage methods that a ZIP file uses in practice:
 * stored data and deflate data. It refuses an encrypted entry, a ZIP64 entry, and any
 * entry that leaves the target directory. The archive name of one entry uses a forward
 * slash, and every reader returns the archive names unchanged.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { PaperLoopError } from "./errors.js";
import { ensureDir } from "./files.js";
import { assertSafeRelativePath, joinInside } from "./paths.js";
/** The signature of one local file header. */
const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
/** The signature of one central directory entry. */
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
/** The signature of the end of the central directory. */
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
/** The ZIP version that the writer stamps on each entry. */
const ZIP_VERSION = 20;
/** The general-purpose flag that marks a UTF-8 entry name. */
const FLAG_UTF8_NAME = 0x0800;
/** The general-purpose flag that marks an encrypted entry. */
const FLAG_ENCRYPTED = 0x0001;
/** The storage method of an entry without compression. */
const METHOD_STORED = 0;
/** The storage method of an entry with deflate compression. */
const METHOD_DEFLATE = 8;
/** The length of one local file header, without the entry name and the extra field. */
const LOCAL_FILE_HEADER_LENGTH = 30;
/** The length of one central directory entry, without the entry name and the extra field. */
const CENTRAL_DIRECTORY_LENGTH = 46;
/** The length of the end of the central directory, without the archive comment. */
const END_OF_CENTRAL_DIRECTORY_LENGTH = 22;
/** The largest archive comment that the reader scans for an end record. */
const MAXIMUM_ARCHIVE_COMMENT = 65_535;
/** The largest uncompressed size of one imported archive, in bytes. */
export const MAXIMUM_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024;
/** The largest entry count of one imported archive. */
export const MAXIMUM_ARCHIVE_ENTRIES = 200_000;
/** The compression level of the writer. */
const COMPRESSION_LEVEL = 9;
/** The name of the directory that macOS adds to an archive. */
const MACOS_METADATA_PREFIX = "__MACOSX/";
/** The checksum table of the cyclic redundancy check. The reader and the writer share it. */
let checksumTable;
/** Return the checksum table, and build it on the first call. */
function requireChecksumTable() {
    if (checksumTable !== undefined) {
        return checksumTable;
    }
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
        let value = index;
        for (let bit = 0; bit < 8; bit += 1) {
            value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        }
        table[index] = value >>> 0;
    }
    checksumTable = table;
    return table;
}
/**
 * Compute the cyclic redundancy check of one buffer.
 *
 * @param data The bytes to check.
 * @returns The 32-bit checksum as an unsigned number.
 */
export function checksumOf(data) {
    const table = requireChecksumTable();
    let value = 0xffffffff;
    for (const byte of data) {
        value = (table[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
    }
    return (value ^ 0xffffffff) >>> 0;
}
/** Return the date and the time fields of the ZIP format for one moment. */
function dosDateTime(moment) {
    const year = Math.max(1980, moment.getFullYear());
    const date = ((year - 1980) << 9) | ((moment.getMonth() + 1) << 5) | moment.getDate();
    const time = (moment.getHours() << 11) | (moment.getMinutes() << 5) | (moment.getSeconds() >> 1);
    return { time, date };
}
/**
 * Write one ZIP archive file.
 *
 * The writer deflates an entry when the deflated bytes are smaller than the stored bytes.
 * It stamps each entry name as UTF-8. It refuses an archive that needs ZIP64.
 *
 * @param file The archive file to write. The writer replaces an existing file.
 * @param entries The entries in the order that the archive holds them.
 * @returns The number of archive bytes that the writer wrote.
 */
export async function writeZipArchive(file, entries) {
    if (entries.length > 65_535) {
        throw new PaperLoopError("FILE_IO", `The archive holds ${entries.length} entries, and this writer supports 65535 entries.`);
    }
    const moment = dosDateTime(new Date());
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    for (const entry of entries) {
        const name = Buffer.from(entry.relativePath.replaceAll("\\", "/"), "utf8");
        const deflated = deflateRawSync(entry.data, { level: COMPRESSION_LEVEL });
        const compressed = deflated.length < entry.data.length;
        const body = compressed ? deflated : entry.data;
        const method = compressed ? METHOD_DEFLATE : METHOD_STORED;
        const checksum = checksumOf(entry.data);
        if (entry.data.length > 0xffffffff || body.length > 0xffffffff) {
            throw new PaperLoopError("FILE_IO", `The entry ${entry.relativePath} is too large for this archive format.`);
        }
        const local = Buffer.alloc(LOCAL_FILE_HEADER_LENGTH);
        local.writeUInt32LE(LOCAL_FILE_HEADER_SIGNATURE, 0);
        local.writeUInt16LE(ZIP_VERSION, 4);
        local.writeUInt16LE(FLAG_UTF8_NAME, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt16LE(moment.time, 10);
        local.writeUInt16LE(moment.date, 12);
        local.writeUInt32LE(checksum, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(entry.data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);
        localParts.push(local, name, body);
        const central = Buffer.alloc(CENTRAL_DIRECTORY_LENGTH);
        central.writeUInt32LE(CENTRAL_DIRECTORY_SIGNATURE, 0);
        central.writeUInt16LE(ZIP_VERSION, 4);
        central.writeUInt16LE(ZIP_VERSION, 6);
        central.writeUInt16LE(FLAG_UTF8_NAME, 8);
        central.writeUInt16LE(method, 10);
        central.writeUInt16LE(moment.time, 12);
        central.writeUInt16LE(moment.date, 14);
        central.writeUInt32LE(checksum, 16);
        central.writeUInt32LE(body.length, 20);
        central.writeUInt32LE(entry.data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt16LE(0, 30);
        central.writeUInt16LE(0, 32);
        central.writeUInt16LE(0, 34);
        central.writeUInt16LE(0, 36);
        central.writeUInt32LE(0, 38);
        central.writeUInt32LE(offset, 42);
        centralParts.push(central, name);
        offset += LOCAL_FILE_HEADER_LENGTH + name.length + body.length;
    }
    const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
    const end = Buffer.alloc(END_OF_CENTRAL_DIRECTORY_LENGTH);
    end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY_SIGNATURE, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    end.writeUInt16LE(0, 20);
    const archive = Buffer.concat([...localParts, ...centralParts, end]);
    await ensureDir(path.dirname(file));
    await fs.writeFile(file, archive);
    return archive.length;
}
/** Locate the end of the central directory of one archive. */
function findEndRecord(archive) {
    const lowest = Math.max(0, archive.length - END_OF_CENTRAL_DIRECTORY_LENGTH - MAXIMUM_ARCHIVE_COMMENT);
    for (let offset = archive.length - END_OF_CENTRAL_DIRECTORY_LENGTH; offset >= lowest; offset -= 1) {
        if (archive.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
            return offset;
        }
    }
    throw new PaperLoopError("FILE_IO", "The file is not a ZIP archive.");
}
/**
 * Read one ZIP archive file.
 *
 * The reader returns one entry for each file. It skips a directory entry and the metadata
 * of a macOS archive. It checks the size and the checksum of each entry.
 *
 * @param file The archive file to read.
 * @returns The file entries, and no directory entry.
 */
export async function readZipArchive(file) {
    const archive = await fs.readFile(file);
    if (archive.length < END_OF_CENTRAL_DIRECTORY_LENGTH) {
        throw new PaperLoopError("FILE_IO", "The file is not a ZIP archive.");
    }
    const endOffset = findEndRecord(archive);
    const entryCount = archive.readUInt16LE(endOffset + 10);
    const centralSize = archive.readUInt32LE(endOffset + 12);
    const centralOffset = archive.readUInt32LE(endOffset + 16);
    if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
        throw new PaperLoopError("FILE_IO", "The archive uses ZIP64, and this reader does not.");
    }
    if (entryCount > MAXIMUM_ARCHIVE_ENTRIES) {
        throw new PaperLoopError("FILE_IO", `The archive holds ${entryCount} entries, above the limit of ` +
            `${MAXIMUM_ARCHIVE_ENTRIES}.`);
    }
    if (centralOffset + centralSize > archive.length) {
        throw new PaperLoopError("FILE_IO", "The central directory of the archive is truncated.");
    }
    const entries = [];
    let total = 0;
    let offset = centralOffset;
    for (let index = 0; index < entryCount; index += 1) {
        if (offset + CENTRAL_DIRECTORY_LENGTH > archive.length) {
            throw new PaperLoopError("FILE_IO", "The central directory of the archive is truncated.");
        }
        if (archive.readUInt32LE(offset) !== CENTRAL_DIRECTORY_SIGNATURE) {
            throw new PaperLoopError("FILE_IO", "One entry of the central directory is invalid.");
        }
        const flags = archive.readUInt16LE(offset + 8);
        const method = archive.readUInt16LE(offset + 10);
        const checksum = archive.readUInt32LE(offset + 16);
        const compressedSize = archive.readUInt32LE(offset + 20);
        const declaredSize = archive.readUInt32LE(offset + 24);
        const nameLength = archive.readUInt16LE(offset + 28);
        const extraLength = archive.readUInt16LE(offset + 30);
        const commentLength = archive.readUInt16LE(offset + 32);
        const localOffset = archive.readUInt32LE(offset + 42);
        const nameStart = offset + CENTRAL_DIRECTORY_LENGTH;
        const name = archive.subarray(nameStart, nameStart + nameLength).toString("utf8");
        offset = nameStart + nameLength + extraLength + commentLength;
        const relativePath = name.replaceAll("\\", "/");
        if (relativePath.endsWith("/") || relativePath === "") {
            continue;
        }
        if (relativePath.startsWith(MACOS_METADATA_PREFIX)) {
            continue;
        }
        if ((flags & FLAG_ENCRYPTED) !== 0) {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} is encrypted, and this reader cannot open it.`);
        }
        if (localOffset + LOCAL_FILE_HEADER_LENGTH > archive.length) {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} has no local header.`);
        }
        if (archive.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER_SIGNATURE) {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} has an invalid header.`);
        }
        const localNameLength = archive.readUInt16LE(localOffset + 26);
        const localExtraLength = archive.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + LOCAL_FILE_HEADER_LENGTH + localNameLength + localExtraLength;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > archive.length) {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} is truncated.`);
        }
        const body = archive.subarray(dataStart, dataEnd);
        let data;
        if (method === METHOD_STORED) {
            data = body;
        }
        else if (method === METHOD_DEFLATE) {
            try {
                data = inflateRawSync(body);
            }
            catch (error) {
                throw new PaperLoopError("FILE_IO", `The entry ${relativePath} fails to decompress: ${String(error)}`);
            }
        }
        else {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} uses storage method ${method}, which this reader does not ` +
                "support.");
        }
        if (data.length !== declaredSize) {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} holds ${data.length} bytes instead of ${declaredSize}.`);
        }
        if (checksumOf(data) !== checksum) {
            throw new PaperLoopError("FILE_IO", `The entry ${relativePath} fails its checksum. The archive is damaged.`);
        }
        total += data.length;
        if (total > MAXIMUM_ARCHIVE_BYTES) {
            throw new PaperLoopError("FILE_IO", `The archive expands above the limit of ${MAXIMUM_ARCHIVE_BYTES} bytes.`);
        }
        entries.push({ relativePath, data });
    }
    return entries;
}
/**
 * Read every file below one directory as archive entries.
 *
 * The reader skips a symbolic link, because the target of a link is outside the tree.
 * It sorts the entries by name, so one tree always produces the same archive order.
 *
 * @param root The directory to read.
 * @returns The file entries with a forward-slash relative path.
 */
export async function readDirectoryArchive(root) {
    const entries = [];
    let total = 0;
    const walk = async (directory, prefix) => {
        const items = await fs.readdir(directory, { withFileTypes: true });
        items.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
        for (const item of items) {
            const relativePath = prefix === "" ? item.name : `${prefix}/${item.name}`;
            const absolutePath = path.join(directory, item.name);
            if (item.isSymbolicLink()) {
                continue;
            }
            if (item.isDirectory()) {
                await walk(absolutePath, relativePath);
                continue;
            }
            if (!item.isFile()) {
                continue;
            }
            const data = await fs.readFile(absolutePath);
            total += data.length;
            if (total > MAXIMUM_ARCHIVE_BYTES) {
                throw new PaperLoopError("FILE_IO", `The directory ${root} holds more than ${MAXIMUM_ARCHIVE_BYTES} bytes.`);
            }
            entries.push({ relativePath, data });
            if (entries.length > MAXIMUM_ARCHIVE_ENTRIES) {
                throw new PaperLoopError("FILE_IO", `The directory ${root} holds more than ${MAXIMUM_ARCHIVE_ENTRIES} files.`);
            }
        }
    };
    await walk(root, "");
    return entries;
}
/**
 * Read one archive source, which is a ZIP file or a directory.
 *
 * @param source The path of one ZIP file or one directory.
 * @returns The file entries of the source.
 */
export async function readArchiveSource(source) {
    let stat;
    try {
        stat = await fs.stat(source);
    }
    catch {
        throw new PaperLoopError("INVALID_PATH", `The app data source is absent: ${source}`, {
            source,
        });
    }
    if (stat.isDirectory()) {
        return readDirectoryArchive(source);
    }
    if (!stat.isFile()) {
        throw new PaperLoopError("INVALID_PATH", `The app data source is not a file or a directory: ${source}`, { source });
    }
    return readZipArchive(source);
}
/**
 * Write every archive entry below one target directory.
 *
 * The writer refuses an entry path that leaves the target directory, so an archive cannot
 * write outside the tree that the caller names.
 *
 * @param targetDirectory The directory to fill. The writer creates it.
 * @param entries The entries to write.
 * @returns The number of files that the writer wrote.
 */
export async function writeArchiveEntries(targetDirectory, entries) {
    await ensureDir(targetDirectory);
    let written = 0;
    for (const entry of entries) {
        const relativePath = assertSafeRelativePath(entry.relativePath);
        const destination = joinInside(targetDirectory, relativePath);
        await ensureDir(path.dirname(destination));
        await fs.writeFile(destination, entry.data);
        written += 1;
    }
    return written;
}
