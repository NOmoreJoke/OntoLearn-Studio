import type { CsvColumnMeta, CsvTable } from './types'

export const MAX_CSV_INPUT_CHARS = 5_000_000
export const MAX_CSV_ROWS = 10_000
export const MAX_CSV_COLUMNS = 200
export const MAX_CSV_CELL_LENGTH = 65_536

function detectTsvDelimiter(normalizedText: string): boolean {
  let inQuotes = false
  let unquotedTabs = 0
  let unquotedCommas = 0

  for (let i = 0; i < normalizedText.length; i += 1) {
    const ch = normalizedText[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (normalizedText[i + 1] === '"') {
          i += 1
        } else {
          inQuotes = false
        }
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === '\t') {
      unquotedTabs += 1
    } else if (ch === ',') {
      unquotedCommas += 1
    } else if (ch === '\n') {
      break
    }
  }

  return unquotedTabs > 0 && unquotedCommas === 0
}

function splitDelimitedLines(text: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false
  let wasQuoted = false
  let fieldStarted = false

  const pushCell = () => {
    if (currentField.length > MAX_CSV_CELL_LENGTH) {
      throw new Error(`单元格长度超过安全上限（${MAX_CSV_CELL_LENGTH} 字符）。`)
    }
    currentRow.push(currentField)
    if (currentRow.length > MAX_CSV_COLUMNS) {
      throw new Error(`列数超过安全上限（最多 ${MAX_CSV_COLUMNS} 列）。`)
    }
    currentField = ''
    wasQuoted = false
    fieldStarted = false
  }

  const pushRow = () => {
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      if (rows.length >= MAX_CSV_ROWS) {
        throw new Error(`行数超过安全上限（最多 ${MAX_CSV_ROWS} 行）。`)
      }
      rows.push(currentRow)
    }
    currentRow = []
  }

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"'
          i += 1
        } else {
          inQuotes = false
          wasQuoted = true
        }
      } else {
        currentField += ch
      }
      continue
    }

    if (ch === '"' && !fieldStarted && delimiter === ',') {
      inQuotes = true
      fieldStarted = true
    } else if (ch === '"' && !fieldStarted && delimiter === '\t') {
      inQuotes = true
      fieldStarted = true
    } else if (ch === delimiter) {
      pushCell()
    } else if (ch === '\n') {
      pushCell()
      pushRow()
    } else {
      if (wasQuoted && ch !== ' ' && ch !== '\t') {
        throw new Error('CSV 格式错误：闭合双引号后存在非法字符。')
      }
      if (!wasQuoted) {
        fieldStarted = true
        currentField += ch
      }
    }
  }

  if (inQuotes) {
    throw new Error('CSV 格式错误：存在未闭合的双引号。')
  }

  if (fieldStarted || currentField.length > 0 || currentRow.length > 0) {
    pushCell()
    pushRow()
  }

  return rows
}

const COMMON_COLUMN_LABELS: Readonly<Record<string, string>> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    shipment_id: '发货单号',
    sku_code: '商品编码',
    warehouse_id: '发出仓库',
    dealer_id: '收货经销商',
    batch_no: '生产批次',
    qty: '发货数量',
    order_id: '订单号',
    customer_id: '客户编号',
    city: '城市',
    amount: '实付金额',
    member_id: '会员编号',
    store_id: '门店编号',
    product_code: '商品编码',
    paid_amount: '实付金额',
    display_name: '显示姓名',
    status: '状态',
  },
)

function splitHeaderKeyAndLabel(rawHeader: string): { baseKey: string; explicitLabel?: string } {
  const trimmed = rawHeader.trim()
  const parenMatch = /^([A-Za-z0-9_.-]+)\s*[（(]([^()（）]+)[)）]$/.exec(trimmed)
  if (parenMatch) {
    return {
      baseKey: parenMatch[1]!.trim(),
      explicitLabel: parenMatch[2]!.trim(),
    }
  }
  return { baseKey: trimmed }
}

