export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: {
    last_row_id?: number;
    changes?: number;
  };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
}

export type UserRole = 'ketua' | 'pengurus' | 'bendahara' | 'anggota';

export interface AuthSession {
  userId: number;
  username: string;
  role: UserRole;
  sessionId: string;
  csrfToken: string;
}

export interface WorkerHelpers {
  jsonResponse: (
    data: unknown,
    status: number,
    request: Request,
    env: Env,
    extraHeaders?: Record<string, string>
  ) => Response;
  cleanOptionalText: (val: unknown, maxLen?: number) => string | null;
  getClientIp: (request: Request) => string;
  logActivity: (
    env: Env,
    params: {
      userId: number | null;
      username: string | null;
      role: string | null;
      aksi: string;
      modul: string;
      detail: string | null;
      ipAddress: string;
    }
  ) => Promise<void>;
  sha256Hex: (value: string) => Promise<string>;
}
