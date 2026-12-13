/** One file of an archive. The relative path uses a forward slash. */
export interface ArchiveEntry {
    readonly relativePath: string;
    readonly data: Buffer;
}
/** The largest uncompressed size of one imported archive, in bytes. */
export declare const MAXIMUM_ARCHIVE_BYTES: number;
/** The largest entry count of one imported archive. */
export declare const MAXIMUM_ARCHIVE_ENTRIES = 200000;
/**
 * Compute the cyclic redundancy check of one buffer.
 *
 * @param data The bytes to check.
 * @returns The 32-bit checksum as an unsigned number.
 */
export declare function checksumOf(data: Buffer): number;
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
export declare function writeZipArchive(file: string, entries: readonly ArchiveEntry[]): Promise<number>;
/**
 * Read one ZIP archive file.
 *
 * The reader returns one entry for each file. It skips a directory entry and the metadata
 * of a macOS archive. It checks the size and the checksum of each entry.
 *
 * @param file The archive file to read.
 * @returns The file entries, and no directory entry.
 */
export declare function readZipArchive(file: string): Promise<ArchiveEntry[]>;
/**
 * Read every file below one directory as archive entries.
 *
 * The reader skips a symbolic link, because the target of a link is outside the tree.
 * It sorts the entries by name, so one tree always produces the same archive order.
 *
 * @param root The directory to read.
 * @returns The file entries with a forward-slash relative path.
 */
export declare function readDirectoryArchive(root: string): Promise<ArchiveEntry[]>;
/**
 * Read one archive source, which is a ZIP file or a directory.
 *
 * @param source The path of one ZIP file or one directory.
 * @returns The file entries of the source.
 */
export declare function readArchiveSource(source: string): Promise<ArchiveEntry[]>;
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
export declare function writeArchiveEntries(targetDirectory: string, entries: readonly ArchiveEntry[]): Promise<number>;
