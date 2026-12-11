/**
 * 生成 Cloudflare Pages Secret 所需的加盐 PBKDF2 密码哈希与 Token 签名密钥:
 *   bun scripts/d1-hash-password.ts "<共享口令>"
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto'

const [password] = process.argv.slice(2)
if (!password) {
  console.error('用法: bun scripts/d1-hash-password.ts "<共享口令>"')
  process.exit(1)
}

const ITER = 310_000
const salt = randomBytes(16)
const hash = pbkdf2Sync(password.normalize('NFKC'), salt, ITER, 32, 'sha256')
const tokenSecret = randomBytes(32).toString('hex')

console.log('--- 配置到 Cloudflare Pages → Settings → Environment variables (Secret) ---\n')
console.log(`LEDGER_PASSWORD_HASH=pbkdf2$${ITER}$${salt.toString('hex')}$${hash.toString('hex')}`)
console.log(`LEDGER_TOKEN_SECRET=${tokenSecret}`)
console.log('\n本地开发可将上述两行写入 .dev.vars (已被 gitignore 或切勿提交)。')
