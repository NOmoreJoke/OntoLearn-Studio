import { RDF_TYPE } from './rdf-turtle'
import { tripleKey } from './table-hydrator'
import type { RdfTerm, RdfTriple, SparqlExecutionResult } from './types'

const FORBIDDEN_SPARQL_RE = /\b(INSERT|DELETE|LOAD|CLEAR|DROP|CREATE|MOVE|COPY|ADD|SERVICE)\b/i

type TriplePattern = {
  s: string
  p: string
  o: string
  optional: boolean
}

type Binding = {
  vars: Record<string, RdfTerm>
  matched: RdfTriple[]
}

function stripSparqlComments(sql: string): string {
  return sql
    .split('\n')
    .map((line) => {
      let inStr = false
      let inIri = false
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i]
        if (ch === '"' && line[i - 1] !== '\\' && !inIri) inStr = !inStr
        else if (ch === '<' && !inStr) inIri = true
        else if (ch === '>' && !inStr && inIri) inIri = false
        else if (ch === '#' && !inStr && !inIri) return line.slice(0, i)
      }
      return line
    })
    .join('\n')
}

function termToDisplay(
  term: RdfTerm | undefined,
  prefixes: Readonly<Record<string, string>>,
): string {
  if (!term) return ''
  if (term.kind === 'literal') return term.value
  if (term.kind === 'bnode') return `_:${term.value}`
  for (const [prefix, ns] of Object.entries(prefixes)) {
    if (term.value.startsWith(ns)) {
      return `${prefix}:${term.value.slice(ns.length)}`
    }
  }
  return term.value
}

function resolveSparqlTerm(
  raw: string,
  prefixes: Readonly<Record<string, string>>,
): { kind: 'var'; name: string } | { kind: 'term'; term: RdfTerm } {
  const token = raw.trim()
  if (token.startsWith('?') || token.startsWith('$')) {
    return { kind: 'var', name: token.slice(1) }
  }
  if (token === 'a') {
    return { kind: 'term', term: { kind: 'iri', value: RDF_TYPE } }
  }
  if (token.startsWith('<') && token.endsWith('>')) {
    return { kind: 'term', term: { kind: 'iri', value: token.slice(1, -1) } }
  }
  if (token.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"(?:@([A-Za-z0-9-]+)|\^\^(.+))?$/.exec(token)
    if (m) {
      const val = m[1]!.replaceAll('\\"', '"')
      const lang = m[2]
      const dtRaw = m[3]
      let datatype: string | undefined
      if (dtRaw) {
        const resolved = resolveSparqlTerm(dtRaw, prefixes)
        if (resolved.kind === 'term' && resolved.term.kind === 'iri') {
          datatype = resolved.term.value
        }
      }
      return { kind: 'term', term: { kind: 'literal', value: val, lang, datatype } }
    }
  }
  if (/^-?\d+(?:\.\d+)?$/.test(token)) {
    return { kind: 'term', term: { kind: 'literal', value: token } }
  }
  if (token === 'true' || token === 'false') {
    return { kind: 'term', term: { kind: 'literal', value: token } }
  }
  const colon = token.indexOf(':')
  if (colon !== -1) {
    const prefix = token.slice(0, colon)
    const local = token.slice(colon + 1)
    const ns = prefixes[prefix]
    if (!ns) {
      throw new Error(`未声明的 SPARQL 前缀 "${prefix}:"`)
    }
    return { kind: 'term', term: { kind: 'iri', value: `${ns}${local}` } }
  }
  throw new Error(`无法解析的 SPARQL 项 "${token}"`)
}

function termsEqual(a: RdfTerm, b: RdfTerm): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'literal' && b.kind === 'literal') {
    return a.value === b.value
  }
  return a.value === b.value
}

