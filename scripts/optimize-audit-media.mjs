import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

/** Small derivatives of the approved artwork; originals and atlas proportions stay intact. */
export async function optimizeAuditMedia(root) {
  const manifestFile=path.join(root,'src/media/manifest.json');
  const manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));
  const holiday='/home-approved/assets/holiday-decor.webp';
  const winter='/home-approved/assets/seasons-window-winter.webp';
  const hero='/home-approved/assets/services-hero-v5.webp';
  const original=await fs.readFile(path.join(root,'public',holiday));
  const season=await fs.readFile(path.join(root,'public/home-approved/assets/seasons-window.webp'));
  const {crop}=manifest.assets[winter];
  let decor,landscape;
  for(const quality of [78,72,66]){
    decor=await sharp(original).resize({width:888}).webp({quality,alphaQuality:95,effort:6,smartSubsample:true}).toBuffer();
    landscape=await sharp(season).extract(crop).resize({width:480}).webp({quality,effort:6,smartSubsample:true}).toBuffer();
    if(decor.length+landscape.length<=120000)break;
  }
  if(decor.length+landscape.length>120000)throw Error('Seasonal layers exceed their 120 KB budget.');
  const mobileHero=await sharp(path.join(root,'public',hero)).resize({width:480}).webp({quality:76,effort:6,smartSubsample:true}).toBuffer();
  const entries=[[holiday,'holiday-decor',decor],[winter,'season-winter',landscape],[hero,'services-hero-v5',mobileHero]];
  for(const [key,name,bytes]of entries){
    const geometry=await sharp(bytes).metadata();
    const hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
    const filename=`${name}-${geometry.width}-${hash}.webp`;
    await fs.writeFile(path.join(root,'public/media',filename),bytes);
    const asset=manifest.assets[key];
    asset.variants=asset.variants.filter(v=>v.width!==geometry.width);
    asset.variants.push({src:'/media/'+filename,width:geometry.width,height:geometry.height,bytes:bytes.length});
    asset.variants.sort((a,b)=>a.width-b.width);
  }
  await fs.writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
  return {holidayBytes:decor.length,winterBytes:landscape.length,seasonalTotalBytes:decor.length+landscape.length,limitBytes:120000,mobileServicesHeroBytes:mobileHero.length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await optimizeAuditMedia(path.resolve(import.meta.dirname,'..')),null,2));
