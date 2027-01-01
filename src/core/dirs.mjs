// dirs.mjs — workDir → 各輸出目錄的展開(套件與執行端共用同一份展開,不各寫一份而靠人肉對齊)
//
// 【路徑於呼叫當下定案】相對路徑若留到讀寫時才解析,行程其後切換工作目錄即讀寫到他處,並覆寫該處之同名檔。故展開之結果一律為絕對路徑
//   (absPathOf);下游套件以 extra 宣告之目錄同此。已為完整路徑者原樣,不消去其中之 `..`;相對路徑之 `..` 於 Windows 依字面消去,
//   其他平台保留、由系統解析(皆為 wsemi fsGetAbsPath 之規則)。

import path from 'path'
import isestr from 'wsemi/src/isestr.mjs'
import fsGetAbsPath from 'wsemi/src/fsGetAbsPath.mjs'
import { isParamObj } from './util/paramObj.mjs'

/** Windows 之磁碟根經正規化(去尾斜線)後之形:仍指磁碟根,不得再依該磁碟之目前資料夾解析 */
const DRIVE_ROOT = /^[A-Za-z]:$/

/**
 * 路徑於呼叫當下轉為絕對路徑:已為完整路徑者原樣,相對者接目前工作目錄(Windows 之結果以 / 分隔);非字串、空字串、只有空白者原樣回傳
 *
 * @param {*} p 輸入路徑
 * @returns {*} 回傳絕對路徑字串;不轉換者回傳原輸入值
 * @example
 * console.log(absPathOf('c:/kb/log'), absPathOf('') === '', absPathOf(undefined))
 * // => c:/kb/log true undefined
 *
 * console.log(absPathOf('kb/log') === `${process.cwd().replace(/\\/g, '/')}/kb/log`)
 * // => true
 */
export function absPathOf(p) {
    const abs = fsGetAbsPath(p)
    return abs === p || path.sep !== '\\' ? abs : abs.replace(/\\/g, '/')
}

/**
 * 路徑錨點正規化:轉為絕對路徑(檔頭【路徑於呼叫當下定案】)、反斜線轉正斜線、去尾斜線
 *
 * @param {String} workDir 輸入工作目錄路徑字串(相對者以呼叫當下之工作目錄為基準)
 * @returns {String} 回傳正規化後之絕對路徑字串(反斜線轉正斜線、去尾斜線)
 * @throws {Error} workDir 非有效字串時拋出
 * @example
 * console.log(normalizeWorkDir('c:/kb\\sub\\'))
 * // => c:/kb/sub
 */
export function normalizeWorkDir(workDir) {

    //check
    if (!isestr(workDir)) {
        throw new Error('normalizeWorkDir 需要 workDir（路徑字串）')
    }

    const abs = path.sep === '\\' && DRIVE_ROOT.test(workDir) ? workDir : absPathOf(workDir)
    return abs.replace(/\\/g, '/').replace(/\/$/, '')
}

/** 本套件之基本輸出目錄(相對 workDir) */
const BASE_DIRS = Object.freeze({ db: 'db', log: 'log', tmp: 'tmp', state: 'state', knowledge: 'knowledge' })

/**
 * 由 workDir 展開全部輸出目錄;overrides 逐鍵覆寫(cfg.dirs)。結果皆為絕對路徑(檔頭【路徑於呼叫當下定案】)。
 *
 * 【extra:下游套件之目錄】下游套件(如摘要之筆記目錄)以 extra 宣告其目錄(相對 workDir 之子路徑),與基本目錄同一份展開——
 *   其總組裝之 cfg.dirs 鍵集據此檢核;extra 不可重定基本目錄(重名即拋,免得下游悄悄改掉抓取之落點)。
 *
 * @param {String} workDir 輸入工作目錄路徑字串
 * @param {Object} [overrides={}] 輸入逐鍵覆寫物件(cfg.dirs)，非物件時視為{}；相對路徑以呼叫當下之工作目錄為基準；其餘鍵同樣帶入結果(非字串者原樣)
 * @param {Object} [extra={}] 輸入下游目錄 { 鍵: 相對 workDir 之子路徑 }，非物件時視為{}；值非字串者略過
 * @returns {Object} 回傳全部輸出目錄物件 {db, log, tmp, state, knowledge, ...extra}(皆為絕對路徑字串)
 * @throws {Error} workDir 非有效字串(見 normalizeWorkDir)、或 extra 重定基本目錄時拋出
 * @example
 * console.log(expandDirs('c:/kb').db)
 * // => c:/kb/db
 *
 * console.log(expandDirs('c:/kb', { knowledge: 'd:/vault/知識' }).knowledge)
 * // => d:/vault/知識
 *
 * console.log(expandDirs('c:/kb', {}, { notes: 'knowledge/notes' }).notes)
 * // => c:/kb/knowledge/notes
 */
export function expandDirs(workDir, overrides = {}, extra = {}) {

    //check
    if (!isParamObj(overrides)) {
        overrides = {}
    }
    if (!isParamObj(extra)) {
        extra = {}
    }
    const clash = Object.keys(extra).filter((k) => k in BASE_DIRS)
    if (clash.length) {
        throw new Error(`expandDirs 之 extra 不可重定基本目錄：${clash.join('、')}（基本目錄：${Object.keys(BASE_DIRS).join('、')}）`)
    }

    const w = normalizeWorkDir(workDir)
    const sub = (rel) => absPathOf(`${w}/${String(rel).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')}`)
    return {
        ...Object.fromEntries(Object.entries(BASE_DIRS).map(([k, rel]) => [k, sub(rel)])),
        ...Object.fromEntries(Object.entries(extra).filter(([, rel]) => isestr(rel)).map(([k, rel]) => [k, sub(rel)])),
        ...Object.fromEntries(Object.entries(overrides).map(([k, v]) => [k, absPathOf(v)])),
    }
}

export default { absPathOf, normalizeWorkDir, expandDirs }
