import type {Product} from '../../../shared/product-cost-profitability';
type Row=Record<string,any>;
const integer=(v:unknown)=>typeof v==='string'?v:Number.isSafeInteger(v)?String(v):'';
/** Signed exact decimal percentage, half-up at six places. No monetary Number coercion. */
export function exactRatioPercent(numerator:string,denominator:string):string|null{
  const parse=(v:string)=>{if(!/^-?\d{1,24}(?:\.\d{1,18})?$/.test(v))return null;const [w,f='']=v.split('.');return {n:BigInt(w+f),scale:BigInt('1'+'0'.repeat(f.length))};};
  const a=parse(numerator),b=parse(denominator);if(!a||!b||b.n<=BigInt(0))return null;
  const negative=a.n<BigInt(0),n=(negative?-a.n:a.n)*b.scale*BigInt(100000000),d=a.scale*b.n,r=(n+d/BigInt(2))/d;
  return (negative&&r!==BigInt(0)?'-':'')+(r/BigInt(1000000))+'.'+(r%BigInt(1000000)).toString().padStart(6,'0');
}
/** Shopify uses variant SKU on retained line metadata, not Next29's product metadata.
 * Bind both the exact variant and its product; never infer by title or raw order number.
 * Synthetic per-variant projection IDs are in-memory only, not canonical mutations.
 */
export function qualifyCostProducts(products:Row[],lines:Row[],connections:Row[]):{productRows:Product[];projectedLines:Row[]}{
  const rows=new Map<string,Product>();
  const base=(p:Row,platform:string):Product=>({id:p.id,organizationId:p.organization_id,connectionId:p.connection_id,providerAccountId:p.provider_account_id,platform,sku:typeof p.metadata?.sku==='string'?p.metadata.sku:null,name:p.title,unitsPerItem:p.metadata?.package_quantity==null?null:integer(p.metadata.package_quantity),evidenceId:p.evidence_id});
  for(const p of products){const cs=connections.filter(c=>c.id===p.connection_id&&c.organization_id===p.organization_id);if(cs.length!==1)throw Error('Product connection unavailable');const platform=cs[0].provider;
    const declared=p.metadata?.provider==='29next'?'next29':p.metadata?.provider;if(declared!=null&&declared!==platform)throw Error('Contradictory product provider');
    if(platform!=='shopify')rows.set(p.id,base(p,platform));
  }
  const projectedLines=lines.map(l=>{
    const found=products.filter(p=>p.id===l.provider_product_id&&p.organization_id===l.organization_id&&p.connection_id===l.connection_id&&p.provider_account_id===l.provider_account_id);
    if(found.length!==1)return {...l,provider_product_id:null};const p=found[0];
    if(connections.find(c=>c.id===l.connection_id)?.provider!=='shopify')return l;
    const meta=l.metadata,variants=p.metadata?.shopify_variants;
    if(!meta||!Array.isArray(variants)||meta.provider_product_id!==p.provider_product_id||typeof meta.provider_variant_id!=='string'||typeof meta.sku!=='string'||!meta.sku)return {...l,provider_product_id:null};
    const matches=variants.filter((v:Row)=>v.provider_variant_id===meta.provider_variant_id&&v.sku===meta.sku);
    if(matches.length!==1)return {...l,provider_product_id:null};
    const key=JSON.stringify([p.id,meta.provider_variant_id]);const value={...base(p,'shopify'),id:key,sku:meta.sku};
    if(rows.has(key)&&JSON.stringify(rows.get(key))!==JSON.stringify(value))throw Error('Contradictory variant');rows.set(key,value);
    return {...l,provider_product_id:key};
  });
  return {productRows:Array.from(rows.values()),projectedLines};
}
