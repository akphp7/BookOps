// An error we expect and want to explain to the caller, with its HTTP status.
export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
  }
}
