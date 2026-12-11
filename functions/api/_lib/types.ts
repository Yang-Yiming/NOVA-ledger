/**
 * Cloudflare Pages Functions & D1 最小类型声明。
 * 保持零外部依赖,无需额外安装 @cloudflare/workers-types 即可通过 tsc 与单测。
 */

export interface D1ResultMeta {
  changes?: number
  last_row_id?: number
  served_by_region?: string
  served_by_primary?: boolean
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[]
  success: boolean
  meta?: D1ResultMeta
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  first<T = Record<string, unknown>>(): Promise<T | null>
  run(): Promise<D1Result>
}

export interface D1QueryExecutor {
  prepare(query: string): D1PreparedStatement
}

/** Cloudflare D1 Read Replication Sessions API */
export interface D1DatabaseSession extends D1QueryExecutor {
  getBookmark(): string | null
}

export interface D1Database extends D1QueryExecutor {
  withSession?(constraintOrBookmark?: string): D1DatabaseSession
}

export interface D1Env {
  DB: D1Database
  /** 推荐:由 bun scripts/d1-hash-password.ts 生成的 pbkdf2$<iter>$<salt>$<hash> */
  LEDGER_PASSWORD_HASH?: string
  /** 可选兜底:本地开发可直接设明文密码(服务端仍以 SHA-256 恒定时间比对) */
  LEDGER_PASSWORD?: string
  /** HMAC-SHA256 Token 签名密钥;未单独配置时复用密码哈希/密钥 */
  LEDGER_TOKEN_SECRET?: string
}

export interface PagesContext {
  request: Request
  env: D1Env
  params: Record<string, string | string[] | undefined>
}
