import type {
  DataPropertySpec,
  ObjectPropertyCharacteristic,
  ObjectPropertySpec,
  OntologyBlueprint,
  OntologyClassSpec,
  RdfTerm,
  RdfTriple,
  XsdDatatype,
} from './types'

export const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
export const RDFS_NS = 'http://www.w3.org/2000/01/rdf-schema#'
export const OWL_NS = 'http://www.w3.org/2002/07/owl#'
export const XSD_NS = 'http://www.w3.org/2001/XMLSchema#'
export const SHACL_NS = 'http://www.w3.org/ns/shacl#'

export const RDF_TYPE = `${RDF_NS}type`
export const RDFS_SUBCLASS_OF = `${RDFS_NS}subClassOf`
export const RDFS_DOMAIN = `${RDFS_NS}domain`
export const RDFS_RANGE = `${RDFS_NS}range`
export const RDFS_LABEL = `${RDFS_NS}label`
export const RDFS_COMMENT = `${RDFS_NS}comment`
export const OWL_ONTOLOGY = `${OWL_NS}Ontology`
export const OWL_CLASS = `${OWL_NS}Class`
export const OWL_OBJECT_PROPERTY = `${OWL_NS}ObjectProperty`
export const OWL_DATATYPE_PROPERTY = `${OWL_NS}DatatypeProperty`
export const OWL_TRANSITIVE_PROPERTY = `${OWL_NS}TransitiveProperty`
export const OWL_SYMMETRIC_PROPERTY = `${OWL_NS}SymmetricProperty`
export const OWL_INVERSE_OF = `${OWL_NS}inverseOf`

const RESERVED_JS_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
])

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function parseStrictFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null
    return Object.is(raw, -0) ? 0 : raw
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
      return null
    }
    const num = Number(trimmed)
    if (!Number.isFinite(num)) return null
    return Object.is(num, -0) ? 0 : num
  }
  return null
}

export function xsdIri(datatype: XsdDatatype): string {
  return `${XSD_NS}${datatype}`
}

export function parseKnownXsdDatatype(iri: string): XsdDatatype | null {
  const local = iri.startsWith(XSD_NS) ? iri.slice(XSD_NS.length) : iri
  if (
    local === 'string' ||
    local === 'decimal' ||
    local === 'integer' ||
    local === 'boolean' ||
    local === 'dateTime'
  ) {
    return local
  }
  return null
}

export function xsdFromIri(iri: string): XsdDatatype {
  return parseKnownXsdDatatype(iri) ?? 'string'
}

export function sanitizeLocalIdentifier(raw: string, fallback = 'Item'): string {
  const trimmed = raw.trim()
  if (!trimmed) return fallback

  if (RESERVED_JS_KEYS.has(trimmed)) {
    const base = trimmed.replace(/^_+/, '') || 'key'
    return `K_${base}_${fnv1aHex(trimmed)}`
  }

  if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(trimmed)) {
    return trimmed
  }

  const hadDisallowed = /[^A-Za-z0-9_-]/.test(trimmed)
  const asciiPart = trimmed.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
  const suffix = hadDisallowed ? `_${fnv1aHex(trimmed)}` : ''
  const combined = asciiPart ? `${asciiPart}${suffix}` : `Id_${fnv1aHex(trimmed)}`
  const prefixed = /^[A-Za-z_]/.test(combined) ? combined : `C_${combined}`

  if (RESERVED_JS_KEYS.has(prefixed)) {
    return `K_${prefixed.replace(/^_+/, '')}`
  }
  return prefixed
}

function isForbiddenIriChar(ch: string, code: number): boolean {
  return code <= 0x20 || code === 0x7f || '<>"{}|^`\\'.includes(ch)
}

export function sanitizeIriRef(raw: string, fallback = 'urn:ontolearn:v3:biz#'): string {
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  // Prevent breaking out of <...> IRI syntax or injecting whitespace/control chars
  let cleaned = ''
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!
    const code = trimmed.charCodeAt(i)
    cleaned += isForbiddenIriChar(ch, code) ? encodeURIComponent(ch) : ch
  }
  return cleaned || fallback
}

export function normalizeNamespaceUri(raw: string, fallback = 'urn:ontolearn:v3:biz#'): string {
  const clean = sanitizeIriRef(raw, fallback)
  return clean.endsWith('#') || clean.endsWith('/') ? clean : `${clean}#`
}

