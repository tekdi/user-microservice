import * as crypto from 'crypto';
import { Injectable, HttpStatus, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DataSource, Like, ILike, Not, Raw } from 'typeorm';
import { Pathway, PathwayType } from './entities/pathway.entity';
import { Tag } from '../tags/entities/tag.entity';
import { CreatePathwayDto } from './dto/create-pathway.dto';
import { UpdatePathwayDto } from './dto/update-pathway.dto';
import { ListPathwayDto } from './dto/list-pathway.dto';
import { UpdateOrderDto, BulkUpdateOrderDto } from './dto/update-pathway-order.dto';
import { StringUtil } from '../common/utils/string.util';
import { MAX_PAGINATION_LIMIT } from '../common/dto/pagination.dto';
import { AssignPathwayDto } from './dto/assign-pathway.dto';
import { ListPathwayUsersDto } from './dto/list-pathway-users.dto';
import { UserPathwayHistory, PathwayHistoryStatus } from './entities/user-pathway-history.entity';
import { UpdateHistoryStatusDto } from './dto/update-history-status.dto';
import { CheckEligibilityDto } from './dto/check-eligibility.dto';
import { User } from '../../user/entities/user-entity';
import { LmsClientService } from '../common/services/lms-client.service';
import APIResponse from 'src/common/responses/response';
import { API_RESPONSES } from '@utils/response.messages';
import { APIID } from '@utils/api-id.config';
import { LoggerUtil } from 'src/common/logger/LoggerUtil';
import { Response } from 'express';
import { S3StorageProvider } from '../../storage/providers/s3-storage.provider';
import { ConfigService } from '@nestjs/config';
import { CacheService } from 'src/cache/cache.service';
import { CourseCompletionWebhookDto } from './dto/course-completion-webhook.dto';
import { NotificationRequest } from '../../common/utils/notification.axios';
import { getReportCountryScope } from '@utils/report-country-scope';
import { STUDENT_ROLE_CODE, hasPathwayRequiredTag } from '../../common/utils/roles.constants';

const PATHWAY_SUBTYPE_PROGRAM_NAMES: Record<string, string> = {
  CAL: 'CAL Onboarding Course',
  DL: 'DL Onboarding Course',
  CL: 'CL Onboarding Course',
};

@Injectable()
export class PathwaysService {
  private readonly logger = new Logger(PathwaysService.name);
  private readonly s3StorageProvider: S3StorageProvider;

  constructor(
    @InjectRepository(Pathway)
    private readonly pathwayRepository: Repository<Pathway>,
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
    @InjectRepository(UserPathwayHistory)
    private readonly userPathwayHistoryRepository: Repository<UserPathwayHistory>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly lmsClientService: LmsClientService,
    private readonly configService: ConfigService,
    private readonly cacheService: CacheService,
    private readonly notificationRequest: NotificationRequest,
  ) {
    // Initialize S3StorageProvider for image uploads
    this.s3StorageProvider = new S3StorageProvider(this.configService);
  }

  /**
   * Normalize path key: trim leading/trailing slashes and collapse consecutive slashes.
   * Uses simple string iteration (O(n)) to avoid any regex and ReDoS risk.
   */
  private normalizePathKey(s: string): string {
    let start = 0;
    while (start < s.length && s[start] === '/') start++;
    let end = s.length;
    while (end > start && s[end - 1] === '/') end--;
    if (start >= end) return '';
    const segment: string[] = [];
    let i = start;
    while (i < end) {
      if (s[i] === '/') {
        segment.push('/');
        while (i < end && s[i] === '/') i++;
      } else {
        const begin = i;
        while (i < end && s[i] !== '/') i++;
        segment.push(s.slice(begin, i));
      }
    }
    return segment.join('');
  }

  /**
   * Sanitized pathway storage key prefix from env (single source of truth for PATHWAY_STORAGE_KEY_PREFIX).
   */
  private getPathwayStoragePrefix(): string {
    const raw = this.configService.get<string>('PATHWAY_STORAGE_KEY_PREFIX') || 'pathway-images/pathway/files';
    return this.normalizePathKey(raw);
  }

  /**
   * Get pathway storage/config (LMS-style). Returns upload path, presigned expiry, image mime types and size limit from env.
   */
  getPathwayConfig(): {
    pathway_upload_path: string;
    presigned_url_expires_in: number;
    image_mime_type: string;
    image_filesize: number;
  } {
    const pathway_upload_path = this.getPathwayStoragePrefix();
    const presigned_url_expires_in = Number.parseInt(
      this.configService.get<string>('AWS_UPLOAD_FILE_EXPIRY') || '3600',
      10
    );
    return {
      pathway_upload_path,
      presigned_url_expires_in,
      image_mime_type: 'image/jpeg, image/jpg, image/png, image/svg+xml',
      image_filesize: 5, // MB, same as pathway image limit
    };
  }

