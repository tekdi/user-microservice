import {
  Body,
  Controller,
  Headers,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBasicAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from 'src/common/guards/keycloak.guard';
import { AllExceptionsFilter } from 'src/common/filters/exception.filter';
import APIResponse from 'src/common/responses/response';
import { APIID } from '@utils/api-id.config';
import { API_RESPONSES } from '@utils/response.messages';
import { CreateRoleDto, RoleListDto, UpdateRoleDto } from './dto/masters.dto';
import { RoleService } from './role.service';
import { actorOf, requireTenant } from './masters.util';
import { MASTERS_VALIDATION } from './organisation.controller';

@ApiTags('Masters - Role Management')
@Controller('masters/role')
@UseGuards(JwtAuthGuard)
@ApiBasicAuth('access-token')
@ApiHeader({ name: 'tenantid', required: true })
export class RoleMasterController {
  constructor(private readonly roleService: RoleService) {}

  @UseFilters(new AllExceptionsFilter(APIID.ROLE_MASTER_LIST))
  @Post('list')
  @UsePipes(MASTERS_VALIDATION)
  @ApiBody({ type: RoleListDto })
  @ApiOkResponse({ description: 'Organisation roles with user counts.' })
  async list(
    @Headers('tenantid') tenantId: string,
    @Body() dto: RoleListDto,
    @Res() response: Response
  ) {
    const result = await this.roleService.list(requireTenant(tenantId), dto);
    return APIResponse.success(
      response,
      APIID.ROLE_MASTER_LIST,
      result,
      HttpStatus.OK,
      API_RESPONSES.ROLE_LIST_SUCCESS
    );
  }

  @UseFilters(new AllExceptionsFilter(APIID.ROLE_MASTER_CREATE))
  @Post('create')
  @UsePipes(MASTERS_VALIDATION)
  @ApiBody({ type: CreateRoleDto })
  @ApiCreatedResponse({ description: 'Role created with the Trainer role\'s permissions.' })
  @ApiConflictResponse({ description: 'Name or code already exists.' })
  async create(
    @Headers('tenantid') tenantId: string,
    @Req() request: any,
    @Body() dto: CreateRoleDto,
    @Res() response: Response
  ) {
    const result = await this.roleService.create(requireTenant(tenantId), actorOf(request), dto);
    return APIResponse.success(
      response,
      APIID.ROLE_MASTER_CREATE,
      result,
      HttpStatus.CREATED,
      API_RESPONSES.ROLE_CREATE_SUCCESS
    );
  }

  @UseFilters(new AllExceptionsFilter(APIID.ROLE_MASTER_UPDATE))
  @Patch('update/:id')
  @UsePipes(MASTERS_VALIDATION)
  @ApiBody({ type: UpdateRoleDto })
  @ApiOkResponse({ description: 'Role renamed, deactivated or reactivated.' })
  @ApiBadRequestResponse({ description: 'Nothing to update, a fixed role, or the last active role.' })
  @ApiNotFoundResponse({ description: 'No such role in this tenant.' })
  @ApiConflictResponse({ description: 'Name already used by another role.' })
  async update(
    @Param('id', ParseUUIDPipe) roleId: string,
    @Headers('tenantid') tenantId: string,
    @Req() request: any,
    @Body() dto: UpdateRoleDto,
    @Res() response: Response
  ) {
    const result = await this.roleService.update(requireTenant(tenantId), actorOf(request), roleId, dto);
    return APIResponse.success(
      response,
      APIID.ROLE_MASTER_UPDATE,
      result,
      HttpStatus.OK,
      API_RESPONSES.ROLE_UPDATE_SUCCESS
    );
  }
}
