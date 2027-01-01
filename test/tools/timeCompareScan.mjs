// timeCompareScan.mjs — 測試用之掃描:時刻欄之字串直接比先後者(不帶 .test. 中綴:共用層;以語法樹判定)
//
// 【判定】時刻字串之時區表示可不同,比字面即得錯誤之先後;須先轉為毫秒(core/util/values 之 msOfTimeTZ、timeOrderOf)。下列以「值帶有時刻字串」者為運算元即為一處:
//   ①大於、小於、大於等於、小於等於 ②cmp(a, b)(含匯入時改名者)③a.localeCompare(b) ④沒有比較函數之 sort()、toSorted()(取出時刻欄之清單)
//   ⑤lodash 之 sortBy、orderBy、maxBy、minBy 以時刻欄為鍵。只比是否相同(===)者不在內。
// 【值帶有時刻字串】時刻欄名之屬性(含 ?.、以字串常值之中括號取用)、時刻欄名之參數或解構所得(含改名者)、以上經 String、strOf 等轉字串之函數、字串方法、
//   ||、??、&&、條件式、模板字串所得者,及以之初始化或賦值之變數。其餘函數之回傳(msOfTimeTZ、Date.parse、Number 等)視為已轉換;有宣告之變數依其值判定,
//   不依名稱(const at = msOfTimeTZ(h.at) 不算)。
// 【看不到者】經物件或陣列中轉(const o = { t: r.at })、以變數為鍵之取用(r[k])、跨函數傳遞而參數改用他名者。以變數為鍵者本套件只有 timeOrderOf 一處,由行為測試驗。
// 【欄名之全集】TIME_NAMES 與 NOT_TIME(名稱像時刻而不是時刻字串者,附理由)合起來須涵蓋原始碼內所有以 At、Until、Since、Iso 結尾之名稱(timeLikeNamesOf);
//   新增時刻欄而未登記者即紅。

import { parse } from 'acorn'

/** 時刻字串之欄名與變數名 */
export const TIME_NAMES = new Set([
    'at', 'since', 'deadline', 'until', 'windowFrom', 'nowIso', 'sinceIso',
    'addedAt', 'archivedAt', 'backoffUntil', 'collectedAt', 'cooldownUntil', 'createdAt', 'deadAt', 'deferredAt', 'disabledAt', 'discoverFailAt', 'endedAt',
    'evictedAt', 'exhaustedAt', 'extractedAt', 'failedAt', 'foundAt', 'healthRecheckedAt', 'lastDiscoverAt', 'lastFetchAt', 'lastSeenAt', 'notedAt', 'pausedAt', 'publishedAt',
    'rawAt', 'reprobedAt', 'resolvedAt', 'retryAt', 'retryRequestedAt', 'revivedAt', 'startedAt', 'updatedAt', 'waivedAt',
])

