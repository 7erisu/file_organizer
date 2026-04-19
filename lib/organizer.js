import { EventEmitter } from 'events';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';

const LARGE_FILE_THRESHOLD = 10 * 1024 * 1024; // 10 MB

const CATEGORIES = {
  Documents: ['.pdf', '.docx', '.doc', '.txt', '.md', '.xlsx', '.pptx', '.odt', '.rtf', '.csv'],
  Images: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.tiff', '.ico', '.heic'],
  Archives: ['.zip', '.rar', '.tar', '.gz', '.7z', '.bz2', '.xz', '.tgz'],
  Code: ['.js', '.ts', '.py', '.java', '.cpp', '.c', '.h', '.html', '.css', '.json', '.xml', '.sh', '.rb', '.go', '.rs', '.php'],
  Videos: ['.mp4', '.avi', '.mkv', '.mov', '.webm', '.flv', '.wmv', '.m4v'],
  Other: [],
};

export class Organizer extends EventEmitter {
  _getCategory(ext) {
    const lower = ext.toLowerCase();
    for (const [category, exts] of Object.entries(CATEGORIES)) {
      if (category === 'Other') continue;
      if (exts.includes(lower)) return category;
    }
    return 'Other';
  }

  async organize(sourceDir, targetDir) {
    this.emit('organize-start', { sourceDir, targetDir });

    // Collect all files
    let allFiles = [];
    try {
      const entries = await fs.readdir(sourceDir, { recursive: true });
      for (const entry of entries) {
        const fullPath = path.join(sourceDir, entry);
        try {
          const stats = await fs.stat(fullPath);
          if (stats.isFile()) {
            allFiles.push({ path: fullPath, name: path.basename(fullPath), ext: path.extname(fullPath), size: stats.size });
          }
        } catch (err) {
          // Skip
        }
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(`Source directory not found: ${sourceDir}`);
      } else if (error.code === 'EACCES') {
        throw new Error(`Permission denied: ${sourceDir}`);
      } else {
        throw new Error(`Unexpected error: ${error.message}`);
      }
    }

    // Create category directories
    const categoryNames = Object.keys(CATEGORIES);
    for (const cat of categoryNames) {
      const catPath = path.join(targetDir, cat);
      try {
        await fs.mkdir(catPath, { recursive: true });
        this.emit('dir-created', { path: catPath, name: cat });
      } catch (err) {
        throw new Error(`Failed to create directory ${catPath}: ${err.message}`);
      }
    }

    // Copy files
    const stats = {};
    for (const cat of categoryNames) stats[cat] = { count: 0, size: 0 };

    let processed = 0;
    let totalCopied = 0;
    let totalSize = 0;

    for (const file of allFiles) {
      const category = this._getCategory(file.ext);
      const targetName = await this._resolveTargetName(path.join(targetDir, category), file.name);
      const targetPath = path.join(targetDir, category, targetName);

      this.emit('copy-start', { source: file.path, target: targetPath });

      try {
        if (file.size >= LARGE_FILE_THRESHOLD) {
          await pipeline(
            fsSync.createReadStream(file.path),
            fsSync.createWriteStream(targetPath)
          );
        } else {
          await fs.copyFile(file.path, targetPath);
        }

        stats[category].count++;
        stats[category].size += file.size;
        totalCopied++;
        totalSize += file.size;
        processed++;
        this.emit('copy-complete', { source: file.path, target: targetPath, processed, total: allFiles.length });
      } catch (err) {
        this.emit('copy-error', { source: file.path, error: err });
        processed++;
      }
    }

    const result = { stats, totalCopied, totalSize };
    this.emit('organize-complete', result);
    return result;
  }

  async _resolveTargetName(dir, filename) {
    const ext = path.extname(filename);
    const base = path.basename(filename, ext);
    let candidate = filename;
    let counter = 1;

    while (true) {
      try {
        await fs.access(path.join(dir, candidate));
        // File exists, try next name
        candidate = `${base}(${counter})${ext}`;
        counter++;
      } catch {
        // File doesn't exist — we can use this name
        return candidate;
      }
    }
  }
}