export function resolveTermIri(ns: string, local: string, fallback = 'Item'): string {
  const base = normalizeNamespaceUri(ns)
  const safeLocal = sanitizeLocalIdentifier(local, fallback)
  return `${base}${safeLocal}`
}

function sanitizePrefixName(raw: string, fallback = 'biz'): string {
  const trimmed = raw.trim()
  if (!trimmed || RESERVED_JS_KEYS.has(trimmed) || !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(trimmed)) {
    return sanitizeLocalIdentifier(trimmed, fallback)
  }
  return trimmed
}

export function replaceLoneSurrogates(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i]! + input[i + 1]!
        i += 1
      } else {
        out += '\uFFFD'
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\uFFFD'
    } else {
      out += input[i]!
    }
  }
  return out
}

export function escapeTurtleString(value: string): string {
  const safeValue = replaceLoneSurrogates(value)
  let out = ''
  for (let i = 0; i < safeValue.length; i += 1) {
    const ch = safeValue[i]!
    const code = safeValue.charCodeAt(i)
    if (ch === '\\') out += '\\\\'
    else if (ch === '"') out += '\\"'
    else if (ch === '\n') out += '\\n'
    else if (ch === '\r') out += '\\r'
    else if (ch === '\t') out += '\\t'
    else if (ch === '\b') out += '\\b'
    else if (ch === '\f') out += '\\f'
    else if (code < 0x20 || code === 0x7f) {
      out += `\\u${code.toString(16).toUpperCase().padStart(4, '0')}`
    } else {
      out += ch
    }
  }
  return out
}

export function unescapeTurtleString(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i]!
    if (ch !== '\\' || i + 1 >= value.length) {
      out += ch
      continue
    }
    const next = value[i + 1]!
    if (next === 'n') {
      out += '\n'
      i += 1
    } else if (next === 'r') {
      out += '\r'
      i += 1
    } else if (next === 't') {
      out += '\t'
      i += 1
    } else if (next === 'b') {
      out += '\b'
      i += 1
    } else if (next === 'f') {
      out += '\f'
      i += 1
    } else if (next === '"' || next === "'" || next === '\\') {
      out += next
      i += 1
    } else if (next === 'u' && /^[0-9A-Fa-f]{4}/.test(value.slice(i + 2, i + 6))) {
      out += String.fromCharCode(Number.parseInt(value.slice(i + 2, i + 6), 16))
      i += 5
    } else if (next === 'U' && /^[0-9A-Fa-f]{8}/.test(value.slice(i + 2, i + 10))) {
      const cp = Number.parseInt(value.slice(i + 2, i + 10), 16)
      out += cp <= 0x10ffff ? String.fromCodePoint(cp) : value.slice(i, i + 10)
      i += 9
    } else {
      out += next
      i += 1
    }
  }
  return out
}

export function formatTermForTurtle(
  term: RdfTerm,
  prefixes: Readonly<Record<string, string>>,
): string {
  if (term.kind === 'bnode') {
    const safeBnode = term.value.replace(/[^A-Za-z0-9_-]+/g, '_') || 'b0'
    return `_:${safeBnode}`
  }
  if (term.kind === 'iri') {
    if (term.value === RDF_TYPE) return 'a'
    for (const [prefix, ns] of Object.entries(prefixes)) {
      if (
        /^[A-Za-z_][A-Za-z0-9_-]*$/.test(prefix) &&
        !RESERVED_JS_KEYS.has(prefix) &&
        term.value.startsWith(ns)
      ) {
        const local = term.value.slice(ns.length)
        if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(local) && !RESERVED_JS_KEYS.has(local)) {
          return `${prefix}:${local}`
        }
      }
    }
    return `<${sanitizeIriRef(term.value)}>`
  }
  const escaped = escapeTurtleString(term.value)
  if (term.lang) {
    const safeLang = term.lang.replace(/[^A-Za-z0-9-]+/g, '')
    if (safeLang) return `"${escaped}"@${safeLang}`
  }
  if (term.datatype && term.datatype !== `${XSD_NS}string`) {
    const dtTerm = formatTermForTurtle({ kind: 'iri', value: term.datatype }, prefixes)
    return `"${escaped}"^^${dtTerm}`
  }
  return `"${escaped}"`
}