/** 轉字串而不改變其為時刻字串之函數 */
const TEXT_FUNCS = new Set(['String', 'strOf', 'str', 's', 'textValueOf', 'strictTextOf', 'oneline'])
/** 字串方法:結果仍為時刻字串(或其一部分) */
const TEXT_METHODS = new Set(['trim', 'slice', 'substring', 'toString', 'valueOf', 'toLowerCase', 'toUpperCase', 'replace', 'replaceAll', 'concat', 'padEnd', 'padStart'])
const BY_KEY = new Set(['sortBy', 'orderBy', 'maxBy', 'minBy'])
const ORDER_OPS = new Set(['<', '>', '<=', '>='])
const FUNCS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const SCOPED = new Set(['Program', 'BlockStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'CatchClause', 'SwitchStatement', 'StaticBlock', ...FUNCS])

/** 子節點(依原始碼之順序) */
const childrenOf = (node) => Object.entries(node).flatMap(([k, v]) => (k === 'type' ? [] : (Array.isArray(v) ? v : [v]))).filter((x) => x && typeof x.type === 'string')

/** 屬性名(識別字,或以字串常值之中括號取用者);其餘為空字串 */
const keyNameOf = (key, computed) => (!computed && key.type === 'Identifier' ? key.name : (key.type === 'Literal' && typeof key.value === 'string' ? key.value : ''))

/**
 * 掃描一份原始碼中直接比時刻字串之先後者(檔頭【判定】)
 *
 * @param {String} src 輸入原始碼(ES 模組)
 * @returns {Array} 回傳 [{ line:行號(1 起), code:該處之原始碼 }](依出現序)
 * @example
 * console.log(timeCompareSitesOf('rows.sort((a, b) => cmp(String(a.at), String(b.at)))').length, timeCompareSitesOf('ms(a.at) < ms(b.at)').length)
 * // => 1 0
 */
export function timeCompareSitesOf(src) {
    const text = String(src).replace(/\r\n/g, '\n')
    const root = parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
    const scopeOf = new WeakMap() // 節點 → 所在之層 { up, names: Map(名稱 → { values:[節點], time:Boolean }) }
    const cmpNames = new Set(['cmp'])

    const bind = (scope, pattern, value, name = '') => {
        if (!pattern) return
        if (pattern.type === 'Identifier') {
            // 有值者依其值判定;參數與解構所得依欄名(改名者取原欄名)
            scope.names.set(pattern.name, { values: value ? [value] : [], time: !value && TIME_NAMES.has(name || pattern.name) })
        }
        else if (pattern.type === 'AssignmentPattern') bind(scope, pattern.left, null, name)
        else if (pattern.type === 'RestElement') bind(scope, pattern.argument, null)
        else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((x) => bind(scope, x, null))
        else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => (p.type === 'Property' ? bind(scope, p.value, null, keyNameOf(p.key, p.computed)) : bind(scope, p, null)))
    }
    const findIn = (scope, name) => {
        for (let x = scope; x; x = x.up) if (x.names.has(name)) return x.names.get(name)
        return null
    }
    // 第一趟:建各層之宣告;第二趟:賦值記入所屬之宣告
    const declare = (node, scope) => {
        const own = SCOPED.has(node.type) ? { up: scope, names: new Map() } : scope
        scopeOf.set(node, own)
        if (FUNCS.has(node.type)) node.params.forEach((p) => bind(own, p, null))
        if (node.type === 'VariableDeclaration') node.declarations.forEach((d) => bind(own, d.id, d.init))
        if (node.type === 'ImportDeclaration') {
            for (const s of node.specifiers) if (s.type === 'ImportSpecifier' && s.imported.name === 'cmp') cmpNames.add(s.local.name)
        }
        childrenOf(node).forEach((c) => declare(c, own))
    }
    const assign = (node) => {
        if (node.type === 'AssignmentExpression' && node.left.type === 'Identifier') findIn(scopeOf.get(node), node.left.name)?.values.push(node.right)
        childrenOf(node).forEach(assign)
    }
    declare(root, null)
    assign(root)

    const carries = (node, seen = new Set()) => {
        if (!node || seen.has(node)) return false
        seen.add(node)
        const any = (...xs) => xs.some((x) => carries(x, seen))
        switch (node.type) {
        case 'Identifier': {
            const v = findIn(scopeOf.get(node), node.name)
            return v ? v.time || any(...v.values) : TIME_NAMES.has(node.name)
        }
        case 'MemberExpression': return TIME_NAMES.has(keyNameOf(node.property, node.computed))
        case 'ChainExpression': return any(node.expression)
        case 'LogicalExpression': return any(node.left, node.right)
        case 'ConditionalExpression': return any(node.consequent, node.alternate)
        case 'AssignmentExpression': return any(node.right)
        case 'TemplateLiteral': return any(...node.expressions)
        case 'BinaryExpression': return node.operator === '+' && any(node.left, node.right)
        case 'CallExpression':
            if (node.callee.type === 'Identifier') return TEXT_FUNCS.has(node.callee.name) && any(...node.arguments)
            if (node.callee.type === 'MemberExpression') return TEXT_METHODS.has(keyNameOf(node.callee.property, node.callee.computed)) && any(node.callee.object)
            return false
        default: return false
        }
    }
    // 取出時刻欄之清單:x.map((r) => r.at)(其後可再接 filter 等)
    const pickerCarries = (f) => FUNCS.has(f?.type) && (f.body.type === 'BlockStatement' ? f.body.body.some((x) => x.type === 'ReturnStatement' && carries(x.argument)) : carries(f.body))
    const listCarries = (node) => {
        for (let x = node; x; x = x.type === 'CallExpression' ? x.callee : (x.type === 'ChainExpression' ? x.expression : x.object)) {
            if (x.type === 'CallExpression' && x.callee.type === 'MemberExpression' && ['map', 'flatMap'].includes(keyNameOf(x.callee.property, x.callee.computed)) && pickerCarries(x.arguments[0])) return true
            if (x.type === 'ArrayExpression') return x.elements.some((e) => e && (carries(e) || (e.type === 'SpreadElement' && listCarries(e.argument))))
            if (x.type === 'Identifier') return (findIn(scopeOf.get(x), x.name)?.values || []).some((v) => v !== node && v.type === 'CallExpression' && listCarries(v))
        }
        return false
    }
    const keyCarries = (a) => a && ((a.type === 'Literal' && TIME_NAMES.has(a.value)) || (a.type === 'ArrayExpression' && a.elements.some(keyCarries)) || pickerCarries(a))

    const out = []
    const visit = (node) => {
        let hit = false
        if (node.type === 'BinaryExpression' && ORDER_OPS.has(node.operator)) hit = carries(node.left) || carries(node.right)
        if (node.type === 'CallExpression') {
            const member = node.callee.type === 'MemberExpression'
            const name = member ? keyNameOf(node.callee.property, node.callee.computed) : (node.callee.type === 'Identifier' ? node.callee.name : '')
            if (!member && cmpNames.has(name)) hit = node.arguments.some((a) => carries(a))
            if (member && name === 'localeCompare') hit = carries(node.callee.object) || node.arguments.some((a) => carries(a))
            if (member && ['sort', 'toSorted'].includes(name) && !node.arguments.length) hit = listCarries(node.callee.object)
            if (BY_KEY.has(name)) hit = node.arguments.some(keyCarries)
        }
        if (hit) out.push({ line: node.loc.start.line, code: text.slice(node.start, node.end) })
        childrenOf(node).forEach(visit)
    }
    visit(root)
    return out
}

/**
 * 原始碼內名稱像時刻者(以 At、Until、Since、Iso 結尾之識別字、屬性與字串鍵)
 *
 * @param {String} src 輸入原始碼(ES 模組)
 * @returns {Set} 回傳名稱集合
 * @example
 * console.log([...timeLikeNamesOf('x.retryAt = { nowIso }')])
 * // => [ 'retryAt', 'nowIso' ]
 */
export function timeLikeNamesOf(src) {
    const out = new Set()
    const visit = (node) => {
        const name = node.type === 'Identifier' ? node.name : (node.type === 'Literal' && typeof node.value === 'string' ? node.value : '')
        if (/^[a-z][A-Za-z]*(At|Until|Since|Iso)$/.test(name)) out.add(name)
        childrenOf(node).forEach(visit)
    }
    visit(parse(String(src), { ecmaVersion: 'latest', sourceType: 'module' }))
    return out
}

export default { TIME_NAMES, timeCompareSitesOf, timeLikeNamesOf }
