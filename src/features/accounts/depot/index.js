import { SCRIPT_VENDER } from './scripts';
import { executarNoWebview as rodar } from '../../../shared/webview';

export const venderDepot = (webview) => rodar(webview, SCRIPT_VENDER);
