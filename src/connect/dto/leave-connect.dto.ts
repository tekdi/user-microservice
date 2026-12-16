import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import {
  CONNECT_LEAVE_REASON_KEYS,
  CONNECT_LIMITS,
} from "../constants/connect.constants";

/**
 * A9 PATCH /connect/me/leave. Both optional, so an older app that sends {}
 * still works; the Leave dialog sends 1–2 reasons. The service checks that
 * leftReasonOther is sent when "other" is picked.
 */
export class LeaveConnectDto {
  @ApiPropertyOptional({
    type: [String],
    enum: CONNECT_LEAVE_REASON_KEYS,
    example: ["no_responses", "other"],
    description: `Leave reason keys from GET /connect/options → leaveReasons, up to ${CONNECT_LIMITS.LEAVE_REASON_MAX}`,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CONNECT_LIMITS.LEAVE_REASON_MAX)
  @ArrayUnique()
  @IsIn(CONNECT_LEAVE_REASON_KEYS, { each: true })
  leftReasons?: string[];

  @ApiPropertyOptional({
    example: "I am moving abroad and will use a local network.",
    description: `Required when leftReasons has "other"; ignored otherwise. Up to ${CONNECT_LIMITS.LEAVE_REASON_OTHER_MAX} characters`,
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MaxLength(CONNECT_LIMITS.LEAVE_REASON_OTHER_MAX)
  leftReasonOther?: string;
}
