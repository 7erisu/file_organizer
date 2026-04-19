import { EventEmitter } from 'events';
import fs from 'fs/promises';
import path from 'path';

export class Cleanup extends EventEmitter {
  async findOldFiles(directory, olderThanDays) {
    this.emit('search-start', { directory, olderThanDays });

    const DAY = 1000 * 60 * 60 * 24;
    const now = Date.now();
    const oldFiles = [];

    let allFiles = [];
    try {
      const entries = await fs.readdir(directory, { recursive: true });
      for (const entry of entries) {
        const fullPath = path.join(directory, entry);
        try {
          const stats = await fs.stat(fullPath);
          if (stats.isFile()) {
            allFiles.push({ path: fullPath, size: stats.size, mtime: stats.mtime });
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

    for (const file of allFiles) {
      const daysOld = (now - file.mtime.getTime()) / DAY;
      if (daysOld > olderThanDays) {
        const fileInfo = { ...file, daysOld: Math.round(daysOld) };
        oldFiles.push(fileInfo);
        this.emit('file-found', fileInfo);
      }
    }

    return oldFiles;
  }

  async deleteFiles(files) {
    let deleted = 0;
    let freedSpace = 0;

    for (const file of files) {
      try {
        await fs.unlink(file.path);
        deleted++;
        freedSpace += file.size;
        this.emit('file-deleted', { path: file.path, size: file.size, deleted, total: files.length });
      } catch (err) {
        if (err.code === 'ENOENT') {
          this.emit('file-error', { path: file.path, message: 'File not found (already deleted?)' });
        } else if (err.code === 'EACCES') {
          this.emit('file-error', { path: file.path, message: 'Permission denied' });
        } else {
          this.emit('file-error', { path: file.path, message: err.message });
        }
      }
    }

    const result = { deleted, freedSpace };
    this.emit('cleanup-complete', result);
    return result;
  }
}
