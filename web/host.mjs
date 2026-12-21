export {documents} from './files.mjs';
export const loadCatalog = () => JSON.parse(document.querySelector('#catalog').textContent);
export function connect() {
  // 文件操作由浏览器的文件选择框和下载功能处理。
}
