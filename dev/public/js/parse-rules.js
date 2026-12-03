// dev/public/js/parse-rules.js
// 节点名规则的前端副本（和后端 dev/lib/parse.js 的 isValidNodeName 保持一致）。
// 名字就是中文名、也是文件名，所以这里只做「能不能当文件名 + 不会破坏 xxx.yes 解析」的检查。

export const NAME_MAX = 40

// Windows 文件名非法字符；「.」也不行——它会让 needs 里的 'xxx.yes' / 'xxx.no' 解析歧义
const ILLEGAL = /[\\/:*?"<>|.]/

export function isValidNodeName(name) {
  const s = name == null ? '' : String(name)
  if (!s.trim()) return false
  if (s !== s.trim()) return false
  if (s.length > NAME_MAX) return false
  if (ILLEGAL.test(s)) return false
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(s)) return false
  return true
}

/** 把用户输入规整成合法的名字（去非法字符、压缩空白、截断） */
export function sanitizeNodeName(name) {
  return String(name == null ? '' : name)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(ILLEGAL, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
}
