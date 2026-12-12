import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import ItemPhoto from './ItemPhoto.jsx';
import FaceArtwork from './ProductFaceArtwork.jsx';
import registry from '../data/productInspectionFaces.json';
import { productInspectionProfile, resolveInspectionArtwork, validInspectionQuad } from '../utils/productInspection.mjs';
import { PHONE_TILE_MOTION, POINTER_TILE_MOTION, phoneItemMotion, subscribeCatalogTilt } from '../utils/catalogMotion.mjs';
import { cardFoilMask, tileFoilLight } from '../utils/cardSurface.mjs';
import './catalog-item-display.css';

// A lightweight front view: one texture and one shared sensor subscription,
// rather than mounting the full six-face inspector for every search result.
export default function CatalogItemDisplay({ product={}, src='', alt='', sizes='240px', fallbackClassName='' }) {
  return <ItemDisplay key={`${product.tcgplayerProductId || product.catalogProductId || product.id || ''}:${src}`} product={product} src={src} alt={alt} sizes={sizes} fallbackClassName={fallbackClassName}/>;
}
function ItemDisplay({product,src,alt,sizes,fallbackClassName}) {
  const host=useRef(null), surface=useRef(null), shade=useRef(null);
  const [ratio,setRatio]=useState(1),[failed,setFailed]=useState(false),[artReady,setArtReady]=useState(false);
  const catalogSource=/^https:\/\/(?:tcgplayer-cdn\.tcgplayer\.com|product-images\.tcgplayer\.com|images\.pokemontcg\.io)\//.test(src) || [product.catalogImageUrl,product.catalog_image_url].filter(Boolean).includes(src);
  const ownerPhoto=[product.displayImage,product.itemImage,product.item_image].filter(Boolean).includes(src) || (!catalogSource && [product.photoUrl,product.photo_url].filter(Boolean).includes(src));
  const artwork=ownerPhoto ? null : resolveInspectionArtwork(product,registry);
  const front=!failed && validInspectionQuad(artwork?.faces?.front?.quad) ? artwork.faces.front : null;
  const profile=productInspectionProfile(product);
  const card=profile.shape==='card' && !ownerPhoto;
  // Holo and reverse holo tiles get the same foil areas as the inspector.
  const foilMask=card ? cardFoilMask(profile.surface,profile.initialFinish) : 'none';
  const finish=foilMask==='none' ? 'regular' : profile.initialFinish;
  const aspect=front && artwork.dimensions ? artwork.dimensions.width/artwork.dimensions.height : card ? 63/88 : ratio;
  useLayoutEffect(()=>{
    const element=host.current,node=surface.current;
    if(!element||!node)return undefined;
    return observeTileSize(element,(width,height)=>{const fitted=Math.min(width,height*aspect);for(const target of [node,shade.current])if(target){target.style.width=`${fitted}px`;target.style.height=`${fitted/aspect}px`;}});
  },[aspect]);
  useEffect(()=>{
    let unsubscribe;
    // Card tiles turn and slide further with the phone; other items keep the gentle turn.
    const apply=next=>{const node=surface.current;if(node){turnTile(node,shade.current,node.dataset.card==='true'?phoneItemMotion(next,PHONE_TILE_MOTION):{pitch:next.pitch,yaw:next.yaw,driftX:0,driftY:0});lightTile(node,next);}};
    const observe=visible=>{unsubscribe?.();unsubscribe=visible?subscribeCatalogTilt(apply):undefined;if(!visible)apply({pitch:0,yaw:0});};
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>observe(entries[0].isIntersecting));
    if(observer)observer.observe(host.current);else observe(true);
    return()=>{observer?.disconnect();unsubscribe?.();};
  },[]);
  // On a computer a card tile leans toward the mouse, and the light follows it
  // across a foil tile. The point is measured from the unturned tile area, so
  // the card's own lean never feeds back into it.
  const hover=event=>{
    const node=surface.current,element=host.current;
    if(event.pointerType!=='mouse'||!node||!element||window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)return;
    const box=element.getBoundingClientRect(),width=parseFloat(node.style.width)||box.width,height=parseFloat(node.style.height)||box.height;
    if(!width||!height)return;
    const point={x:(event.clientX-box.left-box.width/2)/(width/2),y:(event.clientY-box.top-box.height/2)/(height/2)};
    node.dataset.pointerTurn='true';
    turnTile(node,shade.current,phoneItemMotion(point,POINTER_TILE_MOTION));
    if(finish!=='regular')lightTile(node,point,true);
  };
  const leave=event=>{const node=surface.current;if(event.pointerType!=='mouse'||!node)return;turnTile(node,shade.current,{pitch:0,yaw:0,driftX:0,driftY:0});if(finish!=='regular')lightTile(node,{x:0,y:0});};
  return <span ref={host} className="catalog-item-display" onPointerMove={card?hover:undefined} onPointerLeave={card?leave:undefined}>{card ? <span ref={shade} className="catalog-item-display__shadow" data-ready={artReady} aria-hidden="true"/> : null}<span ref={surface} className="catalog-item-display__surface" data-card={card} data-projected={Boolean(front)} data-foil={finish} data-art-ready={artReady} style={finish==='regular'?undefined:{'--foil-mask':foilMask}}>
    {front ? <FaceArtwork texture={front} title={alt || product.name || 'Item'} face="front" loading="lazy" onReady={ready=>{setArtReady(Boolean(ready));if(!ready)setFailed(true);}}/> : <ItemPhoto product={product} src={src} alt={alt} sizes={sizes} fallbackClassName={fallbackClassName} onLoad={event=>{const image=event.currentTarget;setArtReady(true);if(image.naturalHeight)setRatio(image.naturalWidth/image.naturalHeight);}}/>}
    {finish==='regular' ? null : <><span className="catalog-item-display__foil" aria-hidden="true"/><span className="catalog-item-display__glint" aria-hidden="true"/></>}
  </span></span>;
}

