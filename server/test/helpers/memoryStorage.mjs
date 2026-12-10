/**
 * In-memory stand-in for the S3 storage service, with the same methods.
 * Objects are { body: Buffer, contentType, lastModified }.
 */
import fs from 'node:fs/promises';

export function createMemoryStorage() {
  const objects = new Map();
  return {
    objects,
    async putFile(key, filePath, contentType) {
      objects.set(key, {
        body: await fs.readFile(filePath),
        contentType,
        lastModified: new Date(),
      });
    },
    async getObjectStream(key) {
      return [objects.get(key).body];
    },
    async deleteObject(key) {
      objects.delete(key);
    },
    async *listObjects(prefix) {
      for (const [key, value] of objects) {
        if (key.startsWith(prefix)) yield { key, lastModified: value.lastModified };
      }
    },
    async check() {},
  };
}
