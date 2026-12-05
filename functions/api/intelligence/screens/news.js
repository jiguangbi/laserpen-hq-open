import {serve} from '../../../../backend/preview/news-screen.js';
export const onRequest=context=>serve(context,false);
