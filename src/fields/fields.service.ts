import { ConsoleLogger, HttpStatus, Injectable, Inject } from "@nestjs/common";
import { FieldsDto } from "./dto/fields.dto";
import {
  FieldsOptionsSearchDto,
  FieldsSearchDto,
} from "./dto/fields-search.dto";
import { FieldValuesDto } from "./dto/field-values.dto";
import { FieldValuesUpdateDto } from "./dto/field-values-update.dto";
import { FieldValuesSearchDto } from "./dto/field-values-search.dto";
import { ErrorResponse } from "src/error-response";
import { Fields } from "./entities/fields.entity";
import { FieldValues } from "./entities/fields-values.entity";
import { InjectRepository } from "@nestjs/typeorm";
import { In, IsNull, Repository } from "typeorm";
import APIResponse from "src/common/responses/response";
import { APIID } from "src/common/utils/api-id.config";
import { Response } from "express";
import { readFileSync } from "fs";
import path, { join } from "path";
import { FieldFactory } from "./fieldValidators/fieldFactory";
import { FieldsUpdateDto } from "./dto/fields-update.dto";
import { SchemaField, Option } from "./fieldValidators/fieldClass";
import jwt_decode from "jwt-decode";
import { LoggerUtil } from "src/common/logger/LoggerUtil";
import { API_RESPONSES } from "@utils/response.messages";
import { FieldValuesDeleteDto } from "./dto/field-values-delete.dto";
import { AuditLoggerService } from "@tekdi/audit-logger/nestjs";
import { requestContext } from "@utils/request-context";
import { getAuditContext } from "@utils/audit-helper";
import { check } from "prettier";
import { CacheService } from "../cache/cache.service";
import { hashCacheKey } from "../cache/cache-key.util";

const UFIELDS_TTL_SECONDS = 3600; // ufields:{userId}, 1 h
const USERFILTER_TTL_SECONDS = 300; // userfilter, 5 min
const FIELDSDEF_TTL_SECONDS = 3600; // fields:{tenantId}, 1 h

@Injectable()
export class FieldsService {
  constructor(
    @InjectRepository(Fields)
    private readonly fieldsRepository: Repository<Fields>,
    @InjectRepository(FieldValues)
    private readonly fieldsValuesRepository: Repository<FieldValues>,
    private readonly cacheService: CacheService,
    @Inject(AuditLoggerService)
    private readonly auditLoggerService: AuditLoggerService
  ) { }

  // Table/column names can't be parameterized like values, so raw-SQL identifiers
  // built from request data are checked against this allowlist before interpolation.
  private static readonly SQL_IDENTIFIER_PATTERN = /^[a-zA-Z0-9_]+$/;

  private isValidSqlIdentifier(value: any): boolean {
    return typeof value === "string" && FieldsService.SQL_IDENTIFIER_PATTERN.test(value);
  }

  private emitAuditSafely(event: any): void {
    try {
      this.auditLoggerService.emit(event);
    } catch (err: any) {
      LoggerUtil.error(`Audit emission failed: ${err?.message || err}`, "", "AuditLogger");
    }
  }

  // No tenant header on this endpoint, so it shares the global fields namespace.
  async getFormCustomField(requiredData, response) {
    const payload = await this.cacheService.getOrLoad({
      namespace: "fields:global",
      key: `formFields:${requiredData?.context || "none"}:${requiredData?.contextType || "none"}`,
      dependsOn: ["fieldsdef"],
      ttlSeconds: FIELDSDEF_TTL_SECONDS,
      loader: async () => {
        const result = await this.getFormCustomFieldData(requiredData, response);
        return response.headersSent ? null : result;
      },
    });
    if (payload === null || payload === undefined) {
      return; // error response already written inside the loader
    }
    return APIResponse.success(
      response,
      "FormData",
      payload,
      HttpStatus.OK,
      "Fields fetched successfully."
    );
  }

