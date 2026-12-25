import {
  HTTP_STATUS_BY_ERROR,
  type ErrorBody,
  type ErrorCode,
} from "@unhash/shared";

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly detail: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, message: string, detail?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.detail = detail;
  }

  get status(): number {
    return HTTP_STATUS_BY_ERROR[this.code];
  }
}

export function toErrorBody(error: ApiError): ErrorBody {
  const body: ErrorBody = { code: error.code, message: error.message };
  if (error.detail !== undefined) body.detail = error.detail;
  return body;
}
