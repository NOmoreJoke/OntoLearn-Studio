import type { CsvColumnMeta, CsvTable } from './types'

function splitCsvLines(text: string): string[][] {
  const clean = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        currentField += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      currentRow.push(currentField)
      currentField = ''
    } else if (ch === '\n') {
      currentRow.push(currentField)
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow)
      }
      currentRow = []
      currentField = ''
    } else {
      currentField += ch
    }
  }

  if (inQuotes) {
    throw new Error('CSV 格式错误：存在未闭合的双引号。')
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField)
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow)
    }
  }

  return rows
}

function splitTsvLines(text: string): string[][] {
  const clean = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
  return clean
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => line.split('\t'))
}

export function parseCsvText(
  text: string,
  tableId: string,
  title?: string,
  subtitle?: string,
): { ok: true; table: CsvTable } | { ok: false; error: string } {
  const trimmed = text.trim()
  if (!trimmed) {
    return { ok: false, error: '输入内容为空，请粘贴或选择包含表头的 CSV/TSV 数据。' }
  }

  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? ''
  const useTsv = firstLine.includes('\t') && !firstLine.includes(',')

  let matrix: string[][]
  try {
    matrix = useTsv ? splitTsvLines(trimmed) : splitCsvLines(trimmed)
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'CSV 解析失败。',
    }
  }

  if (matrix.length < 2) {
    return { ok: false, error: '至少需要 1 行表头和 1 行数据记录。' }
  }

  const rawHeaders = matrix[0]!.map((h) => h.trim())
  if (rawHeaders.some((h) => h.length === 0)) {
    return { ok: false, error: '表头中存在空列名，请补全后再导入。' }
  }

  const uniqueHeaders = new Set(rawHeaders)
  if (uniqueHeaders.size !== rawHeaders.length) {
    return { ok: false, error: '表头存在重复列名，请保证列名唯一。' }
  }

  const columns: CsvColumnMeta[] = rawHeaders.map((key) => ({
    key,
    label: key,
    sampleHint: matrix[1]?.[rawHeaders.indexOf(key)]?.trim() ?? '',
  }))

  const rows: Record<string, string>[] = []
  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r]!
    if (cells.length !== rawHeaders.length) {
      return {
        ok: false,
        error: `第 ${r + 1} 行列数（${cells.length}）与表头列数（${rawHeaders.length}）不一致。`,
      }
    }
    const rowObj: Record<string, string> = {}
    for (let c = 0; c < rawHeaders.length; c += 1) {
      rowObj[rawHeaders[c]!] = (cells[c] ?? '').trim()
    }
    rows.push(rowObj)
  }

  return {
    ok: true,
    table: {
      id: tableId,
      title: title || tableId,
      subtitle: subtitle || `用户导入 · ${rows.length} 行 × ${columns.length} 列`,
      columns,
      rows,
    },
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
    table.columns.map((c) => escapeCell(row[c.key] ?? '')).join(','),
  )
  return [header, ...body].join('\n')
}