  private async getFormCustomFieldData(requiredData, response) {
    const apiId = "FormData";
    try {
      let whereClause = '(context IS NULL AND "contextType" IS NULL)';
      const fileread = readFileSync(
        join(process.cwd(), "src/utils/corefield.json"),
        "utf8"
      );
      const corefield = JSON.parse(fileread);
      if (!requiredData.context && !requiredData.contextType) {
        const result = [...corefield.users, ...corefield.cohort];
        const data = await this.getFieldData(whereClause);
        data.push(...result);
        if (!data) {
          return APIResponse.error(
            response,
            apiId,
            "NOT_FOUND",
            `Fields not found for the search term`,
            HttpStatus.NOT_FOUND
          );
        }
        // Raw payload for the caching wrapper; it writes the success response.
        return data;
      }

      if (requiredData.context) {
        whereClause += ` OR context = '${requiredData.context}' AND "contextType" IS NULL`;
      }

      if (requiredData.contextType) {
        whereClause += ` OR "contextType" = '${requiredData.contextType}'`;
      }

      const data = await this.getFieldData(whereClause);
      if (!data) {
        return APIResponse.error(
          response,
          apiId,
          "NOT_FOUND",
          `Fields not found for the search term`,
          HttpStatus.NOT_FOUND
        );
      }
      if (
        requiredData.context === "USERS" ||
        requiredData.context === "COHORT"
      ) {
        const coreFields = corefield[requiredData.context.toLowerCase()];
        data.push(...coreFields);
      }
      // Raw payload for the caching wrapper; it writes the success response.
      return data;
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`,
        apiId
      );

      const errorMessage = error.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  //validate cohort Create/update API Custom field
  public async validateCustomField(cohortCreateDto, contextType) {
    const tenantId = cohortCreateDto?.tenantId;
    const fieldValues = cohortCreateDto ? cohortCreateDto.customFields : [];
    const encounteredKeys = [];
    const invalidateFields = [];
    const duplicateFieldKeys = [];
    const error = "";

    for (const fieldsData of fieldValues) {
      const fieldId = fieldsData["fieldId"];
      const getFieldDetails: any = await this.getFieldByIds(fieldId);

      if (getFieldDetails == null) {
        return {
          isValid: false,
          error: `Field not found ${fieldId}`,
        };
      }

      if (encounteredKeys.includes(fieldId)) {
        duplicateFieldKeys.push(`${fieldId} - ${getFieldDetails["name"]}`);
      } else {
        encounteredKeys.push(fieldId);
      }
      const fieldAttributes = getFieldDetails?.fieldAttributes || {};
      // getFieldDetails["fieldAttributes"] = fieldAttributes[tenantId] || fieldAttributes["default"];
      getFieldDetails["fieldAttributes"] = fieldAttributes;

      if (
        (getFieldDetails.type == "checkbox" ||
          getFieldDetails.type == "drop_down" ||
          getFieldDetails.type == "radio") &&
        getFieldDetails.sourceDetails.source == "table"
      ) {
        let fieldValue = fieldsData["value"][0];
        const getOption = await this.findDynamicOptions(
          getFieldDetails.sourceDetails.table,
          `"${getFieldDetails?.sourceDetails?.table}_id"='${fieldValue}'`
        );
        const transformedFieldParams = {
          options: getOption.flatMap((param) => {
            return Object.keys(param)
              .filter((key) => key.endsWith("_id"))
              .map((idKey) => {
                const nameKey = idKey.replace("_id", "_name");
                return {
                  value: param[idKey],
                  label: param[nameKey] || "Unknown",
                };
              });
          }),
        };
        getFieldDetails["fieldParams"] = transformedFieldParams;
      } else {
        getFieldDetails["fieldParams"] = getFieldDetails?.fieldParams ?? {};
      }
      const checkValidation = this.validateFieldValue(
        getFieldDetails,
        fieldsData["value"]
      );
      if (typeof checkValidation === "object" && "error" in checkValidation) {
        invalidateFields.push(
          `${fieldId}: ${getFieldDetails["name"]} - ${checkValidation?.error?.message}`
        );
      }
    }

    // Validation for duplicate fields
    if (duplicateFieldKeys.length > 0) {
      return {
        isValid: false,
        error: `Duplicate fieldId detected: ${duplicateFieldKeys}`,
      };
    }

    // Validation for fields values
    if (invalidateFields.length > 0) {
      return {
        isValid: false,
        error: `Invalid fields found: ${invalidateFields}`,
      };
    }
    const context = "COHORT";
    const getFieldIds = await this.getFieldIds(context, contextType);
    const validFieldIds = new Set(getFieldIds.map((field) => field.fieldId));
    const invalidFieldIds = cohortCreateDto.customFields
      .filter((fieldValue) => !validFieldIds.has(fieldValue.fieldId))
      .map((fieldValue) => fieldValue.fieldId);

    if (invalidFieldIds.length > 0) {
      return {
        isValid: false,
        error: `The following fields are not valid for this user: ${invalidFieldIds.join(
          ", "
        )}.`,
      };
    }
    return {
      isValid: true,
    };
  }
  //validate custom fields by context and contextType
  public async validateCustomFieldByContext(
    cohortCreateDto,
    context: string,
    contextType: string
  ) {
    const fieldValues = cohortCreateDto ? cohortCreateDto.customFields : [];
    const encounteredKeys = [];
    const invalidateFields = [];
    const duplicateFieldKeys = [];
    const error = "";

    for (const fieldsData of fieldValues) {
      const fieldId = fieldsData["fieldId"];
      const getFieldDetails: any = await this.getFieldByIds(fieldId);

      if (getFieldDetails == null) {
        return {
          isValid: false,
          error: `Field not found`,
        };
      }

      if (encounteredKeys.includes(fieldId)) {
        duplicateFieldKeys.push(`${fieldId} - ${getFieldDetails["name"]}`);
      } else {
        encounteredKeys.push(fieldId);
      }

      if (
        (getFieldDetails.type == "checkbox" ||
          getFieldDetails.type == "drop_down" ||
          getFieldDetails.type == "radio") &&
        getFieldDetails.sourceDetails.source == "table"
      ) {
        const getOption = await this.findDynamicOptions(
          getFieldDetails.sourceDetails.table
        );
        const transformedFieldParams = {
          options: getOption.map((param) => ({
            value: param.value,
            label: param.label,
          })),
        };
        getFieldDetails["fieldParams"] = transformedFieldParams;
      } else {
        getFieldDetails["fieldParams"] = getFieldDetails?.fieldParams ?? {};
      }

      const checkValidation = this.validateFieldValue(
        getFieldDetails,
        fieldsData["value"]
      );

      if (typeof checkValidation === "object" && "error" in checkValidation) {
        invalidateFields.push(
          `${fieldId}: ${getFieldDetails["name"]} - ${checkValidation?.error?.message}`
        );
      }
    }

    // Validation for duplicate fields
    if (duplicateFieldKeys.length > 0) {
      return {
        isValid: false,
        error: `Duplicate fieldId detected: ${duplicateFieldKeys}`,
      };
    }

    // Validation for fields values
    if (invalidateFields.length > 0) {
      return {
        isValid: false,
        error: `Invalid fields found: ${invalidateFields}`,
      };
    }
    const getFieldIds = await this.getFieldIds(context, contextType);

    const validFieldIds = new Set(getFieldIds.map((field) => field.fieldId));

    const invalidFieldIds = cohortCreateDto.customFields
      .filter((fieldValue) => !validFieldIds.has(fieldValue.fieldId))
      .map((fieldValue) => fieldValue.fieldId);

    if (invalidFieldIds.length > 0) {
      return {
        isValid: false,
        error: `The following fields are not valid for this user: ${invalidFieldIds.join(
          ", "
        )}.`,
      };
    }
    return {
      isValid: true,
    };
  }

  async getFieldData(whereClause: any, tenantId?: string): Promise<any> {
    const query = `select * from public."Fields" where ${whereClause}`;

    const result = await this.fieldsRepository.query(query);
    if (!result) {
      return false;
    }
    for (const data of result) {
      if (
        ((data?.dependsOn == "" ||
          data?.dependsOn == undefined ||
          data?.dependsOn == null) &&
          data?.sourceDetails?.source === "table") ||
        data?.sourceDetails?.source === "jsonfile"
      ) {
        const options = await this.findDynamicOptions(data.sourceDetails.table);
        data.fieldParams = data.fieldParams || {};
        data.fieldParams.options = options;
      }
    }

    const schema = this.mappedFields(result, tenantId);
    return schema;
  }

  async createFields(fieldsDto: FieldsDto, response: Response) {
    const request = requestContext.getStore() as any;
    const apiId = APIID.FIELDS_CREATE;
    try {
      const fieldsData: any = {}; // Define an empty object to store field data
      const decoded: any = jwt_decode(request.headers.authorization);
      const createdBy = decoded?.sub;
      const updatedBy = decoded?.sub;

      Object.keys(fieldsDto).forEach((e) => {
        if (fieldsDto[e] && fieldsDto[e] !== "") {
          if (e === "render") {
            fieldsData[e] = fieldsDto[e];
          } else if (Array.isArray(fieldsDto[e])) {
            fieldsData[e] = JSON.stringify(fieldsDto[e]);
          } else {
            fieldsData[e] = fieldsDto[e];
          }
        }
      });
      fieldsData["required"] = true;

      const checkFieldExist = await this.fieldsRepository.find({
        where: {
          context: fieldsData.context,
          contextType: fieldsData.contextType,
          name: fieldsData.name,
        },
      });
      if (checkFieldExist.length > 0) {
        APIResponse.error(
          response,
          apiId,
          `Fields already exist`,
          `CONFLICT`,
          HttpStatus.CONFLICT
        );
      }

      const storeWithoutControllingField = [];
      let error = "";
      if (
        fieldsData.sourceDetails &&
        fieldsData.sourceDetails.source == "table" &&
        fieldsData.fieldParams
      ) {
        if (!this.isValidSqlIdentifier(fieldsData.sourceDetails.table)) {
          return APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            `Error: Invalid source table name.`,
            HttpStatus.BAD_REQUEST
          );
        }

        for (const sourceFieldName of fieldsData.fieldParams.options) {
          if (
            fieldsData.dependsOn &&
            (!sourceFieldName["controllingfieldfk"] ||
              sourceFieldName["controllingfieldfk"] === "")
          ) {
            storeWithoutControllingField.push(sourceFieldName["name"]);
          }

          const query = `SELECT "name", "value"
          FROM public.${fieldsData.sourceDetails.table}
          WHERE value = $1
          GROUP BY  "name", "value"`;

          const checkSourceData = await this.fieldsValuesRepository.query(
            query,
            [sourceFieldName["value"]]
          );

          //If code is not exist in db
          if (checkSourceData.length === 0) {
            //If code is not exist in db and isCreate flag is false
            if (!fieldsData.fieldParams.isCreate) {
              return APIResponse.error(
                response,
                apiId,
                "BAD_REQUEST",
                `Error: This code '${sourceFieldName["value"]}' does not exist in the '${fieldsData.sourceDetails.table}' table.`,
                HttpStatus.BAD_REQUEST
              );
            }

            // If not exist and isCreate is true, create the record
            await this.createSourceDetailsTableFields(
              fieldsData.sourceDetails.table,
              sourceFieldName["name"],
              sourceFieldName["value"],
              createdBy,
              sourceFieldName["controllingfieldfk"],
              fieldsData.dependsOn
            );
          } else {
            //If code is exist in db and isCreate flag is true
            if (fieldsData.fieldParams.isCreate) {
              return APIResponse.error(
                response,
                apiId,
                "CONFLICT",
                `Error: This code '${sourceFieldName["value"]}' already exists for '${checkSourceData[0].name}' in the '${fieldsData.sourceDetails.table}' table.`,
                HttpStatus.CONFLICT
              );
            }

            // If exist and isCreate is false, update the record
            await this.updateSourceDetailsTableFields(
              fieldsData.sourceDetails.table,
              sourceFieldName["name"],
              sourceFieldName["value"],
              updatedBy,
              sourceFieldName["controllingfieldfk"]
            );
          }
        }
        delete fieldsData.fieldParams;
      }

      if (storeWithoutControllingField.length > 0) {
        const wrongControllingField = storeWithoutControllingField.join(",");
        error = `Wrong Data: ${wrongControllingField} This field is dependent on another field and cannot be created without specifying the controllingfieldfk.`;
      }

      const result = await this.fieldsRepository.save(fieldsData);
      await this.invalidateFieldDefinitionCaches(fieldsData?.tenantId);

      return await APIResponse.success(
        response,
        apiId,
        { result, error },
        HttpStatus.CREATED,
        "Fields created successfully."
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async updateFields(
    fieldId: any,
    fieldsUpdateDto: FieldsUpdateDto,
    response: Response
  ) {
    const request = requestContext.getStore() as any;
    const apiId = APIID.FIELDS_CREATE;
    try {
      const decoded: any = jwt_decode(request.headers.authorization);
      const createdBy = decoded?.sub;
      const updatedBy = decoded?.sub;

      const fieldsData: any = {}; // Define an empty object to store field data
      const storeWithoutControllingField = [];
      let error = "";

      Object.keys(fieldsUpdateDto).forEach((e) => {
        if (fieldsUpdateDto[e] && fieldsUpdateDto[e] !== "") {
          if (e === "render") {
            fieldsData[e] = fieldsUpdateDto[e];
          } else if (Array.isArray(fieldsUpdateDto[e])) {
            fieldsData[e] = JSON.stringify(fieldsUpdateDto[e]);
          } else {
            fieldsData[e] = fieldsUpdateDto[e];
          }
        }
      });

      const getSourceDetails = await this.fieldsRepository.findOne({
        where: { fieldId: fieldId },
      });

      fieldsData["type"] = fieldsData.type || getSourceDetails.type;

      //Update field options
      //Update data in source table
      if (
        getSourceDetails.sourceDetails &&
        fieldsData.fieldParams &&
        fieldsData.fieldParams.options &&
        getSourceDetails.sourceDetails.source == "table"
      ) {
        if (!this.isValidSqlIdentifier(getSourceDetails.sourceDetails.table)) {
          return APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            `Error: Invalid source table name.`,
            HttpStatus.BAD_REQUEST
          );
        }

        for (const sourceFieldName of fieldsData.fieldParams.options) {
          if (
            getSourceDetails.dependsOn &&
            (!sourceFieldName["controllingfieldfk"] ||
              sourceFieldName["controllingfieldfk"] === "")
          ) {
            storeWithoutControllingField.push(sourceFieldName["name"]);
          }

          // check options exits in source table column or not
          const query = `SELECT "name", "value"
          FROM public.${getSourceDetails.sourceDetails.table}
          WHERE value = $1
          GROUP BY  "name", "value"`;

          const checkSourceData = await this.fieldsValuesRepository.query(
            query,
            [sourceFieldName["value"]]
          );

          //If code is not exist in db
          if (checkSourceData.length === 0) {
            //If code is not exist in db and isCreate flag is false
            if (!fieldsData.fieldParams.isCreate) {
              return APIResponse.error(
                response,
                apiId,
                "BAD_REQUEST",
                `Error: This code '${sourceFieldName["value"]}' does not exist in the '${getSourceDetails.sourceDetails.table}' table.`,
                HttpStatus.BAD_REQUEST
              );
            }

            // If not exist and isCreate is true, create the record
            await this.createSourceDetailsTableFields(
              getSourceDetails.sourceDetails.table,
              sourceFieldName["name"],
              sourceFieldName["value"],
              createdBy,
              sourceFieldName["controllingfieldfk"],
              getSourceDetails.dependsOn
            );
          } else {
            //If code is exist in db and isCreate flag is true
            if (fieldsData.fieldParams.isCreate) {
              return APIResponse.error(
                response,
                apiId,
                "CONFLICT",
                `Error: This code '${sourceFieldName["value"]}' already exists for '${checkSourceData[0].name}' in the '${getSourceDetails.sourceDetails.table}' table.`,
                HttpStatus.CONFLICT
              );
            }

            // If exist and isCreate is false, update the record
            await this.updateSourceDetailsTableFields(
              getSourceDetails.sourceDetails.table,
              sourceFieldName["name"],
              sourceFieldName["value"],
              updatedBy,
              sourceFieldName["controllingfieldfk"]
            );
          }
        }
        delete fieldsData.fieldParams;
      }

      //Update data in field params
      if (
        getSourceDetails.sourceDetails &&
        getSourceDetails.sourceDetails.source == "fieldparams"
      ) {
        for (const sourceFieldName of fieldsData.fieldParams.options) {
          //Store those fields is depends on another fields but did not provide controlling field foreign key
          if (
            fieldsData.dependsOn &&
            (!sourceFieldName["controllingfieldfk"] ||
              sourceFieldName["controllingfieldfk"] === "")
          ) {
            storeWithoutControllingField.push(sourceFieldName["name"]);
          }

          // check options exits in fieldParams column or not
          const query = `SELECT COUNT(*) FROM public."Fields" WHERE "fieldId"=$1 AND "fieldParams" -> 'options' @> $2::jsonb`;
          const checkSourceData = await this.fieldsRepository.query(query, [
            fieldId,
            JSON.stringify([{ value: sourceFieldName["value"] }]),
          ]);

          //If fields is not present then create a new options
          if (checkSourceData[0].count == 0) {
            const addFieldParamsValue = await this.addOptionsInFieldParams(
              fieldId,
              sourceFieldName
            );
            if (addFieldParamsValue !== true) {
              return APIResponse.error(
                response,
                apiId,
                "Internal Server Error",
                `Error : ${addFieldParamsValue}`,
                HttpStatus.INTERNAL_SERVER_ERROR
              );
            }
          }
        }
      }

      //If fields is depends on another fields but did not provide controlling field foreign key
      if (storeWithoutControllingField.length > 0) {
        const wrongControllingField = storeWithoutControllingField.join(",");
        error = `Wrong Data: ${wrongControllingField} This field is dependent on another field and cannot be created without specifying the controllingfieldfk.`;
      }

      const result = await this.fieldsRepository.update(fieldId, fieldsData);
      await this.invalidateFieldDefinitionCaches(fieldsData?.tenantId);
      return await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.CREATED,
        "Fields updated successfully."
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async addOptionsInFieldParams(fieldId: string, newParams: any) {
    try {
      const existingField = await this.fieldsRepository.findOne({
        where: { fieldId },
      });

      //get existing fields which are present in out database
      const existingOptions =
        existingField.fieldParams !== null
          ? existingField.fieldParams["options"]
          : [];
      const newOption = newParams;

      //merge new fields and old fields
      const updatedOptions = [...existingOptions, newOption];
      const fieldParams = { options: updatedOptions };
      existingField.fieldParams = fieldParams;

      await this.fieldsRepository.update(fieldId, {
        fieldParams: existingField.fieldParams,
      });
      return true;
    } catch (e) {
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error: ${e.message}`);
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return errorMessage;
    }
  }

  async createSourceDetailsTableFields(
    tableName: string,
    name: string,
    value: string,
    createdBy: string,
    controllingfieldfk?: string,
    dependsOn?: string
  ) {
    if (!this.isValidSqlIdentifier(tableName)) {
      throw new Error(`Invalid source table name: ${tableName}`);
    }

    const params: any[] = [name, value, createdBy];
    let createSourceFields = `INSERT INTO public.${tableName} ("name", "value", "createdBy"`;

    // Add controllingfieldfk to the columns if it is defined
    if (controllingfieldfk !== undefined && controllingfieldfk !== "") {
      createSourceFields += `, controllingfieldfk`;
      params.push(controllingfieldfk);
    }

    createSourceFields += `) VALUES ($1, $2, $3`;

    // Add controllingfieldfk to the values if it is defined
    if (controllingfieldfk !== undefined && controllingfieldfk !== "") {
      createSourceFields += `, $4`;
    }

    createSourceFields += `);`;

    if (dependsOn && (!controllingfieldfk || controllingfieldfk === "")) {
      return false;
    }

    //Insert data into source table
    const checkSourceData = await this.fieldsValuesRepository.query(
      createSourceFields,
      params
    );
    if (checkSourceData.length == 0) {
      return false;
    }
  }

  async updateSourceDetailsTableFields(
    tableName: string,
    name: string,
    value: string,
    updatedBy: string,
    controllingfieldfk?: string
  ) {
    if (!this.isValidSqlIdentifier(tableName)) {
      throw new Error(`Invalid source table name: ${tableName}`);
    }

    const params: any[] = [name, updatedBy];
    let updateSourceDetails = `UPDATE public.${tableName} SET "name"=$1,"updatedBy"=$2`;

    if (controllingfieldfk !== undefined) {
      params.push(controllingfieldfk);
      updateSourceDetails += `, controllingfieldfk=$${params.length}`;
    }

    params.push(value);
    updateSourceDetails += ` WHERE value=$${params.length};`;

    const updateSourceData = await this.fieldsValuesRepository.query(
      updateSourceDetails,
      params
    );
    if (updateSourceData.length == 0) {
      return false;
    }
  }

  // Changing this function to fetch Fields for Context and contextType to be null
  async getFieldIds(context: string, contextType?: string) {
    const condition: any = [
      // Condition from function parameters
      {
        context: context,
        contextType: contextType ? contextType : IsNull(),
      },
      // Always include this condition to fetch  Values with context and contextType as Null
      {
        context: IsNull(),
        contextType: IsNull(),
      },
    ];

    const result = await this.fieldsRepository.find({
      where: condition,
      select: ["fieldId"],
    });

    return result;
  }

  async getFieldByIds(fieldId: string) {
    try {
      const response = await this.fieldsRepository.findOne({
        where: { fieldId: fieldId },
      });
      return response;
    } catch (e) {
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error: ${e.message}`);
      return { error: e };
    }
  }

  // Wrapper writes the success response; the inner method returns the payload
  // and still writes its own error responses (headersSent tells the wrapper,
  // so failures are never cached).
  async searchFields(
    tenantId: string,
    request: any,
    fieldsSearchDto: FieldsSearchDto,
    response: Response
  ) {
    const payload = await this.cacheService.getOrLoad({
      namespace: `fields:${tenantId ?? "global"}`,
      key: `search:${hashCacheKey(fieldsSearchDto)}`,
      dependsOn: ["fieldsdef"],
      ttlSeconds: FIELDSDEF_TTL_SECONDS,
      loader: async () => {
        const result = await this.searchFieldsData(tenantId, request, fieldsSearchDto, response);
        return response.headersSent ? null : result;
      },
    });
    if (payload === null || payload === undefined) {
      return; // an error response was already written inside the loader
    }
    return APIResponse.success(
      response,
      APIID.FIELDS_SEARCH,
      payload,
      HttpStatus.OK,
      "Fields fetched successfully."
    );
  }

  private async searchFieldsData(
    tenantId: string,
    request: any,
    fieldsSearchDto: FieldsSearchDto,
    response: Response
  ) {
    const apiId = APIID.FIELDS_SEARCH;
    try {
      let { limit, offset } = fieldsSearchDto;
      const { filters } = fieldsSearchDto;
      limit = limit ? limit : 20;
      offset = offset ? offset : 0;

      const fieldKeys = this.fieldsRepository.metadata.columns.map(
        (column) => column.propertyName
      );
      let tenantCond = tenantId
        ? `"tenantId" = '${tenantId}'`
        : `"tenantId" IS NULL`;
      let whereClause = tenantCond;
      if (filters && Object.keys(filters).length > 0) {
        Object.entries(filters).forEach(([key, value]) => {
          if (fieldKeys.includes(key)) {
            if (
              key === "context" &&
              (value === "USERS" || value === "COHORT")
            ) {
              whereClause += ` AND "context" = '${value}'`;
            } else {
              whereClause += ` AND "${key}" = '${value}'`;
            }
          } else {
            return APIResponse.error(
              response,
              apiId,
              "BAD_REQUEST",
              `Invalid Filter Entered : ${key}`,
              HttpStatus.BAD_REQUEST
            );
          }
        });
      }

      const fieldData = await this.getFieldData(whereClause);
      if (!fieldData.length) {
        return APIResponse.error(
          response,
          apiId,
          "NOT_FOUND",
          `Fields not found for the search term`,
          HttpStatus.NOT_FOUND
        );
      }
      // Raw payload for the caching wrapper; it writes the success response.
      return fieldData;
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`,
        apiId
      );
      const errorMessage = error.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async searchFieldData(offset: number, limit: string, searchData: any) {
    const queryOptions: any = {
      where: searchData,
    };

    if (offset !== undefined) {
      queryOptions.skip = offset;
    }

    if (limit !== undefined) {
      queryOptions.take = parseInt(limit);
    }

    const [results, totalCount] = await this.fieldsRepository.findAndCount(
      queryOptions
    );

    const mappedResponse = await this.mappedResponseField(results);
    return { mappedResponse, totalCount };
  }

  async createFieldValues(
    fieldValuesDto: FieldValuesDto,
    res: Response
  ) {
    const apiId = APIID.FIELDVALUES_CREATE;

    try {
      const result = await this.findAndSaveFieldValues(fieldValuesDto);
      if (!result) {
        APIResponse.error(
          res,
          apiId,
          `Fields not found or already exist`,
          `Fields not found or already exist`,
          HttpStatus.NOT_FOUND
        );
      }
      if (result) {
        // itemId here may be a userId or a cohortId; bumping ufields for a
        // cohortId is harmless (nothing ever reads ufields with a cohortId).
        // userfilter covers both contexts, and userlist:{t} is bumped for
        // each tenant the item maps to (empty when itemId isn't a user).
        const tenantIds = await this.getUserTenantIds(fieldValuesDto.itemId);
        await this.cacheService.invalidate([
          `ufields:${fieldValuesDto.itemId}`,
          `cfields:${fieldValuesDto.itemId}`,
          "userfilter",
          ...tenantIds.map((t) => `userlist:${t}`),
        ]);
      }
      const apiRes = APIResponse.success(
        res,
        apiId,
        result,
        HttpStatus.CREATED,
        "Field Values created successfully"
      );

      const auditCtx = getAuditContext();
      this.emitAuditSafely({
        entityType: "FIELD_VALUE",
        entityId: "MULTIPLE",
        eventAction: "CREATED",
        ...auditCtx,
        metadata: {
          fieldId: fieldValuesDto.fieldId,
          itemId: fieldValuesDto.itemId,
          value: fieldValuesDto.value
        }
      });
      return apiRes;
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`,
        apiId
      );
      const errorMessage = error.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        res,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async searchFieldValues(
    request: any,
    fieldValuesSearchDto: FieldValuesSearchDto,
    response: Response
  ) {
    const apiId = APIID.FIELDVALUES_SEARCH;
    try {
      const getConditionalData = await this.search(fieldValuesSearchDto);
      const offset = getConditionalData.offset;
      const limit = getConditionalData.limit;
      const whereClause = getConditionalData.whereClause;

      const getFieldValue = await this.getSearchFieldValueData(
        offset,
        limit,
        whereClause
      );

      const result = {
        totalCount: getFieldValue.totalCount,
        fields: getFieldValue.mappedResponse,
      };

      return await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        "Field Values fetched successfully."
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async getSearchFieldValueData(
    offset: number,
    limit: number,
    searchData: any
  ) {

    // Assign user in multiple block
    // const results = await this.fieldsValuesRepository
    // .createQueryBuilder("fieldValues")
    // .where("fieldValues.fieldId = :fieldId", { fieldId: searchData.fieldId })
    // .andWhere("fieldValues.value && :values", { values: searchData.value })
    // .getMany();

    const queryOptions: any = {
      where: searchData,
    };

    if (offset !== undefined && offset > 0) {
      queryOptions.skip = offset;
    }

    if (limit !== undefined && limit > 0) {
      queryOptions.take = (limit);
    }
    try {
      const [results, totalCount] =
        await this.fieldsValuesRepository.findAndCount(queryOptions);
      const mappedResponse = await this.mappedResponse(results);

      return { mappedResponse, totalCount };
    } catch (error) {
      return error;
    }
  }
  //In operator
  async getSearchFieldValueDataByIds(
    offset: number,
    limit: string,
    searchData: any
  ) {
    const queryOptions: any = {
      where: {
        itemId: In(searchData),
      },
    };

    if (offset !== undefined) {
      queryOptions.skip = offset;
    }

    if (limit !== undefined) {
      queryOptions.take = parseInt(limit);
    }
    try {
      const [results, totalCount] =
        await this.fieldsValuesRepository.findAndCount(queryOptions);
      const mappedResponse = await this.mappedResponse(results);

      return { mappedResponse, totalCount };
    } catch (error) {
      return error;
    }
  }

  async searchFieldValueId(fieldId: string, itemId?: string) {
    const whereClause: any = { fieldId: fieldId };
    if (itemId) {
      whereClause.itemId = itemId;
    }

    const response = await this.fieldsValuesRepository.findOne({
      where: whereClause,
    });
    return response;
  }

  async updateFieldValues(
    id: string,
    fieldValuesUpdateDto: FieldValuesUpdateDto
  ) {
    try {
      const fieldsData: any = {};
      Object.keys(fieldValuesUpdateDto).forEach((e) => {
        if (fieldValuesUpdateDto[e] && fieldValuesUpdateDto[e] != "") {
          if (Array.isArray(fieldValuesUpdateDto[e])) {
            fieldsData[e] = JSON.stringify(fieldValuesUpdateDto[e]);
          } else {
            fieldsData[e] = fieldValuesUpdateDto[e];
          }
        }
      });
      const response = await this.fieldsValuesRepository.update(
        id,
        fieldValuesUpdateDto
      );

      return response;
    } catch (e) {
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error: ${e.message}`);
      return new ErrorResponse({
        errorCode: "400",
        errorMessage: e,
      });
    }
  }

  public async getFieldsAndFieldsValues(itemId: string) {
    const query = `SELECT FV."value" AS "selectedValues",FV."itemId", FV."fieldId", F."name" AS fieldname, F."label", F."context",F."type", F."state", F."contextType", F."fieldParams" FROM public."FieldValues" FV 
        LEFT JOIN public."Fields" F
        ON FV."fieldId" = F."fieldId" where FV."itemId" =$1`;
    const results = await this.fieldsValuesRepository.query(query, [itemId]);
    return results;
  }

  public async mappedResponse(result: any) {
    const fieldValueResponse = result.map((item: any) => {
      const fieldValueMapping = {
        value: item?.value ? `${item.value}` : "",
        fieldValuesId: item?.fieldValuesId ? `${item.fieldValuesId}` : "",
        itemId: item?.itemId ? `${item.itemId}` : "",
        fieldId: item?.fieldId ? `${item.fieldId}` : "",
        createdAt: item?.createdAt ? `${item.createdAt}` : "",
        updatedAt: item?.updatedAt ? `${item.updatedAt}` : "",
        createdBy: item?.createdBy ? `${item.createdBy}` : "",
        updatedBy: item?.updatedBy ? `${item.updatedBy}` : "",
      };

      return new FieldValuesDto(fieldValueMapping);
    });

    return fieldValueResponse;
  }

  public async mappedResponseField(result: any) {
    const fieldResponse = result.map((item: any) => {
      const fieldMapping = {
        fieldId: item?.fieldId ? `${item.fieldId}` : "",
        assetId: item?.assetId ? `${item.assetId}` : "",
        context: item?.context ? `${item.context}` : "",
        groupId: item?.groupId ? `${item.groupId}` : "",
        name: item?.name ? `${item.name}` : "",
        label: item?.label ? `${item.label}` : "",
        defaultValue: item?.defaultValue ? `${item.defaultValue}` : "",
        type: item?.type ? `${item.type}` : "",
        note: item?.note ? `${item.note}` : "",
        description: item?.description ? `${item.description}` : "",
        state: item?.state ? `${item.state}` : "",
        required: item?.required ? `${item.required}` : "",
        ordering: item?.ordering ? `${item.ordering}` : "",
        metadata: item?.metadata ? `${item.metadata}` : "",
        access: item?.access ? `${item.access}` : "",
        onlyUseInSubform: item?.onlyUseInSubform
          ? `${item.onlyUseInSubform}`
          : "",
        tenantId: item?.tenantId ? `${item.tenantId}` : "",
        createdAt: item?.createdAt ? `${item.createdAt}` : "",
        updatedAt: item?.updatedAt ? `${item.updatedAt}` : "",
        createdBy: item?.createdBy ? `${item.createdBy}` : "",
        updatedBy: item?.updatedBy ? `${item.updatedBy}` : "",
        contextId: item?.contextId ? `${item.contextId}` : "",
        render: item?.render ? `${item.render}` : "",
        contextType: item?.contextType ? `${item.contextType}` : "",
        fieldParams: item?.fieldParams ? JSON.stringify(item.fieldParams) : "",
      };

      return new FieldsDto(fieldMapping);
    });

    return fieldResponse;
  }

  public async findAndSaveFieldValues(fieldValuesDto: FieldValuesDto) {
    const checkFieldValueExist = await this.fieldsValuesRepository.find({
      where: { itemId: fieldValuesDto.itemId, fieldId: fieldValuesDto.fieldId },
    });

    if (checkFieldValueExist.length == 0) {
      const result = await this.fieldsValuesRepository.save(fieldValuesDto);

      return result;
    }
    return false;
  }

  public async search(dtoFileName) {
    let { limit } = dtoFileName;
    const { page, filters } = dtoFileName;

    let offset = 0;
    if (page > 1) {
      offset = parseInt(limit) * (page - 1);
    }

    if (limit.trim() === "") {
      limit = "0";
    }

    const whereClause = {};
    if (filters && Object.keys(filters).length > 0) {
      Object.entries(filters).forEach(([key, value]) => {
        whereClause[key] = value;
      });
    }
    return { offset, limit, whereClause };
  }

  // The endpoint carries no tenant header, so it lives under the global fields
  // namespace — the same field-definition writes bump both.
  public async getFieldOptions(
    fieldsOptionsSearchDto: FieldsOptionsSearchDto,
    response: Response
  ) {
    const payload = await this.cacheService.getOrLoad({
      namespace: "fields:global",
      key: `options:${hashCacheKey(fieldsOptionsSearchDto)}`,
      dependsOn: ["fieldsdef"],
      ttlSeconds: FIELDSDEF_TTL_SECONDS,
      loader: async () => {
        const result = await this.getFieldOptionsData(fieldsOptionsSearchDto, response);
        return response.headersSent ? null : result;
      },
    });
    if (payload === null || payload === undefined) {
      return; // error response already written inside the loader
    }
    return APIResponse.success(
      response,
      APIID.FIELDVALUES_SEARCH,
      payload,
      HttpStatus.OK,
      "Field options fetched successfully."
    );
  }

  private async getFieldOptionsData(
    fieldsOptionsSearchDto: FieldsOptionsSearchDto,
    response: Response
  ) {
    const apiId = APIID.FIELDVALUES_SEARCH;
    try {
      let dynamicOptions;
      let { limit, offset } = fieldsOptionsSearchDto;
      const {
        fieldName,
        controllingfieldfk,
        context,
        contextType,
        sort,
        optionName,
      } = fieldsOptionsSearchDto;

      offset = offset || 0;
      limit = limit || 1000;

      const condition: any = {
        name: fieldName,
      };

      if (context) {
        condition.context = context;
      }

      if (contextType) {
        condition.contextType = contextType;
      }

      if (!this.isValidSqlIdentifier(fieldName)) {
        return await APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          `Error: Invalid fieldName.`,
          HttpStatus.BAD_REQUEST
        );
      }

      const fetchFieldParams = await this.fieldsRepository.findOne({
        where: condition,
      });
      let order;
      if (sort?.length) {
        const orderKey = sort[1].toUpperCase();
        if (!this.isValidSqlIdentifier(sort[0])) {
          return await APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            `Error: Invalid sort field.`,
            HttpStatus.BAD_REQUEST
          );
        }
        order = `ORDER BY "${sort[0]}" ${orderKey}`;
      } else {
        order = `ORDER BY ${fieldName}_name ASC`;
      }
      if (fetchFieldParams?.sourceDetails?.source === "table") {
        let whereClause;
        let whereParams: any[] = [];
        if (controllingfieldfk) {
          if (!fetchFieldParams.dependsOn) {
            return await APIResponse.error(
              response,
              apiId,
              `No ControllingFields Found for this Field`,
              `NOT_FOUND`,
              HttpStatus.NOT_FOUND
            );
          }
          const foreignKeysArr = controllingfieldfk.map((fk) => fk.toString());
          const placeholders = foreignKeysArr
            .map((_, idx) => `$${idx + 1}`)
            .join(",");
          whereClause = `"${fetchFieldParams?.dependsOn}_id" IN(${placeholders})`;
          whereParams = foreignKeysArr;
        }

        dynamicOptions = await this.findDynamicOptions(
          fieldName,
          whereClause,
          offset,
          limit,
          order,
          optionName,
          whereParams
        );
      } else if (fetchFieldParams?.sourceDetails?.source === "jsonFile") {
        const filePath = path.join(
          process.cwd(),
          `${fetchFieldParams.sourceDetails.filePath}`
        );
        const getFieldValuesFromJson = JSON.parse(
          readFileSync(filePath, "utf-8")
        );

        if (controllingfieldfk) {
          dynamicOptions = getFieldValuesFromJson.options.filter(
            (option) => option?.controllingfieldfk === controllingfieldfk
          );
        } else {
          dynamicOptions = getFieldValuesFromJson;
        }
      } else {
        if (fetchFieldParams.fieldParams["options"] && controllingfieldfk) {
          dynamicOptions = fetchFieldParams?.fieldParams["options"].filter(
            (option: any) => option?.controllingfieldfk === controllingfieldfk
          );
        } else {
          dynamicOptions = fetchFieldParams?.fieldParams["options"];
        }
      }

      if (dynamicOptions.length === 0) {
        return await APIResponse.error(
          response,
          apiId,
          `No data found in ${fieldName} table`,
          `NOT_FOUND`,
          HttpStatus.NOT_FOUND
        );
      }

      // const queryData = dynamicOptions.map((result) => ({
      //   value: result?.value,
      //   label: result?.name,
      //   createdAt: result?.createdAt,
      //   updatedAt: result?.updatedAt,
      //   createdBy: result?.createdBy,
      //   updatedBy: result?.updatedBy,
      // }));

      /* Structing Into new Format */

      const queryData = dynamicOptions.map((item) => {
        const keys = Object.keys(item);
        const valueField = keys.find((key) => key.endsWith("_id")) || keys[0];
        const labelField = keys.find((key) => key.endsWith("_name")) || keys[1];

        return {
          value: item[valueField],
          label: item[labelField],
          ...Object.fromEntries(
            Object.entries(item).filter(
              ([key]) => !["value", "label"].includes(key)
            )
          ),
        };
      });

      const result = {
        totalCount: parseInt(dynamicOptions[0]?.total_count, 10),
        fieldId: fetchFieldParams?.fieldId,
        values: queryData,
      };

      // Raw payload for the caching wrapper; it writes the success response.
      return result;
    } catch (e) {
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error: ${e.message}`);
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  public async deleteFieldOptions(requiredData, response) {
    const apiId = APIID.FIELD_OPTIONS_DELETE;
    try {
      let result: any = {};
      const condition: any = {
        name: requiredData.fieldName,
      };

      // If `context` and `contextType` are not provided, in that case check those fields where both `context` and `contextType` are null.
      const removeOption =
        requiredData.option !== null ? requiredData.option : null;

      if (requiredData.context !== null) {
        condition.context = requiredData.context;
      }
      if (requiredData.contextType) {
        condition.contextType = requiredData.contextType;
      }
      condition.name = requiredData.fieldName;

      // Fetch the total number of matching rows
      const totalCount = await this.fieldsRepository.count({
        where: condition,
      });
      if (totalCount > 1) {
        return await APIResponse.error(
          response,
          apiId,
          `Please select additional filters. The deletion cannot proceed because multiple fields have the same name.`,
          `BAD_REQUEST`,
          HttpStatus.BAD_REQUEST
        );
      }

      const getField = await this.fieldsRepository.findOne({
        where: condition,
      });

      if (!getField) {
        return await APIResponse.error(
          response,
          apiId,
          `Field not found.`,
          `NOT_FOUND`,
          HttpStatus.NOT_FOUND
        );
      }

      //Delete data from source table
      if (getField?.sourceDetails?.source == "table") {
        if (!this.isValidSqlIdentifier(getField?.sourceDetails?.table)) {
          return await APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            `Error: Invalid source table name.`,
            HttpStatus.BAD_REQUEST
          );
        }

        const deleteParams: any[] = [];
        let whereCond = "";
        if (requiredData.option) {
          deleteParams.push(requiredData.option);
          whereCond = `WHERE "value"=$1`;
        }
        const query = `DELETE FROM public.${getField?.sourceDetails?.table} ${whereCond}`;
        const [_, affectedRow] = await this.fieldsRepository.query(
          query,
          deleteParams
        );

        if (affectedRow === 0) {
          return await APIResponse.error(
            response,
            apiId,
            `Fields option not found`,
            `NOT_FOUND`,
            HttpStatus.NOT_FOUND
          );
        }
        result = { affected: affectedRow };
      }
      //Delete data from fieldParams column
      if (getField?.sourceDetails?.source == "fieldparams") {
        // check options exits in fieldParams column or not
        const query = `SELECT * FROM public."Fields" WHERE "fieldId"=$1 AND "fieldParams" -> 'options' @> $2::jsonb`;
        const checkSourceData = await this.fieldsRepository.query(query, [
          getField.fieldId,
          JSON.stringify([{ value: removeOption }]),
        ]);

        if (checkSourceData.length > 0) {
          let fieldParamsOptions = checkSourceData[0].fieldParams.options;

          let fieldParamsData: any = {};
          if (fieldParamsOptions) {
            fieldParamsOptions = fieldParamsOptions.filter(
              (option) => option.name !== removeOption
            );
          }
          fieldParamsData =
            fieldParamsOptions.length > 0
              ? { options: fieldParamsOptions }
              : null;

          result = await this.fieldsRepository.update(
            { fieldId: getField.fieldId },
            { fieldParams: fieldParamsData }
          );
        } else {
          return await APIResponse.error(
            response,
            apiId,
            `Fields option not found`,
            `NOT_FOUND`,
            HttpStatus.NOT_FOUND
          );
        }
      }
      if (result.affected > 0) {
        await this.invalidateFieldDefinitionCaches(getField?.tenantId);
        return await APIResponse.success(
          response,
          apiId,
          result,
          HttpStatus.OK,
          "Field Options deleted successfully."
        );
      }
    } catch (e) {
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error: ${e.message}`);
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async findDynamicOptions(
    tableName,
    whereClause?: any,
    offset?: any,
    limit?: any,
    order?: any,
    optionSelected?: any,
    whereParams: any[] = []
  ) {
    try {
      if (!this.isValidSqlIdentifier(tableName)) {
        return null;
      }

      const orderCond = order || "";
      const offsetCond = offset ? `offset ${offset}` : "";
      const limitCond = limit ? `limit ${limit}` : "";
      const conditions = [];
      const params: any[] = [...whereParams];

      if (whereClause) {
        conditions.push(`${whereClause}`);
      }

      // Apply default filter to fetch only active records
      conditions.push(`is_active=1`);

      if (optionSelected) {
        params.push(`%${optionSelected}%`);
        conditions.push(`"${tableName}_name" ILike $${params.length}`);
      }

      const whereCond = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

      const query = `SELECT *,COUNT(*) OVER() AS total_count FROM public."${tableName}" ${whereCond} ${orderCond} ${offsetCond} ${limitCond}`;

      const result = await this.fieldsRepository.query(query, params);
      if (!result) {
        return null;
      }

      return result;
    } catch (error) {
      return null;
    }
  }
  async findCustomFields(
    context: string,
    contextType?: string[],
    getFields?: string[]
  ) {
    const condition: any = {
      context,
      ...(contextType?.length
        ? { contextType: In(contextType.filter(Boolean)) }
        : {}),
      ...(getFields?.includes("All")
        ? {}
        : getFields?.length
          ? { name: In(getFields.filter(Boolean)) }
          : {}),
    };

    const validContextTypes = contextType?.filter(Boolean);
    if (validContextTypes?.length) {
      condition.contextType = In(validContextTypes);
    } else {
      condition.contextType = IsNull();
    }

    const customFields = await this.fieldsRepository.find({ where: [condition, {context: IsNull(), contextType: IsNull()}] });
    
    return customFields;
  }

  async findFieldValues(contextId: string, context: string) {
    let query = "";
    if (context === "COHORT") {
      query = `SELECT C."cohortId",F."fieldId",F."value" FROM public."Cohort" C 
    LEFT JOIN public."FieldValues" F
    ON C."cohortId" = F."itemId" where C."cohortId" =$1`;
    } else if (context === "USERS") {
      query = `SELECT U."userId",F."fieldId",F."value" FROM public."Users" U 
    LEFT JOIN public."FieldValues" F
    ON U."userId" = F."itemId" where U."userId" =$1`;
    }

    const result = await this.fieldsRepository.query(query, [contextId]);
    return result;
  }

  // OPTIMIZED VERSION - Much faster alternative to avoid JSON aggregation
  // One shared userfilter cache for all three call sites (user search, cohort
  // search, cron). A null result is never cached.
  async filterUserUsingCustomFieldsOptimized(context: string, stateDistBlockData: any) {
    if (context !== "COHORT" && context !== "USERS") {
      return null;
    }
    if (!stateDistBlockData || Object.keys(stateDistBlockData).length === 0) {
      return null;
    }

    return this.cacheService.getOrLoad<string[]>({
      namespace: "userfilter",
      key: `${context}:${hashCacheKey(stateDistBlockData)}`,
      ttlSeconds: USERFILTER_TTL_SECONDS,
      loader: () => this.filterUserUsingCustomFieldsUncached(context, stateDistBlockData),
    });
  }

  private async filterUserUsingCustomFieldsUncached(context: string, stateDistBlockData: any) {

    const idColumn = context === "COHORT" ? `c."cohortId"` : `u."userId"`;
    const baseTable = context === "COHORT" ? `"Cohort" c` : `"Users" u`;

    // Each field filter becomes one JOIN — replaces correlated EXISTS subqueries
    const joins: string[] = [];
    let paramIndex = 1;
    const queryParams: any[] = [];

    for (const [fieldName, fieldValues] of Object.entries(stateDistBlockData)) {
      const values = Array.isArray(fieldValues) ? fieldValues : [fieldValues];
      // Temporary: identify which custom field drives the heavy FieldValues && ARRAY query
      LoggerUtil.log(
        `Custom field filter query: context=${context} field=${fieldName} valueCount=${values.length}`,
        "FieldsService.filterUserUsingCustomFields"
      );
      const valuePlaceholders = values.map(() => `$${paramIndex++}`);
      queryParams.push(...values);
      queryParams.push(fieldName, context);
      const nameParam = paramIndex++;
      const ctxParam = paramIndex++;

      joins.push(`
        JOIN "FieldValues" fv${joins.length} ON fv${joins.length}."itemId" = ${idColumn}
          AND fv${joins.length}."value" && ARRAY[${valuePlaceholders.join(",")}]
        JOIN "Fields" f${joins.length} ON f${joins.length}."fieldId" = fv${joins.length}."fieldId"
          AND f${joins.length}."name" = $${nameParam}
          AND (f${joins.length}.context IN($${ctxParam}, 'NULL', 'null', '') OR f${joins.length}.context IS NULL)`);
    }

    const query = `SELECT DISTINCT ${idColumn} as "itemId" FROM ${baseTable} ${joins.join(" ")}`;

    const queryData = await this.fieldsValuesRepository.query(query, queryParams);
    const result = queryData.length > 0 ? queryData.map((item) => item.itemId) : null;
    return result;
  }

  async filterUserUsingCustomFields(context: string, stateDistBlockData: any) {
    return this.filterUserUsingCustomFieldsOptimized(context, stateDistBlockData);
  }

  async getFieldValuesData(
    id: string,
    context: string,
    contextType?: string,
    getFields?: string[],
    requiredFieldOptions?: boolean
  ) {
    let customField;
    const fieldsArr = [];
    const [filledValues, customFields] = await Promise.all([
      this.findFieldValues(id, context),
      this.findCustomFields(context, [contextType], getFields),
    ]);
    const filledValuesMap = new Map(
      filledValues.map((item) => [item.fieldId, item.value])
    );
    if (customFields) {
      for (const data of customFields) {
        const fieldValue = filledValuesMap.get(data?.fieldId);
        customField = {
          fieldId: data?.fieldId,
          name: data?.name,
          label: data?.label,
          order: data?.ordering,
          isRequired: data?.fieldAttributes?.isRequired,
          isEditable: data?.fieldAttributes?.isEditable,
          isHidden: data?.fieldAttributes?.isHidden,
          isMultiSelect: data.fieldAttributes
            ? data.fieldAttributes["isMultiSelect"]
            : "",
          maxSelections: data.fieldAttributes
            ? data.fieldAttributes["maxSelections"]
            : "",
          type: data?.type || "",
          value: fieldValue || "",
        };

        if (
          requiredFieldOptions == true &&
          (data?.dependsOn == "" || data?.dependsOn == undefined)
        ) {
          if (data?.sourceDetails?.source === "table") {
            const dynamicOptions = await this.findDynamicOptions(
              data?.sourceDetails?.table
            );
            customField.options = dynamicOptions;
          } else if (data?.sourceDetails?.source === "jsonFile") {
            const filePath = path.join(
              process.cwd(),
              `${data?.sourceDetails?.filePath}`
            );
            customField = JSON.parse(readFileSync(filePath, "utf-8"));
          } else {
            customField.options = data?.fieldParams?.["options"] || null;
          }
        } else {
          customField.options = null;
        }
        fieldsArr.push(customField);
      }
    }

    return fieldsArr;
  }

  async getEditableFieldsAttributes(tenantId: string) {
    let tenantData = tenantId ? tenantId : 'default'
    const getFieldsAttributesQuery = `
          SELECT * 
          FROM "public"."Fields" 
          WHERE "fieldAttributes"->>'isEditable' = $1; 
        `;        
    const getFieldsAttributesParams = ["true"];
    return await this.fieldsRepository.query(
      getFieldsAttributesQuery,
      getFieldsAttributesParams
    );
  }

  async updateCustomFields(itemId, data, fieldAttributesAndParams, additionalData?: { tenantId?: string, contextType?: string, createdBy?: string, updatedBy?: string }) {
    // Ensure value is stored as an array
    if (!Array.isArray(data.value)) {
      data.value = [data.value]; // Convert single value to array
    }

    const result: any = await this.fieldsValuesRepository.update(
      { itemId, fieldId: data.fieldId },
      { value: data.value }
    );

    let newResult;
    if (result.affected === 0) {
      newResult = await this.fieldsValuesRepository.save({
        itemId,
        fieldId: data.fieldId,
        value: data.value,
        tenantId: additionalData.tenantId,
        contextType: additionalData.contextType,
        createdBy: additionalData.createdBy,
        updatedBy: additionalData.updatedBy,
      });
    }

    Object.assign(result, newResult);
    result["correctValue"] = true;
    return result;
  }

  async updateUserCustomFields(itemId, data, fieldAttributesAndParams, additionalData?: { tenantId?: string, contextType?: string, createdBy?: string, updatedBy?: string }) {
    // Ensure value is stored as an array
    if (!Array.isArray(data.value)) {
      data.value = [data.value];
    }
  
    const result = await this.fieldsValuesRepository.insert({
      itemId,
      fieldId: data.fieldId,
      value: data.value,
      tenantId: additionalData.tenantId,
      contextType: additionalData.contextType,
      createdBy: additionalData.createdBy,
      updatedBy: additionalData.updatedBy,
    });
  
    return {
      ...result,
      correctValue: true,
    };
  }

  async getFieldIdByLabel(label: string, tenantId?: string) {
    const whereCondition: any = { label: label };
    if (tenantId) {
      whereCondition.tenantId = tenantId;
    }
    
    const response = await this.fieldsRepository.findOne({
      where: whereCondition,
      select: ['fieldId']
    });
    return response?.fieldId || null;
  }
  
  validateFieldValue(field: any, value: any) {
    try {
      const fieldInstance = FieldFactory.createField(
        field.type,
        field.fieldAttributes,
        field.fieldParams
      );
      const isValid = fieldInstance.validate(value);
      return isValid;
    } catch (e) {
      LoggerUtil.error(`${API_RESPONSES.SERVER_ERROR}`, `Error: ${e.message}`);
      return { error: e };
    }
  }

  getFieldValueForMultiselect(isMultiSelect: boolean, fieldValue: any) {
    if (isMultiSelect) {
      return fieldValue.split(",");
    }
    return fieldValue;
  }

  mappedFields(fieldDataList, tenantId) {
    const mappedFields: SchemaField[] = fieldDataList.map((field) => {
      const options =
        field.fieldParams?.options?.map((opt) => ({
          label: opt.label,
          value: opt.value,
        })) || [];

      // let fieldValidation = field.fieldAttributes[tenantId] || field.fieldAttributes["default"];
      let fieldValidation = field.fieldAttributes;

      return {
        label: field.label,
        name: field.name,
        type: field.type,
        coreField: 0,
        isRequired: field?.fieldAttributes?.isRequired || false,
        isEditable: field.fieldAttributes?.isEditable ?? null,
        isHidden: field.fieldAttributes?.isHidden ?? null,
        isPIIField: field.fieldAttributes?.isPIIField ?? null,
        placeholder: field.fieldAttributes?.placeholder ?? "",
        validation: fieldValidation || [],
        options: options,
        isMultiSelect: field.fieldAttributes?.isMultiSelect ?? false,
        maxSelections: field.fieldAttributes?.maxSelections ?? null,
        hint: field.fieldAttributes?.hint || null,
        pattern: field?.fieldAttributes?.pattern ?? null,
        maxLength: field.maxLength ?? null,
        minLength: field.minLength ?? null,
        fieldId: field.fieldId ?? null,
        dependsOn: field.dependsOn ?? false,
        sourceDetails: field.sourceDetails ?? null,
        ordering: field.ordering ?? null,
        default: field?.fieldAttributes?.default ?? null,
      };
    });
    return mappedFields;
  }

  /* This function Fetches the Custom Field Enteres By User. Here
       Here It convert the Value into Real Option.
       Used in getUserDetails API as of Now.
    */
  public async getCustomFieldDetails(
    itemId: string,
    tableName: string,
    fieldOption?: boolean
  ) {
    let joinCond;
    if (tableName === "Users") {
      joinCond = `fv."itemId" = u."userId"`;
    } else if (tableName === "Cohort") {
      joinCond = `fv."itemId" = u."cohortId"`;
    }
    try {
      const query = `
      SELECT DISTINCT 
        f."fieldId",
        f."label", 
        fv."value", 
        f."type", 
        f."fieldParams",
        f."sourceDetails"
      FROM public."${tableName}" u
      LEFT JOIN (
        SELECT DISTINCT ON (fv."fieldId", fv."itemId") fv.*
        FROM public."FieldValues" fv
      ) fv ON ${joinCond}
      INNER JOIN public."Fields" f ON fv."fieldId" = f."fieldId"
      WHERE fv."itemId" = $1;
    `;

      let result = await this.fieldsRepository.query(query, [itemId]);
      result = result.map(async (data) => {
        const allIds = data.value;
        let optionValues;

        // let processedValue = data.value;
        let selectedValues = data.value;
        const allFieldsOptions = data?.fieldParams?.options
          ? data.fieldParams.options
          : null;
        let processedValue = [];
        let allSelectedValues;

        if (data.sourceDetails) {
          if (data.sourceDetails.source === "fieldparams") {
            allFieldsOptions.forEach((option) => {
              const selectedOptionKey = option.value;

              if (data.type === "checkbox" || data.type === "drop_down") {
                if (selectedValues.includes(selectedOptionKey)) {
                  allSelectedValues = {
                    id: option?.value,
                    value: option?.value,
                    label: option?.label,
                  };
                  processedValue.push(allSelectedValues);
                }
              } else {
                if (selectedValues.includes(selectedOptionKey)) {
                  allSelectedValues = {
                    id: option?.name,
                    value: option?.value,
                    label: option?.label,
                    order: option?.order,
                  };
                  processedValue.push(allSelectedValues);
                }
              }
            });
          } else if (data.sourceDetails.source === "table") {
            const whereCond = `"${data.sourceDetails.table}_id" IN (${allIds})`;
            const labels = await this.findDynamicOptions(
              data.sourceDetails.table,
              whereCond
            );
            const tableName = data.sourceDetails.table;

            // Dynamically construct field names
            const idField = `${tableName}_id`;
            const nameField = `${tableName}_name`;

            processedValue = labels.map((data) => ({
              id: data[idField],
              value: data[nameField],
            }));
          } else if (data.sourceDetails?.externalsource) {
              processedValue = data?.value
          }
        } else {
          // Parse JSON values if the field type is json
          if (data.type === "json") {
            processedValue = selectedValues.map((value) => {
              try {
                return typeof value === 'string' ? JSON.parse(value) : value;
              } catch (error) {
                // If parsing fails, return the raw value
                return value;
              }
            });
          } else {
            processedValue = selectedValues;
          }
        }
        delete data.fieldParams;
        delete data.sourceDetails;
        delete data.value;

        return {
          ...data,
          selectedValues: processedValue,
        };
      });
      result = await Promise.all(result);
      return result;
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`
      );
    }
  }

  /**
   * Batch fetch custom fields for multiple items (optimized for N+1 query problem)
   * @param itemIds - Array of item IDs (userIds or cohortIds)
   * @param tableName - Table name ('Users' or 'Cohort')
   * @returns Object mapping itemId to their custom fields array
   */
  public async getBulkCustomFieldDetails(
    itemIds: string[],
    tableName: string
  ): Promise<Record<string, any[]>> {
    if (!itemIds || itemIds.length === 0) {
      return {};
    }

    // Per-owner bulk hydration: ufields:{userId} for Users, cfields:{cohortId}
    // for Cohort. Both declare dependsOn fieldsdef, so one epoch bump makes
    // every owner's entries stale at once.
    if (tableName === "Users" || tableName === "Cohort") {
      const nsPrefix = tableName === "Users" ? "ufields" : "cfields";
      const hydrated = await this.cacheService.bulkGetOrLoad<any[]>({
        ids: itemIds,
        namespaceFor: (id) => `${nsPrefix}:${id}`,
        dependsOn: ["fieldsdef"],
        ttlSeconds: UFIELDS_TTL_SECONDS,
        loader: async (missingIds) => {
          const fetched = await this.fetchBulkCustomFieldDetails(missingIds, tableName);
          return new Map(Object.entries(fetched));
        },
      });

      const result: Record<string, any[]> = {};
      itemIds.forEach((id) => {
        result[id] = hydrated.get(id) ?? [];
      });
      return result;
    }

    return this.fetchBulkCustomFieldDetails(itemIds, tableName);
  }

  private async fetchBulkCustomFieldDetails(
    itemIds: string[],
    tableName: string
  ): Promise<Record<string, any[]>> {
    let joinCond: string;
    if (tableName === "Users") {
      joinCond = `fv."itemId" = u."userId"`;
    } else if (tableName === "Cohort") {
      joinCond = `fv."itemId" = u."cohortId"`;
    }

    
    try {
      // Single query to fetch all custom fields for all items
      const query = `
      SELECT DISTINCT 
        fv."itemId",
        f."fieldId",
        f."label", 
        fv."value", 
        f."type", 
        f."fieldParams",
        f."sourceDetails",
        fv."createdAt",
        fv."updatedAt",
        fv."createdBy",
        fv."updatedBy"
      FROM public."${tableName}" u
      LEFT JOIN (
        SELECT DISTINCT ON (fv."fieldId", fv."itemId") fv.*
        FROM public."FieldValues" fv
        WHERE fv."itemId" = ANY($1)
      ) fv ON ${joinCond}
      INNER JOIN public."Fields" f ON fv."fieldId" = f."fieldId"
      WHERE fv."itemId" = ANY($1)
      ORDER BY fv."itemId", f."fieldId";
    `;

      let results = await this.fieldsRepository.query(query, [itemIds]);

      // Process all results
      const processedResults = await Promise.all(
        results.map(async (data) => {
          const allIds = data.value;
          let processedValue = [];
          let allSelectedValues;
          const selectedValues = data.value;
          const allFieldsOptions = data?.fieldParams?.options
            ? data.fieldParams.options
            : null;

          if (data.sourceDetails) {
            if (data.sourceDetails.source === "fieldparams") {
              allFieldsOptions.forEach((option) => {
                const selectedOptionKey = option.value;

                if (data.type === "checkbox" || data.type === "drop_down") {
                  if (selectedValues.includes(selectedOptionKey)) {
                    allSelectedValues = {
                      id: option?.value,
                      value: option?.value,
                      label: option?.label,
                    };
                    processedValue.push(allSelectedValues);
                  }
                } else {
                  if (selectedValues.includes(selectedOptionKey)) {
                    allSelectedValues = {
                      id: option?.name,
                      value: option?.value,
                      label: option?.label,
                      order: option?.order,
                    };
                    processedValue.push(allSelectedValues);
                  }
                }
              });
            } else if (data.sourceDetails.source === "table") {
              const whereCond = `"${data.sourceDetails.table}_id" IN (${allIds})`;
              const labels = await this.findDynamicOptions(
                data.sourceDetails.table,
                whereCond
              );
              const tableName = data.sourceDetails.table;

              const idField = `${tableName}_id`;
              const nameField = `${tableName}_name`;

              processedValue = labels.map((data) => ({
                id: data[idField],
                value: data[nameField],
              }));
            } else if (data.sourceDetails?.externalsource) {
              processedValue = data?.value;
            }
          } else {
            // Parse JSON values if the field type is json
            if (data.type === "json") {
              processedValue = selectedValues.map((value) => {
                try {
                  return typeof value === 'string' ? JSON.parse(value) : value;
                } catch (error) {
                  // If parsing fails, return the raw value
                  return value;
                }
              });
            } else {
              processedValue = selectedValues;
            }
            // processedValue = selectedValues;
          }

          return {
            itemId: data.itemId,
            fieldId: data.fieldId,
            label: data.label,
            type: data.type,
            selectedValues: processedValue,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy,
            updatedBy: data.updatedBy,
          };
        })
      );

      // Group by itemId
      const groupedByItemId: Record<string, any[]> = {};
      
      // Initialize all itemIds with empty arrays
      itemIds.forEach(itemId => {
        groupedByItemId[itemId] = [];
      });

      // Group results by itemId
      processedResults.forEach((field) => {
        if (!groupedByItemId[field.itemId]) {
          groupedByItemId[field.itemId] = [];
        }
        groupedByItemId[field.itemId].push({
          fieldId: field.fieldId,
          label: field.label,
          selectedValues: field.selectedValues,
          type: field.type,
          createdAt: field.createdAt,
          updatedAt: field.updatedAt,
          createdBy: field.createdBy,
          updatedBy: field.updatedBy,
        });
      });

      return groupedByItemId;
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error in getBulkCustomFieldDetails: ${error.message}`
      );
      // Return empty object for all items on error
      const emptyResult: Record<string, any[]> = {};
      itemIds.forEach(itemId => {
        emptyResult[itemId] = [];
      });
      return emptyResult;
    }
  }

  /**
   * Single invalidation point for every field-DEFINITION write
   * (POST /fields/create, PATCH /fields/update/:fieldId,
   * DELETE /fields/options/delete/:fieldName).
   *
   *  - `fieldsdef` is the global epoch. Every definition-dependent read
   *    (ufields, cfields, cohort, cohortmember, fields, form) declares it as
   *    a dependsOn, so this one INCR invalidates them across ALL tenants —
   *    which matters because a global (tenantId IS NULL) field definition
   *    affects every tenant and we cannot enumerate them.
   *  - the writing tenant's own `fields:{t}` / `form:{t}` are bumped
   *    explicitly as well, so the two move together rather than relying on
   *    the epoch alone.
   *  - forms embed field definitions, hence the form bump.
   */
  private async invalidateFieldDefinitionCaches(tenantId?: string): Promise<void> {
    await this.cacheService.invalidate([
      "fieldsdef",
      "fields:global",
      "form:global",
      ...(tenantId ? [`fields:${tenantId}`, `form:${tenantId}`] : []),
    ]);
  }

  /**
   * Tenants a user maps to — used to bump userlist:{t} from write paths that
   * only know the userId. Empty for non-user itemIds. Never throws: a failed
   * lookup must not turn an already-committed write into an error response
   * (the userfilter/ufields bumps still run; only the userlist bump is lost,
   * and its 3-min TTL bounds the exposure).
   */
  private async getUserTenantIds(userId: string): Promise<string[]> {
    try {
      const rows = await this.fieldsValuesRepository.query(
        `SELECT "tenantId" FROM public."UserTenantMapping" WHERE "userId" = $1`,
        [userId]
      );
      return rows.map((r) => r.tenantId).filter(Boolean);
    } catch (error) {
      LoggerUtil.warn(`Tenant lookup for cache invalidation failed: ${error.message}`, "FieldsService");
      return [];
    }
  }

  public async getFieldsByIds(fieldIds: string[]) {
    return this.fieldsRepository.find({
      where: {
        fieldId: In(fieldIds),
      },
    });
  }
  async deleteFieldValues(
    fieldValuesDeleteDto: FieldValuesDeleteDto,
    response: Response
  ) {
    const apiId = APIID.FIELDVALUES_DELETE;
    try {
      const fieldValues = fieldValuesDeleteDto.fieldValues;

      // Create the list of conditions from fieldValues
      const conditions = fieldValues.map((value) => ({
        fieldId: value.fieldId,
        itemId: value.itemId,
      }));

      // Use QueryBuilder to delete matching records
      const result = await this.fieldsValuesRepository
        .createQueryBuilder()
        .delete()
        .from("FieldValues")
        .where(
          conditions
            .map(
              (condition, index) =>
                `(fieldId = :fieldId${index} AND itemId = :itemId${index})`
            )
            .join(" OR "),
          conditions.reduce((acc, condition, index) => {
            acc[`fieldId${index}`] = condition.fieldId;
            acc[`itemId${index}`] = condition.itemId;
            return acc;
          }, {})
        )
        .execute();

      const deletedItemIds = [...new Set(conditions.map((c) => c.itemId))];
      const tenantIdLists = await Promise.all(deletedItemIds.map((id) => this.getUserTenantIds(id)));
      await this.cacheService.invalidate([
        ...deletedItemIds.map((id) => `ufields:${id}`),
        ...deletedItemIds.map((id) => `cfields:${id}`),
        "userfilter",
        ...[...new Set(tenantIdLists.flat())].map((t) => `userlist:${t}`),
      ]);

      const apiRes = await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        "Field Values deleted successfully."
      );

      const auditCtx = getAuditContext();
      this.emitAuditSafely({
        entityType: "FIELD_VALUE",
        entityId: "MULTIPLE",
        eventAction: "DELETED",
        ...auditCtx,
        metadata: {
          deletedFieldValues: fieldValuesDeleteDto.fieldValues
        }
      });
      return apiRes;
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      const errorMessage = e?.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }
}
