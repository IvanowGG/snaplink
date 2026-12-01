/** An error that maps directly onto an HTTP response. */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly error: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFound = (message: string) => new HttpError(404, 'Not Found', message);
export const conflict = (message: string) => new HttpError(409, 'Conflict', message);
export const badRequest = (message: string) => new HttpError(400, 'Bad Request', message);
export const gone = (message: string) => new HttpError(410, 'Gone', message);
export const unauthorized = (message: string) => new HttpError(401, 'Unauthorized', message);
