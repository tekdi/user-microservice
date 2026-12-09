import {
  Body,
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiBasicAuth, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from 'src/common/guards/keycloak.guard';
import { AllExceptionsFilter } from 'src/common/filters/exception.filter';
import APIResponse from 'src/common/responses/response';
import { APIID } from '@utils/api-id.config';
import { actorOf, requireTenant } from '../masters/masters.util';
import { MASTERS_VALIDATION } from '../masters/organisation.controller';
import { RedeemSupportCodeDto, StartSupportSessionDto, SupportSessionListDto } from './dto/support.dto';
import { SupportCaller, SupportService } from './support.service';

const clientIp = (request: any): string =>
  String(request.headers?.['x-forwarded-for'] || request.ip || '').split(',')[0].trim();

/** The Keycloak session id of the verified bearer token (the guard already checked the signature) */
const sidOf = (request: any): string | undefined => {
  try {
    const token = String(request.headers?.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
    return payload.sid || payload.session_state;
  } catch {
    return undefined;
  }
};

@ApiTags('Support sign-in')
@Controller('support/sessions')
@ApiHeader({ name: 'tenantid', required: true })
export class SupportController {
  constructor(private readonly support: SupportService) {}

  private caller(request: any, tenantId: string): SupportCaller {
    return {
      userId: actorOf(request) as string,
      tenantId: requireTenant(tenantId),
      ip: clientIp(request),
      userAgent: String(request.headers?.['user-agent'] || ''),
    };
  }

  @UseFilters(new AllExceptionsFilter(APIID.SUPPORT_START))
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth('access-token')
  @Post('start')
  @UsePipes(MASTERS_VALIDATION)
  @ApiOkResponse({ description: 'A pending session and a one-time handoff code.' })
  async start(
    @Headers('tenantid') tenantId: string,
    @Req() request: any,
    @Body() dto: StartSupportSessionDto,
    @Res() response: Response
  ) {
    const result = await this.support.start(this.caller(request, tenantId), dto);
    return APIResponse.success(response, APIID.SUPPORT_START, result, HttpStatus.CREATED, 'Support session started');
  }

  /** Public: the caller has no token yet. The one-time code is the credential. */
  @UseFilters(new AllExceptionsFilter(APIID.SUPPORT_REDEEM))
  @Post('redeem')
  @UsePipes(MASTERS_VALIDATION)
  async redeem(@Req() request: any, @Body() dto: RedeemSupportCodeDto, @Res() response: Response) {
    const result = await this.support.redeem(dto, clientIp(request));
    return APIResponse.success(response, APIID.SUPPORT_REDEEM, result, HttpStatus.OK, 'Support session opened');
  }

  @UseFilters(new AllExceptionsFilter(APIID.SUPPORT_END))
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth('access-token')
  @Post('end-current')
  async endCurrent(@Headers('tenantid') tenantId: string, @Req() request: any, @Res() response: Response) {
    const result = await this.support.endCurrent(this.caller(request, tenantId), sidOf(request));
    return APIResponse.success(response, APIID.SUPPORT_END, result, HttpStatus.OK, 'Support session ended');
  }

  @UseFilters(new AllExceptionsFilter(APIID.SUPPORT_LIST))
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth('access-token')
  @Post('list')
  @UsePipes(MASTERS_VALIDATION)
  async list(
    @Headers('tenantid') tenantId: string,
    @Req() request: any,
    @Body() dto: SupportSessionListDto,
    @Res() response: Response
  ) {
    const result = await this.support.list(this.caller(request, tenantId), dto);
    return APIResponse.success(response, APIID.SUPPORT_LIST, result, HttpStatus.OK, 'Support sessions');
  }

  @UseFilters(new AllExceptionsFilter(APIID.SUPPORT_ACTIONS))
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth('access-token')
  @Get(':id/actions')
  async actions(
    @Headers('tenantid') tenantId: string,
    @Req() request: any,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() response: Response
  ) {
    const result = await this.support.actions(this.caller(request, tenantId), id);
    return APIResponse.success(response, APIID.SUPPORT_ACTIONS, result, HttpStatus.OK, 'Support session requests');
  }

  @UseFilters(new AllExceptionsFilter(APIID.SUPPORT_END))
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth('access-token')
  @Post(':id/end')
  async end(
    @Headers('tenantid') tenantId: string,
    @Req() request: any,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() response: Response
  ) {
    const result = await this.support.endByAdmin(this.caller(request, tenantId), id);
    return APIResponse.success(response, APIID.SUPPORT_END, result, HttpStatus.OK, 'Support session ended');
  }
}
