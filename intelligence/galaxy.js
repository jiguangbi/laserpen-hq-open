// Original deterministic sky artwork, rasterized once. Animation uses CSS compositing.
function nebula(compact,random){
 const canvas=document.createElement('canvas');canvas.width=compact?480:720;canvas.height=480;
 const ctx=canvas.getContext('2d');if(!ctx)return null;
 const image=ctx.createImageData(canvas.width,canvas.height);
 const grids=[8,16,32,64,128].map(size=>({size,data:Float32Array.from({length:(size+1)*(size+1)},random)}));
 const smooth=t=>t*t*(3-2*t);
 const noise=(x,y)=>{let value=0,weight=.52;
  for(const {size,data}of grids){const gx=x*size,gy=y*size,ix=Math.floor(gx),iy=Math.floor(gy),a=smooth(gx-ix),b=smooth(gy-iy),stride=size+1;
   const top=data[iy*stride+ix]*(1-a)+data[iy*stride+ix+1]*a,bottom=data[(iy+1)*stride+ix]*(1-a)+data[(iy+1)*stride+ix+1]*a;
   value+=(top*(1-b)+bottom*b)*weight;weight*=.5;
  }return value;
 };
 for(let py=0;py<canvas.height;py++)for(let px=0;px<canvas.width;px++){
  const x=px/canvas.width,y=py/canvas.height,n=noise(x,y),ridge=y-(.49-.42*(x-.5)+Math.sin(x*7)*.025);
  const band=Math.exp(-Math.pow(ridge/(.075+n*.09),2)),haze=Math.exp(-Math.pow(ridge/.3,2));
  const dust=Math.max(0,Math.min(1,(n-.27)*2.5));
  const cloud=band*(.18+dust*.82),wide=haze*dust*.27,violet=(Math.sin(x*9+y*4)*.5+.5)*cloud;
  const i=(py*canvas.width+px)*4;
  image.data[i]=10+cloud*48+wide*18+violet*11;
  image.data[i+1]=24+cloud*65+wide*32;
  image.data[i+2]=46+cloud*96+wide*50+violet*18;image.data[i+3]=255;
 }
 ctx.putImageData(image,0,0);return canvas.toDataURL('image/png');
}
export function mountGalaxy(scene,compact){
 const root=document.createElement('div');root.className='hq-galaxy';root.setAttribute('aria-hidden','true');
 let seed=74123;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const cloud=document.createElement('div');cloud.className='galaxy-nebula';
 const artwork=nebula(compact,random);if(artwork)cloud.style.backgroundImage=`url("${artwork}")`;
 root.append(cloud);
 for(const near of [false,true]){
  const stars=document.createElement('div');stars.className='galaxy-stars '+(near?'galaxy-near':'galaxy-far');
  const gradients=[],count=compact?(near?38:52):(near?70:110);
  for(let i=0;i<count;i++){
   const x=(random()*100).toFixed(2),y=(random()*100).toFixed(2),r=near?.65+random()*.65:.3+random()*.35,alpha=(near?.48+random()*.4:.22+random()*.35).toFixed(2);
   gradients.push(`radial-gradient(circle at ${x}% ${y}%,rgba(203,222,255,${alpha}) 0 ${r.toFixed(2)}px,transparent ${(r+1).toFixed(2)}px)`);
   if(near&&i%14===0)gradients.push(`radial-gradient(circle at ${x}% ${y}%,#a9c7ff30,transparent 4px)`);
  }
  stars.style.backgroundImage=gradients.join(',');root.append(stars);
 }
 scene.prepend(root);
 const motion=matchMedia('(prefers-reduced-motion:reduce)');
 const pause=()=>root.dataset.paused=String(document.hidden);document.addEventListener('visibilitychange',pause);pause();
 let last=0;
 return {update(camera,target,now){
  if(motion.matches||document.hidden||now-last<(compact?250:100))return;last=now;
  const x=camera.position.x-target.x,y=camera.position.y-target.y,z=camera.position.z-target.z,r=Math.hypot(x,y,z)||1;
  root.style.setProperty('--galaxy-x',(x/r*14).toFixed(2)+'px');root.style.setProperty('--galaxy-y',((y/r-.5)*9).toFixed(2)+'px');
 }};
}