function tokenizeWhereSegment(segment: string): string[] {
  const tokens: string[] = []
  let i = 0
  while (i < segment.length) {
    const ch = segment[i]!
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '.' || ch === ';') {
      tokens.push(ch)
      i += 1
      continue
    }
    if (ch === '<') {
      const end = segment.indexOf('>', i + 1)
      if (end === -1) throw new Error('SPARQL WHERE 中存在未闭合的 <IRI>')
      tokens.push(segment.slice(i, end + 1))
      i = end + 1
      continue
    }
    if (ch === '"') {
      let j = i + 1
      while (j < segment.length) {
        if (segment[j] === '\\') {
          j += 2
          continue
        }
        if (segment[j] === '"') {
          j += 1
          break
        }
        j += 1
      }
      // capture optional @lang or ^^type
      const rest = segment.slice(j)
      const suf = /^(?:@[A-Za-z0-9-]+|\^\^(?:<[^>]+>|[A-Za-z0-9_-]+:[A-Za-z0-9_-]+))/.exec(rest)
      if (suf) j += suf[0].length
      tokens.push(segment.slice(i, j))
      i = j
      continue
    }
    const m = /^[^\s.;{}()]+/.exec(segment.slice(i))
    if (m) {
      tokens.push(m[0]!)
      i += m[0].length
      continue
    }
    i += 1
  }
  return tokens
}

function parseTripleStatements(segment: string, optional: boolean): TriplePattern[] {
  const tokens = tokenizeWhereSegment(segment)
  const patterns: TriplePattern[] = []
  let idx = 0
  while (idx < tokens.length) {
    if (tokens[idx] === '.') {
      idx += 1
      continue
    }
    const subj = tokens[idx++]
    if (!subj) break
    while (idx < tokens.length && tokens[idx] !== '.') {
      if (tokens[idx] === ';') {
        idx += 1
        if (tokens[idx] === '.' || idx >= tokens.length) break
      }
      const pred = tokens[idx++]
      const obj = tokens[idx++]
      if (!pred || !obj) {
        throw new Error(`主语 ${subj} 后的三元组模式不完整`)
      }
      patterns.push({ s: subj, p: pred, o: obj, optional })
      if (tokens[idx] === ';') continue
      if (tokens[idx] === '.') {
        idx += 1
        break
      }
      break
    }
  }
  return patterns
}

function extractBalancedBlock(text: string, openPos: number): { content: string; endPos: number } {
  let depth = 0
  let inStr = false
  for (let i = openPos; i < text.length; i += 1) {
    const ch = text[i]!
    if (ch === '"' && text[i - 1] !== '\\') inStr = !inStr
    if (inStr) continue
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return { content: text.slice(openPos + 1, i), endPos: i }
      }
    }
  }
  throw new Error('花括号 { ... } 未闭合')
}

function extractBalancedParens(text: string, openPos: number): { content: string; endPos: number } {
  let depth = 0
  let inStr = false
  for (let i = openPos; i < text.length; i += 1) {
    const ch = text[i]!
    if (ch === '"' && text[i - 1] !== '\\') inStr = !inStr
    if (inStr) continue
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) {
        return { content: text.slice(openPos + 1, i), endPos: i }
      }
    }
  }
  throw new Error('FILTER 括号 ( ... ) 未闭合')
}

