/**
 * Phase 5.5 — Typed error classes for SDK.
 */
export class GruveonError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'GruveonError';
    Object.setPrototypeOf(this, GruveonError.prototype);
  }
}

export class RateLimitError extends GruveonError {
  constructor(message: string, public readonly retryAfterSeconds?: number) {
    super(message, 429, 'rate_limit_exceeded');
    this.name = 'RateLimitError';
    Object.setPrototypeOf(this, RateLimitError.prototype);
  }
}

export class ScopeError extends GruveonError {
  constructor(message: string, public readonly required?: string) {
    super(message, 403, 'insufficient_scope');
    this.name = 'ScopeError';
    Object.setPrototypeOf(this, ScopeError.prototype);
  }
}

export class InvalidApiKeyError extends GruveonError {
  constructor(message = 'Invalid or expired API key') {
    super(message, 401, 'invalid_api_key');
    this.name = 'InvalidApiKeyError';
    Object.setPrototypeOf(this, InvalidApiKeyError.prototype);
  }
}
