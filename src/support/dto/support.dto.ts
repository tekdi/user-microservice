import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const SUPPORT_REASON_MIN = 5;
export const SUPPORT_REASON_MAX = 500;
export const SUPPORT_TICKET_MAX = 100;

export class StartSupportSessionDto {
  @ApiProperty({ description: 'The user to sign in as' })
  @IsUUID()
  userId: string;

  @ApiProperty({ description: 'Why support needs to see this account' })
  @Transform(trim)
  @IsString()
  @MinLength(SUPPORT_REASON_MIN)
  @MaxLength(SUPPORT_REASON_MAX)
  reason: string;

  @ApiProperty({ description: 'Ticket or issue reference' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SUPPORT_TICKET_MAX)
  ticketRef: string;
}

export class RedeemSupportCodeDto {
  @ApiProperty({ description: 'One-time handoff code from the start call' })
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  code: string;
}

export class SupportSessionListDto {
  @ApiPropertyOptional({ enum: ['pending', 'open', 'ended', 'expired'] })
  @IsOptional()
  @IsIn(['pending', 'open', 'ended', 'expired'])
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  adminUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  targetUserId?: string;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