// Speed (Nov 29 2026): tiles are sized from one shared ResizeObserver, whose sizes arrive after
// layout and before paint. Reading clientWidth in each tile's layout effect forced a full page
// layout per tile: opening a 2,000-card Collection spent 3.8 s here on a desktop CPU.
let tileResizeObserver=null;
const tileResizeTargets=new WeakMap();
function observeTileSize(element,onSize){
  if(typeof ResizeObserver==='undefined'){onSize(element.clientWidth,element.clientHeight);return ()=>{};}
  tileResizeObserver??=new ResizeObserver(entries=>{for(const entry of entries)tileResizeTargets.get(entry.target)?.(entry.contentRect.width,entry.contentRect.height);});
  tileResizeTargets.set(element,onSize);
  tileResizeObserver.observe(element);
  return ()=>{tileResizeObserver?.unobserve(element);tileResizeTargets.delete(element);};
}

// Turns a tile and slides it; a card's shadow on the tile moves half as far, as
// the shadow of a card lifted off a table does.
function turnTile(node,shade,turn){
  node.style.setProperty('--item-pitch',`${turn.pitch}deg`);node.style.setProperty('--item-yaw',`${turn.yaw}deg`);
  for(const target of shade?[node,shade]:[node]){target.style.setProperty('--item-drift-x',`${turn.driftX}px`);target.style.setProperty('--item-drift-y',`${turn.driftY}px`);}
}

// The pointer moves the light directly; a phone tilt moves it the opposite way,
// as a fixed lamp's reflection does on a tilted card.
function lightTile(node,tilt,pointer=false){
  const light=tileFoilLight(pointer ? {x:-tilt.x,y:-tilt.y} : tilt);
  node.style.setProperty('--tile-light-x',`${light.x}%`);node.style.setProperty('--tile-light-y',`${light.y}%`);
  node.style.setProperty('--tile-foil-shift',`${light.shift}%`);node.style.setProperty('--tile-foil-angle',`${light.angle}deg`);
}
