import { EventEmitter } from 'events';
import fs from 'fs/promises';
import path from 'path';

export class Scanner extends EventEmitter {
  async scan(directory) {
    this.emit('scan-start', { directory });

    let allFiles = [];

    try {
      const entries = await fs.readdir(directory, { recursive: true });

      for (const entry of entries) {
        const fullPath = path.join(directory, entry);
        try {
          const stats = await fs.stat(fullPath);
          if (stats.isFile()) {
            const fileData = {
              path: fullPath,
              name: path.basename(fullPath),
              ext: path.extname(fullPath).toLowerCase() || '(no ext)',
              size: stats.size,
              mtime: stats.mtime,
            };
            allFiles.push(fileData);
            this.emit('file-found', fileData);
          }
        } catch (err) {
          this.emit('file-error', { path: fullPath, error: err });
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

    const statistics = this._buildStatistics(allFiles);
    this.emit('scan-complete', statistics);
    return statistics;
  }

  _buildStatistics(files) {
    const now = Date.now();
    const DAY = 1000 * 60 * 60 * 24;

    const byType = new Map();
    let totalSize = 0;
    let age7 = 0, age30 = 0, age90 = 0;
    let oldest = null;

    for (const file of files) {
      totalSize += file.size;

      // Group by extension
      if (!byType.has(file.ext)) {
        byType.set(file.ext, { count: 0, totalSize: 0 });
      }
      const typeData = byType.get(file.ext);
      typeData.count++;
      typeData.totalSize += file.size;

      // Age distribution
      const daysOld = (now - file.mtime.getTime()) / DAY;
      if (daysOld <= 7) age7++;
      if (daysOld <= 30) age30++;
      if (daysOld > 90) age90++;

      // Oldest file
      if (!oldest || file.mtime < oldest.mtime) {
        oldest = file;
      }
    }

    // Top 3 largest
    const top3 = [...files].sort((a, b) => b.size - a.size).slice(0, 3);

    // Sort byType by totalSize desc
    const sortedTypes = [...byType.entries()].sort((a, b) => b[1].totalSize - a[1].totalSize);

    return {
      totalFiles: files.length,
      totalSize,
      byType: sortedTypes,
      age: { last7: age7, last30: age30, older90: age90 },
      top3,
      oldest,
    };
  }
}