export function serializeBlueprintToTurtle(blueprint: OntologyBlueprint): string {
  const p = sanitizePrefixName(blueprint.namespacePrefix, 'biz')
  const nsUri = sanitizeIriRef(blueprint.namespaceUri, 'urn:ontolearn:v3:biz#')
  const lines: string[] = [
    `@prefix ${p}: <${nsUri}> .`,
    `@prefix rdf: <${RDF_NS}> .`,
    `@prefix rdfs: <${RDFS_NS}> .`,
    `@prefix owl: <${OWL_NS}> .`,
    `@prefix xsd: <${XSD_NS}> .`,
    '',
    `${p}:Ontology a owl:Ontology ;`,
    `  rdfs:label "${escapeTurtleString(blueprint.ontologyTitle)}"@zh .`,
    '',
    '# === Classes (TBox) ===',
  ]

  for (const cls of blueprint.classes) {
    const clsLocal = sanitizeLocalIdentifier(cls.localName, 'Class')
    const props: string[] = [`a owl:Class`, `rdfs:label "${escapeTurtleString(cls.label)}"@zh`]
    if (cls.parentLocal) {
      props.push(`rdfs:subClassOf ${p}:${sanitizeLocalIdentifier(cls.parentLocal, 'Entity')}`)
    }
    if (cls.comment) {
      props.push(`rdfs:comment "${escapeTurtleString(cls.comment)}"@zh`)
    }
    if (cls.isEvent) {
      props.push(`${p}:isEvent true`)
    }
    lines.push(`${p}:${clsLocal} ${props.join(' ;\n  ')} .`)
  }

  lines.push('', '# === Object Properties (Links) ===')
  for (const prop of blueprint.objectProperties) {
    const propLocal = sanitizeLocalIdentifier(prop.localName, 'rel')
    const domainLocal = sanitizeLocalIdentifier(prop.domainLocal, 'Entity')
    const rangeLocal = sanitizeLocalIdentifier(prop.rangeLocal, 'Entity')
    const types = ['owl:ObjectProperty']
    if (prop.characteristics.includes('Transitive')) types.push('owl:TransitiveProperty')
    if (prop.characteristics.includes('Symmetric')) types.push('owl:SymmetricProperty')
    const clauses = [
      `a ${types.join(', ')}`,
      `rdfs:label "${escapeTurtleString(prop.label)}"@zh`,
      `rdfs:domain ${p}:${domainLocal}`,
      `rdfs:range ${p}:${rangeLocal}`,
    ]
    if (prop.inverseOf) {
      clauses.push(`owl:inverseOf ${p}:${sanitizeLocalIdentifier(prop.inverseOf, 'inv')}`)
    }
    lines.push(`${p}:${propLocal} ${clauses.join(' ;\n  ')} .`)
  }

  lines.push('', '# === Datatype Properties (Attributes) ===')
  for (const dp of blueprint.dataProperties) {
    const dpLocal = sanitizeLocalIdentifier(dp.localName, 'prop')
    const domainLocal = sanitizeLocalIdentifier(dp.domainLocal, 'Entity')
    const clauses = [
      `a owl:DatatypeProperty`,
      `rdfs:label "${escapeTurtleString(dp.label)}"@zh`,
      `rdfs:domain ${p}:${domainLocal}`,
      `rdfs:range xsd:${dp.datatype}`,
    ]
    lines.push(`${p}:${dpLocal} ${clauses.join(' ;\n  ')} .`)
  }

  return `${lines.join('\n')}\n`
}

export function serializeTriplesToTurtle(
  triples: readonly RdfTriple[],
  prefixes: Readonly<Record<string, string>>,
): string {
  const safePrefixes: Record<string, string> = Object.create(null)
  const headerLines: string[] = []
  for (const [rawPrefix, rawUri] of Object.entries(prefixes)) {
    const prefix = sanitizePrefixName(rawPrefix, 'ns')
    const uri = sanitizeIriRef(rawUri)
    safePrefixes[prefix] = uri
    headerLines.push(`@prefix ${prefix}: <${uri}> .`)
  }
  const header = headerLines.join('\n')
  const body = triples.map((t) => {
    const s = formatTermForTurtle(t.subject, safePrefixes)
    const p =
      t.predicate.kind === 'iri' && t.predicate.value === RDF_TYPE
        ? 'a'
        : formatTermForTurtle(t.predicate, safePrefixes)
    const o = formatTermForTurtle(t.object, safePrefixes)
    return `${s} ${p} ${o} .`
  })
  return `${header}\n\n${body.join('\n')}\n`
}

