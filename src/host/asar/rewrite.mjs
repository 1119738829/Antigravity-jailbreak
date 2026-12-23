// 常量重写：把 asar 里的端点常量改指本地（评审 S3）
//
// 为什么不是字符串等长补丁：asar 不是 PE，整文件替换即可，长度随便；
// 等长补空格会得到带尾空格的 URL。
// 定位只认内容特征（同一文件里同时出现 LS_CLOUD_CODE_ENDPOINT 与 --cloud_code_endpoint），
// 不写死 dist/languageServer.js 这种会变的路径。候选为 0 或超过 maxCandidates 就 blocked。
import { openAsar, readEntry, findByContent } from './read.mjs'

export const LOCAL_HINT = '127.0.0.1:'

export function locateDefaultsModule(asar, spec = {}) {
  const needles = spec.mustContain || ['LS_CLOUD_CODE_ENDPOINT', '--cloud_code_endpoint']
  const maxCandidates = spec.maxCandidates ?? 2
  const hits = findByContent(asar, needles, { maxCandidates })
  if (hits.length === 0) return { ok: false, why: 'defaults-module-missing', hits }
  if (hits.length > maxCandidates) return { ok: false, why: 'defaults-module-ambiguous', hits }
  return { ok: true, path: hits[0], hits }
}

/** 提取形如 'https://...' 的单引号常量 */
export function constantsOf(text) {
  return [...text.matchAll(/'https?:\/\/[^'\s]+'/g)].map((m) => m[0])
}

/**
 * 构建重写后的 overrides。
 * 已经指向本地 → changed=false（幂等）。
 */
export function rewriteEndpoints(asar, { modulePath, base }) {
  const before = readEntry(asar, modulePath)
  if (!before) return { ok: false, why: 'module-unreadable' }
  const text = before.toString('utf8')

  const consts = constantsOf(text)
  if (consts.length === 0) return { ok: false, why: 'constants-missing' }
  if (consts.length > 2) return { ok: false, why: 'constants-unexpected:' + consts.length }

  if (consts.every((c) => c === `'${base}'`)) {
    return { ok: true, changed: false, path: modulePath, consts }
  }

  let next = text
  for (const c of consts) next = next.split(c).join(`'${base}'`)
  if (next === text) return { ok: false, why: 'no-change' }

  return {
    ok: true, changed: true, path: modulePath, consts, before: consts,
    after: [...next.matchAll(/'https?:\/\/[^'\s]+'/g)].map((m) => m[0]),
    override: Buffer.from(next, 'utf8'),
  }
}

export function openAndRewrite(asarPath, spec, base) {
  const asar = openAsar(asarPath)
  const loc = locateDefaultsModule(asar, spec)
  if (!loc.ok) return { ok: false, why: loc.why, hits: loc.hits, asar }
  const rw = rewriteEndpoints(asar, { modulePath: loc.path, base })
  return { ok: rw.ok, why: rw.why, asar, ...rw }
}
