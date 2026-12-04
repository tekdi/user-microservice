import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsEnum,
  IsArray,
  IsOptional,
  ValidateIf,
  IsString,
  ValidateNested,
  IsUUID,
  IsIn,
} from "class-validator";

enum SortDirection {
  ASC = "asc",
  DESC = "desc",
}
class FiltersDto {
  @ApiPropertyOptional({ type: String, description: "Cohort ID", example: "" })
  // @IsOptional()
  @IsString()
  @IsUUID()
  @ValidateIf((o) => !o.userId)
  cohortId?: string;

  @ApiPropertyOptional({ type: String, description: "User ID", example: "" })
  // @IsOptional()
  @IsString()
  @IsUUID()
  @ValidateIf((o) => !o.cohortId)
  userId?: string;

  @ApiPropertyOptional({ type: String, description: "Role", example: "" })
  @IsOptional()
  @IsString()
  role?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  firstName?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  middleName?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  lastName?: string;

  @ApiPropertyOptional({ type: String, description: "Partial match on firstName" })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ type: Array, description: "Status", example: [] })
  @IsOptional()
  @IsArray()
  status?: string[];

  @ApiPropertyOptional({
    type: [String],
    description: "Filter by cohort member role(s) e.g. POC, PTM",
    example: ["POC", "PTM"],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  cohortMemberRole?: string[];
}
export class CohortMembersSearchDto {
  @ApiProperty({
    type: Number,
    description: "Limit",
  })
  limit: number;

  @ApiProperty({
    type: Number,
    description: "Offset",
  })
  offset: number;

  @ApiProperty({
    type: FiltersDto,
    description: "Filters",
    example: {
      cohortId: "",
      userId: "",
      role: "",
      name: "",
      status: [],
      academicYearIds: [],
      cohortMemberRole: ["POC", "PTM"],
    }, // Adding example for Swagger
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => FiltersDto)
  filters?: FiltersDto; // Define cohortId and userId properties

  @ApiPropertyOptional({
    description: "Sort",
    example: ["createdAt", "asc"],
  })
  @IsArray()
  @IsOptional()
  @ArrayMinSize(2, { message: "Sort array must contain exactly two elements" })
  @ArrayMaxSize(2, { message: "Sort array must contain exactly two elements" })
  sort: [string, string];

  @ValidateIf((o) => o.sort !== undefined)
  @IsEnum(SortDirection, {
    each: true,
    message: "Sort[1] must be either asc or desc",
  })
  get sortDirection(): string | undefined {
    return this.sort ? this.sort[1] : undefined;
  }

  @ApiPropertyOptional({
    description:
      'Send "false" to skip fetching each member\'s custom fields (much faster). Defaults to "true".',
    example: "true",
  })
  @IsOptional()
  @IsIn(["true", "false"])
  fieldShowHide?: string;

  constructor(partial: Partial<CohortMembersSearchDto>) {
    Object.assign(this, partial);
  }
}
