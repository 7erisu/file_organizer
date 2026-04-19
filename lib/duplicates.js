import { EventEmitter } from 'events';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import crypto from 'crypto';

export class DuplicateFinder extends EventEmitter {
  async find(directory) {
    this.emit('find-start', { directory });

    let allFiles = [];

    try {
      const entries = await fs.readdir(directory, { recursive: true });
      for (const entry of entries) {
        const fullPath = path.join(directory, entry);
        try {
          const stats = await fs.stat(fullPath);
          if (stats.isFile()) {
            allFiles.push({ path: fullPath, size: stats.size });
          }
        } catch (err) {
          // Skip inaccessible files
        }
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(`Directory not found: ${directory}`);
      } else if (error.code === 'EACCES') {
        throw new Error(`Permission denied: ${directory}`);
      } else {
        throw new Error(`Unexpected error: ${error.message}`);
      }
    }

    const hashMap = new Map();
    let processed = 0;

    for (const file of allFiles) {
      try {
        const hash = await this._calculateHash(file.path);
        if (!hashMap.has(hash)) {
          hashMap.set(hash, []);
        }
        hashMap.get(hash).push(file);
      } catch (err) {
        this.emit('file-error', { path: file.path, error: err });
      }
      processed++;
      this.emit('file-processed', { processed, total: allFiles.length });
    }

    // Filter only groups with duplicates
    const duplicateGroups = [];
    for (const [hash, files] of hashMap.entries()) {
      if (files.length > 1) {
        const wastedSpace = files[0].size * (files.length - 1);
        duplicateGroups.push({ hash, files, wastedSpace });
      }
    }

    const totalWasted = duplicateGroups.reduce((sum, g) => sum + g.wastedSpace, 0);
    const result = { duplicateGroups, totalWasted };
    this.emit('duplicates-found', result);
    return result;
  }

  _calculateHash(filePath) {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fsSync.createReadStream(filePath);

      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
  }
}
