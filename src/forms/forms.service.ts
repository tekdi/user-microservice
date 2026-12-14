import { BadRequestException, HttpStatus, Injectable } from "@nestjs/common";
import jwt_decode from "jwt-decode";
import { InjectRepository } from "@nestjs/typeorm";
import { Form } from "./entities/form.entity";
import { IsNull, Repository } from "typeorm";
import { FieldsService } from "../fields/fields.service";
import APIResponse from "src/common/responses/response";
import { CohortContextType } from "./utils/form-class";
import { FormCreateDto } from "./dto/form-create.dto";
import { FormUpdateDto } from "./dto/form-update.dto";
import { APIID } from "@utils/api-id.config";
import { API_RESPONSES } from "@utils/response.messages";
import { ConfigService } from "@nestjs/config";
import { CacheService } from "../cache/cache.service";

const FORM_TTL_SECONDS = 3600; // form:{tenantId}, 1 h

@Injectable()
export class FormsService {
  constructor(
    private readonly fieldsService: FieldsService,
    @InjectRepository(Form)
    private readonly formRepository: Repository<Form>,
    private readonly configService: ConfigService,
    private readonly cacheService: CacheService
  ) { }

  // dependsOn fieldsdef because forms embed field definitions — a definition
  // change must refresh this read.
  async getForm(requiredData, response) {
    const payload = await this.cacheService.getOrLoad({
      namespace: `form:${requiredData?.tenantId ?? "global"}`,
      key: `read:${requiredData?.context || "none"}:${requiredData?.contextType || "none"}`,
      dependsOn: ["fieldsdef"],
      ttlSeconds: FORM_TTL_SECONDS,
      loader: async () => {
        const result = await this.getFormPayload(requiredData, response);
        return response.headersSent ? null : result;
      },
    });
    if (payload === null || payload === undefined) {
      return; // error response already written inside the loader
    }
    return APIResponse.success(
      response,
      APIID.FORM_GET,
      payload,
      HttpStatus.OK,
      "Fields fetched successfully."
    );
  }

  private async getFormPayload(requiredData, response) {
    let apiId = APIID.FORM_GET;
    try {
      if (!requiredData.context && !requiredData.contextType) {
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          "Context in Query Params is required",
          HttpStatus.BAD_REQUEST
        );
      }


      const { context, contextType, tenantId } = requiredData;
      const validationResult = await this.validateFormInput(requiredData);

      if (validationResult.error) {
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          validationResult.error,
          HttpStatus.BAD_REQUEST
        );
      }

      const query: any = { context };

      if (contextType) {
        query.contextType = contextType;
      } else {
        query.contextType = null;
      }
      if (tenantId) {
        query.tenantId = tenantId;
      }

      const formData = await this.getFormData(query);
      if (!formData) {
        return APIResponse.error(
          response,
          apiId,
          "NOT_FOUND",
          "No Data found for this context OR Context Type",
          HttpStatus.NOT_FOUND
        );
      }

      // console.log(formData);
      
      const mappedResponse = await Promise.all(
        formData.fields.result.map(async (data) => {
          if (!data.coreField) {
            const whereClause = `"fieldId" = '${data.fieldId}'`;            
            const [customFieldData] = await this.fieldsService.getFieldData(
              whereClause,
              tenantId
            );
            customFieldData.validation = data.validation;
            customFieldData.order = data.order;            
            return { ...data, ...customFieldData };
          }
          return data;
        })
      );

      // Replace {{interfaceUrl}} and {{middlewareUrl}} with environment variable values
      const interfaceUrl = this.configService.get<string>("INTERFACE_URL") || "";
      const middlewareUrl = this.configService.get<string>("MIDDLEWARE_URL") || "";
      const processedResponse = this.replaceUrlPlaceholders(mappedResponse, interfaceUrl, middlewareUrl);

      const result = {
        formid: formData.formid,
        title: formData.title,
        fields: processedResponse,
      };