  /**
   * Get presigned URL for pathway image upload. Client sends only the image file name (e.g. file_1771313851464_f195e1.png).
   * Backend builds full S3 key from PATHWAY_STORAGE_KEY_PREFIX env (e.g. pathway-images/pathway/files) + filename.
   * Validates contentType against allowed image MIME types and caps sizeLimit at config max.
   */
  async getPresignedUploadUrl(
    key: string,
    contentType: string,
    expiresIn?: number,
    sizeLimit?: number
  ): Promise<{ url: string; fields: Record<string, string>; fileUrl: string }> {
    const config = this.getPathwayConfig();
    const allowedMimeTypes = config.image_mime_type.split(',').map((s) => s.trim().toLowerCase());
    const contentTypeLower = (contentType || '').trim().toLowerCase();
    if (!allowedMimeTypes.includes(contentTypeLower)) {
      throw new BadRequestException(
        `contentType must be one of: ${config.image_mime_type}. Received: ${contentType || '(empty)'}`
      );
    }
    const maxSizeBytes = config.image_filesize * 1024 * 1024;
    const cappedSizeLimit = sizeLimit == null ? maxSizeBytes : Math.min(sizeLimit, maxSizeBytes);

    const prefix = this.getPathwayStoragePrefix();
    const fileName = (key || '').trim();
    if (!fileName) {
      throw new BadRequestException('Key (file name) is required');
    }
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      throw new BadRequestException('Key must be a file name only (no path or path traversal). Example: file_1771313851464_f195e1.png');
    }
    const fullKey = prefix ? `${prefix}/${fileName}` : fileName;
    const { url, fields } = await this.s3StorageProvider.getPresignedPostForKey(fullKey, contentType, {
      expiresIn,
      sizeLimit: cappedSizeLimit,
    });
    const fileUrl = this.s3StorageProvider.getUrl(fullKey);
    return { url, fields, fileUrl };
  }

  /**
   * Delete a file from pathway S3 storage by URL or key (like LMS DELETE /storage/files?key=...).
   * Key/URL must be under PATHWAY_STORAGE_KEY_PREFIX. Logs the deletion.
   *
   * URL support: Only AWS S3 virtual-hosted-style URLs are supported:
   * https://bucket.s3.region.amazonaws.com/key
   * Path-style URLs (https://s3.region.amazonaws.com/bucket/key) or custom S3-compatible
   * endpoints (e.g. MinIO) may not parse correctly and can cause deletion failures.
   */
  async deletePathwayStorageFile(keyOrUrl: string, response: Response): Promise<Response> {
    const apiId = APIID.PATHWAY_STORAGE_DELETE;
    const prefix = this.getPathwayStoragePrefix();
    const prefixWithSlash = prefix ? `${prefix}/` : '';
    let s3Key: string;
    if (keyOrUrl.startsWith('http://') || keyOrUrl.startsWith('https://')) {
      const extracted = this.extractS3KeyFromUrl(keyOrUrl);
      if (!extracted) {
        return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, 'Invalid file URL', HttpStatus.BAD_REQUEST);
      }
      s3Key = extracted;
    } else {
      s3Key = this.normalizePathKey(keyOrUrl);
    }
    if (!prefixWithSlash || !s3Key.startsWith(prefixWithSlash)) {
      return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, `File key must be a file under pathway storage prefix (${prefix}/), not the prefix itself`, HttpStatus.BAD_REQUEST);
    }
    try {
      await this.s3StorageProvider.delete(s3Key);
      return APIResponse.success(response, apiId, { deleted: true, key: s3Key }, HttpStatus.OK, 'File deleted from storage');
    } catch (error) {
      this.logger.warn(`Pathway storage delete failed: key=${s3Key}, error=${error instanceof Error ? error.message : 'Unknown'}`);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, 'Failed to delete file from storage', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Extract S3 object key from a virtual-hosted-style S3 URL.
   * Supported format: https://bucket.s3.region.amazonaws.com/key (pathname is the key).
   * Path-style or custom S3-compatible endpoints are not supported.
   */
  private extractS3KeyFromUrl(url: string): string | null {
    if (!url) {
      return null;
    }

    try {
      const urlObj = new URL(url);
      // Remove leading slash from pathname
      const key = urlObj.pathname.replace(/^\//, '');
      return key || null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to extract S3 key from URL: ${url}. ${message}`);
      return null;
    }
  }

  /**
   * Delete image from S3 if URL exists
   */
  private async deleteImageFromS3(imageUrl: string | null): Promise<void> {
    if (!imageUrl) {
      return;
    }

    try {
      const s3Key = this.extractS3KeyFromUrl(imageUrl);
      if (s3Key) {
        await this.s3StorageProvider.delete(s3Key);
      }
    } catch (error) {
      // Log error but don't fail the request if deletion fails
      this.logger.warn(`Failed to delete image from S3: ${imageUrl}, error: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Validate tag IDs exist in tags table
   * Optimized: Single batch query to check all tag IDs at once
   * Returns invalid tag IDs if any are found
   */
  private async validateTagIds(
    tagIds: string[]
  ): Promise<{ isValid: boolean; invalidTagIds: string[] }> {
    if (!tagIds || tagIds.length === 0) {
      return { isValid: true, invalidTagIds: [] }; // Empty array is valid
    }

    // Remove duplicates
    const uniqueTagIds = [...new Set(tagIds)];

    // OPTIMIZED: Single query to check all tag IDs at once (no N+1)
    const existingTags = await this.tagRepository.find({
      where: { id: In(uniqueTagIds) },
      select: ['id'],
    });

    // OPTIMIZED: Use Set for O(1) lookup instead of O(n) array.includes()
    const existingTagIds = new Set(existingTags.map((tag) => tag.id));
    const invalidTagIds = uniqueTagIds.filter((id) => !existingTagIds.has(id));

    return {
      isValid: invalidTagIds.length === 0,
      invalidTagIds: invalidTagIds,
    };
  }

  /**
   * Fetch tag details for given tag IDs
   * Optimized: Single batch query to fetch all tags at once (no N+1)
   */
  private async fetchTagDetails(
    tagIds: string[]
  ): Promise<Array<{ id: string; name: string }>> {
    if (!tagIds || tagIds.length === 0) {
      return [];
    }

    // Remove duplicates and filter out null/undefined
    const uniqueTagIds = [...new Set(tagIds.filter(Boolean))];

    if (uniqueTagIds.length === 0) {
      return [];
    }

    // OPTIMIZED: Single query to fetch all tag details at once (no N+1)
    const tags = await this.tagRepository.find({
      where: { id: In(uniqueTagIds) },
      select: ['id', 'name', 'alias'],
    });

    return tags.map((tag) => ({
      id: tag.id,
      name: tag.name,
      alias: tag.alias,
    }));
  }

  /**
   * True if any other VOLUNTEER pathway of the same subtype has an application
   * window overlapping [openingDate, closingDate] — compares full ranges (not just
   * "is anything currently open") so overlaps are caught whether the conflicting
   * window is in the future or already backdated. NULL opening/closing bounds are
   * treated as open-ended (no lower/upper bound).
   */
  private async hasSubtypeWindowConflict(
    tenantId: string,
    subtype: string,
    openingDate: string | Date | null | undefined,
    closingDate: string | Date | null | undefined,
    excludePathwayId: string | null = null
  ): Promise<boolean> {
    const conflict = await this.pathwayRepository
      .createQueryBuilder("pathway")
      .where('pathway."tenantId" = :swcTenantId', { swcTenantId: tenantId })
      .andWhere("pathway.type = :swcType", { swcType: PathwayType.VOLUNTEER })
      .andWhere("pathway.subtype = :swcSubtype", { swcSubtype: subtype })
      .andWhere("pathway.is_active = true")
      .andWhere(
        "(:swcExcludeId::uuid IS NULL OR pathway.id != :swcExcludeId)",
        {
          swcExcludeId: excludePathwayId,
        }
      )
      .andWhere(
        "(pathway.application_closing_date IS NULL OR :swcNewOpening::timestamptz IS NULL OR :swcNewOpening::timestamptz <= pathway.application_closing_date)",
        { swcNewOpening: openingDate ?? null }
      )
      .andWhere(
        "(:swcNewClosing::timestamptz IS NULL OR pathway.application_opening_date IS NULL OR pathway.application_opening_date <= :swcNewClosing::timestamptz)",
        { swcNewClosing: closingDate ?? null }
      )
      .select(["pathway.id"])
      .getOne();

    return !!conflict;
  }

  /**
   * Create a new pathway
   * Optimized: Single query with conflict check and batch tag validation
   */
  async create(
    createPathwayDto: CreatePathwayDto,
    userId: string | null,
    tenantId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_CREATE;
    try {
      // Auto-generate key from name if not provided (keys stay unique across tenants: the column is unique)
      let key = createPathwayDto.key;
      if (!key) {
        key = await this.generateUniqueKey(createPathwayDto.name);
      }

      // Check if an active pathway with same name (case-insensitive) already exists in this tenant
      const activePathwayWithName = await this.pathwayRepository.findOne({
        where: {
          tenantId,
          name: ILike(createPathwayDto.name),
          is_active: true,
        },
        select: ['id'],
      });

      if (activePathwayWithName) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.CONFLICT,
          "An active pathway with this name already exists",
          HttpStatus.CONFLICT
        );

      }
      // Check if pathway with same key already exists
      const existingPathway = await this.pathwayRepository.findOne({
        where: { key },
        select: ['id', 'key'],
      });

      if (existingPathway) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.CONFLICT,
          API_RESPONSES.PATHWAY_KEY_EXISTS,
          HttpStatus.CONFLICT
        );
      }

      // Validate tags if provided
      if (createPathwayDto.tags && createPathwayDto.tags.length > 0) {
        const validation = await this.validateTagIds(createPathwayDto.tags);
        if (!validation.isValid) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            `${API_RESPONSES.INVALID_TAG_IDS}: ${validation.invalidTagIds.join(
              ', '
            )}`,
            HttpStatus.BAD_REQUEST
          );
        }
      }

      // Block creating a new pathway of a given VOLUNTEER subtype (e.g. CAL) whose
      // application window overlaps another pathway of the same subtype, so two
      // application windows for the same subtype can never overlap.
      if (
        (createPathwayDto.type ?? PathwayType.STANDARD) === PathwayType.VOLUNTEER &&
        createPathwayDto.subtype &&
        (createPathwayDto.is_active ?? true)
      ) {
        const hasConflict = await this.hasSubtypeWindowConflict(
          tenantId,
          createPathwayDto.subtype,
          createPathwayDto.application_opening_date,
          createPathwayDto.application_closing_date
        );

        if (hasConflict) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.CONFLICT,
            API_RESPONSES.PATHWAY_SUBTYPE_APPLICATION_OPEN_CONFLICT,
            HttpStatus.CONFLICT
          );
        }
      }

      // 3. Handle auto-increment for display_order with retry logic for TOCTOU race conditions
      const MAX_RETRIES = 3;
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          let displayOrder = createPathwayDto.display_order;

          // Fetch the tenant's current max display_order for auto-increment or conflict resolution
          const maxOrderResult = await this.pathwayRepository
            .createQueryBuilder('pathway')
            .select('MAX(pathway.display_order)', 'max')
            .where('pathway."tenantId" = :tenantId', { tenantId })
            .getRawOne();
          const maxOrder = Number(maxOrderResult?.max || 0);

          if (
            displayOrder === 0 ||
            displayOrder === undefined ||
            displayOrder === null
          ) {
            // If 0, null, or undefined, always use max + 1
            displayOrder = maxOrder + 1;
          } else {
            // If a specific order is requested (> 0), check if it's already taken
            const orderConflict = await this.pathwayRepository.findOne({
              where: { tenantId, display_order: displayOrder },
              select: ['id'],
            });

            if (orderConflict) {
              // If taken, fallback to max + 1
              this.logger.debug(
                `Display order ${displayOrder} is taken. Falling back to ${maxOrder + 1
                }`
              );
              displayOrder = maxOrder + 1;
            }
          }

          let imageUrl: string | null = null;
          const dtoImageUrl = createPathwayDto.image_url;
          if (
            dtoImageUrl &&
            typeof dtoImageUrl === 'string' &&
            dtoImageUrl.trim() !== ''
          ) {
            imageUrl = dtoImageUrl.trim();
          }

          const effectiveType = createPathwayDto.type ?? PathwayType.STANDARD;
          const isVolunteer = effectiveType === PathwayType.VOLUNTEER;

          if (
            isVolunteer &&
            createPathwayDto.application_opening_date &&
            createPathwayDto.application_closing_date &&
            new Date(createPathwayDto.application_closing_date) < new Date(createPathwayDto.application_opening_date)
          ) {
            return APIResponse.error(
              response, apiId, API_RESPONSES.BAD_REQUEST,
              'application_closing_date must be on or after application_opening_date', HttpStatus.BAD_REQUEST
            );
          }

          const pathwayData = {
            ...createPathwayDto,
            key: key,
            display_order: displayOrder,
            is_active: createPathwayDto.is_active ?? true,
            tags:
              createPathwayDto.tags && createPathwayDto.tags.length > 0
                ? createPathwayDto.tags
                : [],
            image_url: imageUrl,
            type: effectiveType,
            allow_multiple_active: createPathwayDto.allow_multiple_active ?? isVolunteer,
            subtype: isVolunteer ? (createPathwayDto.subtype ?? null) : null,
            volunteer_valid_until: isVolunteer ? (createPathwayDto.volunteer_valid_until ?? null) : null,
            application_opening_date: isVolunteer ? (createPathwayDto.application_opening_date ?? null) : null,
            application_closing_date: isVolunteer ? (createPathwayDto.application_closing_date ?? null) : null,
            notification_date: createPathwayDto.notification_date ?? null,
            tenantId,
            created_by: userId,
            updated_by: userId,
          };

          const pathway = this.pathwayRepository.create(pathwayData);
          const savedPathway = await this.pathwayRepository.save(pathway);

          // OPTIMIZED: Fetch tag details in a single batch query (no N+1)
          const savedData = savedPathway as any;
          const tagIds = savedData.tags || [];
          const tagDetails = await this.fetchTagDetails(tagIds);

          // Return all fields with tags (id and name) instead of tag_ids
          const result = {
            id: savedData.id,
            key: savedData.key,
            name: savedData.name,
            description: savedData.description,
            tags: tagDetails,
            display_order: savedData.display_order,
            is_active: savedData.is_active,
            image_url: savedData.image_url,
            type: savedData.type,
            allow_multiple_active: savedData.allow_multiple_active,
            subtype: savedData.subtype ?? null,
            volunteer_valid_until: savedData.volunteer_valid_until ?? null,
            application_opening_date: savedData.application_opening_date ?? null,
            application_closing_date: savedData.application_closing_date ?? null,
            notification_date: savedData.notification_date ?? null,
            created_at: savedData.created_at,
          };

          // Invalidate pathway list cache after successful creation
          try {
            await this.cacheService.delByPattern('pathway:list:*');
            this.logger.debug('Invalidated pathway list cache after creation');
          } catch (cacheError: any) {
            this.logger.warn(
              `Failed to invalidate pathway list cache: ${cacheError?.message || cacheError
              }`
            );
          }

          return APIResponse.success(
            response,
            apiId,
            result,
            HttpStatus.CREATED,
            API_RESPONSES.PATHWAY_CREATED_SUCCESSFULLY
          );
        } catch (error) {
          // If it's a unique constraint violation on display_order, retry
          const isDisplayOrderConflict =
            error.code === '23505' &&
            (error.detail?.includes('display_order') ||
              error.constraint?.includes('display_order'));

          if (isDisplayOrderConflict && attempt < MAX_RETRIES) {
            this.logger.warn(
              `Display order conflict occurred (TOCTOU race). Attempt ${attempt} failed. Retrying...`
            );
            // Optionally add a small delay here if needed, but usually just re-fetching max is enough
            continue;
          }

          // If it's not a display_order conflict or we've exhausted retries, let the outer catch handle it
          throw error;
        }
      }

      // This part should theoretically not be reached if MAX_RETRIES is handled correctly inside the loop
      throw new Error('Failed to create pathway after multiple retry attempts');
    } catch (error) {
      // Handle unique constraint violation
      if (error.code === '23505') {
        // If it's a display order conflict
        if (
          error.detail?.includes('display_order') ||
          error.constraint?.includes('display_order')
        ) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.CONFLICT,
            'Display order must be unique. Please try again or use 0 for auto-assignment.',
            HttpStatus.CONFLICT
          );
        }

        // Default to key/name conflict
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.CONFLICT,
          API_RESPONSES.PATHWAY_KEY_EXISTS,
          HttpStatus.CONFLICT
        );
      }

      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error creating pathway: ${errorMessage}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Generate a stable cache key for pathway list (tenantId + organisationId + normalized list params).
   */
  private generatePathwayListCacheKey(
    tenantId: string,
    organisationId: string,
    listPathwayDto: ListPathwayDto
  ): string {
    const requestedLimit = listPathwayDto.limit ?? 10;
    const limit = Math.min(requestedLimit, MAX_PAGINATION_LIMIT);
    const offset = listPathwayDto.offset ?? 0;
    const filters = (listPathwayDto as any).filters || {};
    const cacheKeyObject = {
      // v2: lists are scoped to the tenant; lists cached before that (every tenant's paths) are not reused
      v: 2,
      tenantId,
      organisationId,
      filters: Object.keys(filters).sort().reduce((acc: any, k) => {
        acc[k] = (filters as any)[k];
        return acc;
      }, {}),
      limit,
      offset,
    };
    const sortedKeys = Object.keys(cacheKeyObject).sort();
    const sortedObject: any = {};
    for (const key of sortedKeys) {
      sortedObject[key] = cacheKeyObject[key as keyof typeof cacheKeyObject];
    }
    const keyString = JSON.stringify(sortedObject);
    const hash = crypto.createHash('sha256').update(keyString).digest('hex');
    return `pathway:list:${hash}`;
  }

  /**
   * List pathways with optional filter and pagination
   * Optimized: Single query with findAndCount for efficient pagination
   * Includes video and resource counts from LMS service
   */
  async list(
    listPathwayDto: ListPathwayDto,
    tenantId: string,
    organisationId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_LIST;
    const pathwayListCacheTtl = parseInt(
      this.configService.get('PATHWAY_LIST_CACHE_TTL_SECONDS') || '1800',
      10
    );
    try {
      const cacheKey = this.generatePathwayListCacheKey(tenantId, organisationId, listPathwayDto);
      // computedStatus ('completed'/'expired') is evaluated against CURRENT_TIMESTAMP, so a
      // cached result can go stale the moment a pathway crosses that time boundary — bypass
      // caching entirely for this filter rather than serving a time-sensitive stale list.
      const bypassCache = !!(listPathwayDto as any).filters?.computedStatus;
      let cachedResult: { count: number; limit: number; offset: number; items: any[] } | null = null;
      if (!bypassCache) {
        try {
          cachedResult = await this.cacheService.get<{ count: number; limit: number; offset: number; items: any[] }>(cacheKey);
        } catch (cacheReadError: any) {
          this.logger.warn(
            `Pathway list cache read failed, falling through to DB: ${cacheReadError?.message || cacheReadError}`
          );
        }
      }
      if (cachedResult) {
        this.logger.debug(`Cache HIT for pathway list: ${cacheKey}`);
        // Cached items store tag_ids only; resolve tag names on hit so renames/archives are fresh
        const allTagIds = new Set<string>();
        (cachedResult.items || []).forEach((item: any) => {
          const ids = item.tag_ids ?? (item.tags || []).map((t: any) => t?.id ?? t);
          ids.forEach((tagId: string) => {
            if (tagId) allTagIds.add(tagId);
          });
        });
        const tagDetailsMap = new Map<string, { id: string; name: string }>();
        if (allTagIds.size > 0) {
          const tagDetails = await this.fetchTagDetails(Array.from(allTagIds));
          tagDetails.forEach((tag) => tagDetailsMap.set(tag.id, tag));
        }
        // Cached items do not include video_count, resource_count, total_items; fetch from LMS
        const pathwayIds = (cachedResult.items || [])
          .filter((item: any) => item?.id != null && typeof item.id === 'string')
          .map((item: any) => item.id);
        const MAX_BATCH_SIZE = 100;
        const countsMap = new Map<string, { videoCount: number; resourceCount: number; totalItems: number }>();
        for (let i = 0; i < pathwayIds.length; i += MAX_BATCH_SIZE) {
          const chunk = pathwayIds.slice(i, i + MAX_BATCH_SIZE);
          const chunkMap = await this.lmsClientService.getBatchCounts(
            chunk,
            tenantId,
            organisationId
          );
          chunkMap.forEach((counts, id) => countsMap.set(id, counts));
        }
        const itemsWithCountsAndTags = cachedResult.items.map((item: any) => {
          const counts = countsMap.get(item.id);
          const tagIds = item.tag_ids ?? (item.tags || []).map((t: any) => t?.id ?? t);
          const tags = tagIds
            .map((tagId: string) => tagDetailsMap.get(tagId))
            .filter((t) => t !== undefined);
          return {
            id: item.id,
            key: item.key,
            name: item.name,
            description: item.description,
            tags,
            display_order: item.display_order,
            is_active: item.is_active,
            image_url: item.image_url,
            type: item.type,
            allow_multiple_active: item.allow_multiple_active,
            subtype: item.subtype ?? null,
            volunteer_valid_until: item.volunteer_valid_until ?? null,
            application_opening_date: item.application_opening_date ?? null,
            application_closing_date: item.application_closing_date ?? null,
            notification_date: item.notification_date ?? null,
            created_at: item.created_at,
            video_count: counts?.videoCount ?? 0,
            resource_count: counts?.resourceCount ?? 0,
            total_items: (counts as any)?.totalItems ?? 0,
          };
        });
        const resultFromCache = {
          count: cachedResult.count,
          limit: cachedResult.limit,
          offset: cachedResult.offset,
          items: itemsWithCountsAndTags,
        };
        return APIResponse.success(
          response,
          apiId,
          resultFromCache,
          HttpStatus.OK,
          API_RESPONSES.PATHWAY_LIST_SUCCESS
        );
      }
      this.logger.debug(`Cache MISS for pathway list: ${cacheKey}`);

      // Set pagination defaults with safeguard to prevent unbounded queries
      // Defense in depth: cap limit even if validation is bypassed
      const requestedLimit = listPathwayDto.limit ?? 10;
      const limit = Math.min(requestedLimit, MAX_PAGINATION_LIMIT);
      const offset = listPathwayDto.offset ?? 0;

      // Extract filters from nested object
      const filters = (listPathwayDto as any).filters || {};

      // Check if we need QueryBuilder for text search (name or description)
      const needsTextSearch = !!(filters.name || filters.description);
      let items: any[];
      let totalCount: number;

      if (needsTextSearch) {
        // Use QueryBuilder for ILIKE queries (optimized for text search)
        const queryBuilder = this.pathwayRepository.createQueryBuilder("pathway");

        // Only the request tenant's pathways
        queryBuilder.where('pathway."tenantId" = :tenantId', { tenantId });

        // Apply filters
        if (filters.id) {
          queryBuilder.andWhere("pathway.id = :id", { id: filters.id });
        }
        if (filters.name) {
          queryBuilder.andWhere("pathway.name ILIKE :name", { name: `%${filters.name}%` });
        }
        if (filters.description) {
          queryBuilder.andWhere("pathway.description ILIKE :description", { description: `%${filters.description}%` });
        }
        if (filters.isActive !== undefined) {
          queryBuilder.andWhere("pathway.is_active = :isActive", { isActive: filters.isActive });
        }
        if (filters.type) {
          queryBuilder.andWhere("pathway.type = :type", { type: filters.type });
        }
        if (filters.subtype) {
          queryBuilder.andWhere("pathway.subtype = :subtype", { subtype: filters.subtype });
        }
        if (filters.applicationYear) {
          queryBuilder.andWhere(
            "EXTRACT(YEAR FROM pathway.application_opening_date) = :applicationYear",
            { applicationYear: Number(filters.applicationYear) }
          );
        }
        if (filters.computedStatus === 'completed') {
          queryBuilder.andWhere(
            "pathway.application_closing_date IS NOT NULL AND pathway.application_closing_date <= CURRENT_TIMESTAMP"
          );
        } else if (filters.computedStatus === 'expired') {
          queryBuilder.andWhere(
            "pathway.volunteer_valid_until IS NOT NULL AND pathway.volunteer_valid_until <= CURRENT_TIMESTAMP"
          );
        }

        // Apply ordering
        queryBuilder.orderBy("pathway.display_order", "ASC");
        queryBuilder.addOrderBy("pathway.created_at", "DESC");

        // Apply pagination
        queryBuilder.skip(offset).take(limit);

        // Execute query
        [items, totalCount] = await queryBuilder.getManyAndCount();
      } else {
        // Use findAndCount for simple filters (more efficient when no text search); only the request tenant's pathways
        const whereCondition: any = { tenantId };
        if (filters.id) {
          whereCondition.id = filters.id;
        }
        if (filters.isActive !== undefined) {
          whereCondition.is_active = filters.isActive;
        }
        if (filters.type) {
          whereCondition.type = filters.type;
        }
        if (filters.subtype) {
          whereCondition.subtype = filters.subtype;
        }
        if (filters.applicationYear) {
          whereCondition.application_opening_date = Raw(
            alias => `EXTRACT(YEAR FROM ${alias}) = :year`,
            { year: Number(filters.applicationYear) }
          );
        }
        if (filters.computedStatus === 'completed') {
          whereCondition.application_closing_date = Raw(
            alias => `${alias} IS NOT NULL AND ${alias} <= CURRENT_TIMESTAMP`
          );
        } else if (filters.computedStatus === 'expired') {
          whereCondition.volunteer_valid_until = Raw(
            alias => `${alias} IS NOT NULL AND ${alias} <= CURRENT_TIMESTAMP`
          );
        }

        // OPTIMIZED: Single query with count and data using findAndCount
        // This performs both COUNT and SELECT in an optimized way
        // Using indexed columns (is_active, display_order) for performance
        [items, totalCount] = await this.pathwayRepository.findAndCount({
          where: whereCondition,
          order: {
            display_order: "ASC",
            created_at: "DESC",
          },
          take: limit,
          skip: offset,
        });
      }

      // OPTIMIZED: Collect all unique tag IDs from all pathways in one pass
      const allTagIds = new Set<string>();
      items.forEach((item: any) => {
        if (item.tags && Array.isArray(item.tags)) {
          item.tags.forEach((tagId: string) => {
            if (tagId) allTagIds.add(tagId);
          });
        }
      });

      // OPTIMIZED: Fetch all tag details in a single batch query (no N+1)
      const tagDetailsMap = new Map<string, { id: string; name: string }>();
      if (allTagIds.size > 0) {
        const tagDetails = await this.fetchTagDetails(Array.from(allTagIds));
        tagDetails.forEach((tag) => {
          tagDetailsMap.set(tag.id, tag);
        });
      }

      // OPTIMIZED: Batch fetch video and resource counts for all pathways
      // SAFETY: Validate items array and extract IDs safely
      const pathwayIds = items
        .filter((item: any) => item?.id != null && typeof item.id === 'string')
        .map((item: any) => item.id);

      const MAX_BATCH_SIZE = 100;
      const countsMap = new Map<string, { videoCount: number; resourceCount: number; totalItems: number }>();
      for (let i = 0; i < pathwayIds.length; i += MAX_BATCH_SIZE) {
        const chunk = pathwayIds.slice(i, i + MAX_BATCH_SIZE);
        const chunkMap = await this.lmsClientService.getBatchCounts(
          chunk,
          tenantId,
          organisationId
        );
        chunkMap.forEach((counts, id) => countsMap.set(id, counts));
      }

      // Transform items to include only tags with names (no tag_ids) and counts
      const transformedItems = items.map((item: any) => {
        const tagIds = item.tags || [];
        const tags = tagIds
          .map((tagId: string) => tagDetailsMap.get(tagId))
          .filter((tag) => tag !== undefined); // Filter out any tags that weren't found

        const counts = countsMap.get(item.id);
        const videoCount = counts?.videoCount ?? 0;
        const resourceCount = counts?.resourceCount ?? 0;
        const totalItems = (counts as any)?.totalItems ?? 0;

        return {
          id: item.id,
          key: item.key,
          name: item.name,
          description: item.description,
          tags: tags,
          display_order: item.display_order,
          is_active: item.is_active,
          image_url: item.image_url,
          type: item.type,
          allow_multiple_active: item.allow_multiple_active,
          subtype: item.subtype ?? null,
          volunteer_valid_until: item.volunteer_valid_until ?? null,
          application_opening_date: item.application_opening_date ?? null,
          application_closing_date: item.application_closing_date ?? null,
          notification_date: item.notification_date ?? null,
          created_at: item.created_at,
          video_count: videoCount,
          resource_count: resourceCount,
          total_items: totalItems,
        };
      });

      // Return paginated result; count = total count of records (for pagination)
      const result = {
        count: totalCount,
        limit: limit,
        offset: offset,
        items: transformedItems,
      };

      // Cache list response: tag_ids only (resolve names on hit to avoid stale tag data), no video/resource counts
      try {
        const resultForCache = {
          count: totalCount,
          limit: limit,
          offset: offset,
          items: transformedItems.map(({ video_count, resource_count, total_items, tags, ...item }) => ({
            ...item,
            tag_ids: (tags || []).map((t: { id: string }) => t.id),
          })),
        };
        if (!bypassCache) {
          await this.cacheService.set(cacheKey, resultForCache, pathwayListCacheTtl);
        }
      } catch (cacheError: any) {
        this.logger.warn(
          `Failed to cache pathway list result: ${cacheError?.message || cacheError}`
        );
      }

      return APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.PATHWAY_LIST_SUCCESS
      );
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error listing pathways: ${errorMessage}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Get pathway by ID
   * Optimized: Single query with proper error handling
   */
  async findOne(id: string, tenantId: string, response: Response): Promise<Response> {
    const apiId = APIID.PATHWAY_GET;
    try {
      // Validate UUID format
      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(id)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.UUID_VALIDATION,
          HttpStatus.BAD_REQUEST
        );
      }

      // Single query to fetch pathway (another tenant's pathway is not found)
      const pathway = await this.pathwayRepository.findOne({
        where: { id, tenantId },
      });

      if (!pathway) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.PATHWAY_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      // OPTIMIZED: Fetch tag details in a single batch query (no N+1)
      const pathwayData = pathway as any;
      const tagIds = pathwayData.tags || [];
      const tagDetails = await this.fetchTagDetails(tagIds);

      // Transform to return tags and image_url (S3 link)
      const result = {
        id: pathwayData.id,
        key: pathwayData.key,
        name: pathwayData.name,
        description: pathwayData.description,
        tags: tagDetails,
        display_order: pathwayData.display_order,
        is_active: pathwayData.is_active,
        image_url: pathwayData.image_url,
        type: pathwayData.type,
        allow_multiple_active: pathwayData.allow_multiple_active,
        subtype: pathwayData.subtype ?? null,
        volunteer_valid_until: pathwayData.volunteer_valid_until ?? null,
        application_opening_date: pathwayData.application_opening_date ?? null,
        application_closing_date: pathwayData.application_closing_date ?? null,
        notification_date: pathwayData.notification_date ?? null,
        created_at: pathwayData.created_at,
      };

      return APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.PATHWAY_GET_SUCCESS
      );
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error fetching pathway: ${errorMessage}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Update pathway by ID
   * Optimized: Use repository.update() for partial updates instead of findOne + save
   */
  async update(
    id: string,
    updatePathwayDto: UpdatePathwayDto,
    userId: string | null,
    tenantId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_UPDATE;
    try {
      // Validate UUID format
      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(id)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.UUID_VALIDATION,
          HttpStatus.BAD_REQUEST
        );
      }

      // Check if pathway exists in this tenant and get existing image_url for deletion
      const existingPathway = await this.pathwayRepository.findOne({
        where: { id, tenantId },
      });

      if (!existingPathway) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.PATHWAY_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      const oldImageUrl = existingPathway.image_url;

      // Validate tags if provided in update
      if (updatePathwayDto.tags !== undefined && updatePathwayDto.tags !== null) {
        if (Array.isArray(updatePathwayDto.tags) && updatePathwayDto.tags.length > 0) {
          const validation = await this.validateTagIds(updatePathwayDto.tags);
          if (!validation.isValid) {
            return APIResponse.error(
              response,
              apiId,
              API_RESPONSES.BAD_REQUEST,
              `${API_RESPONSES.INVALID_TAG_IDS
              }: ${validation.invalidTagIds.join(', ')}`,
              HttpStatus.BAD_REQUEST
            );
          }
        }
      }

      let newImageUrl: string | null = null;
      let clearImage = false;
      if (updatePathwayDto.image_url !== undefined) {
        const dtoImageUrl = updatePathwayDto.image_url;
        if (dtoImageUrl === null || (typeof dtoImageUrl === 'string' && dtoImageUrl.trim() === '')) {
          clearImage = true;
          if (oldImageUrl) {
            await this.deleteImageFromS3(oldImageUrl);
          }
        } else if (typeof dtoImageUrl === 'string' && dtoImageUrl.trim() !== '') {
          newImageUrl = dtoImageUrl.trim();
          if (oldImageUrl && oldImageUrl !== dtoImageUrl.trim()) {
            await this.deleteImageFromS3(oldImageUrl);
          }
        }
      }

      // Prepare update data - filter out undefined values and map tags correctly
      // TypeORM update() doesn't handle undefined values, so we need to filter them
      // Tags stored as PostgreSQL text[] array: {tag_id1,tag_id2}
      const updateData: any = {};

      if (updatePathwayDto.name !== undefined) {
        // Check if an active pathway with same name (case-insensitive) already exists, excluding current pathway
        const activePathwayWithName = await this.pathwayRepository.findOne({
          where: {
            tenantId,
            name: ILike(updatePathwayDto.name),
            is_active: true,
            id: Not(id),
          },
          select: ['id'],
        });

        if (activePathwayWithName) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.CONFLICT,
            "An active pathway with this name already exists",
            HttpStatus.CONFLICT
          );
        }
        updateData.name = updatePathwayDto.name;
      }
      if (updatePathwayDto.description !== undefined) {
        updateData.description = updatePathwayDto.description;
      }
      // Guard against null: only update if tags is explicitly provided (array or empty array)
      if (updatePathwayDto.tags !== undefined && updatePathwayDto.tags !== null) {
        // Store as PostgreSQL text[] array
        // Empty array is valid, so we allow it
        updateData.tags = Array.isArray(updatePathwayDto.tags) ? updatePathwayDto.tags : [];
      }
      if (updatePathwayDto.display_order !== undefined) {
        updateData.display_order = updatePathwayDto.display_order;
      }
      if (updatePathwayDto.is_active !== undefined) {
        updateData.is_active = updatePathwayDto.is_active;
      }
      if (updatePathwayDto.notification_date !== undefined) {
        updateData.notification_date = updatePathwayDto.notification_date ?? null;
      }
      if (updatePathwayDto.type !== undefined) {
        updateData.type = updatePathwayDto.type;
      }
      if (updatePathwayDto.allow_multiple_active !== undefined) {
        updateData.allow_multiple_active = updatePathwayDto.allow_multiple_active;
      }

      // Date/volunteer fields only apply to VOLUNTEER pathways.
      // Effective type = incoming type change (if any) else existing type.
      const effectiveType = updatePathwayDto.type ?? existingPathway.type;
      const isVolunteer = effectiveType === PathwayType.VOLUNTEER;

      if (isVolunteer) {
        // Cross-field date validation: closing must not be before opening
        const openingDate = updatePathwayDto.application_opening_date ?? existingPathway.application_opening_date;
        const closingDate = updatePathwayDto.application_closing_date ?? existingPathway.application_closing_date;
        if (openingDate && closingDate && new Date(closingDate) < new Date(openingDate)) {
          return APIResponse.error(
            response, apiId, API_RESPONSES.BAD_REQUEST,
            'application_closing_date must be on or after application_opening_date', HttpStatus.BAD_REQUEST
          );
        }

        // Same overlap invariant as create(): this subtype's application window
        // must not overlap another pathway of the same subtype's window.
        const effectiveSubtype =
          updatePathwayDto.subtype !== undefined
            ? updatePathwayDto.subtype
            : existingPathway.subtype;
        const effectiveIsActive = updatePathwayDto.is_active ?? existingPathway.is_active;
        if (effectiveSubtype && effectiveIsActive) {
          const hasConflict = await this.hasSubtypeWindowConflict(
            tenantId,
            effectiveSubtype,
            openingDate,
            closingDate,
            id
          );

          if (hasConflict) {
            return APIResponse.error(
              response, apiId, API_RESPONSES.CONFLICT,
              API_RESPONSES.PATHWAY_SUBTYPE_APPLICATION_OPEN_CONFLICT,
              HttpStatus.CONFLICT
            );
          }
        }

        if (updatePathwayDto.subtype !== undefined) {
          updateData.subtype = updatePathwayDto.subtype ?? null;
        }
        if (updatePathwayDto.volunteer_valid_until !== undefined) {
          updateData.volunteer_valid_until = updatePathwayDto.volunteer_valid_until ?? null;
        }
        if (updatePathwayDto.application_opening_date !== undefined) {
          updateData.application_opening_date = updatePathwayDto.application_opening_date ?? null;
        }
        if (updatePathwayDto.application_closing_date !== undefined) {
          updateData.application_closing_date = updatePathwayDto.application_closing_date ?? null;
        }
      } else if (updatePathwayDto.type !== undefined) {
        // Only clear volunteer-specific fields when explicitly transitioning away from VOLUNTEER
        updateData.application_opening_date = null;
        updateData.application_closing_date = null;
        updateData.subtype = null;
        updateData.volunteer_valid_until = null;
      }

      if (clearImage) {
        updateData.image_url = null;
      } else if (newImageUrl !== null) {
        updateData.image_url = newImageUrl;
      }

      // Always set updated_by when updating
      if (userId) {
        updateData.updated_by = userId;
      }

      // Check if there's anything to update
      if (Object.keys(updateData).length === 0) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          'No valid fields provided for update',
          HttpStatus.BAD_REQUEST
        );
      }

      // OPTIMIZED: Use repository.update() for partial updates
      // This is more efficient than findOne + save as it performs a direct UPDATE query
      // updated_at is automatically updated by UpdateDateColumn decorator
      const updateResult = await this.pathwayRepository.update(
        { id, tenantId },
        updateData
      );

      if (!updateResult.affected || updateResult.affected === 0) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.INTERNAL_SERVER_ERROR,
          'Failed to update pathway',
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }

      // Fetch updated pathway for response
      const updatedPathway = await this.pathwayRepository.findOne({
        where: { id, tenantId },
      });

      if (!updatedPathway) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.PATHWAY_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      // OPTIMIZED: Fetch tag details in a single batch query (no N+1)
      const pathwayData = updatedPathway as any;
      const tagIds = pathwayData.tags || [];
      const tagDetails = await this.fetchTagDetails(tagIds);

      // Transform to return tags (id and name) instead of tag_ids
      const result = {
        id: pathwayData.id,
        key: pathwayData.key,
        name: pathwayData.name,
        description: pathwayData.description,
        tags: tagDetails,
        display_order: pathwayData.display_order,
        is_active: pathwayData.is_active,
        image_url: pathwayData.image_url,
        type: pathwayData.type,
        allow_multiple_active: pathwayData.allow_multiple_active,
        subtype: pathwayData.subtype ?? null,
        volunteer_valid_until: pathwayData.volunteer_valid_until ?? null,
        application_opening_date: pathwayData.application_opening_date ?? null,
        application_closing_date: pathwayData.application_closing_date ?? null,
        notification_date: pathwayData.notification_date ?? null,
        created_at: pathwayData.created_at,
      };

      // Invalidate pathway list cache after successful update
      try {
        await this.cacheService.delByPattern('pathway:list:*');
        this.logger.debug('Invalidated pathway list cache after update');
      } catch (cacheError: any) {
        this.logger.warn(
          `Failed to invalidate pathway list cache: ${cacheError?.message || cacheError}`
        );
      }

      return APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.PATHWAY_UPDATED_SUCCESSFULLY
      );
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error updating pathway: ${errorMessage}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Assign / Activate Pathway for User
   * Logic: Require completed_alumni tag → LMS enroll user in all pathway courses → then deactivate existing active pathway and reactivate or create new record.
   */
  async assignPathway(
    assignDto: AssignPathwayDto,
    tenantId: string,
    organisationId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_ASSIGN;
    return this.handlePathwayAssignment(
      assignDto.userId,
      assignDto.pathwayId,
      apiId,
      response,
      tenantId,
      organisationId,
      assignDto.userGoal,
      assignDto.created_by,
      assignDto.updated_by,
    );
  }



  /**
   * Shared internal method for Pathway Assignment and Switching.
   * Branches on pathway type:
   *   STANDARD — deactivate existing active pathway, activate new one (existing behaviour).
   *   VOLUNTEER — eligibility check, no deactivation of other pathways, creates new ACTIVE record.
   */
  private async handlePathwayAssignment(
    userId: string,
    pathwayId: string,
    apiId: string,
    response: Response,
    tenantId: string,
    organisationId: string,
    userGoal?: string,
    created_by?: string,
    updated_by?: string,
  ): Promise<Response> {
    try {
      // 1. Validate user existence and completed_alumni tag
      const user = await this.userRepository.findOne({
        where: { userId },
        select: ['userId', 'auto_tags'],
      });

      if (!user) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, 'User not found', HttpStatus.NOT_FOUND);
      }

      // Required tag is configurable via PATHWAY_ASSIGN_REQUIRED_TAG (empty disables the check)
      if (!hasPathwayRequiredTag((user as any).auto_tags)) {
        return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, API_RESPONSES.PATHWAY_ASSIGN_REQUIRES_COMPLETED_ALUMNI, HttpStatus.BAD_REQUEST);
      }

      // 2. Validate target pathway existence and active status (fetch type + volunteer config)
      const pathway = await this.pathwayRepository.findOne({
        where: { id: pathwayId, tenantId, is_active: true },
        select: ['id', 'type', 'allow_multiple_active', 'subtype', 'volunteer_valid_until', 'key'],
      });

      if (!pathway) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, 'Active pathway not found', HttpStatus.NOT_FOUND);
      }

      const isVolunteer = pathway.type === PathwayType.VOLUNTEER;

      // ── VOLUNTEER PATH ──────────────────────────────────────────────────────
      if (isVolunteer) {
        return this.handleVolunteerAssignment(
          { userId, pathway, userGoal, created_by, updated_by, tenantId, organisationId },
          apiId,
          response
        );
      }

      // ── STANDARD PATH (existing behaviour) ──────────────────────────────────
      let alreadyEnrolledCourseCount = 0;
      const courseIds = await this.lmsClientService.getCourseIdsForPathway(pathwayId, tenantId, organisationId);
      if (courseIds.length > 0) {
        const enrollResult = await this.lmsClientService.enrollUserToCourses(userId, courseIds, tenantId, organisationId);
        if (!enrollResult.success) {
          return APIResponse.error(
            response, apiId, API_RESPONSES.BAD_REQUEST,
            API_RESPONSES.PATHWAY_ASSIGN_LMS_ENROLLMENT_FAILED + (enrollResult.message ? ` ${enrollResult.message}` : ''),
            HttpStatus.BAD_REQUEST
          );
        }
        if (enrollResult.alreadyEnrolledCount) {
          alreadyEnrolledCourseCount = enrollResult.alreadyEnrolledCount;
        }
      }

      const currentActive = await this.userPathwayHistoryRepository.findOne({
        where: { user_id: userId, is_active: true },
      });

      const existingTargetRecord = await this.userPathwayHistoryRepository.findOne({
        where: { user_id: userId, pathway_id: pathwayId },
      });

      if (currentActive?.pathway_id === pathwayId) {
        const result = {
          id: currentActive.id,
          userId,
          previousPathwayId: pathwayId,
          currentPathwayId: pathwayId,
          activatedAt: currentActive.activated_at,
          deactivated_at: null,
          userGoal: currentActive.user_goal,
          created_by: currentActive.created_by,
          updated_by: currentActive.updated_by,
        };
        return APIResponse.success(response, apiId, result, HttpStatus.OK, 'Pathway is already active');
      }

      const timestamp = new Date();
      const previousPathwayId = currentActive ? currentActive.pathway_id : null;
      let activeId = existingTargetRecord ? existingTargetRecord.id : null;

      await this.dataSource.transaction(async (manager) => {
        if (currentActive) {
          await manager.update(UserPathwayHistory, { id: currentActive.id }, {
            is_active: false,
            status: PathwayHistoryStatus.INACTIVE,
            deactivated_at: timestamp,
            updated_by: updated_by || created_by,
          });
        }

        if (existingTargetRecord) {
          await manager.update(UserPathwayHistory, { id: existingTargetRecord.id }, {
            is_active: true,
            status: PathwayHistoryStatus.ACTIVE,
            activated_at: timestamp,
            deactivated_at: null,
            user_goal: userGoal,
            updated_by: created_by,
          });
          activeId = existingTargetRecord.id;
        } else {
          const record = manager.create(UserPathwayHistory, {
            user_id: userId,
            pathway_id: pathwayId,
            is_active: true,
            status: PathwayHistoryStatus.ACTIVE,
            activated_at: timestamp,
            user_goal: userGoal,
            created_by,
            updated_by: created_by,
          });
          const savedRecord = await manager.save(record);
          activeId = savedRecord.id;
        }
      });

      const result = {
        id: activeId,
        userId,
        previousPathwayId,
        currentPathwayId: pathwayId,
        activatedAt: timestamp,
        deactivated_at: currentActive ? timestamp : null,
        userGoal,
        created_by,
        updated_by: created_by,
      };

      let successMessage = currentActive ? API_RESPONSES.PATHWAY_SWITCHED_SUCCESSFULLY : API_RESPONSES.PATHWAY_ASSIGNED_SUCCESSFULLY;
      if (!currentActive && alreadyEnrolledCourseCount > 0) {
        successMessage += ` User was already enrolled in ${alreadyEnrolledCourseCount} course(s).`;
      }

      return APIResponse.success(response, apiId, result, HttpStatus.OK, successMessage);
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error handling pathway assignment: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Handle VOLUNTEER pathway assignment.
   * Rules: eligibility check (ACTIVE same-pathway + COMPLETED same-subtype valid-until), enroll in active batch, create ACTIVE record.
   */
  private async handleVolunteerAssignment(
    opts: {
      userId: string;
      pathway: Pathway;
      userGoal: string | undefined;
      created_by: string | undefined;
      updated_by: string | undefined;
      tenantId: string;
      organisationId: string;
    },
    apiId: string,
    response: Response
  ): Promise<Response> {
    const { userId, pathway, userGoal, created_by, updated_by, tenantId, organisationId } = opts;
    try {
      // 1. Block if user already has an ACTIVE record for this exact pathway (same batch in progress)
      const activeRecord = await this.userPathwayHistoryRepository.findOne({
        where: { user_id: userId, pathway_id: pathway.id, status: PathwayHistoryStatus.ACTIVE },
        select: ['id'],
      });

      if (activeRecord) {
        return APIResponse.error(response, apiId, API_RESPONSES.CONFLICT, API_RESPONSES.VOLUNTEER_PATHWAY_ALREADY_ACTIVE, HttpStatus.CONFLICT);
      }

      // 2. Block if user is a current volunteer for same subtype (COMPLETED + volunteer_valid_until >= NOW())
      //    Single join query — no N+1. Only applies if pathway has a subtype.
      if (pathway.subtype) {
        const isCurrentVolunteer = await this.userPathwayHistoryRepository
          .createQueryBuilder('h')
          .innerJoin('h.pathway', 'pw')
          .where('h.user_id = :userId', { userId })
          .andWhere('h.status = :status', { status: PathwayHistoryStatus.COMPLETED })
          .andWhere('pw.type = :type', { type: PathwayType.VOLUNTEER })
          .andWhere('pw.subtype = :subtype', { subtype: pathway.subtype })
          .andWhere('pw.volunteer_valid_until >= CURRENT_TIMESTAMP')
          .select('h.id')
          .getOne();

        if (isCurrentVolunteer) {
          return APIResponse.error(
            response, apiId, API_RESPONSES.CONFLICT,
            `User is already a current ${pathway.subtype} volunteer. Reapplication allowed after volunteer_valid_until passes.`,
            HttpStatus.CONFLICT
          );
        }
      }

      // 3. Enroll user in all active LMS courses for this pathway (auto-resolve from LMS)
      const resolvedCourseIds = await this.lmsClientService.getActiveCourseIdsForPathway(pathway.id, tenantId, organisationId);
      if (resolvedCourseIds === null) {
        return APIResponse.error(
          response, apiId, API_RESPONSES.LMS_SERVICE_UNAVAILABLE,
          'Could not verify active courses for this pathway in LMS. Please try again.',
          HttpStatus.SERVICE_UNAVAILABLE
        );
      }
      if (resolvedCourseIds.length === 0) {
        return APIResponse.error(
          response, apiId, API_RESPONSES.NOT_FOUND,
          'No active batch course found for this pathway in LMS.',
          HttpStatus.NOT_FOUND
        );
      }
      const enrollResult = await this.lmsClientService.enrollUserToCourses(userId, resolvedCourseIds, tenantId, organisationId);
      if (!enrollResult.success) {
        return APIResponse.error(
          response, apiId, API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.PATHWAY_ASSIGN_LMS_ENROLLMENT_FAILED + (enrollResult.message ? ` ${enrollResult.message}` : ''),
          HttpStatus.BAD_REQUEST
        );
      }

      // 4. Create ACTIVE history record
      const timestamp = new Date();
      const record = this.userPathwayHistoryRepository.create({
        user_id: userId,
        pathway_id: pathway.id,
        is_active: true,
        status: PathwayHistoryStatus.ACTIVE,
        activated_at: timestamp,
        user_goal: userGoal,
        created_by,
        updated_by: updated_by ?? created_by,
      });
      const saved = await this.userPathwayHistoryRepository.save(record);

      const result = {
        id: saved.id,
        userId,
        pathwayId: pathway.id,
        pathwayType: PathwayType.VOLUNTEER,
        subtype: pathway.subtype ?? null,
        status: PathwayHistoryStatus.ACTIVE,
        activatedAt: timestamp,
        userGoal,
        created_by,
      };

      return APIResponse.success(response, apiId, result, HttpStatus.OK, API_RESPONSES.PATHWAY_ASSIGNED_SUCCESSFULLY);
    } catch (error) {
      if (error?.code === '23505' || error?.constraint === 'ux_user_pathway_active') {
        return APIResponse.error(response, apiId, API_RESPONSES.CONFLICT, API_RESPONSES.VOLUNTEER_PATHWAY_ALREADY_ACTIVE, HttpStatus.CONFLICT);
      }
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error assigning volunteer pathway: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }


  /**
   * Get Active Pathway for User.
   * Supports pathwayType filter: STANDARD (default) → single record, VOLUNTEER → array.
   */
  async getActivePathway(
    userId: string,
    response: Response,
    pathwayId?: string,
    pathwayType?: PathwayType
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_GET_ACTIVE;
    try {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      if (!uuidRegex.test(userId)) {
        return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, API_RESPONSES.UUID_VALIDATION, HttpStatus.BAD_REQUEST);
      }
      if (pathwayId && !uuidRegex.test(pathwayId)) {
        return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, 'Invalid pathwayId format. Must be a valid UUID.', HttpStatus.BAD_REQUEST);
      }

      const user = await this.userRepository.findOne({ where: { userId }, select: ['userId'] });
      if (!user) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, 'User not found', HttpStatus.NOT_FOUND);
      }

      // VOLUNTEER type: return all active volunteer records for the user (array)
      if (pathwayType === PathwayType.VOLUNTEER) {
        const qb = this.userPathwayHistoryRepository
          .createQueryBuilder('h')
          .innerJoin('h.pathway', 'pw')
          .where('h.user_id = :userId', { userId })
          .andWhere('h.status = :status', { status: PathwayHistoryStatus.ACTIVE })
          .andWhere('pw.type = :type', { type: PathwayType.VOLUNTEER })
          .select(['h.id', 'h.pathway_id', 'h.status', 'h.activated_at', 'h.completed_at', 'h.user_goal', 'h.is_active', 'h.updated_by', 'pw.id', 'pw.subtype', 'pw.volunteer_valid_until']);

        if (pathwayId) {
          qb.andWhere('h.pathway_id = :pathwayId', { pathwayId });
        }

        const records = await qb.orderBy('h.activated_at', 'DESC').getMany();

        const items = records.map((r: any) => ({
          id: r.id,
          pathwayId: r.pathway_id,
          pathwaySubtype: r.pathway?.subtype ?? null,
          status: r.status,
          activatedAt: r.activated_at,
          completedAt: r.completed_at ?? null,
          volunteerValidUntil: r.pathway?.volunteer_valid_until?.toISOString() ?? null,
          userGoal: r.user_goal,
          isActive: r.is_active,
          updatedBy: r.updated_by,
        }));

        return APIResponse.success(response, apiId, { items, count: items.length }, HttpStatus.OK, 'Active volunteer pathways retrieved successfully');
      }

      // STANDARD (default): return single active record.
      // Must join and filter on pathway.type = STANDARD — otherwise an active
      // VOLUNTEER assignment (e.g. a CAL pathway) would be picked up here too,
      // making every STANDARD pathway look like it has an active pathway to switch from.
      const qb = this.userPathwayHistoryRepository
        .createQueryBuilder('h')
        .innerJoin('h.pathway', 'pw')
        .where('h.user_id = :userId', { userId })
        .andWhere('pw.type = :type', { type: PathwayType.STANDARD });

      if (pathwayId) {
        qb.andWhere('h.pathway_id = :pathwayId', { pathwayId });
      } else {
        qb.andWhere('h.is_active = :isActive', { isActive: true });
      }

      const userPathway = await qb
        .orderBy('h.activated_at', 'DESC')
        .select([
          'h.id',
          'h.pathway_id',
          'h.activated_at',
          'h.deactivated_at',
          'h.completed_at',
          'h.user_goal',
          'h.is_active',
          'h.updated_by',
          'h.status',
        ])
        .getOne();

      if (!userPathway) {
        const message = pathwayId ? 'Specified pathway assignment not found for this user' : 'No active pathway found for this user';
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, message, HttpStatus.NOT_FOUND);
      }

      const result = {
        id: userPathway.id,
        pathwayId: userPathway.pathway_id,
        status: userPathway.status,
        activatedAt: userPathway.activated_at,
        deactivatedAt: userPathway.deactivated_at,
        completedAt: (userPathway as any).completed_at ?? null,
        userGoal: userPathway.user_goal,
        isActive: userPathway.is_active,
        updatedBy: userPathway.updated_by,
      };

      return APIResponse.success(response, apiId, result, HttpStatus.OK, 'Pathway retrieved successfully');
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error getting active pathway: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Generate a unique key from name for a pathway
   * Logic mirrors TagsService.generateUniqueAlias and InterestsService.generateUniqueKey
   */
  private async generateUniqueKey(name: string): Promise<string> {
    // Step 1: Normalization (Safe truncation handled by utility)
    let key = StringUtil.normalizeKey(name, 50);

    if (!key) {
      // Fallback if name contains no valid chars
      key = `pathway_${Date.now()}`;
    }

    // Step 2: Uniqueness check with prefix search
    const existingKeys = await this.pathwayRepository.find({
      where: {
        key: Like(`${key}%`),
      },
      select: ['key'],
    });

    if (existingKeys.length === 0) {
      return key;
    }

    const keySet = new Set(existingKeys.map((p) => p.key));
    if (!keySet.has(key)) {
      return key;
    }

    // Step 3: Find next available numeric suffix
    let counter = 1;
    let uniqueKey = `${key}_${counter}`;

    // Ensure suffix doesn't exceed length limit
    while (keySet.has(uniqueKey)) {
      counter++;
      const suffix = `_${counter}`;
      if (key.length + suffix.length > 50) {
        // Trim base key to fit suffix
        const trimmedBase = key.substring(0, 50 - suffix.length);
        uniqueKey = `${trimmedBase}${suffix}`;
      } else {
        uniqueKey = `${key}${suffix}`;
      }

      // Safety break
      if (counter > 1000) break;
    }

    return uniqueKey;
  }

  /**
   * Bulk update pathway display orders
   */
  async updateOrderStructure(
    bulkUpdateOrderDto: BulkUpdateOrderDto,
    tenantId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_ORDER_STRUCTURE;
    try {
      const { orders } = bulkUpdateOrderDto;

      // 1. Internal Validation: Check for duplicate IDs or Orders within the payload itself
      const payloadIds = new Set(orders.map((o) => o.id));
      const payloadOrders = new Set(orders.map((o) => o.order));

      if (payloadIds.size !== orders.length) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          "Duplicate pathway IDs found in update request",
          HttpStatus.BAD_REQUEST
        );
      }

      if (payloadOrders.size !== orders.length) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.CONFLICT,
          "Duplicate display order numbers found in update request",
          HttpStatus.CONFLICT
        );
      }

      // Every pathway in the payload must belong to the request tenant
      const ownPathways = await this.pathwayRepository.count({
        where: { id: In(Array.from(payloadIds)), tenantId },
      });
      if (ownPathways !== payloadIds.size) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.PATHWAY_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      // 2. External Validation: Check for conflicts with the tenant's pathways NOT in the payload using a single batch query
      const externalConflicts = await this.pathwayRepository.find({
        where: {
          tenantId,
          display_order: In(Array.from(payloadOrders)),
          id: Not(In(Array.from(payloadIds))),
        },
        select: ['id', 'display_order', 'name'],
      });

      if (externalConflicts.length > 0) {
        const conflict = externalConflicts[0];
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.CONFLICT,
          `Display order ${conflict.display_order} is already taken by another pathway: ${conflict.name}`,
          HttpStatus.CONFLICT
        );
      }

      // 3. Process updates sequentially
      for (const orderItem of orders) {
        await this.pathwayRepository.update(
          { id: orderItem.id, tenantId },
          {
            display_order: orderItem.order,
            updated_at: new Date(),
          }
        );
      }

      // Invalidate pathway list cache after order/structure update
      try {
        await this.cacheService.delByPattern('pathway:list:*');
        this.logger.debug('Invalidated pathway list cache after order structure update');
      } catch (cacheError: any) {
        this.logger.warn(
          `Failed to invalidate pathway list cache: ${cacheError?.message || cacheError}`
        );
      }

      return APIResponse.success(
        response,
        apiId,
        null,
        HttpStatus.OK,
        'Pathway order structure updated successfully'
      );
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error updating pathway order structure: ${errorMessage}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * List users related to a specific pathway with pagination, filters, and sorting.
   */
  async listPathwayUsers(
    dto: ListPathwayUsersDto,
    tenantId: string,
    response: Response,
    adminUserId?: string
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_USER_LIST;
    try {
      const { pathwayIds: requestedIds, limit, offset, filters, sort } = dto;
      let pathwayIds = requestedIds;

      // Validate UUID format
      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (
        !Array.isArray(pathwayIds) ||
        pathwayIds.length === 0 ||
        pathwayIds.some((id) => !uuidRegex.test(id))
      ) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.UUID_VALIDATION,
          HttpStatus.BAD_REQUEST
        );
      }

      const existingPathways = await this.pathwayRepository
        .createQueryBuilder('pathway')
        .select('pathway.id', 'id')
        .where('pathway.id IN (:...pathwayIds)', { pathwayIds })
        .andWhere('pathway."tenantId" = :tenantId', { tenantId })
        .getRawMany<{ id: string }>();
      if (!existingPathways.length) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.PATHWAY_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }
      // Users are listed only for the request tenant's pathways
      pathwayIds = existingPathways.map((p) => p.id);

      // Aspire Leaders country rule: the caller's own scope (Regional Admin)
      // intersected with their optional Country dropdown. Resolved before the
      // query so an empty intersection short-circuits to an empty page instead
      // of an `IN ()`.
      const countryScope = await getReportCountryScope(
        this.dataSource,
        adminUserId,
        filters?.countries
      );
      if (countryScope.blocked) {
        return APIResponse.success(
          response,
          apiId,
          { count: 0, limit: limit ?? 10, offset: offset ?? 0, items: [] },
          HttpStatus.OK,
          API_RESPONSES.PATHWAY_USER_LIST_SUCCESS
        );
      }

      const queryBuilder = this.userPathwayHistoryRepository
        .createQueryBuilder('history')
        .innerJoinAndSelect('history.user', 'user')
        .leftJoinAndSelect('history.pathway', 'pathway')
        .where('history.pathway_id IN (:...pathwayIds)', { pathwayIds });

      // Scopes on the user's LIVE profile country, the same column every
      // report on the platform scopes on except the application report.
      // Case/whitespace-insensitive because currentCountry is free text with no
      // FK to `countries`. A user with no currentCountry is excluded - fail
      // closed, same rule as every other country check.
      //
      // Written as the unquoted `user.currentCountry` on purpose: the alias
      // here is `user`, a RESERVED WORD in Postgres, so it only works quoted.
      // TypeORM adds those quotes itself, but only for `alias.property` -
      // pre-quoting the column (user."currentCountry") stops that rewrite from
      // matching, and the raw reserved word then reaches Postgres as a syntax
      // error at the dot. Every other clause in this builder does the same.
      if (countryScope.countries) {
        queryBuilder.andWhere(
          'LOWER(TRIM(user.currentCountry)) IN (:...scopedCountries)',
          { scopedCountries: countryScope.countries }
        );
      }

      // Aspire Leaders: like POST user/v1/list, a request that names no role
      // lists students only. The default is matched on Roles.code (a stable
      // code), an explicit filters.role on Roles.name (the display name the UI
      // sends). EXISTS rather than a join so a user holding several roles is
      // still one row per history entry.
      const roleFilter = filters?.role?.trim();
      queryBuilder.andWhere(
        `EXISTS (
          SELECT 1 FROM public."UserRolesMapping" urm
          INNER JOIN public."Roles" r ON r."roleId" = urm."roleId"
          WHERE urm."userId" = history.user_id
            AND ${roleFilter ? 'r."name" = :roleName' : 'LOWER(TRIM(r."code")) = :roleCode'}
        )`,
        roleFilter
          ? { roleName: roleFilter }
          : { roleCode: STUDENT_ROLE_CODE }
      );

      // Apply Filters
      if (filters) {
        if (filters.search) {
          queryBuilder.andWhere(
            "(user.firstName ILIKE :search OR user.lastName ILIKE :search OR user.email ILIKE :search)",
            { search: `%${filters.search}%` }
          );
        }
        if (filters.status !== undefined) {
          queryBuilder.andWhere("history.is_active = :isActive", { isActive: filters.status });
        }
        if (filters.pathwayType) {
          queryBuilder.andWhere("pathway.type = :pathwayType", { pathwayType: filters.pathwayType });
        }
        if (filters.historyStatus) {
          queryBuilder.andWhere("history.status = :historyStatus", { historyStatus: filters.historyStatus });
        }
        if (filters.subtype) {
          queryBuilder.andWhere("pathway.subtype = :subtype", { subtype: filters.subtype });
        }
        if (filters.valid === true) {
          queryBuilder.andWhere("pathway.volunteer_valid_until >= CURRENT_TIMESTAMP");
        } else if (filters.valid === false) {
          queryBuilder.andWhere("(pathway.volunteer_valid_until IS NULL OR pathway.volunteer_valid_until < CURRENT_TIMESTAMP)");
        }
      }

      // Selective projection to minimize data transfer (Performance Optimization)
      queryBuilder.select([
        'history.id',
        'history.user_id',
        'history.pathway_id',
        'history.is_active',
        'history.status',
        'history.activated_at',
        'history.deactivated_at',
        'history.completed_at',
        'user.userId',
        'user.firstName',
        'user.lastName',
        'user.email',
        'user.gender',
        'user.currentCountry',
        'pathway.id',
        'pathway.name',
        'pathway.type',
        'pathway.subtype',
        'pathway.volunteer_valid_until',
      ]);

      // Apply Sorting
      // Explicit column map prevents fragile fallback and silently broken sorts
      const sortColumns: Record<string, string> = {
        activatedAt: 'history.activated_at',
        firstName: 'user.firstName',
        lastName: 'user.lastName',
        email: 'user.email',
        gender: 'user.gender',
        isActive: 'history.is_active',
        pathwayName: 'pathway.name',
        deactivatedAt: 'history.deactivated_at',
        completedAt: 'history.completed_at',
        historyStatus: 'history.status',
      };
      const order = sort?.order === 'ASC' ? 'ASC' : 'DESC';
      const resolvedSortColumn = sort?.column
        ? sortColumns[sort.column]
        : 'history.activated_at';

      if (sort?.column) {
        queryBuilder.orderBy(resolvedSortColumn, order).addOrderBy('history.id', order);
      } else {
        queryBuilder.orderBy('history.activated_at', 'DESC').addOrderBy('history.id', 'DESC');
      }

      // Apply Pagination
      const requestedLimit = limit ?? 10;
      const take = Math.min(Math.max(requestedLimit, 1), MAX_PAGINATION_LIMIT);
      const skip = Math.max(offset ?? 0, 0);
      queryBuilder.skip(skip).take(take);

      const [items, count] = await queryBuilder.getManyAndCount();

      const result = {
        count,
        limit: take,
        offset: skip,
        items: items.map((item: any) => ({
          userId: item.user_id,
          pathwayId: item.pathway_id,
          pathwayName: item.pathway?.name ?? null,
          pathwayType: item.pathway?.type ?? null,
          pathwaySubtype: item.pathway?.subtype ?? null,
          volunteerValidUntil: item.pathway?.volunteer_valid_until?.toISOString() ?? null,
          firstName: item.user?.firstName,
          lastName: item.user?.lastName,
          email: item.user?.email,
          gender: item.user?.gender,
          // The country this report is scoped by, so an export can print the
          // exact value it was filtered on rather than resolving it again.
          currentCountry: item.user?.currentCountry ?? null,
          activatedAt: item.activated_at,
          deactivatedAt: item.deactivated_at ?? null,
          completedAt: item.completed_at ?? null,
          status: item.is_active,
          historyStatus: item.status,
        })),
      };

      return APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.PATHWAY_USER_LIST_SUCCESS
      );
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error listing pathway users: ${errorMessage}`,
        apiId
      );
      if (error.stack) {
        LoggerUtil.error('Stack trace', error.stack, apiId);
      }
      if (error.driverError) {
        LoggerUtil.error('DB driver error', JSON.stringify({ code: error.driverError?.code, detail: error.driverError?.detail, message: error.driverError?.message }), apiId);
      }
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Get the currently active LMS batch/course for a VOLUNTEER pathway.
   * Used by frontend to display active batch info before user clicks Apply.
   */
  async getActiveCourseForPathway(
    pathwayId: string,
    tenantId: string,
    organisationId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_GET;
    try {
      const pathway = await this.pathwayRepository.findOne({
        where: { id: pathwayId, tenantId, is_active: true },
        select: ['id', 'type'],
      });

      if (!pathway) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, API_RESPONSES.PATHWAY_NOT_FOUND, HttpStatus.NOT_FOUND);
      }

      const courseIds = await this.lmsClientService.getActiveCourseIdsForPathway(pathwayId, tenantId, organisationId);

      if (courseIds === null) {
        return APIResponse.error(response, apiId, API_RESPONSES.LMS_SERVICE_UNAVAILABLE, 'Could not verify active courses for this pathway in LMS. Please try again.', HttpStatus.SERVICE_UNAVAILABLE);
      }

      if (courseIds.length === 0) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, 'No active batch course found for this pathway in LMS.', HttpStatus.NOT_FOUND);
      }

      return APIResponse.success(response, apiId, { pathwayId, courseIds }, HttpStatus.OK, 'Active course(s) resolved successfully');
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error fetching active course: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Check if a user is eligible to apply for a VOLUNTEER pathway.
   * Two gates: ACTIVE same-pathway check, then COMPLETED same-subtype + valid-until check.
   */
  /**
   * Check eligibility to apply for a VOLUNTEER pathway.
   * Two gates (both run as single efficient queries):
   *   1. ACTIVE check   — user already in progress for this specific pathway (same batch)
   *   2. SUBTYPE check  — user is a current volunteer for same subtype across any batch
   *      (COMPLETED + pathway.volunteer_valid_until >= NOW())
   */
  async checkVolunteerEligibility(
    dto: CheckEligibilityDto,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.VOLUNTEER_CHECK_ELIGIBILITY;
    try {
      const pathway = await this.pathwayRepository.findOne({
        where: { id: dto.pathwayId, is_active: true },
        select: ['id', 'type', 'subtype', 'volunteer_valid_until'],
      });

      if (!pathway) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, API_RESPONSES.PATHWAY_NOT_FOUND, HttpStatus.NOT_FOUND);
      }
      if (pathway.type !== PathwayType.VOLUNTEER) {
        return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, API_RESPONSES.VOLUNTEER_PATHWAY_NOT_VOLUNTEER_TYPE, HttpStatus.BAD_REQUEST);
      }

      // Gate 0: User must be a completed alumni before applying to any pathway
      const user = await this.userRepository.findOne({
        where: { userId: dto.userId },
        select: ['userId', 'auto_tags'],
      });

      if (!user) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, 'User not found', HttpStatus.NOT_FOUND);
      }

      if (!hasPathwayRequiredTag((user as any).auto_tags)) {
        return APIResponse.success(response, apiId, {
          isEligible: false,
          currentStatus: null,
          volunteerValidUntil: null,
          reason: API_RESPONSES.VOLUNTEER_ELIGIBILITY_NOT_COMPLETED_ALUMNI,
        }, HttpStatus.OK, API_RESPONSES.VOLUNTEER_ELIGIBILITY_RETRIEVED);
      }

      // Gate 1: ACTIVE record for same pathway — user is in the middle of this batch
      const activeRecord = await this.userPathwayHistoryRepository.findOne({
        where: { user_id: dto.userId, pathway_id: dto.pathwayId, status: PathwayHistoryStatus.ACTIVE },
        select: ['id'],
      });

      if (activeRecord) {
        return APIResponse.success(response, apiId, {
          isEligible: false,
          currentStatus: PathwayHistoryStatus.ACTIVE,
          volunteerValidUntil: null,
          reason: API_RESPONSES.VOLUNTEER_PATHWAY_ALREADY_ACTIVE,
        }, HttpStatus.OK, API_RESPONSES.VOLUNTEER_ELIGIBILITY_RETRIEVED);
      }

      // Gate 2: COMPLETED record for same subtype where volunteer_valid_until >= NOW()
      //          Single join query — no N+1.
      if (pathway.subtype) {
        const currentVolunteer = await this.userPathwayHistoryRepository
          .createQueryBuilder('h')
          .innerJoin('h.pathway', 'pw')
          .where('h.user_id = :userId', { userId: dto.userId })
          .andWhere('h.status = :status', { status: PathwayHistoryStatus.COMPLETED })
          .andWhere('pw.type = :type', { type: PathwayType.VOLUNTEER })
          .andWhere('pw.subtype = :subtype', { subtype: pathway.subtype })
          .andWhere('pw.volunteer_valid_until >= CURRENT_TIMESTAMP')
          .select(['h.id', 'pw.volunteer_valid_until'])
          .getOne();

        if (currentVolunteer) {
          const pw = (currentVolunteer as any).pathway;
          return APIResponse.success(response, apiId, {
            isEligible: false,
            currentStatus: PathwayHistoryStatus.COMPLETED,
            volunteerValidUntil: pw?.volunteer_valid_until?.toISOString() ?? null,
            reason: `User is already a current ${pathway.subtype} volunteer. Reapplication allowed after volunteer_valid_until passes.`,
          }, HttpStatus.OK, API_RESPONSES.VOLUNTEER_ELIGIBILITY_RETRIEVED);
        }
      }

      return APIResponse.success(response, apiId, {
        isEligible: true,
        currentStatus: null,
        volunteerValidUntil: pathway.volunteer_valid_until?.toISOString() ?? null,
        reason: null,
      }, HttpStatus.OK, API_RESPONSES.VOLUNTEER_ELIGIBILITY_RETRIEVED);
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error checking volunteer eligibility: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Get all active VOLUNTEER pathway assignments for a user (array).
   */
  async getVolunteerActivePathways(
    userId: string,
    pathwayId: string | undefined,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.VOLUNTEER_ACTIVE_PATHWAYS;
    try {
      const user = await this.userRepository.findOne({ where: { userId }, select: ['userId'] });
      if (!user) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, 'User not found', HttpStatus.NOT_FOUND);
      }

      const qb = this.userPathwayHistoryRepository
        .createQueryBuilder('h')
        .innerJoin('h.pathway', 'pw')
        .where('h.user_id = :userId', { userId })
        .andWhere('h.status IN (:...statuses)', { statuses: [PathwayHistoryStatus.ACTIVE, PathwayHistoryStatus.COMPLETED] })
        .andWhere('pw.type = :type', { type: PathwayType.VOLUNTEER })
        .select(['h.id', 'h.pathway_id', 'h.status', 'h.activated_at', 'h.completed_at', 'h.user_goal', 'h.is_active', 'pw.id', 'pw.name', 'pw.key', 'pw.type', 'pw.subtype', 'pw.volunteer_valid_until']);

      if (pathwayId) {
        qb.andWhere('h.pathway_id = :pathwayId', { pathwayId });
      }

      const records = await qb.orderBy('h.activated_at', 'DESC').getMany();

      const items = records.map((r: any) => ({
        userPathwayHistoryId: r.id,
        pathwayId: r.pathway_id,
        pathwayName: r.pathway?.name ?? null,
        pathwayKey: r.pathway?.key ?? null,
        pathwaySubtype: r.pathway?.subtype ?? null,
        status: r.status,
        activatedAt: r.activated_at,
        completedAt: r.completed_at ?? null,
        volunteerValidUntil: r.pathway?.volunteer_valid_until?.toISOString() ?? null,
        userGoal: r.user_goal,
      }));

      return APIResponse.success(response, apiId, { items, count: items.length }, HttpStatus.OK, API_RESPONSES.VOLUNTEER_ACTIVE_PATHWAYS_RETRIEVED);
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error fetching active volunteer pathways: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Called by LMS when a course is marked COMPLETED in course_track.
   * Finds the VOLUNTEER pathway history for this user+course, marks it COMPLETED,
   * Sets status = COMPLETED and completed_at = NOW() atomically.
   */
  async handleCourseCompletion(
    dto: CourseCompletionWebhookDto,
    response: Response,
    tenantId: string,
    organisationId: string
  ): Promise<Response> {
    const apiId = APIID.PATHWAY_COURSE_COMPLETION_WEBHOOK;
    try {
      // Query without status filter so retried calls can detect "already processed"
      if (!dto.pathwayId) {
        return APIResponse.error(
          response, apiId, API_RESPONSES.BAD_REQUEST,
          'pathwayId is required to identify the correct pathway history record.',
          HttpStatus.BAD_REQUEST
        );
      }

      const qb = this.userPathwayHistoryRepository
        .createQueryBuilder('h')
        .innerJoinAndSelect('h.pathway', 'pw')
        .where('h.user_id = :userId', { userId: dto.userId })
        .andWhere('h.pathway_id = :pathwayId', { pathwayId: dto.pathwayId });

      const record = await qb.orderBy('h.activated_at', 'DESC').getOne();

      if (!record) {
        return APIResponse.error(
          response, apiId, API_RESPONSES.NOT_FOUND,
          API_RESPONSES.COURSE_COMPLETION_HISTORY_NOT_FOUND, HttpStatus.NOT_FOUND
        );
      }

      const pathwayType = record.pathway.type;

      // pathwayType is always returned so LMS knows whether to still send its own
      // per-course email (skipped for VOLUNTEER — handled by the aggregate check below).
      if (pathwayType !== PathwayType.VOLUNTEER) {
        return APIResponse.success(
          response, apiId,
          { processed: false, pathwayType, reason: 'Not a VOLUNTEER pathway — no aggregation needed' },
          HttpStatus.OK, 'Skipped'
        );
      }

      // Idempotency: status already moved past ACTIVE means already processed
      if (record.status !== PathwayHistoryStatus.ACTIVE) {
        return APIResponse.success(
          response, apiId,
          { processed: false, pathwayType, historyId: record.id, status: record.status },
          HttpStatus.OK, API_RESPONSES.COURSE_COMPLETION_ALREADY_PROCESSED
        );
      }

      // LMS already only calls this webhook when all courses in the pathway are
      // completed for this user, so no need to recheck completion status here.
      // // Single aggregate LMS call — no per-course loop — to check whether every
      // // course tied to this pathway is now complete for this user.
      // const completion = await this.lmsClientService.getPathwayCompletionStatus(
      //   dto.pathwayId, dto.userId, tenantId, organisationId
      // );

      // // null means LMS was unreachable/erroring — a genuine failure, not "0 courses
      // // done yet". Surface a retriable error so LMS's webhook retry (3 attempts) kicks
      // // in, rather than silently acknowledging a lost completion check as "partial".
      // if (completion === null) {
      //   return APIResponse.error(
      //     response, apiId, API_RESPONSES.LMS_SERVICE_UNAVAILABLE,
      //     'Could not verify course completion status with LMS. Please retry.',
      //     HttpStatus.SERVICE_UNAVAILABLE
      //   );
      // }

      // if (!completion.allCompleted) {
      //   return APIResponse.success(
      //     response, apiId,
      //     {
      //       processed: false,
      //       pathwayType,
      //       historyId: record.id,
      //       totalCourses: completion.totalCourses,
      //       completedCourses: completion.completedCourses,
      //     },
      //     HttpStatus.OK, API_RESPONSES.PATHWAY_COURSE_COMPLETED_PARTIAL
      //   );
      // }

      const now = new Date();

      // Atomic update — WHERE status = ACTIVE prevents double-processing without a lock
      const result = await this.userPathwayHistoryRepository
        .createQueryBuilder()
        .update(UserPathwayHistory)
        .set({
          status: PathwayHistoryStatus.COMPLETED,
          is_active: false,
          completed_at: now,
          deactivated_at: now,
        } as any)
        .where('id = :id', { id: record.id })
        .andWhere('status = :status', { status: PathwayHistoryStatus.ACTIVE })
        .execute();

      if ((result.affected ?? 0) === 0) {
        return APIResponse.success(
          response, apiId,
          { processed: false, pathwayType, historyId: record.id },
          HttpStatus.OK, API_RESPONSES.COURSE_COMPLETION_ALREADY_PROCESSED
        );
      }

      // Send course-completion email for the completed VOLUNTEER pathway.
      try {
        const user = await this.userRepository.findOne({ where: { userId: dto.userId } });
        if (user?.email) {
          const pathwayName = record.pathway.name;
          await this.notificationRequest.sendNotification({
            isQueue: false,
            context: 'USER',
            key: 'onPathwayCompletion',
            replacements: {
              '{username}': `${user.firstName} ${user.lastName}`.trim(),
              '{firstName}': user.firstName,
              '{lastName}': pathwayName,
              '{courseName}': pathwayName,
              '{programName}': record.pathway.subtype
                ? PATHWAY_SUBTYPE_PROGRAM_NAMES[record.pathway.subtype] ?? record.pathway.subtype
                : '',
              '{notificationDate}': record.pathway.notification_date
                ? new Date(record.pathway.notification_date).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
                : '',
              '{currentYear}': now.getFullYear(),
            },
            email: { receipients: [user.email] },
          });
        }
      } catch (notificationError: any) {
        LoggerUtil.error(
          `${API_RESPONSES.SERVER_ERROR}`,
          `Failed to send course-completion notification: ${notificationError?.message || notificationError}`,
          apiId
        );
      }

      // Notification itself is sent by LMS (same place the per-course email lives) —
      // this response just confirms completion so LMS knows to trigger it.
      return APIResponse.success(response, apiId, {
        historyId: record.id,
        userId: dto.userId,
        pathwayId: record.pathway_id,
        pathwayType,
        allCoursesCompleted: true,
        subtype: record.pathway.subtype ?? null,
        status: PathwayHistoryStatus.COMPLETED,
        completedAt: now.toISOString(),
        volunteerValidUntil: record.pathway.volunteer_valid_until?.toISOString() ?? null,
      }, HttpStatus.OK, API_RESPONSES.PATHWAY_ALL_COURSES_COMPLETED);
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Course completion API error: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }


  /**
   * Update status of a user_pathways record (COMPLETED, WITHDRAWN, INACTIVE).
   */
  async updateHistoryStatus(
    historyId: string,
    dto: UpdateHistoryStatusDto,
    tenantId: string,
    organisationId: string,
    response: Response
  ): Promise<Response> {
    const apiId = APIID.VOLUNTEER_HISTORY_STATUS_UPDATE;
    try {
      const exists = await this.userPathwayHistoryRepository.existsBy({ id: historyId });
      if (!exists) {
        return APIResponse.error(response, apiId, API_RESPONSES.NOT_FOUND, API_RESPONSES.VOLUNTEER_PATHWAY_HISTORY_NOT_FOUND, HttpStatus.NOT_FOUND);
      }

      const now = new Date();

      const updatePayload: Record<string, any> = {
        status: dto.status,
        is_active: false,
        deactivated_at: now,
        updated_by: dto.updated_by,
      };
      if (dto.status === PathwayHistoryStatus.COMPLETED) {
        updatePayload.completed_at = now;
      }

      const result = await this.userPathwayHistoryRepository
        .createQueryBuilder()
        .update(UserPathwayHistory)
        .set(updatePayload)
        .where('id = :id', { id: historyId })
        .andWhere('status = :status', { status: PathwayHistoryStatus.ACTIVE })
        .execute();

      if ((result.affected ?? 0) === 0) {
        return APIResponse.error(response, apiId, API_RESPONSES.BAD_REQUEST, API_RESPONSES.VOLUNTEER_PATHWAY_INVALID_STATUS_TRANSITION, HttpStatus.BAD_REQUEST);
      }

      return APIResponse.success(response, apiId, {
        id: historyId,
        status: dto.status,
        deactivatedAt: now.toISOString(),
      }, HttpStatus.OK, API_RESPONSES.VOLUNTEER_PATHWAY_STATUS_UPDATED);
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error updating pathway history status: ${errorMessage}`, apiId);
      return APIResponse.error(response, apiId, API_RESPONSES.INTERNAL_SERVER_ERROR, errorMessage, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

}