function evalFilterExpression(
  expr: string,
  vars: Readonly<Record<string, RdfTerm>>,
  prefixes: Readonly<Record<string, string>>,
): boolean {
  const trimmed = expr.trim()
  if (!trimmed) return true

  // Split by || then && at depth 0
  const splitTop = (s: string, op: string): string[] => {
    const parts: string[] = []
    let depth = 0
    let inStr = false
    let start = 0
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i]!
      if (ch === '"' && s[i - 1] !== '\\') inStr = !inStr
      if (inStr) continue
      if (ch === '(') depth += 1
      else if (ch === ')') depth -= 1
      else if (depth === 0 && s.slice(i, i + op.length) === op) {
        parts.push(s.slice(start, i))
        start = i + op.length
        i += op.length - 1
      }
    }
    parts.push(s.slice(start))
    return parts
  }

  const orParts = splitTop(trimmed, '||')
  if (orParts.length > 1) {
    return orParts.some((p) => evalFilterExpression(p, vars, prefixes))
  }
  const andParts = splitTop(trimmed, '&&')
  if (andParts.length > 1) {
    return andParts.every((p) => evalFilterExpression(p, vars, prefixes))
  }

  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return evalFilterExpression(trimmed.slice(1, -1), vars, prefixes)
  }
  if (trimmed.startsWith('!')) {
    return !evalFilterExpression(trimmed.slice(1), vars, prefixes)
  }

  const boundMatch = /^BOUND\s*\(\s*\?([A-Za-z0-9_]+)\s*\)$/i.exec(trimmed)
  if (boundMatch) {
    return vars[boundMatch[1]!] !== undefined
  }

  const readVal = (operand: string): string | undefined => {
    const op = operand.trim()
    const strFn = /^STR\s*\(\s*(\?[A-Za-z0-9_]+)\s*\)$/i.exec(op)
    if (strFn) {
      const term = vars[strFn[1]!.slice(1)]
      return term ? term.value : undefined
    }
    if (op.startsWith('?') || op.startsWith('$')) {
      const term = vars[op.slice(1)]
      return term ? term.value : undefined
    }
    const resolved = resolveSparqlTerm(op, prefixes)
    return resolved.kind === 'term' ? resolved.term.value : undefined
  }

  const containsMatch = /^CONTAINS\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)$/i.exec(trimmed)
  if (containsMatch) {
    const left = readVal(containsMatch[1]!)
    const right = readVal(containsMatch[2]!)
    if (left === undefined || right === undefined) return false
    return left.includes(right)
  }

  const cmpMatch = /^(.+?)\s*(!=|<=|>=|=|<|>)\s*(.+)$/.exec(trimmed)
  if (cmpMatch) {
    const left = readVal(cmpMatch[1]!)
    const operator = cmpMatch[2]!
    const right = readVal(cmpMatch[3]!)
    if (left === undefined || right === undefined) return false
    const nL = Number(left)
    const nR = Number(right)
    const bothNum = left !== '' && right !== '' && Number.isFinite(nL) && Number.isFinite(nR)
    switch (operator) {
      case '=':
        return bothNum ? nL === nR : left === right
      case '!=':
        return bothNum ? nL !== nR : left !== right
      case '>':
        return bothNum ? nL > nR : left > right
      case '>=':
        return bothNum ? nL >= nR : left >= right
      case '<':
        return bothNum ? nL < nR : left < right
      case '<=':
        return bothNum ? nL <= nR : left <= right
      default:
        return false
    }
  }

  return true
}

