/**
 * server/src/services/storageService.js
 * Private object storage over the S3 API (SRS FR-STO-01, 07, 10). Works with Backblaze B2,
 * Cloudflare R2 and AWS S3; only the endpoint, region and keys differ.
 *
 * Deleting really deletes: on versioned buckets (B2 keeps every version by default) a plain
 * DeleteObject only hides the file, so every version of the key is removed explicitly.
 */

const fs = require('fs');
const {
  S3Client,
  HeadBucketCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

/** "https://s3.us-east-005.backblazeb2.com" → "us-east-005"; R2 and others → "auto". */
function regionFromEndpoint(endpoint) {
  const match = /^https:\/\/s3\.([a-z0-9-]+)\.(?:backblazeb2|amazonaws)\.com/i.exec(endpoint);
  return match ? match[1] : 'auto';
}

function createStorage(storageConfig) {
  const { endpoint, bucket, accessKeyId, secretAccessKey } = storageConfig;
  const client = new S3Client({
    endpoint,
    region: storageConfig.region || regionFromEndpoint(endpoint),
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    // B2 and R2 do not support the SDK's newer default checksum headers.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  /** Uploads a local file (multipart for large files), encrypted at rest (FR-STO-07). */
  async function putFile(key, filePath, contentType) {
    const upload = new Upload({
      client,
      params: {
        Bucket: bucket,
        Key: key,
        Body: fs.createReadStream(filePath),
        ContentType: contentType,
        ServerSideEncryption: 'AES256',
      },
      queueSize: 4,
      partSize: 8 * 1024 * 1024,
    });
    await upload.done();
  }

  async function getObjectStream(key) {
    const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return result.Body;
  }

  /** Removes every version and delete marker of exactly this key. */
  async function deleteObject(key) {
    let keyMarker;
    let versionIdMarker;
    let removed = 0;
    do {
      const page = await client.send(
        new ListObjectVersionsCommand({
          Bucket: bucket,
          Prefix: key,
          KeyMarker: keyMarker,
          VersionIdMarker: versionIdMarker,
        })
      );
      const entries = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].filter(
        (entry) => entry.Key === key
      );
      for (const entry of entries) {
        await client.send(
          new DeleteObjectCommand({ Bucket: bucket, Key: key, VersionId: entry.VersionId })
        );
        removed += 1;
      }
      keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
      versionIdMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
    } while (keyMarker);

    if (removed === 0) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    }
  }

  /** Yields { key, lastModified } for every object under a prefix. */
  async function* listObjects(prefix) {
    let token;
    do {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })
      );
      for (const object of page.Contents ?? []) {
        yield { key: object.Key, lastModified: object.LastModified };
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  /** Health check: the bucket exists and the keys can reach it. */
  async function check() {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  }

  return { putFile, getObjectStream, deleteObject, listObjects, check };
}

const isStorageConfigured = (storageConfig) =>
  Boolean(
    storageConfig?.endpoint &&
    storageConfig.bucket &&
    storageConfig.accessKeyId &&
    storageConfig.secretAccessKey
  );

module.exports = { createStorage, isStorageConfigured, regionFromEndpoint };
