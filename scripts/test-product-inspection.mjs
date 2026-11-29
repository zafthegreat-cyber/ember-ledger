import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { cardFoilFinish, cardFoilMask, cardSurfaceProfile, surfaceLighting, tileFoilLight } from "../src/utils/cardSurface.mjs";
import assert from "node:assert/strict";
import { productInspectionProfile, inspectionPose, inspectionDrag, inspectionFace } from "../src/utils/productInspection.mjs";

test("only explicit finish/rarity metadata selects foil; names never invent a finish", () => {
  for (const finish of ["Reverse Holofoil", "reverse-holo", "Reverse Foil"]) assert.equal(productInspectionProfile({ catalogType: "card", finish }).initialFinish, "reverse");
  for (const finish of ["Non-Holo", "Nonfoil", "Normal", "Regular"]) assert.equal(productInspectionProfile({ catalogType: "card", finish, rarity: "Holo Rare" }).initialFinish, "regular");
  assert.equal(productInspectionProfile({ catalogType: "card", rarity: "Holo Rare" }).initialFinish, "holo");
  assert.equal(productInspectionProfile({ catalogType: "card", name: "Reverse Holo Surprise", rarity: "Rare" }).knownFinish, false);
});
test("cards, boxes, packs and unspecified photos use separate geometry", () => {
  assert.equal(productInspectionProfile({ productClassification: "Raw card" }).shape, "card");
  assert.equal(productInspectionProfile({ cardNumber: "H9" }).shape, "card");
  assert.equal(productInspectionProfile({ catalogType: "sealed", productType: "Elite Trainer Box" }).shape, "box");
  assert.equal(productInspectionProfile({ catalogType: "sealed", productType: "Booster Pack" }).shape, "pack");
  assert.equal(productInspectionProfile({ catalogType: "sealed", cardNumber: "contents" }).shape, "box");
  assert.equal(productInspectionProfile({ name: "Unidentified purchase" }).shape, "photo");
});
test("unverified items never borrow a front or unrelated side/back photo", () => {
  assert.equal(productInspectionProfile({ imageUrl: "front", photos: ["receipt", "unlabelled-other"] }).back, "");
  assert.equal(productInspectionProfile({ backImageUrl: "private-back", images: { back: "other" } }).back, "private-back");
  assert.equal(productInspectionProfile({ images: { back: "explicit-back" }, leftImageUrl: "left", rightImageUrl: "right" }).left, "left");
});
test("full turns stay finite, retain the front/back relation and clamp vertical tilt", () => {
  assert.deepEqual(inspectionPose(1080, 100), { yaw: 0, pitch: 28 });
  assert.deepEqual(inspectionPose(-1080, -100), { yaw: 0, pitch: -28 });
  assert.deepEqual(inspectionPose(Infinity, NaN), { yaw: 0, pitch: 0 });
  assert.equal(inspectionFace(180), "Back view"); assert.equal(inspectionFace(90), "Side view"); assert.equal(inspectionFace(360), "Front view");
  assert.deepEqual(inspectionDrag({ yaw: 0, pitch: 0 }, 400, 99999, 300), { yaw: -80, pitch: -28 });
});
test("inspection leaves original costs, price, copy quantity and photo references byte-identical", () => {
  const item = Object.freeze({ id: "owned", catalogType: "card", finish: "Reverse Holo", quantity: 2, allocatedItemCost: 4, marketPrice: 69.22, priceCheckedAt: "2026-11-09", backImageUrl: "private-reference" });
  const before = JSON.stringify(item); productInspectionProfile(item); inspectionDrag({ yaw: 0, pitch: 0 }, 128, 30, 390);
  assert.equal(JSON.stringify(item), before);
});

