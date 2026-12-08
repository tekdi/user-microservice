import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { API_RESPONSES } from '@utils/response.messages';
import { ROLE_CODE_PATTERN } from 'src/rbac/role/dto/role.dto';
import { CreateRoleDto, RoleListDto, UpdateRoleDto } from './dto/masters.dto';
import {
  isUniqueViolation,
  likePattern,
  MasterPage,
  paging,
  requireSomethingToUpdate,
  rowsOf,
  toPage,
} from './masters.util';

export interface RoleRow {
  roleId: string;
  code: string;
  name: string;
  roleType: string;
  isActive: boolean;
  isSystemRole: boolean;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `r."roleId", r."code", COALESCE(r."displayName", r."name") AS "name", r."roleType", r."isActive", r."isSystemRole", r."createdAt", r."updatedAt"`;

/** The role whose permissions every new role copies: the learner-level organisation role. */
export const BASELINE_ROLE_CODE = 'trainer';
/** Role types Role Management may create and change. Admin and group roles (Learner, Reviewer) are fixed. */
export const MANAGED_ROLE_TYPE = 'organisation';

/** "Regional Manager" -> "regional_manager": lower case, digits and _, starting with a letter, up to 50. */
export const roleCodeFromName = (name: string): string => {
  const code = name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50)
    .replace(/_+$/g, '');
  return /^[a-z]/.test(code) ? code : '';
};

/**
 * Role Management. Roles live in public."Roles" (sql/023, sql/031). The page lists and changes organisation
 * roles only. A new role copies the permissions of the Trainer (learner-level) role, so it works like Trainer
 * with no permissions screen. Nothing is deleted: isActive=false deactivates; users who hold the role keep it.
 */
@Injectable()
export class RoleService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(tenantId: string, dto: RoleListDto): Promise<MasterPage<RoleRow & { userCount: number }>> {
    const params: unknown[] = [tenantId, MANAGED_ROLE_TYPE];
    const where = [`r."tenantId" = $1`, `r."roleType" = $2`];
    if (dto.search) {
      params.push(likePattern(dto.search));
      where.push(
        `(COALESCE(r."displayName", r."name") ILIKE $${params.length} OR r."code" ILIKE $${params.length})`
      );
    }
    if (dto.isActive !== undefined) {
      params.push(dto.isActive);
      where.push(`r."isActive" = $${params.length}`);
    }
    const { limit, offset } = paging(dto);
    params.push(limit, offset);