type Token =
  | { kind: 'iri'; value: string; line: number }
  | { kind: 'pname'; prefix: string; local: string; line: number }
  | { kind: 'a'; line: number }
  | { kind: 'directive'; value: '@prefix' | 'PREFIX' | '@base' | 'BASE'; line: number }
  | { kind: 'string'; value: string; line: number }
  | { kind: 'lang'; value: string; line: number }
  | { kind: 'number'; value: string; datatype: string; line: number }
  | { kind: 'boolean'; value: string; line: number }
  | { kind: 'bnode'; value: string; line: number }
  | { kind: 'punct'; value: '.' | ';' | ',' | '[' | ']' | '^^' | '(' | ')'; line: number }

function tokenizeTurtle(
  input: string,
):
  { ok: true; tokens: Token[]; totalLines: number } | { ok: false; line: number; message: string } {
  const tokens: Token[] = []
  let line = 1
  let i = 0

  while (i < input.length) {
    const ch = input[i]!
    if (ch === '\n') {
      line += 1
      i += 1
      continue
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1
      continue
    }
    if (ch === '#') {
      while (i < input.length && input[i] !== '\n') i += 1
      continue
    }
    if (ch === '^' && input[i + 1] === '^') {
      tokens.push({ kind: 'punct', value: '^^', line })
      i += 2
      continue
    }
    if (
      ch === '.' ||
      ch === ';' ||
      ch === ',' ||
      ch === '[' ||
      ch === ']' ||
      ch === '(' ||
      ch === ')'
    ) {
      if (ch === '.' && i + 1 < input.length && /\d/.test(input[i + 1]!)) {
        // fall through to number
      } else {
        tokens.push({ kind: 'punct', value: ch, line })
        i += 1
        continue
      }
    }
    if (ch === '<') {
      const end = input.indexOf('>', i + 1)
      if (end === -1) {
        return { ok: false, line, message: '未闭合的尖括号 IRI <...>。' }
      }
      const rawIri = input.slice(i + 1, end)
      let badIriChar = false
      for (let k = 0; k < rawIri.length; k += 1) {
        if (isForbiddenIriChar(rawIri[k]!, rawIri.charCodeAt(k))) {
          badIriChar = true
          break
        }
      }
      if (badIriChar) {
        return {
          ok: false,
          line,
          message: `第 ${line} 行 IRI <...> 中包含非法空白、换行或注入字符。`,
        }
      }
      tokens.push({ kind: 'iri', value: rawIri, line })
      i = end + 1
      continue
    }
    if (ch === '"') {
      const startLine = line
      let j = i + 1
      let buf = ''
      let closed = false
      while (j < input.length) {
        const c = input[j]!
        if (c === '\\') {
          const next = input[j + 1]
          if (next === undefined) break
          if (next === 'n') {
            buf += '\n'
            j += 2
          } else if (next === 'r') {
            buf += '\r'
            j += 2
          } else if (next === 't') {
            buf += '\t'
            j += 2
          } else if (next === 'b') {
            buf += '\b'
            j += 2
          } else if (next === 'f') {
            buf += '\f'
            j += 2
          } else if (next === '"' || next === "'" || next === '\\') {
            buf += next
            j += 2
          } else if (next === 'u' && /^[0-9A-Fa-f]{4}/.test(input.slice(j + 2, j + 6))) {
            buf += String.fromCharCode(Number.parseInt(input.slice(j + 2, j + 6), 16))
            j += 6
          } else if (next === 'U' && /^[0-9A-Fa-f]{8}/.test(input.slice(j + 2, j + 10))) {
            const cp = Number.parseInt(input.slice(j + 2, j + 10), 16)
            if (cp > 0x10ffff) {
              return { ok: false, line, message: `第 ${line} 行 Unicode 转义超出合法范围。` }
            }
            buf += String.fromCodePoint(cp)
            j += 10
          } else {
            return { ok: false, line, message: `第 ${line} 行字符串包含未知转义 "\\${next}"。` }
          }
          continue
        }
        if (c === '"') {
          closed = true
          j += 1
          break
        }
        if (c === '\n') line += 1
        buf += c
        j += 1
      }
      if (!closed) {
        return { ok: false, line: startLine, message: '存在未闭合的字符串字面量 "..."。' }
      }
      tokens.push({ kind: 'string', value: buf, line: startLine })
      i = j
      continue
    }
    if (ch === '@') {
      const m = /^@([A-Za-z][A-Za-z0-9-]*)/.exec(input.slice(i))
      if (!m) {
        return { ok: false, line, message: '非法 @ 指令或语言标签。' }
      }
      const word = m[1]!
      if (word === 'prefix' || word === 'base') {
        tokens.push({ kind: 'directive', value: `@${word}` as '@prefix' | '@base', line })
      } else {
        tokens.push({ kind: 'lang', value: word, line })
      }
      i += m[0].length
      continue
    }
    if (ch === '_' && input[i + 1] === ':') {
      const m = /^_:([A-Za-z0-9_-]+)/.exec(input.slice(i))
      if (!m) {
        return { ok: false, line, message: '非法空白节点标识 _:...。' }
      }
      tokens.push({ kind: 'bnode', value: m[1]!, line })
      i += m[0].length
      continue
    }
    const numMatch = /^[+-]?(?:\d+\.\d+|\d+|\.\d+)/.exec(input.slice(i))
    if (numMatch) {
      const raw = numMatch[0]!
      const dt = raw.includes('.') ? `${XSD_NS}decimal` : `${XSD_NS}integer`
      tokens.push({ kind: 'number', value: raw, datatype: dt, line })
      i += raw.length
      continue
    }
    const wordMatch =
      /^[A-Za-z\u4e00-\u9fa5_-][A-Za-z0-9\u4e00-\u9fa5_.-]*:?[A-Za-z0-9\u4e00-\u9fa5_.-]*/.exec(
        input.slice(i),
      )
    if (wordMatch) {
      const raw = wordMatch[0]!
      const upper = raw.toUpperCase()
      if (raw === 'a') {
        tokens.push({ kind: 'a', line })
        i += raw.length
        continue
      }
      if (upper === 'PREFIX' && !raw.includes(':')) {
        tokens.push({ kind: 'directive', value: 'PREFIX', line })
        i += raw.length
        continue
      }
      if (upper === 'BASE' && !raw.includes(':')) {
        tokens.push({ kind: 'directive', value: 'BASE', line })
        i += raw.length
        continue
      }
      if (raw === 'true' || raw === 'false') {
        tokens.push({ kind: 'boolean', value: raw, line })
        i += raw.length
        continue
      }
      const colon = raw.indexOf(':')
      if (colon !== -1) {
        const prefix = raw.slice(0, colon)
        const local = raw.slice(colon + 1)
        if (local.endsWith('.')) {
          const trimmedLocal = local.slice(0, -1)
          tokens.push({ kind: 'pname', prefix, local: trimmedLocal, line })
          i += raw.length - 1
          continue
        }
        tokens.push({
          kind: 'pname',
          prefix,
          local,
          line,
        })
        i += raw.length
        continue
      }
      return {
        ok: false,
        line,
        message: `无法识别的标识符 "${raw}"（需使用前缀如 prefix:Name 或 <IRI>）。`,
      }
    }
    if (ch === ':') {
      const m = /^:([A-Za-z0-9_.-]*)/.exec(input.slice(i))
      let local = m?.[1] ?? ''
      let len = m?.[0].length ?? 1
      if (local.endsWith('.')) {
        local = local.slice(0, -1)
        len -= 1
      }
      tokens.push({ kind: 'pname', prefix: '', local, line })
      i += len
      continue
    }
    return { ok: false, line, message: `第 ${line} 行出现非法字符 "${ch}"。` }
  }

  return { ok: true, tokens, totalLines: line }
}

