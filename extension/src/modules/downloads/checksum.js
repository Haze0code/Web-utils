import { sha256 } from '../../vendor/noble-hashes/sha2.js';
import { bytesToHex } from '../../vendor/noble-hashes/utils.js';

export const BLOCK_BYTES = 4 * 1024 ** 2;

// Keep one incremental hash for the entire file, including zero-byte files.
export async function checksum(file, progress = () => {}) {
  const hash = sha256.create();
  try {
    for (let offset = 0; offset < file.size; offset += BLOCK_BYTES) {
      const end = Math.min(offset + BLOCK_BYTES, file.size);
      const block = await file.slice(offset, end).arrayBuffer();
      if (block.byteLength !== end - offset) throw new Error('Incomplete file read');
      hash.update(new Uint8Array(block));
      progress(end);
    }
    return bytesToHex(hash.digest());
  } finally {
    hash.destroy();
  }
}
