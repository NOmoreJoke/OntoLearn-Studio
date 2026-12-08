import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const V3_ROOT = path.join(ROOT, 'apps', 'desktop', 'src', 'renderer', 'src', 'v3')

const FORBIDDEN_UI_SUBSTRINGS = [
  '左侧：',
  '右侧：',
  'Stage 1',
  'Stage 2',
  'Stage 3',
  'Stage 4',
  'Stage 5',
  'isExam',
  'evaluateJinshiyuanRubric',
  'evaluateTeaCheck',
  'identityCollisions',
  'primaryKeyColumn',
  'uriTemplate',
  '390px',
  '1440px',
  '视口',
  '内滚动',
  '单列',
  '双视角',
  '规范码',
  'RDFLib',
  'pySHACL',
  '待开发',
  '待实现',
  'TBox',
  'ABox',
  '⊑',
  '水合',
  '坍缩',
  '悬空外键',
  'FORBIDDEN_OPERATION',
  'AUTO_EXECUTED',
  'BLOCKED_PRECONDITION',
  'PENDING_APPROVAL',
  'MUST_NOT',
]

const FORBIDDEN_UI_WORD_BOUNDARY_RE = /\b(Break|Build|Prove)\b/g

const FORBIDDEN_UI_ASCII_CI = [
  'stage 1',
  'stage 2',
  'stage 3',
  'stage 4',
  'stage 5',
  'isexam',
  'evaluatejinshiyuanrubric',
  'evaluateteacheck',
  'identitycollisions',
  'primarykeycolumn',
  'uritemplate',
  '390px',
  '1440px',
  'rdflib',
  'pyshacl',
  'tbox',
  'abox',
  'forbidden_operation',
  'auto_executed',
  'blocked_precondition',
  'pending_approval',
  'must_not',
]

const INTERNAL_CODE_ENUMS = new Set([
  'FORBIDDEN_OPERATION',
  'AUTO_EXECUTED',
  'BLOCKED_PRECONDITION',
  'PENDING_APPROVAL',
  'MUST_NOT',
])

const IGNORED_JSX_ATTRS = new Set(['className'])

const ENUM_PROP_NAMES = new Set(['type', 'status', 'code', 'op', 'action'])

function isInternalEnumLiteralUsage(node) {
  const text = node.text?.trim() ?? ''
  if (!INTERNAL_CODE_ENUMS.has(text)) return false

  const parent = node.parent
  if (!parent) return false

  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind
    if (
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsToken
    ) {
      return true
    }
  }
  if (ts.isCaseClause(parent) && parent.expression === node) {
    return true
  }
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
    const propName = ts.isIdentifier(parent.name) ? parent.name.text : ''
    if (ENUM_PROP_NAMES.has(propName)) {
      return true
    }
  }
  return false
}

function extractUiCopySegments(source, fileName = 'virtual.tsx') {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind)
  if (sf.parseDiagnostics && sf.parseDiagnostics.length > 0) {
    throw new Error(
      `TSX/TS 语法解析失败 (${fileName}): ${ts.flattenDiagnosticMessageText(sf.parseDiagnostics[0].messageText, ' ')}`,
    )
  }
  const segments = []

  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isTypeNode(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isInterfaceDeclaration(node)
    ) {
      return
    }

    if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sf)
      if (IGNORED_JSX_ATTRS.has(attrName) || attrName.startsWith('data-')) {
        return
      }
    }

    if (ts.isJsxText(node)) {
      const text = node.getText(sf).trim()
      if (text) segments.push(text)
      return
    }

    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      if (!isInternalEnumLiteralUsage(node)) {
        const text = node.text.trim()
        if (text) segments.push(node.text)
      }
      return
    }

    ts.forEachChild(node, visit)
  }

  visit(sf)
  return segments
}

function findJargonLeaks(source, fileName = 'virtual.tsx') {
  const segments = extractUiCopySegments(source, fileName)
  const hits = new Set()

  for (const seg of segments) {
    for (const sub of FORBIDDEN_UI_SUBSTRINGS) {
      if (seg.includes(sub)) {
        hits.add(sub)
      }
    }
    const wordMatches = seg.match(FORBIDDEN_UI_WORD_BOUNDARY_RE)
    if (wordMatches) {
      for (const wm of wordMatches) hits.add(wm)
    }
    const lower = seg.toLowerCase()
    for (const ci of FORBIDDEN_UI_ASCII_CI) {
      if (lower.includes(ci)) {
        hits.add(ci)
      }
    }
  }

  return [...hits]
}

const RULES = [
  {
    id: 'no-bare-use-effect',
    appliesTo: (rel) => /\.(ts|tsx)$/.test(rel) && !rel.startsWith('hooks/'),
    test: (content) => /\buseEffect\s*\(/.test(content),
    message: () => '业务层禁止裸写 useEffect，请收敛至 v3/hooks/ 下的受控 Hook',
  },
  {
    id: 'no-imperative-timers',
    appliesTo: (rel) => /\.(ts|tsx)$/.test(rel),
    test: (content) =>
      /\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\(/.test(content),
    message: () => '禁止在 V3 源码中使用命令式定时器 (setTimeout/setInterval/rAF/rIC)',
  },
  {
    id: 'no-ts-ignore',
    appliesTo: (rel) => /\.(ts|tsx)$/.test(rel),
    test: (content) => /@ts-ignore|@ts-nocheck/.test(content),
    message: () => '禁止使用 @ts-ignore 或 @ts-nocheck 掩盖类型问题',
  },
  {
    id: 'pure-kernel-curricula-isolation',
    appliesTo: (rel) =>
      /\.(ts|tsx)$/.test(rel) && (rel.startsWith('kernel/') || rel.startsWith('curricula/')),
    test: (content) => /from\s+['"]react['"]|\b(window|document)\./.test(content),
    message: () => 'v3/kernel 与 v3/curricula 必须保持纯确定性，禁止依赖 React 或浏览器 DOM',
  },
  {
    id: 'no-raw-hex-in-css',
    appliesTo: (rel) => rel.endsWith('.css'),
    test: (content) => /#[0-9a-fA-F]{3,8}\b/.test(content),
    message: () => 'V3 CSS 禁止硬编码 Hex 色值，必须引用 tokens.css 中的设计令牌',
  },
  {
    id: 'no-v3-jargon-leak',
    appliesTo: (rel) =>
      /\.(ts|tsx)$/.test(rel) &&
      (rel === 'V3StudioApp.tsx' ||
        rel.startsWith('components/') ||
        rel.startsWith('stages/') ||
        rel.startsWith('hooks/')),
    test: (content, rel) => findJargonLeaks(content, rel).length > 0,
    message: (content, rel) =>
      `V3 界面层禁止出现 Round-2 禁用术语/内部编码泄漏 (${findJargonLeaks(content, rel).join(', ')})`,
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
    if (rule.appliesTo(normalizedRel) && rule.test(content, normalizedRel)) {
      failures.push(`[${rule.id}] ${normalizedRel}: ${rule.message(content, normalizedRel)}`)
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