export function parseTurtleToTriples(
  turtleText: string,
):
  | { ok: true; prefixes: Record<string, string>; triples: RdfTriple[] }
  | { ok: false; line: number; message: string } {
  const lexed = tokenizeTurtle(turtleText)
  if (!lexed.ok) return lexed

  const totalLines = lexed.totalLines
  const tokens = lexed.tokens
  const prefixes = Object.create(null) as Record<string, string>
  const triples: RdfTriple[] = []
  let idx = 0
  let bnodeSeq = 0
  let lastLine = 1

  function peek(): Token | undefined {
    return tokens[idx]
  }
  function isPunct(tok: Token | undefined, val: string): boolean {
    return tok?.kind === 'punct' && tok.value === val
  }
  function next(): Token | undefined {
    const t = tokens[idx]
    if (t) lastLine = t.line
    idx += 1
    return t
  }
  function eofLine(): number {
    return tokens.length > 0 ? lastLine : totalLines
  }
  function resolvePname(prefix: string, local: string, line: number): string {
    if (!Object.hasOwn(prefixes, prefix)) {
      throw Object.assign(new Error(`未声明的前缀 "${prefix}:"`), { line })
    }
    return `${prefixes[prefix]}${local}`
  }

  function parseIriRef(): string {
    const t = next()
    if (!t) throw Object.assign(new Error('意外的文档结束，期望 IRI。'), { line: eofLine() })
    if (t.kind === 'iri') return t.value
    if (t.kind === 'pname') return resolvePname(t.prefix, t.local, t.line)
    throw Object.assign(new Error(`期望 IRI 或前缀名`), { line: t.line })
  }

  function parsePredicate(): RdfTerm {
    const t = peek()
    if (!t) throw Object.assign(new Error('意外的文档结束，期望谓语。'), { line: eofLine() })
    if (t.kind === 'a') {
      next()
      return { kind: 'iri', value: RDF_TYPE }
    }
    return { kind: 'iri', value: parseIriRef() }
  }

  function parseObject(): RdfTerm {
    const t = peek()
    if (!t) throw Object.assign(new Error('意外的文档结束，期望宾语。'), { line: eofLine() })
    if (t.kind === 'iri' || t.kind === 'pname') {
      return { kind: 'iri', value: parseIriRef() }
    }
    if (t.kind === 'bnode') {
      next()
      return { kind: 'bnode', value: t.value }
    }
    if (t.kind === 'number') {
      next()
      return { kind: 'literal', value: t.value, datatype: t.datatype }
    }
    if (t.kind === 'boolean') {
      next()
      return { kind: 'literal', value: t.value, datatype: `${XSD_NS}boolean` }
    }
    if (t.kind === 'string') {
      next()
      const after = peek()
      if (after?.kind === 'lang') {
        next()
        return { kind: 'literal', value: t.value, lang: after.value }
      }
      if (after?.kind === 'punct' && after.value === '^^') {
        next()
        const dt = parseIriRef()
        return { kind: 'literal', value: t.value, datatype: dt }
      }
      return { kind: 'literal', value: t.value, datatype: `${XSD_NS}string` }
    }
    if (t.kind === 'punct' && t.value === '[') {
      next()
      bnodeSeq += 1
      const bnode: RdfTerm = { kind: 'bnode', value: `b${bnodeSeq}` }
      if (isPunct(peek(), ']')) {
        next()
        return bnode
      }
      parsePredicateObjectList(bnode)
      const close = next()
      if (!close || close.kind !== 'punct' || close.value !== ']') {
        throw Object.assign(new Error('空白节点列表缺少闭合 "]"。'), {
          line: close?.line ?? eofLine(),
        })
      }
      return bnode
    }
    if (t.kind === 'punct' && t.value === '(') {
      next()
      const items: RdfTerm[] = []
      while (peek() && !isPunct(peek(), ')')) {
        items.push(parseObject())
      }
      const close = next()
      if (!close || close.kind !== 'punct' || close.value !== ')') {
        throw Object.assign(new Error('RDF 列表缺少闭合 ")"。'), {
          line: close?.line ?? eofLine(),
        })
      }
      if (items.length === 0) return { kind: 'iri', value: `${RDF_NS}nil` }
      const head: RdfTerm = { kind: 'bnode', value: `list_${++bnodeSeq}` }
      let cur: RdfTerm = head
      for (let k = 0; k < items.length; k += 1) {
        triples.push({
          subject: cur,
          predicate: { kind: 'iri', value: `${RDF_NS}first` },
          object: items[k]!,
          origin: 'schema',
        })
        const rest: RdfTerm =
          k === items.length - 1
            ? { kind: 'iri', value: `${RDF_NS}nil` }
            : { kind: 'bnode', value: `list_${++bnodeSeq}` }
        triples.push({
          subject: cur,
          predicate: { kind: 'iri', value: `${RDF_NS}rest` },
          object: rest,
          origin: 'schema',
        })
        cur = rest
      }
      return head
    }
    throw Object.assign(new Error(`第 ${t.line} 行出现非法的宾语语法。`), { line: t.line })
  }

  function parsePredicateObjectList(subject: RdfTerm): void {
    while (true) {
      const pred = parsePredicate()
      while (true) {
        const obj = parseObject()
        triples.push({ subject, predicate: pred, object: obj, origin: 'schema' })
        if (isPunct(peek(), ',')) {
          next()
          continue
        }
        break
      }
      if (isPunct(peek(), ';')) {
        next()
        const afterSemi = peek()
        if (!afterSemi || isPunct(afterSemi, '.') || isPunct(afterSemi, ']')) {
          break
        }
        continue
      }
      break
    }
  }

  try {
    while (idx < tokens.length) {
      const t = peek()!
      if (t.kind === 'directive') {
        next()
        if (t.value === '@prefix' || t.value === 'PREFIX') {
          const pn = next()
          if (!pn || pn.kind !== 'pname') {
            return { ok: false, line: t.line, message: 'PREFIX 指令缺少前缀名（如 prefix:）。' }
          }
          const ns = next()
          if (!ns || ns.kind !== 'iri') {
            return { ok: false, line: t.line, message: 'PREFIX 指令缺少 <命名空间URI>。' }
          }
          prefixes[pn.prefix] = ns.value
          if (t.value === '@prefix') {
            const dot = next()
            if (!dot || dot.kind !== 'punct' || dot.value !== '.') {
              return { ok: false, line: ns.line, message: '@prefix 语句末尾必须以 "." 结束。' }
            }
          }
        } else {
          const baseIri = next()
          if (!baseIri || baseIri.kind !== 'iri') {
            return { ok: false, line: t.line, message: 'BASE 指令缺少 <URI>。' }
          }
          if (t.value === '@base' && isPunct(peek(), '.')) {
            next()
          }
        }
        continue
      }

      let subject: RdfTerm
      if (t.kind === 'bnode') {
        next()
        subject = { kind: 'bnode', value: t.value }
      } else if (t.kind === 'punct' && t.value === '[') {
        subject = parseObject()
      } else {
        subject = { kind: 'iri', value: parseIriRef() }
      }

      if (!isPunct(peek(), '.')) {
        parsePredicateObjectList(subject)
      }
      const endDot = next()
      if (!endDot || endDot.kind !== 'punct' || endDot.value !== '.') {
        return {
          ok: false,
          line: endDot?.line ?? eofLine(),
          message: 'Turtle 三元组语句必须以 "." 结束。',
        }
      }
    }
  } catch (err) {
    const line =
      typeof err === 'object' && err !== null && 'line' in err && typeof err.line === 'number'
        ? err.line
        : eofLine()
    return {
      ok: false,
      line,
      message: err instanceof Error ? err.message : 'Turtle 语法错误。',
    }
  }

  return { ok: true, prefixes, triples }
}