function deduplicateHeaders(rawHeaders: readonly string[]): {
  headers: { key: string; label: string }[]
  warnings: string[]
} {
  const used = new Set<string>()
  const headers: { key: string; label: string }[] = []
  const warnings: string[] = []

  for (let idx = 0; idx < rawHeaders.length; idx += 1) {
    const raw = rawHeaders[idx]!.trim()
    const { baseKey, explicitLabel } = splitHeaderKeyAndLabel(raw)
    const base = baseKey.length > 0 ? baseKey : `col_${idx + 1}`

    let candidate = base
    let suffix = 2
    while (used.has(candidate)) {
      candidate = `${base}_${suffix}`
      suffix += 1
    }

    if (raw.length === 0) {
      warnings.push(`第 ${idx + 1} 列表头为空，已自动命名为 "${candidate}"。`)
    } else if (candidate !== baseKey) {
      warnings.push(`表头列名 "${baseKey}" 重复，已自动去重为 "${candidate}"。`)
    }

    const lowerKey = candidate.toLowerCase()
    const label =
      explicitLabel ??
      (Object.hasOwn(COMMON_COLUMN_LABELS, candidate)
        ? COMMON_COLUMN_LABELS[candidate]!
        : Object.hasOwn(COMMON_COLUMN_LABELS, lowerKey)
          ? COMMON_COLUMN_LABELS[lowerKey]!
          : candidate)

    used.add(candidate)
    headers.push({ key: candidate, label })
  }

  return { headers, warnings }
}

export function parseCsvText(
  text: string,
  tableId: string,
  title?: string,
  subtitle?: string,
): { ok: true; table: CsvTable; warnings: readonly string[] } | { ok: false; error: string } {
  if (typeof text !== 'string') {
    return { ok: false, error: '输入内容无效，请提供有效的 CSV/TSV 文本。' }
  }
  if (text.length > MAX_CSV_INPUT_CHARS) {
    return {
      ok: false,
      error: `输入体积超过安全上限（最多 ${MAX_CSV_INPUT_CHARS} 字符）。`,
    }
  }

  const noBom = text.replace(/^\uFEFF+/, '')
  const normalized = noBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const trimmed = normalized.trim()
  if (!trimmed) {
    return { ok: false, error: '输入内容为空，请粘贴或选择包含表头的 CSV/TSV 数据。' }
  }

  const useTsv = detectTsvDelimiter(trimmed)

  let matrix: string[][]
  try {
    matrix = splitDelimitedLines(trimmed, useTsv ? '\t' : ',')
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'CSV 解析失败。',
    }
  }

  if (matrix.length < 2) {
    return { ok: false, error: '至少需要 1 行表头和 1 行数据记录。' }
  }

  const { headers, warnings } = deduplicateHeaders(matrix[0]!)
  const extraCells: { rowIndex: number; cells: readonly string[] }[] = []

  const columns: CsvColumnMeta[] = headers.map(({ key, label }, idx) => ({
    key,
    label,
    sampleHint: (matrix[1]?.[idx] ?? '').trim(),
  }))

  const rows: Record<string, string>[] = []
  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r]!
    if (cells.length < headers.length) {
      warnings.push(`第 ${r + 1} 行缺少 ${headers.length - cells.length} 列，已自动补空值。`)
    } else if (cells.length > headers.length) {
      const extras = cells.slice(headers.length).map((v) => v.trim())
      extraCells.push({ rowIndex: r + 1, cells: extras })
      warnings.push(`第 ${r + 1} 行多出 ${extras.length} 列额外数据，已安全保留。`)
    }

    const rowObj = Object.create(null) as Record<string, string>
    for (let c = 0; c < headers.length; c += 1) {
      rowObj[headers[c]!.key] = (cells[c] ?? '').trim()
    }
    rows.push(rowObj)
  }

  const table: CsvTable = {
    id: tableId,
    title: title || tableId,
    subtitle: subtitle || `用户导入 · ${rows.length} 行 × ${columns.length} 列`,
    columns,
    rows,
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(extraCells.length > 0 ? { extraCells } : {}),
  }

  return {
    ok: true,
    table,
    warnings,
  }
}

export function serializeTableToCsv(table: CsvTable): string {
  const escapeCell = (val: string) => {
    if (/[",\n\r]/.test(val)) {
      return `"${val.replaceAll('"', '""')}"`
    }
    return val
  }
  const header = table.columns.map((c) => escapeCell(c.key)).join(',')
  const body = table.rows.map((row) =>
    table.columns
      .map((c) => {
        const val = Object.hasOwn(row, c.key) ? (row[c.key] ?? '') : ''
        return escapeCell(val)
      })
      .join(','),
  )
  return [header, ...body].join('\n')
}