test("all six faces belong to the exact standard ETB and cached shop images retain their provenance", () => {
  const manifest = JSON.parse(readFileSync("src/data/productInspectionFaces.json", "utf8"))["tcgplayer:672401"];
  assert.equal(manifest.model, "10-10372-111"); assert.equal(manifest.upc, "0196214152038");
  assert.deepEqual(Object.keys(manifest.faces).sort(), ["back","bottom","front","left","right","top"]);
  assert.equal(new Set(Object.values(manifest.faces).map(face=>face.src+JSON.stringify(face.quad))).size,6);
  for(const [name,face] of Object.entries(manifest.faces)) {
    assert.equal(face.quad.length,4); assert.ok(face.quad.flat().every(n=>Number.isFinite(n)&&n>=0&&n<=1));
    assert.match(face.sourcePage,/^https:\/\//);
    if(face.sourceKind === "shop-product-photo") {
      assert.equal(createHash("sha256").update(readFileSync("public"+face.src)).digest("hex"),face.sha256);
      assert.match(face.sourceImage,/^https:\/\/i\.ebayimg\.com\//);
    } else assert.ok(["front","left"].includes(name));
  }
});
test("box tilt can reach top and bottom without changing the card tilt limit", () => {
  assert.equal(inspectionPose(0,120,90).pitch,90);assert.equal(inspectionPose(0,-120,90).pitch,-90);
  assert.equal(inspectionFace(0,-90),"Top view"); assert.equal(inspectionFace(0,90),"Bottom view");
  assert.equal(inspectionPose(0,90).pitch,28);
});
test("material layouts follow the actual card era; full-art remains full-art", () => {
  assert.equal(cardSurfaceProfile({setName:"Aquapolis"}).layout,"e-reader");
  assert.equal(cardSurfaceProfile({setName:"Skyridge"}).layout,"e-reader");
  assert.equal(cardSurfaceProfile({setName:"Scarlet & Violet"}).layout,"modern");
  assert.equal(cardSurfaceProfile({setName:"Base Set"}).layout,"classic");
  assert.equal(cardSurfaceProfile({setName:"Aquapolis"},{fullArt:true}).layout,"full");
  assert.equal(cardSurfaceProfile({game:"Magic: The Gathering",setName:"Aquapolis"}).layout,"unknown");
  assert.equal(productInspectionProfile({catalogType:"card",game:"Pokemon",setName:"Team Rocket",rarity:"Secret Rare",finish:"Holofoil"}).fullArt,false);
  assert.equal(productInspectionProfile({catalogType:"card",game:"Pokemon",rarity:"Special Illustration Rare",finish:"Holofoil"}).fullArt,true);
});
test("reflections follow tilt, leave the back unlit, and stay finite over a full spin", () => {
  const left=surfaceLighting(-20,0), right=surfaceLighting(20,0);
  assert.ok(left.x>right.x); assert.notEqual(surfaceLighting(0,20).y,surfaceLighting(0,-20).y);
  assert.equal(surfaceLighting(180,0).strength,0);
  for(let yaw=-360;yaw<=360;yaw+=10)for(let pitch=-90;pitch<=90;pitch+=15){const v=surfaceLighting(yaw,pitch);assert.ok(Object.values(v).every(Number.isFinite));assert.ok(v.strength>=0&&v.strength<=1);assert.ok(v.sheen>=0&&v.sheen<=.2);assert.ok(v.shade>=0&&v.shade<=.2);assert.ok(v.glint>=0&&v.glint<=.82);}
  assert.ok(Object.values(surfaceLighting(Infinity,NaN,{x:Infinity,y:NaN})).every(Number.isFinite));
});

test("verified English Pokemon cards use the official back; other games, languages and special backs do not inherit it",()=>{
 const base={catalogType:"card",game:"Pokemon TCG",language:"English",name:"Aipom"};
 assert.equal(productInspectionProfile(base).faces.back.src,"/assets/inspection/pokemon-standard-back.jpg");
 assert.equal(productInspectionProfile({...base,language:"",source:"TCGCSV"}).faces.back.reference,true);
 assert.equal(productInspectionProfile({...base,language:"",source:"Pokemon TCG API JSON"}).faces.back.reference,true);
 for(const language of ["Japanese","ja","Chinese","Unknown"]){assert.equal(productInspectionProfile({...base,language}).faces.back,undefined);}
 assert.equal(productInspectionProfile({...base,languageCode:"ja"}).faces.back,undefined);
 assert.equal(productInspectionProfile({...base,game:"Magic: The Gathering"}).faces.back,undefined);
 assert.equal(productInspectionProfile({...base,catalogType:"sealed",productType:"Elite Trainer Box"}).faces.back,undefined);
 assert.equal(productInspectionProfile({...base,language:"",source:"Manual"}).faces.back,undefined);
 for(const name of ["Ancient Mew","World Championships deck card","Metal Pikachu","My First Battle","Custom card"]){assert.equal(productInspectionProfile({...base,name}).faces.back,undefined);}
});
test("a saved back photo always wins over a stock reference, with original records unchanged",()=>{
 const item=Object.freeze({catalogType:"card",game:"Pokemon",language:"English",source:"TCGCSV",backImageUrl:"private://owner-back",marketPrice:69.22,purchaseDate:"2026-10-01",allocatedItemCost:18,quantity:2});const before=JSON.stringify(item);
 const profile=productInspectionProfile(item);assert.equal(profile.faces.back.src,item.backImageUrl);assert.equal(profile.faces.back.reference,undefined);assert.equal(JSON.stringify(item),before);
 const specific=productInspectionProfile({...item,inspectionFaces:{back:{src:"/specific-back.jpg"}}});assert.equal(specific.faces.back.src,"/specific-back.jpg");
 const asset=JSON.parse(readFileSync("src/data/cardBackAssets.json","utf8")).pokemonInternational;
 assert.equal(createHash("sha256").update(readFileSync("public"+asset.src)).digest("hex"),asset.sha256);
 assert.match(asset.sourceImage,/^https:\/\/tcg\.pokemon\.com\//);
});

test("Prismatic retail ETB has six verified physical faces without leaking them to other editions", () => {
 const manifest=JSON.parse(readFileSync("src/data/productInspectionFaces.json","utf8"));const model=manifest["tcgplayer:593355"];
 assert.equal(model.model,"100-10013");assert.equal(model.upc,"0196214105133");
 assert.deepEqual(Object.keys(model.faces).sort(),["back","bottom","front","left","right","top"]);
 assert.equal(new Set(Object.values(model.faces).map(face=>face.src)).size,6);
 const reviewedPages=new Set(['https://www.bestbuy.com/product/pokemon-trading-card-game-scarlet-violet-prismatic-evolutions-elite-trainer-box/6606082','https://www.ebay.co.uk/itm/257649648275','https://www.ebay.com/itm/117331801263']);
 for(const face of Object.values(model.faces)){assert.equal(createHash("sha256").update(readFileSync("public"+face.src)).digest("hex"),face.sha256);assert.ok(face.quad.flat().every(value=>value>=0&&value<=1));assert.ok(reviewedPages.has(face.sourcePage),'Use an independently reviewed exact-product source');}
 for(const id of [616163,644852,598487,670607,670608])assert.equal(manifest["tcgplayer:"+id],undefined);
 const custom={catalogType:"sealed",inspectionFaces:{back:{src:"owner-back-photo"}}};assert.equal(productInspectionProfile(custom,model).faces.back.src,"owner-back-photo");
});

test("a small tilt sweeps the light clearly across the card, brightest while it is on the card", () => {
  const flat=surfaceLighting(0,0), left=surfaceLighting(-8,0), right=surfaceLighting(8,0);
  assert.ok(left.x-right.x>60, "8 degrees each way moves the light across most of the card");
  assert.ok(surfaceLighting(0,-8).y<flat.y && surfaceLighting(0,8).y>flat.y);
  assert.ok(flat.strength>.9 && flat.glint>.75 && flat.shade===0);
  const away=surfaceLighting(14,0);assert.ok(away.glint<flat.glint && away.shade>0, "light off the edge dims the glint and shades the foil");
  const pointer=surfaceLighting(0,0,{x:90,y:20});assert.ok(pointer.x>80 && pointer.y<30, "the mouse moves the light itself");
  const tile=tileFoilLight({x:1,y:0}), back=tileFoilLight({x:-1,y:0});assert.ok(tile.x<back.x && tile.shift<0);
  assert.ok(Object.values(tileFoilLight({x:NaN,y:Infinity})).every(Number.isFinite));
});

test("the printing picks the foil: Normal, Holofoil, Reverse Holofoil and the special patterns", () => {
  const catalog={source:"TCGCSV",tcgplayerProductId:"1"};
  assert.deepEqual(cardFoilFinish({finish:"Normal",rarity:"Holo Rare"}),{finish:"regular",pattern:"",known:true});
  assert.deepEqual(cardFoilFinish({variant:"Holofoil"}),{finish:"holo",pattern:"",known:true});
  assert.deepEqual(cardFoilFinish({priceSubtype:"Reverse Holofoil"}),{finish:"reverse",pattern:"",known:true});
  for (const printing of ["Poké Ball reverse holo","Poke Ball Pattern"]) assert.deepEqual(cardFoilFinish({printing}),{finish:"reverse",pattern:"poke-ball",known:true});
  assert.deepEqual(cardFoilFinish({printing:"Master Ball reverse holo"}),{finish:"reverse",pattern:"master-ball",known:true});
  assert.deepEqual(cardFoilFinish({printing:"Cosmos holo"}),{finish:"holo",pattern:"cosmos",known:true});
  assert.deepEqual(cardFoilFinish({printing:"Cracked ice holo"}),{finish:"holo",pattern:"cracked-ice",known:true});
  assert.equal(cardFoilFinish({finish:"Holo · Prerelease stamp"}).finish,"holo");
  // The catalog lists ball-pattern cards as "Holofoil"; the pattern makes them reverse foils.
  assert.deepEqual(cardFoilFinish({...catalog,name:"Accelgor Poke Ball Pattern",variant:"Holofoil"}),{finish:"reverse",pattern:"poke-ball",known:true});
  assert.deepEqual(cardFoilFinish({...catalog,name:"Darkrai Cosmos Holo",variant:"Holofoil"}),{finish:"holo",pattern:"cosmos",known:true});
  assert.equal(cardFoilFinish({...catalog,name:"Accelgor Poke Ball Pattern",variant:"Normal"}).finish,"regular", "an explicit Normal printing always wins");
  assert.equal(cardFoilFinish({name:"Accelgor Poke Ball Pattern",source:"Manual"}).finish,"regular", "an owner-typed name never decides the foil");
  assert.equal(cardFoilFinish({...catalog,name:"Poke Ball"}).finish,"regular", "a card named after an item is not a pattern foil");
  assert.deepEqual(cardFoilFinish({}),{finish:"regular",pattern:"",known:false});
});

test("each era puts holo on its artwork window and reverse holo on the body, and normal cards get no foil", () => {
  const layout=setName=>cardSurfaceProfile({game:"Pokemon",setName}).layout;
  assert.equal(layout("SWSH01: Sword & Shield Base Set"),"modern");assert.equal(layout("SV01: Scarlet & Violet Base Set"),"modern");
  assert.equal(layout("Base Set"),"classic");assert.equal(layout("Neo Genesis"),"classic");assert.equal(layout("Celebrations: Classic Collection"),"classic");
  assert.equal(layout("EX Ruby & Sapphire"),"ex");assert.equal(layout("Diamond and Pearl"),"dp");assert.equal(layout("Black and White Promos"),"dp");assert.equal(layout("XY - Evolutions"),"dp");
  assert.equal(layout("HeartGold SoulSilver"),"hgss");assert.equal(layout("Call of Legends"),"hgss");
  assert.equal(cardSurfaceProfile({game:"Pokemon",setName:"SV01: Scarlet & Violet Base Set",cardType:"Supporter"}).layout,"modern-trainer");
  const surface={layout:"modern"};
  assert.equal(cardFoilMask(surface,"holo"),"url('/assets/inspection/modern-holo-mask.svg')");
  assert.equal(cardFoilMask(surface,"reverse"),"url('/assets/inspection/modern-reverse-mask.svg')");
  assert.equal(cardFoilMask(surface,"regular"),"none");assert.equal(cardFoilMask({layout:"unknown"},"holo"),"none");
  for (const era of ["classic","ex","dp","hgss","modern","modern-trainer","e-reader","full"]) for (const finish of ["holo","reverse"]) {
    const svg=readFileSync(`public/assets/inspection/${era}-${finish}-mask.svg`,"utf8");
    assert.match(svg,/viewBox="0 0 1 1"/);assert.doesNotMatch(svg,/#(?:00f|0ff|[0-9a-f]{6})/i,"masks are black and white only");
  }
  const reverse=readFileSync("public/assets/inspection/modern-reverse-mask.svg","utf8"), holo=readFileSync("public/assets/inspection/modern-holo-mask.svg","utf8");
  assert.ok(reverse.includes(holo.match(/d="(M[^"]+)"/)[1]), "reverse holo cuts out exactly the holo artwork window");
});