export function parseTurtleToBlueprint(
  turtleText: string,
  fallbackPrefix = 'biz',
  fallbackNs = 'urn:ontolearn:v3:biz#',
):
  | { ok: true; blueprint: OntologyBlueprint; tripleCount: number }
  | { ok: false; line: number; message: string } {
  const parsed = parseTurtleToTriples(turtleText)
  if (!parsed.ok) return parsed

  const standardKeys = new Set(['rdf', 'rdfs', 'owl', 'xsd', 'sh'])
  const domainEntry = Object.entries(parsed.prefixes).find(([k]) => !standardKeys.has(k)) ?? [
    fallbackPrefix,
    fallbackNs,
  ]
  const [namespacePrefix, namespaceUri] = domainEntry

  const localOf = (iri: string): string => {
    if (iri.startsWith(namespaceUri)) return iri.slice(namespaceUri.length)
    const hash = iri.lastIndexOf('#')
    const slash = iri.lastIndexOf('/')
    const cut = Math.max(hash, slash)
    return cut >= 0 ? iri.slice(cut + 1) : iri
  }

  let ontologyTitle = '领域本体模型'
  const classMap = new Map<string, OntologyClassSpec>()
  const objPropMap = new Map<string, ObjectPropertySpec>()
  const dataPropMap = new Map<string, DataPropertySpec>()

  const getOrCreateClass = (iri: string): OntologyClassSpec => {
    const localName = localOf(iri)
    let item = classMap.get(localName)
    if (!item) {
      item = { localName, label: localName }
      classMap.set(localName, item)
    }
    return item
  }

  const getOrCreateObjProp = (iri: string): ObjectPropertySpec => {
    const localName = localOf(iri)
    let item = objPropMap.get(localName)
    if (!item) {
      item = {
        localName,
        label: localName,
        domainLocal: 'Entity',
        rangeLocal: 'Entity',
        characteristics: [],
      }
      objPropMap.set(localName, item)
    }
    return item
  }

  const getOrCreateDataProp = (iri: string): DataPropertySpec => {
    const localName = localOf(iri)
    let item = dataPropMap.get(localName)
    if (!item) {
      item = {
        localName,
        label: localName,
        domainLocal: 'Entity',
        datatype: 'string',
      }
      dataPropMap.set(localName, item)
    }
    return item
  }

  const ontologyIris = new Set<string>()
  for (const t of parsed.triples) {
    if (
      t.subject.kind === 'iri' &&
      t.predicate.kind === 'iri' &&
      t.predicate.value === RDF_TYPE &&
      t.object.kind === 'iri'
    ) {
      const obj = t.object.value
      if (obj === OWL_ONTOLOGY) {
        ontologyIris.add(t.subject.value)
      } else if (obj === OWL_CLASS || obj === `${RDFS_NS}Class`) {
        getOrCreateClass(t.subject.value)
      } else if (obj === OWL_OBJECT_PROPERTY) {
        getOrCreateObjProp(t.subject.value)
      } else if (obj === OWL_TRANSITIVE_PROPERTY || obj === OWL_SYMMETRIC_PROPERTY) {
        const op = getOrCreateObjProp(t.subject.value)
        const char: ObjectPropertyCharacteristic =
          obj === OWL_TRANSITIVE_PROPERTY ? 'Transitive' : 'Symmetric'
        if (!op.characteristics.includes(char)) {
          objPropMap.set(op.localName, {
            ...op,
            characteristics: [...op.characteristics, char],
          })
        }
      } else if (obj === OWL_DATATYPE_PROPERTY) {
        getOrCreateDataProp(t.subject.value)
      }
    }
  }

  for (const t of parsed.triples) {
    if (t.subject.kind !== 'iri' || t.predicate.kind !== 'iri') continue
    const subj = t.subject.value
    const pred = t.predicate.value
    const local = localOf(subj)

    if (ontologyIris.has(subj) && pred === RDFS_LABEL && t.object.kind === 'literal') {
      ontologyTitle = t.object.value
      continue
    }

    if (classMap.has(local)) {
      const cur = classMap.get(local)!
      if (pred === RDFS_LABEL && t.object.kind === 'literal') {
        classMap.set(local, { ...cur, label: t.object.value })
      } else if (pred === RDFS_SUBCLASS_OF && t.object.kind === 'iri') {
        const parentLocal = localOf(t.object.value)
        if (parentLocal !== local) {
          classMap.set(local, { ...cur, parentLocal })
        }
      } else if (pred === RDFS_COMMENT && t.object.kind === 'literal') {
        classMap.set(local, { ...cur, comment: t.object.value })
      } else if (
        (pred === `${namespaceUri}isEvent` ||
          pred.endsWith('#isEvent') ||
          pred.endsWith('/isEvent')) &&
        t.object.kind === 'literal'
      ) {
        classMap.set(local, { ...cur, isEvent: t.object.value === 'true' })
      }
    } else if (objPropMap.has(local)) {
      const cur = objPropMap.get(local)!
      if (pred === RDFS_LABEL && t.object.kind === 'literal') {
        objPropMap.set(local, { ...cur, label: t.object.value })
      } else if (pred === RDFS_DOMAIN && t.object.kind === 'iri') {
        objPropMap.set(local, { ...cur, domainLocal: localOf(t.object.value) })
      } else if (pred === RDFS_RANGE && t.object.kind === 'iri') {
        objPropMap.set(local, { ...cur, rangeLocal: localOf(t.object.value) })
      } else if (pred === OWL_INVERSE_OF && t.object.kind === 'iri') {
        const invLocal = localOf(t.object.value)
        if (invLocal !== local) {
          objPropMap.set(local, { ...cur, inverseOf: invLocal })
        }
      }
    } else if (dataPropMap.has(local)) {
      const cur = dataPropMap.get(local)!
      if (pred === RDFS_LABEL && t.object.kind === 'literal') {
        dataPropMap.set(local, { ...cur, label: t.object.value })
      } else if (pred === RDFS_DOMAIN && t.object.kind === 'iri') {
        dataPropMap.set(local, { ...cur, domainLocal: localOf(t.object.value) })
      } else if (pred === RDFS_RANGE && t.object.kind === 'iri') {
        dataPropMap.set(local, { ...cur, datatype: xsdFromIri(t.object.value) })
      }
    }
  }

  return {
    ok: true,
    tripleCount: parsed.triples.length,
    blueprint: {
      namespacePrefix,
      namespaceUri,
      ontologyTitle,
      classes: [...classMap.values()],
      dataProperties: [...dataPropMap.values()],
      objectProperties: [...objPropMap.values()],
    },
  }
}
