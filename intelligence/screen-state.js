// The authenticated panel is the only producer. Scene textures subscribe to its reads.
let state={status:'等待情报接口'};
const listeners=new Set();
export function screenState(){return state;}
export function publishScreenState(next){
 state=next;
 for(const listener of listeners)listener(state);
}
export function subscribeScreenState(listener){
 listeners.add(listener);return ()=>listeners.delete(listener);
}