export function executeReadOnlySparql(
  queryText: string,
  triples: readonly RdfTriple[],
): SparqlExecutionResult {
  const started = Date.now()
  const cleaned = stripSparqlComments(queryText).trim()
  if (!cleaned) {
    return { ok: false, code: 'SYNTAX_ERROR', message: '请输入有效的只读 SELECT 或 ASK 查询。' }
  }

  if (FORBIDDEN_SPARQL_RE.test(cleaned)) {
    return {
      ok: false,
      code: 'FORBIDDEN_OPERATION',
      message:
        '安全边界拦截：本体查询工作区仅允许本地只读 SELECT / ASK，禁止 INSERT/DELETE/SERVICE 写更新或外联请求。',
    }
  }

  try {
    const prefixes: Record<string, string> = {}
    let cursor = cleaned
    while (true) {
      const m = /^PREFIX\s+([A-Za-z0-9_-]*):\s*<([^>]+)>\s*/i.exec(cursor)
      if (!m) break
      prefixes[m[1]!] = m[2]!
      cursor = cursor.slice(m[0].length)
    }

    const askMatch = /^ASK\s+(?:WHERE\s*)?\{/i.exec(cursor)
    const selectMatch = /^SELECT\s+(DISTINCT\s+)?([\s\S]+?)\s+WHERE\s*\{/i.exec(cursor)

    if (!askMatch && !selectMatch) {
      return {
        ok: false,
        code: 'SYNTAX_ERROR',
        message: '仅支持 PREFIX ... SELECT ... WHERE { ... } 或 ASK WHERE { ... } 语法。',
      }
    }

    const isAsk = Boolean(askMatch)
    const distinct = Boolean(selectMatch?.[1])
    const projectionRaw = selectMatch?.[2]?.trim() ?? ''
    const bracePos = cursor.indexOf('{')
    const { content: whereBody, endPos } = extractBalancedBlock(cursor, bracePos)
    const tail = cursor.slice(endPos + 1).trim()

    // Extract OPTIONAL blocks and FILTER expressions from whereBody
    const optionalBlocks: string[] = []
    const filterExprs: string[] = []
    let mainWhere = ''
    let pos = 0
    while (pos < whereBody.length) {
      const optMatch = /^OPTIONAL\s*\{/i.exec(whereBody.slice(pos))
      if (optMatch) {
        const sub = extractBalancedBlock(whereBody, pos + optMatch[0].length - 1)
        optionalBlocks.push(sub.content)
        pos = sub.endPos + 1
        continue
      }
      const fltMatch = /^FILTER\s*\(/i.exec(whereBody.slice(pos))
      if (fltMatch) {
        const sub = extractBalancedParens(whereBody, pos + fltMatch[0].length - 1)
        filterExprs.push(sub.content)
        pos = sub.endPos + 1
        continue
      }
      mainWhere += whereBody[pos]
      pos += 1
    }

    const patterns = parseTripleStatements(mainWhere, false)
    const optionalPatterns = optionalBlocks.flatMap((blk) => parseTripleStatements(blk, true))

    const matchPatternList = (
      initialBindings: Binding[],
      list: readonly TriplePattern[],
    ): Binding[] => {
      let current = initialBindings
      for (const pat of list) {
        const sSpec = resolveSparqlTerm(pat.s, prefixes)
        const pSpec = resolveSparqlTerm(pat.p, prefixes)
        const oSpec = resolveSparqlTerm(pat.o, prefixes)
        const next: Binding[] = []
        for (const b of current) {
          let anyMatch = false
          for (const t of triples) {
            const nextVars = { ...b.vars }
            const checkSlot = (
              spec: ReturnType<typeof resolveSparqlTerm>,
              actual: RdfTerm,
            ): boolean => {
              if (spec.kind === 'term') return termsEqual(spec.term, actual)
              const existing = nextVars[spec.name]
              if (existing) return termsEqual(existing, actual)
              nextVars[spec.name] = actual
              return true
            }
            if (
              checkSlot(sSpec, t.subject) &&
              checkSlot(pSpec, t.predicate) &&
              checkSlot(oSpec, t.object)
            ) {
              anyMatch = true
              next.push({ vars: nextVars, matched: [...b.matched, t] })
            }
          }
          if (!anyMatch && pat.optional) {
            next.push(b)
          }
        }
        current = next
      }
      return current
    }

    let bindings = matchPatternList([{ vars: {}, matched: [] }], patterns)
    if (optionalPatterns.length > 0) {
      bindings = matchPatternList(bindings, optionalPatterns)
    }
    if (filterExprs.length > 0) {
      bindings = bindings.filter((b) =>
        filterExprs.every((expr) => evalFilterExpression(expr, b.vars, prefixes)),
      )
    }

    const matchedMap = new Map<string, RdfTriple>()
    for (const b of bindings) {
      for (const t of b.matched) {
        matchedMap.set(tripleKey(t), t)
      }
    }

    if (isAsk) {
      return {
        ok: true,
        kind: 'ASK',
        columns: ['result'],
        rows: [{ result: bindings.length > 0 ? 'true' : 'false' }],
        booleanResult: bindings.length > 0,
        matchedTriples: [...matchedMap.values()],
        elapsedMs: Date.now() - started,
      }
    }

    // Parse SELECT projections (supports ?var and COUNT(DISTINCT ?x) AS ?alias)
    type ProjItem =
      | { kind: 'var'; name: string }
      | { kind: 'count'; targetVar: string; distinct: boolean; alias: string }

    const projections: ProjItem[] = []
    if (projectionRaw === '*') {
      const discovered = new Set<string>()
      for (const b of bindings) {
        for (const key of Object.keys(b.vars)) discovered.add(key)
      }
      for (const name of discovered) projections.push({ kind: 'var', name })
    } else {
      const projRegex =
        /\(\s*COUNT\s*\(\s*(DISTINCT\s+)?\?([A-Za-z0-9_]+)\s*\)\s+AS\s+\?([A-Za-z0-9_]+)\s*\)|\?([A-Za-z0-9_]+)/gi
      let pm = projRegex.exec(projectionRaw)
      while (pm) {
        if (pm[4]) {
          projections.push({ kind: 'var', name: pm[4] })
        } else if (pm[2] && pm[3]) {
          projections.push({
            kind: 'count',
            distinct: Boolean(pm[1]),
            targetVar: pm[2],
            alias: pm[3],
          })
        }
        pm = projRegex.exec(projectionRaw)
      }
    }

    if (projections.length === 0) {
      return {
        ok: false,
        code: 'SYNTAX_ERROR',
        message: 'SELECT 子句未声明任何投影变量（如 ?member ?order）。',
      }
    }

    const groupMatch = /GROUP\s+BY\s+((?:\?[A-Za-z0-9_]+\s*)+)/i.exec(tail)
    const orderMatch = /ORDER\s+BY\s+(ASC|DESC)?\s*\(?\s*\?([A-Za-z0-9_]+)\s*\)?/i.exec(tail)
    const limitMatch = /LIMIT\s+(\d+)/i.exec(tail)

    const hasCount = projections.some((p) => p.kind === 'count')
    let rows: Record<string, string>[] = []

    if (groupMatch || hasCount) {
      const groupVars = groupMatch
        ? [...groupMatch[1]!.matchAll(/\?([A-Za-z0-9_]+)/g)].map((m) => m[1]!)
        : projections.filter((p) => p.kind === 'var').map((p) => p.name)
      const buckets = new Map<string, Binding[]>()
      for (const b of bindings) {
        const key = groupVars.map((gv) => termToDisplay(b.vars[gv], prefixes)).join('\u0001')
        const arr = buckets.get(key)
        if (arr) arr.push(b)
        else buckets.set(key, [b])
      }
      for (const groupBindings of buckets.values()) {
        const first = groupBindings[0]!
        const row: Record<string, string> = {}
        for (const p of projections) {
          if (p.kind === 'var') {
            row[p.name] = termToDisplay(first.vars[p.name], prefixes)
          } else {
            const vals = groupBindings
              .map((gb) => gb.vars[p.targetVar])
              .filter((v): v is RdfTerm => Boolean(v))
              .map((v) => termToDisplay(v, prefixes))
            row[p.alias] = String(p.distinct ? new Set(vals).size : vals.length)
          }
        }
        rows.push(row)
      }
    } else {
      for (const b of bindings) {
        const row: Record<string, string> = {}
        for (const p of projections) {
          if (p.kind === 'var') {
            row[p.name] = termToDisplay(b.vars[p.name], prefixes)
          }
        }
        rows.push(row)
      }
      if (distinct) {
        const seen = new Set<string>()
        rows = rows.filter((r) => {
          const k = JSON.stringify(r)
          if (seen.has(k)) return false
          seen.add(k)
          return true
        })
      }
    }

    if (orderMatch) {
      const dir = (orderMatch[1] ?? 'ASC').toUpperCase()
      const field = orderMatch[2]!
      rows.sort((a, b) => {
        const va = a[field] ?? ''
        const vb = b[field] ?? ''
        const na = Number(va)
        const nb = Number(vb)
        const cmp =
          va !== '' && vb !== '' && Number.isFinite(na) && Number.isFinite(nb)
            ? na - nb
            : va.localeCompare(vb, 'zh-CN')
        return dir === 'DESC' ? -cmp : cmp
      })
    }

    if (limitMatch) {
      const limit = Number(limitMatch[1])
      if (Number.isFinite(limit) && limit >= 0) {
        rows = rows.slice(0, limit)
      }
    }

    return {
      ok: true,
      kind: 'SELECT',
      columns: projections.map((p) => (p.kind === 'var' ? p.name : p.alias)),
      rows,
      matchedTriples: [...matchedMap.values()],
      elapsedMs: Date.now() - started,
    }
  } catch (err) {
    return {
      ok: false,
      code: 'SYNTAX_ERROR',
      message: err instanceof Error ? err.message : 'SPARQL 语法解析失败。',
    }
  }
}
