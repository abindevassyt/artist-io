import { createHmac, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl as getCloudFrontSignedUrl } from '@aws-sdk/cloudfront-signer';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MediaStorageService {
  private readonly logger = new Logger(MediaStorageService.name);
  private readonly s3Client: S3Client | null;
  private readonly privateOriginalsBucket: string;
  private readonly publicPreviewsBucket: string;
  private readonly localStorageRoot: string;

  constructor(@Inject(ConfigService) private readonly configService: ConfigService) {
    const accessKeyId = this.configService.get<string>('AWS_ACCESS_KEY_ID');
    const secretAccessKey = this.configService.get<string>('AWS_SECRET_ACCESS_KEY');
    const region = this.configService.get<string>('AWS_REGION') ?? 'ap-south-1';

    this.privateOriginalsBucket =
      this.configService.get<string>('S3_PRIVATE_ORIGINALS_BUCKET') ??
      'art-gallery-originals-private';
    this.publicPreviewsBucket =
      this.configService.get<string>('S3_PUBLIC_PREVIEWS_BUCKET') ?? 'art-gallery-previews-edge';
    this.localStorageRoot =
      this.configService.get<string>('LOCAL_MEDIA_ROOT') ?? path.resolve(process.cwd(), 'storage');

    if (
      accessKeyId &&
      secretAccessKey &&
      !accessKeyId.startsWith('your_') &&
      !secretAccessKey.startsWith('your_')
    ) {
      this.s3Client = new S3Client({
        region,
        credentials: { accessKeyId, secretAccessKey },
      });
      this.logger.log('MediaStorageService configured with AWS S3.');
    } else {
      this.s3Client = null;
      this.logger.log(
        `MediaStorageService using isolated local storage root: ${this.localStorageRoot}`,
      );
    }
  }

  isS3Enabled(): boolean {
    return this.s3Client !== null;
  }

  async storePrivateOriginal(key: string, buffer: Buffer, contentType: string): Promise<string> {
    const normalizedKey = this.sanitizeKey(key);

    if (this.s3Client) {
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.privateOriginalsBucket,
          Key: normalizedKey,
          Body: buffer,
          ContentType: contentType,
          ServerSideEncryption: 'AES256',
          ContentDisposition: 'attachment',
          Metadata: { visibility: 'private-lossless-original' },
        }),
      );
      return normalizedKey;
    }

    const targetPath = this.resolveSafeLocalPath('private-originals', normalizedKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);
    return normalizedKey;
  }

  async storePreviewDerivative(key: string, buffer: Buffer, contentType: string): Promise<string> {
    const normalizedKey = this.sanitizeKey(key);
    if (!normalizedKey.startsWith('previews/')) {
      throw new BadRequestException(
        'Preview derivatives must be stored under the previews/ prefix.',
      );
    }

    if (this.s3Client) {
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.publicPreviewsBucket,
          Key: normalizedKey,
          Body: buffer,
          ContentType: contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
      return normalizedKey;
    }

    const targetPath = this.resolveSafeLocalPath('edge-previews', normalizedKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);
    return normalizedKey;
  }

  signPreviewUrl(key: string | null | undefined, ttlSeconds = 900): string | null {
    if (!key) return null;
    const normalizedKey = this.sanitizeKey(key);
    if (!normalizedKey.startsWith('previews/')) {
      return null;
    }

    const expiresEpochSec = Math.floor(Date.now() / 1000) + ttlSeconds;
    const cloudFrontDomain = this.configService.get<string>('CLOUDFRONT_DOMAIN');
    const keyPairId = this.configService.get<string>('CLOUDFRONT_KEY_PAIR_ID');
    const privateKeyBase64 = this.configService.get<string>('CLOUDFRONT_PRIVATE_KEY_BASE64');

    if (
      cloudFrontDomain &&
      keyPairId &&
      privateKeyBase64 &&
      !cloudFrontDomain.includes('example.com') &&
      !keyPairId.startsWith('your_') &&
      !privateKeyBase64.startsWith('your_')
    ) {
      const privateKey = Buffer.from(privateKeyBase64, 'base64').toString('utf8');
      const resourceUrl = `${cloudFrontDomain.replace(/\/$/, '')}/${normalizedKey}`;
      return getCloudFrontSignedUrl({
        url: resourceUrl,
        keyPairId,
        dateLessThan: new Date(expiresEpochSec * 1000).toISOString(),
        privateKey,
      });
    }

    const sig = this.computeHmacSignature(normalizedKey, expiresEpochSec);
    const params = new URLSearchParams({
      key: normalizedKey,
      expires: String(expiresEpochSec),
      sig,
    });
    return `/api/media/signed?${params.toString()}`;
  }

  async verifyAndReadPreview(
    key: string | undefined,
    expiresRaw: string | undefined,
    sig: string | undefined,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    if (!key || !expiresRaw || !sig) {
      throw new ForbiddenException('Missing signed media parameters.');
    }

    const normalizedKey = this.sanitizeKey(key);
    if (!normalizedKey.startsWith('previews/')) {
      throw new ForbiddenException('Access to private originals is prohibited.');
    }

    const expires = Number(expiresRaw);
    if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) {
      throw new ForbiddenException('Signed preview URL has expired.');
    }

    const expectedSig = this.computeHmacSignature(normalizedKey, expires);
    const sigBuffer = Buffer.from(sig, 'utf8');
    const expectedBuffer = Buffer.from(expectedSig, 'utf8');

    if (sigBuffer.length !== expectedBuffer.length || !timingSafeEqual(sigBuffer, expectedBuffer)) {
      throw new ForbiddenException('Invalid signed media signature.');
    }

    const contentType = this.inferContentType(normalizedKey);

    if (this.s3Client) {
      const response = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.publicPreviewsBucket,
          Key: normalizedKey,
        }),
      );
      if (!response.Body) {
        throw new NotFoundException('Preview asset not found.');
      }
      const bytes = await response.Body.transformToByteArray();
      return { buffer: Buffer.from(bytes), contentType };
    }

    const targetPath = this.resolveSafeLocalPath('edge-previews', normalizedKey);
    try {
      const buffer = await fs.readFile(targetPath);
      return { buffer, contentType };
    } catch {
      throw new NotFoundException('Preview asset not found.');
    }
  }

  async existsLocalOriginal(key: string): Promise<boolean> {
    if (this.s3Client) return true;
    const normalizedKey = this.sanitizeKey(key);
    const targetPath = this.resolveSafeLocalPath('private-originals', normalizedKey);
    try {
      await fs.access(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  async existsLocalPreview(key: string): Promise<boolean> {
    if (this.s3Client) return true;
    const normalizedKey = this.sanitizeKey(key);
    const targetPath = this.resolveSafeLocalPath('edge-previews', normalizedKey);
    try {
      await fs.access(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  private computeHmacSignature(key: string, expiresEpochSec: number): string {
    const secret = this.resolveMediaSigningSecret();
    return createHmac('sha256', secret).update(`${key}:${expiresEpochSec}`).digest('hex');
  }

  private resolveMediaSigningSecret(): string {
    const configured = this.configService.get<string>('MEDIA_SIGNING_SECRET');
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? 'development';

    if (configured && !configured.startsWith('change_me_')) {
      return configured;
    }
    if (nodeEnv === 'production') {
      throw new Error('MEDIA_SIGNING_SECRET must be configured in production.');
    }
    return 'local-dev-only-media-signing-secret-not-for-prod';
  }

  private sanitizeKey(rawKey: string): string {
    const normalized = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.includes('..')) {
      throw new BadRequestException('Invalid storage object key.');
    }
    return normalized;
  }

  private resolveSafeLocalPath(bucketDir: string, normalizedKey: string): string {
    const bucketRoot = path.resolve(this.localStorageRoot, bucketDir);
    const resolved = path.resolve(bucketRoot, normalizedKey);
    if (!resolved.startsWith(`${bucketRoot}${path.sep}`)) {
      throw new BadRequestException('Storage path traversal blocked.');
    }
    return resolved;
  }

  private inferContentType(key: string): string {
    if (key.endsWith('.avif')) return 'image/avif';
    if (key.endsWith('.webp')) return 'image/webp';
    if (key.endsWith('.png')) return 'image/png';
    if (key.endsWith('.jpg') || key.endsWith('.jpeg')) return 'image/jpeg';
    return 'application/octet-stream';
  }
}
