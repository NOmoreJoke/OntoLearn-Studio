import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const V3_ROOT = path.join(ROOT, 'apps', 'desktop', 'src', 'renderer', 'src', 'v3')

const RULES = [
  {
    id: 'no-bare-use-effect',
    appliesTo: (rel) => /\.(ts|tsx)$/.test(rel) && !rel.startsWith('hooks/'),
    test: (content) => /\buseEffect\s*\(/.test(content),
    message: '业务层禁止裸写 useEffect，请收敛至 v3/hooks/ 下的受控 Hook',
  },
  {
    id: 'no-imperative-timers',
    appliesTo: (rel) => /\.(ts|tsx)$/.test(rel),
    test: (content) =>
      /\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\(/.test(content),
    message: '禁止在 V3 源码中使用命令式定时器 (setTimeout/setInterval/rAF/rIC)',
  },
  {
    id: 'no-ts-ignore',
    appliesTo: (rel) => /\.(ts|tsx)$/.test(rel),
    test: (content) => /@ts-ignore|@ts-nocheck/.test(content),
    message: '禁止使用 @ts-ignore 或 @ts-nocheck 掩盖类型问题',
  },
  {
    id: 'pure-kernel-curricula-isolation',
    appliesTo: (rel) =>
      /\.(ts|tsx)$/.test(rel) && (rel.startsWith('kernel/') || rel.startsWith('curricula/')),
    test: (content) => /from\s+['"]react['"]|\b(window|document)\./.test(content),
    message: 'v3/kernel 与 v3/curricula 必须保持纯确定性，禁止依赖 React 或浏览器 DOM',
  },
  {
    id: 'no-raw-hex-in-css',
    appliesTo: (rel) => rel.endsWith('.css'),
    test: (content) => /#[0-9a-fA-F]{3,8}\b/.test(content),
    message: 'V3 CSS 禁止硬编码 Hex 色值，必须引用 tokens.css 中的设计令牌',
  },
]

function walkFiles(dir) {
  const results = []
  if (!fs.existsSync(dir)) {
    return results
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkFiles(full))
    } else if (entry.isFile()) {
      results.push(full)
    }
  }
  return results
}

function checkContent(relPath, content) {
  const normalizedRel = relPath.replaceAll('\\', '/').replace(/^.*\/v3\//, '')
  const failures = []
  for (const rule of RULES) {
    if (rule.appliesTo(normalizedRel) && rule.test(content)) {
      failures.push(`[${rule.id}] ${normalizedRel}: ${rule.message}`)
    }
  }
  return failures
}

const args = process.argv.slice(2)
const stdinIdx = args.indexOf('--stdin')
if (stdinIdx >= 0) {
  const virtualFile = args[stdinIdx + 1] ?? 'stages/virtual.tsx'
  const input = fs.readFileSync(0, 'utf8')
  const failures = checkContent(virtualFile, input)
  if (failures.length > 0) {
    console.error(failures.join('\n'))
    process.exit(1)
  }
  console.log(`V3 guardrail stdin pass: ${virtualFile}`)
  process.exit(0)
}

const files = walkFiles(V3_ROOT)
if (files.length === 0) {
  console.error('V3 directory not found or empty:', V3_ROOT)
  process.exit(1)
}

const allFailures = []
for (const file of files) {
  const rel = path.relative(V3_ROOT, file)
  const content = fs.readFileSync(file, 'utf8')
  allFailures.push(...checkContent(rel, content))
}

if (allFailures.length > 0) {
  console.error(allFailures.join('\n'))
  process.exit(1)
}

console.log(`V3 guardrails passed across ${files.length} files.`)