      // Raw payload for the caching wrapper; it writes the response.
      return result;
    } catch (error) {
      const errorMessage = error.message || "Internal server error";
      return APIResponse.error(
        response,
        apiId,
        "INTERNAL_SERVER_ERROR",
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async getFormData(whereClause): Promise<any> {
    let query = this.formRepository
      .createQueryBuilder("form")
      .select(["form.formid", "form.title", "form.fields"])
      .where("form.context = :context", { context: whereClause.context });

    if (whereClause.contextType !== undefined) {
      if (whereClause.contextType === null) {
        query = query.andWhere("form.contextType IS NULL");
      } else {
        query = query.andWhere("form.contextType = :contextType", {
          contextType: whereClause.contextType,
        });
      }
    }
    if (whereClause.tenantId) {
      query = query.andWhere("form.tenantId = :tenantId", {
        tenantId: whereClause.tenantId,
      });
    } else {
      query = query.andWhere("form.tenantId IS NULL");
    }
    const result = await query.getOne();
    return result || false;
  }

  async checkValidUserContextType() {
    const query = `select name from "Roles" r`;
    const roleName = await this.formRepository.query(query);
    return roleName;
  }

  private async getUserContextTypesFromDB(): Promise<string[]> {
    const roleNames = await this.checkValidUserContextType();
    return roleNames.map((role) => role.name.toUpperCase());
  }

  private async validateFormInput(
    requiredData: any
  ): Promise<{ error: string | null }> {
    delete requiredData.tenantId;
    const allowedKeys = ["context", "contextType", "userId"];
    const extraKeys = Object.keys(requiredData).filter(
      (key) => !allowedKeys.includes(key)
    );

    if (extraKeys.length > 0) {
      return {
        error: `Invalid keys provided: ${extraKeys.join(
          ", "
        )}. Only 'context', 'contextType' is allowed.`,
      };
    }

    const { context, contextType } = requiredData;

    if (context) {
      const validContextTypes = await this.getValidContextTypes(context);

      if (validContextTypes.length === 0) {
        return { error: `Invalid context: ${context}` };
      }
      if (contextType && !validContextTypes.includes(contextType)) {
        return {
          error: `Invalid contextType. For the context '${context}', it must be one of: ${validContextTypes.join(
            ", "
          )}`,
        };
      }
    }

    return { error: null };
  }


  private async getValidContextTypes(context: string): Promise<string[]> {
    switch (context.toLowerCase()) {
      case "users":
        return await this.getUserContextTypesFromDB();
      case "cohorts":
        return Object.values(CohortContextType);
      case "cohortmember":
        return ["COHORTMEMBER"];
      case "tenant":
        return ["TENANT"];
      case "placementproperty":
        return ["PLACEMENTPROPERTY"];
      case "placement":
        return ["PLACEMENT"];
      case "retention":
        return ["RETENTION"];
      case "donor":
        return ["DONOR"];
      case "admission":
        return ["ADMISSION"];
      default:
        return [];
    }
  }

  public async createForm(request, formCreateDto: FormCreateDto, response) {
    let apiId = APIID.FORM_CREATE;

    try {
      formCreateDto.contextType = formCreateDto.contextType.toUpperCase();
      formCreateDto.context = formCreateDto.context.toUpperCase();
      formCreateDto.title = formCreateDto.title.toUpperCase();

      formCreateDto.tenantId = formCreateDto?.tenantId?.trim()?.length
        ? formCreateDto.tenantId
        : null;
      const checkFormExists = await this.getFormDetail(
        formCreateDto.context,
        formCreateDto.contextType,
        formCreateDto.tenantId
      );

      if (checkFormExists.length) {
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          API_RESPONSES.FORM_EXISTS,
          HttpStatus.BAD_REQUEST
        );
      }

      const validForm = await this.validateFormFields(
        formCreateDto.fields?.result
      );

      if (!validForm) {
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          API_RESPONSES.INVALID_FORM,
          HttpStatus.BAD_REQUEST
        );
      }

      const validContextTypes = await this.getValidContextTypes(
        formCreateDto.context
      );
      if (validContextTypes.length === 0) {
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          API_RESPONSES.INVALID_CONTEXT(formCreateDto.context),
          HttpStatus.BAD_REQUEST
        );
      }
      if (
        formCreateDto.contextType &&
        !validContextTypes.includes(formCreateDto.contextType)
      ) {
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          API_RESPONSES.INVALID_CONTEXTTYPE(
            formCreateDto.context,
            validContextTypes.join(", ")
          ),
          HttpStatus.BAD_REQUEST
        );
      }

      const result = await this.formRepository.save(formCreateDto);

      await this.cacheService.invalidate([
        "form:global",
        ...(formCreateDto?.tenantId ? [`form:${formCreateDto.tenantId}`] : []),
      ]);

      return APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.FORM_CREATED_SUCCESSFULLY
      );
    } catch (error) {
      const errorMessage = error.message || "Internal server error";
      return APIResponse.error(
        response,
        apiId,
        "INTERNAL_SERVER_ERROR",
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  public async updateForm(formId: string, request, formUpdateDto: FormUpdateDto, response) {
    let apiId = APIID.FORM_UPDATE;

    try {
      const existingForm = await this.formRepository.findOne({
        where: { formid: formId },
      });

      if (!existingForm) {
        return APIResponse.error(
          response,
          apiId,
          "NOT_FOUND",
          API_RESPONSES.FORM_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      if (formUpdateDto.contextType) {
        formUpdateDto.contextType = formUpdateDto.contextType.toUpperCase();
      }
      if (formUpdateDto.context) {
        formUpdateDto.context = formUpdateDto.context.toUpperCase();
      }
      if (formUpdateDto.title) {
        formUpdateDto.title = formUpdateDto.title.toUpperCase();
      }
      if (formUpdateDto.fields) {
        const validForm = await this.validateFormFields(
          formUpdateDto.fields?.result
        );
        if (!validForm) {
          return APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            API_RESPONSES.INVALID_FORM,
            HttpStatus.BAD_REQUEST
          );
        }
      }

      const context = formUpdateDto.context || existingForm.context;
      const contextType = formUpdateDto.contextType || existingForm.contextType;

      if (formUpdateDto.context || formUpdateDto.contextType) {
        const validContextTypes = await this.getValidContextTypes(context);
        if (validContextTypes.length === 0) {
          return APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            API_RESPONSES.INVALID_CONTEXT(context),
            HttpStatus.BAD_REQUEST
          );
        }
        if (contextType && !validContextTypes.includes(contextType)) {
          return APIResponse.error(
            response,
            apiId,
            "BAD_REQUEST",
            API_RESPONSES.INVALID_CONTEXTTYPE(context, validContextTypes.join(", ")),
            HttpStatus.BAD_REQUEST
          );
        }
      }

      await this.formRepository.update(formId, formUpdateDto);

      const updatedForm = await this.formRepository.findOne({
        where: { formid: formId },
      });

      return APIResponse.success(
        response,
        apiId,
        updatedForm,
        HttpStatus.OK,
        API_RESPONSES.FORM_UPDATED_SUCCESSFULLY
      );
    } catch (error) {
      const errorMessage = error.message || "Internal server error";
      return APIResponse.error(
        response,
        apiId,
        "INTERNAL_SERVER_ERROR",
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  private async validateFormFields(formFields) {
    const fieldIds = [];
    if (Array.isArray(formFields)) {
      for (const element of formFields) {
        if (element["coreField"] === 0 && element["fieldId"]?.trim().length) {
          fieldIds.push(element["fieldId"]);
        } else if (
          (element["coreField"] === 0 && !element["fieldId"]) ||
          (element["coreField"] === 1 && element["fieldId"] != null)
        ) {
          return false;
        }
      }

      const fieldsData = await this.fieldsService.getFieldsByIds(fieldIds);

      if (fieldsData.length === fieldIds.length) {
        return true;
      }
      return false;
    }
  }

  async getFormDetail(context: string, contextType: string, tenantId: string) {
    return await this.formRepository.find({
      where: {
        context,
        contextType,
        tenantId: tenantId || IsNull(),
      },
    });
  }

  /**
   * Recursively replace {{interfaceUrl}} and {{middlewareUrl}} placeholders with actual environment variable values
   * @param data - The data object or array to process
   * @param interfaceUrl - The INTERFACE_URL value from environment variable
   * @param middlewareUrl - The MIDDLEWARE_URL value from environment variable
   * @returns Processed data with replaced values
   */
  private replaceUrlPlaceholders(data: any, interfaceUrl: string, middlewareUrl: string): any {
    if (Array.isArray(data)) {
      return data.map((item) => this.replaceUrlPlaceholders(item, interfaceUrl, middlewareUrl));
    } else if (data !== null && typeof data === "object") {
      const processed: any = {};
      for (const key in data) {
        if (data.hasOwnProperty(key)) {
          if (typeof data[key] === "string") {
            // Replace {{interfaceUrl}} and {{middlewareUrl}} in string values
            let processedValue = data[key];
            processedValue = processedValue.replace(/\{\{interfaceUrl\}\}/g, interfaceUrl);
            processedValue = processedValue.replace(/\{\{middlewareUrl\}\}/g, middlewareUrl);
            processed[key] = processedValue;
          } else {
            // Recursively process nested objects
            processed[key] = this.replaceUrlPlaceholders(data[key], interfaceUrl, middlewareUrl);
          }
        }
      }
      return processed;
    } else if (typeof data === "string") {
      // Replace {{interfaceUrl}} and {{middlewareUrl}} in string values
      let processedValue = data;
      processedValue = processedValue.replace(/\{\{interfaceUrl\}\}/g, interfaceUrl);
      processedValue = processedValue.replace(/\{\{middlewareUrl\}\}/g, middlewareUrl);
      return processedValue;
    }
    return data;
  }
}
