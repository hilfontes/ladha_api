export interface PageRequest {
  page: number;
  limit: number;
}

export interface PageResult<T> {
  items: T[];
  total: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function toPaginatedResponse<T>(
  result: PageResult<T>,
  request: PageRequest,
): PaginatedResponse<T> {
  return {
    items: result.items,
    total: result.total,
    page: request.page,
    limit: request.limit,
    totalPages: Math.max(1, Math.ceil(result.total / request.limit)),
  };
}
