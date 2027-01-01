// cli.mjs — 命令列之共用小工具:是否為直接執行(isDirectRun)
//
// 【為何一份】「被 import 時不執行、直接執行(node <檔> …)時才跑」之判定各命令列各寫一份時,語意即悄悄分歧(有的 Windows 路徑不分大小寫、
//   有的分;有的一律轉小寫;有的解符號連結、有的不解)——路徑寫法不一致即誤判為被 import 而不執行。本套件與下游套件之命令列(評分、抓取器、
//   工具)一律取本檔。
// 【比對實際檔案】兩端以 wsemi fsIsSameFile 比對是否為同一實體檔——經連結執行時 process.argv[1] 為連結之路徑,import.meta.url 卻是解連結後之
//   實際路徑;大小寫、短檔名、UNC 寫法、junction、硬連結皆判得出。路徑解析後字面相同者,檔不存在亦為是。

import { fileURLToPath } from 'url'
import fsIsSameFile from 'wsemi/src/fsIsSameFile.mjs'

/**
 * 是否為直接執行(node <該檔> …;被 import 時為 false):process.argv[1] 與呼叫端之模組路徑是否為同一實體檔(檔頭【比對實際檔案】)
 *
 * @param {String} metaUrl 輸入呼叫端之 import.meta.url
 * @returns {Boolean} 回傳是否直接執行(argv[1] 未給、metaUrl 非 file URL 皆為 false)
 * @example
 * if (isDirectRun(import.meta.url)) main()
 */
export function isDirectRun(metaUrl) {
    try {
        return fsIsSameFile(fileURLToPath(metaUrl), process.argv[1])
    }
    catch {
        return false // metaUrl 非 file URL
    }
}

export default { isDirectRun }
