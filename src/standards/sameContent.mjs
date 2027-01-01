// sameContent.mjs — 檢定標準 CS10 之成群判定:符合度掃描(standards/audit)與存量處置之套用(standards/cs10Fix)同一份(內部小件,不列入主入口)
//
// 【兩種連結】網址正準代稱相同(docStandards.duplicateGroups)、跨文件段落雜湊重疊(stores/contentIndex;依入庫先後逐篇比對先前者,與入庫時同一判定)。
// 【段落雜湊】記錄有 paraKeys 者用之;無者以原文(docs 或 docTexts;與入庫同一函數 paraKeysOf)當場算,原文不可得者為 null——段落重疊無從比對。
// 【套用時以現值再判】預演之後網址或段落可被改為另一篇:套用逐件以現值確認兩份仍為同一內容(sameContentNow),預演時相連而現已不連者不得改狀態,
//   其筆記亦不得交呼叫端撤除。

import isarr from 'wsemi/src/isarr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { docTextOf } from '../core/stores/docTexts.mjs'
import { holdKey } from '../core/stores/holds.mjs'
import { cmp, strOf as s, timeOrderOf } from '../core/util/values.mjs'
import { buildIndex, paraKeysOf } from '../stores/contentIndex.mjs'
import { duplicateGroups } from './docStandards.mjs'

/**
 * 文件之段落雜湊(檔頭【段落雜湊】)
 *
 * @param {Object} stores 輸入集合(取 docTexts)
 * @param {Object} d 輸入文件記錄
 * @param {Boolean} [useMaterial=true] 輸入是否讀另存之原文
 * @returns {Promise} 回傳 Promise,resolve 回傳陣列;不可得回 null
 */
export async function paraKeysNow(stores, d, useMaterial = true) {
    if (isarr(d?.paraKeys)) return d.paraKeys
    let text = s(d?.text)
    if (!text && useMaterial) text = s((await docTextOf(stores, d.id))?.text)
    return text ? paraKeysOf(text) : null
}

/**
 * 同一內容之群(純函數;檔頭【兩種連結】)
 *
 * @param {Array} rows 輸入文件(paraKeys 非陣列者只比網址代稱)
 * @returns {Array} 回傳 [{ key:'<代稱>'|'para:<共享段數>', ids:Array(文件 id) }]
 * @example
 * const rows = [{ id: 'a', url: 'https://arxiv.org/abs/2401.01234' }, { id: 'b', url: 'https://arxiv.org/pdf/2401.01234v2' }]
 * console.log(sameContentGroups(rows).map((g) => g.ids))
 * // => [ [ 'a', 'b' ] ]
 */
export function sameContentGroups(rows) {
    const groups = duplicateGroups(rows)
    const idx = buildIndex([])
    const withKeys = rows.filter((x) => isarr(x.paraKeys) && x.paraKeys.length)
    const byNotedAt = timeOrderOf('notedAt')
    for (const d of withKeys.sort((a, b) => byNotedAt(a, b) || cmp(String(a.id), String(b.id)))) {
        const hit = idx.matchParas(d.paraKeys, d.id)
        if (hit) groups.push({ key: `para:${hit.shared}`, ids: [hit.id, d.id] })
        idx.add({ id: d.id, paraKeys: d.paraKeys })
    }
    return groups
}

/**
 * 以現值判斷某文件是否仍須與留存者合併(檔頭【套用時以現值再判】):兩者皆在、留存者仍為 noted、文件為 noted(或已改 skip)、兩份仍為同一內容、
 *   且兩者皆無使用者豁免。文件為最後讀取者:回傳之 d 至呼叫端寫入之間沒有等待
 *
 * @param {Object} stores 輸入集合 { docs(get), docTexts?(無段落雜湊者之原文), holds?(使用者豁免) }
 * @param {String} keeperId 輸入留存者 id
 * @param {String} did 輸入文件 id
 * @returns {Promise} 回傳 Promise,resolve 回傳 { ok:Boolean, d:文件現值|null }
 * @throws {Error} 網址不相連、段落雜湊不可得而未開 docTexts 集合時拋出(無從確認)
 */
export async function sameContentNow(stores, keeperId, did) {
    const keeper = await stores.docs.get(keeperId)
    const first = keeper?.status === 'noted' ? await stores.docs.get(did) : null
    if (!first) return { ok: false, d: null }
    if (isfun(stores.holds?.get)) {
        for (const id of [keeperId, did]) if ((await stores.holds.get(holdKey('doc', id, 'CS10')))?.status === 'waived') return { ok: false, d: null }
    }
    const kKeys = await paraKeysNow(stores, keeper)
    const dKeys = await paraKeysNow(stores, first)
    const d = await stores.docs.get(did)
    if (d?.status !== 'noted' && d?.status !== 'skip') return { ok: false, d: d ?? null }
    const a = { ...keeper, paraKeys: kKeys }
    const b = { ...d, paraKeys: isarr(d.paraKeys) ? d.paraKeys : dKeys }
    // 已改 skip 者之 notedAt 為改 skip 之時刻,入庫先後不可得:兩種先後皆比
    const orders = d.status === 'skip' ? [[a, b], [b, a]].map(([x, y]) => [{ ...x, notedAt: '1' }, { ...y, notedAt: '2' }]) : [[a, b]]
    if (orders.some((x) => sameContentGroups(x).length)) return { ok: true, d }
    if ((!isarr(a.paraKeys) || !isarr(b.paraKeys)) && !isfun(stores.docTexts?.get)) {
        throw new Error(`文件 ${did} 與留存者 ${keeperId} 之段落雜湊不全，且未開 docTexts 集合，無從確認仍為同一內容`)
    }
    return { ok: false, d }
}

export default { paraKeysNow, sameContentGroups, sameContentNow }
