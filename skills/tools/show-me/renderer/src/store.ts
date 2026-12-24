// 浏览器禁用本地存储时，读写 localStorage 会直接抛错：读当作没存过，写就只在本次有效
export const load = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
export const save = (key: string, v: string) => { try { localStorage.setItem(key, v) } catch { /* 本次有效 */ } }

// 地址里 # 后面的节名；转义写坏的地址按没有节名处理
export const hashId = () => { try { return decodeURIComponent(location.hash.slice(1)) } catch { return "" } }
