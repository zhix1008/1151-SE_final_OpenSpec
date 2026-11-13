export class HttpError extends Error {
 constructor(public status: number, public code: string, message: string, public details:Record<string,unknown>={}) { super(message); }
}
export function ensure(condition: unknown, code: string, message: string, status = 409): asserts condition {
 if (!condition) throw new HttpError(status, code, message);
}
