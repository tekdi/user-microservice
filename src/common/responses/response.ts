import { v4 } from 'uuid';
import { Params } from './response-interface';
import { Response } from 'express';
export default class APIResponse {
  public static success<Type>(
    response: Response,
    id: string,
    result: Type,
    statusCode: number,
    successmessage: string
  ) {
    try {
      const params: Params = {
        resmsgid: v4(),
        status: 'successful',
        err: null,
        errmsg: null,
        successmessage: successmessage,
      };
      const resObj = {
        id,
        ver: '1.0',
        ts: new Date().toISOString(),
        params,
        responseCode: statusCode,
        result,
      };
      return response.status(statusCode).json(resObj);
    } catch (e) {
      return e;
    }
  }
  public static error(
    response: Response,
    id: string,
    error: string,
    errmsg: string,
     statusCode: number,
    // Optional: the request field the error is about (e.g. 'organisationCode'), sent as params.field
    field?: string
  ) {
    try {
      const params: Params = {
        resmsgid: v4(),
        status: 'failed',
        err: error,
        errmsg: errmsg,
        ...(field ? { field } : {}),
      };
      const resObj = {
        id,
        ver: '1.0',
        ts: new Date().toISOString(),
        params,
        responseCode: statusCode,
        result: {},
      };
      return response.status(statusCode).json(resObj);
    } catch (e) {
      return e;
    }
  }

  public static successWithTotal<Type>(
    response: Response,
    id: string,
    result: Type,
    totalCount: number,
    statusCode: number,
    successmessage: string
  ) {
    try {
      const params: Params = {
        resmsgid: v4(),
        status: 'successful',
        err: null,
        errmsg: null,
        successmessage: successmessage,
      };
      const resObj = {
        id,
        ver: '1.0',
        ts: new Date().toISOString(),
        params,
        responseCode: statusCode,
        result,
        total_count: totalCount,
      };
      return response.status(statusCode).json(resObj);
    } catch (e) {
      return e;
    }
  }
}
