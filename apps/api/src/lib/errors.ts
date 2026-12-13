export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public details: Record<string, unknown> = {}) {
    super(message ?? code);
  }
}
export const badRequest = (code: string, msg?: string, details?: Record<string, unknown>) => new ApiError(400, code, msg, details);
export const unauthorized = (msg = 'Login required') => new ApiError(401, 'UNAUTHORIZED', msg);
export const forbidden = (code = 'FORBIDDEN', msg?: string) => new ApiError(403, code, msg);
export const notFound = (msg = 'Not found') => new ApiError(404, 'NOT_FOUND', msg);
export const conflict = (code: string, msg?: string) => new ApiError(409, code, msg);
/** Generic content policy error: never reveal which rule fired (dev guide §9). */
export const contentPolicy = () => new ApiError(422, 'CONTENT_POLICY', 'This request is not allowed under our content policy.');
