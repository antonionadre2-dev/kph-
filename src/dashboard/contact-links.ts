export type ContactLinks=Readonly<{telHref:string|null;whatsappHref:string|null}>;

/** Build links from the saved phone only; never infer a foreign country.
 * Formatting validation cannot prove that a number exists or uses WhatsApp. */
export function contactLinks(value:unknown):ContactLinks{
 const empty:ContactLinks={telHref:null,whatsappHref:null};
 if(typeof value!=='string'||value.length>128)return empty;
 const input=value.trim();
 if(!input||!/^[+\d(][\d+\s()./-]*[\d)]$/.test(input))return empty;
 const compact=input.replace(/[\s()./-]/g,'');
 const international=(digits:string):ContactLinks=>{
  if(!/^[1-9]\d{7,14}$/.test(digits))return empty;
  // A recognised Swiss country prefix must retain its nine-digit national part.
  if(digits.startsWith('41')&&!/^41[2-9]\d{8}$/.test(digits))return empty;
  return{telHref:'tel:+'+digits,whatsappHref:'https://wa.me/'+digits};
 };
 if(compact.startsWith('+'))return international(compact.slice(1));
 if(compact.startsWith('00'))return international(compact.slice(2));
 if(!/^\d{7,15}$/.test(compact)||!/[1-9]/.test(compact))return empty;
 // Swiss national format has exactly ten digits, including its trunk zero.
 if(/^0[2-9]\d{8}$/.test(compact))return international('41'+compact.slice(1));
 if(/^41[2-9]\d{8}$/.test(compact))return international(compact);
 // Other local formats remain callable as written but need an explicit country
 // prefix before they can safely become a WhatsApp link.
 return{telHref:'tel:'+compact,whatsappHref:null};
}
