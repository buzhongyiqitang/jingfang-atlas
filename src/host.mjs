export {documents} from './documents.mjs';
export {bridge as connect} from './ipc.mjs';
export async function loadCatalog() {
  const response = await fetch('./catalog.json');
  if (!response.ok) throw Error('无法加载本地方库。');
  return response.json();
}
