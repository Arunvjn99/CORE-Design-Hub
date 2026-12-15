export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 502 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST') =>
  new ApiError(400, code, message);
export const unauthorized = () => new ApiError(401, 'UNAUTHENTICATED', 'Please sign in.');
export const forbidden = (message = 'You do not have access to this.') =>
  new ApiError(403, 'FORBIDDEN', message);
export const notFound = (what = 'It') => new ApiError(404, 'NOT_FOUND', `${what} was not found.`);
export const conflict = (message: string) => new ApiError(409, 'CONFLICT', message);