    const rows = await this.dataSource.query(
      `SELECT ${COLUMNS},
              (SELECT COUNT(*)::int
                 FROM public."UserRolesMapping" urm
                WHERE urm."roleId" = r."roleId" AND urm."tenantId" = r."tenantId") AS "userCount",
              COUNT(*) OVER()::int AS "totalCount"
         FROM public."Roles" r
        WHERE ${where.join(' AND ')}
        ORDER BY COALESCE(r."displayName", r."name") ASC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    return toPage(rows);
  }

  async create(tenantId: string, actorId: string | null, dto: CreateRoleDto): Promise<RoleRow> {
    const code = roleCodeFromName(dto.name);
    if (!code || !ROLE_CODE_PATTERN.test(code)) {
      throw new BadRequestException(API_RESPONSES.ROLE_CODE_INVALID(dto.name));
    }

    // Names and codes are checked against every role of the tenant, so a new role can't look like Admin or Learner
    const taken = await this.dataSource.query(
      `SELECT "code", COALESCE("displayName", "name") AS "name" FROM public."Roles"
        WHERE "tenantId" = $1 AND ("code" = $2 OR LOWER("name") = LOWER($3) OR LOWER("displayName") = LOWER($3))`,
      [tenantId, code, dto.name]
    );
    if (taken.some((row: { code: string }) => row.code === code)) {
      throw new ConflictException(API_RESPONSES.ROLE_CODE_EXISTS(code));
    }
    if (taken.length) {
      throw new ConflictException(API_RESPONSES.ROLE_NAME_EXISTS(taken[0].name));
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const [baseline] = await manager.query(
          `SELECT "roleId" FROM public."Roles" WHERE "tenantId" = $1 AND "code" = $2`,
          [tenantId, BASELINE_ROLE_CODE]
        );
        if (!baseline) {
          throw new InternalServerErrorException(API_RESPONSES.ROLE_BASELINE_MISSING);
        }

        const [created] = await manager.query(
          `INSERT INTO public."Roles"
             ("name", "code", "tenantId", "description", "isSystemRole", "displayName", "roleType", "createdBy", "updatedBy")
           VALUES ($1, $2, $3, NULL, false, $1, $4, $5, $5)
           RETURNING "roleId"`,
          [dto.name, code, tenantId, MANAGED_ROLE_TYPE, actorId]
        );

        // The new role works like Trainer: same privileges, copied in the same transaction as the role
        const copied = rowsOf<{ rolePrivilegesId: string }>(
          await manager.query(
            `INSERT INTO public."RolePrivilegesMapping" ("roleId", "tenantId", "privilegeId", "createdBy", "updatedBy")
             SELECT $1, "tenantId", "privilegeId", $4, $4
               FROM public."RolePrivilegesMapping"
              WHERE "roleId" = $2 AND "tenantId" = $3
          RETURNING "rolePrivilegesId"`,
            [created.roleId, baseline.roleId, tenantId, actorId]
          )
        );
        if (copied.length === 0) {
          throw new InternalServerErrorException(API_RESPONSES.ROLE_BASELINE_EMPTY);
        }

        const [role] = await manager.query(
          `SELECT ${COLUMNS} FROM public."Roles" r WHERE r."roleId" = $1`,
          [created.roleId]
        );
        return role;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(API_RESPONSES.ROLE_CODE_EXISTS(code));
      }
      throw error;
    }
  }

  async update(
    tenantId: string,
    actorId: string | null,
    roleId: string,
    dto: UpdateRoleDto
  ): Promise<{ role: RoleRow; userCount: number }> {
    requireSomethingToUpdate(dto);

    const [existing] = await this.dataSource.query(
      `SELECT ${COLUMNS} FROM public."Roles" r WHERE r."roleId" = $1 AND r."tenantId" = $2`,
      [roleId, tenantId]
    );
    if (!existing) {
      throw new NotFoundException(API_RESPONSES.ROLE_ID_NOT_FOUND);
    }
    // Admin roles and group roles (Learner, Reviewer) are fixed
    if (existing.roleType !== MANAGED_ROLE_TYPE) {
      throw new BadRequestException(API_RESPONSES.ROLE_NOT_MANAGEABLE);
    }

    const rename = dto.name !== undefined && dto.name !== existing.name;
    if (rename) {
      const clash = await this.dataSource.query(
        `SELECT "roleId" FROM public."Roles"
          WHERE "tenantId" = $1 AND "roleId" <> $3
            AND (LOWER("name") = LOWER($2) OR LOWER("displayName") = LOWER($2))`,
        [tenantId, dto.name, roleId]
      );
      if (clash.length) {
        throw new ConflictException(API_RESPONSES.ROLE_NAME_EXISTS(dto.name));
      }
    }

    // At least one organisation role must stay active, or no user could be given a role
    if (dto.isActive === false && existing.isActive) {
      const [{ count }] = await this.dataSource.query(
        `SELECT COUNT(*)::int AS count FROM public."Roles"
          WHERE "tenantId" = $1 AND "roleType" = $2 AND "isActive" = true AND "roleId" <> $3`,
        [tenantId, MANAGED_ROLE_TYPE, roleId]
      );
      if (count === 0) {
        throw new BadRequestException(API_RESPONSES.ROLE_LAST_ACTIVE);
      }
    }

    // The code, type and permissions never change here. A rename changes the title and the display name together.
    const [role] = rowsOf<RoleRow>(
      await this.dataSource.query(
        `UPDATE public."Roles"
            SET "name" = COALESCE($1, "name"),
                "displayName" = COALESCE($1, "displayName"),
                "isActive" = COALESCE($2, "isActive"),
                "updatedBy" = $3,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "roleId" = $4 AND "tenantId" = $5
        RETURNING "roleId", "code", COALESCE("displayName", "name") AS "name", "roleType", "isActive", "isSystemRole", "createdAt", "updatedAt"`,
        [rename ? dto.name : null, dto.isActive ?? null, actorId, roleId, tenantId]
      )
    );

    const [{ userCount }] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS "userCount" FROM public."UserRolesMapping" WHERE "roleId" = $1 AND "tenantId" = $2`,
      [roleId, tenantId]
    );
    return { role, userCount };
  }
}
