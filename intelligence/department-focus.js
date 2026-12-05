import * as T from 'three';
import {FullScreenQuad} from '../vendor/jsm/postprocessing/Pass.js';

// Black is non-focus (including the surroundings); white belongs to the
// selected room. Render visible surfaces with depth, including skinned and
// instanced meshes. Transparent panes blend their ownership over the interior.
export function createDepartmentFocus(renderer,scene,camera,compact){
  const size=new T.Vector2(), position=new T.Vector3(), clear=new T.Color();
  const originals=[], masks=new WeakMap(), rootMembership=new Map();
  const lastCamera=new T.Matrix4(),lastProjection=new T.Matrix4();
  let capture,mask,quad,selected,maskAge=Infinity,mix=0,lastWidth=0,lastHeight=0;
  function maskMaterial(source,inside){
    if(Array.isArray(source))return source.map(m=>maskMaterial(m,inside));
    let pair=masks.get(source);
    if(!pair){pair=[];masks.set(source,pair);}
    const key=Number(inside);
    if(!pair[key]){
      const m=new T.MeshBasicMaterial({color:inside?0xffffff:0,side:source.side,
        transparent:source.transparent,depthWrite:source.depthWrite,depthTest:source.depthTest,
        alphaTest:source.alphaTest,map:source.alphaTest?source.map:null,alphaMap:source.alphaMap,
        toneMapped:false,fog:false});
      // Instance tints, maps and lights must not alter the ownership value.
      m.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
        'outgoingLight=diffuse;\n#include <opaque_fragment>');};
      pair[key]=m;
    }
    pair[key].opacity=source.opacity;pair[key].visible=source.visible;
    return pair[key];
  }
  function prepare(){
    renderer.getDrawingBufferSize(size);
    if(!mask){
      mask=new T.WebGLRenderTarget(1,1,{minFilter:T.LinearFilter,magFilter:T.LinearFilter});
      quad=new FullScreenQuad(new T.ShaderMaterial({
        uniforms:{image:{value:null},ownership:{value:mask.texture},stepUV:{value:new T.Vector2()},amount:{value:0}},
        depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
        vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:`
          varying vec2 v;uniform sampler2D image,ownership;uniform vec2 stepUV;uniform float amount;
          void main(){
            vec4 center=texture2D(image,v);
            float weight=1.-smoothstep(.03,.95,texture2D(ownership,v).r);
            if(weight<.001){gl_FragColor=center;return;}
            vec4 sum=center*2.;float total=2.;
            for(int i=0;i<8;i++){
              float a=float(i)*.78539816;
              vec2 u=v+vec2(cos(a),sin(a))*stepUV;
              float w=1.-texture2D(ownership,u).r;
              sum+=texture2D(image,u)*w;total+=w;
            }
            vec4 soft=sum/total;
            soft.rgb=mix(vec3(dot(soft.rgb,vec3(.2126,.7152,.0722))),soft.rgb,.83)*.97;
            gl_FragColor=mix(center,soft,weight*amount);
          }`
      }));
    }
    if(lastWidth===size.x&&lastHeight===size.y)return;
    lastWidth=size.x;lastHeight=size.y;
    capture?.dispose();capture=new T.FramebufferTexture(size.x,size.y);
    capture.minFilter=capture.magFilter=T.LinearFilter;
    quad.material.uniforms.image.value=capture;
    const scale=(compact ? .48 : .65)/renderer.getPixelRatio();
    mask.setSize(Math.max(1,Math.ceil(size.x*scale)),Math.max(1,Math.ceil(size.y*scale)));
    quad.material.uniforms.stepUV.value.set(2.8/renderer.domElement.clientWidth,2.8/renderer.domElement.clientHeight);
    maskAge=Infinity;
  }
  function paintMask(agents,rooms,floor){
    rootMembership.clear();
    for(const [id,item] of rooms)if(item.floorId===floor)rootMembership.set(item.group,id);
    for(const a of agents.values()){
      if(a.floorId!==floor)continue;
      a.root.getWorldPosition(position);
      // A walking member belongs to the physical room they currently occupy.
      let owner=null;
      for(const [id,item] of rooms){
        if(item.floorId!==floor)continue;
        const r=item.room,q=item.focusRect;
        const contains=q ? position.x>=q.x0 && position.x<=q.x1 && position.z>=q.z0 && position.z<=q.z1
          : Math.abs(position.x-r.x)<=r.w/2 && Math.abs(position.z-r.z)<=r.d/2;
        if(contains){owner=id;break;}
      }
      rootMembership.set(a.root,owner);
    }
    function visit(obj,inside){
      if(!obj.visible)return;
      if(rootMembership.has(obj))inside=rootMembership.get(obj)===selected;
      if(obj.userData.focusOwner)inside=obj.userData.focusOwner===selected||obj.userData.focusNeighbor===selected;
      if(obj.isMesh||obj.isLine||obj.isPoints){
        originals.push(obj,obj.material);obj.material=maskMaterial(obj.material,inside);
      }
      for(const c of obj.children)visit(c,inside);
    }
    const bg=scene.background,shadow=renderer.shadowMap.enabled,alpha=renderer.getClearAlpha();
    renderer.getClearColor(clear);
    try{
      visit(scene,false);scene.background=null;renderer.shadowMap.enabled=false;
      renderer.setRenderTarget(mask);renderer.setClearColor(0,1);renderer.clear();
      renderer.render(scene,camera);
    }finally{
      renderer.setRenderTarget(null);scene.background=bg;renderer.shadowMap.enabled=shadow;
      renderer.setClearColor(clear,alpha);
      for(let i=0;i<originals.length;i+=2)originals[i].material=originals[i+1];
      originals.length=0;
    }
  }
  return {render(room,dt,agents,rooms,floor,reducedMotion){
    const target=room?1:0;
    mix=reducedMotion?target:T.MathUtils.clamp(mix+(room?1:-1)*dt/.28,0,1);
    if(!mix){selected=null;return;}
    prepare();maskAge+=dt;
    if(room&&room!==selected){selected=room;maskAge=Infinity;}
    if(maskAge>=(compact?1/24:1/30)||!lastCamera.equals(camera.matrixWorld)||!lastProjection.equals(camera.projectionMatrix)){
      paintMask(agents,rooms,floor);maskAge=0;
      lastCamera.copy(camera.matrixWorld);lastProjection.copy(camera.projectionMatrix);
    }
    renderer.copyFramebufferToTexture(capture);
    quad.material.uniforms.amount.value=mix;
    const auto=renderer.autoClear;renderer.autoClear=false;
    try{quad.render(renderer);}finally{renderer.autoClear=auto;}
  }};
}
